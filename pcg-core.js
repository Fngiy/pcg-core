// ==PCG Core Library==
// @name         PokeCatch 共享核心库 (PCG_CORE)
// @version      1.0.0
// @description  为 PokeCatch 系列油猴插件提供统一的存档监听、确定性哈希、切页监听、顶栏按钮管理与面板拖拽能力。
// ==/UserScript==

(function (W) {
  'use strict';
  if (W.PCG_CORE && W.PCG_CORE.VERSION === '1.0.0') return;

  var doc = W.document || document;
  var SAVE_KEY = 'gachamon-save-v1';

  /* ==========================================================================
   * 1. 确定性哈希（与游戏 fixedRoll 逐位一致）
   * ======================================================================== */
  var SEEDS = [24348, 41597, 15337, 49222];
  function hash(text) {
    var a = 1779033703 ^ ((SEEDS[0] << 16) | SEEDS[1]);
    var b = 3144134277 ^ ((SEEDS[2] << 16) | SEEDS[3]);
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)) / 9007199254740992;
  }

  function seedOf(save) {
    var t = save && save.trainer;
    if (!t) return ':';
    return String(t.since == null ? '' : t.since) + ':' + String(t.id == null ? '' : t.id);
  }

  function fixedRoll(saveOrSeed, domain, index, slot) {
    var seed = typeof saveOrSeed === 'string' ? saveOrSeed : seedOf(saveOrSeed);
    return hash(seed + '|' + domain + '|' + index + '|' + (slot || 0));
  }

  /* ==========================================================================
   * 2. 统一只读存档中心（全局单次 JSON.parse + 订阅分发）
   * ======================================================================== */
  var saveState = {
    raw: '',
    obj: null,
    at: 0,
    subs: []
  };

  function parseSaveRaw(raw) {
    if (!raw) return null;
    var t = String(raw).trim();
    try {
      var a = JSON.parse(t);
      if (typeof a === 'string') a = JSON.parse(a);
      if (a && typeof a === 'object') {
        a = a.state || a.data || a;
        if (a && typeof a === 'object') return a;
      }
    } catch (e) {}
    var end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (end > 0 && end < t.length - 1) {
      try { return JSON.parse(t.slice(0, end + 1)); } catch (e2) {}
    }
    return null;
  }

  function pollSave(force) {
    var raw = '';
    try { raw = (W.localStorage && W.localStorage.getItem(SAVE_KEY)) || ''; } catch (e) { return saveState.obj; }
    if (!force && raw === saveState.raw) return saveState.obj;
    var changed = raw !== saveState.raw;
    saveState.raw = raw;
    saveState.obj = raw ? parseSaveRaw(raw) : null;
    saveState.at = Date.now();
    if (changed) {
      for (var i = 0; i < saveState.subs.length; i++) {
        try { saveState.subs[i](saveState.obj, saveState.raw); } catch (e2) {}
      }
    }
    return saveState.obj;
  }

  function getSave(force) {
    if (force || !saveState.at || Date.now() - saveState.at > 400) return pollSave(!!force);
    return saveState.obj;
  }

  function onSaveChange(fn) {
    if (typeof fn !== 'function') return function () {};
    saveState.subs.push(fn);
    return function () {
      var idx = saveState.subs.indexOf(fn);
      if (idx >= 0) saveState.subs.splice(idx, 1);
    };
  }

  setInterval(function () {
    if (!doc.hidden) pollSave(false);
  }, 500);
  W.addEventListener('storage', function (e) {
    if (e && e.key === SAVE_KEY) pollSave(true);
  });

  /* ==========================================================================
   * 3. 切页监听（MutationObserver 替代高频 120ms 轮询）
   * ======================================================================== */
  var screenState = { last: '', subs: [], observing: false };

  function currentScreenId() {
    var el = doc.querySelector('.screen.active');
    return el ? (el.id || 'x') : 'none';
  }

  function checkScreen() {
    var id = currentScreenId();
    if (id === screenState.last) return;
    screenState.last = id;
    for (var i = 0; i < screenState.subs.length; i++) {
      try { screenState.subs[i](id); } catch (e) {}
    }
  }

  function ensureScreenObserver() {
    if (screenState.observing) return;
    screenState.observing = true;
    screenState.last = currentScreenId();
    try {
      var mo = new MutationObserver(function () { checkScreen(); });
      var startObserve = function () {
        if (!doc.body) return;
        mo.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
        checkScreen();
      };
      if (doc.body) startObserve();
      else doc.addEventListener('DOMContentLoaded', startObserve, { once: true });
    } catch (e) {
      setInterval(checkScreen, 250);
    }
  }

  function onScreenChange(fn) {
    ensureScreenObserver();
    if (typeof fn !== 'function') return function () {};
    screenState.subs.push(fn);
    return function () {
      var idx = screenState.subs.indexOf(fn);
      if (idx >= 0) screenState.subs.splice(idx, 1);
    };
  }

  /* ==========================================================================
   * 4. 顶栏统一按钮容器（#pcg-fabbox）
   * ======================================================================== */
  var FAB_ORD = ['pcg-fab-raid', 'pcg-fab-nursery', 'pcg-fab-under', 'pcg-fab-wild', 'pcg-fab-casino', 'pcg-mega-fab'];
  var FAB_CSS = [
    '.pcg-fab{height:38px;padding:0 12px 0 8px;display:inline-flex;align-items:center;gap:6px;border-radius:10px;',
    'border:1px solid rgba(172,138,234,.55);color:#f2ebff;background:linear-gradient(180deg,#3c2b60,#231a39);',
    'box-shadow:0 4px 14px rgba(56,18,108,.4),inset 0 1px 0 rgba(255,255,255,.13);',
    'font:700 12px/1 system-ui,"Segoe UI",sans-serif;cursor:pointer;transition:all .15s}',
    '.pcg-fab:hover{background:linear-gradient(180deg,#513a80,#2e2049);border-color:rgba(206,178,255,.9);transform:translateY(-1px)}',
    '.pcg-fab.on{background:linear-gradient(180deg,#5f4196,#3a2762);border-color:rgba(255,138,77,.85);color:#ffe6d6}',
    '@media (max-width:700px){.pcg-fab{height:34px;padding:0 8px;font-size:11px}}'
  ].join('');

  var fabRegistry = {};

  function ensureFabBox() {
    var acts = doc.querySelector('#topbar .tb-acts') || doc.querySelector('.tb-acts');
    if (!acts) return null;
    if (!doc.getElementById('pcg-core-fabcss')) {
      var st = doc.createElement('style');
      st.id = 'pcg-core-fabcss';
      st.textContent = FAB_CSS;
      (doc.head || doc.documentElement).appendChild(st);
    }
    var box = acts.querySelector('#pcg-fabbox');
    if (!box) {
      box = doc.createElement('span');
      box.id = 'pcg-fabbox';
      box.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-right:6px';
      var anchor = acts.querySelector('#tb-online');
      acts.insertBefore(box, anchor || acts.firstChild);
    }
    return box;
  }

  function syncFabs() {
    var box = ensureFabBox();
    if (!box) return;
    Object.keys(fabRegistry).forEach(function (id) {
      var item = fabRegistry[id];
      var btn = doc.getElementById(id);
      if (!btn) {
        btn = doc.createElement('button');
        btn.id = id;
        btn.type = 'button';
        btn.className = 'pcg-fab';
        btn.title = item.title || item.label;
        btn.innerHTML = item.html || ('<b>' + item.label + '</b>');
        btn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          try { item.onClick(); } catch (e) {}
          syncFabs();
        });
        box.appendChild(btn);
      }
      var active = !!(item.isActive && item.isActive());
      var visible = item.isVisible ? !!item.isVisible() : true;
      btn.classList.toggle('on', active);
      btn.style.display = visible ? 'inline-flex' : 'none';
    });
    Array.prototype.slice.call(box.children).sort(function (a, b) {
      var ia = FAB_ORD.indexOf(a.id), ib = FAB_ORD.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).forEach(function (el) { box.appendChild(el); });
  }

  function registerFab(opt) {
    if (!opt || !opt.id) return;
    fabRegistry[opt.id] = opt;
    syncFabs();
  }

  onScreenChange(syncFabs);

  /* ==========================================================================
   * 5. 面板拖拽与边界钳制工具
   * ======================================================================== */
  function clampPos(x, y, w, h) {
    var vw = W.innerWidth || 1280, vh = W.innerHeight || 800;
    return {
      x: Math.round(Math.max(2, Math.min(x, Math.max(2, vw - Math.min(w || 320, vw) - 2)))),
      y: Math.round(Math.max(2, Math.min(y, Math.max(2, vh - Math.min(h || 40, 48)))))
    };
  }

  function bindDrag(host, handle, onEnd) {
    if (!host || !handle) return;
    var drag = null;
    handle.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || (ev.target && ev.target.closest && ev.target.closest('button,.ico,[data-act]'))) return;
      var r = host.getBoundingClientRect();
      drag = { dx: ev.clientX - r.left, dy: ev.clientY - r.top, w: r.width, h: r.height };
      try { handle.setPointerCapture(ev.pointerId); } catch (e) {}
      ev.preventDefault();
    });
    handle.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var p = clampPos(ev.clientX - drag.dx, ev.clientY - drag.dy, drag.w, drag.h);
      host.style.left = p.x + 'px';
      host.style.top = p.y + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    });
    function finish() {
      if (!drag) return;
      drag = null;
      var r = host.getBoundingClientRect();
      if (typeof onEnd === 'function') onEnd({ x: Math.round(r.left), y: Math.round(r.top) });
    }
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  }

  /* ==========================================================================
   * 6. 跨插件能力注册表
   * ======================================================================== */
  var plugins = {};
  function registerPlugin(name, version, api) {
    plugins[name] = { name: name, version: version, api: api, at: Date.now() };
  }
  function getPlugin(name) {
    return plugins[name] ? plugins[name].api : null;
  }

  W.PCG_CORE = {
    VERSION: '1.0.0',
    hash: hash,
    seedOf: seedOf,
    fixedRoll: fixedRoll,
    save: { get: getSave, poll: pollSave, onChange: onSaveChange },
    screen: { current: currentScreenId, onChange: onScreenChange },
    fab: { register: registerFab, sync: syncFabs },
    ui: { clampPos: clampPos, bindDrag: bindDrag },
    plugin: { register: registerPlugin, get: getPlugin, list: function () { return Object.keys(plugins); } }
  };
})(typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);
