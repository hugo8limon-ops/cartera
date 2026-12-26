import * as c from './calc.js';
import * as store from './datos.js';

const $ = (id) => document.getElementById(id);
const nf = (o) => new Intl.NumberFormat('es-ES', { useGrouping: 'always', ...o });
const eurF = nf({ style: 'currency', currency: 'EUR' });
const signF = nf({ style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' });
const pctF = nf({ style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const priceF = nf({ style: 'currency', currency: 'EUR', maximumFractionDigits: 4 });
const qtyF = nf({ maximumFractionDigits: 8 });
const TYPES = [['ETF', 'ETFs', 'ETF'], ['MUTUALFUND', 'Fondos', 'Fondo'], ['EQUITY', 'Acciones', 'Acción'], ['CRYPTOCURRENCY', 'Criptomonedas', 'Cripto']];
const typeName = Object.fromEntries(TYPES.map(([k, , one]) => [k, one]));
const PERIOD = { day: 'Hoy', week: 'Semana', month: 'Mes', year: 'Año', all: 'Total' };
const LONG = { day: 'Hoy', week: 'Última semana', month: 'Último mes', year: 'Último año', all: 'Desde que compré' };
const esc = (s) => String(s).replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`);
const tone = (n) => (n >= 0.005 ? 'up' : n <= -0.005 ? 'down' : '');
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => isoLocal(new Date());
const dateF = (s, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(s + 'T12:00').toLocaleDateString('es-ES', o);
const monthF = (ym) => { const t = dateF(ym + '-01', { month: 'long', year: 'numeric' }); return t[0].toUpperCase() + t.slice(1); };
const plain = (n) => n.toFixed(10).replace(/\.?0+$/, '').replace('.', ',');
const cents = (n) => Math.round(n * 100) / 100;
// Dinero de la operación sin la comisión, que es lo que se escribe en el formulario.
const gross = (o) => cents(o.amount + (o.side === 'sell' ? 1 : -1) * (o.fee ?? 0));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const initials = (n) => esc(n.split(/[\s-]+/).filter((w) => /^[A-Za-zÀ-ÿ0-9]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase());

// Color fijo de cada inversión, por orden de compra. El verde y el rojo se reservan para ganar y perder.
const COLORS = ['#4d7dff', '#ffb02e', '#c9d6ea', '#ff7a3d', '#27c4d9', '#b58cff', '#f06fae', '#8a9bb5'];
const colorOf = (symbol) => COLORS[Math.max(0, c.positions(data.ops).findIndex((p) => p.symbol === symbol)) % COLORS.length];
let data = null, market = {}, loading = true;
let period = (() => { try { return localStorage.getItem('periodo'); } catch { return null; } })();
if (!c.PERIODS.includes(period)) period = 'all';
const setPeriod = (k) => { period = k; try { localStorage.setItem('periodo', k); } catch {} render(); };

let toastTimer;
function toast(t) {
  $('toast').textContent = t; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}
// En iPhone, lo guardado en Safari y lo guardado en la app del icono van por separado.
const inSafari = () => navigator.standalone === false;
const safariNote = () => (inSafari() ? '<p class="why card box">Estás en Safari, no en la app. Lo que guardes aquí no aparecerá en el icono de tu pantalla de inicio: ábrela desde el icono.</p>' : '');
const notice = (t) => { $('notice').textContent = t || ''; $('notice').hidden = !t; };

async function refresh() {
  if (!data) try { data = store.peek(); render(); } catch { data = null; }
  try {
    data = await store.load();
    const symbols = [...new Set(data.ops.map((o) => o.symbol))];
    loading = symbols.some((s) => !market[s]);
    render();
    if (symbols.length) {
      const fresh = await store.market(symbols);
      market = { ...market, ...fresh };
      notice(symbols.some((s) => !fresh[s]) ? 'Algún precio no se ha podido actualizar.' : '');
    } else notice('');
  } catch (e) { notice(e.message); }
  const first = loading;
  loading = false;
  if (data) { render(); if (first) enter(); } else $('view').innerHTML = '<button class="primary" data-retry>Reintentar</button>';
}
async function save(changes) {
  try { data = await store.save({ ...data, ...changes }); toast('Guardado en este móvil'); }
  catch (e) { if (e.status === 409) { data = await store.load(); render(); } throw e; }
  refresh();
}

/* ---------- Pantallas ---------- */
function chart(points, lines, color) {
  if (points.length === 1) points = [points[0], points[0]];
  if (!points.length) return '';
  const all = points.flatMap((p) => lines.map((l) => p[l]));
  let min = Math.min(...all), max = Math.max(...all);
  if (max - min < max * 0.002) { min -= max * 0.01; max += max * 0.01; }
  const y = (v) => 92 - ((v - min) / (max - min)) * 84;
  const path = (l) => points.map((p, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * 100).toFixed(2)} ${y(p[l]).toFixed(2)}`).join('');
  return `<div class="chart ${color}" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">
    <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path class="area" d="${path('value')}L100 100L0 100Z"/>${lines.map((l) => `<path class="${l}" d="${path(l)}"/>`).join('')}</svg><i style="top:${y(points.at(-1).value).toFixed(2)}%"></i></div>`;
}
const periodBar = () => `<div class="periods" role="group" aria-label="Periodo">${c.PERIODS.map((k) => `<button data-period="${k}" aria-pressed="${k === period}">${PERIOD[k]}</button>`).join('')}</div>`;
const gainText = (g) => `${signF.format(g.gain)} (${pctF.format(g.pct)})`;
const shortDate = (d) => dateF(d, { day: 'numeric', month: 'long' });
// Cuadro de balance: un periodo cada vez, con las cuentas a la vista.
function balance(x, items, value) {
  const g = x[period], all = x.all, t = today(), from = c.periodStart(period, t);
  const label = (k) => (k === 'all' ? 'Desde que empecé' : LONG[k]);
  const started = period === 'day' ? 'Valía en el cierre anterior' : from && `Valía el ${shortDate(from)}`;
  const line = (name, v, sign = '') => `<tr><th scope="row">${name}</th><td>${sign}${eurF.format(v)}</td></tr>`;
  const before = all.gain - g.gain, big = (n) => Math.abs(n) >= 0.01, e = (n) => eurF.format(Math.abs(n));
  let why = '';
  if (period !== 'all' && g.start && big(before) && big(g.gain)) {
    const now = `En total ${all.gain < 0 ? 'pierdes' : 'ganas'} ${e(all.gain)}.`;
    if (g.gain > 0 && before < 0) why = `Antes de este periodo perdías ${e(before)} y has recuperado ${e(g.gain)}. ${now}`;
    else if (g.gain < 0 && before > 0) why = `Antes de este periodo ganabas ${e(before)} y han bajado ${e(g.gain)}. ${now}`;
    else why = `Antes de este periodo ya ${before < 0 ? 'perdías' : 'ganabas'} ${e(before)}. ${now}`;
  } else if (period !== 'all' && !g.start) why = 'En este periodo hiciste tu primera compra, así que coincide con el total.';
  return `<h2>Balance</h2><section class="card box">
    <label class="choose"><span class="sr">Periodo del balance</span><select id="balPeriod">${c.PERIODS.map((k) => `<option value="${k}"${k === period ? ' selected' : ''}>${label(k)}</option>`).join('')}</select></label>
    <p class="bal ${tone(g.gain)}">${signF.format(g.gain)} <span>${pctF.format(g.pct)}</span></p>
    ${why ? `<p class="why">${why}</p>` : ''}
    <table><tbody>${g.start ? line(started, g.start) : ''}${g.buys ? line(g.start ? 'Has añadido' : 'Has puesto', g.buys) : ''}${g.sells ? line('Has vendido', g.sells) : ''}${line('Vale ahora', value)}</tbody></table>
    ${items.length > 1 ? `<h3>Por inversión</h3><table><tbody>${items.map((i) => { const p = i.periods[period]; return `<tr><th scope="row">${esc(i.name)}${p.since && period !== 'day' ? `<small>desde el precio del ${shortDate(p.since)}</small>` : ''}</th><td class="${tone(p.gain)}">${signF.format(p.gain)}</td></tr>`; }).join('')}</tbody></table>`
      : period !== 'day' && items[0]?.periods[period].since ? `<p class="muted">Comparado con el precio del ${shortDate(items[0].periods[period].since)}.</p>` : ''}
  </section>`;
}
function when(times) {
  if (!times.length) return '';
  const d = new Date(Math.max(...times));
  return `Último precio: ${isoLocal(d) === today() ? 'hoy' : dateF(isoLocal(d), { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}
const opRow = (o, withName) => `<button class="item" data-op="${esc(o.id)}"><span class="mid"><span class="name">${withName ? esc(o.name) : o.side === 'buy' ? 'Compra' : 'Venta'}</span>
  <small>${dateF(o.date)}, ${qtyF.format(o.qty)} part.${o.fee ? `, comisión ${eurF.format(o.fee)}` : ''}</small>${o.est ? '<span class="est">Estimada, toca para confirmar</span>' : ''}</span><span class="end"><strong>${o.side === 'sell' ? '−' : ''}${eurF.format(o.amount)}</strong></span></button>`;

function home() {
  if (!data.ops.length) {
    return `${safariNote()}<h1>Mis inversiones</h1><p class="total" style="margin:28px 0 12px">Añade tu primera inversión</p>
      <p class="muted">Dime en qué has invertido, cuánto y cuándo. Yo calculo cuánto ganas o pierdes.</p>
      <section class="card box" style="margin-top:28px"><h3 style="margin-top:4px">¿Ya tenías inversiones apuntadas?</h3>
      <p class="muted">Copia el texto de tu copia y pulsa el botón. Si el móvil pregunta, elige Pegar.</p>
      <button class="primary wide" data-copy="paste">Pegar mis inversiones</button>
      <button class="text wide" data-copy="in">Usar un archivo</button></section>`;
  }
  const t = today(), mk = c.adjusted(market, data.adjust), pf = c.portfolio(data.ops, mk, t), g = pf.periods[period];
  if (loading) return '<h1>Mis inversiones</h1><p class="muted" style="margin-top:16px">Consultando precios…</p>';
  const from = period === 'day' ? c.addDays(t, -1) : c.periodStart(period, t);
  hero = { pf, g };
  return `<p class="muted center">${pf.missing ? 'Falta algún precio: ese activo se cuenta por lo que pagaste.' : when(pf.items.map((x) => x.time))}</p>
    ${periodBar()}
    <section class="card flush">${chart(c.series(data.ops, mk, from, t), ['put', 'value'], tone(g.gain))}
    <p class="muted legend"><span class="k"></span>Lo que vale<span class="k dash"></span>Lo que has puesto</p></section>
    <div class="pair"><p><span class="muted">He puesto</span><strong>${eurF.format(pf.put)}</strong></p>
      <p><span class="muted">${pf.periods.all.gain < 0 ? 'He perdido' : 'He ganado'}</span><strong class="${tone(pf.periods.all.gain)}">${signF.format(pf.periods.all.gain)}</strong></p></div>
    ${TYPES.map(([type, many]) => {
      const list = pf.items.filter((x) => x.type === type);
      return list.length ? `<div class="group"><h3>${many}</h3><span>${eurF.format(list.reduce((a, x) => a + x.value, 0))}</span></div><section class="card">${list.map((x) => `
        <a class="item" href="#/i/${encodeURIComponent(x.symbol)}"><span class="dot" style="--c:${colorOf(x.symbol)}" aria-hidden="true">${initials(x.name)}</span>
        <span class="mid"><span class="name">${esc(x.name)}</span><small>${eurF.format(x.cost)} invertidos, ${Math.round((x.value / pf.value) * 100)} %</small></span>
        <span class="end"><strong>${eurF.format(x.value)}</strong>${x.priced ? `<span class="${tone(x.periods[period].gain)}">${signF.format(x.periods[period].gain)}</span><span class="${tone(x.periods[period].gain)}">${pctF.format(x.periods[period].pct)}</span>` : '<span class="muted">Sin precio</span>'}</span></a>`).join('')}</section>` : '';
    }).join('')}
    ${balance(pf.periods, [...pf.items, ...pf.closed].filter((x) => x.qty || Math.abs(x.periods[period].gain) >= 0.005), pf.value)}`;
}

function detail(symbol) {
  const t = today(), mk = c.adjusted(market, data.adjust), pf = c.portfolio(data.ops, mk, t);
  const x = [...pf.items, ...pf.closed].find((i) => i.symbol === symbol);
  if (!x) return '<a class="back" href="#/">Volver</a><p>Ya no tienes esta inversión.</p>';
  const m = mk[symbol], g = x.periods[period];
  let price = '';
  if (m) {
    const from = c.periodStart(period, t, m.closes) ?? x.first;
    const start = c.priceAt(m.closes, from) ?? m.closes[0][1];
    const pts = [{ value: start }, ...m.closes.filter((k) => k[0] > from).map((k) => ({ value: k[1] }))];
    const ch = m.price / start - 1;
    price = `${chart(pts, ['value'], tone(ch * 100))}<p class="muted legend">Precio: ${priceF.format(m.price)} <span class="${tone(ch * 100)}">(${pctF.format(ch)})</span>. ${when([m.time])}</p>${periodBar()}`;
  }
  const plan = data.plans.find((p) => p.symbol === symbol);
  return `<a class="back" href="#/">Volver</a><h1><span class="pin" style="--c:${colorOf(symbol)}"></span>${esc(x.name)}</h1>
    <p class="total">${loading ? '…' : eurF.format(x.value)}</p><p class="gain ${tone(g.gain)}">${x.priced ? gainText(g) : 'Sin precio'}</p>
    <section class="card flush">${price}</section>
    <button class="primary wide" style="margin-top:20px" data-more="${esc(symbol)}">Añadir aportación</button>
    ${x.priced ? balance(x.periods, [x], x.value) : ''}
    <h2>Mi posición</h2><section class="card"><table><tbody>
      <tr><th scope="row">He puesto</th><td>${eurF.format(x.cost)}</td></tr>
      <tr><th scope="row">Participaciones</th><td>${qtyF.format(x.qty)}</td></tr>
      ${x.qty ? `<tr><th scope="row">Precio medio de compra</th><td>${priceF.format(x.cost / x.qty)}</td></tr>` : ''}
      ${plan ? `<tr><th scope="row">Plan mensual</th><td>${plan.paused ? 'En pausa' : `${eurF.format(plan.amount)}, día ${plan.day}`}</td></tr>` : ''}
      ${data.adjust[symbol] ? `<tr><th scope="row">Ajuste a Trade Republic</th><td>${pctF.format(data.adjust[symbol] - 1)}</td></tr>` : ''}
    </tbody></table></section>
    ${x.type !== 'MUTUALFUND' && x.priced && x.qty ? `<button class="text" data-adjust="${esc(symbol)}">¿No coincide? Cuadrar con Trade Republic</button>` : ''}
    <h2>Mis aportaciones</h2><section class="card">${[...x.ops].sort(c.byDate).reverse().map((o) => opRow(o)).join('')}</section>`;
}

function contributions() {
  const total = data.plans.filter((p) => !p.paused).reduce((a, p) => a + p.amount, 0);
  const months = c.byMonth(data.ops), now = today().slice(0, 7);
  const fees = data.ops.reduce((a, o) => a + (o.fee ?? 0), 0);
  return `<h1>Aportaciones</h1><p class="total">${eurF.format(months.find((m) => m[0] === now)?.[1] ?? 0)}</p><p class="muted">Invertido este mes${fees ? `. Comisiones pagadas en total: ${eurF.format(fees)}` : ''}</p>
    <h2>Planes mensuales</h2>
    ${data.plans.length ? `<section class="card">${data.plans.map((p) => `<button class="item" data-plan="${esc(p.id)}"><span class="mid"><span class="name">${esc(p.name)}</span><small>${p.paused ? 'En pausa' : `Próxima: ${dateF(c.dueDate(p.next, p.day), { day: 'numeric', month: 'long' })}`}</small></span><span class="end"><strong>${eurF.format(p.amount)}</strong><small>al mes</small></span></button>`).join('')}</section><p class="muted after">${eurF.format(total)} al mes en total</p>`
      : '<p class="muted">Aún no tienes ninguno. Al añadir una inversión, activa «Repetir cada mes» y se apuntará sola.</p>'}
    ${months.length ? `<h2>Mes a mes</h2><section class="card"><table><tbody>${months.map(([m, v]) => `<tr><th scope="row">${monthF(m)}</th><td>${eurF.format(v)}</td></tr>`).join('')}</tbody></table></section>
    <h2>Todas las operaciones</h2><section class="card">${[...data.ops].sort(c.byDate).reverse().map((o) => opRow(o, true)).join('')}</section>` : ''}
    <h2>Copia de seguridad</h2><p class="muted after">Tus inversiones se guardan solo en este dispositivo. Guarda una copia de vez en cuando por si cambias de móvil.${data.savedAt ? ` Último guardado: ${new Date(data.savedAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''}</p>
    <div class="two"><button class="soft" data-copy="out">Guardar copia</button><button class="soft" data-copy="in">Recuperar copia</button></div>`;
}

function render() {
  if (!data) return;
  const act = document.activeElement?.closest?.('#view select, #view [data-period], #view [data-op], #view a[href]');
  const key = act && (act.id ? '#' + act.id : act.dataset.period ? `[data-period="${act.dataset.period}"]` : act.dataset.op ? `[data-op="${CSS.escape(act.dataset.op)}"]` : `a[href="${CSS.escape(act.getAttribute('href'))}"]`);
  const h = location.hash, plans = h === '#/aportaciones';
  hero = null;
  $('view').innerHTML = plans ? contributions() : h.startsWith('#/i/') ? detail(decodeURIComponent(h.slice(4))) : home();
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', (a.getAttribute('href') === '#/aportaciones') === plans));
  paintHero();
  if (key) $('view').querySelector(key)?.focus({ preventScroll: true });
}
/* ---------- Cabecera con el anillo 3D ---------- */
// Si la app se cerró de golpe mientras preparaba el anillo, la siguiente vez abre sin él.
const mark = (on) => { try { on ? localStorage.setItem('anillo', '1') : localStorage.removeItem('anillo'); } catch {} };
const ringCrashed = (() => { try { return !!localStorage.getItem('anillo'); } catch { return false; } })();
mark(false);
addEventListener('pagehide', () => mark(false));
let hero = null, ring = null, ringState = '', shown = 0, tween = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function paintHero() {
  $('hero').hidden = !hero;
  ring?.active(!!hero);
  if (!hero) { shown = 0; cancelAnimationFrame(tween); return; }
  const { pf, g } = hero;
  if (!$('heroTotal')) $('heroText').innerHTML = '<h1>Mis inversiones</h1><p class="total" id="heroTotal"></p><p class="gain" id="heroGain"></p>';
  $('heroGain').className = `gain ${tone(g.gain)}`;
  $('heroGain').innerHTML = `${signF.format(g.gain)}<span>${pctF.format(g.pct)}</span>`;
  $('heroTotal').classList.toggle('long', eurF.format(pf.value).length > 10);
  count(pf.value);
  const items = pf.items.filter((x) => x.value > 0).map((x) => ({ id: x.symbol, share: x.value / pf.value, color: colorOf(x.symbol) }));
  if (ring) ring.set(items);
  else if (!ringState && ringCrashed) { ringState = 'sin 3D'; $('hero').classList.add('flat'); }
  else if (!ringState) {
    ringState = 'cargando';
    mark(true); setTimeout(() => mark(false), 4000);
    import('./ring.js').then(({ createRing }) => {
      ring = createRing($('ring'), (id) => { location.hash = '#/i/' + encodeURIComponent(id); });
      paintHero();
    }).catch(() => { ringState = 'sin 3D'; $('hero').classList.add('flat'); });
  }
}
// La cifra sube hasta su valor al abrir y se desliza suavemente cuando cambia el precio.
function count(to) {
  cancelAnimationFrame(tween);
  const from = shown, t0 = performance.now(), ms = from ? 450 : 1000;
  const put = (v) => { shown = v; $('heroTotal').textContent = eurF.format(v); };
  if (calm.matches || document.hidden || Math.abs(to - from) < 0.005) return put(to);
  put(from);
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - t0) / ms));
    put(k === 1 ? to : from + (to - from) * (1 - Math.pow(1 - k, 4)));
    if (k < 1) tween = requestAnimationFrame(step);
  };
  tween = requestAnimationFrame(step);
}
function enter() {
  const v = $('view');
  v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
  setTimeout(() => v.classList.remove('enter'), 700);
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); enter(); });

/* ---------- Añadir y editar ---------- */
let mode = 'new', target = null, asset = null;
const side = () => document.querySelector('[name=side]:checked').value;
const auto = () => {
  const m = market[asset?.symbol], amount = c.parseNum($('amount').value), f = m && c.firstClose(m.closes, $('date').value, asset.type);
  // Hoy sin mercado: se calcula con el último precio disponible.
  const px = f?.[1] ?? (m && $('date').value >= m.closes.at(-1)[0] ? m.price : null);
  return px ? { price: px, qty: amount > 0 ? c.roundQty(amount / px) : null } : null;
};
const pastCount = () => {
  const d = $('date').value; let n = 0;
  if (d) for (let ym = c.addMonths(d.slice(0, 7), 1); c.dueDate(ym, +d.slice(8)) <= today(); ym = c.addMonths(ym, 1)) n++;
  return n;
};
function hints() {
  if (!asset) return;
  const sell = side() === 'sell', d = $('date').value, a = auto(), q = c.parseNum($('qty').value), amount = c.parseNum($('amount').value);
  $('repeatLine').hidden = mode !== 'new' || sell;
  $('qty').placeholder = a?.qty ? `≈ ${plain(a.qty)}` : 'Opcional';
  if (mode === 'plan') $('hint').textContent = 'Los cambios se aplican a las próximas aportaciones.';
  else if (q > 0 && amount > 0) $('hint').textContent = `Sale a ${priceF.format(amount / q)} por participación.${a ? ` Precio de ese día: ${priceF.format(a.price)}.` : ''}`;
  else $('hint').textContent = 'Si lo dejas vacío, las calculo con el precio de ese día. Para que cuadre exacto, copia las que pone en Trade Republic.';
  const n = pastCount();
  $('repeatInfo').textContent = d ? `El día ${+d.slice(8)} se apunta sola${$('repeat').checked && n ? `. También añadiré ${n} de meses pasados` : ''}` : '';
}
function setAsset(a) {
  asset = a;
  $('pick').hidden = !!a; $('fields').hidden = !a;
  if (!a) return;
  $('aName').textContent = a.name;
  hints();
  if (!market[a.symbol]) store.market([a.symbol]).then((m) => { market = { ...market, ...m }; hints(); }).catch(() => {});
}
const row = (a, sub, color) => `<button type="button" class="item" data-asset="${esc(JSON.stringify({ symbol: a.symbol, name: a.name, type: a.type }))}"><span class="dot"${color ? ` style="--c:${color}"` : ''} aria-hidden="true">${initials(a.name)}</span><span class="mid"><span class="name">${esc(a.name)}</span><small>${sub}</small></span></button>`;
function mine() {
  const list = c.positions(data.ops);
  $('results').innerHTML = list.length ? `<p class="muted">Las que ya tienes</p>${list.map((a) => row(a, typeName[a.type], colorOf(a.symbol))).join('')}`
    : '<p class="muted">Lo más seguro es buscar por ISIN: un código como IE00B4L5Y983, que aparece en los datos de cada inversión en Trade Republic.</p>';
}
function open(m, t, a) {
  mode = m; target = t;
  $('title').textContent = { new: 'Añadir', op: 'Editar', plan: 'Plan mensual' }[m];
  $('error').textContent = ''; $('q').value = ''; mine();
  $('amount').value = t ? plain(m === 'op' ? gross(t) : t.amount) : ''; $('fee').value = m === 'op' && t.fee ? plain(t.fee) : ''; $('qty').value = m === 'op' ? plain(t.qty) : '';
  $('date').value = m === 'op' ? t.date : today(); $('date').max = today();
  $('day').value = m === 'plan' ? t.day : '';
  document.querySelector(`[name=side][value=${m === 'op' ? t.side : 'buy'}]`).checked = true;
  $('repeat').checked = false;
  $('sides').hidden = $('dateLine').hidden = $('feeLine').hidden = $('qtyLine').hidden = m === 'plan';
  $('dayLine').hidden = $('pause').hidden = m !== 'plan';
  $('pause').textContent = t?.paused ? 'Reanudar plan' : 'Pausar plan';
  $('del').hidden = m === 'new'; $('change').hidden = m !== 'new';
  setAsset(a ?? null);
  $('sheet').showModal(); $('sheet').scrollTop = 0;
  if (m === 'new') (a ? $('amount') : $('q')).focus();
}
const pickOf = (o) => ({ symbol: o.symbol, name: o.name, type: o.type });

let timer, sid = 0;
$('q').oninput = () => {
  clearTimeout(timer);
  const id = ++sid, q = $('q').value.trim();
  if (q.length < 2) return mine();
  timer = setTimeout(async () => {
    $('results').innerHTML = '<p class="muted">Buscando…</p>';
    let html;
    try {
      const list = await store.search(q);
      html = list.length ? list.map((a) => row(a, [typeName[a.type], a.code].filter(Boolean).map(esc).join(', '))).join('') : '<p class="muted">No está en la lista. Pídeme que la añada: necesito el nombre o el ISIN que aparece en Trade Republic.</p>';
    } catch (e) { html = `<p class="muted">${esc(e.message)}</p>`; }
    if (id === sid) $('results').innerHTML = html;
  }, 350);
};
$('results').onclick = (e) => { const b = e.target.closest('[data-asset]'); if (b) { setAsset(JSON.parse(b.dataset.asset)); $('amount').focus(); } };
$('change').onclick = () => { setAsset(null); $('q').focus(); };
$('fields').oninput = hints; $('fields').onchange = hints;
$('close').onclick = () => $('sheet').close();

async function run(work) {
  const b = [$('save'), $('del'), $('pause')];
  b.forEach((x) => (x.disabled = true)); $('error').textContent = '';
  try { await work(); $('sheet').close(); } catch (e) { $('error').textContent = e.message; } finally { b.forEach((x) => (x.disabled = false)); }
}
// Próximo mes en el que toca, sin rellenar meses ya pasados.
const nextMonth = (day) => { const ym = today().slice(0, 7); return c.dueDate(ym, day) > today() ? ym : c.addMonths(ym, 1); };

$('form').onsubmit = (e) => {
  e.preventDefault();
  if (!asset || $('save').disabled) return;
  const fail = (id, t) => { $('error').textContent = t; $(id).focus(); };
  const amount = c.parseNum($('amount').value);
  if (!(amount > 0)) return fail('amount', 'Escribe cuánto dinero, por ejemplo 100.');
  if (mode === 'plan') {
    const day = Number($('day').value);
    if (!Number.isInteger(day) || day < 1 || day > 31) return fail('day', 'Escribe un día entre 1 y 31.');
    return run(() => save({ plans: data.plans.map((p) => (p.id === target.id ? { ...p, amount, day } : p)) }));
  }
  const date = $('date').value, typed = $('qty').value.trim();
  if (!date || date > today()) return fail('date', 'Elige una fecha que no sea futura.');
  const fee = $('fee').value.trim() ? c.parseNum($('fee').value) : 0;
  if (!(fee >= 0)) return fail('fee', 'Escribe la comisión, por ejemplo 1.');
  const total = cents(amount + (side() === 'sell' ? -fee : fee));
  if (!(total > 0)) return fail('fee', 'La comisión no puede superar el dinero de la venta.');
  const qty = typed ? c.parseNum(typed) : auto()?.qty;
  if (typed && !(qty > 0)) return fail('qty', 'Escribe las participaciones, por ejemplo 0,5834.');
  if (!qty) return fail('qty', 'No tengo el precio de ese día. Escribe las participaciones.');
  const op = { id: target?.id ?? newId(), ...asset, side: side(), date, qty, amount: total, ...(fee ? { fee } : {}), ...(typed ? {} : { est: true }) };
  const plans = mode === 'new' && $('repeat').checked && op.side === 'buy'
    ? [...data.plans, { id: newId(), ...asset, amount, day: +date.slice(8), next: c.addMonths(date.slice(0, 7), 1) }] : data.plans;
  run(() => save({ ops: target ? data.ops.map((o) => (o.id === op.id ? op : o)) : [...data.ops, op], plans }));
};
$('pause').onclick = () => run(() => save({ plans: data.plans.map((p) => (p.id === target.id ? { ...p, paused: !p.paused, next: p.paused && nextMonth(p.day) > p.next ? nextMonth(p.day) : p.next } : p)) }));
$('del').onclick = () => {
  const plan = mode === 'plan';
  if (!confirm(plan ? '¿Borrar este plan? Lo que ya has aportado no se borra.' : '¿Borrar esta operación? No se puede deshacer.')) return;
  run(() => save(plan ? { plans: data.plans.filter((p) => p.id !== target.id) } : { ops: data.ops.filter((o) => o.id !== target.id) }));
};

async function saveCopy() {
  const f = new File([store.exportCopy(data)], `inversiones-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) { try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function openCopy(text = '', error = '') { $('copyText').value = text; $('copyError').textContent = error; $('copySheet').showModal(); }
async function restore(text) { data = await store.importCopy(text); toast('Inversiones guardadas en este móvil'); location.hash = '#/'; refresh(); }
async function pasteCopy() {
  let text;
  try { text = await navigator.clipboard.readText(); } catch { return openCopy(); }
  try { await restore(text); } catch { openCopy('', 'Lo que tienes copiado no es tu copia. Cópiala del chat y pégala aquí.'); }
}
$('copyFile').onchange = async (e) => { const f = e.target.files[0]; if (f) $('copyText').value = await f.text(); e.target.value = ''; };
$('copyClose').onclick = () => $('copySheet').close();
$('copyForm').onsubmit = async (e) => {
  e.preventDefault();
  if (data.ops.length && !confirm('Esto sustituye las inversiones que hay ahora en este dispositivo. ¿Continuar?')) return;
  try { await restore($('copyText').value); $('copySheet').close(); }
  catch (err) { $('copyError').textContent = err.message; }
};

let adj = null;
function openAdjust(symbol) {
  adj = c.positions(data.ops).find((p) => p.symbol === symbol);
  $('adjInfo').textContent = `Escribe lo que vale ahora mismo tu posición de ${adj.name} en Trade Republic. Corregiré el precio, no tus participaciones.`;
  $('adjValue').value = ''; $('adjError').textContent = ''; $('adjClear').hidden = !data.adjust[symbol];
  $('adjSheet').showModal(); $('adjValue').focus();
}
async function saveAdjust(adjust) {
  try { await save({ adjust }); $('adjSheet').close(); render(); } catch (e) { $('adjError').textContent = e.message; }
}
$('adjForm').onsubmit = async (e) => {
  e.preventDefault();
  const v = c.parseNum($('adjValue').value);
  if (!(v > 0)) return void ($('adjError').textContent = 'Escribe el valor, por ejemplo 94,62.');
  const now = await store.live([adj.symbol]);
  if (now[adj.symbol]) market[adj.symbol] = c.withLive(market[adj.symbol], now[adj.symbol]);
  const f = v / (adj.qty * market[adj.symbol].price);
  if (Math.abs(f - 1) > 0.03) return void ($('adjError').textContent = 'Hay demasiada diferencia para ser cosa del precio. Revisa las participaciones de tus compras.');
  saveAdjust({ ...data.adjust, [adj.symbol]: f });
};
$('adjClear').onclick = () => { const { [adj.symbol]: _, ...rest } = data.adjust; saveAdjust(rest); };
$('adjClose').onclick = () => $('adjSheet').close();

$('add').onclick = () => data && open('new');
$('view').onchange = (e) => { if (e.target.id === 'balPeriod') setPeriod(e.target.value); };
$('view').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { period: k, op, plan, more, adjust, copy } = b.dataset;
  if (k) { setPeriod(k); document.querySelector(`[data-period=${k}]`)?.focus({ preventScroll: true }); }
  else if (op) { const o = data.ops.find((x) => x.id === op); open('op', o, pickOf(o)); }
  else if (plan) { const p = data.plans.find((x) => x.id === plan); open('plan', p, pickOf(p)); }
  else if (more) { open('new', null, pickOf(data.ops.find((o) => o.symbol === more))); }
  else if (adjust) openAdjust(adjust);
  else if (copy === 'out') saveCopy();
  else if (copy === 'in') openCopy();
  else if (copy === 'paste') pasteCopy();
  else if ('retry' in b.dataset) refresh();
};
// Con el desplegable del balance abierto no se repinta, para que no se cierre solo.
let choosing = false;
$('view').addEventListener('pointerdown', (e) => { choosing = e.target.id === 'balPeriod'; });
$('view').addEventListener('keydown', (e) => { choosing = e.target.id === 'balPeriod' && !['Tab', 'Escape', 'Enter'].includes(e.key); });
$('view').addEventListener('change', () => { choosing = false; });
$('view').addEventListener('focusout', () => { choosing = false; });
const live = () => { if (!choosing && !document.hidden && !document.querySelector('dialog[open]')) refresh(); };
document.addEventListener('visibilitychange', live);
setInterval(live, 60000);
// Las cripto se mueven sin parar: su precio se renueva cada 5 segundos.
let ticking = false;
setInterval(async () => {
  if (ticking || choosing || document.hidden || document.querySelector('dialog[open]') || !data) return;
  const s = [...new Set(data.ops.filter((o) => o.type === 'CRYPTOCURRENCY').map((o) => o.symbol))].filter((x) => market[x]);
  if (!s.length) return;
  ticking = true;
  const ticks = await store.live(s).catch(() => ({}));
  ticking = false;
  for (const k in ticks) market[k] = c.withLive(market[k], ticks[k]);
  if (!document.querySelector('dialog[open]')) render();
}, 5000);
refresh();
window.appLista = true;
document.getElementById('fallo')?.remove();
// Retira de este móvil el modo sin conexión de las primeras versiones.
navigator.serviceWorker?.getRegistrations?.().then((all) => all.filter((r) => r.scope === new URL('./', location.href).href).forEach((r) => r.unregister())).catch(() => {});
