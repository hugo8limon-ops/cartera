// Precios. Acciones y ETFs: Lang & Schwarz (símbolos LS:<id>). Fondos y cripto: Yahoo Finance.
import POPULAR from './etfs.json' with { type: 'json' };
import { withLive } from '../public/calc.js';
const LS = 'https://www.ls-tc.de/_rpc/json/';
const YF = 'https://query1.finance.yahoo.com';
export const SYMBOL = /^(LS:\d{1,12}|[A-Za-z0-9.^=\-]{1,30})$/;
export const TYPES = ['ETF', 'MUTUALFUND', 'EQUITY', 'CRYPTOCURRENCY'];

async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`precios ${r.status}`);
  return r.json();
}
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
function build(points, price, time, day) {
  const map = new Map(points.filter((p) => p[1] > 0));
  map.set(day, price);
  return { price, time, closes: [...map].filter((c) => c[0] <= day).sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

async function fromLS(id) {
  const d = await get(`${LS}instrument/chart/dataForInstrument?instrumentId=${id}&marketId=1&quotetype=mid&series=intraday,history&localeId=2`);
  const hist = d.series?.history?.data ?? [], last = (d.series?.intraday?.data?.length ? d.series.intraday.data : hist).at(-1);
  if (!(last?.[1] > 0)) throw new Error('sin precio');
  // Sus horas vienen en hora alemana como si fueran UTC.
  const h = (tz) => Date.parse(new Date(last[0]).toLocaleString('en-US', { timeZone: tz }));
  return build(hist.map(([t, c]) => [iso(t), c]), last[1], last[0] - (h('Europe/Berlin') - h('UTC')), iso(last[0]));
}

const SUB = { GBp: ['GBP', 100], ZAc: ['ZAR', 100], ILA: ['ILS', 100] };
async function fromYahoo(symbol) {
  const d = await get(`${YF}/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=1d`);
  const r = d.chart.result[0], m = r.meta, off = (m.gmtoffset ?? 0) * 1000;
  const [cur, div] = SUB[m.currency] ?? [m.currency, 1];
  const time = m.regularMarketTime * 1000, day = iso(time + off);
  let points = (r.timestamp ?? []).map((t, i) => [iso(t * 1000 + off), r.indicators.quote[0].close[i] / div]);
  let price = m.regularMarketPrice / div;
  if (cur !== 'EUR') {
    const fx = await history(`EUR${cur}=X`, true);
    let i = 0;
    points = points.map(([dd, c]) => { while (i + 1 < fx.closes.length && fx.closes[i + 1][0] <= dd) i++; return [dd, c / fx.closes[i][1]]; });
    price /= fx.price;
  }
  if (!(price > 0)) throw new Error('sin precio');
  return build(points, price, time, day);
}
async function fxHistory(symbol) {
  const d = await get(`${YF}/v8/finance/chart/${symbol}?range=10y&interval=1d`);
  const r = d.chart.result[0], t = r.meta.regularMarketTime * 1000;
  return build(r.timestamp.map((x, i) => [iso(x * 1000 + 36e5), r.indicators.quote[0].close[i]]), r.meta.regularMarketPrice, t, iso(t));
}

const cache = new Map();
export async function history(symbol, fx = false) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 25000) return hit.data;
  const data = await (fx ? fxHistory(symbol) : symbol.startsWith('LS:') ? fromLS(symbol.slice(3)) : fromYahoo(symbol));
  cache.set(symbol, { at: Date.now(), data });
  return data;
}
// Cripto en directo (Coinbase, precio al que se podría vender). Si no la tiene, vale el precio de Yahoo.
const liveCache = new Map();
export async function live(symbols) {
  const out = {};
  await Promise.all(symbols.filter((s) => /^[A-Z0-9]{1,15}-EUR$/.test(s)).map(async (s) => {
    const hit = liveCache.get(s);
    if (hit && Date.now() - hit.at < 2000) { if (hit.data) out[s] = hit.data; return; }
    const d = await get(`https://api.exchange.coinbase.com/products/${s}/ticker`).catch(() => null);
    const data = Number(d?.bid) > 0 ? { price: Number(d.bid), time: Date.now() } : null;
    liveCache.set(s, { at: Date.now(), data });
    if (data) out[s] = data;
  }));
  return out;
}
export async function market(symbols) {
  const now = live(symbols);
  const res = await Promise.allSettled(symbols.map(async (s) => withLive(await history(s), (await now)[s])));
  return Object.fromEntries(symbols.flatMap((s, i) => {
    if (res[i].status === 'fulfilled') return [[s, res[i].value]];
    console.error('precio', s, res[i].reason?.message);
    return [];
  }));
}

const names = new Map();
async function fullName(x) {
  if (!names.has(x.isin)) {
    const d = await get(`${YF}/v1/finance/search?q=${x.isin}&quotesCount=2&newsCount=0`).catch(() => null);
    if (!d) return x.displayname;
    names.set(x.isin, d.quotes?.[0]?.longname || x.displayname);
  }
  return names.get(x.isin);
}
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export async function search(q) {
  const words = norm(q).split(/\s+/);
  const popular = POPULAR.filter((e) => words.every((w) => norm(`${e.name} ${e.isin} ${e.alias}`).includes(w)))
    .map((e) => ({ symbol: e.symbol, name: e.name, type: 'ETF', code: e.isin }));
  const [ls, yf] = await Promise.allSettled([
    get(`${LS}.lstc/instrument/search/main?q=${encodeURIComponent(q)}&localeId=2`),
    get(`${YF}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0`),
  ]);
  if (ls.status === 'rejected' && yf.status === 'rejected' && !popular.length) throw new Error('búsqueda');
  const crypto = [], funds = [];
  for (const x of (yf.value?.quotes ?? [])) {
    if (x.quoteType === 'CRYPTOCURRENCY') {
      const coin = x.symbol.replace(/-[A-Z]{3}$/, '');
      if (!crypto.some((c) => c.code === coin)) crypto.push({ symbol: `${coin}-EUR`, name: (x.longname || x.shortname || coin).replace(/ [A-Z]{3}$/, ''), type: x.quoteType, code: coin });
    } else if (x.quoteType === 'MUTUALFUND' && !/\.(SG|MU|DU|BE|HM)$/.test(x.symbol)) {
      funds.push({ symbol: x.symbol, name: x.longname || x.shortname || x.symbol, type: x.quoteType, code: '' });
    }
  }
  const lsItems = await Promise.all((Array.isArray(ls.value) ? ls.value : []).filter((x) => ['STK', 'ETF'].includes(x.categorySymbol)).slice(0, 8)
    .map(async (x) => ({ symbol: `LS:${x.id}`, name: await fullName(x), type: x.categorySymbol === 'ETF' ? 'ETF' : 'EQUITY', code: x.isin })));
  const exact = crypto.filter((c) => [norm(c.name), norm(c.code)].includes(norm(q)));
  const seen = new Set();
  return [...popular, ...exact, ...lsItems.filter((x) => x.type === 'EQUITY'), ...funds, ...lsItems, ...crypto]
    .filter((x) => SYMBOL.test(x.symbol) && !seen.has(x.symbol) && seen.add(x.symbol)).slice(0, 14);
}
