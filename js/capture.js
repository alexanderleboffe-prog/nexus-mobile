// Capture helpers: bookmarklet + #clip/#capture hash parsing, JS-dependent page heuristic, scraping-skill suggestions.
// Everything here is pure text handling; payloads are treated as plain text and never executed or rendered as HTML.
export const MAX_CLIP = 60_000;   // chars; bookmarklet payloads live in a URL fragment, so keep them small

// A bookmarklet that opens the app with #clip=<base64url json>. appUrl must be the app's own URL (document-relative base).
export function bookmarklet(appUrl) {
  const code = `(function(){var s=String(getSelection()||'').slice(0,${MAX_CLIP}),d={u:location.href,t:document.title,s:s};` +
    `var b=btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/[+]/g,'-').replace(/[/]/g,'_').replace(/=+$/,'');` +
    `window.open(${JSON.stringify(appUrl)}+'#clip='+b,'_blank')})()`;
  return 'javascript:' + encodeURIComponent(code);
}
const b64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); };
export const toB64u = o => { const u = new TextEncoder().encode(JSON.stringify(o)); let bin = ''; u.forEach(c => bin += String.fromCharCode(c)); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

// Returns {kind:'clip'|'capture', url, title, text} or null. Only http(s) URLs are kept; text is length-capped.
export function parseHash(hash) {
  const m = /^#(clip|capture)=([A-Za-z0-9_-]+)$/.exec(hash || ''); if (!m || m[2].length > MAX_CLIP * 2) return null;
  let o; try { o = JSON.parse(b64u(m[2])); } catch { return null; } if (!o || typeof o !== 'object') return null;
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  let url = str(o.u, 2000); try { const p = new URL(url); if (!/^https?:$/.test(p.protocol)) url = ''; } catch { url = ''; }
  return { kind: m[1], url, title: str(o.t, 300), text: str(o.s ?? o.x, MAX_CLIP), model: str(o.m, 80) };
}

// Heuristic: static fetch of a JS-rendered page tends to be tiny or full of "enable JavaScript" boilerplate.
export function looksJsDependent(md) {
  const t = String(md || ''); return t.trim().length < 400 || /enable javascript|requires javascript|please turn on javascript|loading\.\.\.\s*$/i.test(t);
}
// install commands are copy-only; accept only the plain `npx skills add owner/repo [--skill name]` shape
export const safeInstall = c => /^npx skills add [\w.-]+\/[\w.-]+(?: --skill [\w.-]+)?$/.test(String(c || '').trim()) ? c.trim() : '';
export function suggestSkills(catalog, { jsHeavy = false, limit = 5 } = {}) {
  const want = jsHeavy ? ['js-rendering', 'browser-automation', 'anti-bot'] : ['crawling', 'structured-extraction'];
  return catalog.filter(s => safeInstall(s.install)).map(s => ({ s, n: (s.caps || []).filter(c => want.includes(c)).length + (s.paid ? 0 : 0.5) }))
    .filter(x => x.n >= 1).sort((a, b) => b.n - a.n || a.s.name.localeCompare(b.s.name)).slice(0, limit).map(x => x.s);
}
