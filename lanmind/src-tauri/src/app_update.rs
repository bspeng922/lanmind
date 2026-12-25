//! The renderer receives progress and an opaque confirmation ticket. Release
//! selection, package storage and installation all stay in the native process.
use reqwest::{Client, Url};
use semver::Version;
use serde::Serialize;
use std::{
    fs::File,
    io::{Read, Seek, Write},
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

const FEED: &str = "https://github.com/bspeng922/lanmind/releases/latest/download/latest.json";
const MAX_PACKAGE: usize = 256 * 1024 * 1024;
const MAX_MANIFEST: usize = 256 * 1024;
const PUBLIC_KEY: Option<&str> = option_env!("LANMIND_UPDATE_PUBLIC_KEY");

#[derive(Default)]
pub struct Updates(Mutex<Option<Ready>>);
struct Ready {
    update: Update,
    package: File,
    ticket: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Status {
    Hidden,
    Current,
    Busy,
    Downloading {
        version: String,
        received: usize,
        total: Option<u64>,
    },
    Verifying {
        version: String,
    },
    Ready {
        version: String,
        ticket: String,
    },
    Failed,
}
impl Ready {
    fn status(&self) -> Status {
        Status::Ready {
            version: self.update.version.clone(),
            ticket: self.ticket.clone(),
        }
    }
    fn stage(update: Update, data: &[u8]) -> Result<Self, ()> {
        update.verify(data).map_err(|_| ())?;
        let mut package = tempfile::tempfile().map_err(|_| ())?;
        package.write_all(data).map_err(|_| ())?;
        Ok(Self {
            update,
            package,
            ticket: uuid::Uuid::new_v4().to_string(),
        })
    }
    fn install(
        &mut self,
        ticket: &str,
        unlocked: impl Fn() -> bool,
        install: impl FnOnce(&Update, Vec<u8>) -> Result<(), ()>,
    ) -> Result<(), ()> {
        if ticket != self.ticket || !unlocked() {
            return Err(());
        }
        self.package.rewind().map_err(|_| ())?;
        let mut data = Vec::new();
        (&mut self.package)
            .take(MAX_PACKAGE as u64 + 1)
            .read_to_end(&mut data)
            .map_err(|_| ())?;
        if data.is_empty() || data.len() > MAX_PACKAGE {
            return Err(());
        }
        self.update.verify(&data).map_err(|_| ())?;
        if !unlocked() {
            return Err(());
        }
        install(&self.update, data)
    }
}

fn trusted_host(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}
fn correct_asset(url: &Url, version: &str) -> bool {
    let prefix = format!("/bspeng922/lanmind/releases/download/v{version}/");
    trusted_host(url)
        && url.host_str() == Some("github.com")
        && url.query().is_none()
        && url.fragment().is_none()
        && url.path().strip_prefix(&prefix).is_some_and(|name| {
            !name.is_empty()
                && !name.contains('/')
                && if cfg!(windows) {
                    name.ends_with(".exe") || name.ends_with(".msi")
                } else if cfg!(target_os = "macos") {
                    name.ends_with(".app.tar.gz")
                } else {
                    name.ends_with(".AppImage")
                }
        })
}
fn client() -> Result<Client, ()> {
    Client::builder()
        .user_agent(concat!("LanMind/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 6 && trusted_host(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| ())
}

// Count actual received bytes even on chunked transfers with no Content-Length.
async fn fetch(
    client: &Client,
    url: Url,
    limit: usize,
    seconds: u64,
    mut report: impl FnMut(usize, Option<u64>),
) -> Result<Vec<u8>, Status> {
    let mut response = client
        .get(url)
        .timeout(Duration::from_secs(seconds))
        .send()
        .await
        .map_err(|_| Status::Hidden)?;
    if response.status() != reqwest::StatusCode::OK {
        return Err(Status::Hidden);
    }
    let total = response.content_length();
    if total.is_some_and(|size| size == 0 || size > limit as u64) {
        return Err(Status::Failed);
    }
    let mut data = Vec::new();
    let mut last = std::time::Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|_| Status::Hidden)? {
        if chunk.len() > limit - data.len() {
            return Err(Status::Failed);
        }
        data.extend_from_slice(&chunk);
        if last.elapsed() >= Duration::from_millis(120) {
            report(data.len(), total);
            last = std::time::Instant::now();
        }
    }
    if data.is_empty() || total.is_some_and(|size| size != data.len() as u64) {
        return Err(Status::Failed);
    }
    report(data.len(), total);
    Ok(data)
}

fn newer(current: &Version, version: &Version) -> bool {
    version.pre.is_empty() && version.cmp_precedence(current).is_gt()
}

async fn check(
    app: &AppHandle,
    progress: Channel<Status>,
    cached: &mut Option<Ready>,
) -> Result<Status, Status> {
    let key = PUBLIC_KEY
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or(Status::Hidden)?;
    #[cfg(target_os = "linux")]
    if app.env().appimage.is_none() {
        return Ok(Status::Hidden);
    }
    // A command-line development build has no enclosing .app to replace.
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|_| Status::Hidden)?;
        let Some(bundle) = exe.ancestors().nth(3) else {
            return Ok(Status::Hidden);
        };
        if !exe.parent().is_some_and(|p| p.ends_with("Contents/MacOS"))
            || !bundle.extension().is_some_and(|ext| ext == "app")
        {
            return Ok(Status::Hidden);
        }
    }
    let feed = Url::parse(FEED).map_err(|_| Status::Hidden)?;
    let client = client().map_err(|_| Status::Hidden)?;
    let raw = fetch(&client, feed.clone(), MAX_MANIFEST, 12, |_, _| {}).await?;
    let manifest = serde_json::from_slice(&raw).map_err(|_| Status::Hidden)?;
    let updater = app
        .updater_builder()
        .endpoints(vec![feed])
        .map_err(|_| Status::Hidden)?
        .pubkey(key)
        .version_comparator(|current, remote| newer(&current, &remote.version))
        .build()
        .map_err(|_| Status::Hidden)?;
    let Some(update) = updater
        .restore_update(manifest)
        .map_err(|_| Status::Hidden)?
    else {
        *cached = None;
        return Ok(Status::Current);
    };
    if !correct_asset(&update.download_url, &update.version) || update.signature.trim().is_empty() {
        return Err(Status::Failed);
    }
    if let Some(ready) = cached.as_ref().filter(|old| {
        old.update.version == update.version
            && old.update.signature == update.signature
            && old.update.download_url == update.download_url
    }) {
        return Ok(ready.status());
    }
    *cached = None;
    let report = |received, total| {
        let _ = progress.send(Status::Downloading {
            version: update.version.clone(),
            received,
            total,
        });
    };
    report(0, None);
    let data = fetch(
        &client,
        update.download_url.clone(),
        MAX_PACKAGE,
        600,
        report,
    )
    .await?;
    let _ = progress.send(Status::Verifying {
        version: update.version.clone(),
    });
    let ready = tauri::async_runtime::spawn_blocking(move || Ready::stage(update, &data))
        .await
        .map_err(|_| Status::Failed)?
        .map_err(|_| Status::Failed)?;
    let status = ready.status();
    *cached = Some(ready);
    Ok(status)
}

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    updates: tauri::State<'_, Updates>,
    progress: Channel<Status>,
) -> Result<Status, ()> {
    let Ok(mut cache) = updates.0.try_lock() else {
        return Ok(Status::Busy);
    };
    let result = check(&app, progress, &mut cache)
        .await
        .unwrap_or_else(|status| status);
    if matches!(result, Status::Failed | Status::Hidden) {
        *cache = None;
    }
    Ok(result)
}

#[tauri::command]
pub async fn install_app_update(app: AppHandle, ticket: String) -> Result<(), String> {
    let lock = app.state::<crate::AppState>().app_lock.status()?;
    if lock.locked {
        return Err("APP_LOCKED".into());
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<(), &'static str> {
        let updates = app.state::<Updates>();
        let mut cache = updates.0.try_lock().map_err(|_| "UPDATE_BUSY")?;
        let ready = cache.as_mut().ok_or("UPDATE_EXPIRED")?;
        ready
            .install(
                &ticket,
                || {
                    app.state::<crate::AppState>()
                        .app_lock
                        .status()
                        .is_ok_and(|s| !s.locked && s.revision == lock.revision)
                },
                |update, bytes| update.install(bytes).map_err(|_| ()),
            )
            .map_err(|_| "UPDATE_INSTALL_FAILED")?;
        *cache = None;
        drop(cache);
        // On Windows the native updater exits after starting the quiet installer.
        #[cfg(not(windows))]
        app.restart();
        #[cfg(windows)]
        Ok::<(), &str>(())
    })
    .await
    .map_err(|_| "UPDATE_INSTALL_FAILED")?
    .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::net::TcpListener;
    use tauri::test::{mock_builder, mock_context, noop_assets};

    #[test]
    fn only_newer_stable_versions_and_repository_assets_are_accepted() {
        let current = Version::parse("1.9.9").unwrap();
        for (candidate, allowed) in [
            ("1.9.8", false),
            ("1.9.9", false),
            ("1.9.9+rebuild", false),
            ("1.10.0-rc.1", false),
            ("1.10.0", true),
        ] {
            assert_eq!(newer(&current, &candidate.parse().unwrap()), allowed);
        }
        let file = if cfg!(windows) {
            "setup.exe"
        } else if cfg!(target_os = "macos") {
            "app.app.tar.gz"
        } else {
            "app.AppImage"
        };
        let url = format!("https://github.com/bspeng922/lanmind/releases/download/v1.10.0/{file}");
        assert!(correct_asset(&url.parse().unwrap(), "1.10.0"));
        for bad in [
            url.replace("https:", "http:"),
            url.replace("github.com", "other.invalid"),
            url.replace("/lanmind/", "/other/"),
            url.replace("v1.", "v2."),
            url.replace(file, "readme.txt"),
        ] {
            assert!(!correct_asset(&bad.parse().unwrap(), "1.10.0"));
        }
    }

    #[tokio::test]
    async fn http_size_edges_and_failed_transfer_never_report_a_complete_download() {
        let client = Client::builder().no_proxy().build().unwrap();
        for (header, body, expected) in [
            ("200 OK\r\nContent-Length: 3", "abc", Ok(b"abc".to_vec())),
            ("200 OK\r\nContent-Length: 4", "abcd", Err(Status::Failed)),
            ("200 OK\r\nContent-Length: 3", "ab", Err(Status::Hidden)),
            (
                "200 OK\r\nTransfer-Encoding: chunked",
                "4\r\nabcd\r\n0\r\n\r\n",
                Err(Status::Failed),
            ),
            (
                "200 OK\r\nTransfer-Encoding: chunked",
                "3\r\nabc\r\n0\r\n\r\n",
                Ok(b"abc".to_vec()),
            ),
            (
                "404 Not Found\r\nContent-Length: 0",
                "",
                Err(Status::Hidden),
            ),
        ] {
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/release", server.local_addr().unwrap());
            let t = std::thread::spawn(move || {
                let (mut stream, _) = server.accept().unwrap();
                let mut request = [0u8; 4096];
                let _ = stream.read(&mut request).unwrap();
                write!(
                    stream,
                    "HTTP/1.1 {header}\r\nConnection: close\r\n\r\n{body}"
                )
                .unwrap();
            });
            let mut last = 0;
            let result = fetch(&client, url.parse().unwrap(), 3, 3, |received, _| {
                last = received
            })
            .await;
            t.join().unwrap();
            assert_eq!(result, expected);
            if expected.is_ok() {
                assert_eq!(last, 3);
            } else {
                assert!(last < 3);
            }
        }
    }

    // A throwaway signing key was used only for this non-executable fixture.
    const KEY:&str="dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDA5OTVGQzZFMTlENzJDMjIKUldRaUxOY1pidnlWQ1pJZUtPemloVnFuV2JDaDA0TnMvZjR0Z0JDZWxndGplbGc1QmFwbk5oeTAK";
    const SIGNATURE:&str="dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRaUxOY1pidnlWQ2JsSFN0ZnRETHBhKzFhU3dhZHV2cERrQ1R0WjllR3VWckZPb3VjQmhvb0dsa2syNzdxdDJQVnB3bC85RHZQWksyOXArZVo4cmM1cUM3cGwvZEhBekE4PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MTkxOTMyCWZpbGU6c2FtcGxlLmJpbgl2ZXJzaW9uOjk5LjAuMQppd1Vjbk9pRWNjaE5qeEFXZFJXU1ZqbzEraHB4OFl3QmRDUkdoSldHUXhvbUpRYnFhQ0tRaE5lNFJyZTE1Q01ieGFZNTdYRExSOThObkFFdWRqWDVEUT09Cg==";
    const FIXTURE: &[u8] = b"LanMind updater test fixture";

    #[test]
    fn signed_download_requires_confirmation_rechecks_lock_and_detects_replacement() {
        let mut ctx = mock_context(noop_assets());
        ctx.config_mut().plugins.0.insert(
            "updater".to_string(),
            json!({"pubkey":KEY,"requireSignedVersion":true}),
        );
        let app = mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(ctx)
            .unwrap();
        let updater = app
            .updater_builder()
            .endpoints(vec![FEED.parse().unwrap()])
            .unwrap()
            .target("fixture")
            .build()
            .unwrap();
        let release = |version: &str| json!({"version":version,"platforms":{"fixture":{"url":"https://github.com/bspeng922/lanmind/releases/download/v99.0.1/sample.bin","signature":SIGNATURE}}});
        assert!(updater
            .restore_update(json!({"version":"99.0.1","platforms":{}}))
            .is_err());
        assert!(updater.restore_update(release("0.1.0")).unwrap().is_none());
        let wrong_version = updater.restore_update(release("99.0.2")).unwrap().unwrap();
        assert!(Ready::stage(wrong_version, FIXTURE).is_err());
        let update = updater.restore_update(release("99.0.1")).unwrap().unwrap();
        assert!(Ready::stage(update.clone(), b"incomplete").is_err());
        let mut ready = Ready::stage(update, FIXTURE).unwrap();
        let ticket = ready.ticket.clone();
        let calls = std::cell::Cell::new(0);
        let install = |_: &Update, data: Vec<u8>| {
            calls.set(calls.get() + 1);
            assert_eq!(data, FIXTURE);
            Ok(())
        };
        assert!(ready.install("stale", || true, install).is_err());
        let locked = std::cell::Cell::new(false);
        assert!(ready
            .install(&ticket, || !locked.replace(true), install)
            .is_err());
        assert_eq!(calls.get(), 0);
        ready.install(&ticket, || true, install).unwrap();
        assert_eq!(calls.get(), 1);
        ready.package.rewind().unwrap();
        ready.package.write_all(b"replaced").unwrap();
        assert!(ready.install(&ticket, || true, install).is_err());
        assert_eq!(calls.get(), 1);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_replaces_only_the_disposable_bundle_after_confirmation() {
        use base64::Engine;
        use std::fs;
        // Signed archive containing only two inert text files. The installer
        // receives the test bundle's executable path, never the running binary.
        let bytes=base64::engine::general_purpose::STANDARD.decode("H4sICDM+LmsC/1NhbXBsZV9hYXJjaDY0LmFwcC50YXIA7dNBCoMwEEDRHMUTGCWxHqDrUqgnCJKC0EYxY9vjN7gqUigUceN/mwnJYhbhN+4+3HzuhkEf+yA+SNQXH/tpbH3UDz/Grg+5vET9r0gO1s4zWc7EfJzTfVnVxqisUBuYorgxrVf7FPxTYb+aL/2fXHtudJxf1tjxs/+yWvRv6sLS/0b9Z+KjZNdunc8GAAAAAAAAAAAAAADApt6zm9f6ACgAAA==").unwrap();
        let key="dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhFOUQxOUVENzI4QzFFNjEKUldSaEhveHk3Um1kanJLMDVIR3MrTEk4QmZvVE5TNWVIZTh5T3lYekh4dHBGOWxRZTg2UHkxK1IK";
        let signature="dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSaEhveHk3Um1kamt1WUw0dzdHQnlYN0VXRU1wYmU4R09hdHlzc1c0OGhyd05sSFJUQUVVdzUySkpHd1Z0eHVBOW5iWUtOOXhNZ2d6bVFkNVVxL2JwVkFoKzJ2NXZYZ0FRPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MTkyNjkyCWZpbGU6U2FtcGxlX2FhcmNoNjQuYXBwLnRhci5negl2ZXJzaW9uOjk5LjAuMQpoOHk3cWc2ZnV5eXAzVStNM29rQU9BdEpWKzlRS29GT0NKSjF2RHBJYWxieHd4amtLUjMyTVZrU081MWJidFJscDEyVTdJdXRtSGtrQUhGVzYzNEdDUT09Cg==";
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("Sample.app");
        let executable = bundle.join("Contents/MacOS/sample");
        fs::create_dir_all(executable.parent().unwrap()).unwrap();
        fs::write(&executable, b"original").unwrap();
        let neighbor = dir.path().join("unrelated");
        fs::write(&neighbor, b"untouched").unwrap();
        let mut ctx = mock_context(noop_assets());
        ctx.config_mut().plugins.0.insert(
            "updater".to_owned(),
            json!({"pubkey":key,"requireSignedVersion":true}),
        );
        let app = mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(ctx)
            .unwrap();
        let updater = app
            .updater_builder()
            .executable_path(executable.clone())
            .endpoints(vec![FEED.parse().unwrap()])
            .unwrap()
            .build()
            .unwrap();
        let asset = json!({"url":"https://github.com/bspeng922/lanmind/releases/download/v99.0.1/Sample_aarch64.app.tar.gz","signature":signature});
        let update=updater.restore_update(json!({"version":"99.0.1","platforms":{"darwin-aarch64":asset,"darwin-x86_64":asset}})).unwrap().unwrap();
        let mut ready = Ready::stage(update, &bytes).unwrap();
        assert_eq!(fs::read(&executable).unwrap(), b"original");
        let ticket = ready.ticket.clone();
        ready
            .install(
                &ticket,
                || true,
                |update, bytes| update.install(bytes).map_err(|_| ()),
            )
            .unwrap();
        assert_eq!(fs::read(&executable).unwrap(), b"new test file");
        assert_eq!(
            fs::read(bundle.join("Contents/Resources/version.txt")).unwrap(),
            b"new"
        );
        assert_eq!(fs::read(neighbor).unwrap(), b"untouched");
    }
}
