use base64::{engine::general_purpose::STANDARD, Engine};
use std::{fs, path::Path};
use windows::{
    core::{factory, HSTRING, PCWSTR},
    Security::Credentials::UI::{
        UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
    },
    Win32::{
        Foundation::{LocalFree, HLOCAL, HWND},
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
        System::WinRT::IUserConsentVerifierInterop,
    },
};
use windows_future::IAsyncOperation;

pub const STORAGE: &str =
    "ذخیرهٔ اطلاعات روی این دستگاه انجام نشد. فضای دیسک و دسترسی پوشه را بررسی کنید.";

pub fn protect(data: &[u8], encrypt: bool) -> Result<Vec<u8>, &'static str> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len().try_into().map_err(|_| STORAGE)?,
        pbData: data.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI allocates the output using LocalAlloc. The input lives through the call.
    unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
        .map_err(|_| STORAGE)?;
        if output.pbData.is_null() {
            return Err(STORAGE);
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(bytes)
    }
}

pub fn save(path: &Path, data: &[u8]) -> Result<(), &'static str> {
    let tmp = path.with_extension("tmp");
    fs::create_dir_all(path.parent().ok_or(STORAGE)?).map_err(|_| STORAGE)?;
    fs::write(&tmp, protect(data, true)?)
        .and_then(|_| fs::rename(tmp, path))
        .map_err(|_| STORAGE)
}

pub async fn hello(window: &tauri::WebviewWindow) -> Result<(), &'static str> {
    const ERR: &str = "ورود سریع در دسترس نیست. تنظیمات تشخیص هویت ویندوز را بررسی کنید.";
    let available = UserConsentVerifier::CheckAvailabilityAsync()
        .map_err(|_| ERR)?
        .await
        .map_err(|_| ERR)?;
    if available != UserConsentVerifierAvailability::Available {
        return Err(ERR);
    }
    let operation: IAsyncOperation<UserConsentVerificationResult> = {
        let api: IUserConsentVerifierInterop =
            factory::<UserConsentVerifier, _>().map_err(|_| ERR)?;
        let hwnd = window.hwnd().map_err(|_| ERR)?;
        unsafe {
            api.RequestVerificationForWindowAsync(
                HWND(hwnd.0),
                &HSTRING::from("تأیید هویت برای مهرآور"),
            )
        }
        .map_err(|_| ERR)?
    };
    if operation.await.map_err(|_| ERR)? != UserConsentVerificationResult::Verified {
        return Err("هویت شما تأیید نشد.");
    }
    Ok(())
}

#[tauri::command]
pub fn local_font() -> Option<String> {
    let dir = std::env::current_exe().ok()?.parent()?.join("font");
    for name in ["ravi-vf.ttf", "ravi_vf.ttf"] {
        let path = dir.join(name);
        if fs::metadata(&path).is_ok_and(|m| m.len() < 8_000_000) {
            return fs::read(path).ok().map(|bytes| STANDARD.encode(bytes));
        }
    }
    None
}

#[test]
fn encrypted_roundtrip() {
    let input = b"test session";
    let blob = protect(input, true).unwrap();
    assert_ne!(blob.as_slice(), input);
    assert_eq!(protect(&blob, false).unwrap(), input);
}
