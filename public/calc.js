// Cálculos de la cartera. Todo en euros. Lo usan la app, el servidor y las pruebas.
// market[symbol] = { price, time, closes: [['2026-01-31', 12.3], ...] } ordenado por día; el último es el precio actual.
const EPS = 1e-9;

export function parseNum(text) {
  let s = String(text ?? '').replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : NaN;
}

export const byDate = (a, b) =>
  a.date.localeCompare(b.date) || (a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1);

const pad = (n) => String(n).padStart(2, '0');
export const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
export const addMonths = (ym, n) => {
  const t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};
export const dueDate = (ym, day) => `${ym}-${pad(Math.min(day, lastDay(ym)))}`;
export const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

// Último cierre conocido en ese día o antes.
export const priceAt = (closes, day) => closeAt(closes, day)?.[1] ?? null;
export function closeAt(closes, day) {
  let lo = 0, hi = closes.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (closes[m][0] <= day) lo = m + 1; else hi = m; }
  return lo ? closes[lo - 1] : null;
}
// Primer cierre en ese día o después: cuándo se ejecutaría una compra.
// Solo la cripto se compra en fin de semana.
export const firstClose = (closes, day, type) =>
  closes.find((c) => c[0] >= day && (type === 'CRYPTOCURRENCY' || new Date(c[0]).getUTCDay() % 6 !== 0)) ?? null;
// Pone un precio en directo sobre el histórico. Los días de cripto van en UTC.
export function withLive(m, live) {
  if (!live || live.time <= m.time) return m;
  const day = new Date(live.time).toISOString().slice(0, 10);
  return { ...live, closes: [...m.closes.filter((x) => x[0] < day), [day, live.price]] };
}
// Acerca los precios a los de Trade Republic. Se aplica también al pasado para no falsear hoy, semana o mes.
export function adjusted(market, adjust = {}) {
  return Object.fromEntries(Object.entries(market).map(([s, m]) => {
    const f = adjust[s];
    return [s, f ? { ...m, price: m.price * f, closes: m.closes.map(([d, v]) => [d, v * f]) } : m];
  }));
}
export const roundQty = (n) => Math.round(n * 1e6) / 1e6;

// Coste medio ponderado. Lanza un error si se vende más de lo que hay.
export function positions(ops) {
  const map = new Map();
  for (const op of [...ops].sort(byDate)) {
    let p = map.get(op.symbol);
    if (!p) map.set(op.symbol, (p = { symbol: op.symbol, qty: 0, cost: 0, bought: 0, sold: 0, first: op.date, ops: [] }));
    p.name = op.name; p.type = op.type; p.ops.push(op);
    if (op.side === 'buy') {
      p.qty += op.qty; p.cost += op.amount; p.bought += op.amount;
    } else {
      if (op.qty > p.qty + EPS) throw new Error(`El ${op.date.split('-').reverse().join('/')} no tenías tantas participaciones de ${op.name} para vender.`);
      p.cost -= p.cost * Math.min(1, op.qty / p.qty);
      p.qty -= op.qty; p.sold += op.amount;
      if (p.qty < EPS) p.qty = p.cost = 0;
    }
  }
  return [...map.values()];
}

export const PERIODS = ['day', 'week', 'month', 'year', 'all'];
// Día desde cuyo cierre se mide el periodo; null = desde el principio.
export function periodStart(period, today, closes) {
  if (period === 'day') return closes?.length > 1 ? closes[closes.length - 2][0] : null;
  if (period === 'week') return addDays(today, -7);
  if (period === 'month') return dueDate(addMonths(today.slice(0, 7), -1), +today.slice(8));
  if (period === 'year') return dueDate(addMonths(today.slice(0, 7), -12), +today.slice(8));
  return null;
}

// Ganancia del periodo = valor final − valor inicial − lo aportado + lo vendido en ese tiempo.
export function periodGain(p, m, period, today) {
  const from = periodStart(period, today, m.closes);
  let qty = 0, buys = 0, sells = 0;
  for (const o of p.ops) {
    const s = o.side === 'buy' ? 1 : -1;
    if (from && o.date <= from) qty += s * o.qty;
    else if (s > 0) buys += o.amount;
    else sells += o.amount;
  }
  if (qty < EPS) qty = 0;
  const c = qty ? closeAt(m.closes, from) ?? m.closes[0] : null;
  const start = c ? qty * c[1] : 0;
  // since: día real del precio con el que se compara; null si se compró dentro del periodo.
  return { gain: p.qty * m.price - start - buys + sells, base: start + buys, start, buys, sells, since: c?.[0] ?? null };
}

const ratio = (a, b) => (b > EPS ? a / b : 0);

export function portfolio(ops, market, today) {
  const all = positions(ops);
  const items = all.map((p) => {
    const m = market[p.symbol];
    const priced = !!m;
    const periods = {};
    for (const k of PERIODS) {
      const g = priced ? periodGain(p, m, k, today) : { gain: p.qty ? 0 : p.sold - p.bought, base: p.bought, start: 0, buys: p.bought, sells: p.sold, since: null };
      periods[k] = { ...g, pct: ratio(g.gain, g.base) };
    }
    return { ...p, priced, price: m?.price ?? null, time: m?.time ?? null, value: priced ? p.qty * m.price : p.cost, periods };
  });
  const sum = (f) => items.reduce((t, x) => t + f(x), 0);
  const periods = Object.fromEntries(PERIODS.map((k) => {
    const t = Object.fromEntries(['gain', 'base', 'start', 'buys', 'sells'].map((f) => [f, sum((x) => x.periods[k][f])]));
    return [k, { ...t, pct: ratio(t.gain, t.base) }];
  }));
  return {
    items: items.filter((x) => x.qty > 0).sort((a, b) => b.value - a.value),
    closed: items.filter((x) => x.qty === 0),
    value: sum((x) => x.value), put: sum((x) => x.bought - x.sold), periods,
    missing: items.some((x) => x.qty > 0 && !x.priced),
  };
}

// Valor y dinero aportado día a día, para el gráfico.
export function series(ops, market, from, today) {
  const sorted = [...ops].sort(byDate);
  if (!sorted.length) return [];
  let day = from && from > sorted[0].date ? from : sorted[0].date;
  const held = new Map(), out = [];
  let put = 0, i = 0;
  for (; day <= today; day = addDays(day, 1)) {
    for (; i < sorted.length && sorted[i].date <= day; i++) {
      const o = sorted[i], s = o.side === 'buy' ? 1 : -1;
      const h = held.get(o.symbol) ?? { qty: 0, last: 0 };
      h.qty += s * o.qty; h.last = o.amount / o.qty;
      held.set(o.symbol, h); put += s * o.amount;
    }
    let value = 0;
    for (const [sym, h] of held) value += h.qty * ((market[sym] && priceAt(market[sym].closes, day)) ?? h.last);
    out.push({ day, value, put });
  }
  return out;
}

export function byMonth(ops) {
  const m = {};
  for (const o of ops) if (o.side === 'buy') m[o.date.slice(0, 7)] = (m[o.date.slice(0, 7)] ?? 0) + o.amount;
  return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
}

// Crea las compras de los planes cuya fecha ya ha llegado y tiene precio.
export function runPlans(data, market, today) {
  const ops = [...data.ops];
  const plans = data.plans.map((plan) => {
    const m = market[plan.symbol];
    if (plan.paused || !m) return plan;
    let { next } = plan;
    for (; dueDate(next, plan.day) <= today; next = addMonths(next, 1)) {
      const c = firstClose(m.closes, dueDate(next, plan.day), plan.type);
      if (!c) break;
      const id = `${plan.id}:${next}`;
      if (!ops.some((o) => o.id === id)) {
        ops.push({ id, symbol: plan.symbol, name: plan.name, type: plan.type, side: 'buy', date: c[0], qty: roundQty(plan.amount / c[1]), amount: plan.amount, est: true });
      }
    }
    return next === plan.next ? plan : { ...plan, next };
  });
  return { changed: plans.some((p, i) => p !== data.plans[i]), ops, plans };
}
