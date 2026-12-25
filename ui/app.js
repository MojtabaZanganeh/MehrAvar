'use strict';
const { fa, number: num, parse, round, date } = domain;
const $ = (s) => document.querySelector(s);
const all = (s) => [...document.querySelectorAll(s)];
const app = $('#app'),
  modal = $('#modal'),
  busy = $('#busy');
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const units = { kg: 'کیلوگرم', unit: 'عدد', pack: 'بسته', bag: 'کیسه' };
const pages = {
  home: 'پیشخوان',
  stock: 'موجودی',
  pack: 'بسته‌بندی',
  reports: 'گزارش‌ها',
  settings: 'تنظیمات',
};
const types = {
  add: 'ثبت موجودی',
  adjust: 'اصلاح موجودی',
  complete: 'بسته‌بندی کامل',
  partial: 'بسته‌بندی جزئی',
};
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  stock: 'M3 21V8l9-5 9 5v13H3Z M7 21V11h10v10 M7 14h10M7 17h10',
  pack: 'M12 2 2.5 7v10L12 22l9.5-5V7L12 2Zm0 10 9.5-5M12 12 2.5 7M12 12v10M7.5 4.5l9.5 5V14',
  reports: 'M4 4v16h17M9 16v-5m5 5V5m5 11V8',
  settings: 'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h4m4 0h8M8 4h4v4H8zM14 10h4v4h-4zM8 16h4v4H8z',
  sync: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  user: 'M20 21a8 8 0 0 0-16 0M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  eye: 'M2 12q10-15 20 0-10 15-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  back: 'M20 12H4m7 7-7-7 7-7',
  close: 'M6 6l12 12m0-12L6 18',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  add: 'M12 4v15m6-6-6 6-6-6M4 21h16',
  adjust: 'M4 7h15l-4-4M20 17H5l4 4',
  edit: 'M4 20l1-5L17 3l4 4L9 19zM14 6l4 4',
  delete: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  check: 'M4 12l5 5L20 6',
  down: 'M6 9l6 6 6-6',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 6 5 5',
  partial: 'M12 3a9 9 0 1 1-9 9M3 8l1-2m3-2 1-1M12 8v5m0 3v.1',
  hello: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M9 9v1m6-1v1m-6 4q3 4 6 0',
};
const ic = (key, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key === 'complete' ? 'pack' : key]}"/></svg>`;
const h = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const btn = (action, title, icon = '', cls = '', extra = '') =>
  `<button type="button" data-act="${action}" class="${cls}" ${extra}>${icon ? ic(icon) : ''}${title}</button>`;
const mini = (action, icon, label, extra = '') =>
  btn(action, '', icon, 'mini', `aria-label="${label}" title="${label}" ${extra}`);
const brand = `<div class="brand"><img src="mark.svg" alt=""><div><b>مهرآور</b><small>سامانهٔ انبارداری</small></div></div>`;
const empty = (text) => `<div class="empty">${text}</div>`;
const amount = (q, unit) => `<bdi>${num(q)}</bdi> ${units[unit] || ''}`;
const options = (obj, value) =>
  Object.entries(obj)
    .map(([k, v]) => `<option value="${k}" ${value === k ? 'selected' : ''}>${v}</option>`)
    .join('');
const dt = (t) => `<bdi dir="ltr">${date(t)}</bdi>`;
let session = {},
  state,
  items = [],
  page = 'home',
  report = 'general',
  setting = 'recipe',
  filter = 'all',
  historyFilter = 'all',
  running = false,
  timeout,
  expiry;
function notice(msg, error = false) {
  const el = $('#notice');
  clearTimeout(timeout);
  el.textContent = msg;
  el.className = error ? 'error' : '';
  el.hidden = false;
  timeout = setTimeout(() => (el.hidden = true), 5000);
}
function fail(msg) {
  const target = modal.open ? $('#modal .errorbox') : $('#error');
  if (target) {
    target.textContent = msg;
    target.hidden = false;
    target.scrollIntoView({ block: 'nearest' });
  } else notice(msg, true);
}
function loading(on, label = 'در حال دریافت اطلاعات…') {
  running = on;
  busy.hidden = !on;
  app.inert = on;
  modal.inert = on;
  if (on) busy.innerHTML = `<span class="spinner"></span>${label}`;
}
async function call(op, data = {}, success = '') {
  if (running) return;
  const reading = ['open', 'sync', 'login', 'quick', 'logout', 'offline', 'health'].includes(op);
  const draft = ['create', 'sync'].includes(op) && $('#note') ? captureDraft() : null;
  const cover = modal.open;
  if (cover) modal.append(busy);
  loading(true, reading ? 'در حال بررسی اطلاعات…' : 'در حال ذخیرهٔ تغییرات…');
  try {
    const result = await invoke('action', { op, data });
    if (op === 'health') {
      notice(success);
      return;
    }
    if (cover) modal.close();
    session = result;
    state = result.state;
    items = state?.items || [];
    if (!session.active || op === 'login' || op === 'quick') {
      page = 'home';
      setting = 'recipe';
      report = 'general';
      filter = historyFilter = 'all';
    }
    if (!session.online && ['stock', 'pack'].includes(page)) page = 'home';
    if (['pack', 'stock'].includes(op) && session.online) page = 'home';
    clearTimeout(expiry);
    if (session.active) expiry = setTimeout(expire, Math.max(1, session.expires - Date.now() + 50));
    render();
    if (draft && $('#note')) restoreDraft(draft);
    if (result.warning) notice(result.warning, true);
    else if (success)
      notice(op === 'pack' ? (result.complete ? 'بستهٔ کامل ثبت شد.' : 'بستهٔ جزئی ثبت شد.') : success);
  } catch (e) {
    const msg = typeof e === 'string' && /[آ-ی]/.test(e) ? e : 'انجام درخواست ممکن نشد. دوباره تلاش کنید.';
    if (!app.childElementCount) app.innerHTML = empty('راه‌اندازی انجام نشد.') + btn('retry', 'تلاش دوباره');
    fail(msg);
  } finally {
    if (cover) document.body.append(busy);
    loading(false);
  }
}
function expire() {
  if (running) {
    expiry = setTimeout(expire, 500);
    return;
  }
  modal.close();
  call('open');
}
function captureDraft() {
  return {
    note: $('#note').value,
    quantities: new Map(
      all('main .entry').map((el, i) => [
        items[i].id,
        {
          value: el.querySelector('.qty').value,
          checked: el.querySelector('.pick')?.checked,
        },
      ]),
    ),
  };
}
function restoreDraft(draft) {
  $('#note').value = draft.note;
  all('main .entry').forEach((el, i) => {
    const saved = draft.quantities.get(items[i].id);
    if (!saved) return;
    el.querySelector('.qty').value = saved.value;
    if (el.querySelector('.pick')) el.querySelector('.pick').checked = saved.checked;
  });
  update();
}
async function init() {
  try {
    const font = await invoke('local_font');
    if (font) {
      const face = new FontFace('RaviLocal', 'url(data:font/ttf;base64,' + font + ')', { weight: '100 900' });
      document.fonts.add(await face.load());
    }
  } catch {}
  await call('open');
  if (session.active) await call('sync', { verify: true });
}
function login() {
  return `<section class="login"><div class="loginform"><form id="login">${brand}
<h1>ورود به حساب کاربری</h1><p>برای مدیریت انبار و بسته‌بندی وارد شوید.</p>
<label>نام کاربری<div class="field">${ic('user')}<input name="username" autocomplete="username" required value="${h(session.username)}" placeholder="نام کاربری خود را وارد کنید"></div></label>
<label>رمز عبور<div class="field">${ic('lock')}<input name="password" type="password" autocomplete="current-password" required placeholder="رمز عبور خود را وارد کنید">${mini('eye', 'eye', 'نمایش یا پنهان کردن رمز')}</div></label>
<div id="error" class="errorbox" hidden></div>
<button class="primary wide">ورود به مهرآور ${ic('back')}</button>${session.quick ? btn('quick', 'ورود سریع با تأیید ویندوز', 'hello', 'wide') : ''}<div class="connection-test">${btn('health', 'بررسی اتصال', 'sync', 'link')}${updates.button()}</div></form></div>
<div class="art"><img src="basket.svg" alt=""><h2>هر بسته، سهمی از مهربانی</h2><p>مدیریت موجودی و آماده‌سازی بسته‌های معیشتی</p></div></section>`;
}
function render() {
  if (!session.active) {
    app.innerHTML = login();
    return;
  }
  const offline = !session.online;
  if (!state) {
    app.innerHTML = `<div class="center">${brand}<h2>اطلاعات انبار دریافت نشد</h2><p>برای اولین دریافت، اتصال اینترنت را بررسی کنید.</p>${btn('sync', 'تلاش مجدد', 'sync', 'primary')}${btn('logout', 'خروج از حساب', 'logout')}${updates.button()}</div>`;
    return;
  }
  app.innerHTML = `<div class="layout"><aside>${brand}<nav>${Object.entries(pages)
    .filter(([k]) => !offline || !['stock', 'pack'].includes(k))
    .map(([k, v]) => btn(k, v, k, page === k ? 'current' : ''))
    .join('')}</nav>${updates.button()}
  <div class="account"><span class="avatar">${ic('user')}</span><div><strong>${h(session.username)}</strong><small class="conn ${offline ? 'off' : ''}">${offline ? 'آفلاین' : 'متصل'}</small></div>${mini('logout', 'logout', 'خروج از حساب')}</div></aside>
  <main><header><h1>${pages[page]}</h1><div class="row muted">${ic('calendar', 18)}${dt(Date.now()).split(' - ')[0]}</bdi> ${btn('sync', 'به‌روزرسانی', 'sync', 'refresh')}</div></header>
  ${offline ? `<div class="warning">حالت آفلاین · فقط نمایش اطلاعات <span>آخرین دریافت &nbsp; ${dt(session.synced)}</span></div>` : ''}
  <div id="error" class="errorbox" hidden></div><div id="content">${{ home, stock: () => batch(false), pack: () => batch(true), reports, settings }[page]()}</div></main></div>`;
  if (page === 'stock' || page === 'pack' || page === 'settings') update();
}
function limit() {
  const item = items.find((x) => x.id === state.limiting);
  return item ? `محدودترین قلم <b>${h(item.name)}</b>` : 'هنوز معیاری برای بسته تعریف نشده است.';
}
function home() {
  return `<div class="stats"><section class="ready"><div><div class="row">${ic('pack', 23)} بسته‌های کامل آماده</div><strong>${num(state.ready)} <small>بسته</small></strong>
  <progress value="${state.ready}" max="${state.target || 1}"></progress><div>${limit()}</div></div><img src="basket.svg" alt=""></section>
  <button class="shortage" data-act="shortages"><div class="row">${ic('partial', 23)} بسته‌های ناقص</div><strong>${num(state.incomplete)} <small>بسته</small></strong><span>مشاهدهٔ کسری اقلام ${ic('back', 17)}</span></button></div>
  ${session.online ? `<div class="row actions">${btn('pack', 'شروع بسته‌بندی', 'pack', 'primary')}${btn('stock', 'افزودن موجودی', 'plus')}</div>` : ''}
  <div class="columns"><section class="card"><div class="top"><h2>وضعیت موجودی</h2><select id="filter" aria-label="فیلتر موجودی">${options({ all: 'همهٔ اقلام', low: 'دارای کسری', zero: 'ناموجود', other: 'خارج از معیار' }, filter)}</select></div><div id="inventory">${inventory()}</div></section>
  <section class="card"><div class="top"><h2>آخرین فعالیت‌ها</h2>${btn('history', 'مشاهده همه', 'back', 'link')}</div>${activities(5)}</section></div>`;
}
function inventory() {
  const list = items.filter(
    (x) =>
      filter === 'all' ||
      (filter === 'low' && x.shortage > 0) ||
      (filter === 'zero' && !x.stockQty) ||
      (filter === 'other' && !x.recipeQty),
  );
  if (!list.length) return empty('کالایی در این فهرست نیست.');
  return `<table><thead><tr><th>نام کالا</th><th>موجودی فعلی</th><th>قابل تهیه</th></tr></thead><tbody>${list.map((x) => `<tr><td>${h(x.name)}</td><td>${amount(x.stockQty, x.unit)}</td><td><span class="tag ${x.possible === null ? 'gray' : x.shortage ? 'amber' : ''}">${x.possible === null ? 'خارج از معیار' : num(x.possible) + ' بسته'}</span></td></tr>`).join('')}</tbody></table>`;
}
function lines(rows) {
  return rows
    .map((x) => `<div class="line"><span>${h(x.name)}</span><b>${amount(x.quantity, x.unit)}</b></div>`)
    .join('');
}
function activities(count) {
  const list = domain
    .history(state)
    .filter((x) => count || historyFilter === 'all' || x.type === historyFilter)
    .slice(0, count || Infinity);
  return (
    list
      .map(
        (x) =>
          `<details><summary><span class="badge ${x.type}">${ic(x.type, 18)}</span><div><b>${types[x.type]}</b><small>${dt(x.createdAt)} · ${num(x.items.length)} قلم</small></div>${ic('down', 16)}</summary><div class="detail">${lines(x.items)}${x.note ? `<p>${h(x.note)}</p>` : ''}</div></details>`,
      )
      .join('') || empty('هنوز فعالیتی ثبت نشده است.')
  );
}
function stepper(value, label = 'مقدار', max = 1000000) {
  return `<div class="stepper" dir="ltr">${mini('minus', 'minus', 'کاهش')}<input class="qty" inputmode="decimal" aria-label="${h(label)}" data-max="${max}" value="${fa(value)}">${mini('plus', 'plus', 'افزایش')}</div>`;
}
const field = (x, i) =>
  `<div class="item"><b>${h(x.name)}</b><small>موجودی &nbsp; ${amount(x.stockQty, x.unit)}</small></div>`;
function batch(pack) {
  const title = pack ? 'اقلام این بسته' : 'ثبت موجودی ورودی';
  return `<div class="batch"><section class="card"><div class="top"><h2>${title}</h2>${pack ? btn('select', 'انتخاب اقلام معیار', 'check', 'link') : btn('create', 'کالای جدید', 'plus', 'link')}</div>
 ${
   items
     .map(
       (
         x,
         i,
       ) => `<div class="entry" data-i="${i}">${pack ? `<input type="checkbox" aria-label="${h(x.name)}" class="pick">` : ''}${field(x, i)}
 ${!pack ? `<div class="chips">${[0.25, 1, 5, 10].map((n) => btn('chip', '+' + fa(n), '', 'chip', `data-n="${n}"`)).join('')}</div>` : ''}
 ${stepper(pack ? x.recipeQty || 1 : 0, x.name)}<span class="unit">${units[x.unit]}</span></div>`,
     )
     .join('') || empty('ابتدا یک کالا به انبار اضافه کنید.')
 }</section>
 <section class="card sticky"><h2>خلاصهٔ ثبت</h2><p id="summary"></p><div id="selected"></div><label>یادداشت <span class="muted">(اختیاری)</span><textarea id="note" placeholder="توضیحات این ثبت…" rows="3"></textarea></label>
 ${btn('submit', pack ? 'ثبت بسته‌بندی' : 'ثبت موجودی', pack ? 'pack' : 'check', 'primary wide')}${btn('reset', 'پاک کردن فرم', '', 'link wide')}</section></div>`;
}
function batchData() {
  const rows = [],
    errors = [];
  all('.entry').forEach((el, i) => {
    const x = items[i],
      value = parse(el.querySelector('.qty').value),
      pick = el.querySelector('.pick');
    const selected = pick ? pick.checked : value !== 0;
    const invalid = selected && (!Number.isFinite(value) || value <= 0 || (pick && value > x.stockQty));
    el.classList.toggle('invalid', !!invalid);
    el.classList.toggle('chosen', selected);
    if (invalid) errors.push(x.name + (pick && value > x.stockQty ? ' · موجودی ناکافی' : ' · مقدار نامعتبر'));
    else if (selected) rows.push({ ...x, itemId: x.id, quantity: value });
  });
  return { rows, errors };
}
function update() {
  if ($('#selected')) {
    const { rows, errors } = batchData();
    const required = items.filter((x) => x.recipeQty > 0);
    const complete = required.length && required.every((x) => rows.some((y) => y.id === x.id));
    $('#summary').textContent =
      num(rows.length) +
      ' قلم انتخاب شده' +
      (page === 'pack' && rows.length ? (complete ? ' · بستهٔ کامل' : ' · بستهٔ جزئی') : '');
    $('#selected').innerHTML =
      lines(rows) + errors.map((x) => `<div class="errorbox">${h(x)}</div>`).join('');
    $('[data-act="submit"]').disabled = !rows.length || !!errors.length;
  }
  if ($('#preview')) {
    const values = all('main .qty').map((el) => parse(el.value, 10000));
    const { ready, limiting } = domain.preview(items, values);
    const invalid = values.some(Number.isNaN);
    $('#preview').innerHTML = invalid
      ? 'مقدار هر قلم باید بین ۰ و ۱۰٬۰۰۰ باشد.'
      : `<b>${num(ready)} بستهٔ کامل</b>${limiting ? ' · محدودترین قلم ' + h(limiting.name) : ' · بدون اقلام معیار'}`;
    $('[data-act="save-recipe"]').disabled = invalid || !values.length;
  }
}
function tabs(obj, active) {
  return `<div class="tabs">${Object.entries(obj)
    .map(([key, v]) => btn(key, v, '', key === active ? 'active' : ''))
    .join('')}</div>`;
}
function reports() {
  const bar = tabs({ general: 'گزارش کلی', history: 'تاریخچه ثبت' }, report);
  if (report === 'history')
    return (
      bar +
      `<section class="card"><div class="top"><h2>تاریخچه ثبت</h2><select id="historyFilter" aria-label="نوع فعالیت">${options({ all: 'همهٔ فعالیت‌ها', ...types }, historyFilter)}</select></div><div id="historyRows">${activities()}</div></section>`
    );
  const totals = domain.totals(state),
    packs = state.packLogs.filter((x) => x.isComplete).length;
  return (
    bar +
    `<div class="metrics">${[
      ['بستهٔ آماده', state.ready],
      ['بستهٔ ناقص', state.incomplete],
      ['ثبت کامل', packs],
      ['ثبت جزئی', state.packLogs.length - packs],
    ]
      .map(([label, n]) => `<div class="card">${label}<strong>${num(n)}</strong></div>`)
      .join('')}</div>
 <div class="info">${limit()} ${state.limiting ? ' · با موجودی فعلی حداکثر ' + num(state.ready) + ' بستهٔ کامل آماده می‌شود.' : ''}</div>
 <section class="card"><h2>گزارش کالاها</h2><p>ورودی، مصرف و اصلاح از آخرین ${num(state.stockLogs.length)} گردش انبار و تعداد ثبت‌ها از آخرین ${num(state.packLogs.length)} بسته‌بندی محاسبه شده‌اند.</p>
 <table><thead><tr><th>کالا</th><th>واحد</th><th>موجودی</th><th>ورودی</th><th>مصرف</th><th>اصلاح</th><th>کسری برای ${num(state.target)} بسته</th></tr></thead><tbody>
 ${items
   .map((x) => {
     const t = totals.get(x.id);
     return `<tr><td>${h(x.name)}</td><td>${units[x.unit]}</td>${[x.stockQty, t.add, t.pack, t.adjust, x.shortage].map((n) => `<td><bdi>${num(n)}</bdi></td>`).join('')}</tr>`;
   })
   .join('')}</tbody></table></section>`
  );
}
function settings() {
  const account = `<section class="card"><h2>حساب کاربری</h2><div class="line"><div><b>ورود سریع با تأیید ویندوز</b><small>${session.quick ? 'فعال است' : 'غیرفعال است'} · پس از پایان نشست، هویت شما در ویندوز تأیید می‌شود.</small></div>${session.online ? btn(session.quick ? 'disable' : 'enable', session.quick ? 'غیرفعال کردن' : 'فعال کردن', 'hello') : ''}</div><div class="line"><span>${h(session.username)}</span>${btn('logout', 'خروج از حساب', 'logout', 'danger')}</div></section>`;
  if (!session.online) return account;
  const bar = tabs({ recipe: 'معیار بسته کامل', manage: 'مدیریت اقلام', account: 'حساب کاربری' }, setting);
  if (setting === 'account') return bar + account;
  if (setting === 'manage')
    return (
      bar +
      `<section class="card"><div class="top"><h2>کالاهای انبار</h2>${btn('create', 'کالای جدید', 'plus', 'primary')}</div>${items.map((x, i) => `<div class="entry" data-i="${i}">${field(x, i)}<span>سهم هر بسته &nbsp; ${amount(x.recipeQty, x.unit)}</span>${btn('edit', 'ویرایش', 'edit')}${mini('delete', 'delete', 'حذف کالا')}</div>`).join('')}</section>`
    );
  return (
    bar +
    `<section class="card"><h2>سهم هر کالا در یک بسته</h2><p>با مقدار صفر، کالا از معیار بستهٔ کامل خارج می‌شود.</p><div class="top info"><div id="preview"></div>${btn('save-recipe', 'ذخیرهٔ معیار', 'check', 'primary')}</div>
 ${items.map((x, i) => `<div class="entry" data-i="${i}">${field(x, i)}${stepper(x.recipeQty, x.name, 10000)}<span class="unit">${units[x.unit]}</span></div>`).join('')}</section>`
  );
}
let confirmFn;
function dialog(title, body, action, fn, danger = false) {
  confirmFn = fn;
  modal.innerHTML = `<form id="dialog"><div class="top"><h2>${title}</h2>${mini('close', 'close', 'بستن')}</div>${body}<div class="errorbox" hidden></div><footer>${fn ? `<button class="${danger ? 'danger' : 'primary'}">${action}</button>` : ''}${btn('close', fn ? 'انصراف' : 'بستن')}</footer></form>`;
  modal.showModal();
}
function editItem(i) {
  const x = items[i];
  dialog(
    x ? 'ویرایش کالا' : 'افزودن کالای جدید',
    `<label>نام کالا<input id="itemName" maxlength="60" value="${h(x?.name)}" required></label><label>واحد<select id="unit">${options(units, x?.unit)}</select></label>
 <div class="line">سهم هر بسته ${stepper(x?.recipeQty ?? 1, 'سهم هر بسته', 10000)}</div><div class="line">${x ? 'موجودی فعلی' : 'موجودی اولیه'} ${stepper(x?.stockQty ?? 0, 'موجودی')}</div>`,
    'ذخیرهٔ کالا',
    () => {
      const name = $('#itemName').value.trim(),
        [recipeQty, stockQty] = all('#modal .qty').map((el) => parse(el.value, +el.dataset.max));
      if (!name || ![recipeQty, stockQty].every(Number.isFinite))
        return fail('نام و مقادیر کالا را بررسی کنید.');
      call(
        x ? 'edit' : 'create',
        { id: x?.id, name, unit: $('#unit').value, recipeQty, stockQty },
        'کالا ذخیره شد.',
      );
    },
  );
}
function requestBatch() {
  const { rows, errors } = batchData();
  if (errors.length || !rows.length) return;
  const note = $('#note').value.trim(),
    pack = page === 'pack';
  dialog(
    pack ? 'تأیید بسته‌بندی' : 'تأیید ثبت موجودی',
    `<p>${pack ? 'این مقادیر از انبار کسر می‌شوند.' : 'این مقادیر به انبار اضافه می‌شوند.'}</p>${lines(rows)}${note ? '<p>' + h(note) + '</p>' : ''}`,
    'تأیید و ثبت',
    () =>
      call(
        page,
        { items: rows.map(({ itemId, quantity }) => ({ itemId, quantity })), note },
        'موجودی ثبت شد.',
      ),
  );
}
function changeQuantity(button, n) {
  const el = (button.closest('.stepper') || button.closest('.entry')).querySelector('.qty');
  const value = parse(el.value, +el.dataset.max);
  el.value = fa(Math.max(0, Math.min(+el.dataset.max, round((Number.isFinite(value) ? value : 0) + n))));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || running) return;
  const key = b.dataset.act,
    i = Number(b.closest('.entry')?.dataset.i),
    x = items[i];
  if (Object.hasOwn(pages, key)) {
    page = key;
    render();
    return;
  }
  switch (key) {
    case 'updates':
      updates.open();
      break;
    case 'health':
      call('health', {}, 'اتصال برقرار است.');
      break;
    case 'retry':
      init();
      break;
    case 'sync':
      call('sync', {}, 'اطلاعات به‌روز شد.');
      break;
    case 'eye': {
      const el = $('[name=password]');
      el.type = el.type === 'password' ? 'text' : 'password';
      break;
    }
    case 'quick':
      call('quick');
      break;
    case 'logout':
      dialog(
        'خروج از حساب',
        '<p>نشست، ورود سریع و نسخهٔ آفلاین اطلاعات از این رایانه پاک می‌شوند.</p>',
        'خروج',
        () => call('logout'),
        true,
      );
      break;
    case 'enable':
      dialog(
        'فعال کردن ورود سریع',
        '<p>رمز عبور به‌صورت رمزگذاری‌شده در حساب ویندوز شما ذخیره می‌شود. برای ورود بعدی، تأیید هویت ویندوز لازم است.</p><label>رمز عبور<input type="password" id="password" required></label>',
        'تأیید هویت',
        () => call('enable', { password: $('#password').value }, 'ورود سریع فعال شد.'),
      );
      break;
    case 'disable':
      call('disable', {}, 'ورود سریع غیرفعال شد.');
      break;
    case 'close':
      modal.close();
      break;
    case 'shortages':
      dialog(
        'کسری اقلام',
        `<p>برای تکمیل ${num(state.target)} بسته</p>` +
          (lines(items.filter((x) => x.shortage > 0).map((x) => ({ ...x, quantity: x.shortage }))) ||
            empty('کسری وجود ندارد.')),
      );
      break;
    case 'general':
    case 'history':
      report = key;
      page = 'reports';
      render();
      break;
    case 'recipe':
    case 'manage':
    case 'account':
      setting = key;
      render();
      break;
    case 'plus':
    case 'minus':
    case 'chip':
      changeQuantity(b, key === 'chip' ? +b.dataset.n : key === 'plus' ? 0.25 : -0.25);
      break;
    case 'create':
    case 'edit':
      editItem(i);
      break;
    case 'delete':
      dialog(
        'حذف کالا',
        `<p>«${h(x.name)}» و گردش موجودی آن حذف می‌شوند. ادامه می‌دهید؟</p>`,
        'حذف کالا',
        () => call('delete', { id: x.id }, 'کالا حذف شد.'),
        true,
      );
      break;
    case 'select':
      all('.pick').forEach((el, index) => {
        el.checked = items[index].recipeQty > 0;
        el.closest('.entry').querySelector('.qty').value = fa(items[index].recipeQty || 1);
      });
      update();
      break;
    case 'submit':
      requestBatch();
      break;
    case 'reset':
      render();
      break;
    case 'save-recipe':
      call(
        'recipe',
        {
          items: all('main .qty').map((el, index) => ({
            itemId: items[index].id,
            recipeQty: parse(el.value, 10000),
          })),
        },
        'معیار بسته ذخیره شد.',
      );
      break;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'filter') {
    filter = e.target.value;
    $('#inventory').innerHTML = inventory();
  }
  if (e.target.id === 'historyFilter') {
    historyFilter = e.target.value;
    $('#historyRows').innerHTML = activities();
  }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.matches('.qty')) {
    const pick = el.closest('.entry')?.querySelector('.pick');
    if (pick) pick.checked = true;
    el.setAttribute('aria-invalid', String(Number.isNaN(parse(el.value, +el.dataset.max))));
  }
  if (el.matches('.qty,.pick')) update();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (running) return;
  if (e.target.id === 'login') call('login', Object.fromEntries(new FormData(e.target)));
  if (e.target.id === 'dialog') confirmFn?.();
});
modal.addEventListener('cancel', (e) => {
  if (running) e.preventDefault();
});
modal.addEventListener('close', () => {
  if (modal.open) return;
  confirmFn = null;
  modal.replaceChildren();
});
window.addEventListener('offline', () => {
  if (session.active && session.online && !running) call('offline');
});
window.addEventListener('online', () => {
  if (session.active && !session.online && !running && !modal.open) call('sync', { verify: true });
});
init();
updates.check();
