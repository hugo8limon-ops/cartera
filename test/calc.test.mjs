import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../public/calc.js';
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
const { validate, save, load, exportCopy, importCopy } = await import('../public/datos.js');

const op = (o) => ({ id: 'x', symbol: 'A', name: 'A', type: 'ETF', side: 'buy', date: '2026-01-01', qty: 1, amount: 100, ...o });
const mk = (closes) => ({ price: closes.at(-1)[1], time: 0, closes });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const T = '2026-03-31';
const A = mk([['2026-01-01', 100], ['2026-02-28', 110], ['2026-03-24', 120], ['2026-03-30', 125], ['2026-03-31', 130]]);

test('números en formato español', () => {
  near(c.parseNum('1.234,56 €'), 1234.56); near(c.parseNum('0,5'), 0.5);
  assert.ok(Number.isNaN(c.parseNum('')) && Number.isNaN(c.parseNum('-3')));
});
test('fechas: fin de mes y cambio de año', () => {
  assert.equal(c.dueDate('2026-02', 31), '2026-02-28'); assert.equal(c.addMonths('2026-12', 1), '2027-01');
  assert.equal(c.addMonths('2026-01', -1), '2025-12'); assert.equal(c.periodStart('month', T), '2026-02-28');
});
test('ganancia de hoy, semana, mes y total', () => {
  const p = c.portfolio([op({ qty: 2, amount: 200 })], { A }, T).periods;
  near(p.day.gain, 10); near(p.day.pct, 5 / 125); near(p.week.gain, 20); near(p.month.gain, 40); near(p.all.gain, 60); near(p.all.pct, 0.3); near(p.year.gain, 60);
});
test('una aportación no cuenta como ganancia', () => {
  const p = c.portfolio([op({}), op({ date: '2026-03-31', qty: 1, amount: 130 })], { A }, T).periods;
  near(p.day.gain, 5); near(p.day.pct, 5 / 255); near(p.all.gain, 30);
});
test('ventas: coste medio y ganancia total', () => {
  const r = c.portfolio([op({ qty: 2, amount: 200 }), op({ side: 'sell', date: '2026-02-28', amount: 110 })], { A }, T);
  near(r.put, 90); near(r.value, 130); near(r.periods.all.gain, 40); near(r.items[0].cost, 100);
});
test('vendido del todo conserva la ganancia', () => {
  const r = c.portfolio([op({}), op({ side: 'sell', date: '2026-02-28', amount: 110 })], { A }, T);
  assert.equal(r.items.length, 0); near(r.periods.all.gain, 10); near(r.periods.day.gain, 0);
});
test('no deja vender de más', () => assert.throws(() => c.positions([op({}), op({ side: 'sell', qty: 2 })])));
test('gráfico', () => {
  const s = c.series([op({})], { A }, '2026-03-30', T);
  assert.deepEqual(s, [{ day: '2026-03-30', value: 125, put: 100 }, { day: T, value: 130, put: 100 }]);
});
const plan = (o) => ({ id: 'p', symbol: 'A', name: 'A', type: 'ETF', amount: 60, day: 31, next: '2026-02', ...o });
test('el plan crea las compras pendientes una sola vez', () => {
  const r = c.runPlans({ ops: [], plans: [plan({ type: 'CRYPTOCURRENCY' })] }, { A }, T);
  assert.deepEqual(r.ops.map((o) => [o.date, o.amount, o.est]), [['2026-02-28', 60, true], [T, 60, true]]);
  near(r.ops[0].qty, 0.545455); assert.equal(r.plans[0].next, '2026-04');
  assert.equal(c.runPlans(r, { A }, T).changed, false);
});
test('el plan espera al primer día con precio y respeta la pausa', () => {
  assert.equal(c.runPlans({ ops: [], plans: [plan({ next: '2026-03', day: 25 })] }, { A }, T).ops[0].date, '2026-03-30');
  assert.equal(c.runPlans({ ops: [], plans: [plan({ next: '2026-04', day: 3 })] }, { A }, '2026-04-04').ops.length, 0);
  assert.equal(c.runPlans({ ops: [], plans: [plan({ paused: true })] }, { A }, T).ops.length, 0);
});
test('en fin de semana solo se compra cripto', () => {
  const w = [['2026-12-05', 1], ['2026-12-06', 2], ['2026-12-07', 3]];
  assert.equal(c.firstClose(w, '2026-12-05', 'ETF')[0], '2026-12-07');
  assert.equal(c.firstClose(w, '2026-12-05', 'CRYPTOCURRENCY')[0], '2026-12-05');
});
test('precio en directo: cambia hoy o abre un día nuevo', () => {
  const m = { price: 2, time: Date.parse('2026-03-02T10:00Z'), closes: [['2026-03-01', 1], ['2026-03-02', 2]] };
  assert.deepEqual(c.withLive(m, { price: 3, time: Date.parse('2026-03-02T11:00Z') }).closes, [['2026-03-01', 1], ['2026-03-02', 3]]);
  assert.equal(c.withLive(m, { price: 3, time: Date.parse('2026-03-03T00:01Z') }).closes.length, 3);
  assert.equal(c.withLive(m, undefined), m);
});
test('ajuste: cambia el valor pero no los porcentajes del periodo', () => {
  const p = c.portfolio([op({ qty: 2, amount: 200 })], c.adjusted({ A }, { A: 0.99 }), T);
  near(p.value, 257.4); near(p.periods.day.pct, 0.04); assert.equal(A.price, 130);
});
test('balance: las cuentas del periodo cuadran y dicen de qué día parten', () => {
  const g = c.portfolio([op({ qty: 2, amount: 200 }), op({ date: '2026-03-30', amount: 125 })], { A }, T);
  const w = g.periods.week;
  near(w.start, 240); near(w.buys, 125); near(w.start + w.buys - w.sells + w.gain, g.value);
  assert.equal(g.items[0].periods.month.since, '2026-02-28'); assert.equal(g.items[0].periods.all.since, null);
});
test('guardado: valida, detecta cambios más recientes y la copia se recupera igual', async () => {
  const d = await save({ rev: 0, ops: [op({ fee: 1 })], plans: [plan({ next: '2099-01' })], adjust: { A: 0.99 } });
  assert.equal(d.rev, 1);
  await assert.rejects(save({ rev: 0, ops: [], plans: [] }), /recientes/);
  const copy = exportCopy(await load()), now = async () => exportCopy(await load());
  await save({ rev: 1, ops: [], plans: [] });
  await importCopy('Aquí tienes:\n' + copy.replace(/"/g, '\u201d') + '\nfin');
  assert.equal(await now(), copy); assert.equal((await load()).ops[0].fee, 1);
  await assert.rejects(importCopy('hola'), /no se puede leer/);
  assert.throws(() => validate({ ops: [op({ amount: 0 })], plans: [] }));
  assert.throws(() => validate({ ops: [op({})], plans: [], adjust: { A: 2 } }));
  assert.equal(await now(), copy);
});
