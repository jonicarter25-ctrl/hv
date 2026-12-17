(function () {
'use strict';

// HomeView Lab: a throwaway page that finds out what Safari on a HomeView
// will put up with. Everything it learns goes into localStorage and into a
// QR code, so the results can be carried off the device with a phone camera.

var BUILD = 1;
var KEY = 'hvlab1';
var VIDEO_SRC = 'data:video/mp4;base64,__VIDEO_B64__';
var XO_URL = 'https://api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&current=temperature_2m';
var STEPS = ['fs', 'taps', 'slide', 'scroll', 'type', 'sound'];
var SECTIONS = ['boot', 'phone', 'fs', 'taps', 'slide', 'scroll', 'type', 'sound', 'idle', 'watch', 'back', 'results', 'report'];
var STAGES = ['wake lock + video', 'wake lock only', 'no tricks'];
var MODE_NAMES = { ladder: 'three stages', lockvid: 'wake lock + video', lock: 'wake lock only', none: 'no tricks' };
var SAW = { page: 'this page', face: 'the clock face', dark: 'a dark screen', unk: 'not sure' };

var Q = new URLSearchParams(location.search);
var PHASE = Math.max(3, parseInt(Q.get('pl'), 10) || 600);

var S = null;          // persisted state
var memOnly = false;   // true when localStorage is unusable
var cur = 'boot';      // section on screen
var lastTick = 0, lastSave = 0, lastPing = 0, lastTouch = 0;
var skipTimer = 0;
var idleMode = 'ladder';

function $(id) { return document.getElementById(id); }
function now() { return Date.now(); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function withTimeout(p, ms, fallback) {
  return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(fallback); }, ms); })]);
}
function errName(e) { return (e && (e.name || e.message)) || 'Error'; }
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return sec + ' s';
  var m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return m + ' min' + (s && m < 10 ? ' ' + s + ' s' : '');
  var h = Math.floor(m / 60); m = m % 60;
  return h + ' h' + (m ? ' ' + m + ' min' : '');
}
function fmtWhen(ms) {
  try {
    return new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch (e) { return new Date(ms).toString(); }
}

// ---------- state ----------

function fresh() {
  return { first: now(), loads: 0, visits: 0, step: 'boot', go: 0, rl: { st: 'new' }, hands: {}, auto: {}, env: {}, kept: {}, sizes: [], sess: [], run: null, runs: [], errs: [] };
}
function loadState() {
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) { var o = JSON.parse(raw); if (o && typeof o === 'object' && o.first) return o; }
  } catch (e) { memOnly = true; }
  return null;
}
function save() {
  lastSave = now();
  if (memOnly) return;
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { memOnly = true; }
}
function sessCur() { return S.sess[S.sess.length - 1]; }
function noteErr(m) {
  try {
    if (!S) return;
    S.errs.push(String(m).slice(0, 90));
    if (S.errs.length > 5) S.errs.shift();
    $('hd-err').textContent = '\u25CF';
    save();
  } catch (e) { /* nothing left to try */ }
}
window.addEventListener('error', function (e) { noteErr((e.message || 'error') + '@' + (e.lineno || 0)); });
window.addEventListener('unhandledrejection', function (e) { noteErr('rej:' + errName(e.reason)); });

function navType() {
  try { var n = performance.getEntriesByType('navigation')[0]; if (n && n.type) return n.type; } catch (e) { /* older engine */ }
  try { return ['navigate', 'reload', 'back_forward'][performance.navigation.type] || '?'; } catch (e) { return '?'; }
}

// ---------- environment ----------

function mm(q) { try { return matchMedia(q).matches; } catch (e) { return false; } }
function vpStr() { return innerWidth + 'x' + innerHeight; }
function measureUnits() {
  var d = document.createElement('div'), out = [];
  d.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;visibility:hidden;pointer-events:none';
  document.body.appendChild(d);
  ['vh', 'svh', 'lvh', 'dvh'].forEach(function (u) {
    d.style.height = '0px';
    d.style.height = '100' + u;
    out.push(Math.round(d.getBoundingClientRect().height));
  });
  d.remove();
  return out.join('/');
}
function safeInsets() {
  var d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:-99px;top:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(d);
  var cs = getComputedStyle(d);
  var v = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(function (x) { return Math.round(parseFloat(x) || 0); }).join(',');
  d.remove();
  return v;
}
function envSnap() {
  var vv = window.visualViewport;
  return {
    scr: screen.width + 'x' + screen.height,
    av: screen.availWidth + 'x' + screen.availHeight,
    vp: vpStr(),
    ow: window.outerWidth + 'x' + window.outerHeight,
    vv: vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) + '@' + (+vv.scale.toFixed(2)) : '',
    dpr: +(window.devicePixelRatio || 1).toFixed(3),
    u: measureUnits(),
    sa: safeInsets(),
    dm: ['fullscreen', 'standalone', 'minimal-ui', 'browser'].filter(function (m) { return mm('(display-mode: ' + m + ')'); })[0] || '?',
    st: navigator.standalone ? 1 : 0,
    mtp: navigator.maxTouchPoints || 0,
    pt: mm('(pointer: coarse)') ? 'coarse' : mm('(pointer: fine)') ? 'fine' : 'none',
    ap: mm('(any-pointer: fine)') ? 1 : 0,
    hv: mm('(hover: hover)') ? 1 : 0,
    cs: mm('(prefers-color-scheme: dark)') ? 'dark' : 'light',
    rm: mm('(prefers-reduced-motion: reduce)') ? 1 : 0,
    hdr: mm('(dynamic-range: high)') ? 1 : 0,
    p3: mm('(color-gamut: p3)') ? 1 : 0,
    or: (screen.orientation && screen.orientation.type) || '',
    pl: navigator.platform || '',
    hc: navigator.hardwareConcurrency || 0,
    lang: navigator.language || '',
    on: navigator.onLine ? 1 : 0,
    ce: navigator.cookieEnabled ? 1 : 0
  };
}
function cssOK(p, v) { try { return v === undefined ? CSS.supports(p) : CSS.supports(p, v); } catch (e) { return false; } }
function glOK(kind) { try { return !!document.createElement('canvas').getContext(kind); } catch (e) { return false; } }
// Feature flags travel as a hex bitmask to keep the QR code small. The order
// of FEATURE_KEYS is part of the report format: append, never reorder.
var FEATURE_KEYS = ['fs', 'wfs', 'fse', 'wfse', 'vfs', 'pip', 'wpm', 'wl', 'sw', 'ca', 'idb', 'nt', 'ps', 'bc', 'ws', 'es',
  'tts', 'sr', 'ms', 'as', 'sh', 'cb', 'ac', 'sp', 'se', 'cmp', 'lk', 'pe', 'te', 'geo', 'md', 'dmo', 'gp', 'bt', 'vb',
  'gl', 'gl2', 'gpu', 'vt', 'pop', 'dvh', 'has', 'cq', 'bf', 'idl', 'ol', 'bat', 'conn'];
function featNames(hex) {
  var out = [], i, nib;
  for (i = 0; i < FEATURE_KEYS.length; i++) {
    nib = parseInt(String(hex).charAt(i >> 2), 16) || 0;
    if (nib & (8 >> (i & 3))) out.push(FEATURE_KEYS[i]);
  }
  return out.join(' ');
}
function features() {
  var de = document.documentElement, v = document.createElement('video'), n = navigator, w = window;
  var f = {
    fs: !!de.requestFullscreen, wfs: !!de.webkitRequestFullscreen,
    fse: document.fullscreenEnabled === true, wfse: document.webkitFullscreenEnabled === true,
    vfs: !!v.webkitEnterFullscreen, pip: !!document.pictureInPictureEnabled, wpm: 'webkitPresentationMode' in v,
    wl: 'wakeLock' in n, sw: 'serviceWorker' in n, ca: 'caches' in w, idb: 'indexedDB' in w,
    nt: 'Notification' in w, ps: 'PushManager' in w, bc: 'BroadcastChannel' in w, ws: 'WebSocket' in w, es: 'EventSource' in w,
    tts: 'speechSynthesis' in w, sr: 'SpeechRecognition' in w || 'webkitSpeechRecognition' in w,
    ms: 'mediaSession' in n, as: 'audioSession' in n, sh: !!n.share, cb: !!(n.clipboard && n.clipboard.writeText),
    ac: !!(w.AudioContext || w.webkitAudioContext), sp: !!(n.storage && n.storage.persist), se: !!(n.storage && n.storage.estimate),
    cmp: 'CompressionStream' in w, lk: 'locks' in n, pe: 'PointerEvent' in w, te: 'ontouchstart' in w,
    geo: 'geolocation' in n, md: !!(n.mediaDevices && n.mediaDevices.getUserMedia),
    dmo: 'DeviceMotionEvent' in w, gp: 'getGamepads' in n, bt: 'bluetooth' in n, vb: 'vibrate' in n,
    gl: glOK('webgl'), gl2: glOK('webgl2'), gpu: 'gpu' in n,
    vt: !!document.startViewTransition, pop: 'popover' in HTMLElement.prototype,
    dvh: cssOK('height', '1dvh'), has: cssOK('selector(:has(a))'), cq: cssOK('container-type', 'inline-size'),
    bf: cssOK('backdrop-filter', 'blur(1px)') || cssOK('-webkit-backdrop-filter', 'blur(1px)'),
    idl: 'IdleDetector' in w, ol: !!(screen.orientation && screen.orientation.lock), bat: 'getBattery' in n, conn: 'connection' in n
  };
  var hex = '', i, nib = 0;
  for (i = 0; i < FEATURE_KEYS.length; i++) {
    if (f[FEATURE_KEYS[i]]) nib |= 8 >> (i & 3);
    if ((i & 3) === 3 || i === FEATURE_KEYS.length - 1) { hex += nib.toString(16); nib = 0; }
  }
  return hex;
}
function noteSize() {
  if (!S) return;
  var s = vpStr();
  if (S.sizes.indexOf(s) < 0 && S.sizes.length < 10) S.sizes.push(s);
  var vv = window.visualViewport;
  if (vv && vv.scale > (S.zm || 1) + 0.01) S.zm = +vv.scale.toFixed(2);
}

// ---------- automatic probes ----------

function ssOK() { try { sessionStorage.setItem('hvlab.t', '1'); var ok = sessionStorage.getItem('hvlab.t') === '1'; sessionStorage.removeItem('hvlab.t'); return ok ? 1 : 0; } catch (e) { return 0; } }
function cookiePassport() {
  try {
    var m = document.cookie.match(/(?:^|; )hvlab=(\d+)/);
    var n = (m ? parseInt(m[1], 10) : 0) + 1;
    var dir = location.pathname.replace(/[^/]*$/, '');
    document.cookie = 'hvlab=' + n + '; Max-Age=31536000; Path=' + dir + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    return /(?:^|; )hvlab=\d+/.test(document.cookie) ? n : -1;
  } catch (e) { return -1; }
}
function idbPassport() {
  return new Promise(function (res) {
    var done = false;
    function fin(v) { if (!done) { done = true; res(v); } }
    try {
      var rq = indexedDB.open('hvlab', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
      rq.onerror = function () { fin(-1); };
      rq.onblocked = function () { fin(-1); };
      rq.onsuccess = function () {
        try {
          var db = rq.result, tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), g = st.get('n');
          g.onsuccess = function () {
            var n = (g.result || 0) + 1;
            st.put(n, 'n');
            tx.oncomplete = function () { db.close(); fin(n); };
          };
          g.onerror = tx.onerror = tx.onabort = function () { fin(-1); };
        } catch (e) { fin(-1); }
      };
    } catch (e) { fin(-1); }
  });
}
async function cachePassport() {
  if (!('caches' in window)) return -1;
  var c = await caches.open('hvlab');
  var key = new Request('./__passport');
  var hit = await c.match(key);
  var n = (hit ? (parseInt(await hit.text(), 10) || 0) : 0) + 1;
  await c.put(key, new Response(String(n), { headers: { 'content-type': 'text/plain' } }));
  return n;
}
async function swProbe() {
  if (!('serviceWorker' in navigator)) return 'none';
  var had = navigator.serviceWorker.controller ? 1 : 0;
  try {
    await navigator.serviceWorker.register('./sw.js');
    var reg = await withTimeout(navigator.serviceWorker.ready, 4000, null);
    if (!reg) return 'slow' + (had ? '+ctl' : '');
    await sleep(200);
    var pong = 0;
    try { var r = await fetch('./sw-ping?t=' + now(), { cache: 'no-store' }); pong = (r.ok && (await r.text()) === 'pong') ? 1 : 0; } catch (e) { pong = 0; }
    return 'act' + (pong ? '+pong' : '') + (had ? '+ctl' : '');
  } catch (e) { return 'err:' + errName(e); }
}
async function persistProbe() {
  var o = {}, st = navigator.storage;
  if (!st) return o;
  try { if (st.persisted) o.pd = (await st.persisted()) ? 1 : 0; } catch (e) { o.pd = -1; }
  try { if (st.persist) o.pg = (await withTimeout(st.persist(), 3000, false)) ? 1 : 0; } catch (e) { o.pg = -1; }
  try { if (st.estimate) { var est = await st.estimate(); o.q = [Math.round((est.usage || 0) / 1024), Math.round((est.quota || 0) / 1048576)]; } } catch (e) { o.q = -1; }
  return o;
}
async function wlProbe() {
  if (!('wakeLock' in navigator)) return 'none';
  try {
    var s = await withTimeout(navigator.wakeLock.request('screen'), 3000, 'slow');
    if (s === 'slow') return 'slow';
    await s.release();
    return 'ok';
  } catch (e) { return 'err:' + errName(e); }
}
async function fetchProbe(url) {
  var t = performance.now();
  try {
    var r = await withTimeout(fetch(url, { cache: 'no-store' }), 6000, null);
    if (!r) return [0, -1];
    if (!r.ok) return [0, r.status];
    await r.text();
    return [1, Math.round(performance.now() - t)];
  } catch (e) { return [0, 0]; }
}
function rafProbe() {
  return new Promise(function (res) {
    var n = 0, t0 = performance.now();
    function f(t) { n++; if (t - t0 < 1000) requestAnimationFrame(f); else res(Math.round(n * 1000 / (t - t0))); }
    requestAnimationFrame(f);
  });
}
async function timerProbe() {
  var late = 0;
  for (var i = 0; i < 8; i++) { var t = performance.now(); await sleep(50); late += performance.now() - t - 50; }
  return Math.round(late / 8);
}
function bench() {
  var t = performance.now(), x = 0, i;
  for (i = 0; i < 3e6; i++) x += Math.sqrt(i ^ (x & 255));
  var arr = new Array(1e5);
  for (i = 0; i < 1e5; i++) arr[i] = (i * 2654435761) % 1000003;
  arr.sort(function (a, b) { return a - b; });
  return Math.round(performance.now() - t) + (x < 0 ? 1 : 0);
}
async function probes() {
  var a = {};
  var jobs = {
    idb: idbPassport, ca: cachePassport, sw: swProbe, st: persistProbe, wl0: wlProbe,
    pg: function () { return fetchProbe('./ping.json?t=' + now()); },
    xo: function () { return fetchProbe(XO_URL); },
    raf: rafProbe, tm: timerProbe
  };
  await Promise.all(Object.keys(jobs).map(async function (k) {
    try { a[k] = await withTimeout(jobs[k](), 7000, 'timeout'); } catch (e) { a[k] = 'err:' + errName(e); }
  }));
  a.ck = cookiePassport();
  a.ss = ssOK();
  a.bn = bench();
  if ('Notification' in window) a.np = Notification.permission;
  return a;
}

// ---------- screens ----------

function show(id) {
  SECTIONS.forEach(function (s) { $('s-' + s).hidden = s !== id; });
  cur = id;
  clearTimeout(skipTimer);
  var i = STEPS.indexOf(id);
  $('hd-step').textContent = i >= 0 ? 'step ' + (i + 1) + ' of ' + STEPS.length : '';
}
function armSkip(id, ms) {
  $(id).hidden = true;
  clearTimeout(skipTimer);
  skipTimer = setTimeout(function () { $(id).hidden = false; }, ms);
}
var enter = {};
function goStep(name) {
  S.step = name;
  save();
  show(name);
  if (enter[name]) enter[name]();
}
function nextStep() {
  var i = STEPS.indexOf(cur);
  if (i >= 0 && i < STEPS.length - 1) goStep(STEPS[i + 1]);
  else showIdle();
}

// ---------- step: full screen ----------

var fsChanges = 0, lastFs = false;
function fsFn() { var de = document.documentElement; return de.requestFullscreen || de.webkitRequestFullscreen || de.webkitRequestFullScreen || null; }
function fsEnabled() { return document.fullscreenEnabled === true || document.webkitFullscreenEnabled === true; }
function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
function fsRequest() {
  var fn = fsFn();
  if (!fn) return Promise.resolve('noapi');
  try {
    var p = fn.call(document.documentElement, { navigationUI: 'hide' });
    if (p && p.then) return p.then(function () { return 'ok'; }, function (e) { return 'err:' + errName(e); });
    return Promise.resolve('ok');
  } catch (e) { return Promise.resolve('err:' + errName(e)); }
}
function onFsChange() {
  var inFs = !!fsEl();
  if (inFs === lastFs) return;
  lastFs = inFs;
  fsChanges++;
  ev(inFs ? 'FS+' : 'FS-');
  if (!inFs && cur === 'type' && S.hands.ty) S.hands.ty.fx = 1;
  noteSize();
}
enter.fs = function () {
  $('fs-h').textContent = "Tap the button. I'll try to take the whole screen.";
  $('fs-a').hidden = false; $('fs-b').hidden = true; $('fs-c').hidden = true; $('fs-p').hidden = true;
};
$('fs-go').addEventListener('click', async function () {
  var r = S.hands.fs = { api: fsFn() ? 1 : 0, en: fsEnabled() ? 1 : 0, v0: vpStr() };
  $('fs-a').hidden = true;
  r.res = await fsRequest();
  await sleep(900);
  r.in = fsEl() ? 1 : 0;
  r.chg = fsChanges;
  r.v1 = vpStr();
  save();
  if (r.in) {
    $('fs-h').textContent = "Did Safari's bars go away?";
    $('fs-b').hidden = false;
  } else {
    $('fs-h').textContent = r.res === 'noapi' ? 'This Safari has no full-screen switch.' : 'Safari said no to full screen.';
    $('fs-p').textContent = 'Noted. Moving on.';
    $('fs-p').hidden = false;
    $('fs-c').hidden = false;
  }
});
document.querySelectorAll('[data-fs]').forEach(function (b) {
  b.addEventListener('click', function () { S.hands.fs.u = b.dataset.fs; nextStep(); });
});
$('fs-next').addEventListener('click', nextStep);

// ---------- step: taps ----------

var tapDownAt = 0;
enter.taps = function () {
  S.hands.tp = { n: 0, xy: [], d: [], pt: '', ts: 0, pd: 0, sk: 0 };
  document.querySelectorAll('.dot').forEach(function (d) { d.classList.remove('hit'); });
  $('taps-count').textContent = '0 of 5';
  armSkip('taps-skip', 9000);
};
$('s-taps').addEventListener('pointerdown', function (e) {
  var r = S.hands.tp; if (!r) return;
  r.pd = 1; r.pt = e.pointerType || r.pt;
  tapDownAt = performance.now();
});
$('s-taps').addEventListener('touchstart', function () {
  var r = S.hands.tp; if (!r) return;
  r.ts = 1;
  if (!tapDownAt || performance.now() - tapDownAt > 700) tapDownAt = performance.now();
}, { passive: true });
document.querySelectorAll('.dot').forEach(function (d) {
  d.addEventListener('click', function (e) {
    var r = S.hands.tp;
    if (!r || d.classList.contains('hit')) return;
    d.classList.add('hit');
    r.n++;
    r.xy[+d.dataset.i] = [Math.round(e.clientX), Math.round(e.clientY)];
    if (tapDownAt) r.d.push(Math.round(performance.now() - tapDownAt));
    tapDownAt = 0;
    $('taps-count').textContent = r.n + ' of 5';
    if (r.n === 5) { save(); setTimeout(nextStep, 450); }
  });
});
$('taps-skip').addEventListener('click', function () { S.hands.tp.sk = 1; nextStep(); });

// ---------- step: drag ----------

var dragging = false, dragOff = 0, slideT0 = 0;
var track = $('track'), knob = $('knob');
function setKnob(x) {
  var m = track.clientWidth - knob.offsetWidth;
  x = Math.max(0, Math.min(m, x));
  knob.style.transform = 'translateX(' + x + 'px)';
  $('fill').style.width = (x + knob.offsetWidth) + 'px';
  return m > 0 ? x / m : 0;
}
enter.slide = function () {
  S.hands.sl = { ok: 0, mv: 0, cn: 0, tr: 0, ms: 0 };
  track.classList.remove('done');
  slideT0 = 0; dragging = false;
  setKnob(0);
  armSkip('slide-skip', 9000);
};
track.addEventListener('pointerdown', function (e) {
  var r = S.hands.sl; if (!r || r.ok) return;
  var kr = knob.getBoundingClientRect();
  if (e.clientX < kr.left - 14 || e.clientX > kr.right + 14) return;   // has to start on the knob
  dragging = true; r.tr++;
  if (!slideT0) slideT0 = performance.now();
  dragOff = Math.max(0, Math.min(kr.width, e.clientX - kr.left));
  try { track.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
  e.preventDefault();
});
track.addEventListener('pointermove', function (e) {
  if (!dragging) return;
  var r = S.hands.sl;
  r.mv++;
  var f = setKnob(e.clientX - track.getBoundingClientRect().left - dragOff);
  if (f >= 0.96) {
    dragging = false; r.ok = 1; r.ms = Math.round(performance.now() - slideT0);
    track.classList.add('done');
    save();
    setTimeout(nextStep, 450);
  }
});
function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  if (e.type === 'pointercancel') S.hands.sl.cn++;
  if (!S.hands.sl.ok) setKnob(0);
}
track.addEventListener('pointerup', endDrag);
track.addEventListener('pointercancel', endDrag);
$('slide-skip').addEventListener('click', function () { S.hands.sl.sk = 1; nextStep(); });

// ---------- step: scroll ----------

enter.scroll = function () {
  var r = S.hands.sc = { ok: 0, ev: 0, mx: 0, ms: 0 };
  var sc = $('scroller'), t0 = performance.now();
  var lines = ['Keep going', 'Nothing to see here', 'Still nothing', 'A calendar could live here', 'Or a chore list',
    'Row six', 'Lucky seven', 'Past the fold', 'Almost', 'Not quite', 'Warmer', 'Hot', 'One more', 'Here it comes'];
  sc.textContent = '';
  var end = document.createElement('div'), b = document.createElement('button');
  end.className = 'end'; b.className = 'big'; b.textContent = 'Made it. Tap me.';
  end.appendChild(b); sc.appendChild(end);
  function addRow(i) {
    var d = document.createElement('div');
    d.textContent = (i + 1) + '. ' + lines[i % lines.length];
    sc.insertBefore(d, end);
  }
  var i = 0;
  for (; i < lines.length; i++) addRow(i);
  for (; i < 70 && sc.scrollHeight < sc.clientHeight * 1.8; i++) addRow(i);
  sc.scrollTop = 0;
  sc.onscroll = function () { r.ev++; r.mx = Math.max(r.mx, Math.round(sc.scrollTop)); };
  b.onclick = function () { r.ok = r.mx > 20 ? 1 : 2; r.ms = Math.round(performance.now() - t0); save(); nextStep(); };
  armSkip('scroll-skip', 12000);
};
$('scroll-skip').addEventListener('click', function () { S.hands.sc.sk = 1; nextStep(); });

// ---------- step: typing ----------

var inp = $('inp'), typeT0 = 0, typeH0 = 0;
enter.type = function () {
  S.hands.ty = { f: 0, len: 0, kb: 0, it: '', n: 0, fx: 0, ms: 0, sk: 0 };
  inp.value = '';
  $('type-next').disabled = true;
  typeT0 = performance.now();
  typeH0 = window.visualViewport ? visualViewport.height : innerHeight;
};
inp.addEventListener('focus', function () { if (S.hands.ty) S.hands.ty.f = 1; });
inp.addEventListener('input', function (e) {
  var r = S.hands.ty; if (!r) return;
  r.n++; r.len = inp.value.length;
  if (!r.ms) r.ms = Math.round(performance.now() - typeT0);
  if (e.inputType && r.it.indexOf(e.inputType) < 0 && r.it.length < 60) r.it += (r.it ? ',' : '') + e.inputType;
  $('type-next').disabled = inp.value.length === 0;
});
function typeDone() { inp.blur(); save(); nextStep(); }
inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && inp.value.length) typeDone(); });
$('type-next').addEventListener('click', typeDone);
$('type-skip').addEventListener('click', function () { S.hands.ty.sk = 1; inp.blur(); nextStep(); });
function onVV() {
  if (cur === 'type' && S && S.hands.ty) {
    var d = Math.round(typeH0 - visualViewport.height);
    if (d > S.hands.ty.kb) S.hands.ty.kb = d;
  }
  noteSize();
}

// ---------- step: sound (and a quick look at inline video) ----------

var actx = null;
enter.sound = function () {
  S.hands.so = {};
  $('sound-h').textContent = 'One beep, coming up';
  $('sound-a').hidden = false; $('sound-b').hidden = true;
};
function beep() {
  var r = S.hands.so, AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { r.ac = 'none'; return; }
  try {
    if (!actx) actx = new AC();
    if (actx.state !== 'running' && actx.resume) actx.resume();
    var t = actx.currentTime + 0.05;
    [[0, 880], [0.28, 1175]].forEach(function (n) {
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = n[1];
      g.gain.setValueAtTime(0.0001, t + n[0]);
      g.gain.exponentialRampToValueAtTime(0.4, t + n[0] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n[0] + 0.24);
      o.connect(g); g.connect(actx.destination);
      o.start(t + n[0]); o.stop(t + n[0] + 0.26);
    });
    setTimeout(function () { r.ac = actx.state; save(); }, 450);
  } catch (e) { r.ac = 'err:' + errName(e); }
}
function vidCheck() {
  var r = S.hands.so, v = vidEl(), p;
  r.v = '?';
  function settle() {
    setTimeout(function () {
      var pm = v.webkitPresentationMode || '';
      r.vt = +v.currentTime.toFixed(2);
      if (v.webkitDisplayingFullscreen || (pm && pm !== 'inline')) {
        r.v = 'fs:' + pm;
        try { if (v.webkitExitFullscreen) v.webkitExitFullscreen(); } catch (e) { /* stuck in its player */ }
      } else {
        r.v = (!v.paused && v.currentTime > 0.2) ? 'ok' : 'stall';
      }
      if (!vidWant) v.pause();
      save();
    }, 1500);
  }
  try { p = v.play(); } catch (e) { r.v = 'err:' + errName(e); return; }
  if (p && p.then) p.then(settle, function (e) { r.v = 'err:' + errName(e); save(); });
  else settle();
}
function onBeep() {
  beep();
  vidCheck();
  $('sound-h').textContent = 'Did you hear it?';
  $('sound-a').hidden = true; $('sound-b').hidden = false;
}
$('beep').addEventListener('click', onBeep);
$('beep2').addEventListener('click', onBeep);
document.querySelectorAll('[data-heard]').forEach(function (b) {
  b.addEventListener('click', function () { S.hands.so.h = b.dataset.heard; nextStep(); });
});

// ---------- the hands-off run ----------

function protFor(run, el) {
  if (run.m === 'ladder') {
    var p = Math.min(2, Math.floor(el / run.pl));
    return { lock: p < 2, vid: p < 1, p: p };
  }
  return { lock: run.m !== 'none', vid: run.m === 'lockvid', p: 0 };
}
function runLive() { return !!(S && S.run && !S.run.back); }
function ev(code, extra, at) {
  if (!runLive()) return;
  var run = S.run;
  run.n[code] = (run.n[code] || 0) + 1;
  if (run.n[code] > 12 || run.ev.length >= 160) return;
  var d = Math.round(((at || now()) - run.t0) / 1000);
  run.ev.push(extra === undefined ? [code, d] : [code, d, extra]);
  save();
}

var wl = null, wlBusy = false, wlWant = false, wlTry = 0;
function lockOn() {
  wlWant = true;
  if (wl || wlBusy) return;
  if (!('wakeLock' in navigator)) { if (!S.run.n['WL?']) ev('WL?'); return; }
  wlBusy = true; wlTry = now();
  navigator.wakeLock.request('screen').then(function (s) {
    wlBusy = false; wl = s;
    ev('WL+');
    s.addEventListener('release', function () { if (wl === s) { wl = null; ev('WL-'); } });
    if (!wlWant) lockOff();
  }, function (e) { wlBusy = false; ev('WL!', errName(e)); });
}
function lockOff() {
  wlWant = false;
  if (wl) { var s = wl; wl = null; s.release().catch(function () {}); }
}

var vid = null, vidWant = false, vidTry = 0;
function vidEl() {
  if (vid) return vid;
  vid = document.createElement('video');
  vid.setAttribute('playsinline', '');
  vid.setAttribute('webkit-playsinline', '');
  vid.setAttribute('x-webkit-airplay', 'deny');
  vid.disableRemotePlayback = true;
  vid.loop = true;
  vid.preload = 'auto';
  vid.className = 'nosleep';
  vid.src = VIDEO_SRC;
  vid.addEventListener('playing', function () { if (vidWant) ev('VP+'); });
  vid.addEventListener('pause', function () { if (vidWant) ev('VP-'); });
  vid.addEventListener('error', function () { ev('VE', vid.error ? vid.error.code : 0); });
  vid.addEventListener('webkitbeginfullscreen', function () { ev('VFS'); });
  document.body.appendChild(vid);
  return vid;
}
function vidPlay() {
  vidWant = true; vidTry = now();
  var v = vidEl(), p;
  try { p = v.play(); } catch (e) { ev('V!', errName(e)); return; }
  if (p && p.catch) p.catch(function (e) { ev('V!', errName(e)); });
}
function vidStop() { vidWant = false; if (vid && !vid.paused) vid.pause(); }
function applyProt(want) {
  var t = now(), visible = document.visibilityState === 'visible';
  if (want.lock) { if (!wl && !wlBusy && visible && t - wlTry > 15000) lockOn(); else wlWant = true; }
  else if (wlWant || wl) lockOff();
  if (want.vid) { if (vidEl().paused && visible && t - vidTry > 15000) vidPlay(); else vidWant = true; }
  else if (vidWant) vidStop();
}
function ping() {
  lastPing = now();
  fetch('./ping.json?t=' + lastPing, { cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('http');
    if (runLive()) S.run.pg[0]++;
  }).catch(function () { if (runLive()) { S.run.pg[1]++; ev('PF'); } });
}

function pickMode() {
  var qm = Q.get('m');
  if (qm && MODE_NAMES[qm]) return qm;
  var r = S.run;
  if (!r || !r.back) return 'ladder';
  if (r.m !== 'ladder') return r.m;
  var v = runVerdict(compactRun(r));
  if (v.lost == null) return r.back[0] >= r.pl * 2 + 300 ? 'none' : 'lock';
  return Math.floor(v.lost / r.pl) >= 2 ? 'lock' : 'lockvid';
}
function showIdle(mode) {
  idleMode = mode || pickMode();
  S.step = 'idle';
  save();
  show('idle');
  var first = !S.run;
  $('idle-h').textContent = first ? 'Last one: leave me alone' : idleMode === 'ladder' ? 'Hands-off test, again' : 'All-day test: ' + MODE_NAMES[idleMode];
  $('idle-p').textContent = idleMode === 'ladder'
    ? "Tap Start, then hands off for 30 minutes or more. Don't close Safari. I'm checking whether the HomeView keeps this page on screen."
    : "Tap Start and leave it until tonight. Same rules: hands off, don't close Safari.";
}
function startRun() {
  var t = now();
  if (S.run) { S.runs.push(compactRun(S.run)); if (S.runs.length > 3) S.runs.shift(); }
  S.run = { m: idleMode, t0: t, pl: PHASE, beat: t, ev: [], n: {}, pg: [0, 0], ph: -1, back: null };
  ev('S');
  // These three need the tap, so they go out before anything is awaited.
  var want = protFor(S.run, 0);
  wlTry = 0; vidTry = 0;
  if (want.vid) vidPlay();
  if (want.lock) lockOn();
  if (S.hands.fs && S.hands.fs.in && !fsEl()) fsRequest();
  S.step = 'watch';
  save();
  show('watch');
  lastTouch = t; lastPing = t;
  tick();
}
$('idle-start').addEventListener('click', startRun);
$('idle-skip').addEventListener('click', showResults);

function renderWatch(t, el, want) {
  var d = new Date(t), h = d.getHours() % 12 || 12;
  $('clock').firstChild.nodeValue = h + ':' + pad(d.getMinutes());
  $('clock').lastChild.textContent = ':' + pad(d.getSeconds());
  try { $('date').textContent = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }); } catch (e) { $('date').textContent = d.toDateString(); }
  var e = Math.floor(el), hh = Math.floor(e / 3600), mmn = Math.floor(e % 3600 / 60), ss = e % 60;
  var clockEl = (hh ? hh + ':' + pad(mmn) : mmn) + ':' + pad(ss);
  $('wstat').textContent = 'Hands off ' + clockEl + ' \u00B7 ' +
    (S.run.m === 'ladder' ? 'stage ' + (want.p + 1) + ' of 3 \u00B7 ' + STAGES[want.p] : MODE_NAMES[S.run.m]);
}
function tick() {
  if (!S) return;
  var t = now(), s = sessCur();
  if (s) s.last = t;
  if (runLive()) {
    var run = S.run;
    if (lastTick && t - lastTick > 4000) ev('G', Math.round((t - lastTick) / 1000), lastTick);
    var el = (t - run.t0) / 1000, want = protFor(run, el);
    if (want.p !== run.ph) { run.ph = want.p; ev('P' + want.p); }
    applyProt(want);
    if (t - lastPing >= 120000) ping();
    if (t - run.beat >= 5000) { run.beat = t; save(); }
    if (cur === 'watch') renderWatch(t, el, want);
  } else if (t - lastSave > 20000) {
    save();
  }
  lastTick = t;
}
$('btn-back').addEventListener('click', function () { ev('B'); show('back'); });
document.querySelectorAll('[data-saw]').forEach(function (b) {
  b.addEventListener('click', function () {
    var run = S.run;
    if (!run) return showResults();
    if (!run.back) {
      var d = Math.round((now() - run.t0) / 1000);
      run.back = [d, b.dataset.saw];
      lockOff(); vidStop();
    }
    showResults();
  });
});

function compactRun(run) {
  var el = run.back ? run.back[0] : Math.round((now() - run.t0) / 1000);
  var evs = run.ev;
  if (evs.length > 46) evs = evs.slice(0, 22).concat([['~', evs.length - 44]], evs.slice(-22));
  var o = { m: run.m, t0: Math.round((run.t0 - S.first) / 1000), pl: run.pl, el: el, ev: evs, pg: run.pg };
  var over = {};
  Object.keys(run.n).forEach(function (k) { if (run.n[k] > 12) over[k] = run.n[k]; });
  if (Object.keys(over).length) o.n = over;
  if (run.back) o.bk = run.back; else o.live = 1;
  return o;
}
// Works on a compacted run, so the phone can call it on a decoded report too.
function runVerdict(r) {
  var lost = null, i, e;
  for (i = 0; i < r.ev.length; i++) {
    e = r.ev[i];
    if (e[0] === 'H' || e[0] === 'G') { lost = e[1]; break; }
    if (e[0] === 'L') { lost = e[2] != null ? e[2] : e[1]; break; }
  }
  var out = { lost: lost }, ladder = r.m === 'ladder', st;
  if (lost == null) {
    st = Math.min(2, Math.floor(r.el / r.pl));
    out.s = 'ok';
    out.text = 'stayed up the whole ' + fmtDur(r.el) +
      (ladder ? (st >= 2 ? ', even with no tricks' : ', got to stage ' + (st + 1) + ' of 3') : ' (' + MODE_NAMES[r.m] + ')');
  } else if (!ladder) {
    out.s = 'bad';
    out.text = 'lost the screen at ' + fmtDur(lost) + ' (' + MODE_NAMES[r.m] + ')';
  } else {
    st = Math.min(2, Math.floor(lost / r.pl));
    out.s = ['bad', 'warn', 'ok'][st];
    out.text = st === 2 ? 'held with the wake lock, gone at ' + fmtDur(lost) + ' once the tricks were off'
      : st === 1 ? 'held with the video trick, gone at ' + fmtDur(lost) + ' on the wake lock alone'
      : 'gone at ' + fmtDur(lost) + ' with every trick on';
  }
  if (r.bk) out.text += '. You saw ' + (SAW[r.bk[1]] || r.bk[1]);
  return out;
}

// ---------- report ----------

// Drops keys whose value is 0, '', null or empty, so in e/a/h a missing key
// always reads as zero or empty.
function squash(o) {
  if (Array.isArray(o) || !o || typeof o !== 'object') return o;
  var out = {};
  Object.keys(o).forEach(function (k) {
    var v = squash(o[k]);
    if (v === 0 || v === '' || v == null) return;
    if (Array.isArray(v) && !v.length) return;
    if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return;
    out[k] = v;
  });
  return out;
}
function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }); return b.length ? b[b.length >> 1] : 0; }
function buildReport(slim) {
  var t = now(), tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { tz = ''; }
  var env = Object.assign({}, S.env), hands = JSON.parse(JSON.stringify(S.hands));
  if (env.av === env.scr) delete env.av;
  if (env.ow === env.vp) delete env.ow;
  if (env.vv === env.vp + '@1') delete env.vv;
  if (env.sa === '0,0,0,0') delete env.sa;
  if (hands.tp && hands.tp.d) hands.tp.d = median(hands.tp.d);
  var R = {
    b: BUILD, t: Math.round(t / 1000), tz: tz, tzo: new Date().getTimezoneOffset(),
    f: Math.round(S.first / 1000), n: S.loads, vs: S.visits, k: S.kept,
    ua: navigator.userAgent, e: squash(env), sz: S.sizes,
    a: squash(S.auto), rl: S.rl.st === 'ok' ? S.rl.ms : S.rl.st, h: squash(hands),
    s: S.sess.map(function (x) { return [Math.round((x.t0 - S.first) / 1000), (x.nav || '?').charAt(0), Math.round((x.last - x.t0) / 1000), x.end || '', x.h || 0]; })
  };
  if (memOnly) R.mo = 1;
  if (S.zm) R.zm = S.zm;
  if (!slim) R.ft = S.feat;
  if (S.run) R.r = compactRun(S.run);
  if (S.runs.length && !slim) R.pr = S.runs;
  if (S.errs.length) R.er = S.errs;
  return R;
}
function summarize(R) {
  var rows = [], h = R.h || {}, a = R.a || {}, e = R.e || {};
  var fs = h.fs;
  if (!fs) rows.push(['Full screen', 'not tested', '']);
  else if (fs.res === 'noapi') rows.push(['Full screen', 'Safari has no switch for it', 'bad']);
  else if (fs.in && fs.u === 'y') rows.push(['Full screen', 'works (' + fs.v0 + ' to ' + fs.v1 + ')', 'ok']);
  else if (fs.in && fs.u === 'n') rows.push(['Full screen', 'granted, but the bars stayed', 'warn']);
  else if (fs.in) rows.push(['Full screen', 'granted', 'ok']);
  else rows.push(['Full screen', 'refused (' + fs.res + ')', 'bad']);

  var tp = h.tp, sl = h.sl, sc = h.sc;
  if (!tp) rows.push(['Touch', 'not tested', '']);
  else {
    var bits = [(tp.n || 0) + '/5 taps'];
    if (sl) bits.push(sl.ok ? 'drag works' : 'drag failed');
    if (sc) bits.push(sc.ok === 1 ? 'scroll works' : sc.ok === 2 ? 'scroll not needed' : 'scroll failed');
    rows.push(['Touch', bits.join(', '), (tp.n === 5 && (!sl || sl.ok) && (!sc || sc.ok)) ? 'ok' : (tp.n || 0) > 0 ? 'warn' : 'bad']);
  }

  var ty = h.ty;
  if (!ty) rows.push(['Typing', 'not tested', '']);
  else if ((ty.len || 0) > 0) rows.push(['Typing', 'works' + (ty.kb > 40 ? ', keyboard took ' + ty.kb + ' px' : '') + (ty.fx ? ', but it dropped out of full screen' : ''), ty.fx ? 'warn' : 'ok']);
  else rows.push(['Typing', ty.f ? 'box took focus, no text arrived' : 'nothing happened', 'bad']);

  var so = h.so;
  if (!so || !so.h) rows.push(['Sound', 'not tested', '']);
  else rows.push(['Sound', so.h === 'y' ? 'heard' : 'silent (audio state: ' + (so.ac || '?') + ')', so.h === 'y' ? 'ok' : 'bad']);

  if (R.mo) rows.push(['Memory', 'storage is blocked here', 'bad']);
  else if ((R.vs || 1) >= 2) rows.push(['Memory', 'remembers you: visit ' + R.vs + ', first seen ' + fmtWhen(R.f * 1000), 'ok']);
  else rows.push(['Memory', 'first visit. Reopen this page later to check', '']);

  var rl = R.rl, live = a.pg && a.pg[0];
  if (typeof rl === 'number') rows.push(['Refresh', 'reloads itself (' + (rl / 1000).toFixed(1) + ' s)' + (live ? ', fetches live data' : ', but the data fetch failed'), live ? 'ok' : 'warn']);
  else if (rl === 'lost') rows.push(['Refresh', 'reloads itself, but forgot everything across the reload', 'warn']);
  else if (rl === 'fail') rows.push(['Refresh', 'did not reload itself', 'bad']);
  else rows.push(['Refresh', live ? 'fetches live data. Reload not tested' : 'not tested', live ? 'ok' : '']);

  var w = a.wl0;
  if (w === 'ok') rows.push(['Wake lock', 'granted', 'ok']);
  else if (w === 'none') rows.push(['Wake lock', 'not in this Safari', 'bad']);
  else if (w) rows.push(['Wake lock', 'refused (' + w + ')', 'warn']);

  if (R.r) { var v = runVerdict(R.r); rows.push(['Stays up', (R.r.live ? 'so far: ' : '') + v.text, v.s]); }
  else rows.push(['Stays up', 'not tested yet', '']);

  if (e.vp) rows.push(['Screen', 'page ' + e.vp + ', screen ' + e.scr + ', ' + e.dpr + 'x', '']);
  return rows;
}
function renderRows(el, rows) {
  el.textContent = '';
  rows.forEach(function (r) {
    var d = document.createElement('div'), i = document.createElement('i'), b = document.createElement('b'), s = document.createElement('span');
    d.className = 'r'; if (r[2]) i.className = r[2];
    b.textContent = r[0]; s.textContent = r[1];
    d.appendChild(i); d.appendChild(b); d.appendChild(s);
    el.appendChild(d);
  });
}
function reportText(R) {
  var lines = ['HomeView Lab report, build ' + R.b + ', ' + fmtWhen(R.t * 1000) + (R.tz ? ' (' + R.tz + ')' : '')];
  summarize(R).forEach(function (r) { lines.push(r[0] + ': ' + r[1]); });
  if (R.ft) lines.push('Has: ' + featNames(R.ft));
  lines.push('RAW ' + JSON.stringify(R));
  return lines.join('\n');
}
function showResults() {
  S.step = 'results';
  save();
  renderRows($('rows'), summarize(buildReport()));
  var m = pickMode();
  $('again').textContent = !S.run ? 'Run the hands-off test' : m === 'ladder' ? 'Hands-off test again' : 'Start the all-day test';
  $('again').hidden = runLive();
  show('results');
  $('s-results').scrollTop = 0;
}
$('again').addEventListener('click', function () { showIdle(); });
var resetArmed = 0;
$('reset').addEventListener('click', function () {
  if (now() - resetArmed > 3000) {
    resetArmed = now();
    $('reset').textContent = 'Tap again to wipe';
    setTimeout(function () { $('reset').textContent = 'Start over'; }, 3000);
    return;
  }
  lockOff(); vidStop();
  S.step = 'boot'; S.hands = {}; S.run = null; S.runs = []; S.errs = [];
  S.rl = { st: 'pending', t: now() };   // the reload below doubles as the self-reload test
  save();
  location.reload();
});

function b64u(bytes) {
  var s = '', i;
  for (i = 0; i < bytes.length; i += 0x2000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  var bin = atob(s), out = new Uint8Array(bin.length), i;
  for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipe(bytes, ts) {
  var stream = new Blob([bytes]).stream().pipeThrough(ts);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function encodeReport(R) {
  var bytes = new TextEncoder().encode(JSON.stringify(R));
  if ('CompressionStream' in window) {
    try { return 'z' + b64u(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (e) { /* fall through to plain */ }
  }
  return 'j' + b64u(bytes);
}
async function decodeReport(s) {
  var bytes = unb64u(s.slice(1));
  if (s.charAt(0) === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function drawQR(text) {
  var qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  var n = qr.getModuleCount(), quiet = 3, box = $('qr-box');
  var avail = Math.min(box.clientWidth, box.clientHeight), dpr = window.devicePixelRatio || 1;
  var scale = Math.max(1, Math.floor(avail * dpr / (n + quiet * 2)));
  var size = (n + quiet * 2) * scale, c = $('qr-canvas'), g = c.getContext('2d'), r, col;
  c.width = c.height = size;
  c.style.width = c.style.height = (size / dpr) + 'px';
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  for (r = 0; r < n; r++) for (col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect((col + quiet) * scale, (r + quiet) * scale, scale, scale);
  return n;
}
async function openQR() {
  var q = $('qr'), base = location.origin + location.pathname + '#r=';
  q.classList.toggle('stack', innerWidth - innerHeight < 80);
  q.hidden = false;
  await sleep(60);
  var tries = [false, true], i;
  for (i = 0; i < tries.length; i++) {
    try {
      var payload = await encodeReport(buildReport(tries[i]));
      S.qr = [drawQR(base + payload), payload.length];
      save();
      return;
    } catch (e) { noteErr('qr:' + errName(e)); }
  }
  q.hidden = true;
  $('show-qr').textContent = 'QR failed. Photograph this list instead';
}
$('show-qr').addEventListener('click', openQR);
$('qr-close').addEventListener('click', function () { $('qr').hidden = true; });

async function reportMode() {
  show('report');
  var raw = location.hash.slice(3), R = null, text;
  try { R = await decodeReport(raw); } catch (e) { R = null; }
  if (R && typeof R === 'object') {
    renderRows($('rep-rows'), summarize(R));
    text = reportText(R);
  } else {
    $('rep-p').textContent = "I couldn't unpack this here, but Claude can. Tap Copy and paste it over.";
    text = 'HVLAB-PACKED ' + raw;
  }
  $('rep-text').value = text;
  $('copy').addEventListener('click', async function () {
    var ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch (e) {
      try { var ta = $('rep-text'); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    }
    $('copy').textContent = ok ? 'Copied. Now paste it to Claude.' : 'Select the text below and copy it';
  });
}

// ---------- boot ----------

function wire() {
  document.addEventListener('visibilitychange', function () {
    var vis = document.visibilityState === 'visible', s = sessCur();
    if (s && !vis) s.h = (s.h || 0) + 1;
    ev(vis ? 'V' : 'H');
    if (vis) tick(); else save();
  });
  window.addEventListener('pagehide', function (e) {
    var s = sessCur();
    if (s) s.end = e.persisted ? 'bf' : 'ph';
    ev('PH', e.persisted ? 1 : 0);
    save();
  });
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    var s = sessCur();
    if (s) s.end = '';
    ev('PS');
    tick();
  });
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  var lastVp = vpStr();
  window.addEventListener('resize', function () {
    noteSize();
    if (vpStr() !== lastVp) { lastVp = vpStr(); ev('RZ', lastVp); }
  });
  if (window.visualViewport) visualViewport.addEventListener('resize', onVV);
  window.addEventListener('online', function () { ev('ON'); });
  window.addEventListener('offline', function () { ev('OFF'); });
  document.addEventListener('freeze', function () { ev('FZ'); });
  document.addEventListener('resume', function () { ev('RS'); });
  document.addEventListener('pointerdown', function () {
    var t = now();
    if (runLive() && t - lastTouch > 60000) ev('T');
    lastTouch = t;
  }, true);
  setInterval(tick, 1000);
}
function looksLikeHomeView() {
  var a = Math.max(screen.width, screen.height), b = Math.min(screen.width, screen.height);
  return b > 0 && a / b < 1.45;
}
function route() {
  if (runLive()) {
    // The page was reloaded mid-run. The tap-only tricks cannot restart on
    // their own, so just carry on and let the log say what happened.
    show('watch');
    tick();
    return;
  }
  if (STEPS.indexOf(S.step) >= 0) return goStep(S.step);
  if (S.step === 'idle') return showIdle();
  if (S.step === 'results') return showResults();
  goStep('fs');
}
async function runProbes() {
  S.auto = await probes();
  // One count per store, bumped together, so they only differ if a store was wiped.
  S.pr = (S.pr || 0) + 1;
  S.kept = { ls: S.pr, idb: S.auto.idb, ck: S.auto.ck, ca: S.auto.ca };
  delete S.auto.idb; delete S.auto.ck; delete S.auto.ca;
  save();
  if (cur === 'results') showResults();
}
async function boot() {
  $('hd-build').textContent = 'build ' + BUILD;
  if (Q.get('reset')) {
    try { localStorage.removeItem(KEY); } catch (e) { memOnly = true; }
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* cosmetic */ }
  }
  S = loadState() || fresh();
  var t = now(), prev = sessCur(), nav = navType();
  if (!prev || t - prev.last > 120000) S.visits = (S.visits || 0) + 1;
  S.loads++;
  S.sess.push({ t0: t, nav: nav, last: t, end: '' });
  if (S.sess.length > 6) S.sess.shift();
  save();

  window.addEventListener('hashchange', function () { location.reload(); });
  if (location.hash.indexOf('#r=') === 0) return reportMode();

  wire();
  if (runLive()) ev('L', Math.round((S.run.beat - S.run.t0) / 1000));
  S.env = envSnap();
  S.feat = features();
  noteSize();

  if (!S.go && !looksLikeHomeView() && !runLive()) {
    $('addr').textContent = location.host + location.pathname.replace(/index\.html$/, '').replace(/\/$/, '');
    $('phone-go').addEventListener('click', function () { S.go = 1; save(); start(nav); });
    return show('phone');
  }
  start(nav);
}
async function start(nav) {
  if (runLive() || S.step !== 'boot') {   // returning visitor: no ceremony
    route();
    runProbes();
    return;
  }
  show('boot');
  // Self-reload test. A reload-type load never triggers another reload, so
  // this cannot loop even if storage forgets everything.
  if (S.rl.st === 'new') {
    if (memOnly) S.rl = { st: 'skip' };
    else if (nav === 'reload') S.rl = { st: 'lost' };
    else {
      S.rl = { st: 'pending', t: now() };
      save();
      await sleep(900);
      location.reload();
      await sleep(6000);
      S.rl = { st: 'fail' };
    }
  } else if (S.rl.st === 'pending') {
    var ms = now() - S.rl.t;
    S.rl = (nav === 'reload' || ms < 20000) ? { st: 'ok', ms: ms } : { st: 'fail', ms: ms };
  }
  save();
  await runProbes();
  route();
}

boot().catch(function (e) { noteErr('boot:' + errName(e)); try { show('fs'); enter.fs(); } catch (e2) { /* page is beyond help */ } });
})();
