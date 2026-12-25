use reqwest::{Client, Method};
use serde_json::{json, Value};
use std::time::Duration;

const BASE: &str = "https://support-food-package.mojtaba-zanganeh-83.workers.dev/api";
pub const EXPIRED: &str = "expired";
pub const NETWORK: &str = "اتصال برقرار نشد. اینترنت را بررسی و دوباره تلاش کنید.";
pub const BAD: &str = "پاسخ کامل دریافت نشد. اطلاعات را دوباره دریافت کنید.";
pub const SERVICE: &str = "سرویس موقتاً در دسترس نیست. کمی بعد تلاش کنید.";

pub struct Api(Client);
impl Api {
    pub fn new() -> reqwest::Result<Self> {
        Client::builder()
            .timeout(Duration::from_secs(22))
            .connect_timeout(Duration::from_secs(9))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map(Self)
    }
    pub async fn call(
        &self,
        method: &str,
        path: &str,
        token: &str,
        body: Value,
    ) -> Result<Value, &'static str> {
        let mut req = self
            .0
            .request(
                Method::from_bytes(method.as_bytes()).map_err(|_| BAD)?,
                format!("{BASE}{path}"),
            )
            .header("Content-Type", "application/json");
        if !token.is_empty() {
            req = req.bearer_auth(token);
        }
        if !body.is_null() {
            req = req.json(&body);
        }
        let response = req.send().await.map_err(|_| NETWORK)?;
        match response.status().as_u16() {
            200..=299 => response.json().await.map_err(|_| BAD),
            400 | 422 => Err("مقادیر واردشده معتبر نیستند. نام و مقدار کالاها را بررسی کنید."),
            401 if path == "/auth/login" => Err("نام کاربری یا رمز عبور درست نیست."),
            401 | 403 => Err(EXPIRED),
            404 => Err("کالا پیدا نشد. اطلاعات را به‌روز کنید."),
            409 if path == "/pack/submit" => Err("موجودی کافی نیست. اطلاعات انبار را به‌روز کنید."),
            409 => Err("این تغییر با اطلاعات فعلی انبار سازگار نیست."),
            _ => Err(SERVICE),
        }
    }
    pub async fn login(&self, username: &str, password: &str) -> Result<Value, &'static str> {
        if username.is_empty() || password.is_empty() {
            return Err("نام کاربری و رمز عبور را وارد کنید.");
        }
        self.call(
            "POST",
            "/auth/login",
            "",
            json!({"username":username,"password":password}),
        )
        .await
    }
}
