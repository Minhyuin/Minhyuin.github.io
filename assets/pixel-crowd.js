/* Myuin — #projects 面板的像素贴纸背景
 * PIONEER 战队的像素机器人贴纸（assets/stickers/，取自战队 21 赛季周边文创说明）跟着 PinyWheellegged 卡片走：
 * 卡片滚进视口时，贴纸从屏幕两侧错落漂进来，簇拥在卡片周围；卡片停在视口里时最多、最清楚；
 * 往上回到 PinyCore 或往下去「更多仓库」时，贴纸逐渐漂回屏幕外并淡掉。
 *
 * - 不改 site.js：只监听 <html data-route> 的变化（site.js 与 <head> 内联脚本负责维护它）。
 *   #projects 面板里滚动的是整个文档（window），面板本身不滚动。
 * - 进度 p（0…1）只由滚动位置决定：看 PinyWheellegged 卡（带 data-pixel-crowd-focus 的那张）在视口
 *   可见区（顶栏以下）里露出多少。露出不到两成时为 0，露出九成以上（或卡比屏幕高、已经铺满屏幕）时为 1，
 *   中间用 smoothstep 过渡。面板最顶上（只看得到 PinyCore）p 恒为 0；滚到页面最底时也归零。
 *   来回滚动完全可逆；屏幕上显示的值以约 120ms 的时间常数追随 p，滚轮跳格、地址栏伸缩等跳变不会让贴纸突然一闪。
 * - 每张贴纸有自己的到场次序（宽屏靠屏幕边缘的先到；窄屏卡片上下沿的先到，后到的叠在上面）。p 增大时依次
 *   从屏幕外水平漂入、旋转回正、淡入；整层的不透明度也随 p 增加，到 1 时正好是原来定稿的 0.56（手机 0.66）。
 * - 贴纸层是面板的第一个子元素（绝对定位、裁切、pointer-events: none、aria-hidden），位于正文之下，
 *   随面板一起滚动。布局按当前尺寸确定性生成（同一尺寸每次相同）：宽屏铺在卡片两侧的留白里、
 *   上沿延伸到 PinyCore 卡的下沿旁边；窄屏（手机、平板）铺在两张卡之间的空隙、卡片下沿和屏幕两侧边缘。
 *   可以半藏在卡片后面；不压标题，不压「更多仓库」及以下（漂移和避让途中也不会）。
 * - 只写 transform / opacity；一个 passive 的 scroll 监听 + rAF 节流，值稳定后 rAF 停掉；面板不显示时不做任何事。
 * - 精细指针（鼠标 / 触控笔）靠近时贴纸会轻轻让开、离开后弹回（弹簧，位移有上限），力度随贴纸到场程度增减；
 *   触屏与减少动态时不启用。
 * - prefers-reduced-motion：贴纸不移动、不转动，只按同一个进度整体淡入淡出。
 * - 无 JS：不生成贴纸层，页面照常可用。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var panel = document.getElementById('projects');
  if (!panel || !root.classList.contains('js')) return;
  var container = panel.querySelector('.page-container');
  var eyebrow = panel.querySelector('.section-head .eyebrow');
  var title = panel.querySelector('.section-head h2');
  var cards = Array.prototype.slice.call(panel.querySelectorAll('.feature-card'));
  var focusCard = panel.querySelector('[data-pixel-crowd-focus]');
  var more = panel.querySelector('.more-title');
  var header = document.querySelector('.site-header');
  if (!container || !focusCard || !cards.length) return;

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

  // 进度：卡片露出比例（相对 min(卡高, 可见区高)）在 V_LO…V_HI 之间从 0 过渡到 1
  var V_LO = 0.2, V_HI = 0.9;
  var STAGGER = 0.45;     // 到场次序铺开的比例：第一张在 p=0…0.55 到场，最后一张在 p=0.45…1
  var TAU = 120;          // 显示值追随 p 的时间常数（ms）：滚轮一格跳 100px 时也分几帧走完，不会一下蹦出来
  var MAX_TILT = 5;       // 避让时最多歪的角度

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  function reduced() { return reducedQuery.matches; }

  var layer = null;
  var stickers = [];        // { el, item, av, t, o, v }
  var geom = null;          // 最近一次测量（面板坐标）
  var layoutKey = '';
  var route = '';
  var version = 0;
  var resetTimer = 0;
  var spritesReady = null;
  var baseOpacity = 0.56;

  /* ── 资源：首次需要时加载并解码，之后走缓存 ─────────────── */
  function loadSprites() {
    if (spritesReady) return spritesReady;
    var jobs = Object.keys(SPRITES).map(function (name) {
      var img = new Image();
      img.src = BASE + name + '.png';
      return img.decode ? img.decode().catch(function () {}) : Promise.resolve();
    });
    // 最多等 450ms：慢网下先把布局排好（图片随后出现）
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

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function overlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }

  // 旋转 deg 度之后的外接框半宽 / 半高
  function halfExtents(w, h, deg) {
    var t = Math.min(Math.PI / 2, Math.abs(deg) * Math.PI / 180);
    var c = Math.cos(t), s = Math.sin(t);
    return { hw: 0.5 * (w * c + h * s), hh: 0.5 * (w * s + h * c) };
  }

  /* ── 测量（面板坐标；用 offset 链，避开入场动画里的 transform） ── */
  function boxIn(el) {
    var x = 0, y = 0, n = el;
    while (n && n !== panel) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x0: x, y0: y, x1: x + el.offsetWidth, y1: y + el.offsetHeight };
  }

  function docTop(el) {
    var y = 0, n = el;
    while (n) { y += n.offsetTop; n = n.offsetParent; }
    return y;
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
    var head = null;
    [eyebrow, title].forEach(function (el) {
      if (!el || !el.offsetWidth) return;
      var b = textBox(el);
      head = head ? { x0: Math.min(head.x0, b.x0), y0: Math.min(head.y0, b.y0),
                      x1: Math.max(head.x1, b.x1), y1: Math.max(head.y1, b.y1) } : b;
    });
    var boxes = [];
    var all = null;
    cards.forEach(function (el) {
      if (!el.offsetWidth) return;
      var b = boxIn(el);
      boxes.push(b);
      all = all ? { x0: Math.min(all.x0, b.x0), y0: Math.min(all.y0, b.y0), x1: Math.max(all.x1, b.x1), y1: Math.max(all.y1, b.y1) } : b;
    });
    var focus = boxIn(focusCard);
    if (!all) { all = focus; boxes = [focus]; }
    var moreTop = more && more.offsetWidth ? boxIn(more).y0 : focus.y1 + 80;
    return {
      W: root.clientWidth,
      panelTop: docTop(panel),                          // 面板顶部的文档坐标
      hdr: header ? header.offsetHeight : 0,             // 顶栏 sticky 在视口顶上，可见区从它下面开始
      head: head,
      cards: boxes,
      cardsBox: all,
      focus: focus,
      moreTop: moreTop,
      dpr: window.devicePixelRatio || 1
    };
  }

  function keyOf(g) {
    var f = g.focus;
    return [g.W, g.dpr, f.x0, f.y0, f.x1, f.y1, g.moreTop, g.cardsBox.y0,
            g.head ? Math.round(g.head.x1) + ':' + g.head.y1 : '-'].join(',');
  }

  /* ── 进度：PinyWheellegged 卡在视口里露出多少 ─────────────── */
  function target() {
    var g = geom;
    if (!g) return 0;
    var s = window.scrollY || window.pageYOffset || 0;
    var vh = window.innerHeight;
    var A = Math.max(1, vh - g.hdr);                         // 顶栏以下的可见高度
    var top = g.panelTop + g.focus.y0, bottom = g.panelTop + g.focus.y1;
    var m = Math.max(1, Math.min(bottom - top, A));
    // 四个节点（文档滚动位置）：a 开始出现，b 到齐，c 开始散去，d 散尽
    var a = top - vh + V_LO * m, b = top - vh + V_HI * m;
    var c = bottom - g.hdr - V_HI * m, d = bottom - g.hdr - V_LO * m;
    var ramp = (V_HI - V_LO) * m;
    // 面板最顶上必须是空的：屏幕很高、一进来就看得到这张卡时，从 0 开始重新起算
    if (a < 0) { a = 0; b = Math.max(b, Math.min(0.6 * ramp, c)); }
    var max = Math.max(0, root.scrollHeight - vh);
    if (b > max) {
      // 滚到底也露不全：滚到底时到齐（整页几乎放得下的超高屏幕）
      if (max <= a) return 1;
      b = max; c = d = Infinity;
    } else if (d > max) {
      // 滚到底时卡片还没完全离开：压缩散去段，最底下（「更多仓库」）归零
      d = max;
      c = Math.min(c, Math.max(b, d - 0.6 * ramp));
    }
    var up = b > a ? smooth((s - a) / (b - a)) : (s >= a ? 1 : 0);
    var down = d > c ? 1 - smooth((s - c) / (d - c)) : (s <= c ? 1 : 0);
    return Math.min(up, down);
  }

  /* ── 布局：带密度权重的随机投点，围着 PinyWheellegged 卡 ─────── */
  function plan(g) {
    var W = g.W;
    var F = g.focus;
    var mobile = W <= 640;
    // 窄边距（手机、平板，卡片两侧留白不到 80px）：两侧只够探出半个头，主要放在卡与卡之间的空隙
    var narrow = mobile || F.x0 < 80;
    // 每个像素画格子的 CSS 尺寸：小号（靠近内容）/ 大号（靠近屏幕边缘）。对齐到整数设备像素，像素边缘保持锐利
    var tiers = W >= 1800 ? [4, 5] : W >= 1100 ? [3, 4] : W > 640 ? [2, 3] : [1.75, 2.25];
    tiers = tiers.map(function (t) { return Math.max(1, Math.round(t * g.dpr)) / g.dpr; });
    // PIONEER 字标要整块露出：宽屏放在卡片侧边的留白里，放不下就缩一档格子，太小就不放
    var wmCell = tiers[0];
    if (!narrow) wmCell = Math.min(tiers[0], Math.floor((F.x0 - 14) / 63 * g.dpr) / g.dpr);
    var marks = W >= 1800 ? 2 : W >= 900 && wmCell >= tiers[0] * 0.6 ? 1 : 0;

    var pad = mobile ? 14 : 26;                     // 标题文字周围的留白
    var head = g.head ? { x0: g.head.x0 - pad, y0: g.head.y0 - pad, x1: g.head.x1 + pad, y1: g.head.y1 + pad } : null;
    var floor = g.moreTop - 8;                      // 「更多仓库」以上
    // 藏贴纸的卡片：宽屏把主推卡合成一个外包框（卡与卡之间的空隙也不放）；窄屏逐张算，空隙里可以探出头
    var hiders = narrow ? g.cards : [g.cardsBox];
    var prevBottom = -Infinity;
    g.cards.forEach(function (c) { if (c.y1 <= F.y0 + 1) prevBottom = Math.max(prevBottom, c.y1); });
    var H = F.y1 - F.y0;
    var top = narrow
      ? (prevBottom > -Infinity ? prevBottom : F.y0 - 60) - 8
      : F.y0 - clamp(0.3 * H, 120, 200);            // 宽屏：往上延伸到上一张卡的下沿旁边
    if (head) top = Math.max(top, head.y1);
    var bottom = floor;
    var cy = (F.y0 + F.y1) / 2;

    // 目标数量：按区域里没被卡片挡住的面积估算；窄屏的贴纸大多半藏在卡后，同样面积放得更多
    var avg = Math.pow(34 * (tiers[0] + tiers[1]) / 2, 2);
    var region = W * Math.max(0, bottom - top);
    var hiddenArea = 0;
    hiders.forEach(function (c) { hiddenArea += overlap(0, W, c.x0, c.x1) * overlap(top, bottom, c.y0, c.y1); });
    var free = Math.max(0, region - hiddenArea);
    var n = Math.round(free * (narrow ? 0.9 : 0.62) / avg);
    n = mobile ? clamp(n, 7, 12) : narrow ? clamp(n, 8, 16) : clamp(n, 12, 40);

    // 贴纸序列：五个机器人为主，队徽与 PIONEER 字标点缀
    var seed = (W * 31 + Math.round(H / 40) * 7 + (narrow ? 1 : 0)) | 0;
    var pick = rng(seed);
    var seq = [];
    var emblems = Math.max(1, Math.round(n / 9));
    for (var i = 0; i < n - emblems - marks; i++) seq.push(ROBOTS[i % ROBOTS.length]);
    for (i = 0; i < emblems; i++) seq.push('emblem');
    for (i = seq.length - 1; i > 0; i--) {
      var j = Math.floor(pick() * (i + 1));
      var tmp = seq[i]; seq[i] = seq[j]; seq[j] = tmp;
    }
    for (i = 0; i < marks; i++) seq.splice(Math.min(seq.length, 1 + i * 7), 0, 'wordmark');

    var placed = [];

    // 一个候选位置是否可用；可用时返回贴纸参数
    function candidate(name, r) {
      var dims = SPRITES[name];
      var x = -30 + r() * (W + 60);
      var y = top + r() * (bottom - top);
      var ex = 1 - Math.min(1, Math.min(x, W - x) / (0.3 * W));   // 越靠屏幕左右边缘越接近 1
      var beside = y >= F.y0 && y <= F.y1;                         // 在卡片高度范围内（卡片两侧）
      var weight;
      if (narrow) {
        weight = beside ? 0.4 : 1;
      } else {
        // 宽屏：越靠屏幕边缘越密；卡片上沿以上逐渐变稀
        var vf = y >= F.y0 ? 1 : 0.2 + 0.8 * (y - top) / Math.max(1, F.y0 - top);
        weight = (0.08 + 0.92 * Math.pow(ex, 1.4)) * vf;
      }
      if (r() > weight) return null;
      var cell = name === 'wordmark' ? wmCell : (ex > 0.55 && r() < 0.75 ? tiers[1] : tiers[0]);
      var w = dims[0] * cell, h = dims[1] * cell;
      var rad = 0.5 * Math.max(w, h) * 0.92;
      var side = x < W / 2 ? -1 : 1;
      var rot = (r() < 0.5 ? -1 : 1) * (name === 'wordmark' ? 2 + r() * 4 : 2 + r() * 10);
      var spin = side * (name === 'wordmark' ? 3 + r() * 4 : 6 + r() * 10);   // 漂入时多转的角度
      // 漂移、转动、避让途中最大的外接框：不能碰到标题文字，也不能压到「更多仓库」
      var ext = halfExtents(w, h, Math.max(Math.abs(rot), Math.abs(rot + spin)) + MAX_TILT);
      if (y + ext.hh > floor) return null;
      if (head && x + ext.hw > head.x0 && x - ext.hw < head.x1 && y + ext.hh > head.y0 && y - ext.hh < head.y1) return null;
      // 露出部分（在屏幕内、且不在卡片后面）要够多；字标要整块露出，否则字被切掉
      var x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2;
      var inScreen = overlap(x0, x1, 0, W) * h;
      var hidden = 0;
      for (var q = 0; q < hiders.length; q++) {
        var c = hiders[q];
        hidden += overlap(Math.max(x0, 0), Math.min(x1, W), c.x0, c.x1) * overlap(y0, y1, c.y0, c.y1);
        // 卡片正后方不放（藏得太深等于白放）
        if (x > c.x0 + 0.2 * w && x < c.x1 - 0.2 * w && y > c.y0 + 0.2 * h && y < c.y1 - 0.2 * h) return null;
      }
      var need = name === 'wordmark' ? 0.97 : narrow ? (beside ? 0.3 : 0.45) : 0.42;
      if ((inScreen - hidden) < need * w * h) return null;
      // 和已有贴纸可以叠一点，但不能挤成一团；同款不相邻
      var gap = Infinity;
      for (var m = 0; m < placed.length; m++) {
        var p = placed[m];
        var d = Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y));
        if (d < 0.7 * (p.rad + rad)) return null;
        if (p.name === name && d < 2.4 * Math.max(p.rad, rad)) return null;
        gap = Math.min(gap, d / (p.rad + rad));
      }
      return { x: x, y: y, w: w, h: h, rad: rad, cell: cell, edge: ex, gap: gap, side: side, rot: rot, spin: spin };
    }

    for (var k = 0; k < seq.length; k++) {
      var name = seq[k];
      var r = rng(seed * 7 + k * 9973 + 13);       // 每个位置独立的随机流：局部变化不牵连全局
      // best-candidate：收集若干可用位置，取离现有贴纸最远的一个（宽屏再带一点屏幕边缘偏好），
      // 这样贴纸群松散均匀，不会一边扎堆一边空着
      var best = null, found = 0;
      for (var attempt = 0; attempt < 700 && found < 12; attempt++) {
        var c = candidate(name, r);
        if (!c) continue;
        found++;
        c.score = Math.min(c.gap, 1.5) * (narrow ? 1 : 0.35 + 0.65 * c.edge);
        if (!best || c.score > best.score) best = c;
      }
      if (!best) continue;
      best.name = name;
      best.jitter = r();
      // 漂入的起点：水平退到最近的屏幕边以外；宽屏再往卡片中线偏一点，走一条斜线进来
      // （起点在卡片中线和落点之间，所以途中不会碰到标题或「更多仓库」）
      best.offX = best.side * ((best.side < 0 ? best.x : W - best.x) + best.w / 2 + 24);
      best.offY = narrow ? 0 : clamp((cy - best.y) * 0.22, -70, 70);
      placed.push(best);
    }

    // 到场次序，按名次均匀铺开，贴纸数量随 p 匀速增加。
    // 宽屏：靠屏幕边缘的先到，贴近卡片的后到。
    // 窄屏：卡片常常和屏幕一样高甚至更高，卡片上沿、下沿的两排分别只在卡片滚进来、滚出去时看得到，所以离卡片中线远的先到、
    // 最后才走，卡片两侧探头的在中间这段补上
    var half = H / 2 + 60;
    placed.forEach(function (p) {
      var lead = narrow ? Math.min(1, Math.abs(p.y - cy) / half) : p.edge;
      p.order = (1 - lead) * 0.7 + p.jitter * 0.3;
    });
    placed.sort(function (a, b) { return a.order - b.order; });
    placed.forEach(function (p, idx) { p.o = placed.length > 1 ? idx / (placed.length - 1) : 0; });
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

  function avoidState(it) {
    var size = Math.max(it.w, it.h);
    return {
      R: size * 0.5 + 130,                                   // 影响半径：贴纸半径 + 130px
      D: Math.max(16, Math.min(40, size * 0.27)),            // 最大位移：约贴纸边长的 1/4，封顶 40px
      x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0, tx: 0, ty: 0, tr: 0
    };
  }

  function render(items, g) {
    var frag = document.createDocumentFragment();
    stickers = items.map(function (it) {
      var el = document.createElement('span');
      el.className = 'pixel-crowd-sticker';
      el.style.left = snap(it.x - it.w / 2, g.dpr) + 'px';
      el.style.top = snap(it.y - it.h / 2, g.dpr) + 'px';
      el.style.width = it.w + 'px';
      el.style.height = it.h + 'px';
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
      return { el: el, item: it, av: avoidState(it), t: '', o: '', v: '' };
    });
    // 待机：挑几只最靠边的贴纸，隔很久才轻跳一个像素格（只在贴纸层显示时播放，见 CSS）
    var edgeMost = stickers.slice().sort(function (a, b) { return b.item.edge - a.item.edge; });
    var count = Math.max(2, Math.round(stickers.length / 7));
    edgeMost.slice(0, count).forEach(function (s, i) {
      s.el.style.setProperty('--pc-idle', (12 + ((s.item.jitter * 50) % 6)).toFixed(1) + 's');
      s.el.style.setProperty('--pc-idle-delay', (-(i * 2.3 + s.item.jitter * 4)).toFixed(1) + 's');
      s.el.classList.add('is-idle');
    });
    layer.textContent = '';
    layer.appendChild(frag);
    layerShown = null;
    layerOpacity = '';
    try {
      var v = parseFloat(window.getComputedStyle(layer).getPropertyValue('--pc-opacity'));
      baseOpacity = v > 0 && v <= 1 ? v : 0.56;
    } catch (e) { baseOpacity = 0.56; }
  }

  /* ── 每帧：进度 → 贴纸的位移 / 转角 / 不透明度 ─────────────── */
  var pShown = 0;
  var snapNext = true;
  var layerShown = null;
  var layerOpacity = '';
  var raf = 0;
  var lastT = 0;

  function active() { return route === 'projects' && !!layer && stickers.length > 0 && !!geom; }

  function kick() {
    if (raf || !active()) return;
    lastT = performance.now();
    raf = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
  }

  function frame(now) {
    raf = 0;
    if (!active()) return;
    var dt = Math.max(0, Math.min(64, now - lastT));
    lastT = now;
    var pt = target();
    if (snapNext) {
      pShown = pt;
      snapNext = false;
    } else if (pShown !== pt) {
      pShown += (pt - pShown) * (1 - Math.exp(-dt / TAU));
      if (Math.abs(pt - pShown) < 0.002) pShown = pt;
    }
    var moving = pShown !== pt;
    if (avoidOn && pShown > 0) {
      avoidTargets();
      if (stepSprings(dt)) moving = true;
    }
    apply();
    if (moving) raf = window.requestAnimationFrame(frame);
  }

  function apply() {
    var p = pShown;
    var show = p > 0.001;
    if (show !== layerShown) {
      layerShown = show;
      layer.style.visibility = show ? 'visible' : 'hidden';
      layer.classList.toggle('is-live', show);
    }
    if (!show) return;
    var still = reduced();
    var lo = (baseOpacity * (still ? smooth(p) : 0.5 + 0.5 * p)).toFixed(3);
    if (lo !== layerOpacity) { layer.style.opacity = lo; layerOpacity = lo; }
    for (var i = 0; i < stickers.length; i++) {
      var s = stickers[i], it = s.item, a = s.av;
      var t, o, v;
      if (still) {
        t = 'rotate(' + it.rot.toFixed(2) + 'deg)';
        o = '1';
        v = 'visible';
      } else {
        var q = clamp((p - it.o * STAGGER) / (1 - STAGGER), 0, 1);
        if (q <= 0) {
          v = 'hidden'; o = '0'; t = s.t;
        } else {
          var k = 1 - Math.pow(1 - q, 3);               // 位置：快到时减速贴住
          var rest = 1 - k;
          t = 'translate(' + (it.offX * rest + a.x * k).toFixed(1) + 'px,' + (it.offY * rest + a.y * k).toFixed(1) + 'px) rotate(' +
            (it.rot + it.spin * rest + a.r * k).toFixed(2) + 'deg)';
          o = smooth(q / 0.7).toFixed(3);               // 走完七成时已完全不透明
          v = 'visible';
        }
      }
      if (v !== s.v) { s.el.style.visibility = v; s.v = v; }
      if (o !== s.o) { s.el.style.opacity = o; s.o = o; }
      if (t !== s.t) { s.el.style.transform = t; s.t = t; }
    }
  }

  /* ── 指针避让：鼠标靠近时贴纸轻轻让开，离开后弹回 ─────────────
   * 只对精细指针（鼠标 / 触控笔）、只在未要求减少动态时启用。
   * 监听挂在面板上（贴纸层 pointer-events: none），所以指针在卡片、标题上方时也有效。
   * 每张贴纸一个小弹簧：目标位移 = 背离指针方向 × 最大位移 × 平滑衰减；实际位移再乘以贴纸的到场程度。 */
  var pointer = { inside: false, x: 0, y: 0 };   // 视口坐标
  var avoidOn = false;
  var STIFF = 0.065, DAMP = 0.72;                 // 略欠阻尼：约 10% 回弹，0.6s 内静止

  // 位移后的贴纸外接框不能碰到标题文字，也不能压到「更多仓库」
  function blocked(it, ox, oy) {
    if (!geom) return false;
    var e = halfExtents(it.w, it.h, Math.abs(it.rot) + MAX_TILT);
    var x = it.x + ox, y = it.y + oy;
    var h = geom.head;
    if (h && x + e.hw > h.x0 - 6 && x - e.hw < h.x1 + 6 && y + e.hh > h.y0 - 6 && y - e.hh < h.y1 + 6) return true;
    return y + e.hh > geom.moreTop - 6;
  }

  function avoidTargets() {
    var px = pointer.x + (window.scrollX || 0);
    var py = pointer.y + (window.scrollY || 0) - geom.panelTop;   // 面板坐标
    var p = pShown;
    stickers.forEach(function (s) {
      var a = s.av, it = s.item;
      a.tx = 0; a.ty = 0; a.tr = 0;
      if (!pointer.inside) return;
      // 按贴纸此刻的位置（还在漂入途中时偏离落点）计算距离
      var q = clamp((p - it.o * STAGGER) / (1 - STAGGER), 0, 1);
      if (q <= 0) return;
      var rest = Math.pow(1 - q, 3);
      var dx = it.x + it.offX * rest - px, dy = it.y + it.offY * rest - py;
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

  function stepSprings(dt) {
    var n = Math.max(1, Math.min(4, Math.round(dt / 16.7)));   // 与刷新率无关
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
    });
    return moving;
  }

  function resetSprings() {
    stickers.forEach(function (s) {
      var a = s.av;
      a.x = a.y = a.r = a.vx = a.vy = a.vr = a.tx = a.ty = a.tr = 0;
    });
  }

  function syncAvoid() {
    avoidOn = fineQuery.matches && !reduced();
    if (!avoidOn) resetSprings();
  }

  panel.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    pointer.inside = true;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (avoidOn) kick();
  }, { passive: true });
  panel.addEventListener('pointerleave', function (e) {
    if (e.pointerType === 'touch') return;
    pointer.inside = false;
    if (avoidOn) kick();
  });
  window.addEventListener('blur', function () {
    pointer.inside = false;
    if (avoidOn) kick();
  });
  // 唯一的滚动监听：面板不显示时 kick() 直接返回
  window.addEventListener('scroll', kick, { passive: true });

  /* ── 进入 / 离开 / 尺寸变化 ──────────────────────────────── */
  function build() {
    geom = measure();
    layoutKey = keyOf(geom);
    render(plan(geom), geom);
    syncAvoid();
    snapNext = true;                 // 进来时（包括直接停在卡片附近）立刻显示对应状态，不播放过渡
    stopLoop();
    kick();
  }

  function enter() {
    var v = ++version;
    window.clearTimeout(resetTimer);
    ensureLayer();
    layer.classList.remove('is-leaving');
    loadSprites().then(function () {
      if (v !== version || route !== 'projects') return;
      window.requestAnimationFrame(function () {
        if (v !== version || route !== 'projects' || !panel.offsetWidth) return;
        build();
      });
    });
  }

  function leave() {
    var v = ++version;
    stopLoop();
    if (!layer) return;
    if (reduced() || !layerShown) { clear(); return; }
    // 面板淡出（220ms）的同时，贴纸层一起淡出；之后清空
    layer.classList.add('is-leaving');
    layer.style.opacity = '0';
    resetTimer = window.setTimeout(function () {
      if (v !== version) return;
      clear();
    }, 360);
  }

  function clear() {
    stopLoop();
    stickers = [];
    geom = null;
    layoutKey = '';
    if (!layer) return;
    layer.textContent = '';
    layer.classList.remove('is-leaving', 'is-live');
    layer.style.opacity = '';
    layer.style.visibility = 'hidden';
    layerShown = false;
    layerOpacity = '';
  }

  // 面板仍在显示时布局变了（宽度、语言、字体加载后换行……）：按新尺寸重排，直接显示当前进度对应的状态。
  // 只有高度变化（手机地址栏伸缩）时布局不变，只是可见区变了，进度在下一帧自然跟上。
  var relayoutTimer = 0;
  function relayout() {
    kick();
    window.clearTimeout(relayoutTimer);
    relayoutTimer = window.setTimeout(function () {
      if (!active() || !panel.offsetWidth) return;
      var g = measure();
      if (keyOf(g) === layoutKey) {
        geom = g;                    // 顶栏高度、面板位置等小变化
        kick();
        return;
      }
      build();
    }, 160);
  }

  function sync() {
    var next = root.hasAttribute('data-panels-ready') ? root.getAttribute('data-route') : '';
    if (next === route) return;
    var prev = route;
    route = next;
    if (route === 'projects') enter();
    else if (prev === 'projects') leave();
  }

  function onMotionChange() {
    if (!active()) return;
    syncAvoid();
    // 切换「减少动态」后重写所有贴纸的样式
    stickers.forEach(function (s) { s.t = s.o = s.v = ''; });
    layerOpacity = '';
    snapNext = true;
    kick();
  }

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-route', 'data-panels-ready'] });
  window.addEventListener('resize', relayout);
  document.addEventListener('myuin:langchange', relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  if ('ResizeObserver' in window) new ResizeObserver(relayout).observe(container);
  [reducedQuery, fineQuery].forEach(function (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMotionChange);
    else if (mq.addListener) mq.addListener(onMotionChange);
  });
  sync();

  // 首屏空闲时预取贴纸（共约 3 KB），第一次进入项目面板就不用等
  if (route !== 'projects') {
    var idle = window.requestIdleCallback || function (fn) { return window.setTimeout(fn, 1500); };
    window.addEventListener('load', function () { idle(function () { loadSprites(); }); });
  }
})();
