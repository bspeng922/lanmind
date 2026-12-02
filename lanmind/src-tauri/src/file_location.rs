use std::path::Path;

pub(crate) fn open_directory(directory: &Path) -> Result<(), String> {
    if !directory.is_absolute() || !directory.is_dir() {
        return Err("Directory unavailable".into());
    }

    #[cfg(target_os = "windows")]
    return open_windows_directory(directory);

    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let opener = "open";
        #[cfg(target_os = "linux")]
        let opener = "xdg-open";
        std::process::Command::new(opener)
            .arg(directory)
            .spawn()
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

#[cfg(target_os = "windows")]
fn open_windows_directory(directory: &Path) -> Result<(), String> {
    use std::{os::windows::ffi::OsStrExt, ptr::null};
    use windows_sys::Win32::{
        Foundation::RPC_E_CHANGED_MODE,
        System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::{
            Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW},
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
    };

    let path: Vec<u16> = directory.as_os_str().encode_wide().chain(Some(0)).collect();
    let verb = [b'o' as u16, b'p' as u16, b'e' as u16, b'n' as u16, 0];

    // Supply the folder as a shell item path, outside Explorer's command-line grammar.
    // The synchronous flag lets the Shell finish dispatch before this worker can exit.
    unsafe {
        let initialized = CoInitializeEx(
            null(),
            (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32,
        );
        if initialized < 0 && initialized != RPC_E_CHANGED_MODE {
            return Err(format!(
                "Could not initialize the Windows shell (0x{initialized:08X})"
            ));
        }
        let mut request: SHELLEXECUTEINFOW = std::mem::zeroed();
        request.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        request.fMask = SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
        request.lpVerb = verb.as_ptr();
        request.lpFile = path.as_ptr();
        request.nShow = SW_SHOWNORMAL;
        let result = if ShellExecuteExW(&mut request) == 0 {
            Err(std::io::Error::last_os_error().to_string())
        } else {
            Ok(())
        };
        if initialized >= 0 {
            CoUninitialize();
        }
        result
    }
}
