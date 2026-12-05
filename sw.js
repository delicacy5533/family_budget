// =====================================================================
//  밑빠진독(옛 부부 AI 가계부) — 서비스 워커
//  · 앱 화면(index.html): 인터넷이 되면 항상 최신본, 안 되면 저장본으로 실행
//    (GitHub Pages는 10분 캐시를 허용하므로, 받을 때마다 서버에 바뀌었는지 확인 — v1.43)
//  · 외부 라이브러리(React 등): 저장본으로 바로 실행하고 뒤에서 새로 받아 둠
//  · Supabase 데이터 요청: 저장하지 않음 (항상 서버로)
//  index.html만 고쳐서 올릴 때는 이 파일을 바꿀 필요가 없습니다.
//  v1.91: 새 버전을 켤 때 이 앱이 만든 예전 저장본(couple-budget-…)만 지움
//         (같은 주소 delicacy5533.github.io에 올린 다른 웹앱의 저장 파일은 건드리지 않음)
//  v2.13: 📤 공유받기 — 다른 앱에서 [공유] → 밑빠진독으로 보낸 글자(카드 문자 등)·사진(캡처)을 받음 (안드로이드 홈 화면 앱)
//         manifest.webmanifest의 share_target → POST ./share-target → 여기서 받아 'couple-share-inbox'에 두고 앱을 ./?share=1로 엶
//         (앱이 열리면 꺼내 읽고 지움 · 10분이 지난 것은 앱이 버림)
//  v2.15: 사진을 10장 넘게 공유하면 실제 장수(total)도 적어 둠 → 앱이 '한 번에 10장까지' 안내 (예전: 앞 10장만 조용히 읽음)
// =====================================================================
const CACHE = 'couple-budget-v7';   // v1.78: 아이콘을 v1.75 그림으로 → v6 · v2.13: 공유받기를 넣은 manifest를 새로 받으려고 v7
const SHARE_INBOX = 'couple-share-inbox';   // 'couple-budget-'로 시작하지 않게 (새 버전을 켤 때 지우는 예전 저장본에 섞이지 않게)
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
const CDN_HOSTS = ['cdn.tailwindcss.com', 'unpkg.com', 'cdn.jsdelivr.net'];

// index.html에 적힌 외부 라이브러리 주소를 읽어 미리 저장 (첫 실행 직후에도 오프라인 가능)
// → 라이브러리 버전을 바꿔도 이 파일은 고칠 필요 없음
async function precacheLibraries(cache) {
  const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
  const urls = [...html.matchAll(/<script[^>]+src="(https:\/\/[^"]+)"/g)].map((m) => m[1]);
  await Promise.allSettled(urls.map(async (u) => {
    try {
      const res = await fetch(u, { mode: 'cors' });
      if (res.ok) return cache.put(u, res);
    } catch (e) { /* CORS를 허용하지 않는 곳은 아래로 */ }
    return cache.put(u, await fetch(u, { mode: 'no-cors' }));
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(async (c) => {
        await c.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })));   // 브라우저 캐시 말고 서버에서 새로
        await precacheLibraries(c).catch(() => {});   // 실패해도 설치는 계속 (다음 실행 때 저장됨)
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('couple-budget-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// v2.13 📤 공유받기: 받은 글자·사진(최대 10장)을 저장해 두고 앱을 ?share=1로 엶 (못 읽어도 앱은 엶)
async function receiveShare(req) {
  try {
    const fd = await req.formData();
    const pick = (k) => { const v = fd.get(k); return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : ''; };   // multipart로 오면 줄바꿈이 \r\n
    const text = pick('text') || [pick('title'), pick('url')].filter(Boolean).join('\n');
    const all = fd.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0);
    const files = all.slice(0, 10);   // 저장은 10장까지 · 실제 장수는 total로 (v2.15)
    await caches.delete(SHARE_INBOX);
    const c = await caches.open(SHARE_INBOX);
    for (let i = 0; i < files.length; i++) {
      await c.put(`./share-inbox/file/${i}`, new Response(files[i], { headers: { 'content-type': files[i].type || 'image/jpeg' } }));
    }
    await c.put('./share-inbox/meta', new Response(JSON.stringify({
      at: Date.now(), text, n: files.length, total: all.length, names: files.map((f) => f.name || ''), types: files.map((f) => f.type || '')
    }), { headers: { 'content-type': 'application/json' } }));
  } catch (e) { /* 못 읽어도 앱은 엶 */ }
  return Response.redirect(new URL('./?share=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // v2.13 📤 공유받기 (manifest의 share_target이 보내는 POST)
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  // Supabase(데이터·실시간)는 건드리지 않음
  if (url.hostname.endsWith('supabase.co')) return;

  // 앱 화면: 네트워크 우선 → 실패하면 저장본
  //   cache: 'no-cache' = 브라우저 캐시에 있어도 서버에 바뀌었는지 물어봄 (안 바뀌었으면 304로 짧게 끝남)
  if (req.mode === 'navigate' || (url.origin === self.location.origin && url.pathname.endsWith('.html'))) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // 외부 라이브러리: 저장본 먼저, 뒤에서 갱신
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(CACHE).then(async (c) => {
        const cached = await c.match(req);
        const network = fetch(req)
          .then((res) => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  // 같은 사이트의 아이콘·manifest 등: 저장본 먼저
  if (url.origin === self.location.origin) {
    event.respondWith(caches.match(req).then((r) => r || fetch(req)));
  }
});
