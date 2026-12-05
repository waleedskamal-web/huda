/* هُدى — service worker: يعمل التطبيق بدون إنترنت */
var CACHE = 'huda-v10';
var ASSETS = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'manifest.json',
  'vendor/adhan.umd.min.js',
  'data/quran.json',
  'data/adhkar.json',
  'data/places.json',
  'fonts/noto-naskh-arabic.woff2',
  'fonts/amiri-quran.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

importScripts('vendor/adhan.umd.min.js');

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k !== 'huda-meta') return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      caches.match('index.html').then(function (hit) {
        return hit || fetch(req).catch(function () { return caches.match('./'); });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
    })
  );
});

/* ---------- تنبيه قبل الأذان في الخلفية (إن سمح النظام) ---------- */

async function readMeta(key) {
  try {
    var c = await caches.open('huda-meta');
    var r = await c.match(key);
    if (!r) return null;
    return await r.json();
  } catch (e) { return null; }
}

async function writeMeta(key, obj) {
  try {
    var c = await caches.open('huda-meta');
    await c.put(key, new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) {}
}

async function checkPrayer() {
  var s = await readMeta('/__huda-settings');
  if (!s || !s.notify || !s.place || !self.adhan) return;
  var coords = new self.adhan.Coordinates(s.place.lat, s.place.lng);
  var params = self.adhan.CalculationMethod[s.method]();
  params.madhab = s.madhab === 'hanafi' ? self.adhan.Madhab.Hanafi : self.adhan.Madhab.Shafi;
  var now = new Date();
  var pt = new self.adhan.PrayerTimes(coords, now, params);
  var list = [
    ['الفجر', pt.fajr], ['الظهر', pt.dhuhr], ['العصر', pt.asr],
    ['المغرب', pt.maghrib], ['العشاء', pt.isha]
  ];
  var lead = (s.lead || 0) * 60000;
  for (var i = 0; i < list.length; i++) {
    var at = list[i][1].getTime() - lead;
    var diff = at - now.getTime();
    if (diff > -90000 && diff <= 0) {
      var key = now.toISOString().slice(0, 10) + ':' + list[i][0];
      var last = await readMeta('/__huda-last');
      if (last && last.key === key) return;
      await writeMeta('/__huda-last', { key: key });
      self.registration.showNotification('اقترب أذان ' + list[i][0], {
        body: 'بعد ' + (s.lead || 0) + ' دقيقة',
        icon: 'icons/icon-192.png',
        badge: 'icons/icon-192.png',
        dir: 'rtl',
        lang: 'ar',
        tag: 'huda-prayer',
        renotify: true
      });
      return;
    }
  }
}

self.addEventListener('periodicsync', function (e) {
  if (e.tag === 'huda-prayer') e.waitUntil(checkPrayer());
});

self.addEventListener('sync', function (e) {
  if (e.tag === 'huda-prayer') e.waitUntil(checkPrayer());
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) return list[i].focus();
    if (clients.openWindow) return clients.openWindow('./');
  }));
});
