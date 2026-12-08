// Prompt & Note Studio UI: Capture composer (Note | Prompt, Refine), Explore action strip + merge tray, Run launcher.
// All logic is in studio.js (pure, tested); this file only paints and wires. `h` = helpers from app.js (late-bound, so order does not matter).
import * as SU from './studio.js';
import * as AR from './arena.js';
import * as AI from './ai.js';
// Arena progress in the words people use: Spawn -> Attack -> Defend -> Judge (+ Done). Maps the bracket's internal track names.
const STEP = { Idle: -1, Matching: 0, Pulling: 0, Attacking: 1, Defending: 2, Judging: 3, Staged: 4 };
export const stageHTML = cur => { const i = STEP[cur] ?? -1; return `<div class="sstages" role="img" aria-label="Progress: ${[...SU.STAGES, 'Done'][Math.max(0, i)] || 'Idle'}">${[...SU.STAGES, 'Done'].map((t, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}">${t}</span>`).join('<i>→</i>')}</div>`; };
const trunc = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

export function create(h) {
  const { S, $, $$, esc } = h; S.tray = S.tray || []; S.smode = S.smode || 'note'; S.bundle = S.bundle || null; S.runSrc = S.runSrc || 'note'; S.runSkill = S.runSkill || 'arena';
  const file = p => S.vault && S.vault.files.get(p);
  const itemsOf = paths => paths.map(p => { const f = file(p); return f && { path: p, text: f.text }; }).filter(Boolean);
  const userSk = () => SU.userSkills(S.vault ? [...S.vault.files.values()].map(f => ({ path: f.path, text: f.text })) : []);
  const allSkills = () => [...SU.SKILLS, ...userSk()];
  const pills = (items, cur, attr) => `<span class="pills" role="radiogroup">${items.map(([v, l]) => `<button type="button" class="pl${v === cur ? ' on' : ''}" role="radio" aria-checked="${v === cur}" data-${attr}="${esc(v)}">${esc(l)}</button>`).join('')}</span>`;

  async function saveDoc(d) {   // {path (no .md), text} -> vault (local bridge, folder, or GitHub in Cloud mode)
    const p = d.path.replace(/\.md$/, '') + '.md', mt = await S.store.write(p, d.text); S.vault.put(p, d.text, mt); h.filters(); h.tree(); h.manifestSoon(); return p;
  }
  const flip = (box, kind) => { S.smode = kind; const b = $('#psave', box); if (b) b.textContent = S.smode === 'prompt' ? 'Save Prompt' : 'Save Note'; $$('[data-smode]', box).forEach(x => { const on = x.dataset.smode === kind; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); };

  // ---------- Capture: composer ----------
  function composerHTML() {
    return `<div class="pills smode" id="smode" role="radiogroup" aria-label="Note or Prompt">${[['note', '📝 Note'], ['prompt', '💬 Prompt']].map(([v, l]) => `<button type="button" class="pl${S.smode === v ? ' on' : ''}" role="radio" aria-checked="${S.smode === v}" data-smode="${v}" title="${v === 'prompt' ? 'Saved to Prompts/ and indexed as a reusable prompt' : 'Saved as a note'}">${l}</button>`).join('')}<span class="muted" id="sdetect" aria-live="polite"></span></div>`;
  }
  function wireComposer(box, fail) {
    const t = $('#ctext', box), orig = $('#psave', box).onclick; if (!t) return; flip(box, S.smode);
    const detect = () => { const k = SU.detectKind(t.value); if (!S.smodeManual && k !== 'url' && t.value.trim()) flip(box, k); const bt = $('#psave', box); if (k === 'url') bt.textContent = 'Clip Link'; else bt.textContent = S.smode === 'prompt' ? 'Save Prompt' : 'Save Note'; $('#sdetect', box).textContent = t.value.trim() ? (k === 'url' ? '→ link' : k === 'prompt' ? '→ looks like a prompt' : '') : ''; };
    const prev = t.oninput; t.oninput = e => { prev && prev(e); detect(); };
    $('#smode', box).onclick = e => { const b = e.target.closest('[data-smode]'); if (!b) return; S.smodeManual = true; flip(box, b.dataset.smode); detect(); };
    $('#psave', box).onclick = async e => {
      const text = t.value.trim(), k = SU.detectKind(text);
      if (k === 'url' || !text || S.smode !== 'prompt') return orig && orig(e);   // links, files and notes keep the existing smart-save path
      try { const p = await saveDoc(SU.buildItem('prompt', text, $('#ctitle', box) && $('#ctitle', box).value.trim())); t.value = ''; $('#sdetect', box).textContent = ''; h.toast('Saved prompt to ' + p, 4000); } catch (x) { fail(x); }
    };
    $('#prefine', box).onclick = () => { if (!t.value.trim()) return fail(new Error('Type a rough idea or prompt first.')); refineUI(t.value, { onSaved: () => { t.value = ''; } }); };
  }

  // ---------- Refine: Before / After ----------
  async function refineUI(raw, o = {}) {
    let goal = o.goal || 'concise', res = SU.refinePrompt(raw, goal);
    const paint = d => {
      const rows = SU.diffLines(res.before, res.after);
      $('#rfgoal', d).innerHTML = pills(SU.refineGoals().map(g => [g, g[0].toUpperCase() + g.slice(1)]), goal, 'rg');
      $('#rfb', d).innerHTML = rows.map(r => `<div class="${r.same ? '' : 'chg'}">${esc(r.a) || '&nbsp;'}</div>`).join(''); $('#rfa', d).innerHTML = rows.map(r => `<div class="${r.same ? '' : 'chg'}">${esc(r.b) || '&nbsp;'}</div>`).join('');
      $('#rfmeta', d).textContent = `~${res.tokensBefore} → ~${res.tokensAfter} tokens`;
    };
    await h.modal(`<form method="dialog" class="studio"><h3>✨ Refine Prompt</h3><div id="rfgoal"></div><div class="sdiff"><div><b>Before</b><div id="rfb" class="sbox"></div></div><div><b>After</b><div id="rfa" class="sbox"></div></div></div>
      <p class="muted" id="rfmeta" aria-live="polite"></p><p class="srow"><button type="button" id="rfcp">Copy</button> <button type="button" id="rfsv" class="pri">Save to Vault</button> <button type="button" id="rfsend">Send to AI</button> <button type="button" id="rfpol" ${S.session ? '' : 'hidden'} title="Let your model polish the offline rewrite">✨ Polish</button> <button value="">Close</button></p></form>`, d => {
      paint(d);
      $('#rfgoal', d).onclick = e => { const b = e.target.closest('[data-rg]'); if (!b) return; goal = b.dataset.rg; res = SU.refinePrompt(raw, goal); paint(d); };
      $('#rfcp', d).onclick = async () => h.toast(await h.copy(res.after) ? 'Copied.' : 'Copy blocked by the browser.');
      $('#rfsv', d).onclick = async () => { try { const p = await saveDoc(SU.buildItem('prompt', res.after, o.title)); h.toast('Saved prompt to ' + p, 4000); o.onSaved && o.onSaved(p); d.close(); } catch (x) { h.toast(x.message, 6000); } };
      $('#rfsend', d).onclick = () => { d.close(); h.sendToAI(res.after); };
      $('#rfpol', d).onclick = async () => { try { h.toast('Polishing…', 2000); const r = await h.j('/api/refine', { text: raw, goal, use_model: true, target: S.card.target }); res = { ...res, after: r.after, tokensAfter: r.tokens_after }; paint(d); } catch (x) { h.toast(x.message, 6000); } };
    });
  }

  // ---------- Merge tray + drawer ----------
  function paintTray() {
    let t = $('#mtray'); if (!t) { t = document.createElement('button'); t.id = 'mtray'; t.type = 'button'; t.className = 'mtray'; t.onclick = () => mergeUI(); document.body.appendChild(t); }
    t.hidden = !S.tray.length; t.textContent = `⊕ Merge (${S.tray.length})`; t.title = 'Merge the selected notes and prompts: ' + S.tray.map(p => p.split('/').pop().replace(/\.md$/, '')).join(', ');
  }
  function addToTray(path) { if (!file(path)) return h.toast('Open a vault note first.'); if (S.tray.includes(path)) return h.toast('Already in the merge tray.'); if (S.tray.length >= 12) return h.toast('Merge tray holds up to 12 items.'); S.tray.push(path); paintTray(); h.toast(`Added (${S.tray.length}). ${S.tray.length < 2 ? 'Add one more, then tap ⊕ Merge.' : 'Tap ⊕ Merge when ready.'}`, 3500); }
  async function mergeUI(startMode) {
    let mode = startMode || (S.tray.every(p => (file(p)?.text || '').includes('type: prompt')) ? 'prompt' : 'note'), merged = null;
    const paint = d => {
      $('#mgl', d).innerHTML = S.tray.map((p, i) => `<div class="urow"><span title="${esc(p)}">${esc(trunc(p.split('/').pop().replace(/\.md$/, ''), 40))}</span><button type="button" data-rm="${i}" aria-label="Remove">✕</button></div>`).join('') || '<p class="muted">Nothing selected. Use “Merge +” on a note, or the + in search results.</p>';
      $('#mgmode', d).innerHTML = pills([['prompt', 'Master prompt'], ['note', 'Unified note']], mode, 'mm'); $('#mgout', d).hidden = !merged; if (merged) $('#mgtxt', d).value = merged.text;
      $('#mgdo', d).disabled = !S.tray.length;
    };
    await h.modal(`<form method="dialog" class="studio"><h3>⊕ Merge Notes &amp; Prompts</h3><div id="mgl"></div><div id="mgmode"></div><p class="srow"><button type="button" id="mgdo" class="pri runbig">Merge &amp; Synthesize</button> <button type="button" id="mgclr">Clear</button> <button value="">Close</button></p>
      <div id="mgout" hidden><textarea id="mgtxt" rows="10" aria-label="Merged result" style="width:100%"></textarea><p class="srow"><button type="button" id="mgsv" class="pri">Save Merged</button> <button type="button" id="mgrf">Refine</button> <button type="button" id="mgrun">Run Arena / Skill</button> <button type="button" id="mgcp">Copy</button></p></div></form>`, d => {
      paint(d);
      d.onclick = e => { const m = e.target.closest('[data-mm]'), r = e.target.closest('[data-rm]'); if (m) { mode = m.dataset.mm; merged = null; paint(d); } if (r) { S.tray.splice(+r.dataset.rm, 1); merged = null; paintTray(); paint(d); } };
      $('#mgclr', d).onclick = () => { S.tray = []; merged = null; paintTray(); paint(d); };
      $('#mgdo', d).onclick = () => { try { merged = SU.mergeItems(itemsOf(S.tray), mode); S.bundle = { text: merged.text, title: merged.title, mode, sources: merged.sources }; paint(d); if (merged.dropped) h.toast(`${merged.dropped} duplicate(s) skipped.`); } catch (x) { h.toast(x.message, 5000); } };
      const cur = () => ({ ...merged, text: $('#mgtxt', d).value });
      $('#mgsv', d).onclick = async () => { try { const p = await saveDoc(SU.mergedItem(cur())); h.toast('Saved ' + p, 4000); } catch (x) { h.toast(x.message, 6000); } };
      $('#mgrf', d).onclick = () => { const t = cur().text; d.close(); refineUI(t, { title: 'Merged ' + merged.title }); };
      $('#mgrun', d).onclick = () => { S.bundle = { ...S.bundle, text: cur().text }; S.runSrc = 'bundle'; d.close(); h.show('run'); };
      $('#mgcp', d).onclick = async () => h.toast(await h.copy(cur().text) ? 'Copied.' : 'Copy blocked by the browser.');
    });
  }

  // ---------- Run: skills and Arena ----------
  function bundleItems() { return S.bundle ? [{ path: '_inbox/Merged bundle.md', text: `---\ntype: ${S.bundle.mode}\ntitle: ${JSON.stringify('Merged ' + S.bundle.title)}\n---\n# Merged ${S.bundle.title}\n\n${S.bundle.text}\n` }] : []; }
  // Runs a skill or the Arena on items. App can call the model: result filed in the vault. Otherwise: a handoff packet is copied and filed in _handoff/.
  async function runOn(items, skillId, o = {}) {
    if (!items.length) throw new Error('Pick a note, prompt or merged bundle first.');
    const arena = skillId === 'arena', skill = arena ? null : SU.skillById(skillId, userSk()); if (!arena && !skill) throw new Error('Unknown skill.');
    const label = arena ? 'Arena' : skill.name, cs = h.cardState(), say = o.onStage || (() => {}), prompt = arena ? SU.materialText(items) : SU.skillPrompt(skill, items), sys = 'You are a careful expert. Follow the format requested exactly.';
    if (cs.mode !== 'api' || !S.session) {
      const packet = arena ? SU.arenaHandoff(items) : prompt, ok = await h.copy(packet), rel = `_handoff/${SU.stamp()} - ${label.replace(/[\\/:*?"<>|#^[\]]+/g, '-')} (${cs.tgt.id}).md`   /* "Code/System Auditor" must not become a subfolder */;
      try { const mt = await S.store.write(rel, packet); S.vault.put(rel, packet, mt); } catch { /* copy still worked */ }
      return { status: 'handoff', label, target: cs.tgt, copied: ok, path: rel, packet };
    }
    let text, calls = 1;
    if (arena) {
      const r = await AR.runArena({ task: prompt, n: 3, seed: Date.now() % 100000, llm: (role, p) => AI.call(S.session, cs.tgt.provider, p, sys, false, {}), onEvent: e => { const tk = AR.trackFor(e); if (tk) say(tk, e); } });
      text = r.winner.sol; calls = r.calls;
    } else { say('Judging'); text = await AI.call(S.session, cs.tgt.provider, prompt, sys, false, {}); say('Staged'); }
    const out = SU.outputItem(label, items, text), p = await saveDoc(out); return { status: 'done', label, text, path: p, calls };
  }
  async function runChip(path, skillId) {   // reader / editor chips: 1 tap
    h.toast(`${skillId === 'arena' ? 'Arena' : 'Skill'}: Spawn → Attack → Defend → Judge…`, 2500);
    try { const r = await runOn(itemsOf([path]), skillId); h.toast(r.status === 'done' ? `Done: filed to ${r.path}` : `Prompt copied for ${r.target.label}. Paste it there (also saved in _handoff/).`, 7000); if (r.status === 'done') h.refreshReader && h.refreshReader(); } catch (e) { h.toast(e.message, 7000); }
  }
  async function pickSkill(path) {
    const v = await h.modal(`<form method="dialog" class="studio"><h3>Run Skill</h3><div class="ulist">${allSkills().map(s => `<button class="urow" value="${esc(s.id)}" title="${esc(s.ins.slice(0, 160))}"><span>${esc(trunc(s.name, 40))}</span></button>`).join('')}</div><p style="text-align:right"><button value="">Cancel</button></p></form>`);
    if (v) runChip(path, v);
  }
  function stripHTML(path) {
    return `<div class="sbar" role="toolbar" aria-label="Note actions" data-sp="${esc(path)}"><button type="button" data-sa="copy" title="Copy the prompt in this note">📋 Copy Prompt</button><button type="button" data-sa="refine" title="Open the Prompt Refiner with this note">✨ Refine</button><button type="button" data-sa="arena" class="pri" title="Arena tournament: Spawn → Attack → Defend → Judge">🏟 Run Arena</button><button type="button" data-sa="skill" title="Pick an installed skill">⚙ Run Skill ▾</button><button type="button" data-sa="merge" title="Add to the merge tray">⊕ Merge +</button></div>`;
  }
  function wireStrip(root) {
    $$('.sbar', root).forEach(bar => bar.onclick = async e => {
      const b = e.target.closest('[data-sa]'); if (!b) return; const path = bar.dataset.sp, f = file(path); if (!f) return;
      if (b.dataset.sa === 'copy') return h.toast(await h.copy(SU.extractPrompt(f.text)) ? 'Prompt copied.' : 'Copy blocked by the browser.');
      if (b.dataset.sa === 'refine') return refineUI(SU.extractPrompt(f.text) || f.text, { title: f.title });
      if (b.dataset.sa === 'arena') return runChip(path, 'arena'); if (b.dataset.sa === 'skill') return pickSkill(path); if (b.dataset.sa === 'merge') return addToTray(path);
    });
  }
  function runCardHTML() {
    const cur = S.cur && file(S.cur) ? S.cur : '', saved = [...(S.vault ? S.vault.files.values() : [])].filter(f => /^Prompts\//.test(f.path) || /\btype:\s*prompt\b/.test(f.text.slice(0, 400))).slice(0, 60);
    const srcOpts = S.runSrc === 'prompt' ? saved.map(f => [f.path, f.title]) : S.runSrc === 'note' ? [...(S.vault ? S.vault.files.values() : [])].filter(f => !/^(_|Prompts\/)/.test(f.path)).slice(0, 200).map(f => [f.path, f.title]) : [];
    return `<section class="card" id="studiocard"><h3>Arena &amp; Skills</h3>
      <div class="prow"><span class="plab">Run on</span>${pills([['note', 'Note'], ['prompt', 'Prompt'], ['bundle', 'Merged Bundle']], S.runSrc, 'rs')}</div>
      ${S.runSrc === 'bundle' ? `<p class="muted">${S.bundle ? 'Bundle: ' + esc(trunc(S.bundle.title, 40)) + ` (${S.bundle.sources.length} items)` : 'No bundle yet. Open a note, tap “Merge +” on 2+ items, then ⊕ Merge → Merge &amp; Synthesize.'} <button type="button" id="rsmerge">⊕ Open merge</button></p>` : `<select id="rspick" aria-label="Pick ${S.runSrc}" style="width:100%">${srcOpts.length ? srcOpts.map(([p, t]) => `<option value="${esc(p)}" ${(S.runPick || cur) === p ? 'selected' : ''}>${esc(trunc(t, 50))}</option>`).join('') : '<option value="">None found</option>'}</select>`}
      <div class="prow"><span class="plab">Skill</span><select id="rsk" aria-label="Skill or Arena"><option value="arena" ${S.runSkill === 'arena' ? 'selected' : ''}>🏟 Arena Tournament</option>${allSkills().map(s => `<option value="${esc(s.id)}" ${S.runSkill === s.id ? 'selected' : ''}>${esc(trunc(s.name, 32))}</option>`).join('')}</select></div>
      <button class="pri runbig" id="rsrun">▶ Run</button> <span id="rsout" aria-live="polite"></span><div id="rsprog"></div></section>`;
  }
  function wireRunCard(box) {
    const c = $('#studiocard', box); if (!c) return; $('#rsprog', c).innerHTML = stageHTML('Idle');
    c.onclick = e => { const b = e.target.closest('[data-rs]'); if (b) { S.runSrc = b.dataset.rs; S.runPick = ''; h.rerunUI(); } if (e.target.id === 'rsmerge') mergeUI(); };
    const pick = $('#rspick', c); pick && (pick.onchange = () => { S.runPick = pick.value; }); $('#rsk', c).onchange = e => { S.runSkill = e.target.value; };
    $('#rsrun', c).onclick = async () => {
      const out = $('#rsout', c), btn = $('#rsrun', c); const items = S.runSrc === 'bundle' ? bundleItems() : itemsOf([pick && pick.value].filter(Boolean));
      btn.disabled = true; out.textContent = 'Running…';
      try {
        const r = await runOn(items, S.runSkill, { onStage: tk => { $('#rsprog', c).innerHTML = stageHTML(tk); } });
        out.innerHTML = r.status === 'done' ? `<span class="ok">Done · ${r.calls} call(s) · filed to <code>${esc(r.path)}</code></span>` : `<span class="ok">${r.copied ? 'Prompt copied' : 'Copy blocked: open _handoff/'} for ${esc(r.target.label)}. Paste it there; saved as <code>${esc(r.path)}</code>.</span>`;
        if (r.status === 'done') $('#rsprog', c).innerHTML = stageHTML('Staged');
      } catch (x) { out.innerHTML = `<span class="er" role="alert">${esc(x instanceof TypeError ? 'Bridge not reachable.' : x.message)}</span>`; } finally { btn.disabled = false; }
    };
  }
  return { composerHTML, wireComposer, refineUI, stripHTML, wireStrip, addToTray, mergeUI, paintTray, runCardHTML, wireRunCard, runOn, saveDoc, itemsOf };
}
