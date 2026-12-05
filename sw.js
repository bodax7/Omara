// عامل الخدمة: يحفظ ملفات التطبيق للعمل بدون إنترنت.
// ⚠️ غيّر رقم الإصدار مع كل تحديث لملفات الواجهة حتى يحصل المستخدمون على النسخة الجديدة.
const VERSION = 'mylife-v1.24.0';
const SHELL = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  // كل ملف لوحده: لو ملف واحد ناقص على الموقع، الباقي يتحفظ والتطبيق يفضل يفتح من غير نت
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(f => c.add(new Request(f, { cache: 'reload' })).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'mylife-share' && k !== 'mylife-ocr').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // مشاركة رسالة أو صورة من تطبيق آخر للتطبيق (أندرويد): نحفظها ونفتح شاشة القراءة
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const fd = await e.request.formData();
      const c = await caches.open('mylife-share');
      const file = fd.get('image');
      const has = file && typeof file !== 'string' && file.size > 0;
      await c.put('shared-meta', new Response(JSON.stringify({ text: fd.get('text') || '', title: fd.get('title') || '', url: fd.get('url') || '', at: Date.now(), hasFile: has })));
      if (has) await c.put('shared-file', new Response(file, { headers: { 'content-type': file.type || 'image/jpeg', 'x-name': encodeURIComponent(file.name || 'shared.jpg') } }));
      else await c.delete('shared-file');
      return Response.redirect(new URL('./#/share', self.registration.scope).href, 303);
    })());
    return;
  }
  // مكتبة قراءة الصور (تُحمّل مرة واحدة ثم تعمل بدون إنترنت)
  if (e.request.method === 'GET' && url.hostname === 'cdn.jsdelivr.net' && /tesseract/.test(url.pathname)) {
    e.respondWith(caches.open('mylife-ocr').then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // طلبات Supabase لا تُخزن هنا
  if (e.request.mode === 'navigate') {
    // النت الأول بس بحد أقصى 4 ثواني (النت الضعيف أو «واي فاي من غير إنترنت» كان بيعلّق) — وبعدين النسخة المحفوظة على الموبايل
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const fromCache = async () => (await cache.match('index.html')) || (await cache.match('./')) || (await caches.match('index.html', { ignoreSearch: true }))
        || new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body dir="rtl" style="font-family:sans-serif;padding:32px;text-align:center"><h2>محتاج نت أول مرة</h2><p>افتح التطبيق مرة واحدة وانت على نت علشان يتحفظ على الموبايل — بعد كده هيفتح من غير نت.</p><button onclick="location.reload()">جرّب تاني</button>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
      try {
        const net = fetch(e.request).then(r => { if (r.ok && r.type === 'basic' && /\/(index\.html)?$/.test(new URL(r.url).pathname)) cache.put('index.html', r.clone()).catch(() => {}); return r; });
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000));
        return await Promise.race([net, timeout]);
      } catch { return fromCache(); }
    })());
    return;
  }
  // ملف الإعدادات: الشبكة أولاً حتى تظهر التعديلات فوراً
  if (url.pathname.endsWith('/config.js')) {
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(e.request, c)); }
    return r;
  })));
});

// إشعارات الموبايل (تُفعّل في المرحلة ٧)
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'حياتي', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'حياتي', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', dir: 'rtl', lang: 'ar', tag: d.tag || undefined, data: { url: d.url || './#/home', tag: d.tag || '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    // بعض التنبيهات ليها مكان أدق من الرابط العام: «سجلت مصاريف النهارده؟» تفتح المصروف، والأمانة تفتح كشفها
    const tag = String(e.notification.data?.tag || e.notification.tag || '');
    const cust = tag.match(/^cust(?:neg|old):([0-9a-f-]{36})/);
    const bal = tag.match(/^balmis:/), doc = tag.match(/^doc:([0-9a-f-]{36})/), mnt = tag.startsWith('mnt:'), wk = tag.startsWith('wsum:'), sub = tag.startsWith('subren:');
    const target = tag.startsWith('dlog:') ? './#/quick?a=expense' : cust ? './#/finance?tab=txns&account=' + cust[1]
      : doc ? './#/documents?id=' + doc[1] : mnt ? './#/maintenance' : wk ? './#/summary' : sub ? './#/subscriptions' : bal ? './#/capture' : (e.notification.data?.url || './');
    for (const c of list) { if ('focus' in c) { c.navigate(target); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
