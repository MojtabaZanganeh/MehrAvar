'use strict';
const updates = (() => {
  const panel = document.getElementById('updates');
  let current,
    release,
    phase = 'idle',
    error = '',
    percent = 0;
  const version = (v) =>
    `<bdi dir="ltr">${h(
      v
        .split('.')
        .map((x) => fa(x))
        .join('.'),
    )}</bdi>`;
  function button() {
    const text =
      phase === 'ready'
        ? 'نصب نسخهٔ جدید'
        : phase === 'downloading'
          ? 'در حال دانلود'
          : release
            ? 'نسخهٔ جدید'
            : 'آپدیت برنامه';
    return btn('updates', text, 'download', 'link update-link' + (release ? ' available' : ''));
  }
  function render() {
    const link = $('.update-link');
    if (link) link.outerHTML = button();
    if (!panel.open) return;
    let message, label, next;
    const installing = phase === 'installing';
    switch (phase) {
      case 'checking':
        message = 'در حال بررسی آخرین نسخه در گیت‌هاب…';
        break;
      case 'current':
        message = 'مهرآور به‌روز است.';
        break;
      case 'available':
        message = `نسخهٔ ${version(release.version)} آمادهٔ دانلود است. حجم فایل ${num(release.size / 1048576)} مگابایت است.`;
        label = 'دانلود';
        next = download;
        break;
      case 'downloading':
        message = `در حال دانلود نسخهٔ ${version(release.version)}<progress aria-label="پیشرفت دانلود" value="${percent}" max="100"></progress><span id="percentage">${fa(percent)}٪</span>`;
        break;
      case 'ready':
        message = `فایل نسخهٔ ${version(release.version)} بررسی شد. با نصب، مهرآور بسته و دوباره باز می‌شود. تغییرات ذخیره‌نشده از دست می‌روند.</p><p>اگر از نسخهٔ قابل‌حمل استفاده می‌کنید، نسخهٔ جدید در حساب ویندوز شما نصب می‌شود و فایل قبلی باقی می‌ماند.`;
        label = 'نصب و اجرای مجدد';
        next = install;
        break;
      case 'installing':
        message = 'در حال اجرای نصب‌کننده…';
        break;
      default:
        message = h(error);
        label = 'تلاش دوباره';
        next = check;
    }
    panel.innerHTML = `<div class="top"><h2 id="update-title">به‌روزرسانی مهرآور</h2>${ic('download', 24)}</div>
    ${current ? `<small>نسخهٔ فعلی ${version(current)}</small>` : ''}
    <div role="status"><p>${message}</p></div><footer>${next ? `<button class="primary" type="button">${label}</button>` : ''}${installing ? '' : '<button type="button" class="dismiss">بستن</button>'}</footer>`;
    if (next) panel.querySelector('.primary').onclick = next;
    if (!installing) panel.querySelector('.dismiss').onclick = () => panel.close();
  }
  function failed(e) {
    phase = 'error';
    release = null;
    error = typeof e === 'string' && /[آ-ی]/.test(e) ? e : 'به‌روزرسانی انجام نشد. دوباره تلاش کنید.';
    render();
  }
  async function check() {
    phase = 'checking';
    release = null;
    render();
    try {
      const v = await invoke('update_version');
      if (typeof v !== 'string') throw new Error();
      current = v;
      release = await invoke('check_update');
      phase = release ? 'available' : 'current';
      render();
    } catch (e) {
      failed(e);
    }
  }
  async function download() {
    percent = 0;
    phase = 'downloading';
    render();
    try {
      const channel = new window.__TAURI__.core.Channel();
      channel.onmessage = (value) => {
        if (phase !== 'downloading') return;
        percent = value;
        if (panel.open) {
          panel.querySelector('progress').value = value;
          $('#percentage').textContent = value === 100 ? 'در حال بررسی فایل…' : fa(value) + '٪';
        }
      };
      await invoke('download_update', { onProgress: channel });
      phase = 'ready';
      render();
    } catch (e) {
      failed(e);
    }
  }
  async function install() {
    if (running) {
      failed('پس از پایان عملیات انبار دوباره تلاش کنید.');
      return;
    }
    phase = 'installing';
    render();
    try {
      await invoke('install_update');
    } catch (e) {
      failed(e);
    }
  }
  panel.addEventListener('cancel', (e) => {
    if (phase === 'installing') e.preventDefault();
  });
  function open() {
    panel.showModal();
    if (['current', 'error', 'idle', 'available'].includes(phase)) check();
    else render();
  }
  return { check, open, button };
})();
