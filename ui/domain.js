'use strict';
const domain = (() => {
  const digits = '۰۱۲۳۴۵۶۷۸۹';
  const fa = (value) =>
    String(value)
      .replace(/[0-9]/g, (d) => digits[d])
      .replaceAll('.', '٫');
  const format = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });
  const number = (n) => format.format(n ?? 0);
  const round = (n) => Math.round(n * 1000) / 1000;
  function parse(input, max = 1000000) {
    const s = String(input)
      .trim()
      .replace(/[۰-۹]/g, (x) => digits.indexOf(x))
      .replace(/[٠-٩]/g, (x) => x.charCodeAt(0) - 1632)
      .replace('٫', '.');
    if (!/^(?:[0-9]+[.]?[0-9]*|[.][0-9]+)$/.test(s) || +s > max) return NaN;
    return round(+s);
  }
  const dateFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  function date(ms) {
    if (!ms) return '—';
    const p = Object.fromEntries(dateFormat.formatToParts(ms).map((x) => [x.type, x.value]));
    return p.year + '/' + p.month + '/' + p.day + ' - ' + p.hour + ':' + p.minute;
  }
  function history(state) {
    const rows = [];
    const last = new Map();
    for (const log of [...state.stockLogs].sort((a, b) => b.createdAt - a.createdAt)) {
      if (!['add', 'adjust'].includes(log.type)) continue;
      const key = JSON.stringify([log.type, log.note || '']);
      let group = last.get(key);
      if (!group || group.createdAt - log.createdAt > 2000) {
        group = { type: log.type, note: log.note, createdAt: log.createdAt, items: [] };
        last.set(key, group);
        rows.push(group);
      }
      group.items.push({ name: log.itemName, unit: log.unit, quantity: log.delta });
    }
    for (const pack of state.packLogs) rows.push({ ...pack, type: pack.isComplete ? 'complete' : 'partial' });
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }
  function totals(state) {
    const byItem = new Map(state.items.map((x) => [x.id, { add: 0, pack: 0, adjust: 0 }]));
    for (const log of state.stockLogs) {
      const sums = byItem.get(log.itemId);
      if (sums && Object.hasOwn(sums, log.type))
        sums[log.type] = round(sums[log.type] + (log.type === 'pack' ? -log.delta : log.delta));
    }
    return byItem;
  }
  function preview(items, amounts) {
    let min = Infinity,
      limiting = null;
    items.forEach((x, i) => {
      const q = Math.round(amounts[i] * 1000);
      if (q > 0) {
        const count = Math.floor(Math.round(x.stockQty * 1000) / q);
        if (count < min) {
          min = count;
          limiting = x;
        }
      }
    });
    return { ready: limiting ? min : 0, limiting };
  }
  return { fa, number, parse, round, date, history, totals, preview };
})();
if (typeof module !== 'undefined') module.exports = domain;
