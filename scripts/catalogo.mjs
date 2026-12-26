// Genera lib/catalogo.json: inversiones habituales con su identificador de precio. Se ejecuta a mano al ampliar la lista.
import { writeFileSync } from 'node:fs';
import etfs from '../lib/etfs.json' with { type: 'json' };
const STOCKS = `US0378331005 US5949181045 US67066G1040 US0231351067 US02079K3059 US30303M1027 US88160R1014 US0846707026 US46625H1005 US92826C8394 US1912161007 US64110L1061 US0079031078 US11135F1012 US69608A1088 US2546871060 US5801351017 US4781601046 US7427181091 US22160K1051 US19260Q1076 NL0010273215 FR0000121014 DE0007164600 DE0007236101 DE0008404005 DK0062498333 ES0148396007 ES0113900J37 ES0113211835 ES0144580Y14 ES0178430E18 ES0173516115 ES0140609019 CH0038863350`.split(' ');
const FUNDS = 'IE00BYX5NX33 IE00BYX5MX67 IE00BYX5M476 IE00B03HCZ61 IE00B03HD191 IE0032126645 IE0031786696 IE000ZYRH0Q7 LU0996182563'.split(' ');
const get = async (u) => (await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) })).json();
const yahoo = async (q) => (await get(`https://query1.finance.yahoo.com/v1/finance/search?q=${q}&quotesCount=6&newsCount=0`)).quotes ?? [];
const stocks = await Promise.all(STOCKS.map(async (isin) => {
  const [ls, yf] = await Promise.all([get(`https://www.ls-tc.de/_rpc/json/.lstc/instrument/search/main?q=${isin}&localeId=2`), yahoo(isin)]);
  const x = ls?.[0];
  return x?.isin === isin ? { symbol: `LS:${x.id}`, name: yf[0]?.longname || x.displayname, type: 'EQUITY', code: isin, alias: yf[0]?.symbol ?? '' } : console.log('falta', isin);
}));
const funds = await Promise.all(FUNDS.map(async (isin) => {
  const x = (await yahoo(isin)).find((q) => /^0P/.test(q.symbol));
  return x ? { symbol: x.symbol, name: x.longname || x.shortname, type: 'MUTUALFUND', code: isin, alias: '' } : console.log('falta', isin);
}));
const all = [...etfs.map((e) => ({ symbol: e.symbol, name: e.name, type: 'ETF', code: e.isin, alias: e.alias })), ...funds, ...stocks].filter(Boolean);
writeFileSync(new URL('../lib/catalogo.json', import.meta.url), JSON.stringify(all, null, 1) + '\n');
console.log(all.length, funds.filter(Boolean).map((f) => `${f.symbol} ${f.name}`).join(' | '));
