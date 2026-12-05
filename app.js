/* هُدى — تطبيق إسلامي بسيط يعمل بدون إنترنت */
(function () {
  'use strict';

  var LS_KEY = 'huda.settings.v1';
  var VERSION = '1.0.0';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var METHODS = [
    ['Egyptian', 'الهيئة المصرية العامة للمساحة'],
    ['UmmAlQura', 'أم القرى — مكة المكرمة'],
    ['MuslimWorldLeague', 'رابطة العالم الإسلامي'],
    ['Karachi', 'جامعة العلوم الإسلامية — كراتشي'],
    ['Dubai', 'دبي'],
    ['Kuwait', 'الكويت'],
    ['Qatar', 'قطر'],
    ['Singapore', 'سنغافورة'],
    ['Turkey', 'تركيا (ديانت)'],
    ['NorthAmerica', 'ISNA — أمريكا الشمالية'],
    ['MoonsightingCommittee', 'لجنة رؤية الهلال'],
    ['Tehran', 'طهران']
  ];

  var PRAYERS = [
    ['fajr', 'الفجر'],
    ['sunrise', 'الشروق'],
    ['dhuhr', 'الظهر'],
    ['asr', 'العصر'],
    ['maghrib', 'المغرب'],
    ['isha', 'العشاء']
  ];

  var TASBIH_PHRASES = [
    'سُبْحَانَ اللَّهِ',
    'الْحَمْدُ لِلَّهِ',
    'اللَّهُ أَكْبَرُ',
    'لَا إِلَهَ إِلَّا اللَّهُ',
    'أَسْتَغْفِرُ اللَّهَ',
    'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ'
  ];

  var DEFAULTS = {
    method: 'Egyptian',
    madhab: 'shafi',
    lead: 10,
    notify: false,
    place: { id: 'cairo', name: 'القاهرة', country: 'مصر', lat: 30.0444, lng: 31.2357, source: 'city' },
    quranSize: 26,
    mushafTheme: 'night',
    lastRead: null,
    tasbih: { idx: 0, count: 0, target: 33, rounds: 0 },
    adhkar: {},
    askedLocation: false
  };

  var S = load();
  var quran = null;
  var adhkar = null;
  var places = null;
  var notifyTimer = null;
  var tickTimer = null;
  var orientHandler = null;
  var currentView = '';

  /* ---------------- helpers ---------------- */

  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { s = {}; }
    var out = JSON.parse(JSON.stringify(DEFAULTS));
    Object.keys(s || {}).forEach(function (k) {
      if (k === 'place' && s.place) { out.place = Object.assign({}, DEFAULTS.place, s.place); }
      else if (k === 'tasbih' && s.tasbih) { out.tasbih = Object.assign({}, DEFAULTS.tasbih, s.tasbih); }
      else if (k === 'adhkar' && s.adhkar) { out.adhkar = s.adhkar; }
      else if (s[k] !== undefined && s[k] !== null) { out[k] = s[k]; }
    });
    return out;
  }

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) {}
    syncSettingsToWorker();
  }

  function syncSettingsToWorker() {
    if (!('caches' in window)) return;
    var payload = { method: S.method, madhab: S.madhab, lead: S.lead, notify: S.notify, place: S.place };
    caches.open('huda-meta').then(function (c) {
      return c.put('/__huda-settings', new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } }));
    }).catch(function () {});
  }

  function ar(s) {
    // Western digits everywhere: the Arabic-Indic 5 (٥) reads like a zero at a glance
    return String(s);
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function ayahCount(n) {
    if (n === 1) return 'آية واحدة';
    if (n === 2) return 'آيتان';
    if (n >= 3 && n <= 10) return ar(n) + ' آيات';
    return ar(n) + ' آية';
  }

  function w(x) { return String(x); }

  function fmtTime(d) {
    if (!d || isNaN(d)) return '—';
    try {
      return ar(d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }));
    } catch (e) {
      return ar(pad(d.getHours()) + ':' + pad(d.getMinutes()));
    }
  }

  function fmtCountdown(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return ar(h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s));
  }

  function dayKey(d) {
    var x = d || new Date();
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }

  function hijriToday() {
    try {
      var t = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
      return /هـ$/.test(t.trim()) ? t.trim() : t + ' هـ';
    } catch (e) { return ''; }
  }

  function toast(msg, opts) {
    if (opts && opts.notInReader && document.body.classList.contains('mushaf')) return;
    var el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------------- prayer times ---------------- */

  function calcTimes(dateObj) {
    if (!window.adhan) return null;
    try {
      var coords = new adhan.Coordinates(S.place.lat, S.place.lng);
      var params = adhan.CalculationMethod[S.method]();
      params.madhab = S.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
      var pt = new adhan.PrayerTimes(coords, dateObj, params);
      return {
        fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr,
        asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha
      };
    } catch (e) {
      return null;
    }
  }

  function todayTimes() { return calcTimes(new Date()); }

  function nextPrayer() {
    var now = Date.now();
    var t = todayTimes();
    var list = [];
    if (t) {
      PRAYERS.forEach(function (p) {
        if (p[0] === 'sunrise') return;
        list.push({ key: p[0], label: p[1], time: t[p[0]] });
      });
    }
    for (var i = 0; i < list.length; i++) {
      if (list[i].time.getTime() > now) return list[i];
    }
    var tm = calcTimes(new Date(now + 86400000));
    if (tm) return { key: 'fajr', label: 'الفجر', time: tm.fajr, tomorrow: true };
    return null;
  }

  function prevPrayer() {
    var now = Date.now();
    var t = todayTimes();
    if (!t) return null;
    var list = [];
    PRAYERS.forEach(function (p) {
      if (p[0] === 'sunrise') return;
      list.push({ key: p[0], label: p[1], time: t[p[0]] });
    });
    var prev = null;
    for (var i = 0; i < list.length; i++) if (list[i].time.getTime() <= now) prev = list[i];
    if (!prev) {
      var y = calcTimes(new Date(now - 86400000));
      if (y) prev = { key: 'isha', label: 'العشاء', time: y.isha };
    }
    return prev;
  }

  function renderPrayer() {
    $('#place-name').textContent = S.place.name || 'موقعك';
    $('#hijri-date').textContent = hijriToday();
    var t = todayTimes();
    var ul = $('#prayer-list');
    ul.innerHTML = '';
    var np = nextPrayer();
    var now = Date.now();
    if (!t) {
      ul.innerHTML = '<li><span class="p-name">تعذّر حساب المواقيت لهذا الموقع</span></li>';
      $('#next-name').textContent = '—';
      $('#next-time').textContent = '';
      return;
    }
    PRAYERS.forEach(function (p) {
      var d = t[p[0]];
      var li = document.createElement('li');
      if (np && np.key === p[0] && !np.tomorrow) li.className = 'is-next';
      else if (d && d.getTime() <= now) li.className = 'is-past';
      li.innerHTML = '<span class="p-name"><span class="dot"></span>' + p[1] + '</span>' +
        '<span class="p-time">' + fmtTime(d) + '</span>';
      ul.appendChild(li);
    });
    if (np) {
      $('#next-name').textContent = np.label;
      $('#next-time').textContent = fmtTime(np.time);
    }
    updateCountdown();
  }

  function updateCountdown() {
    var np = nextPrayer();
    if (!np) return;
    var ms = np.time.getTime() - Date.now();
    $('#next-count').textContent = fmtCountdown(ms);
    var prev = prevPrayer();
    var total = prev ? (np.time.getTime() - prev.time.getTime()) : 0;
    var done = total > 0 ? Math.min(1, Math.max(0, (Date.now() - prev.time.getTime()) / total)) : 0;
    $('#next-progress').style.width = (done * 100).toFixed(1) + '%';
    var foot = $('#next-foot');
    if (S.lead > 0) {
      var leadMs = S.lead * 60000;
      if (ms <= leadMs) foot.textContent = 'حان وقت الاستعداد — بعد ' + ar(Math.max(1, Math.round(ms / 60000))) + ' دقيقة';
      else foot.textContent = 'تنبيه قبل الأذان بـ ' + ar(S.lead) + ' دقيقة' + (S.notify ? '' : ' (غير مُشغَّل)');
    } else {
      foot.textContent = 'لا يوجد تنبيه مسبق';
    }
  }

  /* ---------------- location ---------------- */

  function locate(opts) {
    opts = opts || {};
    var btn = $('#btn-locate');
    btn.disabled = true;
    btn.textContent = 'جارٍ التحديد…';
    if (!navigator.geolocation) {
      btn.disabled = false; btn.textContent = 'تحديث الموقع';
      toast('المتصفح لا يدعم تحديد الموقع', { notInReader: true });
      return;
    }
    navigator.geolocation.getCurrentPosition(function (pos) {
      S.place = {
        id: 'gps', name: 'موقعك الحالي', country: '',
        lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'gps',
        acc: Math.round(pos.coords.accuracy || 0)
      };
      save(); renderPrayer(); renderQibla(); scheduleNotifications();
      btn.disabled = false; btn.textContent = 'تحديث الموقع';
      toast('تم تحديد موقعك', { notInReader: true });
    }, function (err) {
      btn.disabled = false; btn.textContent = 'تحديث الموقع';
      toast(err && err.code === 1 ? 'لم تسمح بالوصول إلى الموقع — اختر مدينتك' : 'تعذّر تحديد الموقع — اختر مدينتك', { notInReader: true });
      if (err && err.code === 1 && !opts.auto) openCityPicker();
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 600000 });
  }

  function openCityPicker() {
    if (!places) return;
    var dlg = $('#city-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'city-dialog';
      dlg.className = 'city-dialog';
      dlg.innerHTML = '<div class="city-head"><input id="city-filter" type="search" placeholder="ابحث عن مدينة…"><button class="chip ghost small" type="button" id="city-close">إغلاق</button></div><ul class="city-list" id="city-list"></ul>';
      document.body.appendChild(dlg);
      $('#city-close').addEventListener('click', function () { dlg.close(); });
      $('#city-filter').addEventListener('input', function () { renderCityList(this.value); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    }
    renderCityList('');
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function renderCityList(q) {
    var ul = $('#city-list');
    var needle = (q || '').trim();
    ul.innerHTML = '';
    places.places.filter(function (p) {
      return !needle || p.name.indexOf(needle) > -1 || p.country.indexOf(needle) > -1 || (p.id + '').indexOf(needle.toLowerCase()) > -1;
    }).forEach(function (p) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = p.name + ' <span class="c-country">— ' + p.country + '</span>';
      b.addEventListener('click', function () {
        S.place = { id: p.id, name: p.name, country: p.country, lat: p.lat, lng: p.lng, source: 'city' };
        save(); renderPrayer(); renderQibla(); scheduleNotifications();
        var dlg = $('#city-dialog');
        if (dlg) dlg.close();
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  /* ---------------- qibla ---------------- */

  var KAABA = { lat: 21.4224779, lng: 39.8251832 };

  function qiblaBearing() {
    var p1 = S.place.lat * Math.PI / 180, p2 = KAABA.lat * Math.PI / 180;
    var dl = (KAABA.lng - S.place.lng) * Math.PI / 180;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function distanceKm() {
    var R = 6371, p1 = S.place.lat * Math.PI / 180, p2 = KAABA.lat * Math.PI / 180;
    var dp = (KAABA.lat - S.place.lat) * Math.PI / 180, dl = (KAABA.lng - S.place.lng) * Math.PI / 180;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function renderQibla() {
    var b = qiblaBearing();
    $('#qibla-deg').textContent = ar(b.toFixed(0)) + '°';
    var kr = $('#kaaba-ring');
    if (kr) kr.style.transform = 'rotate(' + b.toFixed(1) + 'deg)';
    $('#qibla-dist').textContent = 'المسافة إلى الكعبة: ' + ar(distanceKm().toLocaleString('en-US')) + ' كم';
    if (!orientHandler) {
      $('#needle').style.transform = 'rotate(' + b.toFixed(1) + 'deg)';
    }
  }

  function startCompass() {
    var hint = $('#compass-hint');
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(function (res) {
        if (res === 'granted') bindOrientation();
        else hint.textContent = 'لم تسمح بالوصول إلى حسّاس الاتجاه. استخدم الرقم مع بوصلة الهاتف.';
      }).catch(function () {
        hint.textContent = 'تعذّر تشغيل البوصلة. استخدم الرقم أعلاه مع بوصلة الهاتف.';
      });
    } else if (window.DeviceOrientationEvent) {
      bindOrientation();
    } else {
      hint.textContent = 'هاتفك لا يوفّر حسّاس اتجاه. استخدم الرقم أعلاه مع بوصلة الهاتف.';
    }
  }

  function bindOrientation() {
    if (orientHandler) return;
    var b = qiblaBearing();
    var last = null;
    orientHandler = function (ev) {
      var heading = null;
      if (typeof ev.webkitCompassHeading === 'number' && !isNaN(ev.webkitCompassHeading)) heading = ev.webkitCompassHeading;
      else if (ev.absolute && typeof ev.alpha === 'number') heading = 360 - ev.alpha;
      else if (typeof ev.alpha === 'number') heading = 360 - ev.alpha;
      if (heading === null) return;
      heading = (heading + 360) % 360;
      if (last !== null && Math.abs(heading - last) < 1.2) return;
      last = heading;
      var rot = (b - heading + 360) % 360;
      $('#needle').style.transform = 'rotate(' + rot.toFixed(1) + 'deg)';
      $('#heading-now').textContent = 'اتجاه هاتفك الآن: ' + ar(heading.toFixed(0)) + '° من الشمال';
      var diff = Math.abs(((rot + 180) % 360) - 180);
      $('#compass-hint').textContent = diff < 6 ? 'أنت تواجه القبلة الآن ✓' : 'أدر الهاتف حتى يشير السهم الذهبي إلى أعلى الشاشة';
      $('#compass-hint').style.color = diff < 6 ? 'var(--accent)' : '';
    };
    window.addEventListener('deviceorientationabsolute', orientHandler, true);
    window.addEventListener('deviceorientation', orientHandler, true);
    $('#btn-compass').textContent = 'البوصلة تعمل';
  }

  function stopCompass() {
    if (!orientHandler) return;
    window.removeEventListener('deviceorientationabsolute', orientHandler, true);
    window.removeEventListener('deviceorientation', orientHandler, true);
    orientHandler = null;
    $('#btn-compass').textContent = 'تشغيل البوصلة';
    $('#heading-now').textContent = '';
  }

  /* ---------------- adhkar ---------------- */

  function adhkarState(catId) {
    var today = dayKey();
    var st = S.adhkar[catId];
    if (!st || st.date !== today) { st = { date: today, counts: {} }; S.adhkar[catId] = st; }
    return st;
  }

  function renderAdhkarTabs(activeId) {
    var wrap = $('#adhkar-tabs');
    wrap.innerHTML = '';
    adhkar.categories.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (c.id === activeId ? ' active' : '');
      b.textContent = c.title;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', c.id === activeId ? 'true' : 'false');
      b.addEventListener('click', function () { renderAdhkar(c.id); });
      wrap.appendChild(b);
    });
  }

  function updateAdhkarProgress(cat) {
    var st = adhkarState(cat.id);
    var doneCount = cat.items.filter(function (i) { return (st.counts[i.id] || 0) >= i.repeat; }).length;
    var el = $('#adhkar-progress');
    if (el) el.textContent = 'أتممت ' + ar(doneCount) + ' من ' + ar(cat.items.length);
  }

  function renderAdhkar(catId) {
    if (!adhkar) return;
    var cat = adhkar.categories.filter(function (c) { return c.id === catId; })[0] || adhkar.categories[0];
    S.adhkarView = cat.id;
    renderAdhkarTabs(cat.id);
    $('#adhkar-note').textContent = cat.note;
    var st = adhkarState(cat.id);
    updateAdhkarProgress(cat);
    var list = $('#adhkar-list');
    list.innerHTML = '';
    cat.items.forEach(function (item) {
      var done = (st.counts[item.id] || 0) >= item.repeat;
      var card = document.createElement('div');
      card.className = 'dhikr' + (done ? ' done' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      var notes = (item.notes || []).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');
      card.innerHTML = '<p class="dhikr-text">' + esc(item.text) + '</p>' +
        (notes ? '<ul class="dhikr-notes">' + notes + '</ul>' : '') +
        '<div class="dhikr-foot"><span class="dhikr-count" dir="ltr">' + ar(st.counts[item.id] || 0) + ' / ' + ar(item.repeat) + '</span>' +
        '<span class="dhikr-state">' + (done ? 'تم ✓' : 'اضغط للعدّ') + '</span></div>';
      function bump() {
        var c = st.counts[item.id] || 0;
        if (c >= item.repeat) return;
        st.counts[item.id] = c + 1;
        save();
        var isDone = st.counts[item.id] >= item.repeat;
        card.classList.toggle('done', isDone);
        card.querySelector('.dhikr-count').textContent = ar(st.counts[item.id]) + ' / ' + ar(item.repeat);
        card.querySelector('.dhikr-state').textContent = isDone ? 'تم ✓' : 'اضغط للعدّ';
        updateAdhkarProgress(cat);
        if (navigator.vibrate) navigator.vibrate(isDone ? [18, 40, 18] : 12);
      }
      card.addEventListener('click', bump);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bump(); }
      });
      list.appendChild(card);
    });
  }

  /* ---------------- tasbih ---------------- */

  function renderTasbih() {
    var t = S.tasbih;
    var pick = $('#tasbih-pick');
    pick.innerHTML = '';
    TASBIH_PHRASES.forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (i === t.idx ? ' active' : '');
      b.textContent = p;
      b.addEventListener('click', function () {
        S.tasbih = { idx: i, count: 0, target: t.target, rounds: t.rounds };
        save(); renderTasbih();
      });
      pick.appendChild(b);
    });
    $('#tasbih-count').textContent = w(t.count);
    $('#tasbih-sub').textContent = t.target > 0 ? 'من ' + w(t.target) : 'بلا حد';
    $('#btn-tasbih-target').textContent = 'الهدف: ' + (t.target > 0 ? w(t.target) : 'بلا حد');
    $('#tasbih-rounds').textContent = t.rounds > 0 ? 'أتممت ' + w(t.rounds) + ' مرة كاملة' : 'اضغط الدائرة لكل تسبيحة';
  }

  function tasbihTap() {
    var t = S.tasbih;
    t.count += 1;
    if (t.target > 0 && t.count >= t.target) {
      t.count = 0;
      t.rounds += 1;
      if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
      toast('أتممت ' + w(t.target) + ' — تقبّل الله');
    } else if (navigator.vibrate) {
      navigator.vibrate(10);
    }
    save(); renderTasbih();
  }

  /* ---------------- quran ---------------- */

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function norm(s) {
    return String(s)
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱا]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function loadQuran() {
    if (quran) return Promise.resolve(quran);
    return fetch('data/quran.json').then(function (r) { return r.json(); }).then(function (d) {
      quran = d;
      quran.surahs.forEach(function (s) { s.norm = s.ayat.map(norm); });
      quran.basmala = quran.surahs[0].ayat[0];
      return quran;
    });
  }

  function renderSurahList() {
    var ul = $('#surah-list');
    if (ul.dataset.ready === '1') return;
    ul.innerHTML = '';
    quran.surahs.forEach(function (s) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span class="surah-num">' + ar(s.n) + '</span>' +
        '<span class="surah-meta"><span class="surah-name">سورة ' + esc(s.name) + '</span>' +
        '<span class="surah-sub">' + ayahCount(s.ayat.length) + ' · ' + (s.type === 'Meccan' ? 'مكية' : 'مدنية') + '</span></span>';
      b.addEventListener('click', function () { location.hash = '#/quran/' + s.n; });
      li.appendChild(b);
      ul.appendChild(li);
    });
    ul.dataset.ready = '1';
  }

  function renderContinue() {
    var c = $('#continue-read');
    if (S.lastRead && quran) {
      var s = quran.surahs[S.lastRead.s - 1];
      if (s) {
        c.hidden = false;
        $('#continue-label').textContent = 'سورة ' + s.name + ' — الآية ' + ar(S.lastRead.a);
        return;
      }
    }
    c.hidden = true;
  }

  var THEME_SUN = 'M12 7.7a4.3 4.3 0 1 0 0 8.6 4.3 4.3 0 0 0 0-8.6M12 2.2v2.3M12 19.5v2.3M2.2 12h2.3M19.5 12h2.3M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M18.9 5.1l-1.6 1.6M6.7 17.3l-1.6 1.6';
  var THEME_MOON = 'M20.6 14.3A8.7 8.7 0 0 1 9.7 3.4a8.9 8.9 0 1 0 10.9 10.9z';

  function applyMushafTheme() {
    var day = S.mushafTheme === 'day';
    document.body.classList.toggle('day', day);
    var ico = document.getElementById('theme-ico');
    var lab = document.getElementById('theme-label');
    var btn = document.getElementById('btn-mushaf-theme');
    if (ico) ico.querySelector('path').setAttribute('d', day ? THEME_MOON : THEME_SUN);
    if (lab) lab.textContent = day ? 'ليلي' : 'نهاري';
    if (btn) btn.setAttribute('aria-label', day ? 'التبديل إلى الوضع الليلي' : 'التبديل إلى الوضع النهاري');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && document.body.classList.contains('mushaf')) meta.setAttribute('content', day ? '#fbf7ec' : '#14120e');
  }

  function toggleMushafTheme() {
    S.mushafTheme = S.mushafTheme === 'day' ? 'night' : 'day';
    save();
    applyMushafTheme();
  }

  function openSurah(n) {
    loadQuran().then(function () {
      var s = quran.surahs[n - 1];
      if (!s) return;
      $('#quran-home').hidden = true;
      $('#quran-results').hidden = true;
      $('#quran-reader').hidden = false;
      $('#surah-head').innerHTML = '<div class="surah-band"><h2>سُورَةُ ' + esc(s.name) + '</h2></div>' +
        '<div class="muted">' + ayahCount(s.ayat.length) + ' · ' + (s.type === 'Meccan' ? 'مكية' : 'مدنية') + ' · ترتيبها ' + ar(s.n) + '</div>';
      var html = '';
      var ayat = s.ayat.slice();
      var sp = basmalaSplit(s, ayat[0]);
      if (sp) {
        html += '<div class="basmala" aria-label="البسملة">' + esc(sp.b) + '</div>';
        ayat[0] = sp.rest;
      }
      ayat.forEach(function (t, i) {
        var cut = t.lastIndexOf(' ');
        var head = cut > 0 ? t.slice(0, cut + 1) : '';
        var tail = cut > 0 ? t.slice(cut + 1) : t;
        html += '<span class="aya" id="a' + (i + 1) + '" data-a="' + (i + 1) + '">' + esc(head) +
          '<span class="tail">' + esc(tail) + ' <span class="num">' + ar(i + 1) + '</span></span></span> ';
      });
      $('#quran-text').innerHTML = html;
      document.body.dataset.surah = s.n;
      var target = (S.lastRead && S.lastRead.s === s.n) ? S.lastRead.a : 1;
      setTimeout(function () {
        var el = document.getElementById('a' + target);
        if (el) el.scrollIntoView({ block: 'center' });
      }, 60);
      window.scrollTo(0, 0);
    });
  }

  function trackReading(surahN) {
    var last = 1;
    $$('#quran-text .aya').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.top <= 140) last = +el.dataset.a;
    });
    S.lastRead = { s: surahN, a: last };
    save();
  }

  function basmalaSplit(s, text) {
    if (!text || s.n === 1 || s.n === 9 || !quran.basmala) return null;
    var w = text.split(' ');
    if (w.length > 4 && norm(w.slice(0, 4).join(' ')) === norm(quran.basmala)) {
      return { b: w.slice(0, 4).join(' '), rest: w.slice(4).join(' ') };
    }
    return null;
  }

  function search(q) {
    var needle = norm(q);
    var box = $('#quran-results');
    if (needle.length < 2) { box.hidden = true; $('#quran-home').hidden = false; return; }
    var words = needle.split(' ').filter(Boolean);
    var out = [];
    for (var i = 0; i < quran.surahs.length && out.length < 80; i++) {
      var s = quran.surahs[i];
      for (var j = 0; j < s.norm.length; j++) {
        var t = s.norm[j];
        var disp = s.ayat[j];
        if (j === 0) { var sp0 = basmalaSplit(s, disp); if (sp0) { t = norm(sp0.rest); disp = sp0.rest; } }
        var ok = true;
        for (var w = 0; w < words.length; w++) { if (t.indexOf(words[w]) === -1) { ok = false; break; } }
        if (ok) {
          out.push({ s: s, a: j + 1, text: disp });
          if (out.length >= 80) break;
        }
      }
    }
    $('#quran-home').hidden = true;
    $('#quran-reader').hidden = true;
    box.hidden = false;
    if (!out.length) {
      box.innerHTML = '<p class="muted" style="padding:18px 4px">لا توجد نتائج مطابقة. جرّب كلمة أخرى أو جزءًا منها.</p>';
      return;
    }
    box.innerHTML = '<p class="muted" style="margin:6px 2px">' + ar(out.length) + ' نتيجة' + (out.length >= 80 ? ' (أول 80)' : '') + '</p>' +
      out.map(function (r) {
        return '<div class="result" data-s="' + r.s.n + '" data-a="' + r.a + '">' +
          '<div class="result-head">سورة ' + esc(r.s.name) + ' — الآية ' + ar(r.a) + '</div>' +
          '<div class="result-text">' + esc(r.text) + '</div></div>';
      }).join('');
    $$('#quran-results .result').forEach(function (el) {
      el.addEventListener('click', function () {
        var sn = +el.dataset.s, an = +el.dataset.a;
        S.lastRead = { s: sn, a: an };
        save();
        $('#quran-search').value = '';
        $('#btn-search-clear').hidden = true;
        location.hash = '#/quran/' + sn;
        setTimeout(function () {
          var a = document.getElementById('a' + an);
          if (a) { a.classList.add('marked'); a.scrollIntoView({ block: 'center' }); }
        }, 200);
      });
    });
  }

  /* ---------------- notifications ---------------- */

  function notifySupported() { return 'Notification' in window; }

  function updateNotifyUI() {
    var btn = $('#btn-notify');
    var hint = $('#notify-hint');
    if (!notifySupported()) {
      btn.disabled = true;
      btn.textContent = 'التنبيهات غير مدعومة في هذا المتصفح';
      hint.textContent = 'يمكنك الاعتماد على عدّاد الصلاة القادمة داخل التطبيق.';
      return;
    }
    var perm = Notification.permission;
    if (perm === 'granted' && S.notify) {
      btn.textContent = 'التنبيهات مُشغَّلة ✓';
      hint.textContent = 'سيصلك تنبيه قبل الأذان بـ ' + ar(S.lead) + ' دقيقة والتطبيق مفتوح أو في الخلفية. ولضمان وصوله أضف التطبيق إلى الشاشة الرئيسية واسمح بالتنبيهات.';
    } else if (perm === 'denied') {
      btn.textContent = 'التنبيهات ممنوعة من المتصفح';
      hint.textContent = 'افتح إعدادات الموقع في المتصفح واسمح بالتنبيهات، ثم أعد المحاولة.';
    } else {
      btn.textContent = 'تشغيل التنبيهات';
      hint.textContent = 'التنبيه يصل والتطبيق مفتوح أو في الخلفية. لا يوجد تنبيه مضمون والتطبيق مغلق تمامًا في هذه النسخة.';
    }
  }

  function enableNotifications() {
    if (!notifySupported()) return;
    if (Notification.permission === 'granted') {
      S.notify = !S.notify;
      save(); updateNotifyUI(); scheduleNotifications();
      return;
    }
    Notification.requestPermission().then(function (perm) {
      S.notify = perm === 'granted';
      save(); updateNotifyUI(); scheduleNotifications();
      if (perm === 'granted') registerPeriodic();
    });
  }

  async function registerPeriodic() {
    try {
      var reg = await navigator.serviceWorker.ready;
      if ('periodicSync' in reg) {
        var status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(function () { return { state: 'granted' }; });
        if (!status || status.state !== 'denied') {
          await reg.periodicSync.register('huda-prayer', { minInterval: 15 * 60 * 1000 });
        }
      }
    } catch (e) {}
  }

  function showNotif(p) {
    var title = 'اقترب أذان ' + p.label;
    var body = S.lead > 0 ? 'بعد ' + ar(S.lead) + ' دقيقة — ' + fmtTime(p.time) : 'الآن — ' + fmtTime(p.time);
    var opts = { body: body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', dir: 'rtl', lang: 'ar', tag: 'huda-prayer', renotify: true };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.showNotification) reg.showNotification(title, opts);
        else try { new Notification(title, opts); } catch (e) {}
      }).catch(function () { try { new Notification(title, opts); } catch (e) {} });
    } else {
      try { new Notification(title, opts); } catch (e) {}
    }
  }

  function scheduleNotifications() {
    clearTimeout(notifyTimer);
    if (!S.notify || !notifySupported() || Notification.permission !== 'granted') return;
    var now = Date.now();
    var cands = [];
    var t = todayTimes(), tm = calcTimes(new Date(now + 86400000));
    if (t) PRAYERS.forEach(function (p) { if (p[0] !== 'sunrise') cands.push({ key: p[0], label: p[1], time: t[p[0]] }); });
    if (tm) PRAYERS.forEach(function (p) { if (p[0] !== 'sunrise') cands.push({ key: p[0], label: p[1], time: tm[p[0]] }); });
    for (var i = 0; i < cands.length; i++) {
      var at = cands[i].time.getTime() - S.lead * 60000;
      var delay = at - now;
      if (delay > 1500 && delay < 8 * 3600 * 1000) {
        (function (p, d) { notifyTimer = setTimeout(function () { showNotif(p); scheduleNotifications(); }, d); })(cands[i], delay);
        return;
      }
    }
  }

  /* ---------------- settings wiring ---------------- */

  function fillSelects() {
    var sm = $('#sel-method');
    sm.innerHTML = METHODS.map(function (m) {
      return '<option value="' + m[0] + '"' + (m[0] === S.method ? ' selected' : '') + '>' + m[1] + '</option>';
    }).join('');
    $('#sel-madhab').value = S.madhab;
    $('#sel-lead').value = String(S.lead);
  }

  /* ---------------- router ---------------- */

  function setView(name) {
    currentView = name;
    ['prayer', 'qibla', 'adhkar', 'tasbih', 'quran', 'about'].forEach(function (v) {
      var el = document.getElementById('view-' + v);
      if (el) el.hidden = (v !== name);
    });
    $$('.tabbar a').forEach(function (a) {
      if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (name !== 'qibla') stopCompass();
    if (name === 'qibla') renderQibla();
    if (name === 'adhkar') { if (adhkar) renderAdhkar(S.adhkarView || adhkar.categories[0].id); }
    if (name === 'tasbih') renderTasbih();
    if (name === 'about') $('#about-version').textContent = 'الإصدار ' + ar(VERSION) + ' — يعمل بدون إنترنت';
    window.scrollTo(0, 0);
  }

  function route() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    var name = parts[0] || 'prayer';
    document.body.classList.toggle('mushaf', name === 'quran' && !!parts[1]);
    applyMushafTheme();
    if (document.body.classList.contains('mushaf')) {
      var tt = $('#toast'); if (tt) tt.classList.remove('show');
    }
    if (!document.body.classList.contains('mushaf')) {
      var tm = document.querySelector('meta[name="theme-color"]');
      if (tm) tm.setAttribute('content', '#0f5c4e');
    }
    if (name === 'quran' && parts[1]) {
      setView('quran');
      $('#quran-search').value = '';
      $('#btn-search-clear').hidden = true;
      openSurah(+parts[1]);
      return;
    }
    setView(name);
    if (name === 'quran') {
      $('#quran-reader').hidden = true;
      $('#quran-results').hidden = true;
      $('#quran-home').hidden = false;
      loadQuran().then(function () { renderSurahList(); renderContinue(); });
    }
    if (name === 'adhkar') {
      if (!adhkar) {
        fetch('data/adhkar.json').then(function (r) { return r.json(); }).then(function (d) {
          adhkar = d; renderAdhkar(S.adhkarView || d.categories[0].id);
        });
      }
    }
  }

  /* ---------------- boot ---------------- */

  function bind() {
    $('#btn-place').addEventListener('click', openCityPicker);
    $('#btn-locate').addEventListener('click', function () { locate(); });
    $('#sel-method').addEventListener('change', function () { S.method = this.value; save(); renderPrayer(); scheduleNotifications(); });
    $('#sel-madhab').addEventListener('change', function () { S.madhab = this.value; save(); renderPrayer(); });
    $('#sel-lead').addEventListener('change', function () { S.lead = +this.value; save(); updateNotifyUI(); renderPrayer(); scheduleNotifications(); });
    $('#btn-notify').addEventListener('click', enableNotifications);
    $('#btn-compass').addEventListener('click', startCompass);
    $('#btn-adhkar-reset').addEventListener('click', function () {
      var cat = S.adhkarView || 'morning';
      S.adhkar[cat] = { date: dayKey(), counts: {} };
      save(); renderAdhkar(cat); toast('تم تصفير العدّادات');
    });
    $('#tasbih-btn').addEventListener('click', tasbihTap);
    $('#btn-tasbih-reset').addEventListener('click', function () {
      S.tasbih.count = 0; S.tasbih.rounds = 0; save(); renderTasbih();
    });
    $('#btn-tasbih-target').addEventListener('click', function () {
      var order = [33, 99, 100, 0];
      var i = order.indexOf(S.tasbih.target);
      S.tasbih.target = order[(i + 1) % order.length];
      S.tasbih.count = 0;
      save(); renderTasbih();
    });
    $('#btn-font-plus').addEventListener('click', function () {
      S.quranSize = Math.min(38, S.quranSize + 2); save(); document.documentElement.style.setProperty('--quran-size', S.quranSize + 'px');
    });
    $('#btn-font-minus').addEventListener('click', function () {
      S.quranSize = Math.max(18, S.quranSize - 2); save(); document.documentElement.style.setProperty('--quran-size', S.quranSize + 'px');
    });
    $('#btn-back-list').addEventListener('click', function () { location.hash = '#/quran'; });
    $('#btn-mushaf-theme').addEventListener('click', toggleMushafTheme);
    $('#continue-read').addEventListener('click', function () {
      if (S.lastRead) location.hash = '#/quran/' + S.lastRead.s;
    });
    var searchInput = $('#quran-search');
    var searchTimer = null;
    searchInput.addEventListener('input', function () {
      var v = this.value;
      $('#btn-search-clear').hidden = !v;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        if (v.trim().length < 2) { $('#quran-results').hidden = true; $('#quran-home').hidden = false; return; }
        loadQuran().then(function () { search(v); });
      }, 260);
    });
    $('#btn-search-clear').addEventListener('click', function () {
      searchInput.value = '';
      this.hidden = true;
      $('#quran-results').hidden = true;
      $('#quran-home').hidden = false;
      $('#quran-reader').hidden = true;
    });

    var scrollTimer = null;
    window.addEventListener('scroll', function () {
      if (currentView !== 'quran' || $('#quran-reader').hidden) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () {
        var n = +document.body.dataset.surah;
        if (n) trackReading(n);
      }, 350);
    }, { passive: true });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        renderPrayer();
        scheduleNotifications();
      }
    });
    window.addEventListener('hashchange', route);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(function () {
        syncSettingsToWorker();
      }).catch(function () {});
    }
  }

  function detectHostBadge() {
    var body = document.body;
    var kids = body.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      var tag = el.tagName;
      if (tag === 'MAIN' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'NAV' || tag === 'SCRIPT' || tag === 'DIALOG' || tag === 'STYLE' || tag === 'LINK') continue;
      if (el.classList.contains('tabbar') || el.id === 'toast') continue;
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed') continue;
      var r = el.getBoundingClientRect();
      if (r.height > 20 && r.height < 140 && r.bottom > window.innerHeight - 160) {
        document.documentElement.style.setProperty('--host-badge', Math.round(window.innerHeight - r.top + 6) + 'px');
        return;
      }
    }
  }

  function boot() {
    document.documentElement.style.setProperty('--quran-size', S.quranSize + 'px');
    fillSelects();
    bind();
    renderPrayer();
    renderQibla();
    updateNotifyUI();
    fetch('data/places.json').then(function (r) { return r.json(); }).then(function (d) { places = d; }).catch(function () {});
    route();
    tickTimer = setInterval(function () {
      if (currentView === 'prayer') updateCountdown();
    }, 1000);
    // re-render times at midnight
    setInterval(function () {
      var d = new Date();
      if (d.getHours() === 0 && d.getMinutes() === 0 && currentView === 'prayer') renderPrayer();
    }, 60000);
    detectHostBadge();
    setTimeout(detectHostBadge, 1200);
    setTimeout(detectHostBadge, 3000);
    window.addEventListener('resize', detectHostBadge);
    if (S.notify) scheduleNotifications();
    if (!S.askedLocation && S.place.source !== 'gps') {
      S.askedLocation = true; save();
      setTimeout(function () { locate({ auto: true }); }, 600);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
