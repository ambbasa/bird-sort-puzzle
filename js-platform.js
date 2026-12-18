// Platform adapter (LAUNCH.md L1/L4/L5/L6 + YouTube Playables SDK). One API for the game; three backends:
//  - YouTube Playables: window.ytgame with ytgame.IN_PLAYABLES_ENV === true.
//  - App-in-Toss release bundle: window.SPToss (SDK bridge, dist/js/toss-bridge.js) is present.
//  - file:// dev build / plain browser: no SDK -> localStorage + dummy fallbacks, ready synchronously.
var SP = window.SP = window.SP || {};
(function () {
  var YT = (typeof window.ytgame !== 'undefined' && window.ytgame) ? window.ytgame : null;
  var isYT = !!(YT && YT.IN_PLAYABLES_ENV);
  var T = isYT ? null : (window.SPToss || null);
  var KEYS = ['sortpuzzle.v1', 'sortpuzzle.ads.v1', 'sfx.muted', 'a11y.symbolsLarge', 'a11y.reduceMotion', 'settings.haptics', 'settings.flightSpeed', 'tip.undoMove', 'sortpuzzle.v1.bak', 'settings.v8chips'];
  var MAX_YT_SAVE_BYTES = 3 * 1024 * 1024 - 4096; // Stay strictly under YouTube Playables 3 MiB limit
  var cache = {}, prefix = '', mode = 'localStorage', isReady = false, queue = [], backFns = [], dirty = {}, flushT = 0, sdkStorage = false;
  var ytFirstFrameSent = false, ytGameReadySent = false, ytSaveTimer = 0, ytPaused = false;
  var pauseFns = [], resumeFns = [], audioFns = [];

  if (isYT && document.documentElement) document.documentElement.classList.add('yt-playables');

  function ls(k, v) { try { if (arguments.length > 1) localStorage.setItem(k, v); else return localStorage.getItem(k); } catch (e) { return null; } }
  function sup(fn) { try { return !!fn && (typeof fn.isSupported !== 'function' || fn.isSupported()); } catch (e) { return false; } }
  function timeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]); }
  function byteLen(s) {
    try { return new TextEncoder().encode(s).length; } catch (e) { return unescape(encodeURIComponent(s)).length; }
  }
  function ytSaveNow() {
    if (!isYT || !YT.game || typeof YT.game.saveData !== 'function') return Promise.resolve();
    try {
      var payloadObj = {};
      KEYS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(cache, k)) payloadObj[k] = cache[k];
      });
      // Keep non-log extra preference keys stored at runtime
      Object.keys(cache).forEach(function (k) {
        if (k === 'sortpuzzle.ads.log.v1') return;
        payloadObj[k] = cache[k];
      });
      var raw = JSON.stringify(payloadObj);
      if (byteLen(raw) > MAX_YT_SAVE_BYTES) {
        delete payloadObj['sortpuzzle.v1.bak'];
        raw = JSON.stringify(payloadObj);
      }
      if (byteLen(raw) > MAX_YT_SAVE_BYTES) {
        console.warn('[platform] yt saveData skipped: payload exceeds 3 MiB limit');
        return Promise.resolve();
      }
      return Promise.resolve(YT.game.saveData(raw)).catch(function (e) {
        console.warn('[platform] yt saveData failed', e);
      });
    } catch (e) {
      console.warn('[platform] yt saveData threw', e);
      return Promise.resolve();
    }
  }
  function scheduleYtSave() {
    if (!isYT) return;
    clearTimeout(ytSaveTimer);
    ytSaveTimer = setTimeout(function () { ytSaveNow(); }, 250);
  }
  function firstFrameReady() {
    if (!isYT || ytFirstFrameSent) return;
    ytFirstFrameSent = true;
    try {
      if (YT.game && typeof YT.game.firstFrameReady === 'function') YT.game.firstFrameReady();
    } catch (e) { console.warn('[platform] yt firstFrameReady', e); }
  }
  function gameReady() {
    if (!isYT || ytGameReadySent) return;
    firstFrameReady();
    ytGameReadySent = true;
    try {
      if (YT.game && typeof YT.game.gameReady === 'function') YT.game.gameReady();
    } catch (e) { console.warn('[platform] yt gameReady', e); }
  }
  function sendScore(score) {
    if (!isYT || !YT.engagement || typeof YT.engagement.sendScore !== 'function') return;
    var val = Math.floor(Number(score));
    if (!isFinite(val) || val < 0) return;
    try {
      Promise.resolve(YT.engagement.sendScore({ value: val })).catch(function (e) {
        console.warn('[platform] yt sendScore failed', e);
      });
    } catch (e) { console.warn('[platform] yt sendScore threw', e); }
  }
  function isAudioEnabled() {
    if (!isYT || !YT.system || typeof YT.system.isAudioEnabled !== 'function') return true;
    try { return YT.system.isAudioEnabled() !== false; } catch (e) { return true; }
  }
  function getLanguage() {
    if (isYT && YT.system && typeof YT.system.getLanguage === 'function') {
      try {
        var lang = String(YT.system.getLanguage() || '').toLowerCase();
        if (lang && lang.indexOf('ko') !== 0) return 'en';
        return 'ko';
      } catch (e) { return 'en'; }
    }
    return 'ko';
  }
  function emitPause() {
    ytPaused = true;
    if (isYT) { clearTimeout(ytSaveTimer); ytSaveNow(); }
    pauseFns.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }
  function emitResume() {
    ytPaused = false;
    resumeFns.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }
  function emitAudio(enabled) {
    var on = enabled !== false;
    audioFns.forEach(function (fn) { try { fn(on); } catch (e) { console.error(e); } });
  }

  // Sync reads from an in-memory cache preloaded in ready(); writes go to cache + localStorage at once, SDK Storage debounced.
  var store = {
    get: function (k) { return Object.prototype.hasOwnProperty.call(cache, k) ? cache[k] : null; },
    set: function (k, v) {
      v = String(v); cache[k] = v; ls(prefix + k, v);
      if (isYT) { scheduleYtSave(); return; }
      if (sdkStorage) { dirty[k] = 1; clearTimeout(flushT); flushT = setTimeout(flush, 300); }
    }
  };
  function flush() {
    var ks = Object.keys(dirty); dirty = {};
    ks.forEach(function (k) { try { Promise.resolve(T.Storage.setItem(prefix + k, cache[k])).catch(function () {}); } catch (e) {} });
  }
  function finish() {
    isReady = true; var q = queue; queue = [];
    q.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }
  function loadLocal() { KEYS.forEach(function (k) { var v = ls(prefix + k); if (v === null && prefix) v = ls(k); if (v !== null) cache[k] = v; }); }
  function initYT() {
    mode = 'yt-playables';
    loadLocal(); // baseline fallback for any keys not present in cloud data
    firstFrameReady();
    if (YT.system) {
      try { if (typeof YT.system.onAudioEnabledChange === 'function') YT.system.onAudioEnabledChange(emitAudio); } catch (e) { console.warn('[platform] yt onAudioEnabledChange', e); }
      try { if (typeof YT.system.onPause === 'function') YT.system.onPause(emitPause); } catch (e) { console.warn('[platform] yt onPause', e); }
      try { if (typeof YT.system.onResume === 'function') YT.system.onResume(emitResume); } catch (e) { console.warn('[platform] yt onResume', e); }
    }
    var loadP = (YT.game && typeof YT.game.loadData === 'function')
      ? timeout(Promise.resolve(YT.game.loadData()), 3000)
      : Promise.resolve('');
    loadP.then(function (raw) {
      if (raw && typeof raw === 'string' && raw.trim()) {
        try {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.keys(parsed).forEach(function (k) {
              if (parsed[k] !== null && parsed[k] !== undefined) cache[k] = String(parsed[k]);
            });
          }
        } catch (e) {
          console.warn('[platform] yt loadData JSON parse failed', e);
        }
      }
    }).catch(function (e) {
      console.warn('[platform] yt loadData failed', e);
    }).then(finish);
  }
  function init() {
    if (isYT) return initYT();
    if (!T) { loadLocal(); return finish(); } // dev / file:// / GitHub Pages : synchronous
    var keyP = sup(T.User && T.User.getAnonymousKey) ? timeout(T.User.getAnonymousKey(), 2500) : Promise.reject(new Error('unsupported'));
    keyP.then(function (r) {
      if (!r || r.type !== 'HASH' || !r.hash) throw new Error('no key');
      prefix = 'u:' + r.hash + ':'; mode = 'toss-user-key';
      sdkStorage = !!(T.Storage && T.Storage.getItem);
      if (!sdkStorage) return loadLocal();
      return Promise.all(KEYS.map(function (k) { return timeout(T.Storage.getItem(prefix + k), 2500).catch(function () { return null; }); }))
        .then(function (vals) { KEYS.forEach(function (k, i) { var v = vals[i]; if (v === null || v === undefined) v = ls(prefix + k); if (v === null) v = ls(k); if (v !== null) cache[k] = v; }); mode = 'toss-storage+user-key'; });
    }).catch(function (e) { prefix = ''; mode = 'localStorage(fallback:' + (e && e.message) + ')'; loadLocal(); })
      .then(finish);
  }
  // L6: safe area -> CSS vars (--sa-top/--sa-bottom); fallback is env(safe-area-inset-*) in CSS
  function applyInsets(i) { if (!i) return; var s = document.documentElement.style; ['top', 'bottom', 'left', 'right'].forEach(function (k) { if (typeof i[k] === 'number') s.setProperty('--sa-' + k, i[k] + 'px'); }); }
  if (T && T.SafeArea) {
    try { applyInsets(T.SafeArea.get()); } catch (e) {}
    try { T.SafeArea.subscribe({ onEvent: applyInsets, onError: function () {} }); } catch (e) {}
  }
  if (T && T.Screen && sup(T.Screen.setOrientation)) T.Screen.setOrientation({ type: 'portrait' }).catch(function () {});
  // L4: system back -> game handler (SDK graniteEvent backEvent; dev: Escape key)
  function back() { for (var i = backFns.length - 1; i >= 0; i--) if (backFns[i]() !== false) return; }
  if (T && T.graniteEvent) { try { T.graniteEvent.addEventListener('backEvent', { onEvent: back, onError: function (e) { console.warn('[platform] backEvent', e); } }); } catch (e) {} }
  else window.addEventListener('keydown', function (e) { if (e.key === 'Escape') back(); });
  // 2026-10-27: Toss native haptics (iOS has no navigator.vibrate). SDK Device.triggerHaptic (3.x), legacy generateHapticFeedback as fallback.
  var HAPTIC_TYPE = { invalid: 'error', complete: 'tickMedium', combo: 'success', clear: 'confetti', toggle: 'tap' };
  function hapticFn() {
    if (!T) return null;
    if (T.Device && typeof T.Device.triggerHaptic === 'function') return T.Device.triggerHaptic;
    if (typeof T.generateHapticFeedback === 'function') return T.generateHapticFeedback;
    return null;
  }
  function haptic(ev) {
    var fn = hapticFn(), type = HAPTIC_TYPE[ev];
    if (!fn || !type) return false;
    try { var r = fn({ type: type }); if (r && r.catch) r.catch(function () {}); SP.platform._haptics.push(type); return true; } catch (e) { return false; }
  }
  SP.store = store;
  SP.platform = {
    isToss: !!T, isYT: isYT, sdk: T, yt: isYT ? YT : null,
    whenReady: function (fn) { if (isReady) fn(); else queue.push(fn); },
    storageMode: function () { return mode; },
    onBack: function (fn) { backFns.push(fn); },
    back: back, // QA hook: simulate a system back press
    onPause: function (fn) { pauseFns.push(fn); },
    onResume: function (fn) { resumeFns.push(fn); },
    isPaused: function () { return ytPaused; },
    isAudioEnabled: isAudioEnabled,
    onAudioEnabledChange: function (fn) { audioFns.push(fn); },
    firstFrameReady: firstFrameReady,
    gameReady: gameReady,
    sendScore: sendScore,
    getLanguage: getLanguage,
    haptic: haptic, _haptics: [],
    close: function () {
      if (isYT) { emitPause(); return Promise.resolve(); }
      if (T && T.Screen) return T.Screen.close().catch(function (e) { console.warn('[platform] close', e); });
      console.log('[platform] close requested (dev build: no host to close)'); SP.platform._closed = true; return Promise.resolve();
    }
  };
  init();
})();
