// Alpaca broker keys: Settings card (paper + live pairs, masked, saved only to the local .env by the bridge) and the Run tab mode badge.
// Secrets are typed here once, posted to the local bridge and never stored in the browser or shown again (only ••••1234).
const money = n => typeof n === 'number' ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—';
export const modeBadge = (st, esc = s => s) => st && st.default_mode === 'live' && st.live_armed
  ? '<span class="uchip mode live" title="Live is armed: every live run still asks you to confirm">LIVE ARMED</span>' : '<span class="uchip ok mode paper" title="Paper trading: no real money">PAPER MODE</span>';
export const equityLine = (t, esc = s => s) => ['paper', 'live'].map(m => { const r = t && t[m]; return r && r.ok ? `<span class="ok">${m === 'paper' ? 'Paper' : 'Live'} ${esc(money(r.equity))}</span>` : r && r.configured ? `<span class="er">${m === 'paper' ? 'Paper' : 'Live'}: ${esc(r.error || 'not connected')}</span>` : `<span class="muted">${m === 'paper' ? 'Paper' : 'Live'}: no keys</span>`; }).join(' · ');
export const badgeHTML = (r, esc = s => s) => !r ? '' : r.ok ? `<span class="uchip ok">Connected (${esc(money(r.equity))})</span> <small class="muted">${esc(r.key || '')} · ${esc(r.status || '')} · buying power ${esc(money(r.buying_power))}</small>` : `<span class="uchip bad">${esc(r.configured ? 'Not connected' : 'No keys')}</span> <small class="muted">${esc(r.error || '')}</small>`;

export function brokerCard(box, { S, j, modal, toast, esc, onChange = () => {} }) {
  if (!S.session) { box.innerHTML = '<h3>🔑 Broker Keys (Alpaca)</h3><p class="muted">Start the local bridge to save keys. They go to a git-ignored <code>.env</code> next to <code>bridge_server.py</code> (or put them there by hand).</p>'; return; }
  const q = s => box.querySelector(s);
  const sec = (m, title, pre, st) => `<div class="prow"><b>${title}</b> <span class="muted" id="bk-${m}-st"></span><br>
    <input type="password" id="bk-${m}-k" autocomplete="off" placeholder="${st[m].key ? st[m].key + ' (saved)' : pre + '… API key ID'}" style="width:48%" aria-label="${title} key ID"> <input type="password" id="bk-${m}-s" autocomplete="off" placeholder="${st[m].secret ? st[m].secret + ' (saved)' : 'Secret key'}" style="width:48%" aria-label="${title} secret key"><div id="bk-${m}-b"></div></div>`;
  async function paint() {
    let st; try { st = await j('/api/alpaca/status', {}); } catch (e) { box.innerHTML = '<h3>🔑 Broker Keys (Alpaca)</h3><p class="er">' + esc(e.message) + '</p>'; return; }
    S.alp = { ...(S.alp || {}), ...st };
    box.innerHTML = `<h3>🔑 Broker Keys (Alpaca)</h3>${sec('paper', 'Paper Keys (PK…)', 'PK', st)}${sec('live', 'Live Keys (AK…)', 'AK', st)}
     <p><button id="bk-save" class="pri" title="Writes only to the local .env (git-ignored)">Save to Local .env</button> <button id="bk-test">Test Both Connections</button></p>
     <div class="prow"><b>Default Execution Mode</b><div class="pills" role="radiogroup" aria-label="Default execution mode"><button type="button" class="pl${st.default_mode === 'paper' ? ' on' : ''}" role="radio" aria-checked="${st.default_mode === 'paper'}" data-bm="paper">Paper [Safe Default]</button><button type="button" class="pl${st.default_mode === 'live' ? ' on' : ''}" role="radio" aria-checked="${st.default_mode === 'live'}" data-bm="live">Live [Armed]</button></div>
     <small class="muted">Live is armed only when this is on <i>and</i> you confirm each run. Signals stay <b>signal-only</b> by default.</small></div>
     <p class="muted">Keys are saved only in your local <code>.env</code> (never in git, never shown again). You can also paste them there: <code>ALPACA_PAPER_API_KEY</code>, <code>ALPACA_PAPER_SECRET_KEY</code>, <code>ALPACA_LIVE_API_KEY</code>, <code>ALPACA_LIVE_SECRET_KEY</code>.</p>`;
    q('#bk-save').onclick = async () => {
      const body = {}; for (const [m, K, Sx] of [['paper', 'ALPACA_PAPER_API_KEY', 'ALPACA_PAPER_SECRET_KEY'], ['live', 'ALPACA_LIVE_API_KEY', 'ALPACA_LIVE_SECRET_KEY']]) { const k = q(`#bk-${m}-k`).value.trim(), s = q(`#bk-${m}-s`).value.trim(); if (k) body[K] = k; if (s) body[Sx] = s; }
      if (!Object.keys(body).length) return toast('Paste a key and secret first.');
      try { const r = await j('/api/alpaca/keys', body); toast('Saved to local .env: ' + r.saved.length + ' value(s).', 4000); onChange(r); paint(); } catch (e) { toast(e.message, 7000); }
    };
    q('#bk-test').onclick = async () => { toast('Testing both connections…', 2500); try { const t = await j('/api/alpaca/test', {}); S.alp = { ...S.alp, test: t, testAt: Date.now() }; q('#bk-paper-b').innerHTML = badgeHTML(t.paper, esc); q('#bk-live-b').innerHTML = badgeHTML(t.live, esc); onChange(S.alp); } catch (e) { toast(e.message, 7000); } };
    box.querySelector('.pills').onclick = async e => {
      const b = e.target.closest('[data-bm]'); if (!b) return; const m = b.dataset.bm;
      if (m === 'live' && await modal('<form method="dialog"><h3>Arm Live mode?</h3><p>Real funds can be used. Every live run will still ask you to confirm, and the agent stays signal-only by default.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Arm Live</button></p></form>') !== 'go') return;
      try { S.alp = { ...S.alp, ...(await j('/api/alpaca/mode', { mode: m })) }; toast(m === 'live' ? 'Live armed (confirm each run).' : 'Back to Paper (safe default).'); onChange(S.alp); paint(); } catch (x) { toast(x.message, 6000); }
    };
  }
  paint();
}
