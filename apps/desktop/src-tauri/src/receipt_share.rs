use base64::Engine;
use tauri::Manager;

const MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;

fn decode_receipt(encoded: &str) -> Result<Vec<u8>, String> {
    if encoded.len() > MAX_IMAGE_BYTES * 4 / 3 + 4 {
        return Err("Receipt image is too large to share (maximum 12 MB).".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded).map_err(|_| "Invalid receipt image encoding.")?;
    if bytes.len() > MAX_IMAGE_BYTES || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Expected a PNG receipt image up to 12 MB.".into());
    }
    Ok(bytes)
}

/// Opens Windows Share, not a delivery confirmation. Recipient selection stays in WhatsApp.
#[tauri::command]
pub async fn share_receipt_image(window: tauri::WebviewWindow, image_base64: String) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, image_base64);
        Err("Native receipt sharing requires Windows.".into())
    }
    #[cfg(target_os = "windows")]
    tauri::async_runtime::spawn_blocking(move || windows_share(window, image_base64))
        .await.map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
thread_local! {
    // Keep the request handler alive after showing the asynchronous share panel.
    static SHARE_HANDLER: std::cell::RefCell<Option<(windows::ApplicationModel::DataTransfer::DataTransferManager, i64)>> = const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "windows")]
fn windows_share(window: tauri::WebviewWindow, encoded: String) -> Result<(), String> {
    use windows::{
        core::{factory, AgileReference, Interface, HSTRING},
        ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager},
        Foundation::TypedEventHandler,
        Storage::{IStorageItem, StorageFile},
        Storage::Streams::RandomAccessStreamReference,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
        Win32::UI::Shell::IDataTransferManagerInterop,
    };
    let bytes = decode_receipt(&encoded)?;
    let cache = window.app_handle().path().app_cache_dir().map_err(|e| e.to_string())?.join("receipt-sharing");
    std::fs::create_dir_all(&cache).map_err(|e| format!("Could not prepare receipt: {e}"))?;
    // Expire old private temporary receipts; never use the user's Downloads folder.
    if let Ok(entries) = std::fs::read_dir(&cache) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with("receipt-") {
                if let Ok(age) = entry.metadata().and_then(|m| m.modified()).and_then(|t| t.elapsed().map_err(std::io::Error::other)) {
                    if age.as_secs() > 86400 { let _ = std::fs::remove_file(entry.path()); }
                }
            }
        }
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos();
    let path = cache.join(format!("receipt-{stamp}.png"));
    std::fs::write(&path, bytes).map_err(|e| format!("Could not prepare receipt image: {e}"))?;
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|e| e.to_string())?;
    struct Apartment;
    impl Drop for Apartment { fn drop(&mut self) { unsafe { RoUninitialize() }; } }
    let _apartment = Apartment;
    // Resolve file off the UI thread; asynchronous storage operations may block here.
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.to_string_lossy().as_ref()))
        .and_then(|operation| operation.join()).map_err(|e| e.to_string())?;
    let file = AgileReference::new(&file).map_err(|e| e.to_string())?;
    let raw_hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    window.run_on_main_thread(move || {
        let hwnd = windows::Win32::Foundation::HWND(raw_hwnd as *mut std::ffi::c_void);
        let result = (|| -> windows::core::Result<()> {
            let interop: IDataTransferManagerInterop = factory::<DataTransferManager, IDataTransferManagerInterop>()?;
            let manager: DataTransferManager = unsafe { interop.GetForWindow(hwnd)? };
            SHARE_HANDLER.with(|previous| {
                if let Some((manager, token)) = previous.borrow_mut().take() { let _ = manager.RemoveDataRequested(token); }
            });
            let token = manager.DataRequested(&TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(move |_, args| {
                let file = file.resolve()?;
                let args = args.as_ref().ok_or_else(windows::core::Error::empty)?;
                let data = args.Request()?.Data()?;
                data.Properties()?.SetTitle(&HSTRING::from("Restaurant POS receipt"))?;
                let items: windows_collections::IIterable<IStorageItem> = vec![Some(file.cast::<IStorageItem>()?)].into();
                data.SetStorageItems(&items, true)?;
                data.SetBitmap(&RandomAccessStreamReference::CreateFromFile(&file)?)?;
                Ok(())
            }))?;
            SHARE_HANDLER.with(|previous| *previous.borrow_mut() = Some((manager, token)));
            unsafe { interop.ShowShareUIForWindow(hwnd) }
        })().map_err(|e| format!("Could not open Windows sharing: {e}"));
        let _ = send.send(result);
    }).map_err(|e| e.to_string())?;
    receive.recv_timeout(std::time::Duration::from_secs(15)).map_err(|e| format!("Windows sharing did not respond: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_receipt_payloads() {
        assert!(decode_receipt("not base64!").is_err());
        assert!(decode_receipt("aGVsbG8=").is_err());
        assert!(decode_receipt(&"A".repeat(MAX_IMAGE_BYTES * 4 / 3 + 8)).is_err());
        let encoded = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\nreceipt");
        assert!(decode_receipt(&encoded).is_ok());
    }
}
