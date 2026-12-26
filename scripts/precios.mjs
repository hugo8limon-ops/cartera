// Descarga los precios del catálogo a public/precios. Lo ejecuta GitHub cada media hora.
import { mkdirSync, writeFileSync } from 'node:fs';
import catalogo from '../lib/catalogo.json' with { type: 'json' };
import { history } from '../lib/market.mjs';
const out = new URL('../public/precios/', import.meta.url), site = process.env.SITE_URL;
export const file = (s) => s.replace(/[^A-Za-z0-9.]/g, '_') + '.json';
mkdirSync(out, { recursive: true });
const from = new Date(Date.now() - 1100 * 864e5).toISOString().slice(0, 10);
const done = [], failed = [];
const queue = [...catalogo];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let a; (a = queue.shift());) {
    let m = null;
    for (let i = 0; i < 2 && !m; i++) m = await history(a.symbol).catch(() => null);
    if (m) m = { ...m, closes: m.closes.filter((c) => c[0] >= from).map(([d, v]) => [d, +v.toFixed(5)]) };
    // Si la fuente falla, se conserva lo último publicado.
    else { failed.push(a.symbol); if (site) m = await fetch(`${site}precios/${file(a.symbol)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null); }
    if (m) { writeFileSync(new URL(file(a.symbol), out), JSON.stringify(m)); done.push(a.symbol); }
  }
}));
writeFileSync(new URL('catalogo.json', out), JSON.stringify(catalogo.filter((a) => done.includes(a.symbol))));
console.log(`${done.length} de ${catalogo.length} listos. Fallos: ${failed.join(' ') || 'ninguno'}`);
if (done.length < catalogo.length / 2) process.exit(1);
