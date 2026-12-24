/* Myuin — 首页（#index）的像素星空
 * 呼应首页的箴言「循此苦旅，以达星辰」：
 * - 一条星尘带从左下斜着升到右上，尽头是箴言；箴言旁边挂着整片星空里最亮的一颗。
 * - 名字上方是北斗七星：位置按真实的赤经赤纬投影，大小按真实星等；连线是像素虚线，
 *   入场时由一个光点沿线点亮，之后隔一阵再跑一遍。
 * - 其余星星零散分布，一格一格地闪；偶尔划过一颗流星，尾巴散成像素。
 *
 * - 不改 site.js：只监听 <html data-route> 的变化（site.js 与 <head> 内联脚本负责维护它）。
 * - 两张低分辨率画布（1 画布像素 = 1 个星星格子），由 CSS 按整数倍设备像素放大，格子边缘锐利，重绘很便宜。
 * - 名字、姓氏、照片、箴言、介绍框周围都不放星星；布局按当前尺寸确定性生成（同一尺寸每次相同）。
 *   名字上方放不下北斗时（手机）就不画，只留零散的星星。
 * - 平时每 100ms 检查一次，星星的级别没变就不重绘；光点、流星、入场、鼠标靠近时才逐帧画。
 *   面板切走、标签页隐藏、首页滚出视口时全部停下。
 * - 鼠标靠近时附近的星星会亮起来，靠近北斗时光点会跑一遍（只对精细指针）。
 * - prefers-reduced-motion：只画一张静止的星空。
 * - 无 JS：不生成星空层，页面照常可用。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var hero = document.getElementById('index');
  if (!hero || !root.classList.contains('js')) return;
  var first = hero.querySelector('.hero-first');
  var last = hero.querySelector('.hero-last');
  var photo = hero.querySelector('.hero-photo');
  var proverb = hero.querySelector('.hero-proverb');
  var intro = hero.querySelector('.hero-intro');
  if (!first || !last || !photo || !proverb || !intro) return;

  // 北斗七星，从斗柄到斗口：[x, y, 星等]。由 J2000 赤经赤纬做球极投影，再顺时针转 14°，单位是度
  var DIPPER = [
    [0.00, 6.35, 1.86],    // 摇光
    [5.87, 3.05, 2.04],    // 开阳
    [10.20, 3.72, 1.77],   // 玉衡
    [15.61, 4.10, 3.31],   // 天权
    [18.11, 7.89, 2.44],   // 天玑
    [25.66, 5.39, 2.37],   // 天璇
    [25.03, 0.00, 1.79]    // 天枢
  ];
  var DIPPER_W = 25.66, DIPPER_H = 7.89;
  var DIPPER_PATH = [0, 1, 2, 3, 4, 5, 6, 3];   // 最后回到天权，把斗口合上

  // 星形的每一级：[dx, dy, 不透明度]。闪烁就是在相邻两级之间跳，所以看起来是一格一格亮的
  var SHAPES = [
    star([], 0),
    star([0.5], 0),
    star([0.9, 0.38], 0),
    star([1, 0.72, 0.3], 0.34),
    star([1, 0.95, 0.6, 0.28], 0.6),
    star([1, 1, 0.82, 0.5, 0.24], 0.8)
  ];
  function star(arms, diag) {
    var cells = [[0, 0, 1]];
    arms.forEach(function (a, i) {
      var d = i + 1;
      cells.push([d, 0, a], [-d, 0, a], [0, d, a], [0, -d, a]);
    });
    if (diag) cells.push([1, 1, diag], [-1, 1, diag], [1, -1, diag], [-1, -1, diag]);
    return cells;
  }

  // 近处星星的大小（SHAPES 的级别）和颜色，轮流取用
  var SIZES = [2, 1, 1, 3, 1, 2, 1];
  var HUES = ['ink', 'accent', 'ink', 'ink', 'cool', 'ink', 'ink', 'ink', 'accent', 'ink', 'ink'];

  var STEP = 110;                       // 闪烁每一级停留的时间（ms）
  var TWINKLE = [0.5, 1, 1, 0.5];       // 一次闪烁的亮度台阶
  var IDLE = 100;                       // 平时多久检查一次（ms）
  var PULSE_TAIL = 14;                  // 光点拖尾的长度（格）
  var WAKE_R = 150;                     // 鼠标唤醒星星的半径（px）

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  function reduced() { return reducedQuery.matches; }

  var layer = null, far = null, near = null;   // far / near：{ el, ctx, cols, rows }
  var sky = null;                              // 当前布局（plan 的结果）
  var geom = null, layoutKey = '';
  var colors = {};
  var route = '', version = 0;
  var visible = true;                          // 首页是否在视口里

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  /* ── 伪随机：同一尺寸得到同一片星空 ─────────────────────── */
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

  /* ── 测量（首页坐标；用 offset 链，避开入场动画里的 transform） ── */
  function boxIn(el) {
    var x = 0, y = 0, n = el;
    while (n && n !== hero) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x0: x, y0: y, x1: x + el.offsetWidth, y1: y + el.offsetHeight };
  }

  // 箴言在宽屏上 width: 0（不参与列宽计算），文字宽度要用 Range 量
  function textBox(el) {
    var b = boxIn(el);
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var tr = range.getBoundingClientRect(), er = el.getBoundingClientRect();
      if (tr.width > 0) { b.x0 += tr.left - er.left; b.x1 = b.x0 + tr.width; }
    } catch (e) { /* 退回元素盒 */ }
    return b;
  }

  function measure() {
    var f = boxIn(first);
    f.y1 += (f.y1 - f.y0) * 0.17;               // 行高是 1，g / y 的下伸笔画超出元素盒
    return {
      W: hero.clientWidth, H: hero.clientHeight,
      dpr: window.devicePixelRatio || 1,
      first: f, last: boxIn(last), photo: boxIn(photo), proverb: textBox(proverb), intro: boxIn(intro)
    };
  }

  function keyOf(g) {
    return [g.W, g.H, g.dpr].concat(['first', 'last', 'photo', 'proverb', 'intro'].map(function (k) {
      var b = g[k];
      return [b.x0, b.y0, b.x1, b.y1].map(Math.round).join(':');
    })).join(',');
  }

  function grow(b, l, t, r, d) { return { x0: b.x0 - l, y0: b.y0 - t, x1: b.x1 + r, y1: b.y1 + d }; }
  function inside(b, x, y, m) { return x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m; }
  function hits(boxes, x, y, m) {
    for (var i = 0; i < boxes.length; i++) if (inside(boxes[i], x, y, m)) return true;
    return false;
  }

  /* ── 布局 ──────────────────────────────────────────────── */
  function plan(g) {
    var W = g.W, H = g.H;
    // 每个格子的 CSS 尺寸，对齐到整数设备像素
    var snapCell = function (v) { return Math.max(1, Math.round(v * g.dpr)) / g.dpr; };
    var cn = snapCell(W >= 2200 ? 4 : W > 1100 ? 3 : W > 640 ? 2.5 : 2);
    var cf = snapCell(W >= 2200 ? 3 : W > 640 ? 2 : 1.5);

    // 让开的区域。姓氏的视差方向和星星相反，留得多一些；照片连同右下错位的边框一起让开
    var text = [grow(g.first, 18, 14, 14, 10), grow(g.last, 24, 0, 30, 10),
                grow(g.proverb, 22, 16, 22, 14), grow(g.intro, 16, 14, 16, 14)];
    var solid = text.concat([grow(g.photo, 16, 16, 28, 28)]);
    var covered = 0;
    solid.forEach(function (b) {
      covered += Math.max(0, Math.min(W, b.x1) - Math.max(0, b.x0)) * Math.max(0, Math.min(H, b.y1) - Math.max(0, b.y0));
    });
    var free = Math.max(0, W * H - 0.9 * covered);

    var out = { cn: cn, cf: cf, text: text, dust: [], stars: [], dipper: null };
    var add = function (o) {
      o.e = 0;                                    // 被鼠标或光点唤醒的程度 0…1
      o.code = -1;
      out.stars.push(o);
      return o;
    };

    /* 北斗：名字上方、照片左边；放不下时放到照片上方；再放不下就不画 */
    var top = 24;
    var spots = [
      { x0: 24, x1: g.photo.x0 - 40, y0: top, y1: g.first.y0 - 6, cx: (g.first.x0 + g.first.x1) / 2 - 0.09 * (g.first.x1 - g.first.x0) },
      { x0: 24, x1: W - 24, y0: top, y1: Math.min(g.first.y0, g.photo.y0) - 24, cx: 0.4 * W }
    ].map(function (s) {
      s.k = Math.min((s.x1 - s.x0 - 24) / DIPPER_W, (s.y1 - s.y0 - 26) / DIPPER_H, W >= 1800 ? 17 : 15);
      return s;
    });
    var spot = spots[0].k >= spots[1].k ? spots[0] : spots[1];
    var dipperBox = null;
    if (spot.k >= 8.5) {
      var k = spot.k, w = DIPPER_W * k, h = DIPPER_H * k;
      var dx = clamp(spot.cx - w / 2, spot.x0 + 12, spot.x1 - 12 - w);
      var dy = spot.y0 + (spot.y1 - spot.y0 - h) * 0.5;
      dipperBox = { x0: dx, y0: dy, x1: dx + w, y1: dy + h };
      out.dipper = buildDipper(dx, dy, k, cn, add);
      out.dipper.box = dipperBox;
    }
    var keep = dipperBox ? solid.concat([grow(dipperBox, 30, 26, 30, 26)]) : solid;

    var r = rng(W * 7 + 29);

    /* 最亮的一颗，挂在箴言旁边：依次试几个位置，取第一个放得下的 */
    var p = g.proverb;
    var guide = [[p.x1 + 14, p.y0 - 24], [p.x0 - 42, p.y0 + 10], [p.x0 + 16, p.y0 - 36], [p.x1 + 40, p.y0 + 4]]
      .filter(function (c) {
        return c[0] > 24 && c[0] < W - 24 && c[1] > 22 && !hits([g.first, g.last, g.photo, g.intro], c[0], c[1], 5 * cn + 8);
      })[0];
    if (guide) {
      add({ near: true, x: cell(guide[0], cn), y: cell(guide[1], cn), base: 4, amp: 1, al: 1, c: 'accent',
            period: 5200, phase: 0, on: 1500 });
    }

    /* 星尘带：从左下升到右上，尽头是箴言 */
    var band = function (x, y) {
      var d = (y - H * (0.88 - 0.76 * x / W)) / (0.07 * H + 24);
      return Math.exp(-d * d);
    };
    scatter(Math.min(900, Math.round(free / 3400)), 6, keep, 8, function (x, y) { return 0.015 + 0.985 * band(x, y); }, function (x, y) {
      var u = r();
      out.dust.push({ x: cell(x, cf), y: cell(y, cf), al: 0.13 + 0.37 * u * u * (0.35 + 0.65 * band(x, y)), on: 200 + 1300 * x / W + 300 * r(),
                      e: 0, q: 0 });
    });

    /* 远处的小光点 */
    var high = function (x, y) { return 1 - 0.5 * y / H; };          // 越高越密
    scatter(Math.round(free / 19000), 46, keep, 10, high, function (x, y) {
      add({ near: false, x: cell(x, cf), y: cell(y, cf), base: 0, amp: 1, al: 0.35 + 0.4 * r(), c: r() < 0.12 ? 'cool' : 'ink',
            period: 7000 + 9000 * r(), phase: 16000 * r(), on: 300 + 1300 * r() });
    });

    /* 近处的四角星。大小和颜色按固定比例轮着来，不随机抽，免得某个尺寸下橙色扎堆 */
    scatter(Math.min(32, Math.round(free / (W > 640 ? 58000 : 17000))), Math.min(130, 0.16 * W), keep, 14, high, function (x, y, i) {
      add({ near: true, x: cell(x, cn), y: cell(y, cn), base: SIZES[i % SIZES.length], amp: 1, al: 0.6 + 0.3 * r(),
            c: HUES[i % HUES.length], period: 6000 + 8000 * r(), phase: 14000 * r(), on: 500 + 1300 * r() });
    }, W > 640 ? 30 : 12);

    return out;

    // 带权重的随机投点：每个点取若干可用候选里离同类最远的一个，松散均匀
    function scatter(n, gap, boxes, margin, weight, put, edge) {
      var pts = [], m = edge || 10;
      for (var i = 0; i < n; i++) {
        var best = null, bestD = -1;
        for (var tries = 0, found = 0; tries < 80 && found < 3; tries++) {
          var x = m + r() * (W - 2 * m), y = m + r() * (H - 2 * m);
          if (r() > weight(x, y) || hits(boxes, x, y, margin)) continue;
          if (guide && Math.abs(x - guide[0]) + Math.abs(y - guide[1]) < 14 * cn) continue;
          var d = Infinity;
          for (var j = 0; j < pts.length; j++) d = Math.min(d, Math.hypot(pts[j][0] - x, pts[j][1] - y));
          if (d < gap) continue;
          found++;
          if (d > bestD) { best = [x, y]; bestD = d; }
        }
        if (!best) continue;
        pts.push(best);
        put(best[0], best[1], pts.length - 1);
      }
    }
  }

  function cell(v, size) { return Math.round(v / size); }

  function buildDipper(x, y, k, cn, add) {
    var pts = DIPPER.map(function (d) { return { x: cell(x + d[0] * k, cn), y: cell(y + d[1] * k, cn), mag: d[2] }; });
    var stars = pts.map(function (q) {
      return add({ near: true, x: q.x, y: q.y, base: q.mag < 2.1 ? 3 : q.mag < 3 ? 2 : 1, amp: 1, al: q.mag < 3 ? 1 : 0.85, c: 'ink',
                   period: 9000 + 1700 * q.mag, phase: 5300 * q.mag, on: 0, at: -1 });
    });
    var dots = [], s = 0;                         // s：沿路径累计的格数
    for (var i = 0; i + 1 < DIPPER_PATH.length; i++) {
      var a = DIPPER_PATH[i], b = DIPPER_PATH[i + 1];
      if (stars[a].at < 0) stars[a].at = s;
      var line = lineCells(pts[a], pts[b]);
      var g0 = stars[a].base + 3, g1 = line.length - 1 - stars[b].base - 3;   // 离星星留一点空
      for (var j = g0; j <= g1; j += 3) dots.push({ x: line[j][0], y: line[j][1], s: s + j });
      s += line.length - 1;
    }
    return { stars: stars, dots: dots, len: s };
  }

  // Bresenham：两颗星之间经过的格子
  function lineCells(a, b) {
    var out = [], x = a.x, y = a.y;
    var dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y), sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1, err = dx + dy;
    for (;;) {
      out.push([x, y]);
      if (x === b.x && y === b.y) return out;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }

  /* ── 画布 ──────────────────────────────────────────────── */
  function ensureLayer() {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'pixel-stars';
    layer.setAttribute('aria-hidden', 'true');
    far = canvas('pixel-stars-far');
    near = canvas('pixel-stars-near');
    hero.insertBefore(layer, hero.firstChild);
  }
  function canvas(name) {
    var el = document.createElement('canvas');
    el.className = name;
    layer.appendChild(el);
    return { el: el, ctx: el.getContext('2d') };
  }
  function fit(c, size, g) {
    c.cols = Math.ceil(g.W / size);
    c.rows = Math.ceil(g.H / size);
    c.el.width = c.cols;
    c.el.height = c.rows;
    c.el.style.width = c.cols * size + 'px';
    c.el.style.height = c.rows * size + 'px';
  }

  function readColors() {
    var cs = window.getComputedStyle(layer);
    var get = function (name, fallback) { return cs.getPropertyValue(name).trim() || fallback; };
    colors = {
      ink: get('--ps-ink', '#9B9890'),
      accent: get('--ps-accent', '#D97757'),
      cool: get('--ps-cool', '#6A9BCC'),
      near: parseFloat(get('--ps-near', '1')) || 1,
      far: parseFloat(get('--ps-far', '1')) || 1
    };
  }

  function dot(ctx, x, y, alpha) {
    if (alpha < 0.02) return;
    ctx.globalAlpha = Math.min(1, alpha * (ctx === near.ctx ? colors.near : colors.far));
    ctx.fillRect(x, y, 1, 1);
  }

  /* ── 时间 ──────────────────────────────────────────────── */
  var t0 = 0;              // 入场开始的时刻
  var entered = 0;         // 入场结束的时刻
  var pulse = null;        // 光点：{ t, v }，从摇光跑到天枢再合上斗口
  var nextPulse = 0, pulseEnd = 0;
  var meteor = null;       // 流星：{ t, dur, x, y, dx, dy, len, tail }
  var nextMeteor = 0;
  var pointer = { inside: false, x: 0, y: 0 };
  var timer = 0, raf = 0, lastT = 0;
  var dirtyFar = true, dirtyNear = true;

  function running() { return route === 'index' && !!sky && visible && !document.hidden && !reduced(); }

  function stop() {
    window.clearTimeout(timer);
    if (raf) window.cancelAnimationFrame(raf);
    timer = raf = 0;
  }
  function kick() {
    if (raf || !running()) return;
    window.clearTimeout(timer);
    timer = 0;
    raf = window.requestAnimationFrame(tick);
  }

  function tick() {
    raf = 0;
    if (!running()) return;
    var now = performance.now();
    var dt = Math.min(200, now - lastT);
    lastT = now;

    var busy = now < entered;
    if (stepPulse(now)) busy = true;
    if (stepMeteor(now)) busy = true;
    if (stepWake(now, dt)) busy = true;
    sky.stars.forEach(function (s) {
      var code = stateOf(s, now);
      if (code === s.code) return;
      s.code = code;
      if (s.near) dirtyNear = true; else dirtyFar = true;
    });
    if (now < entered) dirtyFar = true;            // 星尘逐粒出现
    draw(now);
    if (busy) raf = window.requestAnimationFrame(tick);
    else timer = window.setTimeout(kick, IDLE);
  }

  // 星星此刻的亮度台阶 0…4（-1 = 还没点亮）；台阶不变就不用重绘
  function stateOf(s, now) {
    var te = now - t0 - s.on;
    if (te < 0) return -1;
    var boost = te < 3 * STEP ? 1 : 0;             // 刚点亮时先闪一下
    var u = (now + s.phase) % s.period;
    if (u < TWINKLE.length * STEP) boost = Math.max(boost, TWINKLE[Math.floor(u / STEP)]);
    return Math.round(4 * Math.max(boost, s.e));
  }

  /* 光点沿北斗的连线跑；经过的星星亮一下 */
  function stepPulse(now) {
    var d = sky.dipper;
    if (!d) return false;
    if (!pulse) {
      if (now < nextPulse) return false;
      pulse = { t: now, v: d.len / 2100 };
    }
    var s = (now - pulse.t) * pulse.v;
    d.stars.forEach(function (q) { if (s >= q.at && s < q.at + 5) q.e = 1; });
    dirtyNear = true;
    if (s > d.len + PULSE_TAIL) {
      d.stars[3].e = 1;
      pulse = null;
      pulseEnd = now;
      nextPulse = now + 12000 + 6000 * Math.random();
    }
    return true;
  }

  function stepMeteor(now) {
    if (!meteor) {
      if (now < nextMeteor) return false;
      nextMeteor = now + 10000 + 8000 * Math.random();
      meteor = launch(now);
      if (!meteor) return false;
    }
    dirtyNear = true;
    if (now - meteor.t > meteor.dur) meteor = null;
    return true;
  }

  // 随机找一条不穿过文字的航线；从右上往左下落，斜率约 1:2
  function launch(now) {
    var cn = sky.cn, W = near.cols, H = near.rows;
    if (geom.W <= 640) return null;                 // 手机上空隙太窄，放不下
    for (var i = 0; i < 60; i++) {
      var len = (0.3 - 0.15 * i / 60) * Math.min(geom.W, 1700) / cn;    // 先试长的，放不下再缩短
      var a = (24 + 10 * Math.random()) * Math.PI / 180;
      var dx = -Math.cos(a), dy = Math.sin(a);
      var x = W * (0.1 + 0.95 * Math.random()), y = H * 0.7 * Math.random();
      var ok = true;
      for (var j = 0; j <= 12 && ok; j++) {
        var px = (x + dx * len * j / 12) * cn, py = (y + dy * len * j / 12) * cn;
        if (hits(sky.text, px, py, 0) || inside(geom.photo, px, py, 20)) ok = false;
      }
      if (ok) return { t: now, dur: 700 + 250 * Math.random(), x: x, y: y, dx: dx, dy: dy, len: len, tail: Math.round(0.42 * len) };
    }
    return null;
  }

  /* 鼠标靠近的星星和星尘亮起来，离开后慢慢暗回去 */
  function stepWake(now, dt) {
    var on = pointer.inside && fineQuery.matches;
    var fall = Math.exp(-dt / 520), moving = false;
    var wake = function (s, size) {
      var target = on ? smooth(1.2 * (1 - Math.hypot(s.x * size - pointer.x, s.y * size - pointer.y) / WAKE_R)) : 0;
      if (target > s.e) s.e = Math.min(target, s.e + dt / 160);
      else s.e = Math.max(target, s.e * fall - 0.002);
      if (Math.abs(s.e - target) > 0.01) moving = true;
    };
    sky.stars.forEach(function (s) { wake(s, s.near ? sky.cn : sky.cf); });
    sky.dust.forEach(function (d) {
      wake(d, sky.cf);
      var q = Math.round(4 * d.e);
      if (q !== d.q) { d.q = q; dirtyFar = true; }
    });
    // 停在北斗上：光点跑一遍（两遍之间至少隔 2.5 秒）
    if (on && sky.dipper && !pulse && now > pulseEnd + 2500 && inside(sky.dipper.box, pointer.x, pointer.y, 20)) nextPulse = now;
    return moving;
  }

  /* ── 绘制 ──────────────────────────────────────────────── */
  function drawStar(ctx, s) {
    if (s.code < 0) return;
    var boost = s.code / 4;
    var shape = SHAPES[Math.min(SHAPES.length - 1, s.base + Math.round(boost * s.amp))];
    var al = s.al + (1 - s.al) * boost;
    ctx.fillStyle = colors[s.c];
    for (var i = 0; i < shape.length; i++) dot(ctx, s.x + shape[i][0], s.y + shape[i][1], al * shape[i][2]);
  }

  function draw(now) {
    if (dirtyFar) {
      var f = far.ctx;
      f.clearRect(0, 0, far.cols, far.rows);
      f.fillStyle = colors.ink;
      sky.dust.forEach(function (d) {
        if (now - t0 < d.on) return;
        dot(f, d.x, d.y, d.al + (0.95 - d.al) * d.q / 4);
        if (d.q === 4) for (var i = 1; i < 5; i++) dot(f, d.x + SHAPES[1][i][0], d.y + SHAPES[1][i][1], 0.4);   // 离得最近的变成小星星
      });
      sky.stars.forEach(function (s) { if (!s.near) drawStar(f, s); });
      dirtyFar = false;
    }
    if (dirtyNear) {
      var n = near.ctx;
      n.clearRect(0, 0, near.cols, near.rows);
      if (sky.dipper) drawLines(n, now);
      sky.stars.forEach(function (s) { if (s.near) drawStar(n, s); });
      if (meteor) drawMeteor(n, now);
      dirtyNear = false;
    }
  }

  function drawLines(ctx, now) {
    var head = pulse ? (now - pulse.t) * pulse.v : -1;
    var drawing = now < entered;                    // 入场时光点跑到哪，线就画到哪
    sky.dipper.dots.forEach(function (d) {
      if (drawing && d.s > head) return;
      var back = head - d.s;
      if (head >= 0 && back >= 0 && back < PULSE_TAIL) {
        ctx.fillStyle = colors.accent;
        dot(ctx, d.x, d.y, 1 - 0.6 * back / PULSE_TAIL);
      } else {
        ctx.fillStyle = colors.ink;
        dot(ctx, d.x, d.y, 0.34);
      }
    });
  }

  function drawMeteor(ctx, now) {
    var m = meteor, u = clamp((now - m.t) / m.dur, 0, 1);
    var head = m.len * u;
    var env = smooth(u / 0.2) * smooth((1 - u) / 0.35);
    ctx.fillStyle = colors.ink;
    var seen = '';
    for (var j = 0; j < m.tail && j <= head; j++) {
      var x = Math.round(m.x + m.dx * (head - j)), y = Math.round(m.y + m.dy * (head - j));
      var id = x + ',' + y;
      if (id === seen) continue;
      seen = id;
      // 越往后越稀：每个格子有固定的随机数，尾巴像是散成一粒一粒
      var h = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      if (h < 0.8 * j / m.tail) continue;
      dot(ctx, x, y, env * Math.pow(1 - j / m.tail, 1.15));
    }
    if (env > 0.5) {
      var hx = Math.round(m.x + m.dx * head), hy = Math.round(m.y + m.dy * head);
      dot(ctx, hx + 1, hy, 0.4 * env); dot(ctx, hx - 1, hy, 0.4 * env);
      dot(ctx, hx, hy + 1, 0.4 * env); dot(ctx, hx, hy - 1, 0.4 * env);
    }
  }

  /* ── 进入 / 离开 / 尺寸变化 ──────────────────────────────── */
  // animate：播放入场；resume：入场途中重排（字体刚加载完、窗口变了），接着原来的进度往下播
  function build(animate, resume) {
    stop();
    geom = measure();
    layoutKey = keyOf(geom);
    sky = plan(geom);
    fit(far, sky.cf, geom);
    fit(near, sky.cn, geom);
    readColors();
    var now = lastT = performance.now();
    var d = sky.dipper;
    pulse = meteor = null;
    dirtyFar = dirtyNear = true;
    if (animate && !reduced()) {
      if (!resume) t0 = now;
      entered = t0 + 2700;
      if (d) {
        pulse = { t: t0 + 350, v: d.len / 2100 };
        d.stars.forEach(function (s) { s.on = 350 + s.at / pulse.v; });
      }
      nextMeteor = t0 + 4200;
    } else {
      t0 = now - 60000;                             // 直接到入场结束后的样子
      entered = now;
      nextMeteor = now + 6000;
    }
    nextPulse = now + 14000;
    pulseEnd = now;
    if (reduced()) still(); else kick();
  }

  // 静止的一张：所有星星取平时的级别
  function still() {
    sky.stars.forEach(function (s) { s.code = 0; });
    dirtyFar = dirtyNear = true;
    draw(performance.now());
  }

  function enter() {
    var v = ++version;
    ensureLayer();
    // 名字、箴言的宽度取决于字体：等字体就绪再布局，最多等 700ms
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([fonts, new Promise(function (ok) { window.setTimeout(ok, 700); })]).then(function () {
      if (v !== version || !hero.offsetWidth) return;
      build(true);
    });
  }

  function leave() {
    var v = ++version;
    stop();
    // 面板淡出（220ms）之后再清空
    window.setTimeout(function () {
      if (v !== version || !layer) return;
      sky = null;
      layoutKey = '';
      far.ctx.clearRect(0, 0, far.cols || 0, far.rows || 0);
      near.ctx.clearRect(0, 0, near.cols || 0, near.rows || 0);
    }, 320);
  }

  // 主题或布局变了：先淡出，换好颜色 / 重排之后再淡入，星星不会突然跳位置。
  // 用 Web Animations：主题切换时 site.css 的 .theme-fade 会临时盖掉所有 CSS transition
  var fade = null;
  function refresh() {
    if (fade) fade.cancel();
    fade = null;
    if (route !== 'index' || !sky) return;
    if (reduced() || typeof layer.animate !== 'function') { update(); return; }
    fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
    fade.onfinish = function () {
      update();
      fade.cancel();
      fade = layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    };
  }
  function update() {
    if (route !== 'index' || !sky || !hero.offsetWidth) return;
    if (keyOf(measure()) !== layoutKey) { build(false); return; }
    readColors();
    if (reduced()) { still(); return; }
    dirtyFar = dirtyNear = true;
    kick();
  }

  var relayoutTimer = 0;
  function relayout() {
    window.clearTimeout(relayoutTimer);
    relayoutTimer = window.setTimeout(function () {
      if (route !== 'index' || !sky || !hero.offsetWidth || keyOf(measure()) === layoutKey) return;
      if (performance.now() < entered) build(true, true); else refresh();
    }, 140);
  }

  function sync() {
    var next = root.hasAttribute('data-panels-ready') ? root.getAttribute('data-route') : '';
    if (next === route) return;
    var prev = route;
    route = next;
    if (route === 'index') enter();
    else if (prev === 'index') leave();
  }

  hero.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch' || !layer || !geom) return;
    var b = hero.getBoundingClientRect();
    pointer.inside = true;
    pointer.x = e.clientX - b.left;
    pointer.y = e.clientY - b.top;
    if (!fineQuery.matches || reduced()) return;
    layer.style.setProperty('--sx', clamp(2 * pointer.x / b.width - 1, -1, 1).toFixed(3));
    layer.style.setProperty('--sy', clamp(2 * pointer.y / b.height - 1, -1, 1).toFixed(3));
    kick();
  }, { passive: true });
  function away() {
    pointer.inside = false;
    if (!layer) return;
    layer.style.setProperty('--sx', '0');
    layer.style.setProperty('--sy', '0');
    kick();
  }
  hero.addEventListener('pointerleave', away);
  window.addEventListener('blur', away);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else { lastT = performance.now(); kick(); }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) { lastT = performance.now(); kick(); } else stop();
    }).observe(hero);
  }

  new MutationObserver(function (list) {
    if (list.some(function (m) { return m.attributeName === 'data-theme'; })) refresh();
    sync();
  }).observe(root, { attributes: true, attributeFilter: ['data-route', 'data-panels-ready', 'data-theme'] });
  window.addEventListener('resize', relayout);
  document.addEventListener('myuin:langchange', relayout);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', relayout);   // 中文字体是异步加载的
  if ('ResizeObserver' in window) new ResizeObserver(relayout).observe(hero);
  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  [[dark, refresh], [reducedQuery, function () { if (sky && route === 'index') build(false); }]].forEach(function (p) {
    if (p[0].addEventListener) p[0].addEventListener('change', p[1]);
    else if (p[0].addListener) p[0].addListener(p[1]);
  });
  sync();
})();
