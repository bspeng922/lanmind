use super::{digest, io, Result, LAUNCH_ARG};
#[cfg(target_os = "macos")]
use super::{directory, fail, plugin_declares_icon, read_verified_release_file, Installed};
use image::{imageops, ImageFormat, ImageReader, Limits, RgbaImage};
#[cfg(target_os = "macos")]
use std::{ffi::CString, os::unix::ffi::OsStrExt, path::PathBuf};
use std::{fs, io::Cursor, path::Path};

const ICON_SIZE: u32 = 256;
const PLUGIN_KEY_FILE: &str = "LanMindPluginKey";
const DEFAULT_ICON: &[u8] = include_bytes!("../../../icons/icon.icns");

#[cfg(target_os = "macos")]
pub(super) fn create(
    root: &Path,
    plugin: &Installed,
    exe: &Path,
    name: &str,
    rendered_icon_png: Option<&[u8]>,
) -> Result<PathBuf> {
    let home = std::env::var_os("HOME").ok_or_else(|| fail("IO"))?;
    let desktop = PathBuf::from(home).join("Desktop");
    directory(&desktop)?;

    let custom_icon = shortcut_icon(root, plugin, rendered_icon_png);
    let icon = custom_icon.as_deref().unwrap_or(DEFAULT_ICON);
    let key = &plugin.plugin_key;
    let staging = io(tempfile::Builder::new()
        .prefix(".lanmind-shortcut-")
        .tempdir_in(&desktop))?;
    let staged_bundle = staging.path().join("Shortcut.app");
    write_bundle(&staged_bundle, name, key, exe, icon)?;
    let shortcut = publish_bundle(&staged_bundle, &desktop, name, key)?;

    let legacy = desktop.join(format!("{name}.command"));
    let old_script = format!(
        "#!/bin/sh\nnohup {} {LAUNCH_ARG} '{key}' >/dev/null 2>&1 &\n",
        shell_path(exe)
    );
    if matches_contents(&legacy, old_script.as_bytes()) {
        let _ = fs::remove_file(legacy);
    }
    Ok(shortcut)
}

#[cfg(target_os = "macos")]
fn shortcut_icon(root: &Path, plugin: &Installed, rendered_png: Option<&[u8]>) -> Option<Vec<u8>> {
    if !plugin_declares_icon(plugin) {
        return None;
    }
    rendered_png.and_then(png_to_icns).or_else(|| {
        let hash = plugin.manifest.files.get("icon.png")?;
        let release = root.join("releases").join(&plugin.sha256);
        png_to_icns(&read_verified_release_file(&release, "icon.png", hash)?)
    })
}

fn shell_path(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\\''"))
}

fn launch_script(exe: &Path, key: &str) -> String {
    let bundle = exe
        .parent()
        .filter(|dir| dir.ends_with("Contents/MacOS"))
        .and_then(|dir| dir.parent()?.parent())
        .filter(|app| {
            app.extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("app"))
        });
    let command = match bundle {
        Some(app) => format!(
            "/usr/bin/open -n -a {} --args {LAUNCH_ARG} '{key}'",
            shell_path(app)
        ),
        None => format!(
            "/usr/bin/nohup {} {LAUNCH_ARG} '{key}' </dev/null >/dev/null 2>&1 &",
            shell_path(exe)
        ),
    };
    format!("#!/bin/sh\n{command}\n")
}

fn write_bundle(bundle: &Path, name: &str, key: &str, exe: &Path, icon: &[u8]) -> Result<()> {
    let contents = bundle.join("Contents");
    let executables = contents.join("MacOS");
    let resources = contents.join("Resources");
    io(fs::create_dir_all(&executables))?;
    io(fs::create_dir(&resources))?;

    let name = quick_xml::escape::escape(name);
    let bundle_id = format!("com.zhiyu.collaboration.plugin.{}", digest(key.as_bytes()));
    let info = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key><string>{bundle_id}</string>
    <key>CFBundleName</key><string>{name}</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleExecutable</key><string>launch</string>
    <key>CFBundleIconFile</key><string>Plugin.icns</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>LSUIElement</key><true/>
</dict>
</plist>
"#
    );
    io(fs::write(contents.join("Info.plist"), info))?;
    io(fs::write(resources.join("Plugin.icns"), icon))?;
    io(fs::write(resources.join(PLUGIN_KEY_FILE), key))?;
    let launcher = executables.join("launch");
    io(fs::write(&launcher, launch_script(exe, key)))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        io(fs::set_permissions(
            &launcher,
            fs::Permissions::from_mode(0o755),
        ))?;
    }
    Ok(())
}

fn png_to_icns(png: &[u8]) -> Option<Vec<u8>> {
    let mut reader = ImageReader::with_format(Cursor::new(png), ImageFormat::Png);
    let mut limits = Limits::default();
    limits.max_image_width = Some(1024);
    limits.max_image_height = Some(1024);
    reader.limits(limits);
    let image = reader
        .decode()
        .ok()?
        .resize(ICON_SIZE, ICON_SIZE, imageops::FilterType::Lanczos3)
        .into_rgba8();
    let mut square = RgbaImage::new(ICON_SIZE, ICON_SIZE);
    let left = i64::from((ICON_SIZE - image.width()) / 2);
    let top = i64::from((ICON_SIZE - image.height()) / 2);
    imageops::replace(&mut square, &image, left, top);
    let mut png = Cursor::new(Vec::new());
    square.write_to(&mut png, ImageFormat::Png).ok()?;
    let png = png.into_inner();

    // macOS uses the ic08 element for a 256 by 256 PNG icon.
    let element_size = png.len() as u32 + 8;
    let mut icon = Vec::with_capacity(png.len() + 16);
    icon.extend_from_slice(b"icns");
    icon.extend_from_slice(&(element_size + 8).to_be_bytes());
    icon.extend_from_slice(b"ic08");
    icon.extend_from_slice(&element_size.to_be_bytes());
    icon.extend_from_slice(&png);
    Some(icon)
}

fn matches_contents(path: &Path, expected: &[u8]) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|meta| meta.is_file() && meta.len() == expected.len() as u64)
        && fs::read(path).is_ok_and(|actual| actual == expected)
}

fn owns_bundle(bundle: &Path, key: &str) -> bool {
    let contents = bundle.join("Contents");
    let resources = contents.join("Resources");
    [bundle, &contents, &resources]
        .iter()
        .all(|path| fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir()))
        && matches_contents(&resources.join(PLUGIN_KEY_FILE), key.as_bytes())
}

#[cfg(target_os = "macos")]
fn publish_bundle(staged: &Path, desktop: &Path, name: &str, key: &str) -> Result<PathBuf> {
    let stem: String = name.chars().take(56).collect();
    let suffix = digest(key.as_bytes());
    for path in [
        desktop.join(format!("{stem}.app")),
        desktop.join(format!("{stem} ({}).app", &suffix[..12])),
    ] {
        match rename_bundle(staged, &path, libc::RENAME_EXCL) {
            Ok(()) => return Ok(path),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                if owns_bundle(&path, key) {
                    // Swap complete bundles so Finder never sees a partially updated shortcut.
                    io(rename_bundle(staged, &path, libc::RENAME_SWAP))?;
                    return Ok(path);
                }
            }
            Err(_) => return Err(fail("IO")),
        }
    }
    Err(fail("IO"))
}

#[cfg(target_os = "macos")]
fn rename_bundle(from: &Path, to: &Path, flags: libc::c_uint) -> std::io::Result<()> {
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // The C strings are NUL-terminated and live through the system call.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), flags) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_launcher_bundle_with_the_plugin_key_and_icon() {
        let desktop = tempfile::tempdir().unwrap();
        let bundle = desktop.path().join("Chess.app");
        let key = "unsigned/chess-3d";
        let exe = Path::new("/Users/Dev's Apps/LanMind.app/Contents/MacOS/lanmind");
        write_bundle(&bundle, "棋谱 & 分析", key, exe, DEFAULT_ICON).unwrap();

        let plist = fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap();
        assert!(plist.contains("棋谱 &amp; 分析"));
        assert!(plist.contains("<key>CFBundleExecutable</key><string>launch</string>"));
        assert!(plist.contains("<key>CFBundleIconFile</key><string>Plugin.icns</string>"));
        assert!(plist.contains("<key>LSUIElement</key><true/>"));
        assert_eq!(
            fs::read(bundle.join("Contents/Resources/Plugin.icns")).unwrap(),
            DEFAULT_ICON
        );

        let launcher = bundle.join("Contents/MacOS/launch");
        assert_eq!(
            fs::read_to_string(&launcher).unwrap(),
            "#!/bin/sh\n/usr/bin/open -n -a '/Users/Dev'\\''s Apps/LanMind.app' --args --open-plugin 'unsigned/chess-3d'\n"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(launcher).unwrap().permissions().mode() & 0o777,
                0o755
            );
        }
        assert!(owns_bundle(&bundle, key));
        assert!(!owns_bundle(&bundle, "another/chess-3d"));
    }

    #[test]
    fn converts_plugin_png_to_a_centered_icns_icon() {
        let mut png = Cursor::new(Vec::new());
        RgbaImage::from_pixel(80, 40, image::Rgba([50, 100, 150, 255]))
            .write_to(&mut png, ImageFormat::Png)
            .unwrap();
        let icns = png_to_icns(png.get_ref()).unwrap();
        assert_eq!(&icns[..4], b"icns");
        assert_eq!(
            u32::from_be_bytes(icns[4..8].try_into().unwrap()) as usize,
            icns.len()
        );
        assert_eq!(&icns[8..12], b"ic08");
        assert_eq!(
            u32::from_be_bytes(icns[12..16].try_into().unwrap()) as usize,
            icns.len() - 8
        );
        let image = image::load_from_memory_with_format(&icns[16..], ImageFormat::Png)
            .unwrap()
            .into_rgba8();
        assert_eq!(image.dimensions(), (256, 256));
        assert_eq!(image.get_pixel(128, 128).0, [50, 100, 150, 255]);
        assert_eq!(image.get_pixel(128, 0).0[3], 0);
        assert!(png_to_icns(b"not a PNG").is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn refreshes_its_own_bundle_without_replacing_a_same_name_app() {
        let desktop = tempfile::tempdir().unwrap();
        let desktop = desktop.path();
        let existing = desktop.join("Chess.app");
        fs::create_dir(&existing).unwrap();
        fs::write(existing.join("untouched"), "other app").unwrap();
        let key = "unsigned/chess-3d";
        let exe = Path::new("/Applications/LanMind.app/Contents/MacOS/lanmind");
        let staged = desktop.join("First.app");
        write_bundle(&staged, "Chess", key, exe, DEFAULT_ICON).unwrap();
        let shortcut = publish_bundle(&staged, desktop, "Chess", key).unwrap();
        assert_ne!(shortcut, existing);
        assert!(owns_bundle(&shortcut, key));

        let staged = desktop.join("Updated.app");
        write_bundle(&staged, "Updated Chess", key, exe, DEFAULT_ICON).unwrap();
        assert_eq!(
            publish_bundle(&staged, desktop, "Chess", key).unwrap(),
            shortcut
        );
        assert!(fs::read_to_string(shortcut.join("Contents/Info.plist"))
            .unwrap()
            .contains("Updated Chess"));
        assert!(owns_bundle(&staged, key));
        assert_eq!(
            fs::read_to_string(existing.join("untouched")).unwrap(),
            "other app"
        );
    }
}
