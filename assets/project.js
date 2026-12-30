/* 项目页：主题 / 语言 / 移动菜单 + 交互模型（有 window.PWL_ROBOT 的页面：PinyWheellegged、Shrimp）。
 * 渐进增强：本脚本失败或被拦截时，页面仍显示静态模型与全部部件详情（见 project.css 的 .pw-js 作用域）。 */
(function () {
  'use strict';
  var root = document.documentElement;
  var I18N = window.MYUIN_I18N;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  function msg(key, zh) {
    var v = I18N && I18N.t ? I18N.t(key) : null;
    return v || zh;
  }

  /* ── 主题 ── */
  var toggle = document.querySelector('.theme-toggle');
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function currentTheme() {
    var e = root.getAttribute('data-theme');
    return e === 'dark' || e === 'light' ? e : (media.matches ? 'dark' : 'light');
  }
  function syncToggle() {
    if (!toggle) return;
    var dark = currentTheme() === 'dark';
    toggle.setAttribute('aria-pressed', String(dark));
    toggle.setAttribute('aria-label', dark ? msg('theme.toLight', '切换到浅色主题') : msg('theme.toDark', '切换到深色主题'));
  }
  if (toggle) {
    syncToggle();
    toggle.addEventListener('click', function () {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      if (!reduced.matches) {
        root.classList.add('theme-fade');
        window.setTimeout(function () { root.classList.remove('theme-fade'); }, 450);
      }
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('myuin-theme', next); } catch (e) { /* 忽略 */ }
      syncToggle();
    });
    if (media.addEventListener) media.addEventListener('change', function () { if (!root.getAttribute('data-theme')) syncToggle(); });
  }

  /* ── 语言 ── */
  var langBtns = Array.prototype.slice.call(document.querySelectorAll('.lang-btn'));
  function syncLang() {
    var cur = I18N ? I18N.current() : 'zh-CN';
    langBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === cur)); });
    syncToggle();
    syncMenuLabel();
    syncOutput();
    syncRot();
    syncPins();
    relabel();
  }
  langBtns.forEach(function (b) {
    b.addEventListener('click', function () { if (I18N) I18N.set(b.getAttribute('data-lang')); });
  });
  document.addEventListener('myuin:langchange', syncLang);

  /* ── 移动菜单 ── */
  var navToggle = document.querySelector('.nav-toggle');
  var navList = document.getElementById('nav-links');
  function syncMenuLabel() {
    if (!navToggle) return;
    var open = navToggle.getAttribute('aria-expanded') === 'true';
    navToggle.setAttribute('aria-label', open ? msg('nav.close', '关闭导航菜单') : msg('nav.open', '打开导航菜单'));
  }
  function setMenu(open, refocus) {
    if (!navToggle || !navList) return;
    navList.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    syncMenuLabel();
    if (!open && refocus) navToggle.focus();
  }
  if (navToggle && navList) {
    navToggle.addEventListener('click', function () { setMenu(navToggle.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('click', function (e) {
      if (!navList.classList.contains('is-open')) return;
      if (navList.contains(e.target) || navToggle.contains(e.target)) return;
      setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navList.classList.contains('is-open')) setMenu(false, true);
    });
    window.matchMedia('(max-width: 640px)').addEventListener('change', function (e) { if (!e.matches) setMenu(false); });
  }

  /* ── 顶栏阴影 + 进度条 ── */
  var header = document.querySelector('.site-header');
  var progress = document.createElement('span');
  progress.className = 'scroll-progress';
  progress.setAttribute('aria-hidden', 'true');
  if (header) header.appendChild(progress);
  var tick = false;
  function onScroll() {
    tick = false;
    var y = window.scrollY || 0;
    var max = Math.max(0, root.scrollHeight - window.innerHeight);
    if (header) header.classList.toggle('is-scrolled', y > 8);
    progress.style.transform = 'scaleX(' + (max > 8 ? Math.min(1, y / max) : 0).toFixed(4) + ')';
    progress.style.opacity = max > 8 && y > 2 ? '1' : '0';
  }
  window.addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  /* ── 入场淡入（IntersectionObserver；任何异常 → 全部可见） ── */
  root.classList.add('pw-js');
  var reveals = Array.prototype.slice.call(document.querySelectorAll('.pw-reveal'));
  function showAll() { reveals.forEach(function (el) { el.classList.add('is-in'); }); }
  if (reduced.matches || !('IntersectionObserver' in window)) showAll();
  else {
    try {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
      reveals.forEach(function (el) { io.observe(el); });
    } catch (e) { showAll(); }
  }

  /* ── 交互模型 ── */
  var ROBOT = window.PWL_ROBOT;                // 三维模型的机器人定义（assets/projects/<名称>/robot.js）
  var M = window.PWL_MODEL;                    // 腿长滑块和静态侧视图用的闭链位姿（只有轮腿页有）
  var svg = document.querySelector('.pw-svg');
  var panel = document.getElementById('pw-panel');
  var slider = document.getElementById('pw-length');
  var out = document.getElementById('pw-length-out');
  var details = {};
  Array.prototype.forEach.call(document.querySelectorAll('.pw-detail'), function (a) { details[a.getAttribute('data-part')] = a; });
  var parts = Array.prototype.slice.call(document.querySelectorAll('.pw-part'));
  var chips = Array.prototype.slice.call(document.querySelectorAll('.pw-chips a'));
  var pins = Array.prototype.slice.call(document.querySelectorAll('.pw-pin'));
  var active = 'overview';
  var gl = null, pins3d = [], glBox = document.querySelector('.pw-gl-box'), rotBtn = document.querySelector('.pw-rot'), pinsBtn = document.querySelector('.pw-pinsbtn');
  var pinsShown = false; // markers start hidden; not persisted
  var userPaused = false, hoverId = '';

  var NUM = (ROBOT && ROBOT.numbers) || {};      // 结构部件的编号（模型标注 / 胶囊 / 卡片一致）
  function relabel() {
    pins3d.forEach(function (b) { var id = b.getAttribute('data-part'); b.setAttribute('aria-label', (NUM[id] ? NUM[id] + ' · ' : '') + partName(id)); });
    parts.forEach(function (g) { g.setAttribute('aria-label', partName(g.getAttribute('data-part'))); });
  }

  function partName(id) {
    var a = chips.filter(function (c) { return c.getAttribute('data-part') === id; })[0];
    if (!a) return id;
    var n = a.querySelector('[data-i18n]');
    return n ? n.textContent : a.textContent;
  }

  function select(id, opts) {
    opts = opts || {};
    if (!details[id]) id = 'overview';
    if (id === active && !opts.force) return;
    active = id;
    root.setAttribute('data-pw-active', id);
    Object.keys(details).forEach(function (k) {
      var on = k === id;
      details[k].inert = !on;
      details[k].setAttribute('aria-hidden', String(!on));
      details[k].classList.toggle('is-active', on);
    });
    parts.forEach(function (g) {
      var on = g.getAttribute('data-part') === id;
      g.classList.toggle('is-active', on);
      g.setAttribute('aria-pressed', String(on));
    });
    pins.forEach(function (g) { g.classList.toggle('is-active', g.getAttribute('data-part') === id); });
    pins3d.forEach(function (b) { var on = b.getAttribute('data-part') === id; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
    if (gl) gl.setSelected(id);
    chips.forEach(function (c) {
      var on = c.getAttribute('data-part') === id;
      c.classList.toggle('is-active', on);
      if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
    });
    showGroup(/^mot-/.test(id) ? 'mot' : 'struct');   // 分组跟随当前选中的部件（在模型上点电机 → 切到「电机」）
    if (opts.focusPanel) {
      // 只移动焦点、不滚动：详情面板高度固定，切换时页面不应跳动
      try { details[id].focus({ preventScroll: true }); } catch (e) { details[id].focus(); }
    }
    if (opts.hash) {
      try { history.replaceState(null, '', id === 'overview' ? location.pathname + location.search : '#pw-d-' + id); } catch (e) { /* file:// 等 */ }
    }
  }

  /* 胶囊分组（结构 / 电机）：两组叠在同一格里（高度取较高者），切换只换胶囊、不换卡片；无脚本时两组上下都显示 */
  var groupBtns = Array.prototype.slice.call(document.querySelectorAll('.pw-chipsw-btn'));
  var groupNavs = Array.prototype.slice.call(document.querySelectorAll('.pw-chipgroups > nav'));
  function showGroup(g) {
    var box = document.querySelector('.pw-chipbox');
    if (!groupBtns.length || !box || !box.classList.contains('is-grouped')) return;
    groupBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-cg') === g)); });
    groupNavs.forEach(function (n) { var on = n.getAttribute('data-cg') === g; n.classList.toggle('is-shown', on); n.inert = !on; });
  }
  function initGroups() {
    var sw = document.querySelector('.pw-chipsw'); if (!sw || !groupBtns.length) return;
    sw.hidden = false;
    document.querySelector('.pw-chipbox').classList.add('is-grouped');
    groupBtns.forEach(function (b) { b.addEventListener('click', function () { showGroup(b.getAttribute('data-cg')); }); });
  }
  // 卡片里指向其他卡片 / 总览标签页的链接（无脚本时就是普通锚点）
  function initGoLinks() {
    panel.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[data-pw-go]'); if (!a) return;
      var id = a.getAttribute('data-pw-go'); if (!details[id]) return;
      e.preventDefault();
      var tab = a.getAttribute('data-pw-tab'), tb = tab && document.getElementById('pw-mmt-' + tab);
      if (tb) tb.click();
      select(id, { focusPanel: true, hash: true });
    });
  }
  // 总览里两张思维导图的标签页：面板叠在同一格里（高度取较高者，切换不跳动），脚本失败时两张图上下堆叠、全部可见
  function initMindmapTabs() {
    var box = document.querySelector('.pw-mmbox'); if (!box) return;
    var list = box.querySelector('[role="tablist"]');
    var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    if (!list || !tabs.length || panels.some(function (p) { return !p; })) return;
    function pick(i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j;
        t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
        panels[j].classList.toggle('is-active', on); panels[j].inert = !on;
      });
      if (focus) tabs[i].focus({ preventScroll: true });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { pick(i, false); });
      t.addEventListener('keydown', function (e) {
        var n = tabs.length, k = e.key, j = -1;
        if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % n;
        else if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i + n - 1) % n;
        else if (k === 'Home') j = 0; else if (k === 'End') j = n - 1;
        if (j < 0) return; e.preventDefault(); pick(j, true);
      });
    });
    list.hidden = false; box.classList.add('is-tabbed'); pick(0, false);
  }
  // 嵌套状态机 / 回调步骤：默认收起，点击节点展开；无脚本时保持展开
  function initMindmapExpand() {
    Array.prototype.forEach.call(document.querySelectorAll('.pw-mm-exp'), function (b) {
      var t = document.getElementById(b.getAttribute('aria-controls')); if (!t) return;
      t.hidden = true; b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', function () {
        var open = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(open)); t.hidden = !open;
      });
    });
  }
  /* 状态机图（tmp/pw_sm3.py 生成静态 SVG）：拖动节点时按同一套公式重画相连的连线和标签（data-two = 双箭头）；
     跳跃节点点击（未拖动）或 Enter / Space 展开子状态机（.is-open）。位置不保存，「重置布局」恢复初始位置。 */
  function initStateMaps() {
    Array.prototype.forEach.call(document.querySelectorAll('.pw-sm3'), function (box) {
      var svg = box.querySelector('.pw-sm3-svg'); if (!svg || !svg.getScreenCTM) return;
      var W = +svg.getAttribute('data-w'), H = +svg.getAttribute('data-h');
      var nodes = {}, edges = [], labs = {};
      Array.prototype.forEach.call(svg.querySelectorAll('.pw-sm3-n'), function (g) {
        var r = g.querySelector('rect');
        var m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.getAttribute('transform'));
        nodes[g.getAttribute('data-id')] = { el: g, x: +m[1], y: +m[2], x0: +m[1], y0: +m[2], w: +r.getAttribute('width'), h: +r.getAttribute('height'), sub: g.classList.contains('is-sub') };
      });
      var subBox = svg.querySelector('.pw-sm3-subnodes');
      var sb = subBox ? subBox.getAttribute('data-box').split(' ').map(Number) : null;
      Array.prototype.forEach.call(svg.querySelectorAll('.pw-sm3-lab'), function (l) { labs[l.getAttribute('data-for')] = l; });
      // 起点圆点：跟随它指向的节点一起移动
      Array.prototype.forEach.call(svg.querySelectorAll('.pw-sm3-dot'), function (c) {
        var id = c.getAttribute('data-node'), x = +c.getAttribute('cx'), y = +c.getAttribute('cy');
        nodes[id] = { el: c, dot: true, x: x, y: y, x0: x, y0: y, w: 12, h: 12 };
      });
      Array.prototype.forEach.call(svg.querySelectorAll('.pw-sm3-e'), function (p) {
        var e = { el: p, a: p.getAttribute('data-a'), b: p.getAttribute('data-b'), bend: +p.getAttribute('data-bend'), t: +p.getAttribute('data-t'), two: p.hasAttribute('data-two'), lab: labs[p.id] };
        edges.push(e);
        if (nodes[e.a] && nodes[e.a].dot) nodes[e.a].follow = e.b;
      });
      function border(c, n, ux, uy, gap) {
        var tx = Math.abs(ux) > 1e-9 ? (n.w / 2) / Math.abs(ux) : 1e9, ty = Math.abs(uy) > 1e-9 ? (n.h / 2) / Math.abs(uy) : 1e9;
        var t = Math.min(tx, ty) + gap; return [c[0] + ux * t, c[1] + uy * t];
      }
      function unit(dx, dy) { var L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; }
      function route(e) {
        var A = nodes[e.a], B = nodes[e.b]; if (!A || !B) return;
        var ca = [A.x, A.y], cb = [B.x, B.y], u = unit(cb[0] - ca[0], cb[1] - ca[1]);
        var m = [(ca[0] + cb[0]) / 2 - u[1] * e.bend, (ca[1] + cb[1]) / 2 + u[0] * e.bend];
        var ua = unit(m[0] - ca[0], m[1] - ca[1]), ub = unit(m[0] - cb[0], m[1] - cb[1]);
        var s = border(ca, A, ua[0], ua[1], e.two ? 3 : 2), t2 = border(cb, B, ub[0], ub[1], 3), t = e.t;
        var f = function (v) { return Math.round(v * 10) / 10; };
        e.el.setAttribute('d', 'M' + f(s[0]) + ' ' + f(s[1]) + ' Q' + f(m[0]) + ' ' + f(m[1]) + ' ' + f(t2[0]) + ' ' + f(t2[1]));
        if (e.lab) {
          var lx = (1 - t) * (1 - t) * s[0] + 2 * (1 - t) * t * m[0] + t * t * t2[0];
          var ly = (1 - t) * (1 - t) * s[1] + 2 * (1 - t) * t * m[1] + t * t * t2[1];
          e.lab.setAttribute('transform', 'translate(' + f(lx) + ' ' + f(ly) + ')');
        }
      }
      function place(id) {
        var n = nodes[id];
        if (n.dot) { n.el.setAttribute('cx', n.x); n.el.setAttribute('cy', n.y); }
        else n.el.setAttribute('transform', 'translate(' + (Math.round(n.x * 10) / 10) + ' ' + (Math.round(n.y * 10) / 10) + ')');
        edges.forEach(function (e) { if (e.a === id || e.b === id) route(e); });
      }
      function moveTo(id, x, y) {
        var n = nodes[id], lo = [n.w / 2 + 3, n.h / 2 + 3], hi = [W - n.w / 2 - 3, H - n.h / 2 - 3];
        if (n.sub && sb) { lo = [sb[0] + n.w / 2 + 3, sb[1] + n.h / 2 + 3]; hi = [sb[0] + sb[2] - n.w / 2 - 3, sb[1] + sb[3] - n.h / 2 - 3]; }
        x = Math.max(lo[0], Math.min(hi[0], x)); y = Math.max(lo[1], Math.min(hi[1], y));
        var dx = x - n.x, dy = y - n.y; n.x = x; n.y = y; place(id);
        Object.keys(nodes).forEach(function (k) {   // 起点圆点跟随
          var d = nodes[k]; if (d.dot && d.follow === id) { d.x += dx; d.y += dy; place(k); }
        });
      }
      function measure() {
        Object.keys(labs).forEach(function (k) {
          var l = labs[k], tx = l.querySelector('text'), r = l.querySelector('rect'), w;
          try { w = tx.getBBox().width; } catch (err) { w = 0; }
          if (w > 0) { r.setAttribute('width', Math.round(w + 9)); r.setAttribute('x', -Math.round(w + 9) / 2); }
        });
      }
      // 子状态机
      var exp = svg.querySelector('.pw-sm3-n[data-exp]');
      function setExpanded(open) {
        if (!exp) return;
        exp.setAttribute('aria-expanded', String(open));
        box.classList.toggle('is-open', open);
      }
      // 拖动：超过 5 px 才算拖动，否则视为点击
      Object.keys(nodes).forEach(function (id) {
        var n = nodes[id]; if (n.dot) return;
        var drag = null;
        n.el.addEventListener('pointerdown', function (ev) {
          if (ev.button !== 0) return;
          ev.preventDefault();
          try { n.el.setPointerCapture(ev.pointerId); } catch (err) { /* 忽略 */ }
          drag = { id: ev.pointerId, cx: ev.clientX, cy: ev.clientY, x: n.x, y: n.y, moved: false, k: svg.getScreenCTM().a || 1 };
          n.el.focus({ preventScroll: true });
        });
        n.el.addEventListener('pointermove', function (ev) {
          if (!drag || ev.pointerId !== drag.id) return;
          var dx = ev.clientX - drag.cx, dy = ev.clientY - drag.cy;
          if (!drag.moved && Math.hypot(dx, dy) < 5) return;
          drag.moved = true; n.el.classList.add('is-drag');
          moveTo(id, drag.x + dx / drag.k, drag.y + dy / drag.k);
        });
        function end(ev) {
          if (!drag || ev.pointerId !== drag.id) return;
          var wasClick = !drag.moved && ev.type === 'pointerup';
          drag = null; n.el.classList.remove('is-drag');
          if (wasClick && n.el === exp) setExpanded(exp.getAttribute('aria-expanded') !== 'true');
        }
        n.el.addEventListener('pointerup', end);
        n.el.addEventListener('pointercancel', end);
        n.el.addEventListener('keydown', function (ev) {
          var st = ev.shiftKey ? 2 : 10, d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[ev.key];
          if (d) { ev.preventDefault(); moveTo(id, n.x + d[0], n.y + d[1]); return; }
          if ((ev.key === 'Enter' || ev.key === ' ') && n.el === exp) { ev.preventDefault(); setExpanded(exp.getAttribute('aria-expanded') !== 'true'); }
        });
      });
      var bar = box.querySelector('.pw-sm3-bar');
      var reset = box.querySelector('.pw-sm3-reset');
      if (reset) reset.addEventListener('click', function () {
        Object.keys(nodes).forEach(function (k) { var n = nodes[k]; n.x = n.x0; n.y = n.y0; place(k); });
      });
      document.addEventListener('myuin:langchange', measure);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
      if (bar) bar.hidden = false;
      var scroller = box.querySelector('.pw-sm3-scroll');   // 窄屏下图比框宽时提示可横向滑动
      function panHint() { box.classList.toggle('is-pan', scroller.scrollWidth > scroller.clientWidth + 1); }
      window.addEventListener('resize', panHint);
      panHint();
      setExpanded(false);
      measure();
      edges.forEach(route);
    });
  }
  /* 腿部卡片的推导折叠（原生 details）：展开时卡片变高、页脚下移，上方内容和 scrollY 不变；切换零件时保持原状态。
     收起前先把面板高度钉住，之后随滚动逐步放开，避免页面变短时浏览器把 scrollY 夹回去造成跳动。 */
  function initDerivFold() {
    var fold = document.getElementById('pw-deriv-fold'); if (!fold || !panel) return;
    var tog = fold.querySelector('summary');
    function natural() {
      var h = 0; Object.keys(details).forEach(function (k) { h = Math.max(h, details[k].offsetHeight); }); return h;
    }
    function relax() {
      if (!panel.style.minHeight) return;
      var other = root.scrollHeight - panel.offsetHeight;
      var need = Math.ceil((window.scrollY || 0) + window.innerHeight - other), nat = natural();
      if (need <= nat) { panel.style.minHeight = ''; window.removeEventListener('scroll', relax); window.removeEventListener('resize', relax); }
      else if (need < panel.offsetHeight) panel.style.minHeight = need + 'px';
    }
    tog.addEventListener('click', function () {
      if (!fold.open) return;                       // 即将收起
      panel.style.minHeight = panel.offsetHeight + 'px';
      window.addEventListener('scroll', relax, { passive: true });
      window.addEventListener('resize', relax);
      requestAnimationFrame(relax);
    });
  }
  function enhanceHotspots() {
    parts.forEach(function (g) {
      var id = g.getAttribute('data-part');
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-pressed', 'false');
      g.setAttribute('focusable', 'true');
      g.setAttribute('aria-label', partName(id));
      g.addEventListener('click', function () { select(active === id ? 'overview' : id, { focusPanel: true, hash: true }); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(active === id ? 'overview' : id, { focusPanel: true, hash: true }); }
      });
    });
    pins.forEach(function (g) {
      var id = g.getAttribute('data-part');
      g.setAttribute('aria-hidden', 'true');
      g.addEventListener('click', function () { select(active === id ? 'overview' : id, { focusPanel: true, hash: true }); });
    });
    chips.forEach(function (c) {
      c.addEventListener('click', function (e) {
        e.preventDefault();
        var id = c.getAttribute('data-part');
        select(id, { focusPanel: true, hash: true });
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || active === 'overview') return;
      if (navList && navList.classList.contains('is-open')) return;
      select('overview', { hash: true });
    });
    // hover 预览：高亮对应的胶囊 / 编号 / 三维部件（只在精细指针下）
    if (window.matchMedia('(hover: hover)').matches) {
      parts.forEach(function (g) {
        var id = g.getAttribute('data-part');
        g.addEventListener('mouseenter', function () { setHover(id, true); });
        g.addEventListener('mouseleave', function () { setHover(id, false); });
      });
    }
    chips.forEach(function (c) {
      var id = c.getAttribute('data-part');
      var on = function () { markHover(id); if (gl) { gl.setHover(id); gl.poke(); } };
      var off = function () { markHover(''); if (gl) gl.setHover(''); };
      c.addEventListener('mouseenter', on); c.addEventListener('mouseleave', off);
      c.addEventListener('focus', on); c.addEventListener('blur', off);
    });
  }
  function setHover(id, on) { markHover(on ? id : ''); }
  function markHover(id) {
    hoverId = id;
    chips.forEach(function (c) { c.classList.toggle('is-hover', !!id && c.getAttribute('data-part') === id); });
    pins.concat(pins3d).forEach(function (g) { g.classList.toggle('is-hover', !!id && g.getAttribute('data-part') === id); });
  }

  /* 腿长：在已解出的闭链位姿之间线性插值，轮子始终贴地 */
  var MM = 1000;
  function lerpPose(t) {
    var poses = M.poses;
    var f = t * (poses.length - 1);
    var i = Math.min(poses.length - 2, Math.floor(f));
    var u = f - i, a = poses[i], b = poses[i + 1], P = {};
    Object.keys(a.pts).forEach(function (k) {
      P[k] = [(a.pts[k][0] + (b.pts[k][0] - a.pts[k][0]) * u) * MM, (a.pts[k][1] + (b.pts[k][1] - a.pts[k][1]) * u) * MM];
    });
    P.L = (a.L + (b.L - a.L) * u) * MM;
    return P;
  }
  function pathOf(P, names) {
    return 'M' + names.map(function (n) { return P[n][0].toFixed(1) + ' ' + P[n][1].toFixed(1); }).join(' L');
  }
  var jointEls = {};
  function setPose(t) {
    var P = lerpPose(t);
    var robot = document.getElementById('pw-robot');
    if (!robot) return;
    var r = M.wheelRadius;
    robot.setAttribute('transform', 'translate(0 ' + (M.groundY - (P.wheel[1] + r)).toFixed(1) + ')');
    Array.prototype.forEach.call(svg.querySelectorAll('[data-names]'), function (el) {
      el.setAttribute('d', pathOf(P, el.getAttribute('data-names').split(' ')));
    });
    var pend = svg.querySelector('.pw-pend');
    if (pend) pend.setAttribute('d', 'M0 0 L' + P.wheel[0].toFixed(1) + ' ' + P.wheel[1].toFixed(1));
    Array.prototype.forEach.call(svg.querySelectorAll('[id^="pw-j-"]'), function (el) {
      var n = el.id.slice(5);
      if (P[n]) { el.setAttribute('cx', P[n][0].toFixed(1)); el.setAttribute('cy', P[n][1].toFixed(1)); }
    });
    ['pw-spring-o', 'pw-spring-i'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.setAttribute('d', pathOf(P, ['s1', 's2']));
    });
    var wg = document.getElementById('pw-wheel-g');
    if (wg) wg.setAttribute('transform', 'translate(' + P.wheel[0].toFixed(1) + ' ' + P.wheel[1].toFixed(1) + ')');
    var wh = svg.querySelector('.pw-hit[data-at="wheel"]');
    if (wh) { wh.setAttribute('cx', P.wheel[0].toFixed(1)); wh.setAttribute('cy', P.wheel[1].toFixed(1)); }
    pins.forEach(function (g) {
      var expr = g.getAttribute('data-at'), x, y;
      if (expr.charAt(0) === '@') { var c = expr.slice(1).split(','); x = +c[0]; y = +c[1]; }
      else if (expr.indexOf('|') > -1) { var q = expr.split('|'); x = (P[q[0]][0] + P[q[1]][0]) / 2; y = (P[q[0]][1] + P[q[1]][1]) / 2; }
      else { x = P[expr][0]; y = P[expr][1]; }
      g.setAttribute('transform', 'translate(' + (x + +g.getAttribute('data-dx')).toFixed(1) + ' ' + (y + +g.getAttribute('data-dy')).toFixed(1) + ')');
    });
    lastL = P.L;
    if (gl) gl.setPose(t);                    // 三维模型用滑块位置在自己的关节角表里插值
    syncOutput();
  }
  var lastL = 0;
  function syncOutput() {
    var s = Math.round(lastL) + ' mm';
    if (out && lastL && out.textContent !== s) out.textContent = s;
  }
  /* 空闲时腿长自己缓慢伸缩：滑块和读数跟着三维模型走；访客一碰滑块就归访客（takeSlider） */
  var sliderIdle = false;
  function followSlide() {
    if (!sliderIdle || !gl) return;
    var v = gl.slide().toFixed(3);
    if (Math.abs(v - slider.value) < 5e-4) return;
    slider.value = v;
    lastL = lerpPose(+v).L;
    syncOutput();
  }
  function takeSlider() {
    if (!sliderIdle) return;
    sliderIdle = false;
    if (out) out.removeAttribute('aria-live');
    if (gl) gl.hold();
  }

  /* ── 三维模型（自研 WebGL）：初始化失败 / 无 WebGL / 上下文丢失 → 保留静态 SVG 侧视图 ── */
  function toggleSel(id) { select(active === id ? 'overview' : id, { focusPanel: true, hash: true }); }
  function placePins() {
    if (!gl) return;
    var anc = gl.anchors(), cam = gl.camPos();
    pins3d.forEach(function (b, i) {
      var a = anc[i];
      if (!a) { b.style.display = 'none'; return; }
      b.style.display = '';
      var pt = gl.project(a.p);
      b.style.transform = 'translate(' + pt.x.toFixed(1) + 'px,' + pt.y.toFixed(1) + 'px) translate(-50%,-50%)';
      if (a.n) {                                   // 电机标记：背向相机时淡出且不可点
        var back = (a.n[0] * (cam[0] - a.p[0]) + a.n[1] * (cam[1] - a.p[1]) + a.n[2] * (cam[2] - a.p[2])) < 0;
        if (back !== b._back) { b._back = back; b.classList.toggle('is-back', back); b.tabIndex = back ? -1 : 0; }
      }
    });
  }
  function buildPins() {
    var host = glBox.querySelector('.pw-pins3d');
    pins3d.forEach(function (b) { b.remove(); }); pins3d = [];
    gl.anchors().forEach(function (a) {
      var part = a.part, motor = !!a.motor;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pw-pin3d' + (motor ? ' pw-pin3d-m' : ''); b.setAttribute('data-part', part); b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', (NUM[part] ? NUM[part] + ' · ' : '') + partName(part));
      if (!motor) b.textContent = String(NUM[part]);
      b.addEventListener('click', function () { toggleSel(part); });
      b.addEventListener('pointerenter', function () { markHover(part); gl.setHover(part); gl.poke(); });
      b.addEventListener('pointermove', function () { gl.poke(); });
      b.addEventListener('pointerleave', function () { markHover(''); gl.setHover(''); });
      b.addEventListener('focus', function () { markHover(part); gl.setHover(part); gl.poke(); });
      b.addEventListener('blur', function () { markHover(''); gl.setHover(''); });
      host.appendChild(b); pins3d.push(b);
    });
    pins3d.forEach(function (b) { var on = b.getAttribute('data-part') === active; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
    host.hidden = !pinsShown;
    placePins();
  }
  function syncPins() {
    if (!pinsBtn) return;
    pinsBtn.hidden = !gl;
    pinsBtn.setAttribute('aria-pressed', String(pinsShown));
    var lab = pinsBtn.querySelector('[data-pw-pins-label]');
    if (lab) lab.textContent = pinsShown ? msg('pw.pins.hide', '隐藏标注') : msg('pw.pins.show', '显示标注');
    var host = glBox && glBox.querySelector('.pw-pins3d');
    if (host) host.hidden = !pinsShown;
  }
  function syncRot() {
    if (!rotBtn) return;
    var show = !!gl && !reduced.matches;
    rotBtn.hidden = !show;
    var playing = !userPaused;
    rotBtn.setAttribute('aria-pressed', String(playing));
    var lab = rotBtn.querySelector('[data-pw-rot-label]');
    if (lab) lab.textContent = playing ? msg('pw.rot.pause', '暂停旋转') : msg('pw.rot.play', '自动旋转');
  }
  function drop3D() {
    gl = null; pins3d.forEach(function (b) { b.remove(); }); pins3d = [];
    if (sliderIdle) { takeSlider(); setPose(parseFloat(slider.value)); }   // 静态侧视图接着显示当前腿长
    var ld = glBox && glBox.querySelector('.pw-gl-loading'); if (ld) ld.remove();
    if (glBox) glBox.hidden = true;
    var w = document.querySelector('.pw-svg-wrap'); if (w) w.classList.remove('pw-gl-on');
    syncRot(); syncPins();
  }
  function meshUrl() {
    var sc = document.querySelector('script[src*="/robot.js"]');   // 网格包和 robot.js 放在同一个目录
    return sc ? sc.src.replace(/robot\.js[^/]*$/, 'robot-meshes.bin') : 'robot-meshes.bin';
  }
  function init3D() {
    var canvas = glBox && glBox.querySelector('canvas');
    if (!canvas || !window.PWL_3D || !ROBOT) return;
    var wrap = document.querySelector('.pw-svg-wrap');
    glBox.hidden = false; wrap.classList.add('pw-gl-on');
    try {
      gl = window.PWL_3D.create({
        robot: ROBOT, wrap: glBox, canvas: canvas, reduced: reduced, speed: 0.11, autoRotate: !reduced.matches,
        onSelect: function (part) { if (part) toggleSel(part); else select('overview', { hash: true }); },
        onHover: function (part) { markHover(part || ''); },
        onFrame: function () { placePins(); followSlide(); },
        onLost: drop3D,
        meshUrl: meshUrl(),
        onReady: function () {
          var ld = glBox.querySelector('.pw-gl-loading'); if (ld) ld.remove();
          glBox.setAttribute('data-pw-gl', 'ready'); buildPins();
        },
        onFail: drop3D
      });
    } catch (e) { gl = null; glBox.hidden = true; wrap.classList.remove('pw-gl-on'); return; }
    var ld = document.createElement('div');
    ld.className = 'pw-gl-loading'; ld.setAttribute('role', 'status');
    ld.innerHTML = '<span class="pw-gl-spin" aria-hidden="true"></span><span data-pw-loading></span>';
    ld.lastChild.textContent = msg('pw.model.loading', '正在加载三维模型…');
    glBox.appendChild(ld);
    if (pinsBtn) pinsBtn.addEventListener('click', function () { pinsShown = !pinsShown; syncPins(); });
    if (rotBtn) rotBtn.addEventListener('click', function () { userPaused = !userPaused; if (gl) gl.setAuto(!userPaused && !reduced.matches); syncRot(); });
    var onMotion = function () { if (gl) gl.setAuto(!userPaused && !reduced.matches); syncRot(); };
    if (reduced.addEventListener) reduced.addEventListener('change', onMotion);
    if (/[?&]pwdebug/.test(location.search)) window.__pwgl = gl;      // QA hook: zoom / camera control from the console
    gl.setPose(slider ? parseFloat(slider.value) : 0.5);
    if (slider && M && ROBOT.slide) {
      sliderIdle = true;
      if (out) out.setAttribute('aria-live', 'off');                  // 自动变化的读数不逐条播报
    }
    gl.setSelected(active);
    syncRot(); syncPins();
  }

  if (ROBOT && svg && panel) {
    enhanceHotspots();
    if (slider && M) {
      var raf = 0;
      var D0 = 0.5;
      // 默认位姿 d=0 对应的滑块位置
      var ds = M.poses.map(function (p) { return p.d; });
      var total = ds[ds.length - 1] - ds[0];
      D0 = (M.defaultD - ds[0]) / total;
      slider.value = String(D0);
      slider.addEventListener('pointerdown', takeSlider);
      slider.addEventListener('input', function () {
        takeSlider();
        if (raf) return;
        raf = requestAnimationFrame(function () { raf = 0; setPose(parseFloat(slider.value)); });
      });
      setPose(D0);
    }
    init3D();
    root.classList.add('pw-ready');
    initGroups();
    initGoLinks();
    initMindmapTabs();
    initMindmapExpand();
    initStateMaps();
    initDerivFold();
    // 初始：哈希 #pw-d-xxx 直达部件，否则总览
    var m = /^#pw-d-([a-z-]+)$/.exec(location.hash);
    select(m && details[m[1]] ? m[1] : 'overview', { force: true });
  }
  syncLang();
})();
