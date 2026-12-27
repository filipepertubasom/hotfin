/* Cache simples: o app abre offline; os dados moram no proprio aparelho. */
const CACHE = 'caderneta-v15-1';
const ASSETS = ['./', './index.html', './app.js', './manual.js', './trava.js', './conferir.js', './qrcode.js', './xlsx.js', './manifest.webmanifest',
                './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('google.com')) return;
  /* o GitHub Pages manda o navegador guardar cada arquivo por 10 minutos; "no-cache"
     pergunta sempre se mudou, para a versao nova chegar logo na proxima abertura */
  const pedido = url.origin === location.origin ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request);
  e.respondWith(
    pedido
      .then(r => {
        if (r.ok && url.origin === location.origin) {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then(m => m || caches.match('./index.html')))
  );
});
