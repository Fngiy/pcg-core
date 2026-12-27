// ==PCG Core Library==
// @name         PokeCatch 共享核心库 (PCG_CORE)
// @version      1.4.1
// @description  为 PokeCatch 系列油猴插件提供统一的存档监听、确定性哈希、切页监听、顶栏按钮管理与面板拖拽能力。
// ==/UserScript==

(function (W) {
  'use strict';
  if (W.PCG_CORE && W.PCG_CORE.VERSION === '1.4.1') return;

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

  function decodeMzMons(save) {
    if (!save || typeof save !== 'object') return save;
    if (Array.isArray(save.mons) || !save.mz || !Array.isArray(save.mz.m)) return save;
    var regs = Array.isArray(save.mz.r) ? save.mz.r : [];
    save.mons = save.mz.m.map(function (row) {
      if (!Array.isArray(row)) return row;
      var extra = (row[7] && typeof row[7] === 'object') ? row[7] : null;
      var mon = extra ? Object.assign({}, extra) : {};
      mon.uid = row[0];
      mon.id = row[1];
      mon.level = row[2];
      mon.xp = row[3];
      mon.shiny = !!(extra && extra.shiny);
      if (row[4] != null && regs[row[4]] !== undefined && mon.reg === undefined) mon.reg = regs[row[4]];
      if (row[6] != null && mon.caughtAt === undefined) mon.caughtAt = row[6];
      return mon;
    });
    return save;
  }

  function parseSaveRaw(raw) {
    if (!raw) return null;
    var t = String(raw).trim();
    try {
      var a = JSON.parse(t);
      if (typeof a === 'string') a = JSON.parse(a);
      if (a && typeof a === 'object') {
        a = a.state || a.data || a;
        if (a && typeof a === 'object') return decodeMzMons(a);
      }
    } catch (e) {}
    var end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (end > 0 && end < t.length - 1) {
      try { return decodeMzMons(JSON.parse(t.slice(0, end + 1))); } catch (e2) {}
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
    'border:1px solid rgba(148,163,184,.35);color:#e6edf3;background:linear-gradient(180deg,#222834,#161a22);',
    'box-shadow:0 4px 14px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.08);',
    'font:700 12px/1 system-ui,"Segoe UI",sans-serif;cursor:pointer;transition:all .15s}',
    '.pcg-fab:hover{background:linear-gradient(180deg,#293242,#1b212c);border-color:rgba(56,189,248,.75);color:#7dd3fc;transform:translateY(-1px)}',
    '.pcg-fab.on{background:linear-gradient(180deg,#332a1a,#1f1a12);border-color:rgba(245,185,66,.85);color:#fde68a;box-shadow:0 0 0 2px rgba(245,185,66,.18),0 4px 14px rgba(0,0,0,.45)}',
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

  /* ==========================================================================
   * 7. 统一主题样式：方案一 岩板石炭 + 琥珀 / 天蓝 (Slate Charcoal + Amber & Sky)
   * ======================================================================== */
  var THEME_CSS = [
    ':host{--pcg-bg:#15181e;--pcg-bg-card:#1b2029;--pcg-bg-hd:#1e232c;--pcg-border:rgba(148,163,184,.20);',
    '--pcg-text:#e6edf3;--pcg-sub:#8b96a8;--pcg-accent:#f5b942;--pcg-brand:#38bdf8;',
    '--pcg-ok:#4ade80;--pcg-warn:#fb923c;--pcg-bad:#f87171}',
    '.pnl,.pnl.light,#pcga-panel,.host,.pcgbt{background:linear-gradient(180deg,#1b2029,#13161c 72%)!important;',
    'color:#e6edf3!important;border:1px solid rgba(148,163,184,.24)!important;',
    'box-shadow:0 16px 42px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.04)!important;border-radius:12px!important}',
    '.pnl .hd,.pnl.light .hd,#pcga-panel .hd,.host .hd,.pcgbt .hd{',
    'background:linear-gradient(90deg,rgba(245,185,66,.15),rgba(30,35,44,.94) 65%,#1e232c)!important;',
    'border-bottom:1.5px solid rgba(245,185,66,.45)!important;box-shadow:none!important}',
    '.pnl .hd b,.pnl.light .hd b,#pcga-panel .hd b,.host .hd b,.pcgbt .hd b{color:#fde68a!important}',
    '.pnl .hd small,.host .hd small,.pcgbt .hd .st{color:#8b96a8!important}',
    '.pnl .hd .ico,.pnl .hd button,#pcga-panel .hd button,.host .hd button,.pcgbt .hd .mb{color:#7dd3fc!important}',
    '.pnl .hd .ico:hover,.pnl .hd button:hover,#pcga-panel .hd button:hover,.host .hd button:hover{',
    'background:rgba(56,189,248,.18)!important;color:#f5b942!important}',
    '.pnl .card,.pnl .sec,.pnl .run,#pcga-panel .sec,#pcga-panel .card,.host .adv,.host .ovc,.host .mcard{',
    'background:#1b2029!important;border:1px solid rgba(148,163,184,.18)!important}',
    '.host .ovc.me,.host .mcard.me{border-color:rgba(245,185,66,.65)!important;background:rgba(245,185,66,.12)!important}',
    '.pnl .row,.pnl .line,.pnl .crow,.pnl .gmeta,.host .row,.host .wrow,.pcgbt .r{',
    'color:#e6edf3!important;border-bottom-color:rgba(148,163,184,.14)!important}',
    '.pnl .row>span,.pnl .line span,.pnl .note,.pnl .hint,.pnl .sub,.pnl .ft,#pcga-panel small,#pcga-panel .muted,.host .note,.pcgbt .line i{',
    'color:#8b96a8!important}',
    '.pnl .cell{background:rgba(148,163,184,.08)!important;border:1px solid rgba(148,163,184,.18)!important}',
    '.pnl .cell b,.pcgbt .now b,.pcgbt .pill b{color:#f5b942!important}',
    '.pnl .gold,.pnl .cell b.gold,#pcga-panel .gold,.host .ovt b,.host .whd,.host .advh{color:#f5b942!important}',
    '.pnl .tabs{background:#101318!important}',
    '.pnl .tab{color:#8b96a8!important}',
    '.pnl .tab.on{background:#242c3a!important;color:#7dd3fc!important;border:1px solid rgba(56,189,248,.48)!important}',
    '.pnl .chip,.pnl .badge,.pnl .tag{background:rgba(56,189,248,.10)!important;border:1px solid rgba(56,189,248,.26)!important;color:#e6edf3!important}',
    '.pnl .chip.on,.pnl .tag.gold,.pnl .badge.gold{background:rgba(245,185,66,.16)!important;border-color:rgba(245,185,66,.50)!important;color:#f5b942!important}',
    '.pnl .tag.ok,.pnl .chip.ok,.pnl .badge.ok{background:rgba(74,222,128,.14)!important;border-color:rgba(74,222,128,.38)!important;color:#4ade80!important}',
    '.pnl .tag.warn,.pnl .chip.warn,.pnl .badge.warn{background:rgba(251,146,60,.15)!important;border-color:rgba(251,146,60,.40)!important;color:#fb923c!important}',
    '.pnl .tag.bad,.pnl .chip.bad,.pnl .badge.bad{background:rgba(248,113,113,.15)!important;border-color:rgba(248,113,113,.40)!important;color:#f87171!important}',
    '.pnl .bar i{background:linear-gradient(90deg,#38bdf8,#f5b942)!important}',
    '.pcgr-chip{background:linear-gradient(180deg,#222731,#15181e)!important;border:1px solid rgba(56,189,248,.40)!important;color:#e6edf3!important}',
    '.pcgr-chip.hot{border-color:#f5b942!important;color:#fde68a!important}',
    '.pcgr-chip.live{border-color:#f87171!important;color:#fecaca!important}',
    '.pcgr-tip{background:rgba(21,24,30,.98)!important;border:1px solid rgba(56,189,248,.35)!important;color:#e6edf3!important}',
    '.pcgr-tip b{color:#fde68a!important}',
    '.pcgr-tip .row em{color:#4ade80!important}',
    '.pcgr-tip .row em.off{color:#f87171!important}',
    '#pcga-btn{background:linear-gradient(180deg,#252c38,#161a22)!important;border:1px solid rgba(245,185,66,.55)!important;color:#fde68a!important}',
    '#pcga-btn.on{border-color:#4ade80!important;box-shadow:0 0 0 2px rgba(74,222,128,.25),0 4px 16px rgba(0,0,0,.5)!important}',
    '::-webkit-scrollbar{width:7px;height:7px}',
    '::-webkit-scrollbar-thumb{background:rgba(148,163,184,.32)!important;border-radius:8px}',
    '::-webkit-scrollbar-track{background:rgba(255,255,255,.03)!important}'
  ].join('');

  var topZ = 2147482600;
  function bringToFront(el) {
    if (!el || !el.style) return;
    if (topZ >= 2147483500) topZ = 2147482600;
    el.style.zIndex = String(++topZ);
  }
  function registerPanel(el) {
    if (!el || el._pcgZBound) return;
    el._pcgZBound = 1;
    bringToFront(el);
    try {
      el.addEventListener('pointerdown', function () { bringToFront(el); }, true);
    } catch (e) {}
  }

  W.PCG_CORE = {
    VERSION: '1.4.1',
    hash: hash,
    seedOf: seedOf,
    fixedRoll: fixedRoll,
    save: { get: getSave, poll: pollSave, onChange: onSaveChange },
    screen: { current: currentScreenId, onChange: onScreenChange },
    fab: { register: registerFab, sync: syncFabs },
    ui: { clampPos: clampPos, bindDrag: bindDrag, bringToFront: bringToFront, registerPanel: registerPanel },
    plugin: { register: registerPlugin, get: getPlugin, list: function () { return Object.keys(plugins); } },
    theme: { name: 'slate-amber-sky', css: THEME_CSS }
  };
})(typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);