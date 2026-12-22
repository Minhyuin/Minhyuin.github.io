/* PinyCore 项目页：卡通架构图 + 下方说明区。
 * 主题 / 语言 / 菜单 / 入场动画由 project.js 负责（它在没有三维模型的页面上只做这些），本脚本只管图和说明卡：
 * - 点方框 → 下方换成对应的说明卡；点框里的模块 → 同时切到卡里对应的模块标签。
 * - 说明卡叠在同一个网格单元里（project.css 的 .pw-ready .pw-panel），卡里的模块说明也叠在同一格（.pw-mmbox.is-tabbed），
 *   高度恒为最高的一张，切换时页面不跳动；只移动焦点、不滚动。
 * - 标签页键盘操作：左右 / 上下方向键、Home、End；Esc 回到总览。
 * - Topic → FreeRTOS 的箭头按方框的实际位置画，尺寸、字体或语言变化时重画。
 * 渐进增强：脚本失败时方框是页内锚点，所有说明卡和模块说明依次排开、全部可读。 */
(function () {
  'use strict';
  var root = document.documentElement;
  var panel = document.getElementById('pc-panel');
  var dia = document.querySelector('.pc-dia');
  if (!panel || !dia) return;

  var cards = {};
  Array.prototype.forEach.call(panel.querySelectorAll('.pw-detail[data-card]'), function (a) { cards[a.getAttribute('data-card')] = a; });
  var boxEls = Array.prototype.slice.call(dia.querySelectorAll('[data-box]'));
  var titleLinks = Array.prototype.slice.call(dia.querySelectorAll('a[data-go]:not([data-mod])'));
  var modLinks = Array.prototype.slice.call(dia.querySelectorAll('a[data-go][data-mod]'));
  var tabBoxes = {};       // 卡片 id → { tabs, panes, ids, cur }
  var modCard = {};        // 模块 id → 卡片 id
  var active = '';

  /* 卡片里的模块说明：标签页，面板叠在同一格 */
  Object.keys(cards).forEach(function (id) {
    var box = cards[id].querySelector('.pw-mmbox');
    if (!box) return;
    var list = box.querySelector('[role="tablist"]');
    var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
    var panes = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    if (!list || !tabs.length || panes.some(function (p) { return !p; })) return;
    var b = { tabs: tabs, panes: panes, ids: tabs.map(function (t) { return t.getAttribute('data-mod'); }), cur: 0 };
    tabBoxes[id] = b;
    b.ids.forEach(function (m) { modCard[m] = id; });
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { pickSub(id, i, false); sync(); setHash(); });
      t.addEventListener('keydown', function (e) {
        var n = tabs.length, k = e.key, j = -1;
        if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % n;
        else if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i + n - 1) % n;
        else if (k === 'Home') j = 0;
        else if (k === 'End') j = n - 1;
        if (j < 0) return;
        e.preventDefault();
        pickSub(id, j, true); sync(); setHash();
      });
    });
    list.hidden = false;
    box.classList.add('is-tabbed');
    pickSub(id, 0, false);
  });

  function pickSub(id, i, focus) {
    var b = tabBoxes[id];
    if (!b) return;
    b.cur = i;
    b.tabs.forEach(function (t, j) {
      var on = i === j;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      b.panes[j].classList.toggle('is-active', on);
      b.panes[j].inert = !on;
    });
    if (focus) { try { b.tabs[i].focus({ preventScroll: true }); } catch (e) { b.tabs[i].focus(); } }
  }

  function curMod() {
    var b = tabBoxes[active];
    return b ? b.ids[b.cur] : '';
  }

  /* 图：高亮当前方框和当前模块 */
  function sync() {
    var m = curMod();
    boxEls.forEach(function (el) { el.classList.toggle('is-active', el.getAttribute('data-box') === active); });
    titleLinks.forEach(function (a) {
      if (a.getAttribute('data-go') === active) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    modLinks.forEach(function (a) {
      var on = a.getAttribute('data-go') === active && a.getAttribute('data-mod') === m;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }

  function setHash() {
    var m = curMod();
    var h = active === 'overview' ? '' : (m ? '#pc-m-' + m : '#pc-d-' + active);
    try { history.replaceState(null, '', h || location.pathname + location.search); } catch (e) { /* file:// 等 */ }
  }

  function select(id, mod, opts) {
    opts = opts || {};
    if (!cards[id]) id = 'overview';
    active = id;
    Object.keys(cards).forEach(function (k) {
      var on = k === id;
      cards[k].inert = !on;
      cards[k].setAttribute('aria-hidden', String(!on));
      cards[k].classList.toggle('is-active', on);
    });
    var b = tabBoxes[id];
    if (b && mod) { var i = b.ids.indexOf(mod); if (i > -1) pickSub(id, i, false); }
    sync();
    if (opts.focus) { try { cards[id].focus({ preventScroll: true }); } catch (e) { cards[id].focus(); } }
    if (opts.hash) setHash();
  }

  // 图里的 data-go 链接都走这里（无脚本时就是普通锚点）
  dia.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-go]');
    if (!a || !dia.contains(a)) return;
    var id = a.getAttribute('data-go');
    if (!cards[id]) return;
    e.preventDefault();
    select(id, a.getAttribute('data-mod'), { focus: true, hash: true });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || active === 'overview') return;
    var nav = document.getElementById('nav-links');
    if (nav && nav.classList.contains('is-open')) return;
    // 焦点原本可能在刚被设为 inert 的卡片里，移到总览卡上（不滚动）
    var inPanel = panel.contains(document.activeElement);
    select('overview', '', { hash: true, focus: inPanel });
  });

  /* Topic → FreeRTOS：从 Pub-Sub 右边出发，绕到右侧留白，在 Common 与 System 两行之间折向 FreeRTOS，箭头朝上 */
  var sheet = dia.closest('.pc-sheet');
  var pubsub = dia.querySelector('.pc-pubsub');
  var rtos = dia.querySelector('.pc-rtos');
  var sysRow = dia.querySelector('.pc-row--sys');
  var comRow = dia.querySelector('.pc-row--com');
  var topicBox = dia.querySelector('[data-box="topic"]');
  var kerTitle = dia.querySelector('[data-box="kernel"] .pc-bt');
  var NS = 'http://www.w3.org/2000/svg';
  var svg = null, line = null, head = null;
  if (sheet && pubsub && rtos && sysRow && comRow && topicBox && kerTitle) {
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'pc-link');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    line = document.createElementNS(NS, 'path');
    head = document.createElementNS(NS, 'path');
    svg.appendChild(line); svg.appendChild(head);
    sheet.appendChild(svg);
  }

  // 折线 + 圆角（r 像素），点都是 [x, y]
  function rounded(pts, r) {
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length - 1; i++) {
      var p = pts[i - 1], c = pts[i], n = pts[i + 1];
      var l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
      var k = Math.min(r, l1 / 2, l2 / 2);
      var a = [c[0] - (c[0] - p[0]) / l1 * k, c[1] - (c[1] - p[1]) / l1 * k];
      var b = [c[0] + (n[0] - c[0]) / l2 * k, c[1] + (n[1] - c[1]) / l2 * k];
      d += ' L' + a[0] + ' ' + a[1] + ' Q' + c[0] + ' ' + c[1] + ' ' + b[0] + ' ' + b[1];
    }
    var e = pts[pts.length - 1];
    return d + ' L' + e[0] + ' ' + e[1];
  }

  function drawLink() {
    if (!svg) return;
    var s = sheet.getBoundingClientRect();
    // 窄屏不画框里的小块：起点退回 Topic 方框，终点退回 Kernel 的标题
    var ps = pubsub.getBoundingClientRect(), rt = rtos.getBoundingClientRect();
    if (!ps.width) ps = topicBox.getBoundingClientRect();
    if (!rt.width) rt = kerTitle.getBoundingClientRect();
    var cr = comRow.getBoundingClientRect(), sr = sysRow.getBoundingClientRect();
    var body = sysRow.querySelector('.pc-row-b').getBoundingClientRect();
    if (!ps.width || !rt.width || rt.bottom >= ps.top || cr.bottom > sr.top) { svg.style.display = 'none'; return; }
    svg.style.display = '';
    var r2 = function (v) { return Math.round(v * 2) / 2; };
    var x0 = r2(ps.right - s.left), y0 = r2(ps.top + ps.height / 2 - s.top);
    var gx = r2(body.right - s.left + 9);
    var gy = r2((cr.bottom + sr.top) / 2 - s.top);
    var xr = r2(rt.left + rt.width / 2 - s.left), yr = r2(rt.bottom - s.top + 3);
    line.setAttribute('d', rounded([[x0, y0], [gx, y0], [gx, gy], [xr, gy], [xr, yr]], 8));
    head.setAttribute('d', 'M' + (xr - 5) + ' ' + (yr + 7) + ' L' + xr + ' ' + yr + ' L' + (xr + 5) + ' ' + (yr + 7));
  }
  var raf = 0;
  function queueDraw() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; drawLink(); }); }
  if (svg) {
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(queueDraw);
      [sheet, pubsub, rtos, comRow, sysRow].forEach(function (el) { ro.observe(el); });
    }
    window.addEventListener('resize', queueDraw);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueDraw);
    new MutationObserver(queueDraw).observe(root, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  }

  root.classList.add('pw-ready', 'pc-ready');

  // 初始：#pc-d-<卡片> 或 #pc-m-<模块> 直达，否则总览
  var start = 'overview', startMod = '';
  var mm = /^#pc-(d|m)-([a-z]+)$/.exec(location.hash);
  if (mm && mm[1] === 'd' && cards[mm[2]]) start = mm[2];
  else if (mm && mm[1] === 'm' && modCard[mm[2]]) { start = modCard[mm[2]]; startMod = mm[2]; }
  select(start, startMod, {});
  queueDraw();
})();
