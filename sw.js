// Lưu app và dữ liệu vào máy để dùng khi không có mạng.
const APP = 'tudien-app-v11';      // tăng số này khi sửa giao diện
const DATA = 'tudien-data-v1';    // tăng số này khi đổi dữ liệu từ điển gốc
const APP_FILES = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const DATA_FILES = ['data/lv.json', 'data/vl.json'];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    await (await caches.open(APP)).addAll(APP_FILES);
    const dc = await caches.open(DATA);
    for (const f of DATA_FILES) if (!(await dc.match(f))) await dc.add(f);
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP && k !== DATA) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isData = url.pathname.includes('/data/');
  if (url.pathname.endsWith('/data/updates.json')) {
    // Bản cập nhật từ app Windows: luôn hỏi mạng trước, mất mạng thì dùng bản đã lưu
    e.respondWith(caches.open(DATA).then(c => fetch(e.request, { cache: 'no-store' })
      .then(r => { if (r.ok) c.put('data/updates.json', r.clone()); return r; })
      .catch(async () => (await c.match('data/updates.json')) || new Response('{}', { headers: { 'Content-Type': 'application/json' } }))));
    return;
  }
  if (isData) {
    // Dữ liệu: lấy trong máy trước, chỉ tải khi chưa có
    e.respondWith(caches.open(DATA).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  } else {
    // Giao diện: thử lấy bản mới trên mạng (tối đa 3 giây), không được thì dùng bản trong máy
    e.respondWith(caches.open(APP).then(async c => {
      const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
      const timeout = new Promise(res => setTimeout(res, 3000));
      try {
        const r = await Promise.race([net, timeout]);
        if (r) return r;
      } catch (err) {}
      const cached = await c.match(e.request, { ignoreSearch: true });
      if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
      return net.catch(() => c.match('index.html'));
    }));
  }
});
