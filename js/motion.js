// Motion helpers: user toggle (Settings), active-tab indicator geometry, sparkline + gauge markup (pure). CSS does the animating; only transform/opacity/stroke-dashoffset move.
const KEY = 'nx-motion';
export const getMotion = (ls = globalThis.localStorage) => { try { return ls.getItem(KEY) === 'off' ? 'off' : 'auto'; } catch { return 'auto'; } };
export function applyMotion(ls = globalThis.localStorage, root = globalThis.document && document.documentElement) { if (root) root.dataset.motion = getMotion(ls); }
export function motionCard(box, { place } = {}) {
  const off = getMotion() === 'off', sys = matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.innerHTML = `<h3>🎞 Motion</h3><label><input type="checkbox" id="mooff" ${off ? 'checked' : ''}> Reduce motion in Nexus Vault</label><p class="muted">${sys ? 'Your system already asks for reduced motion, so animations are off regardless.' : 'Turns off slides, glides, flow lines and pulses. State changes stay instant.'}</p>`;
  box.querySelector('#mooff').onchange = e => { try { localStorage.setItem(KEY, e.target.checked ? 'off' : 'auto'); } catch { /* private mode */ } applyMotion(); place && place(); };
}
// Position the glide indicator behind the active nav button (CSS vars; the pseudo-element moves with transform only).
export function placeIndicator(nav) {
  const b = nav && nav.querySelector('button[aria-current]'); if (!b) return;
  nav.style.setProperty('--nx', b.offsetLeft + 'px'); nav.style.setProperty('--ny', b.offsetTop + 'px'); nav.style.setProperty('--nw', b.offsetWidth + 'px'); nav.style.setProperty('--nh', b.offsetHeight + 'px'); nav.style.setProperty('--no', '1');
}
// Sparkline: one polyline, pathLength=1 so the draw-in animation is a single stroke-dashoffset. Values are rewards in 0..1.
export function sparkSVG(vals, w = 90, h = 22) {
  const v = (vals || []).filter(Number.isFinite).slice(-30); if (v.length < 2) return '';
  const pts = v.map((y, i) => `${(i / (v.length - 1) * (w - 2) + 1).toFixed(1)},${(h - 2 - Math.max(0, Math.min(1, y)) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Reward trend, last ${v.length} runs"><polyline pathLength="1" points="${pts}"/></svg>`;
}
export const gaugeHTML = x => `<span class="gauge" role="img" aria-label="Average reward ${(+x || 0).toFixed(2)} of 1"><i style="--s:${Math.max(0, Math.min(1, +x || 0)).toFixed(3)}"></i></span>`;
