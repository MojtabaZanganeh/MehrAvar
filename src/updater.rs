use reqwest::{redirect::Policy, Client};
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    os::windows::fs::OpenOptionsExt,
    process::Command,
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tempfile::TempDir;
use tokio::sync::Mutex;

const REPO: &str = "MojtabaZanganeh/MehrAvar";
const SETUP: &str = "MehrAvar-Setup-x64.exe";
const NETWORK: &str = "اتصال به گیت‌هاب برقرار نشد. اینترنت را بررسی و دوباره تلاش کنید.";
const INVALID: &str = "اطلاعات نصب‌کننده در ریلیز معتبر نیست.";
const CORRUPT: &str = "فایل دانلودشده با نسخهٔ منتشرشده مطابقت ندارد. دوباره دانلود کنید.";
const DISK: &str = "ذخیره یا خواندن نصب‌کننده ممکن نشد. فضای دیسک و دسترسی را بررسی کنید.";
const MISSING: &str = "ابتدا نسخهٔ جدید را بررسی و دانلود کنید.";

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct Update {
    version: String,
    size: u64,
    #[serde(skip)]
    url: String,
    #[serde(skip)]
    digest: String,
}

#[derive(Default)]
struct Pending {
    update: Option<Update>,
    download: Option<TempDir>,
}

#[derive(Default)]
pub struct Updater(Mutex<Pending>);

#[tauri::command]
pub fn update_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

fn select(release: Release, current: &str) -> Result<Option<Update>> {
    let tag = release.tag_name;
    let version = Version::parse(tag.strip_prefix('v').unwrap_or(&tag)).map_err(|_| INVALID)?;
    if release.draft || release.prerelease || !version.pre.is_empty() || !version.build.is_empty() {
        return Err(INVALID);
    }
    if version <= Version::parse(current).map_err(|_| INVALID)? {
        return Ok(None);
    }
    let asset = release
        .assets
        .into_iter()
        .find(|a| a.name == SETUP)
        .ok_or(INVALID)?;
    let url = format!("https://github.com/{REPO}/releases/download/{tag}/{SETUP}");
    let digest = asset
        .digest
        .as_deref()
        .and_then(|s| s.strip_prefix("sha256:"))
        .ok_or(INVALID)?;
    if asset.browser_download_url != url
        || !(1..=100 * 1024 * 1024).contains(&asset.size)
        || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(INVALID);
    }
    Ok(Some(Update {
        version: version.to_string(),
        size: asset.size,
        url,
        digest: digest.to_ascii_lowercase(),
    }))
}

fn client(seconds: u64) -> Result<Client> {
    Client::builder()
        .user_agent(concat!("MehrAvar/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() < 5
                && matches!(
                    attempt.url().host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(|_| NETWORK)
}

async fn latest(current: &str) -> Result<Option<Update>> {
    let response = client(20)?
        .get(format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    match response.status().as_u16() {
        200 => select(response.json().await.map_err(|_| INVALID)?, current),
        403 | 429 => Err("محدودیت درخواست گیت‌هاب فعال است. کمی بعد دوباره بررسی کنید."),
        404 => Err("ریلیز عمومی برای دریافت پیدا نشد."),
        _ => Err(NETWORK),
    }
}

#[tauri::command]
pub async fn check_update(state: State<'_, Updater>) -> Result<Option<Update>> {
    let mut pending = state.0.lock().await;
    *pending = Pending::default();
    pending.update = latest(update_version()).await?;
    Ok(pending.update.clone())
}

fn verify(file: &mut File, update: &Update) -> Result<()> {
    if file.metadata().map_err(|_| DISK)?.len() != update.size {
        return Err(CORRUPT);
    }
    let mut hash = Sha256::new();
    let mut buffer = [0; 32768];
    loop {
        let n = file.read(&mut buffer).map_err(|_| DISK)?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    let hex: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if hex != update.digest {
        return Err(CORRUPT);
    }
    Ok(())
}

async fn download(update: &Update, dir: &TempDir, progress: impl Fn(u32)) -> Result<()> {
    let mut response = client(180)?
        .get(&update.url)
        .send()
        .await
        .map_err(|_| NETWORK)?;
    if response.status() != 200 {
        return Err(NETWORK);
    }
    let path = dir.path().join(SETUP);
    let mut file = File::create_new(&path).map_err(|_| DISK)?;
    let mut size = 0;
    let mut last = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        size += chunk.len() as u64;
        if size > update.size {
            return Err(CORRUPT);
        }
        file.write_all(&chunk).map_err(|_| DISK)?;
        let percent = (size * 100 / update.size) as u32;
        if percent > last {
            progress(percent);
            last = percent;
        }
    }
    drop(file);
    verify(&mut File::open(path).map_err(|_| DISK)?, update)
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    state: State<'_, Updater>,
    on_progress: Channel<u32>,
) -> Result<()> {
    let mut pending = state.0.lock().await;
    pending.download = None;
    let update = pending.update.as_ref().ok_or(MISSING)?;
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|_| DISK)?
        .join("updates");
    fs::create_dir_all(&cache).map_err(|_| DISK)?;
    let dir = tempfile::tempdir_in(cache).map_err(|_| DISK)?;
    download(update, &dir, |percent| {
        let _ = on_progress.send(percent);
    })
    .await?;
    pending.download = Some(dir);
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, state: State<'_, Updater>) -> Result<()> {
    let mut pending = state.0.lock().await;
    let dir = pending.download.take().ok_or(MISSING)?;
    let path = dir.path().join(SETUP);
    // Allow reads, but hold off writes and deletion until Windows starts Setup.
    let mut file = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&path)
        .map_err(|_| DISK)?;
    verify(&mut file, pending.update.as_ref().ok_or(MISSING)?)?;
    Command::new(&path)
        .current_dir(dir.path())
        .args([
            "/SP-",
            "/SILENT",
            "/NORESTART",
            "/NORESTARTAPPLICATIONS",
            "/UPDATE=1",
        ])
        .spawn()
        .map_err(|_| "اجرای نصب‌کننده ممکن نشد. دسترسی ویندوز را بررسی کنید.")?;
    // Setup still needs its source executable after this process exits.
    let _ = dir.keep();
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(tag: &str) -> Release {
        Release {
            tag_name: tag.into(),
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                name: SETUP.into(),
                browser_download_url: format!(
                    "https://github.com/{REPO}/releases/download/{tag}/{SETUP}"
                ),
                size: 3,
                digest: Some(
                    "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
                        .into(),
                ),
            }],
        }
    }

    #[test]
    fn stable_upgrades_only() {
        assert!(select(sample("v1.10.0"), "1.9.9").unwrap().is_some());
        for tag in ["v1.1.0", "1.0.3"] {
            assert!(select(sample(tag), "1.1.0").unwrap().is_none());
        }
        for tag in ["v1.2.0-beta", "other", "v1.2.0+test"] {
            assert!(select(sample(tag), "1.1.0").is_err());
        }
    }

    #[test]
    fn rejects_untrusted_assets() {
        let mut r = sample("v2.0.0");
        r.assets[0].browser_download_url = "https://example.com/setup.exe".into();
        assert!(select(r, "1.1.0").is_err());
        let mut r = sample("v2.0.0");
        r.assets[0].digest = None;
        assert!(select(r, "1.1.0").is_err());
    }

    #[test]
    fn detects_replaced_or_truncated_download() {
        let u = select(sample("v2.0.0"), "1.1.0").unwrap().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETUP);
        for bytes in ["abc", "abd", "ab"] {
            fs::write(&path, bytes).unwrap();
            assert_eq!(
                verify(&mut File::open(&path).unwrap(), &u).is_ok(),
                bytes == "abc"
            );
        }
    }

    #[test]
    #[ignore = "requires a published GitHub release"]
    fn public_release_download() {
        tauri::async_runtime::block_on(async {
            let update = latest("0.0.0").await.unwrap().unwrap();
            let dir = tempfile::tempdir().unwrap();
            download(&update, &dir, |_| {}).await.unwrap();
            assert_eq!(update.version, update_version());
        });
    }
}
