// Fetch guard (pure): an HTML page (dev server, captive portal, wrong port) never surfaces as "Unexpected token '<'".
export class BridgeError extends Error {}
export const PAGE_MSG = 'The bridge is not reachable or returned a web page instead of data. Start the bridge (or check its port) and try again.';
export const isPage = t => /^\s*</.test(String(t));
// Parse a fetch Response as JSON. Not ok -> Error(server's error text). HTML or garbage -> BridgeError with a clear message.
export async function readJson(r) {
  const t = await r.text(), ct = (r.headers && r.headers.get && r.headers.get('content-type')) || '';
  if (isPage(t) || /text\/html/i.test(ct)) throw new BridgeError(`${PAGE_MSG} (HTTP ${r.status})`);
  let j = {}; try { j = t.trim() ? JSON.parse(t) : {}; } catch { if (r.ok) throw new BridgeError(`The bridge sent a reply that is not JSON (HTTP ${r.status}).`); }
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
// True only for a real bridge reply: a 200 HTML page from the app's own server is not a bridge.
export const isJsonReply = r => !!r && r.ok && /json/i.test((r.headers && r.headers.get && r.headers.get('content-type')) || '');
// One NDJSON line from /api/ai/stream.
export function parseLine(line) {
  if (isPage(line)) throw new BridgeError(PAGE_MSG);
  try { return JSON.parse(line); } catch { throw new BridgeError('The bridge sent a stream line that is not JSON.'); }
}
// Fast bridge probe: true only for a JSON reply within ms (a page served by the app shell or a hung port counts as offline).
export async function probeBridge(url, { fetchFn = (...a) => fetch(...a), ms = 1200, headers = {} } = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetchFn(url, { headers, cache: 'no-store', signal: c.signal }); return isJsonReply(r) ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
}
