use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub name: String,
    pub unit: String,
    pub stock_qty: f64,
    pub recipe_qty: f64,
    #[serde(default)]
    sort_order: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Warehouse {
    pub items: Vec<Item>,
    stock_logs: Vec<Value>,
    pack_logs: Vec<Value>,
    server_time: i64,
}

fn milli(n: f64) -> u64 {
    (n * 1000.).round() as u64
}

impl Warehouse {
    pub fn view(&self) -> Value {
        let mut items = self.items.clone();
        items.sort_by_key(|x| x.sort_order);
        let possible = |x: &Item| milli(x.stock_qty).checked_div(milli(x.recipe_qty));
        let limiting = items
            .iter()
            .filter_map(|i| possible(i).map(|n| (n, &i.id)))
            .min_by_key(|x| x.0);
        let ready = limiting.map_or(0, |x| x.0);
        let target = items.iter().filter_map(possible).max().unwrap_or(0);
        let rows: Vec<Value> = items
            .iter()
            .map(|i| {
                let mut row = json!(i);
                row["possible"] = json!(possible(i));
                row["shortage"] = json!(
                    (target * milli(i.recipe_qty)).saturating_sub(milli(i.stock_qty)) as f64
                        / 1000.
                );
                row
            })
            .collect();
        json!({"items":rows,"stockLogs":self.stock_logs,"packLogs":self.pack_logs,
          "ready":ready,"target":target,"incomplete":target-ready,"limiting":limiting.map(|x| x.1)})
    }

    pub fn request(
        &self,
        op: &str,
        body: &Value,
    ) -> Result<(&'static str, String, Value), &'static str> {
        const INVALID: &str = "اطلاعات واردشده را بررسی کنید.";
        let qty = |v: &Value, max: f64| {
            let n = v
                .as_f64()
                .filter(|n| (0.0..=max).contains(n))
                .ok_or(INVALID)?;
            Ok::<_, &'static str>(milli(n) as f64 / 1000.)
        };
        let find = |v: &Value| {
            self.items
                .iter()
                .find(|x| Some(x.id.as_str()) == v.as_str())
                .ok_or("کالا پیدا نشد. فهرست را به‌روز کنید.")
        };
        let note = body["note"].as_str().unwrap_or("").trim();
        match op {
            "create" | "edit" | "delete" => {
                let mut path = String::from("/items");
                if op != "create" {
                    let item = find(&body["id"])?;
                    if !item
                        .id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
                    {
                        return Err(INVALID);
                    }
                    path.push('/');
                    path.push_str(&item.id);
                    if op == "delete" {
                        return Ok(("DELETE", path, Value::Null));
                    }
                }
                let name = body["name"].as_str().unwrap_or("").trim();
                let unit = body["unit"].as_str().unwrap_or("");
                if name.is_empty()
                    || name.chars().count() > 60
                    || !matches!(unit, "kg" | "unit" | "bag" | "pack")
                {
                    return Err(INVALID);
                }
                let mut data =
                    json!({"name":name,"unit":unit,"recipeQty":qty(&body["recipeQty"],10000.)?});
                let stock = qty(&body["stockQty"], 1000000.)?;
                if op == "create" || stock != find(&body["id"])?.stock_qty {
                    data["stockQty"] = json!(stock);
                }
                Ok((if op == "create" { "POST" } else { "PUT" }, path, data))
            }
            "stock" | "pack" | "recipe" => {
                let mut rows = Vec::new();
                let mut seen = HashSet::new();
                for row in body["items"].as_array().ok_or(INVALID)? {
                    let i = find(&row["itemId"])?;
                    if !seen.insert(&i.id) {
                        return Err(INVALID);
                    }
                    if op == "recipe" {
                        rows.push(
                            json!({"itemId":i.id,"recipeQty":qty(&row["recipeQty"],10000.)?}),
                        );
                    } else {
                        let n = qty(&row["quantity"], 1000000.)?;
                        if n <= 0. {
                            return Err(INVALID);
                        }
                        if op == "pack" && n > i.stock_qty {
                            return Err("موجودی برای این بسته کافی نیست.");
                        }
                        let mut entry = json!({"itemId":i.id,"quantity":n});
                        if op == "stock" {
                            entry["note"] = json!("");
                        }
                        rows.push(entry);
                    }
                }
                if rows.is_empty() {
                    return Err("حداقل یک کالا انتخاب کنید.");
                }
                Ok(match op {
                    "stock" => (
                        "POST",
                        "/stock/add".into(),
                        json!({"entries":rows,"note":note}),
                    ),
                    "pack" => (
                        "POST",
                        "/pack/submit".into(),
                        json!({"items":rows,"note":note}),
                    ),
                    _ => ("PUT", "/recipe".into(), json!({"items":rows})),
                })
            }
            _ => Err(INVALID),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Warehouse {
        serde_json::from_value(json!({"items":[{"id":"a","name":"چای","unit":"kg","stockQty":0.3,"recipeQty":0.1},
          {"id":"b","name":"برنج","unit":"bag","stockQty":2.25,"recipeQty":1},
          {"id":"c","name":"روغن","unit":"unit","stockQty":0,"recipeQty":0}],"stockLogs":[],"packLogs":[],"serverTime":1})).unwrap()
    }
    #[test]
    fn capacity_and_shortages() {
        let mut w = sample();
        let v = w.view();
        assert_eq!(v["ready"], 2);
        assert_eq!(v["target"], 3);
        assert_eq!(v["incomplete"], 1);
        assert_eq!(v["limiting"], "b");
        assert_eq!(v["items"][1]["shortage"], 0.75);
        assert!(v["items"][2]["possible"].is_null());
        w.items.clear();
        assert_eq!(w.view()["ready"], 0);
    }
    #[test]
    fn partial_pack_and_batch() {
        let w = sample();
        let mut b = json!({"items":[{"itemId":"a","quantity":0.25}],"note":" ثبت "});
        assert_eq!(w.request("pack", &b).unwrap().1, "/pack/submit");
        assert_eq!(
            w.request("stock", &b).unwrap().2,
            json!({"entries":[{"itemId":"a","quantity":0.25,"note":""}],"note":"ثبت"})
        );
        b["items"][0]["quantity"] = json!(0.301);
        assert!(w.request("pack", &b).is_err());
        b["items"][0]["quantity"] = json!(0);
        assert!(w.request("stock", &b).is_err());
    }
    #[test]
    fn unchanged_stock_is_omitted() {
        let w = sample();
        let b = json!({"id":"a","name":"چای","unit":"kg","stockQty":0.3,"recipeQty":1});
        let (_, path, body) = w.request("edit", &b).unwrap();
        assert_eq!(path, "/items/a");
        assert!(body.get("stockQty").is_none());
    }
}
