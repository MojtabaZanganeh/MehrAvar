#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod api;
mod model;
mod platform;
mod updater;

use api::{Api, BAD, EXPIRED, NETWORK, SERVICE};
use model::Warehouse;
use platform::{protect, STORAGE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use tokio::sync::Mutex;

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[derive(Default, Serialize, Deserialize)]
struct Session {
    username: String,
    token: String,
    expires: i64,
    quick: Option<Vec<u8>>,
    snapshot: Option<Warehouse>,
    synced: i64,
    #[serde(skip)]
    online: bool,
}

impl Session {
    fn active(&self) -> bool {
        self.expires > now() && !self.token.is_empty()
    }
    fn view(&self) -> Value {
        let mut out =
            json!({"username":self.username,"quick":self.quick.is_some(),"active":self.active()});
        if self.active() {
            out["expires"] = json!(self.expires);
            out["synced"] = json!(self.synced);
            out["online"] = json!(self.online);
            out["state"] = json!(self.snapshot.as_ref().map(Warehouse::view));
        }
        out
    }
    fn persist(&self, path: &std::path::Path) -> Result<(), &'static str> {
        platform::save(path, &serde_json::to_vec(self).map_err(|_| STORAGE)?)
    }
    fn update(&mut self, value: Value) -> Result<(), &'static str> {
        self.snapshot = Some(serde_json::from_value(value).map_err(|_| BAD)?);
        self.synced = now();
        self.online = true;
        Ok(())
    }
}

struct App {
    api: Api,
    session: Mutex<Session>,
    path: PathBuf,
}

impl App {
    async fn execute(
        &self,
        s: &mut Session,
        op: &str,
        data: Value,
        window: &tauri::WebviewWindow,
    ) -> Result<Value, &'static str> {
        let mut message = None;
        match op {
            "open" => return Ok(s.view()),
            "health" => {
                let health = self.api.call("GET", "/health", "", Value::Null).await?;
                if health["ok"] != true {
                    return Err(SERVICE);
                }
                return Ok(s.view());
            }
            "logout" => {
                if let Err(e) = fs::remove_file(&self.path) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        return Err(STORAGE);
                    }
                }
                *s = Session::default();
                return Ok(s.view());
            }
            "login" | "quick" => {
                let (user, pass) = if op == "quick" {
                    let encrypted = s.quick.as_ref().ok_or("ورود سریع فعال نیست.")?;
                    platform::hello(window).await?;
                    (
                        s.username.clone(),
                        String::from_utf8(protect(encrypted, false)?).map_err(|_| STORAGE)?,
                    )
                } else {
                    (
                        data["username"].as_str().unwrap_or("").trim().to_string(),
                        data["password"].as_str().unwrap_or("").to_string(),
                    )
                };
                let auth = self.api.login(&user, &pass).await?;
                let username = auth["username"].as_str().ok_or(BAD)?.to_owned();
                let expires = auth["expiresAt"]
                    .as_i64()
                    .filter(|n| *n > now())
                    .ok_or("ساعت و تاریخ رایانه را بررسی کنید.")?;
                let token = auth["token"]
                    .as_str()
                    .filter(|v| !v.is_empty())
                    .ok_or(BAD)?
                    .to_owned();
                if s.username != username {
                    *s = Session::default();
                }
                if s.quick.is_some() && op == "login" {
                    s.quick = Some(protect(pass.as_bytes(), true)?);
                }
                s.username = username;
                s.token = token;
                s.expires = expires;
                s.online = false;
            }
            _ if !s.active() => return Err(EXPIRED),
            "offline" => {
                s.online = false;
                return Ok(s.view());
            }
            "sync" => {}
            "disable" => {
                s.quick = None;
                s.persist(&self.path)?;
                return Ok(s.view());
            }
            _ if !s.online => return Err("در حالت آفلاین امکان تغییر اطلاعات وجود ندارد."),
            "enable" => {
                let pass = data["password"].as_str().unwrap_or("");
                let auth = self.api.login(&s.username, pass).await?;
                if auth["username"].as_str() != Some(&s.username) {
                    return Err(BAD);
                }
                platform::hello(window).await?;
                s.quick = Some(protect(pass.as_bytes(), true)?);
                if let Err(e) = s.persist(&self.path) {
                    s.quick = None;
                    return Err(e);
                }
                return Ok(s.view());
            }
            _ => {
                let (method, path, body) = s.snapshot.as_ref().ok_or(BAD)?.request(op, &data)?;
                let mut response = self.api.call(method, &path, &s.token, body).await?;
                s.update(response["state"].take())?;
                let mut view = s.view();
                view["complete"] = response["isComplete"].take();
                if s.persist(&self.path).is_err() {
                    view["warning"] = json!(STORAGE);
                }
                return Ok(view);
            }
        }
        let sync = async {
            if op == "sync" && data["verify"] == true {
                let v = self
                    .api
                    .call("GET", "/auth/verify", &s.token, Value::Null)
                    .await?;
                if v["valid"] != true || v["username"] != s.username {
                    return Err(EXPIRED);
                }
                s.expires = v["expiresAt"].as_i64().ok_or(BAD)?;
            }
            let state = self
                .api
                .call("GET", "/state", &s.token, Value::Null)
                .await?;
            s.update(state)
        }
        .await;
        match sync {
            Err(EXPIRED) => return Err(EXPIRED),
            Err(e) => {
                s.online = false;
                message = Some(e);
            }
            Ok(()) => {}
        }
        if s.persist(&self.path).is_err() {
            message = Some(STORAGE);
        }
        let mut view = s.view();
        view["warning"] = json!(message);
        Ok(view)
    }
}

#[tauri::command]
async fn action(
    app: tauri::State<'_, App>,
    window: tauri::WebviewWindow,
    op: String,
    data: Value,
) -> Result<Value, String> {
    let mut s = app
        .session
        .try_lock()
        .map_err(|_| "درخواست قبلی هنوز تمام نشده است.")?;
    match app.execute(&mut s, &op, data, &window).await {
        Err(EXPIRED) => {
            s.expires = 0;
            s.token.clear();
            s.online = false;
            if s.persist(&app.path).is_err() {
                let _ = fs::remove_file(&app.path);
            }
            let mut view = s.view();
            view["warning"] = json!("نشست پایان یافت. دوباره وارد شوید.");
            Ok(view)
        }
        Err(e @ (NETWORK | SERVICE | BAD))
            if matches!(
                op.as_str(),
                "stock" | "pack" | "recipe" | "create" | "edit" | "delete"
            ) =>
        {
            s.online = false;
            let mut view = s.view();
            view["warning"] = json!(format!(
                "{e} نتیجهٔ ثبت مشخص نیست. پیش از تکرار، تاریخچه را بررسی کنید."
            ));
            Ok(view)
        }
        result => result.map_err(str::to_owned),
    }
}

#[test]
fn session_restores_read_only_and_hides_expired_data() {
    let mut session = Session {
        username: "operator".into(),
        token: "example".into(),
        expires: now() + 60_000,
        ..Default::default()
    };
    let empty = json!({"items":[],"stockLogs":[],"packLogs":[],"serverTime":0});
    session.update(empty).unwrap();
    let saved = serde_json::to_vec(&session).unwrap();
    let mut restored: Session = serde_json::from_slice(&saved).unwrap();
    assert_eq!(restored.view()["online"], false);
    assert!(restored.view()["state"].is_object());
    assert!(restored.view().get("token").is_none());
    restored.expires = now() - 1;
    assert!(restored.view().get("state").is_none());
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_local_data_dir()?.join("warehouse.bin");
            let session = fs::read(&path)
                .ok()
                .and_then(|b| protect(&b, false).ok())
                .and_then(|data| serde_json::from_slice(&data).ok())
                .unwrap_or_default();
            app.manage(App {
                api: Api::new()?,
                session: Mutex::new(session),
                path,
            });
            Ok(())
        })
        .manage(updater::Updater::default())
        .invoke_handler(tauri::generate_handler![
            action,
            platform::local_font,
            updater::update_version,
            updater::check_update,
            updater::download_update,
            updater::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start MehrAvar");
}
