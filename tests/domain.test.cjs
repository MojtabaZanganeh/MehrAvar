const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../ui/domain.js');
test('Persian input and decimal precision', () => {
  assert.equal(d.parse('۱۲٫۲۵'), 12.25);
  assert.equal(d.parse('٠.٣٧٥'), 0.375);
  assert.equal(d.parse('0.1238'), 0.124);
  for (const bad of ['-1', 'NaN', '1e6', '10000.001', '', '.']) assert.ok(Number.isNaN(d.parse(bad, 10000)));
  assert.equal(d.number(1.125), '۱٫۱۳');
  assert.match(d.date(Date.UTC(2024, 2, 20, 12)), /^۱۴۰۳[/]۰۱[/]۰۱ - /);
});
test('stock groups span at most two seconds, packaging appears once', () => {
  const entry = (createdAt, type = 'add', note = 'a') => ({
    createdAt,
    type,
    note,
    itemId: 'a',
    delta: type === 'pack' ? -2 : 1,
  });
  const state = {
    items: [{ id: 'a' }],
    stockLogs: [
      entry(3000),
      entry(2999, 'adjust'),
      entry(1000),
      entry(999),
      entry(2998, 'add', 'b'),
      entry(2500, 'pack'),
    ],
    packLogs: [{ createdAt: 2500, isComplete: false, items: [] }],
  };
  const groups = d.history(state);
  assert.deepEqual(
    groups.map((x) => x.type),
    ['add', 'adjust', 'add', 'partial', 'add'],
  );
  assert.equal(groups[0].items.length, 2);
  assert.deepEqual(d.totals(state).get('a'), { add: 4, pack: 2, adjust: 1 });
});
test('recipe preview ignores disabled lines and avoids floating-point loss', () => {
  const items = [{ stockQty: 0.3 }, { stockQty: 0 }];
  assert.deepEqual(d.preview(items, [0.1, 0]), { ready: 3, limiting: items[0] });
  assert.deepEqual(d.preview(items, [0, 0]), { ready: 0, limiting: null });
});
