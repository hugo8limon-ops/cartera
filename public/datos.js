// Todo lo que antes hacía el servidor, ahora en el propio móvil.
// Las inversiones se guardan solo en este dispositivo; de fuera únicamente llegan precios.
import { positions, runPlans, withLive } from './calc.js';

const KEY = 'inversiones.cartera';
const CB = 'https://api.exchange.coinbase.com';
const SYMBOL = /^(LS:\d{1,12}|[A-Za-z0-9.^=\-]{1,30})$/;
const TYPES = ['ETF', 'MUTUALFUND', 'EQUITY', 'CRYPTOCURRENCY'];
const isCrypto = (s) => /^[A-Z0-9]{1,15}-EUR$/.test(s);
const file = (s) => s.replace(/[^A-Za-z0-9.]/g, '_') + '.json';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };

export function validate(d) {
  const bad = (m) => { throw new Error(m); };
  if (!d || !Array.isArray(d.ops) || !Array.isArray(d.plans ?? []) || d.ops.length > 5000) bad('Esa copia no es válida.');
  const asset = (o) => {
    if (typeof o?.id !== 'string' || !o.id || typeof o.symbol !== 'string' || !SYMBOL.test(o.symbol) || typeof o.name !== 'string' || !TYPES.includes(o.type)) bad('Inversión no válida.');
    if (!(Number.isFinite(o.amount) && o.amount > 0)) bad('El dinero debe ser mayor que cero.');
    return { id: o.id.slice(0, 80), symbol: o.symbol, name: o.name.slice(0, 120), type: o.type, amount: o.amount };
  };
  const ops = d.ops.map((o) => {
    const a = asset(o);
    if (!['buy', 'sell'].includes(o.side)) bad('Operación no válida.');
    if (!/^\d{4}-\d\d-\d\d$/.test(o.date) || Number.isNaN(Date.parse(o.date))) bad('La fecha no es válida.');
    if (!(Number.isFinite(o.qty) && o.qty > 0)) bad('Las participaciones deben ser mayores que cero.');
    if (o.fee !== undefined && !(Number.isFinite(o.fee) && o.fee >= 0 && (o.side === 'sell' || o.fee < o.amount))) bad('La comisión no es válida.');
    return { ...a, side: o.side, date: o.date, qty: o.qty, ...(o.fee ? { fee: o.fee } : {}), ...(o.est ? { est: true } : {}) };
  });
  const plans = (d.plans ?? []).map((p) => {
    const a = asset(p);
    if (!Number.isInteger(p.day) || p.day < 1 || p.day > 31) bad('El día debe estar entre 1 y 31.');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(p.next)) bad('El plan no es válido.');
    return { ...a, day: p.day, next: p.next, ...(p.paused ? { paused: true } : {}) };
  });
  const adjust = {};
  for (const [s, f] of Object.entries(d.adjust ?? {})) {
    if (!SYMBOL.test(s) || !(f >= 0.95 && f <= 1.05)) bad('El ajuste no es válido.');
    if (ops.some((o) => o.symbol === s)) adjust[s] = f;
  }
  positions(ops);
  return { ops, plans, adjust };
}

/* ---------- Guardado ----------
   Todo se guarda por duplicado (localStorage e IndexedDB). Al abrir se usa la copia más reciente
   y se repara la otra, así que perder una de las dos no borra nada. */
const EMPTY = { rev: 0, savedAt: 0, ops: [], plans: [], adjust: {} };
const usable = (d) => (d && Array.isArray(d.ops) ? { ...EMPTY, ...d } : null);
const fromLocal = () => { try { return usable(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };

function base(mode, work) {
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('tiempo')), 4000), end = (f) => (v) => { clearTimeout(timer); f(v); };
    const open = indexedDB.open('inversiones', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('datos');
    open.onerror = end(() => fail(open.error));
    open.onsuccess = () => { try {
      const db = open.result, tx = db.transaction('datos', mode, { durability: 'strict' }), req = work(tx.objectStore('datos'));
      // Se da por bueno cuando ha terminado de escribirse, no antes.
      tx.oncomplete = end(() => { db.close(); ok(req.result); });
      tx.onabort = tx.onerror = end(() => { db.close(); fail(tx.error); });
    } catch (e) { end(fail)(e); } };
  });
}
const toLocal = (d) => { const t = JSON.stringify(d); localStorage.setItem(KEY, t); if (localStorage.getItem(KEY) !== t) throw new Error('local'); };
const toBase = (d) => base('readwrite', (o) => o.put(d, KEY));

async function read() {
  const a = fromLocal();
  let b = null;
  // Si no se puede leer, se dice: nunca se enseña una cartera vacía por un fallo de lectura.
  try { if (globalThis.indexedDB) b = usable(await base('readonly', (o) => o.get(KEY))); } catch { if (!a) throw new Error('No he podido leer tus inversiones. Cierra la app y vuelve a abrirla.'); }
  const best = !a ? b : !b ? a : b.savedAt > a.savedAt || (b.savedAt === a.savedAt && b.rev > a.rev) ? b : a;
  if (!best) return { ...EMPTY };
  if (a?.savedAt !== best.savedAt || a?.rev !== best.rev) try { toLocal(best); } catch {}
  if (b?.savedAt !== best.savedAt || b?.rev !== best.rev) await toBase(best).catch(() => {});
  return best;
}
async function write(d) {
  const next = { ...d, savedAt: Date.now() };
  const done = await Promise.allSettled([(async () => toLocal(next))(), toBase(next)]);
  if (done.every((x) => x.status === 'rejected')) throw new Error('No se ha podido guardar en este móvil. Si usas el modo privado, abre la app en una ventana normal.');
  navigator.storage?.persist?.().catch(() => {});
  return next;
}
// Los cambios van de uno en uno para que ninguno pise a otro.
let queue = Promise.resolve();
const inTurn = (work) => { const r = queue.then(work); queue = r.catch(() => {}); return r; };

// Lo guardado, al instante, para pintar la pantalla sin esperar a nada.
export const peek = fromLocal;

export const save = (d) => inTurn(async () => {
  const clean = validate(d), { rev } = await read();
  if (d.rev !== rev) throw Object.assign(new Error('Había cambios más recientes y los he cargado. Vuelve a guardar.'), { status: 409 });
  return write({ rev: rev + 1, ...clean });
});
export async function load() {
  const d = await inTurn(read), t = today();
  const due = [...new Set(d.plans.filter((p) => !p.paused && p.next <= t.slice(0, 7)).map((p) => p.symbol))];
  if (!due.length) return d;
  const m = await market(due);
  return inTurn(async () => {
    const now = await read(), r = runPlans(now, m, t);
    return r.changed ? write({ rev: now.rev + 1, ops: r.ops, plans: r.plans, adjust: now.adjust }) : now;
  });
}
export const exportCopy = ({ ops, plans, adjust }) => JSON.stringify({ ops, plans, adjust });
export const importCopy = (text) => inTurn(async () => {
  let d;
  // Al copiar desde un chat pueden colarse texto alrededor o comillas tipográficas.
  const clean = text.replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, ' ');
  try { d = JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1)); } catch { throw new Error('Esa copia no se puede leer. Cópiala entera, desde la primera llave hasta la última.'); }
  return write({ rev: (await read()).rev + 1, ...validate(d) });
});

async function get(url, opts) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), ...opts });
  if (!r.ok) throw new Error(`precio ${r.status}`);
  return r.json();
}
export async function live(symbols) {
  const out = {};
  await Promise.all(symbols.filter(isCrypto).map(async (s) => {
    const d = await get(`${CB}/products/${s}/ticker`, { cache: 'no-store' }).catch(() => null);
    if (Number(d?.bid) > 0) out[s] = { price: Number(d.bid), time: Date.now() };
  }));
  return out;
}
const past = new Map();
async function cryptoHistory(s) {
  const hit = past.get(s);
  if (hit && Date.now() - hit.at < 6e5) return hit.data;
  const day = 864e5, end = Date.now();
  const parts = await Promise.all([0, 1, 2].map((i) => get(`${CB}/products/${s}/candles?granularity=86400&start=${new Date(end - (i + 1) * 299 * day).toISOString()}&end=${new Date(end - i * 299 * day).toISOString()}`).catch((e) => { if (i) return []; throw e; })));
  const closes = [...new Map(parts.flat().map((c) => [new Date(c[0] * 1000).toISOString().slice(0, 10), c[4]]))].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!closes.length) throw new Error('sin precio');
  const data = { price: closes.at(-1)[1], time: 0, closes };
  past.set(s, { at: Date.now(), data });
  return data;
}
export async function market(symbols) {
  const now = live(symbols), out = {};
  await Promise.allSettled(symbols.map(async (s) => {
    out[s] = isCrypto(s) ? withLive(await cryptoHistory(s), (await now)[s]) : await get(`./precios/${file(s)}`, { cache: 'no-cache' });
  }));
  return out;
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let coins = null;
const allCoins = () => (coins ??= Promise.all([get(`${CB}/products`), get(`${CB}/currencies`)]).then(([p, c]) => {
  const names = Object.fromEntries(c.map((x) => [x.id, x.name]));
  return p.filter((x) => x.quote_currency === 'EUR' && x.status === 'online' && names[x.base_currency])
    .map((x) => ({ symbol: x.id, name: names[x.base_currency], type: 'CRYPTOCURRENCY', code: x.base_currency }));
}).catch((e) => { coins = null; throw e; }));
export async function search(q) {
  const words = norm(q).split(/\s+/), hit = (a) => words.every((w) => norm(`${a.name} ${a.code} ${a.alias ?? ''}`).includes(w));
  const [list, crypto] = await Promise.all([get('./precios/catalogo.json', { cache: 'no-cache' }).catch(() => []), allCoins().catch(() => [])]);
  if (!list.length && !crypto.length) throw new Error('No hay conexión. Comprueba tu internet e inténtalo de nuevo.');
  const exact = (a) => norm(a.name) === norm(q) || norm(a.code) === norm(q);
  return [...list.filter(hit), ...crypto.filter(hit)].sort((a, b) => exact(b) - exact(a)).slice(0, 20);
}
