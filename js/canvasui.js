// Analytical canvas UI: control rail, FORM pills, appearance popover, dossier + living file, activity strip, active recall, companion orb.
import { GraphView, buildGraph, GRAPH_LIMIT } from './graph.js';
import * as F from './forms.js'; import * as I from './insight.js';
import * as V from './views.js'; import * as R from './review.js'; import * as B from './brief.js';

// X = { S, $, j, toast, esc, modal, actions:{open,pull,skill,route}, llm(prompt)->Promise<{text,ai}> }
export function createCanvas(X) {
  const { S, $, j, toast, esc } = X; let gv, ap = I.loadAppearance(), log = I.makeLog(), queue = null, keys = [], busy = 0, poll = 0, form = localStorage.getItem('nx-form') || 'constellation', axis = localStorage.getItem('nx-axis') || 'project';
  if (!F.FORMS.some(f => f[0] === form)) form = 'constellation';
  I.applyAppearance(ap); F.setPalette(ap.palette);
  let view = V.cleanView(localStorage.getItem('nx-view')), cmpMode = 'notes', rp = { events: [], i: 0, timer: null };
  const goNewNote = () => { $('nav [data-v=notes]').click(); setTimeout(() => $('#bnew') && $('#bnew').click(), 60); }, goNotes = () => $('nav [data-v=notes]').click();
  const strip = () => $('#gstrip'), setBusy = on => { busy = Math.max(0, busy + (on ? 1 : -1)); const o = $('#gorb'); if (o) o.classList.toggle('busy', busy > 0); paintLive(); };
  const note = (kind, path, text, ai = '') => { I.push(log, { kind, path, text, ai }); paintLive(); };

  // ---- rail
  function wireRail() {
    $('#gforms').innerHTML = F.FORMS.map(([k, l]) => `<button data-form="${k}" aria-pressed="${k === form}">${l}</button>`).join('');
    $('#gaxis').innerHTML = F.AXES.map(([k, l]) => `<option value="${k}" ${k === axis ? 'selected' : ''}>${l}</option>`).join('');
    const badge = () => { const f = F.FORMS.find(x => x[0] === form); $('#gfb').textContent = 'FORM: ' + (f ? f[1] : form); };
    badge();
    $('#gforms').onclick = e => { const b = e.target.closest('[data-form]'); if (!b) return; form = b.dataset.form; localStorage.setItem('nx-form', form); badge(); for (const x of $('#gforms').children) x.setAttribute('aria-pressed', x.dataset.form === form); gv.setForm(form, axis); if (form === 'orbital' && !gv.sel) toast('Orbital Focus centers the selected note; click a node to pick one.', 3500); gv.resetView(); };
    // One Layout dropdown drives the form + view pair; the full sets stay under "More ▸".
    const LAY = { graph: ['constellation', 'graph'], tree: ['tree', 'graph'], topics: ['topics', 'graph'], table: ['table', 'graph'], '3d': ['constellation', 'lattice'] };
    const syncLay = () => { const k = Object.keys(LAY).find(k => LAY[k][0] === form && LAY[k][1] === view); $('#glayout').value = k || 'custom'; };
    $('#glayout').onchange = () => { const l = LAY[$('#glayout').value]; if (!l) return; if (form !== l[0]) $(`#gforms [data-form="${l[0]}"]`).click(); setView(l[1]); };
    $('#gforms').addEventListener('click', () => setTimeout(syncLay)); $('#gviews').addEventListener('click', () => setTimeout(syncLay)); setTimeout(syncLay);
    $('#gaxis').onchange = () => { axis = $('#gaxis').value; localStorage.setItem('nx-axis', axis); gv.setForm(form, axis); };
    $('#gcol').onclick = () => { const r = $('#grail'), on = r.classList.toggle('min'); $('#gcol').setAttribute('aria-expanded', String(!on)); $('#gcol').textContent = on ? '⌄' : '⌃'; requestAnimationFrame(() => gv.draw()); };
    $('#gstripb').onclick = () => { const s = strip(); s.hidden = !s.hidden; $('#gstripb').setAttribute('aria-pressed', String(!s.hidden)); localStorage.setItem('nx-strip', s.hidden ? '0' : '1'); requestAnimationFrame(() => gv.draw()); };
    strip().hidden = localStorage.getItem('nx-strip') === '0'; $('#gstripb').setAttribute('aria-pressed', String(!strip().hidden));
    $('#gmm').onclick = () => { gv.minimap = !gv.minimap; $('#gmm').setAttribute('aria-pressed', String(gv.minimap)); gv.draw(); };
    if (matchMedia('(max-width:768px)').matches) { $('#grail').classList.add('min'); $('#gcol').setAttribute('aria-expanded', 'false'); $('#gcol').textContent = '⌄'; }   // phones start with the compact rail
    $('#grecall').onclick = recall;
    $('#gapp').onclick = () => { const p = $('#gapop'); p.hidden = !p.hidden; $('#gapp').setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) appearanceControls($('#gapop')); };
    addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#gapop').hidden) { $('#gapop').hidden = true; $('#gapp').setAttribute('aria-expanded', 'false'); } });
  }
  function appearanceControls(box) {
    box.innerHTML = `<b>Appearance &amp; display</b><div class="gsw" role="group" aria-label="Accent">${Object.entries(I.PRESETS).map(([k, p]) => `<button data-pre="${k}" style="--c:${p.ac}" aria-pressed="${k === ap.preset}" title="${p.label}" aria-label="${p.label}"></button>`).join('')}</div>
      <label><input type="checkbox" data-opt="continuous" ${ap.continuous ? 'checked' : ''}> Link continuous points</label><label><input type="checkbox" data-opt="subtitles" ${ap.subtitles ? 'checked' : ''}> Subtitles / excerpts</label>
      <label><input type="checkbox" data-lab="hover" ${ap.labels === 'hover' ? 'checked' : ''}> Labels on hover only</label><label><input type="checkbox" data-lab="selected" ${ap.labels === 'selected' ? 'checked' : ''}> Labels on selected nodes only</label>
      <div class="gsw gpal" role="group" aria-label="Color preset">${Object.keys(F.PALETTES).map(k => `<button data-pal="${k}" aria-pressed="${k === ap.palette}" title="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
      <label><input type="checkbox" id="gattach" data-opt="attachments" ${ap.attachments ? 'checked' : ''}> Show attachments</label>
      <label>Node scale <input type="range" data-num="scale" min=".5" max="2" step=".1" value="${ap.scale}"></label><label>Glow / density <input type="range" data-num="glow" min="0" max="1" step=".1" value="${ap.glow}"></label>`;
    box.onchange = box.onclick = e => { const t = e.target; let ch = false, rebuild = false;
      if (t.dataset && t.dataset.num) { if (e.type !== 'change') return; ap[t.dataset.num] = +t.value; ch = true; }
      else if (t.dataset && t.dataset.pal) { ap.palette = t.dataset.pal; F.setPalette(ap.palette); ch = true; }
      else if (t.dataset && t.dataset.opt === 'attachments') { if (e.type !== 'change') return; ap.attachments = t.checked; ch = rebuild = true; }
      else if (t.dataset && t.dataset.pre) { ap.preset = t.dataset.pre; ch = true; } else if (t.dataset && t.dataset.opt) { ap[t.dataset.opt] = t.checked; ch = true; } else if (t.dataset && t.dataset.lab) { ap.labels = t.checked ? t.dataset.lab : 'zoom'; ch = true; }
      if (!ch) return; I.saveAppearance(ap); I.applyAppearance(ap); if (gv) { gv.opts = ap; if (rebuild) draw(); else gv.draw(); } appearanceControls(box); };
  }

  // ---- data -> graph
  function paintBrief() { const b = $('#gbrief'); if (b && S.vault) b.innerHTML = B.briefHTML(B.brief(S.vault, Date.now(), { signals: S.botSig || null }), esc); }
  function draw() {
    if (!gv) { gv = new GraphView($('#gc'), { onOpen: p => X.actions.open(p), onSelect: () => paintSide(), onRing: ringTip, onHover: n => { $('#gc').style.cursor = n ? 'pointer' : 'grab'; } }); gv.opts = ap; wireRail(); wireSearch(); wireViews(); ['#gq', '#gorph', '#gtags'].forEach(s => $(s).oninput = draw); $('#gz\\+').onclick = () => gv.zoom(1.25); $('#gz-').onclick = () => gv.zoom(.8); $('#gcenter').onclick = () => gv.resetView(); startPoll(); }
    if (S.state !== 'ready') return; const t0 = performance.now(), g = buildGraph(S.vault, { orphans: $('#gorph').checked, tags: $('#gtags').checked, q: $('#gq').value, attachments: ap.attachments });
    paintBrief();
    // shortcut: bridge store answers 400 for a missing file (logged as a console error), so the live Kalshi count is desktop/folder only.
    if (S.store.kind !== 'bridge' && (!S.botSigAt || Date.now() - S.botSigAt > 60000)) { S.botSigAt = Date.now(); S.store.read('Feeds/bot_signals_latest.json').then(t => { S.botSig = JSON.parse(t); paintBrief(); }).catch(() => {}); }
    keys = F.decorate(g, S.vault); $('#gtn').textContent = g.total ?? g.nodes.length; $('#gtl').textContent = g.edges.length; $('#gstat').innerHTML = g.truncated ? `showing ${GRAPH_LIMIT} of ${g.total} ${$('#gorph').checked ? '<button id="gstatx">Hide orphans</button>' : ''}` : ''; { const x = $('#gstatx'); if (x) x.onclick = () => { $('#gorph').checked = false; draw(); }; }
    gv.form = form; gv.axis = axis; gv.c.width = gv.c.clientWidth; gv.c.height = gv.c.clientHeight; gv.set(g, S.cur, keys); window.__graphBuildMs = performance.now() - t0; emptyOverlay(g); paintSide(); paintLive(); updateBadge(); applySearch();
  }
  // ---- VIEW modes: Graph, Heat / Density, 3D-Lattice, Split, Compare, Replay, Glass View
  function wireViews() {
    const box = $('#gviews'); box.innerHTML = V.VIEWS.map(([k, l]) => `<button data-view="${k}" aria-pressed="${k === view}">${l}</button>`).join('');
    box.onclick = e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); }; setView(view, true);
  }
  function setView(v, init) {
    v = V.cleanView(v); if (rp.timer) { clearInterval(rp.timer); rp.timer = null; } const was = view; view = v; localStorage.setItem('nx-view', v);
    const root = $('#v-graph'); for (const k of V.VIEW_IDS) root.classList.toggle('gv-' + k, k === v); root.classList.toggle('glass', v === 'glass'); root.classList.toggle('split', v === 'split');
    for (const b of $('#gviews').children) b.setAttribute('aria-pressed', String(b.dataset.view === v));
    if (!gv) return; gv.view = v; if (v !== 'compare') gv.cmp = null; if (v !== 'replay') { gv.asOf = 0; gv.focusId = null; }
    if (v === 'replay') { rp.events = S.vault ? V.replayEvents(S.vault, log.items) : []; rp.i = Math.max(0, rp.events.length - 1); applyReplay(); }
    if (v === 'split' && !gv.sel && gv.g.nodes.length) gv.sel = [...gv.g.nodes].filter(n => n.kind === 'note').sort((a, b) => b.deg - a.deg)[0]?.id || null;
    if (!init || was !== v) gv.draw(); paintSide(); if (v === 'lattice' && !init) toast('Move the pointer over the graph to tilt the lattice.', 2500);
  }
  function applyReplay() { const ev = rp.events[rp.i]; gv.asOf = ev ? ev.ts : 0; gv.focusId = ev && gv.idx && gv.idx.has(ev.path) ? ev.path : null; gv.draw(); }
  function paintReplay() {
    const box = $('#gside'), n = rp.events.length, ev = rp.events[rp.i];
    if (!n) { box.innerHTML = '<h3 class="gh">Replay</h3><p class="muted">Nothing to replay yet: edits, syncs and clips will appear here as they happen.</p><div class="gact"><button class="pri" data-rpx="new">New note</button><button data-rpx="back">Back to Graph</button></div>'; return; }
    box.innerHTML = `<h3 class="gh">Replay <span class="gm">${rp.i + 1}/${n}</span></h3><div class="gact"><button data-rp="first" aria-label="First">⏮</button><button data-rp="prev" aria-label="Previous">◀</button><button class="pri" data-rp="play" aria-label="${rp.timer ? 'Pause' : 'Play'}">${rp.timer ? '⏸' : '▶'}</button><button data-rp="next" aria-label="Next">▶|</button><button data-rp="last" aria-label="Latest">⏭</button></div>
      <input id="rprange" type="range" min="0" max="${n - 1}" value="${rp.i}" aria-label="Replay position" style="width:100%">
      <div class="gm">${ev ? new Date(ev.ts).toLocaleString() : ''}</div><p><b>${esc(ev ? ev.text : '')}</b></p>${ev && ev.path ? `<button class="gl" data-open="${esc(ev.path)}">${esc(ev.path.split('/').pop())}</button>` : ''}
      <h4>Nearby events</h4>${rp.events.map((e, k) => [e, k]).filter(([, k]) => Math.abs(k - rp.i) <= 3).map(([e, k]) => `<button class="gev${k === rp.i ? ' rp' : ''}" data-rpgo="${k}"><i>${I.ICON[e.kind] || '•'}</i><span>${esc(e.text)}</span></button>`).join('')}
      <p class="muted">Notes edited after this moment are dimmed on the canvas.</p>`;
    const rg = $('#rprange'); rg.oninput = () => { rp.i = +rg.value; applyReplay(); paintReplay(); };
  }
  function replayStep(a) { const n = rp.events.length; if (a === 'play') { if (rp.timer) { clearInterval(rp.timer); rp.timer = null; } else { if (rp.i >= n - 1) rp.i = 0; rp.timer = setInterval(() => { if (rp.i >= n - 1) { clearInterval(rp.timer); rp.timer = null; } else rp.i++; applyReplay(); paintReplay(); }, 700); } } else rp.i = a === 'first' ? 0 : a === 'last' ? n - 1 : V.stepIndex(rp.i, a === 'next' ? 1 : -1, n); applyReplay(); paintReplay(); }
  function paintCompare() {
    const box = $('#gside'), a = gv.sel, b = gv.cmp, tabs = `<div class="gact"><button data-cmpm="notes" aria-pressed="${cmpMode === 'notes'}">Notes</button><button data-cmpm="projects" aria-pressed="${cmpMode === 'projects'}">Projects</button></div>`;
    const row = (l, x, y) => `<tr><th>${esc(l)}</th><td class="gm">${x}</td><td class="gm">${y}</td></tr>`, short = t => esc(String(t).length > 28 ? String(t).slice(0, 27) + '…' : t);
    if (cmpMode === 'projects') {
      const ks = keys.length ? keys : ['loose']; const ka = box.dataset.pa && ks.includes(box.dataset.pa) ? box.dataset.pa : ks[0], kb = box.dataset.pb && ks.includes(box.dataset.pb) ? box.dataset.pb : ks[Math.min(1, ks.length - 1)], c = V.compareProjects(gv.g, ka, kb), sel = (id, v) => `<select id="${id}" aria-label="Project">${ks.map(k => `<option ${k === v ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`;
      box.innerHTML = `<h3 class="gh">Compare</h3>${tabs}<table class="gcmp"><tr><th></th><td>${sel('cmpa', ka)}</td><td>${sel('cmpb', kb)}</td></tr>${row('Notes', c.a.notes, c.b.notes)}${row('Links', c.a.links, c.b.links)}${row('Unlinked', c.a.orphans, c.b.orphans)}${row('Avg degree', c.a.avgDegree, c.b.avgDegree)}${row('Latest edit', c.a.latest ? new Date(c.a.latest).toLocaleDateString() : '–', c.b.latest ? new Date(c.b.latest).toLocaleDateString() : '–')}</table>`;
      box.dataset.pa = ka; box.dataset.pb = kb; $('#cmpa').onchange = e => { box.dataset.pa = e.target.value; paintCompare(); }; $('#cmpb').onchange = e => { box.dataset.pb = e.target.value; paintCompare(); }; return;
    }
    const best = [...gv.g.nodes].filter(n => n.kind === 'note').sort((x, y) => y.deg - x.deg).slice(0, 4);
    if (!a) { box.innerHTML = `<h3 class="gh">Compare</h3>${tabs}<p class="muted">Click a node on the canvas to pick the first note.</p>${best.length ? best.map(n => `<button class="gl" data-sel="${esc(n.id)}">${esc(n.label)}</button>`).join('') : '<p class="muted">No notes yet.</p><div class="gact"><button class="pri" data-rpx="new">New note</button></div>'}`; return; }
    if (!b) { const near = [...(gv.neighbors(a) || [])].filter(x => x !== a).slice(0, 6); box.innerHTML = `<h3 class="gh">Compare</h3>${tabs}<p><span class="gchip">A</span> ${esc(a.split('/').pop())}</p><p class="muted">Now click a second node, or pick one:</p>${(near.length ? near : best.filter(n => n.id !== a).map(n => n.id)).map(id => `<button class="gl" data-cmpb="${esc(id)}">${esc(id.split('/').pop().replace(/\.md$/, ''))}</button>`).join('') || '<span class="muted">This is the only note.</span>'}<div class="gact"><button data-cact="clear">Clear</button></div>`; return; }
    const c = V.compareNotes(S.vault, a, b); if (!c) { gv.cmp = null; return paintCompare(); }
    const list = xs => xs.length ? xs.slice(0, 6).map(x => esc(x)).join(', ') + (xs.length > 6 ? ' +' + (xs.length - 6) : '') : '–';
    box.innerHTML = `<h3 class="gh">Compare</h3>${tabs}<table class="gcmp"><tr><th></th><td><span class="gchip">A</span> ${short(c.a.title)}</td><td><span class="gchip">B</span> ${short(c.b.title)}</td></tr>${row('Project', esc(c.a.project), esc(c.b.project))}${row('Words', c.a.words, c.b.words)}${row('Links out', c.a.out, c.b.out)}${row('Backlinks', c.a.back, c.b.back)}${row('Tags', esc(c.a.tags.join(' ') || '–'), esc(c.b.tags.join(' ') || '–'))}${row('Modified', c.a.mtime ? new Date(c.a.mtime).toLocaleDateString() : '–', c.b.mtime ? new Date(c.b.mtime).toLocaleDateString() : '–')}</table>
      <h4>Shared links</h4><div class="gm">${list(c.sharedLinks)}</div><h4>Shared tags</h4><div class="gm">${list(c.sharedTags)}</div><h4>Only in A</h4><div class="gm">${list(c.onlyA)}</div><h4>Only in B</h4><div class="gm">${list(c.onlyB)}</div>
      <div class="gact"><button class="pri" data-open="${esc(c.a.path)}">Open A</button><button data-open="${esc(c.b.path)}">Open B</button><button data-cact="swap">Swap</button><button data-cact="clear">Clear</button></div>`;
  }
  function addSplitPreview() {
    const box = $('#gside'), id = gv.sel, f = id && S.vault.files.get(id);
    if (f) box.insertAdjacentHTML('beforeend', `<h4>Note preview</h4><pre class="gprev">${esc(V.preview(f.text))}</pre><div class="gact"><button class="pri" data-act="open">Open full note</button><button data-add="${esc(id)}" title="Add this note or prompt to the merge tray">+ Add to Merge</button></div>`);
    else { const b = [...gv.g.nodes].filter(n => n.kind === 'note').sort((x, y) => y.deg - x.deg)[0]; box.insertAdjacentHTML('beforeend', `<h4>Note preview</h4><p class="muted">Select a node to preview it here.</p>${b ? `<button class="gl" data-sel="${esc(b.id)}">Preview ${esc(b.label)}</button>` : '<button class="pri" data-rpx="new">New note</button>'}`); }
  }
  document.addEventListener('click', e => { const t = e.target; if (!t.closest || !t.closest('#v-graph')) return;
    const rpb = t.closest('[data-rp]'), go = t.closest('[data-rpgo]'), x = t.closest('[data-rpx]'), cb = t.closest('[data-cmpb]'), ca = t.closest('[data-cact]'), cm = t.closest('[data-cmpm]');
    if (rpb) replayStep(rpb.dataset.rp); else if (go) { rp.i = +go.dataset.rpgo; applyReplay(); paintReplay(); } else if (x) { x.dataset.rpx === 'new' ? goNewNote() : setView('graph'); }
    else if (cb) { gv.cmp = cb.dataset.cmpb; gv.draw(); paintSide(); } else if (cm) { cmpMode = cm.dataset.cmpm; paintSide(); }
    else if (ca) { if (ca.dataset.cact === 'swap') { const s = gv.sel; gv.sel = gv.cmp; gv.cmp = s; } else gv.cmp = null; gv.draw(); paintSide(); } });
  // top search bar: highlights matches without rebuilding the graph; Enter selects the first match, Esc clears
  function applySearch() {
    const el = $('#gsearch'); if (!el || !gv || !gv.g) return; const q = el.value.trim().toLowerCase(), c = $('#gsc');
    if (!q) { gv.hl = null; if (c) c.textContent = ''; return gv.draw(); }
    const words = q.split(/\s+/), hit = new Set(); for (const n of gv.g.nodes) { const hay = (n.label + ' ' + n.id + ' ' + (n.tag || '') + ' ' + (n.excerpt || '')).toLowerCase(); if (words.every(w => hay.includes(w))) hit.add(n.id); }
    if (c) { c.innerHTML = hit.size + ' match' + (hit.size === 1 ? '' : 'es') + (hit.size ? '' : ' <button id="gscx">Clear search</button>'); const x = $('#gscx'); if (x) x.onclick = () => { el.value = ''; applySearch(); el.focus(); }; } gv.highlight(hit.size ? hit : new Set(['\u0001none']));
  }
  function wireSearch() { const el = $('#gsearch'); el.oninput = applySearch; el.onkeydown = e => { if (e.key === 'Escape') { el.value = ''; applySearch(); } else if (e.key === 'Enter' && gv.hl) { const id = [...gv.hl].find(x => x !== '\u0001none'); if (id) gv.select(id); } }; }
  function emptyOverlay(g) {
    const e = $('#gempty'); if (!e) return; if (g.nodes.length) { e.hidden = true; return; } const filtered = $('#gq').value || !$('#gorph').checked || $('#gtags').checked; e.hidden = false;
    e.innerHTML = filtered ? '<b>No nodes match these filters.</b><div class="gact"><button class="pri" id="gempf">Reset filters</button><button id="gempb">Back to Notes</button></div>' : '<b>Nothing to graph yet.</b><p class="muted">Notes and their [[links]] appear here.</p><div class="gact"><button class="pri" id="gempn">New note</button><button id="gempi">Import files</button><button id="gempb">Back to Notes</button></div>';
    const q = id => $(id); if (q('#gempf')) q('#gempf').onclick = () => { $('#gq').value = ''; $('#gorph').checked = true; $('#gtags').checked = false; draw(); }; if (q('#gempn')) q('#gempn').onclick = goNewNote; if (q('#gempi')) q('#gempi').onclick = () => $('nav [data-v=collect]').click(); if (q('#gempb')) q('#gempb').onclick = goNotes;
  }
  function ringTip(r, x, y, pinned) { const t = $('#gtip'); if (!r) { if (!pinned) t.hidden = true; return; } const s = r.stats; t.hidden = false; t.style.transform = `translate(${Math.round(x + 14)}px,${Math.round(y + 14)}px)`; t.innerHTML = `<b>${esc(r.key)}</b><span class="gm">${s.notes}</span> notes · <span class="gm">${s.subnotes}</span> subnotes · <span class="gm">${s.links}</span> links · <span class="gm">${s.unlinked}</span> unlinked`; }

  // ---- right panel: dossier or living file
  const chip = (t, c = '') => `<span class="gchip ${c}">${esc(t)}</span>`;
  const links = ids => ids.length ? ids.map(p => `<button class="gl" data-sel="${esc(p)}">${esc(p.split('/').pop().replace(/\.md$/, ''))}</button>`).join('') : '<span class="muted">none</span>';
  function paintSide() { if (view === 'compare') return paintCompare(); if (view === 'replay') return paintReplay(); paintSideBase(); if (view === 'split') addSplitPreview(); }
  function paintSideBase() {
    const box = $('#gside'), id = gv && gv.sel, d = id && I.dossier(S.vault, id, { pjmap: S.pjmap, feed: S.feedRecent || [], cards: queue ? queue.cards : [] });
    if (!d) { box.innerHTML = `<h3 class="gh">Living file</h3><div id="glive"></div>`; paintLive(); return; }
    box.innerHTML = `<h3 class="gh">${esc(d.title)}</h3><div class="gm mono trunc" title="${esc(d.id)}">${esc(d.id)}</div>
      <div class="gchips">${chip(d.project, 'pr')}${chip(d.words + ' words')}${chip('1-hop ' + d.counts.hop1)}${chip('2-hop ' + d.counts.hop2)}${d.cards ? chip(d.cards + ' recall') : ''}</div>
      ${d.tags.length ? `<details class="gtagsx"><summary>Tags (${d.tags.length}) ▸</summary><div class="gchips">${d.tags.slice(0, 5).map(t => chip('#' + t)).join('')}${d.tags.length > 5 ? `<details class="gmoretags"><summary>+${d.tags.length - 5} more</summary>${d.tags.slice(5).map(t => chip('#' + t)).join('')}</details>` : ''}</div></details>` : ''}
      <h4>1-hop links</h4><div class="gls">${links(d.hop1)}</div><h4>2-hop links</h4><div class="gls">${links(d.hop2)}</div>
      ${d.blueprint ? `<h4>Project blueprint</h4><div class="gm mono">${esc(d.blueprint.path)}</div><div class="gm">${esc(d.blueprint.stack)} ${d.blueprint.entry ? '· entry ' + esc(d.blueprint.entry) : ''}</div>${d.blueprint.verify.length ? `<div class="gm mono">verify: ${d.blueprint.verify.map(esc).join(' · ')}</div>` : ''}` : ''}
      ${d.skills.length ? `<h4>Attached skills</h4><div class="gchips">${d.skills.map(s => chip(s)).join('')}</div>` : ''}
      ${d.provenance.length ? `<h4>Provenance</h4>${d.provenance.map(([k, v]) => `<div class="gm"><span class="muted">${esc(k)}</span> ${esc(v)}</div>`).join('')}` : ''}
      <div class="gact"><button class="pri" data-act="open">Open note</button><button data-act="pull">Pull to project</button><button data-act="skill">Attach skill</button><button data-act="route">Route in AI</button><button data-act="clear" aria-label="Close dossier">✕</button></div>`;
  }
  function paintLive() {
    const l = $('#glive'), s = strip(); const ev = I.recent(log, 14), by = S.vault ? I.sessionsByAi(S.vault.files.values()) : I.requestsByAi(log);
    const badge = e => I.BADGE[e.kind] ? `<em class="gbadge b-${e.kind}">${I.BADGE[e.kind]}</em>` : '';
    const row = e => `<button class="gev" title="${esc(e.text || e.path)}" ${e.path ? `data-open="${esc(e.path)}"` : 'disabled'}><i>${I.ICON[e.kind] || '•'}</i>${badge(e)}<span>${esc(e.ai ? e.ai + ' · ' : '')}${esc(e.text || e.path.split('/').pop())}</span><time>${new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></button>`;
    if (l) l.innerHTML = `<div class="gai">${Object.entries(by).map(([a, n]) => `<span class="${n ? 'on' : ''}">${a} <b>${n}</b></span>`).join('')}</div>` + (ev.length ? ev.map(row).join('') : '<p class="muted">No activity yet. Notes you save and requests from connected assistants appear here.</p>');
    if (s) { const rows = ev.slice(0, 6).map((e, k) => `<button class="gev" data-ev="${esc(e.id)}" title="${esc(e.text || e.path)}"><i>${I.ICON[e.kind] || '•'}</i>${badge(e)}<span>${esc(e.ai ? e.ai + ' · ' : '')}${esc(e.text || (e.path || '').split('/').pop())}</span></button>`).join('') || '<span class="muted">idle</span>';
      s.innerHTML = `<span class="gstl">CRAWLER / SYNC LOG</span><span class="gpulse${busy ? ' on' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="gcnt gm">${log.items.length}</span><span class="gevs">${rows}</span><span class="gstr">${Object.entries(by).filter(([, n]) => n).map(([a, n]) => `${a} ${n}`).join(' · ')}</span><button id="gsreplay" title="Replay recent events">Replay</button><button id="gsclear" title="Clear the log">Clear</button>`; }
  }
  // sync log: click an entry to inspect it, Replay steps through recent events in order, Clear empties the log (memory only)
  function inspectEv(id) { const e = log.items.find(x => x.id === id), t = $('#gtip'); if (!e) return; t.hidden = false; t.style.transform = 'translate(12px,12px)'; t.innerHTML = `<b>${esc(e.kind)}${e.ai ? ' · ' + esc(e.ai) : ''}</b><span class="gm">${new Date(e.ts).toLocaleString()}</span><br>${esc(e.text)}${e.path ? `<br><button class="gl" data-open="${esc(e.path)}">${esc(e.path)}</button>` : ''} <button id="gtipx" aria-label="Close">✕</button>`; $('#gtipx').onclick = () => { t.hidden = true; }; }
  async function replay() { const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches || document.documentElement.dataset.motion === 'off', evs = I.recent(log, 8).reverse(), el = strip(); for (const e of evs) { el.querySelectorAll('.gev').forEach(b => b.classList.toggle('rp', b.dataset.ev === e.id)); if (!reduce) await new Promise(r => setTimeout(r, 380)); } el.querySelectorAll('.rp').forEach(b => b.classList.remove('rp')); }
  document.addEventListener('nx-log', e => { const d = e.detail || {}; note(d.kind || 'sync', d.path || '', d.text || '', d.ai || ''); });
  strip().addEventListener('click', e => { const ev = e.target.closest('[data-ev]'); if (ev) inspectEv(ev.dataset.ev); else if (e.target.closest('#gsreplay')) replay(); else if (e.target.closest('#gsclear')) { log.items.length = 0; paintLive(); } });
  function startPoll() { clearInterval(poll); poll = setInterval(async () => { if (document.hidden || !$('#v-graph').classList.contains('on') || S.store?.kind !== 'bridge' && !S.session) return; try { const st = await j('/api/feed/status'); S.feedRecent = st.recent || []; I.mergeFeed(log, S.feedRecent); paintLive(); } catch { /* bridge off: the stream shows local activity only */ } }, 5000); }
  document.addEventListener('click', e => { const t = e.target; if (!t.closest) return; const sel = t.closest('[data-sel]'), op = t.closest('[data-open]'), act = t.closest('#gside [data-act]');
    if (sel && gv) gv.select(sel.dataset.sel); else if (op && op.closest('#v-graph')) X.actions.open(op.dataset.open); else if (act && gv && gv.sel) { const id = gv.sel, a = act.dataset.act; if (a === 'clear') gv.select(null); else X.actions[a] && X.actions[a](id); } });

  // ---- active recall (cards only in _meta/review-queue.json; note text is never modified)
  async function loadQueue() { if (queue) return queue; try { queue = R.parseQueue(await S.store.read(R.PATH)); } catch { queue = R.emptyQueue(); } return queue; }
  const saveQueue = async () => { try { await S.store.write(R.PATH, JSON.stringify(queue)); } catch (e) { toast('Could not save the review queue: ' + e.message); } };
  async function updateBadge() { await loadQueue(); const g = R.goalStatus(queue), b = $('#grecall'); if (b) { b.innerHTML = `Recall <b class="gm">${g.label}</b>${g.due ? ` <span class="gdue">${g.due}</span>` : ''}`; b.title = `Daily objective: ${g.done}/${g.target} reviewed · ${g.due} due · streak ${R.streak(queue)} day(s)`; } }
  async function recall() {
    await loadQueue(); let added = 0; for (const f of S.vault.files.values()) added += R.addCards(queue, R.extractCards(f.path, f.text)); if (added) await saveQueue();
    let due = R.dueCards(queue); if (!due.length) { await updateBadge(); return toast(queue.cards.length ? 'Nothing due. Next review is scheduled.' : 'No cards yet. Write Q:: question :: answer lines or "question ?? answer" in a note.', 5000); }
    const step = async () => { due = R.dueCards(queue); const c = due[0], g = R.goalStatus(queue); if (!c) { await updateBadge(); return; }
      const v = await X.modal(`<form method="dialog"><h3>Active recall <span class="muted">${g.label} today · ${due.length} due</span></h3><p class="muted">${esc(c.path)}</p><p><b>${esc(c.q)}</b></p><p id="rans" hidden>${esc(c.a)}</p><menu><button type="button" id="rshow">Show answer</button><span id="rgr" hidden><button value="0">Again</button><button value="1">Hard</button><button value="2" class="pri">Good</button><button value="3">Easy</button></span><button value="x">Stop</button></menu></form>`,
        d => { d.querySelector('#rshow').onclick = () => { d.querySelector('#rans').hidden = false; d.querySelector('#rgr').hidden = false; d.querySelector('#rshow').hidden = true; }; });
      if (!/^[0-3]$/.test(v)) { await updateBadge(); return; } R.grade(c, +v); R.record(queue); await saveQueue(); await updateBadge(); step(); };
    step();
  }

  // ---- companion orb: quick prompt / research over the vault; output goes to _inbox/ai-sync/ with [[citations]]
  function wireOrb() {
    const orb = $('#gorb'), bar = $('#gorbbar'); orb.dataset.glow = localStorage.getItem('nx-orb') === 'off' ? 'off' : 'on'; orb.classList.toggle('quiet', orb.dataset.glow === 'off');
    orb.onclick = () => { bar.hidden = !bar.hidden; orb.setAttribute('aria-expanded', String(!bar.hidden)); if (!bar.hidden) $('#gorbq').focus(); };
    orb.oncontextmenu = e => { e.preventDefault(); const off = orb.dataset.glow !== 'off'; orb.dataset.glow = off ? 'off' : 'on'; orb.classList.toggle('quiet', off); localStorage.setItem('nx-orb', off ? 'off' : 'on'); toast('Orb glow ' + (off ? 'off' : 'on')); };
    $('#gorbgo').onclick = research; $('#gorbq').onkeydown = e => { if (e.key === 'Enter') research(); if (e.key === 'Escape') orb.click(); };
  }
  async function research() {
    const q = $('#gorbq').value.trim(); if (!q) return; if (S.state !== 'ready') return toast('Open a vault first.');
    const notes = I.pickNotes(S.vault, q); if (!notes.length) return toast('No notes match those words. Try other keywords.', 4500);
    const out = $('#gorbout'); out.hidden = false; out.textContent = `Reading ${notes.length} notes…`; setBusy(true); note('ai', '', 'research: ' + q.slice(0, 60), 'ollama');
    try { const r = await X.llm(I.researchPrompt(q, notes)), n = I.researchNote(q, r.text, notes, { ai: r.ai || 'ollama', project: F.projectOf(S.cur || '', null) }), path = `_inbox/ai-sync/${n.title.replace(/[\\/:*?"<>|]/g, '').trim() || 'Research'} ${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
      const mt = await S.store.write(path, n.md); S.vault.put(path, n.md, mt); note('write', path, 'research note', r.ai || 'ollama'); out.innerHTML = `Filed <button class="gl" data-open="${esc(path)}">${esc(path.split('/').pop())}</button> citing ${n.linked.map(esc).join(', ')}`; }
    catch (e) { out.textContent = e instanceof TypeError ? 'Bridge not reachable.' : (e.message || 'Model call failed.'); } finally { setBusy(false); }
  }
  return { draw, note, busy: setBusy, wireOrb, appearanceControls, get gv() { return gv; }, get log() { return log; }, updateBadge, getAppearance: () => ap, dispose() { clearInterval(poll); } };
}
