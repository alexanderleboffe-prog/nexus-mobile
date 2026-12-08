// Chart Read + Crawler Log. Plots ONLY real price history that already exists in the vault's feed files (Feeds/*.json written by the
// existing market tools). If no price history exists for a symbol the panel says Unavailable / Error: it never draws sample data.
// Pure functions (tested) first, then create(h) which paints and wires the panel.
import { trunc } from './simple.js';

export const TAGS = ['HIGH', 'CROSS', 'STOP', 'RSI', 'LEVEL', '200-DAY', 'LOW'];
const num = x => typeof x === 'number' && Number.isFinite(x) ? x : (typeof x === 'string' && x.trim() !== '' && Number.isFinite(+x) ? +x : null);
const r2 = x => Math.round(x * 100) / 100;
// A bar list in one of the shapes the feed tools use: bars/ohlcv/candles/series rows, or parallel closes[] (+dates[], volumes[]).
export function normalizeBars(e) {
  const rows = e.bars || e.ohlcv || e.candles || e.series, out = [];
  if (Array.isArray(rows)) for (const r of rows) {
    if (Array.isArray(r)) { const [t, o, h, l, c, v] = r; const cc = num(c); if (cc !== null) out.push({ t: String(t ?? ''), o: num(o) ?? cc, h: num(h) ?? cc, l: num(l) ?? cc, c: cc, v: num(v) ?? 0 }); continue; }
    if (!r || typeof r !== 'object') continue; const c = num(r.c ?? r.close ?? r.Close); if (c === null) continue;
    out.push({ t: String(r.t ?? r.date ?? r.time ?? r.timestamp ?? r.d ?? ''), o: num(r.o ?? r.open) ?? c, h: num(r.h ?? r.high) ?? c, l: num(r.l ?? r.low) ?? c, c, v: num(r.v ?? r.volume) ?? 0 });
  } else if (Array.isArray(e.closes)) e.closes.forEach((x, i) => { const c = num(x); if (c !== null) out.push({ t: String((e.dates || e.times || [])[i] ?? ''), o: c, h: c, l: c, c, v: num((e.volumes || [])[i]) ?? 0 }); });
  return out;
}
// -> { symbols: [{symbol, bars, entry, source}], notes: [{symbol, source, why}] }.  notes = real entries that have no price history or an error.
export function extractSeries(json, source = '') {
  const list = Array.isArray(json) ? json : json && Array.isArray(json.symbols) ? json.symbols : json && (json.symbol || json.ticker) ? [json] : [], symbols = [], notes = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue; const symbol = String(e.symbol || e.ticker || '').toUpperCase(); if (!symbol) continue;
    if (e.error) { notes.push({ symbol, source, why: 'Error: ' + String(e.error) }); continue; }
    const bars = normalizeBars(e); if (bars.length >= 2) symbols.push({ symbol, bars, entry: e, source }); else notes.push({ symbol, source, why: 'Unavailable: this feed has indicators for ' + symbol + ' but no price history.', entry: e });
  }
  return { symbols, notes };
}
export const sma = (xs, n) => xs.map((_, i) => i + 1 < n ? null : r2(xs.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));
export function rsi(cl, n = 14) {
  const out = cl.map(() => null); if (cl.length <= n) return out; let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = cl[i] - cl[i - 1]; d >= 0 ? g += d : l -= d; } g /= n; l /= n; out[n] = l === 0 ? 100 : r2(100 - 100 / (1 + g / l));
  for (let i = n + 1; i < cl.length; i++) { const d = cl[i] - cl[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; out[i] = l === 0 ? 100 : r2(100 - 100 / (1 + g / l)); }
  return out;
}
const levelsOf = e => { const vp = e && e.volume_profile || {}, L = []; for (const [k, v] of [['POC', vp.poc], ['VAH', vp.vah], ['VAL', vp.val], ['call wall', e && e.call_wall], ['put wall', e && e.put_wall], ['gamma flip', e && e.gamma_flip]]) { const x = num(v); if (x !== null) L.push([k, x]); } return L; };
// Events derived from the real bars (and real level fields on the same entry). Nothing is emitted unless the data supports it.
export function findEvents(bars, entry = {}, { lookback = 50 } = {}) {
  const cl = bars.map(b => b.c), s20 = sma(cl, 20), s50 = sma(cl, 50), s200 = sma(cl, 200), rs = rsi(cl), ev = [], add = (i, tag, summary) => ev.push({ i, date: bars[i].t, tag, summary });
  const lv = levelsOf(entry), stop = num(entry.stop ?? entry.stop_loss ?? entry.stop_price); let stopHit = false;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1];
    if (i >= lookback) { const w = bars.slice(i - lookback, i); if (b.h > Math.max(...w.map(x => x.h))) add(i, 'HIGH', `New ${lookback}-bar high ${r2(b.h)}`); if (b.l < Math.min(...w.map(x => x.l))) add(i, 'LOW', `New ${lookback}-bar low ${r2(b.l)}`); }
    if (s20[i] !== null && s50[i] !== null && s20[i - 1] !== null && s50[i - 1] !== null) { if (s20[i - 1] <= s50[i - 1] && s20[i] > s50[i]) add(i, 'CROSS', '20-bar average crossed above the 50-bar average'); if (s20[i - 1] >= s50[i - 1] && s20[i] < s50[i]) add(i, 'CROSS', '20-bar average crossed below the 50-bar average'); }
    if (s200[i] !== null && s200[i - 1] !== null) { if (p.c <= s200[i - 1] && b.c > s200[i]) add(i, '200-DAY', `Closed above the 200-bar average (${s200[i]})`); if (p.c >= s200[i - 1] && b.c < s200[i]) add(i, '200-DAY', `Closed below the 200-bar average (${s200[i]})`); }
    if (rs[i] !== null && rs[i - 1] !== null) { if (rs[i - 1] < 70 && rs[i] >= 70) add(i, 'RSI', `RSI rose to ${rs[i]} (overbought zone)`); if (rs[i - 1] > 30 && rs[i] <= 30) add(i, 'RSI', `RSI fell to ${rs[i]} (oversold zone)`); }
    for (const [k, x] of lv) if ((p.c < x && b.c >= x) || (p.c > x && b.c <= x)) add(i, 'LEVEL', `Price crossed the ${k} at ${r2(x)}`);
    if (stop !== null && !stopHit && p.c >= stop && b.c < stop) { stopHit = true; add(i, 'STOP', `Closed below the stop level ${r2(stop)}`); }
  }
  const order = Object.fromEntries(TAGS.map((t, k) => [t, k])); return ev.sort((a, b) => a.i - b.i || order[a.tag] - order[b.tag]);
}
export const stepIndex = (n, cur, dir) => n === 0 ? -1 : cur < 0 ? (dir > 0 ? 0 : n - 1) : Math.min(n - 1, Math.max(0, cur + dir));
// Maps bars to SVG geometry (price pane, volume pane, RSI pane).
export function geometry(bars, { w = 900, h = 440 } = {}) {
  const padL = 8, padR = 52, x0 = padL, x1 = w - padR, n = bars.length, step = (x1 - x0) / Math.max(1, n - 1), X = i => x0 + i * step;
  const hi = Math.max(...bars.map(b => b.h)), lo = Math.min(...bars.map(b => b.l)), pr = [16, 270], vo = [282, 342], rs = [358, 428], span = hi - lo || 1, vmax = Math.max(1, ...bars.map(b => b.v));
  return { w, h, x0, x1, step, X, hi, lo, pr, vo, rs, Y: v => pr[1] - (v - lo) / span * (pr[1] - pr[0]), VY: v => vo[1] - v / vmax * (vo[1] - vo[0]), RY: v => rs[1] - v / 100 * (rs[1] - rs[0]) };
}
const poly = (xs, ys) => { let d = '', pen = false; xs.forEach((x, i) => { if (ys[i] === null) { pen = false; return; } d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + ys[i].toFixed(1); pen = true; }); return d; };
export function chartSVG(bars, events, sel, esc = s => s, entry = {}) {
  const g = geometry(bars), cl = bars.map(b => b.c), xs = bars.map((_, i) => g.X(i)), m20 = sma(cl, 20), m50 = sma(cl, 50), m200 = sma(cl, 200), rs = rsi(cl), bw = Math.max(1, g.step * .6);
  const line = (a, cls) => a.some(v => v !== null) ? `<path class="${cls}" d="${poly(xs, a.map(v => v === null ? null : g.Y(v)))}"/>` : '';
  const tagCls = t => t === '200-DAY' ? 'd200' : t.toLowerCase();
  const pins = events.map((e, k) => { const x = g.X(e.i), up = ['HIGH', 'CROSS', 'RSI', 'LEVEL', '200-DAY'].includes(e.tag) && e.tag !== 'LOW', y = g.Y(bars[e.i].c), ty = Math.max(24, Math.min(g.pr[1] - 4, up ? y - 16 : y + 22));
    return `<g class="pin ${tagCls(e.tag)}${k === sel ? ' on' : ''}" data-ev="${k}" tabindex="0" role="button" aria-label="${esc(e.tag + ' at bar ' + (e.i + 1) + ': ' + e.summary)}" data-tip="${esc(e.tag + ' · ' + e.date + ' · ' + trunc(e.summary, 70))}"><line x1="${x}" x2="${x}" y1="${y}" y2="${ty}"/><rect x="${x - 21}" y="${ty - 9}" width="42" height="14" rx="3"/><text x="${x}" y="${ty + 2}" text-anchor="middle">${esc(e.tag)}</text></g>`; }).join('');
  const lv = levelsOf(entry).map(([k, x]) => x >= g.lo && x <= g.hi ? `<g class="lvl"><line x1="${g.x0}" x2="${g.x1}" y1="${g.Y(x)}" y2="${g.Y(x)}"/><text x="${g.x1 + 3}" y="${g.Y(x) + 3}">${esc(k)}</text></g>` : '').join('');
  const cursor = sel >= 0 && events[sel] ? `<line class="cursor" x1="${g.X(events[sel].i)}" x2="${g.X(events[sel].i)}" y1="${g.pr[0]}" y2="${g.rs[1]}"/>` : '';
  return `<svg class="cchart" viewBox="0 0 ${g.w} ${g.h}" role="img" aria-label="Price chart with moving averages, volume and RSI" preserveAspectRatio="xMidYMid meet">
   <text class="ax" x="${g.x1 + 3}" y="${g.pr[0] + 4}">${r2(g.hi)}</text><text class="ax" x="${g.x1 + 3}" y="${g.pr[1]}">${r2(g.lo)}</text>
   <path class="px" d="${poly(xs, cl.map(v => g.Y(v)))}"/>${line(m20, 'm20')}${line(m50, 'm50')}${line(m200, 'm200')}${lv}
   ${bars.map((b, i) => `<rect class="vol${b.c >= (bars[i - 1] || b).c ? ' up' : ''}" x="${(xs[i] - bw / 2).toFixed(1)}" y="${g.VY(b.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(g.vo[1] - g.VY(b.v)).toFixed(1)}"/>`).join('')}
   <text class="ax" x="${g.x1 + 3}" y="${g.vo[0] + 8}">Vol</text>
   <line class="rsl" x1="${g.x0}" x2="${g.x1}" y1="${g.RY(70)}" y2="${g.RY(70)}"/><line class="rsl" x1="${g.x0}" x2="${g.x1}" y1="${g.RY(30)}" y2="${g.RY(30)}"/><path class="rsi" d="${poly(xs, rs.map(v => v === null ? null : g.RY(v)))}"/>
   <text class="ax" x="${g.x1 + 3}" y="${g.RY(70) + 3}">70</text><text class="ax" x="${g.x1 + 3}" y="${g.RY(30) + 3}">30</text><text class="ax" x="${g.x1 + 3}" y="${g.rs[0] + 3}">RSI</text>${cursor}${pins}</svg>`;
}
export const legendHTML = (bars) => { const cl = bars.map(b => b.c); return `<span class="lg px">Price</span>${bars.length >= 20 ? '<span class="lg m20">20-bar avg</span>' : ''}${bars.length >= 50 ? '<span class="lg m50">50-bar avg</span>' : ''}${bars.length >= 200 ? '<span class="lg m200">200-bar avg</span>' : ''}<span class="lg v">Volume</span><span class="lg r">RSI 14</span>`; };

export function create(h) {
  const { S, $, $$, esc } = h; const C = S.chart = S.chart || { sym: null, sel: -1, play: false, timer: null, data: null };
  const stop = () => { C.play = false; clearInterval(C.timer); C.timer = null; };
  async function load() {
    const res = { symbols: [], notes: [], errors: [], files: [] };
    // Known feed files (absent is normal) plus fenced ```json blocks inside existing Feeds/ and Trading/ notes. Only what is already in the vault.
    const known = ['Feeds/levels_latest.json', 'Feeds/bot_signals_latest.json'], docs = [];
    for (const p of known) { let t; try { t = await S.store.read(p); } catch { continue; } res.files.push(p); try { docs.push([p, JSON.parse(t)]); } catch (e) { res.errors.push(`${p}: could not be read (${e.message || e})`); } }
    if (S.vault) for (const f of S.vault.files.values()) { if (!/^(Feeds|Trading)\//.test(f.path)) continue; for (const m of String(f.text).matchAll(/```json\s*\n([\s\S]*?)\n```/g)) { res.files.push(f.path); try { docs.push([f.path, JSON.parse(m[1])]); } catch (e) { res.errors.push(`${f.path}: a json block could not be read (${e.message || e})`); } } }
    for (const [p, j] of docs) { const r = extractSeries(j, p); res.symbols.push(...r.symbols); res.notes.push(...r.notes); }
    C.data = res; if (!res.symbols.find(s => s.symbol === C.sym)) C.sym = res.symbols[0] ? res.symbols[0].symbol : null; return res;
  }
  const cur = () => C.data && C.data.symbols.find(s => s.symbol === C.sym);
  const events = () => { const s = cur(); return s ? (s._ev || (s._ev = findEvents(s.bars, s.entry))) : []; };
  function unavailable(d) {
    const noFeed = !d.files.length, parts = [];
    if (!d.errors.length && noFeed) parts.push('<p><b>Unavailable.</b> No market feed exists in your vault yet (<code>Feeds/*.json</code>). Run <b>Run Paper Check</b> or the levels feed on the Local Engine, then reopen this panel.</p>');
    for (const e of d.errors) parts.push(`<p class="er"><b>Error.</b> ${esc(e)}</p>`);
    for (const n of d.notes) { const e = n.entry || {}, fx = (k, v) => v == null ? '' : `<li><span>${k}</span><b>${esc(String(v))}</b></li>`;
      parts.push(`<div class="cnote"><h4 title="${esc(n.source)}">${esc(n.symbol)} <small>${esc(trunc(n.source, 40))}</small></h4><p class="${n.why.startsWith('Error') ? 'er' : 'muted'}">${esc(n.why)}${n.why.startsWith('Unavailable') ? ' A chart and event log need bars (date, close, volume), and none were saved.' : ''}</p>${n.entry ? `<ul class="snap">${fx('Price', e.price)}${fx('RSI', e.rsi)}${fx('20 / 50 average', e.ema20 != null ? e.ema20 + ' / ' + e.ema50 : null)}${fx('Value area', e.volume_profile ? `${e.volume_profile.val}–${e.volume_profile.vah} (POC ${e.volume_profile.poc})` : null)}</ul><p class="muted">These are the real saved values. No chart is drawn from them.</p>` : ''}</div>`); }
    if (!parts.length) parts.push('<p><b>Unavailable.</b> The feeds in your vault contain no price history.</p>');
    return `<div class="cunav" role="status">${parts.join('')}</div>`;
  }
  function paint() {
    const box = $('#chartbox'); if (!box) return; const d = C.data;
    if (!d) { box.innerHTML = '<p class="muted pad">Loading chart data…</p>'; return; }
    const s = cur(), ev = events();
    if (!s) { box.innerHTML = head(d) + unavailable(d); wire(box); return; }
    const sel = C.sel, e = ev[sel], bar = e ? e.i : s.bars.length - 1, b = s.bars[bar];
    box.innerHTML = head(d) + `<div class="cwrap"><div class="cleg">${legendHTML(s.bars)}</div><div class="cplot">${chartSVG(s.bars, ev, sel, esc, s.entry)}<div id="ctip" class="ctip" role="tooltip" hidden></div></div>
      <div class="cctl" role="group" aria-label="Step through events"><button type="button" data-cs="prev" data-tip="Previous event (←)" aria-label="Previous event" ${ev.length ? '' : 'disabled'}>◀ Prev</button><button type="button" data-cs="play" class="pri" data-tip="${C.play ? 'Pause' : 'Play through events'} (Space)" aria-label="${C.play ? 'Pause' : 'Play'}" ${ev.length ? '' : 'disabled'}>${C.play ? '❚❚ Pause' : '▶ Play'}</button><button type="button" data-cs="next" data-tip="Next event (→)" aria-label="Next event" ${ev.length ? '' : 'disabled'}>Next ▶</button>
        <span class="ccount" aria-live="polite">Bar ${bar + 1} / ${s.bars.length}${ev.length ? ` · Event ${sel < 0 ? '–' : sel + 1} / ${ev.length}` : ' · no events in this data'}</span><span class="cclose muted" title="${esc(b.t)}">${esc(b.t)} · close ${b.c}</span></div>
      <div class="clog"><table><caption class="sr">Crawler Log</caption><thead><tr><th>Bar</th><th>Date</th><th>Event</th><th>Summary</th></tr></thead><tbody>${ev.map((x, k) => `<tr data-ev="${k}" tabindex="0" class="${k === sel ? 'on' : ''}"><td>${x.i + 1}</td><td title="${esc(x.date)}">${esc(trunc(x.date, 12))}</td><td><em class="tg ${x.tag === '200-DAY' ? 'd200' : x.tag.toLowerCase()}">${esc(x.tag)}</em></td><td title="${esc(x.summary)}">${esc(trunc(x.summary, 90))}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No events: nothing in this price history crossed a level, average or RSI zone.</td></tr>'}</tbody></table></div>
      <p class="muted cfoot" title="${esc(s.source)}">Source: ${esc(trunc(s.source, 50))} · ${s.bars.length} saved bars · read-only, paper-safe · nothing here can place an order.</p></div>`;
    wire(box); const row = $('tr.on', box); row && row.scrollIntoView && row.scrollIntoView({ block: 'nearest' });
  }
  const head = d => `<div class="chead"><button type="button" class="back2" data-cb="back" data-tip="Back to Automate" aria-label="Back to Automate">←</button><h2>Chart Read</h2>${d.symbols.length ? `<label class="sel csym"><span class="sr">Symbol</span><select id="csym" aria-label="Symbol">${d.symbols.map(x => `<option ${x.symbol === C.sym ? 'selected' : ''}>${esc(x.symbol)}</option>`).join('')}</select></label>` : ''}<button type="button" data-cb="reload" data-tip="Reload from your vault" aria-label="Reload">⟳</button></div>`;
  function select(k) { const ev = events(); C.sel = ev.length ? Math.min(ev.length - 1, Math.max(0, k)) : -1; paint(); }
  function step(dir) { select(stepIndex(events().length, C.sel, dir)); }
  function wire(box) {
    box.onclick = async e => {
      const t = e.target, cs = t.closest('[data-cs]'), ev = t.closest('[data-ev]'), cb = t.closest('[data-cb]');
      if (cs) { const a = cs.dataset.cs; if (a === 'prev') { stop(); step(-1); } else if (a === 'next') { stop(); step(1); } else if (a === 'play') toggle(); tipFlash(`[data-cs=${a}]`); return; }
      if (ev) { const k = ev.dataset.ev, inPlot = !!ev.closest('.cplot'); stop(); select(+k); tipFlash(inPlot ? `.pin[data-ev="${k}"]` : `tr[data-ev="${k}"]`); return; }
      if (cb) { if (cb.dataset.cb === 'back') { stop(); h.show('auto'); } else { C.data = null; paint(); await load(); paint(); } }
    };
    box.onkeydown = e => { const ev = e.target.closest && e.target.closest('[data-ev]'); if (ev && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); stop(); select(+ev.dataset.ev); } if (e.target.tagName === 'SELECT') return; if (e.key === 'ArrowRight') { stop(); step(1); } if (e.key === 'ArrowLeft') { stop(); step(-1); } };
    const sym = $('#csym', box); if (sym) sym.onchange = () => { stop(); C.sym = sym.value; C.sel = -1; paint(); };
    // tooltips: hover and keyboard focus (focus-visible) show the same text a touch tap shows
    const tip = $('#ctip', box); const show = el => { const t = el.dataset.tip; if (!t) return; if (el.closest('.cplot')) { tip.textContent = t; tip.hidden = false; const r = el.getBoundingClientRect(), p = $('.cplot', box).getBoundingClientRect(); tip.style.left = Math.max(4, Math.min(p.width - 220, r.left - p.left - 90)) + 'px'; tip.style.top = Math.max(0, r.top - p.top - 34) + 'px'; } };
    const hide = () => { tip.hidden = true; };
    $$('.pin', box).forEach(p => { p.onmouseenter = () => show(p); p.onmouseleave = hide; p.onfocus = () => { if (p.matches(':focus-visible')) show(p); }; p.onblur = hide; });
  }
  function tipFlash(sel) {   // touch trigger: the panel repaints on every step, so look the element up again in the new DOM
    const el = $('#chartbox ' + sel); if (!el || !el.dataset.tip) return; el.classList.add('tipon'); setTimeout(() => el.classList.remove('tipon'), 2200);
    const t = $('#ctip'); if (t && el.closest('.cplot')) { t.textContent = el.dataset.tip; t.hidden = false; setTimeout(() => { t.hidden = true; }, 2200); } }
  function toggle() { if (C.play) { stop(); return paint(); } if (!events().length) return; C.play = true; paint(); C.timer = setInterval(() => { const n = events().length; if (C.sel >= n - 1) { stop(); return paint(); } step(1); }, 1200); }
  async function open() { const box = $('#chartbox'); if (!box) return; stop(); C.data = null; paint(); try { await load(); } catch (e) { C.data = { symbols: [], notes: [], errors: [String(e.message || e)], files: [] }; } paint(); }
  return { open, paint, stop };
}
