/* Myuin — 像素星空：首页（#index）、「关于」（#information）和「项目」（#projects）
 *
 * 首页，呼应箴言「循此苦旅，以达星辰」：
 * - 一条星尘带从左下斜着升到右上，尽头是箴言；箴言旁边挂着整片星空里最亮的一颗。
 * - 名字上方是北斗七星，位置按真实的赤经赤纬投影；连线是像素虚线，入场时由一个光点沿线点亮，之后隔一阵再跑一遍。
 *   名字上方放不下北斗时（手机）就不画，只留零散的星星。
 *
 * 关于，一片自然的繁星，没有图案：
 * - 暗的多、亮的少，疏密不均；一条银河从左下斜着升到右上，中间夹着暗带。星色也照真实的来：大多是白的，少数偏蓝或偏暖。
 * - 入场像入夜：亮星先出来，然后是暗星，最后是银河。
 * - 星星画在一张固定的「天图」上，以页面中线为准：窗口变宽、内容变高，只是多露出一些，已有的星星不动。
 * - 文字（包括时间线里展开的详情）盖到哪里，那里的星星就让开。
 *
 * 项目，点缀几颗，主角是卡片：
 * - 和「关于」同一种自然的星星，没有银河；电脑上密度不到首页的三分之一。
 * - 只留在空地里：标题旁、卡片之间、两侧留白。机器人贴纸（pixel-crowd.js）落脚的地方也让开，贴纸压在星空上面。
 *
 * 三处共用一套引擎（createSky）：
 * - 不改 site.js：只监听 <html data-route> 和时间线 aria-expanded 的变化（site.js 与 <head> 内联脚本负责维护它们），
 *   项目面板另外看一眼贴纸排好没有。
 * - 低分辨率画布（1 画布像素 = 1 个星星格子），由 CSS 按整数倍设备像素放大，格子边缘锐利，重绘很便宜。
 *   星尘、远处的星、近处的星各一张：平时只有后两张在闪，粒数最多的星尘不用跟着重画。
 * - 布局是确定性的：同一尺寸每次相同。文字和照片周围不放星星；偶尔划过一颗流星，尾巴散成像素（窗口里得有一片空地才飞得开）。
 * - 平时每 100ms 检查一次，星星的级别没变就不重绘；光点、流星、入场、鼠标靠近时才逐帧画。
 *   面板切走、标签页隐藏、面板滚出视口时全部停下。
 * - 鼠标靠近时附近的星星会亮起来，靠近北斗时光点会跑一遍（只对精细指针）。
 * - prefers-reduced-motion：只画一张静止的星空。
 * - 无 JS：不生成星空层，页面照常可用。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList.contains('js')) return;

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

  var STEP = 110;                       // 闪烁每一级停留的时间（ms）
  var TWINKLE = [0.5, 1, 1, 0.5];       // 一次闪烁的亮度台阶
  var IDLE = 100;                       // 平时多久检查一次（ms）
  var PULSE_TAIL = 14;                  // 光点拖尾的长度（格）
  var REST = 2500;                      // 鼠标停在北斗上时，光点两遍之间至少隔多久（ms）
  var WAKE_R = 150;                     // 鼠标唤醒星星的半径（px）

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  function reduced() { return reducedQuery.matches; }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function cell(v, size) { return Math.round(v / size); }

  // 伪随机：同一尺寸得到同一片星空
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

  /* ── 盒子（以面板左上角为原点） ──────────────────────────── */
  // 用 offset 链量，避开入场动画里的 transform
  function boxIn(host, el) {
    var x = 0, y = 0, n = el;
    while (n && n !== host) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x0: x, y0: y, x1: x + el.offsetWidth, y1: y + el.offsetHeight };
  }

  // 只量文字本身的宽度：元素盒可能是 0（宽屏上的箴言）或者占满整列（标题）
  function textBox(host, el) {
    var b = boxIn(host, el);
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var tr = range.getBoundingClientRect(), er = el.getBoundingClientRect();
      if (tr.width > 0) { b.x0 += tr.left - er.left; b.x1 = b.x0 + tr.width; }
    } catch (e) { /* 退回元素盒 */ }
    return b;
  }

  function boxKey(b) { return [b.x0, b.y0, b.x1, b.y1].map(Math.round).join(':'); }
  function grow(b, l, t, r, d) { return { x0: b.x0 - l, y0: b.y0 - t, x1: b.x1 + r, y1: b.y1 + d }; }
  function inside(b, x, y, m) { return x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m; }
  function hits(boxes, x, y, m) {
    for (var i = 0; i < boxes.length; i++) if (inside(boxes[i], x, y, m)) return true;
    return false;
  }
  // W × H 里没被盒子盖住的面积；盒子可能互相重叠，所以只按九成扣
  function freeArea(W, H, boxes) {
    var covered = 0;
    boxes.forEach(function (b) {
      covered += Math.max(0, Math.min(W, b.x1) - Math.max(0, b.x0)) * Math.max(0, Math.min(H, b.y1) - Math.max(0, b.y0));
    });
    return Math.max(0, W * H - 0.9 * covered);
  }

  /* ── 布局用的零件 ──────────────────────────────────────── */
  function blankSky(g, H) {
    // 每个格子的 CSS 尺寸，对齐到整数设备像素
    var snapCell = function (v) { return Math.max(1, Math.round(v * g.dpr)) / g.dpr; };
    return {
      cn: snapCell(g.W >= 2200 ? 4 : g.W > 1100 ? 3 : g.W > 640 ? 2.5 : 2),
      cf: snapCell(g.W >= 2200 ? 3 : g.W > 640 ? 2 : 1.5),
      H: H,                       // 画布高度（px）
      stars: [], dust: [],
      figures: [],                // 星座
      text: [],                   // 流星不能穿过的地方
      enter: 2700,                // 入场多久（ms）
      meteor: [4200, 10000, 8000] // 第一颗流星什么时候来；之后每隔多久，再加多少随机
    };
  }
  function addStar(sky, o) {
    o.e = 0;                      // 被鼠标或光点唤醒的程度 0…1
    o.v = 1;                      // 让开文字时降到 0
    o.code = -1;
    sky.stars.push(o);
    return o;
  }

  // 带权重的随机投点：每个点取若干可用候选里离同类最远的一个，松散均匀
  function scatterer(r, W, H, skip) {
    return function (n, gap, boxes, margin, weight, put, edge) {
      var pts = [], m = edge || 10;
      for (var i = 0; i < n; i++) {
        var best = null, bestD = -1;
        for (var tries = 0, found = 0; tries < 80 && found < 3; tries++) {
          var x = m + r() * (W - 2 * m), y = m + r() * (H - 2 * m);
          if (r() > weight(x, y) || hits(boxes, x, y, margin)) continue;
          if (skip && skip(x, y)) continue;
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
    };
  }

  // 一个星座。sign.stars 是每颗星的 [x, y]，单位是度；sign.path 是光点走的路线；look(i) 决定每颗星的样子
  function addFigure(sky, sign, x, y, k, look) {
    var cn = sky.cn;
    var pts = sign.stars.map(function (d) { return { x: cell(x + d[0] * k, cn), y: cell(y + d[1] * k, cn) }; });
    var stars = pts.map(function (q, i) {
      var o = look(i);
      o.near = true;
      o.x = q.x;
      o.y = q.y;
      o.on = 0;
      o.at = -1;                                  // 光点第一次经过时走了几格
      return addStar(sky, o);
    });
    var dots = [], s = 0;                         // s：沿路径累计的格数
    for (var i = 0; i + 1 < sign.path.length; i++) {
      var a = sign.path[i], b = sign.path[i + 1];
      if (stars[a].at < 0) stars[a].at = s;
      var line = lineCells(pts[a], pts[b]), air = line.length < 18 ? 2 : 3;   // 离星星留一点空，短边留得少些
      var g0 = stars[a].base + air, g1 = line.length - 1 - stars[b].base - air;
      for (var j = g0 + Math.floor(((g1 - g0) % 3) / 2); j <= g1; j += 3) dots.push({ x: line[j][0], y: line[j][1], s: s + j });
      s += line.length - 1;
    }
    var last = stars[sign.path[sign.path.length - 1]];
    if (last.at < 0) last.at = s;                 // 路线不回头时，终点只在最后经过一次
    var f = {
      stars: stars, dots: dots, len: s, last: last,
      box: { x0: x, y0: y, x1: x + sign.w * k, y1: y + sign.h * k },
      start: 350, run: 2100,                      // 入场时什么时候开始画、画多久（ms）
      lap: 2100,                                  // 之后光点跑一遍多久（ms）
      pulse: null, end: 0, lit: 0                 // 光点；上一遍结束的时刻；连线画完的时刻
    };
    sky.figures.push(f);
    return f;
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

  /* ── 天图：「关于」和「项目」的自然繁星 ────────────────────── */
  // 平滑的随机起伏，0…1：星星因此疏密不均，银河有明有暗
  var lattice = [], seed = rng(20261225);
  while (lattice.length < 1024) lattice.push(seed());
  function noise(x, y) {
    var i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
    var at = function (a, b) { return lattice[(a * 57 + b * 131) & 1023]; };
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  }
  // 星色照真实的来：大多是白的，少数偏蓝或偏暖
  function hue(r) { var h = r(); return h < 0.2 ? 'cool' : h < 0.36 ? 'warm' : 'ink'; }

  // 以页面中线为 x = 0，切成一块块，每块自己定种子：窗口怎么变，同一块里的星星都一样
  function skyMap(out, W, room) {
    return {
      tiles: function (size, salt, put) {
        for (var j = 0; j * size < out.H; j++) {
          for (var i = Math.floor(-W / 2 / size); i * size < W / 2; i++) put(rng(salt + 7919 * i + 104729 * j), i * size, j * size);
        }
      },
      place: function (x, y, size, star) {
        x += W / 2;
        if (x < 6 || x > W - 6 || hits(room, x, y, 0)) return;
        star.x = cell(x, size);
        star.y = cell(y, size);
        if (star.period) addStar(out, star); else out.dust.push(star);
      }
    };
  }

  /* ── 引擎：管画布、时间和事件，画什么由 scene 决定 ─────────────
   * scene.measure()      量出布局需要的盒子，至少有 W / H / dpr；有照片的再给 photo，流星要绕开它
   * scene.key(g)         布局的依据；没变就不重排
   * scene.plan(g)        排出星空（blankSky 的样子）
   * scene.cover(sky)     可选：文字盖到了哪些星星，写到它们的 hid 上
   * scene.watch(touch)   可选：文字的位置变了就调用 touch
   */
  function createSky(host, scene) {
    var id = host.getAttribute('data-panel');
    var layer = null, dust = null, far = null, near = null;   // 三张画布：{ el, ctx, cols, rows }
    var sky = null;                              // 当前布局（scene.plan 的结果）
    var geom = null, layoutKey = '';
    var colors = {};
    var route = '', version = 0;
    var visible = true;                          // 面板是否在视口里

    /* ── 画布 ────────────────────────────────────────────── */
    function ensureLayer() {
      if (layer) return;
      layer = document.createElement('div');
      layer.className = 'pixel-stars';
      layer.setAttribute('aria-hidden', 'true');
      dust = canvas('pixel-stars-far');
      far = canvas('pixel-stars-far');
      near = canvas('pixel-stars-near');
      host.insertBefore(layer, host.firstChild);
      host.classList.add('has-stars');
    }
    function canvas(name) {
      var el = document.createElement('canvas');
      el.className = name;
      layer.appendChild(el);
      return { el: el, ctx: el.getContext('2d') };
    }
    function fit(c, size) {
      c.cols = Math.ceil(geom.W / size);
      c.rows = Math.ceil(sky.H / size);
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
        warm: get('--ps-warm', '#D9A066'),
        near: parseFloat(get('--ps-near', '1')) || 1,
        far: parseFloat(get('--ps-far', '1')) || 1
      };
    }

    function dot(ctx, x, y, alpha) {
      if (alpha < 0.02) return;
      ctx.globalAlpha = Math.min(1, alpha * (ctx === near.ctx ? colors.near : colors.far));
      ctx.fillRect(x, y, 1, 1);
    }

    /* ── 时间 ────────────────────────────────────────────── */
    var t0 = 0;              // 入场开始的时刻
    var entered = 0;         // 入场结束的时刻
    var nextRun = 0, turn = 0;   // 下一次光点什么时候跑、轮到哪个星座
    var over = null;         // 鼠标停在哪个星座上
    var meteor = null;       // 流星：{ t, dur, x, y, dx, dy, len, tail }
    var nextMeteor = 0;
    var pointer = { inside: false, x: 0, y: 0, cx: 0, cy: 0 };
    var timer = 0, raf = 0, lastT = 0;
    var dirtyDust = true, dirtyFar = true, dirtyNear = true;
    function redraw() { dirtyDust = dirtyFar = dirtyNear = true; }

    function running() { return route === id && !!sky && visible && !document.hidden && !reduced(); }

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
      if (stepFigures(now)) busy = true;
      if (stepMeteor(now)) busy = true;
      if (stepWake(now, dt)) busy = true;
      sky.stars.forEach(function (s) {
        var code = stateOf(s, now);
        if (code === s.code) return;
        s.code = code;
        if (!s.v) return;                          // 让开了，看不见，不用重画
        if (s.near) dirtyNear = true; else dirtyFar = true;
      });
      if (now < entered) dirtyDust = true;         // 星尘逐粒出现
      draw(now);
      if (busy) raf = window.requestAnimationFrame(tick);
      else timer = window.setTimeout(kick, IDLE);
    }

    // 星星此刻的亮度台阶 0…4（-1 = 还没点亮）；台阶不变就不用重绘
    function stateOf(s, now) {
      var te = now - t0 - s.on;
      if (te < 0) return -1;
      var boost = te < 3 * STEP ? 1 : 0;           // 刚点亮时先闪一下
      var u = (now + s.phase) % s.period;
      if (u < TWINKLE.length * STEP) boost = Math.max(boost, TWINKLE[Math.floor(u / STEP)]);
      return Math.round(4 * Math.max(boost, s.e));
    }

    /* 光点沿星座的连线跑，经过的星星亮一下 */
    function stepFigures(now) {
      var busy = false, figs = sky.figures;
      if (figs.length && now >= nextRun) {
        run(figs[turn++ % figs.length], now);
        nextRun = now + 14000 + 6000 * Math.random();
      }
      figs.forEach(function (f) {
        if (!f.pulse) return;
        var s = (now - f.pulse.t) * f.pulse.v;
        f.stars.forEach(function (q) { if (q.at > f.pulse.s && q.at <= s) q.e = 1; });
        f.pulse.s = s;
        dirtyNear = busy = true;
        if (s > f.len + PULSE_TAIL) {
          f.last.e = 1;
          f.pulse = null;
          f.end = now;
        }
      });
      return busy;
    }
    function run(f, now) {
      if (!f.pulse) f.pulse = { t: now, v: f.len / f.lap, s: -1 };
    }

    function stepMeteor(now) {
      if (!meteor) {
        if (now < nextMeteor) return false;
        nextMeteor = now + sky.meteor[1] + sky.meteor[2] * Math.random();
        meteor = launch(now);
        if (!meteor) return false;
      }
      dirtyNear = true;
      if (now - meteor.t > meteor.dur) meteor = null;
      return true;
    }

    // 随机找一条不穿过文字的航线；从右上往左下落，斜率约 1:2
    function launch(now) {
      var cn = sky.cn, W = near.cols, view = host.getBoundingClientRect();
      var top = Math.max(0, -view.top), seen = Math.min(geom.H, window.innerHeight - view.top) - top;   // 面板露在窗口里的那一段
      if (geom.W <= 640) return null;               // 手机上空隙太窄，放不下
      for (var i = 0; i < 60; i++) {
        var len = (0.3 - 0.15 * i / 60) * Math.min(geom.W, 1700) / cn;    // 先试长的，放不下再缩短
        var a = (24 + 10 * Math.random()) * Math.PI / 180;
        var dx = -Math.cos(a), dy = Math.sin(a);
        var x = W * (0.1 + 0.95 * Math.random()), y = (top + seen * 0.7 * Math.random()) / cn;
        var ok = true;
        for (var j = 0; j <= 12 && ok; j++) {
          var px = (x + dx * len * j / 12) * cn, py = (y + dy * len * j / 12) * cn;
          if (hits(sky.text, px, py, 0) || (geom.photo && inside(geom.photo, px, py, 20))) ok = false;
        }
        if (ok) return { t: now, dur: 700 + 250 * Math.random(), x: x, y: y, dx: dx, dy: dy, len: len, tail: Math.round(0.42 * len) };
      }
      return null;
    }

    /* 鼠标靠近的星星和星尘亮起来，离开后慢慢暗回去；文字盖过来的先让开 */
    function stepWake(now, dt) {
      var on = pointer.inside && fineQuery.matches;
      var fall = Math.exp(-dt / 520), moving = false;
      // 返回 true：让开的程度变了，要重画
      var wake = function (s, size) {
        var target = on ? smooth(1.2 * (1 - Math.hypot(s.x * size - pointer.x, s.y * size - pointer.y) / WAKE_R)) : 0;
        if (target > s.e) s.e = Math.min(target, s.e + dt / 160);
        else s.e = Math.max(target, s.e * fall - 0.002);
        if (Math.abs(s.e - target) > 0.01) moving = true;
        var v = s.hid ? 0 : 1;
        if (s.v === v) return false;
        s.v = v ? Math.min(1, s.v + dt / 300) : Math.max(0, s.v - dt / 160);
        return moving = true;
      };
      sky.stars.forEach(function (s) {
        if (!wake(s, s.near ? sky.cn : sky.cf)) return;
        if (s.near) dirtyNear = true; else dirtyFar = true;
      });
      sky.dust.forEach(function (d) {
        var q = d.q;
        if (wake(d, sky.cf)) dirtyDust = true;
        d.q = Math.round(4 * d.e);
        if (d.q !== q) dirtyDust = true;
      });
      over = on ? sky.figures.filter(function (f) { return inside(f.box, pointer.x, pointer.y, 20); })[0] : null;
      if (over && now > over.end + REST) run(over, now);
      return moving;
    }

    /* ── 绘制 ────────────────────────────────────────────── */
    function drawStar(ctx, s) {
      if (s.code < 0 || !s.v) return;
      var boost = s.code / 4;
      var shape = SHAPES[Math.min(SHAPES.length - 1, s.base + Math.round(boost))];
      var al = (s.al + (1 - s.al) * boost) * s.v;
      ctx.fillStyle = colors[s.c];
      for (var i = 0; i < shape.length; i++) dot(ctx, s.x + shape[i][0], s.y + shape[i][1], al * shape[i][2]);
    }

    function draw(now) {
      if (dirtyDust) {
        var c = dust.ctx;
        c.clearRect(0, 0, dust.cols, dust.rows);
        c.fillStyle = colors.ink;
        sky.dust.forEach(function (d) {
          if (now - t0 < d.on || !d.v) return;
          dot(c, d.x, d.y, (d.al + (0.95 - d.al) * d.q / 4) * d.v);
          if (d.q === 4) for (var i = 1; i < 5; i++) dot(c, d.x + SHAPES[1][i][0], d.y + SHAPES[1][i][1], 0.4 * d.v);   // 离得最近的变成小星星
        });
        dirtyDust = false;
      }
      if (dirtyFar) {
        far.ctx.clearRect(0, 0, far.cols, far.rows);
        sky.stars.forEach(function (s) { if (!s.near) drawStar(far.ctx, s); });
        dirtyFar = false;
      }
      if (dirtyNear) {
        var n = near.ctx;
        n.clearRect(0, 0, near.cols, near.rows);
        sky.figures.forEach(function (g) { drawLines(n, now, g); });
        sky.stars.forEach(function (s) { if (s.near) drawStar(n, s); });
        if (meteor) drawMeteor(n, now);
        dirtyNear = false;
      }
    }

    function drawLines(ctx, now, f) {
      var head = f.pulse ? (now - f.pulse.t) * f.pulse.v : -1;
      var drawing = now < f.lit;                    // 入场时光点跑到哪，线就画到哪
      f.dots.forEach(function (d) {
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
        var at = x + ',' + y;
        if (at === seen) continue;
        seen = at;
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

    /* ── 进入 / 离开 / 尺寸变化 ────────────────────────────── */
    // animate：播放入场；resume：入场途中重排（字体刚加载完、窗口变了），接着原来的进度往下播
    function build(animate, resume) {
      stop();
      geom = scene.measure();
      layoutKey = scene.key(geom);
      sky = scene.plan(geom);
      fit(dust, sky.cf);
      fit(far, sky.cf);
      fit(near, sky.cn);
      readColors();
      var now = lastT = performance.now();
      over = meteor = null;
      redraw();
      if (animate && !reduced()) {
        if (!resume) t0 = now;
        entered = t0 + sky.enter;
        sky.figures.forEach(function (f) {
          var t = t0 + f.start, v = f.len / f.run;
          f.pulse = { t: t, v: v, s: resume ? (now - t) * v : -1 };
          f.lit = t + f.run;
          f.stars.forEach(function (s) { s.on = f.start + s.at / v; });
        });
        nextMeteor = t0 + sky.meteor[0];
      } else {
        t0 = now - 60000;                           // 直接到入场结束后的样子
        entered = now;
        nextMeteor = now + sky.meteor[0] + 1800;
      }
      nextRun = now + 14000;
      sky.figures.forEach(function (f) { f.end = now; });
      cover();
      settle();
      if (reduced()) still(); else kick();
    }

    function cover() { if (scene.cover) scene.cover(sky); }

    // 让开文字直接到位，不渐变
    function settle() {
      sky.stars.concat(sky.dust).forEach(function (s) { s.v = s.hid ? 0 : 1; });
    }

    // 静止的一张：所有星星取平时的级别
    function still() {
      settle();
      sky.stars.forEach(function (s) { s.code = 0; });
      redraw();
      draw(performance.now());
    }

    // 文字的位置变了（展开、收起）
    function touch() {
      if (route !== id || !sky) return;
      cover();
      if (reduced()) still(); else kick();
    }

    function enter() {
      var v = ++version;
      ensureLayer();
      // 文字的宽度取决于字体：等字体就绪再布局，最多等 700ms
      var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      Promise.race([fonts, new Promise(function (ok) { window.setTimeout(ok, 700); })]).then(function () {
        if (v !== version || !host.offsetWidth) return;
        build(true);
      });
    }

    function leave() {
      var v = ++version;
      stop();
      over = null;
      // 面板淡出（220ms）之后再清空
      window.setTimeout(function () {
        if (v !== version || !layer) return;
        sky = null;
        layoutKey = '';
        [dust, far, near].forEach(function (c) { c.ctx.clearRect(0, 0, c.cols || 0, c.rows || 0); });
      }, 320);
    }

    // 主题或布局变了：先淡出，换好颜色 / 重排之后再淡入，星星不会突然跳位置。
    // 用 Web Animations：主题切换时 site.css 的 .theme-fade 会临时盖掉所有 CSS transition
    var fade = null;
    function refresh() {
      if (fade) fade.cancel();
      fade = null;
      if (route !== id || !sky) return;
      if (reduced() || typeof layer.animate !== 'function') { update(); return; }
      fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
      fade.onfinish = function () {
        update();
        fade.cancel();
        fade = layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      };
    }
    // 当前布局对这个尺寸还适用吗。面板变高（展开了一行）不算变，只要画布还盖得住
    function fits(g) { return scene.key(g) === layoutKey && g.H <= sky.H; }
    function update() {
      if (route !== id || !sky || !host.offsetWidth) return;
      if (!fits(scene.measure())) { build(false); return; }
      readColors();
      cover();
      if (reduced()) { still(); return; }
      redraw();
      kick();
    }

    var relayoutTimer = 0;
    function relayout() {
      window.clearTimeout(relayoutTimer);
      relayoutTimer = window.setTimeout(function () {
        if (route !== id || !sky || !host.offsetWidth) return;
        var g = scene.measure();
        if (fits(g)) { geom = g; touch(); return; }
        if (performance.now() < entered) build(true, true); else refresh();
      }, 140);
    }

    function sync() {
      var next = root.hasAttribute('data-panels-ready') ? root.getAttribute('data-route') : '';
      if (next === route) return;
      var prev = route;
      route = next;
      if (route === id) enter();
      else if (prev === id) leave();
    }

    function locate() {
      var b = host.getBoundingClientRect();
      pointer.x = pointer.cx - b.left;
      pointer.y = pointer.cy - b.top;
      if (!fineQuery.matches || reduced()) return;
      // 上下按面板露在窗口里的那一段算：项目面板很长，滚动时星星不该跟着晃
      var top = Math.max(0, b.top), seen = Math.max(1, Math.min(window.innerHeight, b.bottom) - top);
      layer.style.setProperty('--sx', clamp(2 * pointer.x / b.width - 1, -1, 1).toFixed(3));
      layer.style.setProperty('--sy', clamp(2 * (pointer.cy - top) / seen - 1, -1, 1).toFixed(3));
      kick();
    }
    host.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' || !layer || !geom) return;
      pointer.inside = true;
      pointer.cx = e.clientX;
      pointer.cy = e.clientY;
      locate();
    }, { passive: true });
    window.addEventListener('scroll', function () { if (pointer.inside && route === id) locate(); }, { passive: true });
    function away() {
      pointer.inside = false;
      if (!layer) return;
      layer.style.setProperty('--sx', '0');
      layer.style.setProperty('--sy', '0');
      kick();
    }
    host.addEventListener('pointerleave', away);
    window.addEventListener('blur', away);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else { lastT = performance.now(); kick(); }
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (visible) { lastT = performance.now(); kick(); } else stop();
      }).observe(host);
    }

    new MutationObserver(function (list) {
      if (list.some(function (m) { return m.attributeName === 'data-theme'; })) refresh();
      sync();
    }).observe(root, { attributes: true, attributeFilter: ['data-route', 'data-panels-ready', 'data-theme'] });
    window.addEventListener('resize', relayout);
    document.addEventListener('myuin:langchange', relayout);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', relayout);   // 中文字体是异步加载的
    if ('ResizeObserver' in window) new ResizeObserver(relayout).observe(host);
    var dark = window.matchMedia('(prefers-color-scheme: dark)');
    [[dark, refresh], [reducedQuery, function () { if (sky && route === id) build(false); }]].forEach(function (p) {
      if (p[0].addEventListener) p[0].addEventListener('change', p[1]);
      else if (p[0].addListener) p[0].addListener(p[1]);
    });
    if (scene.watch) scene.watch(touch);
    sync();
  }

  /* ── 首页 ──────────────────────────────────────────────── */
  function homeScene(hero) {
    var first = hero.querySelector('.hero-first');
    var last = hero.querySelector('.hero-last');
    var photo = hero.querySelector('.hero-photo');
    var proverb = hero.querySelector('.hero-proverb');
    var intro = hero.querySelector('.hero-intro');
    if (!first || !last || !photo || !proverb || !intro) return null;

    // 北斗七星，从斗柄到斗口。由 J2000 赤经赤纬做球极投影，再顺时针转 14°，单位是度
    var DIPPER = {
      w: 25.66, h: 7.89,
      stars: [
        [0.00, 6.35, 1.86],    // 摇光
        [5.87, 3.05, 2.04],    // 开阳
        [10.20, 3.72, 1.77],   // 玉衡
        [15.61, 4.10, 3.31],   // 天权
        [18.11, 7.89, 2.44],   // 天玑
        [25.66, 5.39, 2.37],   // 天璇
        [25.03, 0.00, 1.79]    // 天枢
      ],
      path: [0, 1, 2, 3, 4, 5, 6, 3]   // 最后回到天权，把斗口合上
    };
    // 近处星星的大小（SHAPES 的级别）和颜色，轮流取用
    var SIZES = [2, 1, 1, 3, 1, 2, 1];
    var HUES = ['ink', 'accent', 'ink', 'ink', 'cool', 'ink', 'ink', 'ink', 'accent', 'ink', 'ink'];

    function measure() {
      var f = boxIn(hero, first);
      f.y1 += (f.y1 - f.y0) * 0.17;             // 行高是 1，g / y 的下伸笔画超出元素盒
      return {
        W: hero.clientWidth, H: hero.clientHeight,
        dpr: window.devicePixelRatio || 1,
        first: f, last: boxIn(hero, last), photo: boxIn(hero, photo), proverb: textBox(hero, proverb), intro: boxIn(hero, intro)
      };
    }
    function key(g) {
      return [g.W, g.H, g.dpr].concat([g.first, g.last, g.photo, g.proverb, g.intro].map(boxKey)).join(',');
    }

    function plan(g) {
      var W = g.W, H = g.H;
      var out = blankSky(g, H), cn = out.cn, cf = out.cf;

      // 让开的区域。姓氏的视差方向和星星相反，留得多一些；照片连同右下错位的边框一起让开
      out.text = [grow(g.first, 18, 14, 14, 10), grow(g.last, 24, 0, 30, 10),
                  grow(g.proverb, 22, 16, 22, 14), grow(g.intro, 16, 14, 16, 14)];
      var solid = out.text.concat([grow(g.photo, 16, 16, 28, 28)]);
      var free = freeArea(W, H, solid);

      /* 北斗：名字上方、照片左边；放不下时放到照片上方；再放不下就不画 */
      var top = 24;
      var spots = [
        { x0: 24, x1: g.photo.x0 - 40, y0: top, y1: g.first.y0 - 6, cx: (g.first.x0 + g.first.x1) / 2 - 0.09 * (g.first.x1 - g.first.x0) },
        { x0: 24, x1: W - 24, y0: top, y1: Math.min(g.first.y0, g.photo.y0) - 24, cx: 0.4 * W }
      ].map(function (s) {
        s.k = Math.min((s.x1 - s.x0 - 24) / DIPPER.w, (s.y1 - s.y0 - 26) / DIPPER.h, W >= 1800 ? 17 : 15);
        return s;
      });
      var spot = spots[0].k >= spots[1].k ? spots[0] : spots[1];
      var keep = solid;
      if (spot.k >= 8.5) {
        var k = spot.k, w = DIPPER.w * k, h = DIPPER.h * k;
        var dipper = addFigure(out, DIPPER, clamp(spot.cx - w / 2, spot.x0 + 12, spot.x1 - 12 - w), spot.y0 + (spot.y1 - spot.y0 - h) * 0.5, k, function (i) {
          var mag = DIPPER.stars[i][2];
          return { base: mag < 2.1 ? 3 : mag < 3 ? 2 : 1, al: mag < 3 ? 1 : 0.85, c: 'ink', period: 9000 + 1700 * mag, phase: 5300 * mag };
        });
        keep = solid.concat([grow(dipper.box, 30, 26, 30, 26)]);
      }

      /* 最亮的一颗，挂在箴言旁边：依次试几个位置，取第一个放得下的 */
      var p = g.proverb;
      var guide = [[p.x1 + 14, p.y0 - 24], [p.x0 - 42, p.y0 + 10], [p.x0 + 16, p.y0 - 36], [p.x1 + 40, p.y0 + 4]]
        .filter(function (c) {
          return c[0] > 24 && c[0] < W - 24 && c[1] > 22 && !hits([g.first, g.last, g.photo, g.intro], c[0], c[1], 5 * cn + 8);
        })[0];
      if (guide) {
        addStar(out, { near: true, x: cell(guide[0], cn), y: cell(guide[1], cn), base: 4, al: 1, c: 'accent',
                       period: 5200, phase: 0, on: 1500 });
      }

      var r = rng(W * 7 + 29);
      var scatter = scatterer(r, W, H, function (x, y) {
        return guide && Math.abs(x - guide[0]) + Math.abs(y - guide[1]) < 14 * cn;
      });

      /* 星尘带：从左下升到右上，尽头是箴言 */
      var band = function (x, y) {
        var d = (y - H * (0.88 - 0.76 * x / W)) / (0.07 * H + 24);
        return Math.exp(-d * d);
      };
      scatter(Math.min(900, Math.round(free / 3400)), 6, keep, 8, function (x, y) { return 0.015 + 0.985 * band(x, y); }, function (x, y) {
        var u = r();
        out.dust.push({ x: cell(x, cf), y: cell(y, cf), al: 0.13 + 0.37 * u * u * (0.35 + 0.65 * band(x, y)), on: 200 + 1300 * x / W + 300 * r(),
                        e: 0, q: 0, v: 1 });
      });

      /* 远处的小光点 */
      var high = function (x, y) { return 1 - 0.5 * y / H; };          // 越高越密
      scatter(Math.round(free / 19000), 46, keep, 10, high, function (x, y) {
        addStar(out, { near: false, x: cell(x, cf), y: cell(y, cf), base: 0, al: 0.35 + 0.4 * r(), c: r() < 0.12 ? 'cool' : 'ink',
                       period: 7000 + 9000 * r(), phase: 16000 * r(), on: 300 + 1300 * r() });
      });

      /* 近处的四角星。大小和颜色按固定比例轮着来，不随机抽，免得某个尺寸下橙色扎堆 */
      scatter(Math.min(32, Math.round(free / (W > 640 ? 58000 : 17000))), Math.min(130, 0.16 * W), keep, 14, high, function (x, y, i) {
        addStar(out, { near: true, x: cell(x, cn), y: cell(y, cn), base: SIZES[i % SIZES.length], al: 0.6 + 0.3 * r(),
                       c: HUES[i % HUES.length], period: 6000 + 8000 * r(), phase: 14000 * r(), on: 500 + 1300 * r() });
      }, W > 640 ? 30 : 12);

      return out;
    }

    return { measure: measure, key: key, plan: plan };
  }

  /* ── 关于 ──────────────────────────────────────────────── */
  function aboutScene(panel) {
    var photo = panel.querySelector('.about-photo');
    var timeline = panel.querySelector('.timeline');
    var node = panel.querySelector('.tl-dot');
    if (!photo || !timeline || !node) return null;
    var WORDS = '.eyebrow, h2, .tl-year, .tl-month, .tl-logos, .tl-glabel, .tl-date, .tl-title, .tl-desc, dt, dd';

    function measure() {
      // rest：时间线全部展开时大约还会再长高多少
      return {
        W: panel.clientWidth, H: panel.clientHeight, dpr: window.devicePixelRatio || 1,
        photo: boxIn(panel, photo), rest: 28 * timeline.querySelectorAll('.is-collapsed').length + 400
      };
    }
    function key(g) { return [g.W, g.dpr, boxKey(g.photo)].join(','); }

    function plan(g) {
      var W = g.W;
      var out = blankSky(g, Math.ceil((g.H + g.rest) / 400) * 400), cn = out.cn, cf = out.cf;
      var map = skyMap(out, W, [grow(g.photo, 8, 8, 20, 20)]);
      out.enter = 2900;
      out.meteor = [9000, 14000, 14000];

      /* 银河：沿一条斜线，中间密、两边疏；暗带贴着中线，断断续续 */
      var half = W > 980 ? 118 : 74;
      function milky(x, y) {
        var u = 0.848 * (x - 330) - 0.53 * (y - 372), v = 0.53 * (x - 330) + 0.848 * (y - 372);   // 沿着银河、横过银河
        var w = half * (0.75 + 0.6 * noise(u / 260 + 9, 3)), d = v / w;
        var lane = (v - 0.16 * w + 26 * (noise(u / 90, 40) - 0.5)) / (0.2 * w);
        return Math.exp(-d * d) * (1 - 0.8 * smooth(1.7 * noise(u / 150 + 5, 70) - 0.2) * Math.exp(-lane * lane));
      }

      /* 一次撒完暗星：绝大多数只是一粒星尘，少数亮一点、会闪 */
      map.tiles(200, 11, function (r, x0, y0) {
        for (var n = 0; n < 190; n++) {
          var x = x0 + 200 * r(), y = y0 + 200 * r(), pick = r(), u = r(), t = r();
          var m = milky(x, y), cloud = 0.6 * noise(x / 170 + 20, y / 170 + 20) + 0.4 * noise(x / 60, y / 60 + 50);
          if (pick > (0.1 + 1.05 * m) * (0.3 + 1.25 * cloud)) continue;
          if (t < 0.13 - 0.06 * m) {
            map.place(x, y, cf, { near: false, base: u > 0.93 ? 1 : 0, al: 0.34 + 0.5 * u * u, c: hue(r), period: 5000 + 9000 * r(), phase: 14000 * r(), on: 500 + 1100 * r() });
          } else {
            map.place(x, y, cf, { al: 0.09 + 0.38 * u * u * u + 0.07 * m, on: 1100 + 1500 * r(), e: 0, q: 0, v: 1 });
          }
        }
      });

      /* 亮星：带星芒，越亮越少 */
      map.tiles(190, 77, function (r, x0, y0) {
        if (r() < 0.3) return;
        var u = r();
        map.place(x0 + 190 * (0.1 + 0.8 * r()), y0 + 190 * (0.1 + 0.8 * r()), cn, {
          near: true, base: u < 0.6 ? 0 : u < 0.86 ? 1 : u < 0.97 ? 2 : 3, al: 0.6 + 0.4 * u, c: hue(r),
          period: 6000 + 8000 * r(), phase: 14000 * r(), on: 100 + 900 * r()
        });
      });
      return out;
    }

    // 文字现在盖着哪些星星。越大的星星离文字越远；刻线和圆点那一条也让开
    function cover(sky) {
      var t = boxIn(panel, timeline), n = boxIn(panel, node);
      var words = Array.prototype.slice.call(panel.querySelectorAll(WORDS)).filter(function (el) { return el.offsetHeight > 0; })
        .map(function (el) { return textBox(panel, el); });
      words.push({ x0: n.x0 - 2, y0: t.y0, x1: n.x1 + 2, y1: t.y1 });
      sky.text = words.map(function (b) { return grow(b, 10, 10, 10, 10); });
      sky.stars.forEach(function (s) {
        var size = s.near ? sky.cn : sky.cf;
        s.hid = hits(words, s.x * size, s.y * size, 7 + (s.base + 1) * size);
      });
      sky.dust.forEach(function (d) { d.hid = hits(words, d.x * sky.cf, d.y * sky.cf, 6 + sky.cf); });
    }

    function watch(touch) {
      new MutationObserver(touch).observe(timeline, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
    }

    return { measure: measure, key: key, plan: plan, cover: cover, watch: watch };
  }

  /* ── 项目 ──────────────────────────────────────────────── */
  function projectsScene(panel) {
    var cards = panel.querySelectorAll('.feature-card, .project-grid');
    var words = panel.querySelectorAll('.section-head .eyebrow, h2, .more-title');
    if (!cards.length || !words.length) return null;

    function measure() { return { W: panel.clientWidth, H: panel.clientHeight, dpr: window.devicePixelRatio || 1 }; }
    function key(g) { return [g.W, g.dpr].join(','); }

    function plan(g) {
      var out = blankSky(g, Math.ceil((g.H + 200) / 400) * 400), cn = out.cn, cf = out.cf;
      var map = skyMap(out, g.W, []);
      out.enter = 2600;
      out.meteor = [12000, 18000, 16000];

      /* 亮星：带星芒，隔得远 */
      map.tiles(240, 202, function (r, x0, y0) {
        if (r() < 0.2) return;
        var u = r();
        map.place(x0 + 240 * (0.08 + 0.84 * r()), y0 + 240 * (0.08 + 0.84 * r()), cn, {
          near: true, base: u < 0.3 ? 0 : u < 0.68 ? 1 : u < 0.92 ? 2 : 3, al: 0.55 + 0.4 * u, c: hue(r),
          period: 7000 + 9000 * r(), phase: 16000 * r(), on: 100 + 900 * r()
        });
      });
      var bright = out.stars.map(function (s) { return [s.x * cn - g.W / 2, s.y * cn]; });
      function crowded(list, x, y) { return list.some(function (p) { return Math.hypot(p[0] - x, p[1] - y) < 24; }); }

      /* 暗星：一半是一粒星尘，一半亮一点、会闪。彼此隔开，免得两粒贴在一起像坏点。手机上空地少，撒密一倍才看得到 */
      var tries = g.W > 640 ? 8 : 16;
      map.tiles(200, 1065, function (r, x0, y0) {
        for (var n = 0, here = []; n < tries; n++) {
          var x = x0 + 200 * r(), y = y0 + 200 * r(), pick = r(), u = r(), t = r();
          if (pick > 0.15 + 0.85 * noise(x / 190 + 31, y / 190 + 7) || crowded(bright, x, y) || crowded(here, x, y)) continue;
          here.push([x, y]);
          if (t < 0.45) {
            map.place(x, y, cf, { near: false, base: u > 0.8 ? 1 : 0, al: 0.36 + 0.44 * u * u, c: hue(r), period: 6000 + 9000 * r(), phase: 15000 * r(), on: 500 + 1100 * r() });
          } else {
            map.place(x, y, cf, { al: 0.16 + 0.3 * u * u, on: 900 + 1400 * r(), e: 0, q: 0, v: 1 });
          }
        }
      });
      return out;
    }

    function each(list, f) { return Array.prototype.slice.call(list).map(f); }
    // 星星只留在空地里：标题旁、卡片之间、两侧留白。机器人贴纸（pixel-crowd.js）落脚的地方也让开
    function cover(sky) {
      var W = panel.clientWidth;
      var boxes = each(cards, function (el) {
        var b = boxIn(panel, el);
        // 两侧留白太窄（平板、手机）就不放：贴着屏幕边的几粒像灰尘
        if (b.x0 < 60) { b.x0 = -99; b.x1 = W + 99; }
        return b;
      }).concat(each(words, function (el) { return textBox(panel, el); }));
      var crowd = each(panel.querySelectorAll('.pixel-crowd-sticker'), function (el) { return boxIn(panel, el); });
      sky.text = boxes.map(function (b) { return grow(b, 10, 10, 10, 10); });
      sky.stars.forEach(function (s) {
        var size = s.near ? sky.cn : sky.cf, m = (s.base + 1) * size;
        s.hid = hits(boxes, s.x * size, s.y * size, 12 + m) || hits(crowd, s.x * size, s.y * size, 4 + m);
      });
      sky.dust.forEach(function (d) {
        d.hid = hits(boxes, d.x * sky.cf, d.y * sky.cf, 12 + sky.cf) || hits(crowd, d.x * sky.cf, d.y * sky.cf, 4 + sky.cf);
      });
    }

    // 贴纸是另一个脚本放进来的，排好或重排之后再让一次
    function watch(touch) {
      new MutationObserver(function (list) {
        if (list.some(function (m) { return m.target.classList.contains('pixel-crowd'); })) touch();
      }).observe(panel, { subtree: true, childList: true });
    }

    return { measure: measure, key: key, plan: plan, cover: cover, watch: watch };
  }

  [['index', homeScene], ['information', aboutScene], ['projects', projectsScene]].forEach(function (p) {
    var host = document.getElementById(p[0]);
    var scene = host && p[1](host);
    if (scene) createSky(host, scene);
  });
})();
