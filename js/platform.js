// Runtime platform detection + capability flags + sync endpoint config + Share-Sheet intake. Pure (env is injectable) so it is unit-testable.
// 'desktop-tauri' = Tauri v2 window on Win/macOS/Linux; 'mobile-native' = Tauri v2 iOS/Android; 'web-pwa' = any browser / installed PWA.
const MOBILE_UA = /Android|iPhone|iPad|iPod/i;
export function detect(env = globalThis) {
  const tauri = !!(env.__TAURI_INTERNALS__ || env.__TAURI__);
  return tauri ? (MOBILE_UA.test(env.navigator?.userAgent || '') ? 'mobile-native' : 'desktop-tauri') : 'web-pwa';
}
export function caps(p, env = globalThis) {
  const mobile = p === 'mobile-native' || MOBILE_UA.test(env.navigator?.userAgent || '');
  return { platform: p, fsa: p === 'web-pwa' && !mobile && typeof env.showDirectoryPicker === 'function', tauriFs: p === 'desktop-tauri', localBridge: !mobile, syncEndpoint: true, shortcuts: p === 'desktop-tauri', tray: p === 'desktop-tauri', share: p !== 'desktop-tauri', mobile };
}
// Startup store: a desktop app with a configured vault folder opens it, unless the user explicitly picked folder/bridge mode.
export const startMode = (saved, desktopVault) => desktopVault && (!saved || saved === 'idb') ? 'tauri' : saved || 'idb';
export const isNarrow = (env = globalThis) => !!(env.matchMedia && env.matchMedia('(max-width: 768px)').matches);

// ---- Sync endpoint: a bridge on a private network (LAN / Tailscale). Never a public host; always needs the pairing code the bridge prints.
const KEY = 'nx-sync';
export function trustedHost(h) {
  h = String(h || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.ts.net') || h.endsWith('.localhost')) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h); if (!m) return false; const [a, b] = [+m[1], +m[2]];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}
export function normalizeEndpoint(s) {
  let u; try { u = new URL(String(s || '').trim()); } catch { throw new Error('Not a valid URL.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Use http:// or https://.');
  if (!trustedHost(u.hostname)) throw new Error('Only private-network hosts are allowed (LAN, Tailscale, localhost). Public hosts are refused.');
  return u.origin;
}
export const getSync = (ls = globalThis.localStorage) => { try { const o = JSON.parse(ls.getItem(KEY) || 'null'); return o && o.endpoint ? { endpoint: o.endpoint, pair: String(o.pair || '') } : null; } catch { return null; } };
export function setSync(endpoint, pair, ls = globalThis.localStorage) { if (!endpoint) return ls.removeItem(KEY); ls.setItem(KEY, JSON.stringify({ endpoint: normalizeEndpoint(endpoint), pair: String(pair || '').slice(0, 64) })); }

// ---- Share Sheet (manifest share_target, GET): ?share=1&title=&text=&url=  ->  same shape as a #clip payload; always previewed before saving.
export function parseShare(search) {
  const q = new URLSearchParams(search || ''); if (q.get('share') !== '1') return null;
  const s = (k, n) => String(q.get(k) || '').slice(0, n); let url = s('url', 2000); try { if (!/^https?:$/.test(new URL(url).protocol)) url = ''; } catch { url = ''; }
  const text = s('text', 100000), title = s('title', 300);
  if (!url) { const m = /https?:\/\/\S+/.exec(text); if (m) url = m[0].slice(0, 2000); }   // many apps put the link inside "text"
  return text || url ? { kind: 'clip', url, title, text: text || url, model: '' } : null;
}
// Vault backup JSON -> only notes whose path is missing; paths are sanitized (no traversal, .md only).
export function backupItems(json, have = new Set()) {
  const o = typeof json === 'string' ? JSON.parse(json) : json; if (!o || o.nexus_backup !== 1 || typeof o.notes !== 'object') throw new Error('Not a Nexus Vault backup.');
  const items = [], skipped = [];
  for (const [p, t] of Object.entries(o.notes)) { const ok = typeof t === 'string' && /\.md$/.test(p) && !p.startsWith('/') && !/(^|\/)\.\.(\/|$)|\\|^[A-Za-z]:|\0/.test(p) && !/^(_trash|_archive)\//.test(p); (ok && !have.has(p) ? items : skipped).push(ok && !have.has(p) ? { path: p, text: t } : p); }
  return { items, skipped };
}
