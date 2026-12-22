/* Myuin — #projects 面板的像素贴纸背景
 * 切到「项目」面板时，PIONEER 战队的像素机器人贴纸（assets/stickers/，取自战队 21 赛季周边文创说明）
 * 从屏幕四边和四角错落飞入，「啪」地贴住，在标题与主推卡片周围簇拥成背景；离开面板时散开清空，
 * 下次进入重新播放。
 *
 * - 不改 site.js：只监听 <html data-route> 的变化（site.js 与 <head> 内联脚本负责维护它）。
 * - 贴纸层是面板的第一个子元素（绝对定位、裁切、pointer-events: none、aria-hidden），
 *   位于正文之下；随面板一起滚动（布局沿面板铺在标题与主推卡片周围，不固定在视口上）。
 * - 布局按当前尺寸确定性生成（同一尺寸每次相同）：越靠屏幕边缘越密、越大；标题区与
 *   「更多仓库」以下保持空白；可以半藏在卡片后面，但至少露出四成。整层半透明（CSS），退到背景里。
 * - 动画只写 transform / opacity（Web Animations API）；面板不活跃时不做任何工作。
 * - 落定后，精细指针（鼠标 / 触控笔）靠近时贴纸会轻轻让开、离开后弹回原位（弹簧，位移有上限）；
 *   只在有东西在动时跑 rAF，指针不动或面板不活跃时没有任何开销；触屏与减少动态时不启用。
 * - prefers-reduced-motion：不飞入，直接显示静止的贴纸群，也没有待机小跳和避让。
 * - 无 JS：不生成贴纸层，页面照常可用。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var panel = document.getElementById('projects');
  if (!panel || !root.classList.contains('js') || typeof panel.animate !== 'function') return;
  var container = panel.querySelector('.page-container');
  var eyebrow = panel.querySelector('.section-head .eyebrow');
  var title = panel.querySelector('.section-head h2');
  // 主推卡片可能不止一张：布局时把它们合成一个外包框（两张卡之间的空隙也不放贴纸）
  var cards = Array.prototype.slice.call(panel.querySelectorAll('.feature-card'));
  var more = panel.querySelector('.more-title');
  if (!container || !cards.length) return;

  var BASE = 'assets/stickers/';
  // 贴纸原始尺寸（1 像素 = 1 个像素画格子），由 tools/build-pioneer-stickers.py 生成
  var SPRITES = {
    'robot-1': [36, 34],
    'robot-2': [34, 36],
    'robot-3': [34, 35],
    'robot-sentry': [32, 33],
    'robot-dart': [31, 37],
    'emblem': [36, 37],
    'wordmark': [63, 19]
  };
  var ROBOTS = ['robot-1', 'robot-2', 'robot-3', 'robot-sentry', 'robot-dart'];

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  function reduced() { return reducedQuery.matches; }

  var layer = null;
  var stickers = [];       // 当前渲染的贴纸：{ el, item, anim }
  var route = '';
  var version = 0;
  var resetTimer = 0;
  var idleTimer = 0;
  var spritesReady = null;

  /* ── 资源：首次需要时加载并解码，之后走缓存 ─────────────── */
  function loadSprites() {
    if (spritesReady) return spritesReady;
    var jobs = Object.keys(SPRITES).map(function (name) {
      var img = new Image();
      img.src = BASE + name + '.png';
      return img.decode ? img.decode().catch(function () {}) : Promise.resolve();
    });
    // 最多等 450ms：慢网下宁可先飞（图片随后出现），也不让面板一直空着
    spritesReady = Promise.race([
      Promise.all(jobs),
      new Promise(function (resolve) { window.setTimeout(resolve, 450); })
    ]);
    return spritesReady;
  }

  /* ── 伪随机：同一尺寸得到同一布局 ───────────────────────── */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ── 测量（面板坐标；用 offset 链，避开入场动画里的 transform） ── */
  function boxIn(el) {
    var x = 0, y = 0, n = el;
    while (n && n !== panel) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x0: x, y0: y, x1: x + el.offsetWidth, y1: y + el.offsetHeight };
  }

  // 文字实际占的宽度（标题元素本身可能比文字宽很多）
  function textBox(el) {
    var b = boxIn(el);
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var tr = range.getBoundingClientRect();
      var er = el.getBoundingClientRect();
      if (tr.width > 0) {
        b.x0 += tr.left - er.left;
        b.x1 = b.x0 + tr.width;
      }
    } catch (e) { /* 退回元素盒 */ }
    return b;
  }

  function measure() {
    var W = root.clientWidth;
    var vh = window.innerHeight;
    // 面板顶部在视口中的位置（滚动为 0 时，即顶栏下沿）；切换面板时 site.js 总会先回到顶部，
    // 布局不随当前滚动位置变化
    var panelTop = panel.offsetTop;
    var head = null;
    [eyebrow, title].forEach(function (el) {
      if (!el || !el.offsetWidth) return;
      var b = textBox(el);
      head = head ? { x0: Math.min(head.x0, b.x0), y0: Math.min(head.y0, b.y0),
                      x1: Math.max(head.x1, b.x1), y1: Math.max(head.y1, b.y1) } : b;
    });
    var c = null;
    cards.forEach(function (el) {
      if (!el.offsetWidth) return;
      var b = boxIn(el);
      c = c ? { x0: Math.min(c.x0, b.x0), y0: Math.min(c.y0, b.y0), x1: Math.max(c.x1, b.x1), y1: Math.max(c.y1, b.y1) } : b;
    });
    if (!c) c = boxIn(cards[0]);
    var moreTop = more && more.offsetWidth ? boxIn(more).y0 : c.y1 + 80;
    return {
      W: W,
      vh: vh,
      panelTop: panelTop,
      screen: Math.max(240, vh - Math.max(0, panelTop)),    // 第一屏里面板可见的高度
      head: head,
      card: c,
      moreTop: moreTop,
      dpr: window.devicePixelRatio || 1
    };
  }

  /* ── 布局：带密度权重的随机投点 ───────────────────────────── */
  function overlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }

  function plan(g) {
    var W = g.W;
    var mobile = W <= 640;
    // 每个像素画格子的 CSS 尺寸：小号（靠近内容）/ 大号（靠近屏幕边缘）。
    // 桌面与平板用整数倍，手机对齐到整数设备像素，像素边缘保持锐利
    var tiers = W >= 1800 ? [4, 5] : W >= 1100 ? [3, 4] : W > 640 ? [2, 3] : [1.75, 2.25];
    tiers = tiers.map(function (t) { return Math.max(1, Math.round(t * g.dpr)) / g.dpr; });
    var pad = mobile ? 14 : 26;                     // 标题文字周围的留白
    // 窄边距（手机、平板，卡片两侧留白不到 80px）：两侧放不下贴纸，改为聚在标题右侧和卡片上沿
    var narrow = mobile || g.card.x0 < 80;
    var top = 0;
    var bottom = Math.min(g.card.y1 + (narrow ? 12 : 44), g.moreTop - 10);
    if (narrow) bottom = Math.min(bottom, g.screen * 1.08);
    var head = g.head ? { x0: g.head.x0 - pad, y0: g.head.y0 - pad,
                          x1: g.head.x1 + (mobile ? pad * 2.2 : Math.max(pad * 2.6, 0.07 * W)), y1: g.head.y1 + pad } : null;
    var cardB = g.card;

    // 目标数量：按可用面积估算（约四成覆盖；贴纸大了，数量随之减少），手机更少
    var avg = Math.pow(34 * (tiers[0] + tiers[1]) / 2, 2);
    var region = W * (bottom - top);
    var cardArea = overlap(0, W, cardB.x0, cardB.x1) * overlap(top, bottom, cardB.y0, cardB.y1);
    var headArea = head ? (head.x1 - head.x0) * (head.y1 - head.y0) : 0;
    var free = Math.max(0, region - cardArea - headArea);
    var n = Math.round(free * (narrow ? 0.34 : 0.42) / avg);
    n = Math.max(mobile ? 5 : 12, Math.min(mobile ? 9 : narrow ? 14 : 40, n));

    // 贴纸序列：五个机器人为主，队徽与 PIONEER 字标点缀
    var seed = (W * 31 + Math.round(bottom / 40)) | 0;
    var pick = rng(seed);
    var seq = [];
    var emblems = Math.max(1, Math.round(n / 9));
    var marks = W >= 1800 ? 2 : W >= 900 ? 1 : 0;
    for (var i = 0; i < n - emblems - marks; i++) seq.push(ROBOTS[i % ROBOTS.length]);
    for (i = 0; i < emblems; i++) seq.push('emblem');
    for (i = seq.length - 1; i > 0; i--) {
      var j = Math.floor(pick() * (i + 1));
      var tmp = seq[i]; seq[i] = seq[j]; seq[j] = tmp;
    }
    for (i = 0; i < marks; i++) seq.splice(Math.min(seq.length, 1 + i * 7), 0, 'wordmark');

    var placed = [];
    var cx = (cardB.x0 + cardB.x1) / 2;

    // 一个候选位置是否可用；可用时返回 { x, y, w, h, rad, cell, edge, gap }
    function candidate(name, r) {
      var dims = SPRITES[name];
      var x = -30 + r() * (W + 60);
      var y = top - 20 + r() * (bottom - top + 20);
      // 越靠屏幕左右边缘、越靠面板顶部，越容易落点（密度向屏幕边缘增加）
      var ex = 1 - Math.min(1, Math.min(x, W - x) / (0.3 * W));
      var ey = 1 - Math.min(1, (y - top) / (0.38 * g.screen));
      var edge = Math.max(ex, ey * 0.7);
      // 窄边距时两侧只零星探出：上沿一带优先，两侧降权
      if (narrow) edge = y < cardB.y0 + 20 ? Math.max(edge, 0.6) : edge * 0.35;
      var weight = narrow ? (y < cardB.y0 + 20 ? 1 : 0.16) : 0.08 + 0.92 * Math.pow(edge, 1.4);
      if (y > g.screen) weight *= 0.4;              // 第一屏以下（要滚动才看得到）放得稀一些
      if (r() > weight) return null;
      var cell = name === 'wordmark' ? tiers[0] : (edge > 0.55 && r() < 0.75 ? tiers[1] : tiers[0]);
      var w = dims[0] * cell, h = dims[1] * cell;
      var rad = 0.5 * Math.max(w, h) * 0.92;
      var x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2;
      // 标题区完全留空
      if (head && x1 > head.x0 && x0 < head.x1 && y1 > head.y0 && y0 < head.y1) return null;
      // 不压到「更多仓库」及以下；顶部最多藏三成在顶栏下
      if (y1 > g.moreTop - 8 || y0 < top - 0.3 * h) return null;
      // 露出部分（在屏幕内、且不在卡片后面）至少四成；字标要整块露出，否则字被切掉
      var inScreen = overlap(x0, x1, 0, W) * h;
      var hidden = overlap(Math.max(x0, 0), Math.min(x1, W), cardB.x0, cardB.x1) * overlap(y0, y1, cardB.y0, cardB.y1);
      var need = name === 'wordmark' ? 0.97 : narrow ? 0.5 : 0.42;
      if ((inScreen - hidden) < need * w * h) return null;
      if (name === 'wordmark' && y0 < top + 4) return null;
      // 卡片正后方不放（藏得太深等于白放）
      if (x > cardB.x0 + 0.2 * w && x < cardB.x1 - 0.2 * w && y > cardB.y0 + 0.2 * h && y < cardB.y1 - 0.2 * h) return null;
      // 和已有贴纸可以叠一点，但不能挤成一团；同款不相邻
      var gap = Infinity;
      for (var m = 0; m < placed.length; m++) {
        var p = placed[m];
        var d = Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y));
        if (d < 0.7 * (p.rad + rad)) return null;
        if (p.name === name && d < 2.4 * Math.max(p.rad, rad)) return null;
        gap = Math.min(gap, d / (p.rad + rad));
      }
      return { x: x, y: y, w: w, h: h, rad: rad, cell: cell, edge: edge, gap: gap };
    }

    for (var k = 0; k < seq.length; k++) {
      var name = seq[k];
      var r = rng(seed * 7 + k * 9973 + 13);       // 每个位置独立的随机流：局部变化不牵连全局
      // best-candidate：收集若干可用位置，取离现有贴纸最远的一个（带一点边缘偏好），
      // 这样贴纸群松散均匀，不会一边扎堆一边空着
      var best = null, found = 0;
      for (var attempt = 0; attempt < 700 && found < 12; attempt++) {
        var c = candidate(name, r);
        if (!c) continue;
        found++;
        c.score = Math.min(c.gap, 1.5) * (0.35 + 0.65 * c.edge);   // 够松就行，再往屏幕边缘挤
        if (!best || c.score > best.score) best = c;
      }
      if (!best) continue;
      var tilt = name === 'wordmark' ? 2 + r() * 4 : 2 + r() * 10;
      best.name = name;
      best.rot = (r() < 0.5 ? -1 : 1) * tilt;
      best.spin = (best.x < cx ? -1 : 1) * (18 + r() * 30);
      best.bend = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.1);
      best.jitter = r();
      placed.push(best);
    }

    // 到场顺序：先贴近内容的一圈，再往屏幕边缘铺开；后到的贴在上面
    placed.forEach(function (p) { p.order = (1 - p.edge) * 0.75 + p.jitter * 0.25; });
    placed.sort(function (a, b) { return b.order - a.order; });
    return placed;
  }

  /* ── 渲染 ──────────────────────────────────────────────── */
  function ensureLayer() {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'pixel-crowd';
    layer.setAttribute('aria-hidden', 'true');
    panel.insertBefore(layer, panel.firstChild);
    root.classList.add('has-pixel-crowd');
  }

  function snap(v, dpr) { return Math.round(v * dpr) / dpr; }

  function cancelAll() {
    window.clearTimeout(idleTimer);
    stickers.forEach(function (s) {
      if (s.anim) { try { s.anim.cancel(); } catch (e) { /* 忽略 */ } s.anim = null; }
    });
  }

  function render(items, g) {
    cancelAll();
    avoidStop();
    geom = g;
    var frag = document.createDocumentFragment();
    stickers = items.map(function (it) {
      var el = document.createElement('span');
      el.className = 'pixel-crowd-sticker';
      el.style.left = snap(it.x - it.w / 2, g.dpr) + 'px';
      el.style.top = snap(it.y - it.h / 2, g.dpr) + 'px';
      el.style.width = it.w + 'px';
      el.style.height = it.h + 'px';
      el.style.transform = 'rotate(' + it.rot.toFixed(2) + 'deg)';
      el.style.setProperty('--pc-cell', it.cell + 'px');
      var img = document.createElement('img');
      img.src = BASE + it.name + '.png';
      img.alt = '';
      img.width = SPRITES[it.name][0];
      img.height = SPRITES[it.name][1];
      img.decoding = 'async';
      img.draggable = false;
      el.appendChild(img);
      frag.appendChild(el);
      return { el: el, item: it, anim: null, av: avoidState(it) };
    });
    layer.textContent = '';
    layer.appendChild(frag);
    layer.style.transformOrigin = ((g.card.x0 + g.card.x1) / 2) + 'px ' +
      Math.min((g.card.y0 + g.card.y1) / 2, g.screen / 2) + 'px';
  }

  /* ── 编排：飞入 → 「啪」地贴住 → 静止（偶尔一两只轻跳一格） ── */
  var EASE_OUT = function (t) { return 1 - Math.pow(1 - t, 3); };

  function flightFrames(it, g) {
    // 起点：沿「卡片中心 → 贴纸」方向退到屏幕外，四边和四角都会有贴纸进来
    var vx = it.x, vy = it.y + g.panelTop;                       // 视口坐标
    var ccx = (g.card.x0 + g.card.x1) / 2;
    var ccy = Math.min((g.card.y0 + g.card.y1) / 2 + g.panelTop, (g.panelTop + g.vh) / 2 + 40);
    var dx = vx - ccx, dy = vy - ccy;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= len; dy /= len;
    var margin = it.rad * 1.3 + 12;
    var tx = dx > 0.001 ? (g.W + margin - vx) / dx : dx < -0.001 ? (vx + margin) / -dx : Infinity;
    var ty = dy > 0.001 ? (g.vh + margin - vy) / dy : dy < -0.001 ? (vy - g.panelTop + margin) / -dy : Infinity;
    var t = Math.max(90, Math.min(tx, ty, 1400));
    var sx = dx * t, sy = dy * t;
    // 弧线：二次贝塞尔，控制点偏到路径一侧
    var bx = sx / 2 - dy * t * it.bend, by = sy / 2 + dx * t * it.bend;
    var frames = [];
    var STEPS = 12, LIFT = 1.14;
    for (var i = 0; i <= STEPS; i++) {
      var p = EASE_OUT(i / STEPS);
      var q = 1 - p;
      var x = q * q * sx + 2 * q * p * bx;                         // 终点是 (0, 0)
      var y = q * q * sy + 2 * q * p * by;
      frames.push({
        p: i / STEPS,
        transform: 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' +
          (it.rot + it.spin * q).toFixed(2) + 'deg) scale(' + LIFT + ')'
      });
    }
    return frames;
  }

  function gather(g, v) {
    var n = stickers.length;
    var FLIGHT = 760, LAND = 90, START = 140, SPREAD = 1080;
    stickers.forEach(function (s, i) {
      var it = s.item;
      var frames = flightFrames(it, g);
      var total = FLIGHT + LAND;
      var f = FLIGHT / total;
      var kf = frames.map(function (fr) {
        return { offset: fr.p * f, transform: fr.transform, easing: 'linear' };
      });
      // 落地两帧：贴纸被按下去（略压扁）→ 回到原大小；用 steps 做出像素游戏的「咔哒」感
      kf[kf.length - 1].easing = 'steps(1, start)';
      kf.push({ offset: 1, transform: 'translate(0px,0px) rotate(' + it.rot.toFixed(2) + 'deg) scale(0.93)' });
      var delay = START + SPREAD * Math.pow(n > 1 ? i / (n - 1) : 0, 0.9) + (it.jitter - 0.5) * 90;
      s.anim = s.el.animate(kf, { duration: total, delay: Math.max(0, delay), fill: 'backwards' });
    });
    // 全部落定后：清掉动画对象，挑几只最靠边的贴纸做很慢的待机小跳
    idleTimer = window.setTimeout(function () {
      if (v !== version) return;
      settle();
    }, START + SPREAD + 60 + FLIGHT + LAND + 40);
  }

  function settle() {
    cancelAll();
    if (reduced()) return;
    var edgeMost = stickers.slice().sort(function (a, b) { return b.item.edge - a.item.edge; });
    var count = Math.max(2, Math.round(stickers.length / 7));
    edgeMost.slice(0, count).forEach(function (s, i) {
      s.el.style.setProperty('--pc-idle', (12 + ((s.item.jitter * 50) % 6)).toFixed(1) + 's');
      s.el.style.setProperty('--pc-idle-delay', (-(i * 2.3 + s.item.jitter * 4)).toFixed(1) + 's');
      s.el.classList.add('is-idle');
    });
    avoidStart();
  }

  /* ── 指针避让：鼠标靠近时贴纸轻轻让开，离开后弹回 ─────────────
   * 只对精细指针（鼠标 / 触控笔）、只在聚拢落定之后、只在未要求减少动态时启用。
   * 监听挂在面板上（贴纸层 pointer-events: none），所以指针在卡片、标题上方时也有效。
   * 每张贴纸一个小弹簧：目标位移 = 背离指针方向 × 最大位移 × 平滑衰减；
   * 只在有贴纸在动时跑 rAF，全部回到静止就停；只写 transform。 */
  var fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  var pointer = { inside: false, x: 0, y: 0 };   // 视口坐标
  var geom = null;
  var avoidOn = false;
  var avoidRaf = 0;
  var avoidLast = 0;
  var avoidDirty = false;
  var STIFF = 0.065, DAMP = 0.72, MAX_TILT = 5;     // 略欠阻尼：约 10% 回弹，0.6s 内静止

  function avoidState(it) {
    var size = Math.max(it.w, it.h);
    return {
      R: size * 0.5 + 130,                                   // 影响半径：贴纸半径 + 130px
      D: Math.max(16, Math.min(40, size * 0.27)),            // 最大位移：约贴纸边长的 1/4，封顶 40px
      x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0, tx: 0, ty: 0, tr: 0, shown: ''
    };
  }

  // 位移后的贴纸盒子不能碰到标题文字，也不能压到「更多仓库」
  function blocked(it, ox, oy) {
    if (!geom) return false;
    var x0 = it.x - it.w / 2 + ox, x1 = x0 + it.w, y0 = it.y - it.h / 2 + oy, y1 = y0 + it.h;
    var h = geom.head;
    if (h && x1 > h.x0 - 6 && x0 < h.x1 + 6 && y1 > h.y0 - 6 && y0 < h.y1 + 6) return true;
    return y1 > geom.moreTop - 6;
  }

  function avoidTargets() {
    var px = pointer.x + (window.scrollX || 0);
    var py = pointer.y + (window.scrollY || 0) - (geom ? geom.panelTop : 0);   // 面板坐标
    stickers.forEach(function (s) {
      var a = s.av, it = s.item;
      a.tx = 0; a.ty = 0; a.tr = 0;
      if (!pointer.inside) return;
      var dx = it.x - px, dy = it.y - py;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d >= a.R) return;
      var f = 1 - d / a.R;
      f = f * f * (3 - 2 * f);                                // smoothstep：边缘柔和、中心饱和
      var ux = d > 0.5 ? dx / d : 0, uy = d > 0.5 ? dy / d : -1;
      var tx = ux * a.D * f, ty = uy * a.D * f;
      for (var k = 0; k < 4 && blocked(it, tx, ty); k++) { tx *= 0.5; ty *= 0.5; }
      if (blocked(it, tx, ty)) { tx = 0; ty = 0; }
      a.tx = tx; a.ty = ty;
      a.tr = Math.max(-1, Math.min(1, tx / a.D)) * MAX_TILT;  // 往哪边让，就往哪边微微歪一下
    });
  }

  function avoidStep(now) {
    avoidRaf = 0;
    if (!avoidOn) return;
    if (avoidDirty) { avoidTargets(); avoidDirty = false; }
    var n = Math.max(1, Math.min(4, Math.round((now - avoidLast) / 16.7)));   // 与刷新率无关
    avoidLast = now;
    var moving = false;
    stickers.forEach(function (s) {
      var a = s.av;
      for (var k = 0; k < n; k++) {
        a.vx = a.vx * DAMP + (a.tx - a.x) * STIFF; a.x += a.vx;
        a.vy = a.vy * DAMP + (a.ty - a.y) * STIFF; a.y += a.vy;
        a.vr = a.vr * DAMP + (a.tr - a.r) * STIFF; a.r += a.vr;
      }
      if (Math.abs(a.tx - a.x) < 0.05 && Math.abs(a.ty - a.y) < 0.05 && Math.abs(a.tr - a.r) < 0.02 &&
          Math.abs(a.vx) + Math.abs(a.vy) < 0.05) {
        a.x = a.tx; a.y = a.ty; a.r = a.tr; a.vx = a.vy = a.vr = 0;
      } else {
        moving = true;
      }
      var t = 'translate(' + a.x.toFixed(2) + 'px,' + a.y.toFixed(2) + 'px) rotate(' + (s.item.rot + a.r).toFixed(2) + 'deg)';
      if (t !== a.shown) { s.el.style.transform = t; a.shown = t; }
    });
    if (moving || avoidDirty) avoidRaf = window.requestAnimationFrame(avoidStep);
  }

  function avoidKick() {
    avoidDirty = true;
    if (avoidOn && !avoidRaf) {
      avoidLast = performance.now();
      avoidRaf = window.requestAnimationFrame(avoidStep);
    }
  }

  function avoidStart() {
    avoidOn = !!layer && fineQuery.matches && !reduced();
    if (!avoidOn) return;
    layer.classList.add('is-interactive');
    if (pointer.inside) avoidKick();       // 指针已经停在面板上：落定后马上让开
  }

  // 停止避让：贴纸停在当前位置（离开面板时随贴纸层一起淡出，不再回弹）
  function avoidStop() {
    avoidOn = false;
    if (avoidRaf) window.cancelAnimationFrame(avoidRaf);
    avoidRaf = 0;
    if (layer) layer.classList.remove('is-interactive');
  }

  panel.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    pointer.inside = true;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (avoidOn) avoidKick();
  }, { passive: true });
  panel.addEventListener('pointerleave', function (e) {
    if (e.pointerType === 'touch') return;
    pointer.inside = false;
    if (avoidOn) avoidKick();
  });
  window.addEventListener('blur', function () {
    pointer.inside = false;
    if (avoidOn) avoidKick();
  });
  // 指针不动、页面滚动时，指针相对贴纸的位置也变了
  window.addEventListener('scroll', function () {
    if (avoidOn && pointer.inside) avoidKick();
  }, { passive: true });

  /* ── 进入 / 离开 / 尺寸变化 ──────────────────────────────── */
  function enter() {
    var v = ++version;
    window.clearTimeout(resetTimer);
    ensureLayer();
    layer.classList.remove('is-leaving');
    layer.classList.add('is-pending');
    loadSprites().then(function () {
      if (v !== version || route !== 'projects') return;
      window.requestAnimationFrame(function () {
        if (v !== version || route !== 'projects' || !panel.offsetWidth) return;
        var g = measure();
        render(plan(g), g);
        lastWidth = g.W;
        layer.classList.remove('is-pending');
        if (reduced()) settle();
        else gather(g, v);
      });
    });
  }

  function leave() {
    var v = ++version;
    if (!layer) return;
    window.clearTimeout(idleTimer);
    avoidStop();
    if (reduced()) { clear(); return; }
    // 面板淡出（220ms）的同时，整群贴纸向外散开并淡出；面板隐藏后再清空
    layer.classList.add('is-leaving');
    resetTimer = window.setTimeout(function () {
      if (v !== version) return;
      clear();
    }, 600);
  }

  function clear() {
    cancelAll();
    avoidStop();
    stickers = [];
    if (!layer) return;
    layer.textContent = '';
    layer.classList.remove('is-leaving');
  }

  // 面板仍在显示时宽度或语言变了：直接重排成静止状态，不重播。
  // 只看宽度：手机滚动时地址栏伸缩只改高度，不能让贴纸跟着跳。
  var relayoutTimer = 0;
  var lastWidth = 0;
  function relayout(e) {
    window.clearTimeout(relayoutTimer);
    relayoutTimer = window.setTimeout(function () {
      if (route !== 'projects' || !layer || !stickers.length || !panel.offsetWidth) return;
      if (e && e.type === 'resize' && root.clientWidth === lastWidth) return;
      ++version;
      var g = measure();
      render(plan(g), g);
      lastWidth = g.W;
      settle();
    }, 180);
  }

  function sync() {
    var next = root.hasAttribute('data-panels-ready') ? root.getAttribute('data-route') : '';
    if (next === route) return;
    var prev = route;
    route = next;
    if (route === 'projects') enter();
    else if (prev === 'projects') leave();
  }

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-route', 'data-panels-ready'] });
  window.addEventListener('resize', relayout);
  document.addEventListener('myuin:langchange', relayout);
  sync();

  // 首屏空闲时预取贴纸（共约 3 KB），第一次进入项目面板就不用等
  if (route !== 'projects') {
    var idle = window.requestIdleCallback || function (fn) { return window.setTimeout(fn, 1500); };
    window.addEventListener('load', function () { idle(function () { loadSprites(); }); });
  }
})();
