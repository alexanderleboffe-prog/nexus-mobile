// Caches only the static app shell (network-first). Never caches /api, /mcp, notes or provider responses.
const C = 'nexus-shell-v30';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.json', 'icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'js/platform.js', 'js/platformui.js', 'js/studio.js', 'js/studioui.js', 'js/brokerui.js', 'js/simple.js', 'js/chartread.js', 'js/app.js', 'js/fresh.js', 'js/sesscap.js', 'js/tools.js', 'js/ghstore.js', 'js/mobile.js', 'js/quick.js', 'js/build-id.js', 'js/md.js', 'js/store.js', 'js/vault.js', 'js/graph.js', 'js/forms.js', 'js/organize.js', 'js/views.js', 'js/review.js', 'js/insight.js', 'js/canvasui.js', 'js/brief.js', 'js/nav.js', 'js/stepper.js', 'js/telemetry.js', 'js/collect.js', 'js/ai.js', 'js/agents.js', 'js/archive.js', 'js/arena.js', 'js/capture.js', 'js/panels.js', 'js/registry.js', 'js/projects.js', 'js/meta.js', 'js/evolve.js', 'js/loops.js', 'js/refs.js', 'js/feed.js', 'js/motion.js', 'js/skills.js', 'js/universe.js', 'js/net.js', 'js/aicard.js', 'js/notekit.js', 'data/scraping-skills.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || /\/mcp$/.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request)));
});
