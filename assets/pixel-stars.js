/* Myuin — 像素星空：首页（#index）和「关于」（#information）
 *
 * 首页，呼应箴言「循此苦旅，以达星辰」：
 * - 一条星尘带从左下斜着升到右上，尽头是箴言；箴言旁边挂着整片星空里最亮的一颗。
 * - 名字上方是北斗七星；其余星星零散分布，偶尔划过一颗流星，尾巴散成像素。
 *   名字上方放不下北斗时（手机）就不画，只留零散的星星。
 *
 * 关于，一张奖项星图，一个奖就是一颗星：
 * - 每年的奖项数正好凑成一个星座：2024 年 7 项是猎户座，2025 年 8 项是人马座的茶壶，2026 年 5 项是仙后座。
 * - 颜色和大小按奖项档位（金 / 银 / 铜，颜色读 site.css 的 --tier）；入场时按时间顺序一颗颗点亮。
 * - 展开（或停在）时间线的某一组上，对应的星座会亮起来；展开（或停在）某个奖上，那颗星会变大变亮。
 *   反过来，鼠标停在星座上，时间线里对应那一组的文字会变色。
 * - 星座放在展开的文字盖不到的地方；手机上排在时间线右侧，被展开的文字盖到时和零散的星尘一样自己让开。
 *
 * 两处共用一套引擎（createSky）：
 * - 星座的位置按真实的赤经赤纬投影；连线是像素虚线，入场时由一个光点沿线点亮，之后隔一阵再跑一遍。
 * - 不改 site.js：只监听 <html data-route> 和时间线 aria-expanded 的变化（site.js 与 <head> 内联脚本负责维护它们）。
 * - 两张低分辨率画布（1 画布像素 = 1 个星星格子），由 CSS 按整数倍设备像素放大，格子边缘锐利，重绘很便宜。
 * - 文字和照片周围不放星星；布局按当前尺寸确定性生成（同一尺寸每次相同）。
 * - 平时每 100ms 检查一次，星星的级别没变就不重绘；光点、流星、入场、鼠标靠近时才逐帧画。
 *   面板切走、标签页隐藏、面板滚出视口时全部停下。
 * - 鼠标靠近时附近的星星会亮起来，靠近星座时光点会跑一遍（只对精细指针）。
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
  var REST = 2500;                      // 鼠标停在星座上时，光点两遍之间至少隔多久（ms）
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
      veils: [],                  // 临时盖上来的文字（展开的详情）
      enter: 2700,                // 入场多久（ms）
      meteor: [4200, 10000, 8000] // 第一颗流星什么时候来；之后每隔多久，再加多少随机
    };
  }
  function addStar(sky, o) {
    o.e = 0;                      // 被鼠标、光点或时间线唤醒的程度 0…1
    o.v = 1;                      // 让开文字时降到 0
    o.amp = o.amp || 1;           // 唤醒时升几级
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
      pulse: null, end: 0, lit: 0,                // 光点；上一遍结束的时刻；连线画完的时刻
      hot: false, was: false, glow: 0,            // 被时间线点名时连线变亮
      hid: false, v: 1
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

  /* ── 引擎：管画布、时间和事件，画什么由 scene 决定 ─────────────
   * scene.measure()      量出布局需要的盒子，至少有 W / H / dpr / photo
   * scene.key(g)         布局的依据；没变就不重排
   * scene.plan(g)        排出星空（blankSky 的样子）
   * scene.palette(set)   可选：补充颜色
   * scene.link(sky)      可选：把页面状态写到星星上（hold / hot / hid）
   * scene.point(figure)  可选：鼠标停在哪个星座上，离开时是 null
   * scene.watch(touch)   可选：页面状态变了就调用 touch
   */
  function createSky(host, scene) {
    var id = host.getAttribute('data-panel');
    var layer = null, far = null, near = null;   // far / near：{ el, ctx, cols, rows }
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
        near: parseFloat(get('--ps-near', '1')) || 1,
        far: parseFloat(get('--ps-far', '1')) || 1
      };
      if (scene.palette) scene.palette(function (name, value) { colors[name] = value || colors.ink; });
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
    var dirtyFar = true, dirtyNear = true;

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
      if (stepFigures(now, dt)) busy = true;
      if (stepMeteor(now)) busy = true;
      if (stepWake(now, dt)) busy = true;
      sky.stars.forEach(function (s) {
        var code = stateOf(s, now);
        if (code === s.code) return;
        s.code = code;
        if (s.near) dirtyNear = true; else dirtyFar = true;
      });
      if (now < entered) dirtyFar = true;          // 星尘逐粒出现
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

    /* 光点沿星座的连线跑，经过的星星亮一下；被时间线点名的星座连线更亮 */
    function stepFigures(now, dt) {
      var busy = false, figs = sky.figures;
      if (figs.length && now >= nextRun) {
        run(figs[turn++ % figs.length], now);
        nextRun = now + 14000 + 6000 * Math.random();
      }
      figs.forEach(function (f) {
        if (f.hot && !f.was && now >= f.lit) run(f, now);
        f.was = f.hot;
        var glow = f.hot ? 1 : 0, v = f.hid ? 0 : 1;
        if (f.glow !== glow || f.v !== v) {
          f.glow = glow ? Math.min(1, f.glow + dt / 180) : Math.max(0, f.glow - dt / 420);
          f.v = v ? Math.min(1, f.v + dt / 300) : Math.max(0, f.v - dt / 160);
          dirtyNear = busy = true;
        }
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
      if (!f.pulse && !f.hid) f.pulse = { t: now, v: f.len / f.lap, s: -1 };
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
      var cn = sky.cn, W = near.cols, H = Math.ceil(geom.H / cn);
      if (geom.W <= 640) return null;               // 手机上空隙太窄，放不下
      for (var i = 0; i < 60; i++) {
        var len = (0.3 - 0.15 * i / 60) * Math.min(geom.W, 1700) / cn;    // 先试长的，放不下再缩短
        var a = (24 + 10 * Math.random()) * Math.PI / 180;
        var dx = -Math.cos(a), dy = Math.sin(a);
        var x = W * (0.1 + 0.95 * Math.random()), y = H * 0.7 * Math.random();
        var ok = true;
        for (var j = 0; j <= 12 && ok; j++) {
          var px = (x + dx * len * j / 12) * cn, py = (y + dy * len * j / 12) * cn;
          if (hits(sky.text, px, py, 0) || hits(sky.veils, px, py, 10) || inside(geom.photo, px, py, 20)) ok = false;
        }
        if (ok) return { t: now, dur: 700 + 250 * Math.random(), x: x, y: y, dx: dx, dy: dy, len: len, tail: Math.round(0.42 * len) };
      }
      return null;
    }

    /* 鼠标靠近的星星和星尘亮起来，离开后慢慢暗回去；文字盖过来的先让开 */
    function stepWake(now, dt) {
      var on = pointer.inside && fineQuery.matches;
      var fall = Math.exp(-dt / 520), moving = false;
      var wake = function (s, size) {
        var target = s.hold ? 1 : on ? smooth(1.2 * (1 - Math.hypot(s.x * size - pointer.x, s.y * size - pointer.y) / WAKE_R)) : 0;
        if (target > s.e) s.e = Math.min(target, s.e + dt / 160);
        else s.e = Math.max(target, s.e * fall - 0.002);
        if (Math.abs(s.e - target) > 0.01) moving = true;
        var v = s.hid ? 0 : 1;
        if (s.v === v) return;
        s.v = v ? Math.min(1, s.v + dt / 300) : Math.max(0, s.v - dt / 160);
        moving = true;
        if (s.near) dirtyNear = true; else dirtyFar = true;
      };
      sky.stars.forEach(function (s) { wake(s, s.near ? sky.cn : sky.cf); });
      sky.dust.forEach(function (d) {
        wake(d, sky.cf);
        var q = Math.round(4 * d.e);
        if (q !== d.q) { d.q = q; dirtyFar = true; }
      });
      point(on ? sky.figures.filter(function (f) { return !f.hid && inside(f.box, pointer.x, pointer.y, 20); })[0] : null);
      if (over && now > over.end + REST) run(over, now);
      return moving;
    }
    function point(f) {
      f = f || null;
      if (f === over) return;
      over = f;
      if (!scene.point) return;
      scene.point(over);
      scene.link(sky);
    }

    /* ── 绘制 ────────────────────────────────────────────── */
    function drawStar(ctx, s) {
      if (s.code < 0 || !s.v) return;
      var boost = s.code / 4;
      var shape = SHAPES[Math.min(SHAPES.length - 1, s.base + Math.round(boost * s.amp))];
      var al = (s.al + (1 - s.al) * boost) * s.v;
      ctx.fillStyle = colors[s.c];
      for (var i = 0; i < shape.length; i++) dot(ctx, s.x + shape[i][0], s.y + shape[i][1], al * shape[i][2]);
    }

    function draw(now) {
      if (dirtyFar) {
        var f = far.ctx;
        f.clearRect(0, 0, far.cols, far.rows);
        f.fillStyle = colors.ink;
        sky.dust.forEach(function (d) {
          if (now - t0 < d.on || !d.v) return;
          dot(f, d.x, d.y, (d.al + (0.95 - d.al) * d.q / 4) * d.v);
          if (d.q === 4) for (var i = 1; i < 5; i++) dot(f, d.x + SHAPES[1][i][0], d.y + SHAPES[1][i][1], 0.4 * d.v);   // 离得最近的变成小星星
        });
        sky.stars.forEach(function (s) { if (!s.near) drawStar(f, s); });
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
      if (!f.v) return;
      var head = f.pulse ? (now - f.pulse.t) * f.pulse.v : -1;
      var drawing = now < f.lit;                    // 入场时光点跑到哪，线就画到哪
      f.dots.forEach(function (d) {
        if (drawing && d.s > head) return;
        var back = head - d.s;
        if (head >= 0 && back >= 0 && back < PULSE_TAIL) {
          ctx.fillStyle = colors.accent;
          dot(ctx, d.x, d.y, (1 - 0.6 * back / PULSE_TAIL) * f.v);
        } else {
          ctx.fillStyle = colors.ink;
          dot(ctx, d.x, d.y, (0.34 + 0.4 * f.glow) * f.v);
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
      fit(far, sky.cf);
      fit(near, sky.cn);
      readColors();
      var now = lastT = performance.now();
      point(null);
      meteor = null;
      dirtyFar = dirtyNear = true;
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
      if (scene.link) scene.link(sky);
      sky.figures.forEach(function (f) { f.end = now; f.was = f.hot; });
      settle();
      if (reduced()) still(); else kick();
    }

    // 让开、点名这些状态直接到位，不渐变
    function settle() {
      sky.stars.concat(sky.dust).forEach(function (s) { s.v = s.hid ? 0 : 1; });
      sky.figures.forEach(function (f) { f.glow = f.hot ? 1 : 0; f.v = f.hid ? 0 : 1; });
    }

    // 静止的一张：所有星星取平时的级别，展开的那颗取最亮
    function still() {
      settle();
      sky.stars.forEach(function (s) { s.code = s.hold ? 4 : 0; });
      dirtyFar = dirtyNear = true;
      draw(performance.now());
    }

    // 页面状态变了（展开、收起、悬停）
    function touch() {
      if (route !== id || !sky) return;
      scene.link(sky);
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
      point(null);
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
      if (reduced()) { still(); return; }
      dirtyFar = dirtyNear = true;
      kick();
    }

    var relayoutTimer = 0;
    function relayout() {
      window.clearTimeout(relayoutTimer);
      relayoutTimer = window.setTimeout(function () {
        if (route !== id || !sky || !host.offsetWidth) return;
        var g = scene.measure();
        if (fits(g)) { geom = g; return; }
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
      layer.style.setProperty('--sx', clamp(2 * pointer.x / b.width - 1, -1, 1).toFixed(3));
      layer.style.setProperty('--sy', clamp(2 * pointer.y / b.height - 1, -1, 1).toFixed(3));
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
    var grid = panel.querySelector('.about-grid');
    var photo = panel.querySelector('.about-photo');
    var head = panel.querySelector('.about-head');
    var heading = panel.querySelector('.about-head h2');
    var profile = panel.querySelector('.about-profile');
    var timeline = panel.querySelector('.timeline');
    var firstRow = panel.querySelector('.timeline .tl-row');
    if (!grid || !photo || !heading || !profile || !firstRow) return null;
    var list = function (sel) { return Array.prototype.slice.call(timeline.querySelectorAll(sel)); };

    // 每年一个星座，星数等于那年的奖项数；星星的先后（下标）就是奖项的时间先后，光点按 path 一笔画完。
    // 位置由 J2000 赤经赤纬（依巴谷星表）做球极投影，北在上，再转一个小角度，单位是度。
    // 新增一年时，在这里补一个星数不少于奖项数的星座；没有对应的星座就不画
    var SIGNS = [
      { // 2024：猎户座，顺时针转 4°
        w: 9.00, h: 17.22,
        stars: [
          [5.23, 8.12],    // 参宿三
          [7.40, 1.59],    // 参宿五
          [0.00, 0.00],    // 参宿四
          [2.93, 9.60],    // 参宿一
          [0.67, 17.22],   // 参宿六
          [9.00, 16.33],   // 参宿七
          [4.11, 8.94]     // 参宿二
        ],
        path: [0, 1, 2, 3, 4, 5, 0, 6, 3]
      },
      { // 2025：人马座的茶壶，逆时针转 18°，壶身放正一些
        w: 13.57, h: 8.37,
        stars: [
          [10.84, 8.37],   // 箕宿三，壶底右
          [13.57, 3.53],   // 箕宿一，壶嘴
          [10.24, 3.80],   // 箕宿二
          [7.51, 0.00],    // 斗宿二，壶盖
          [4.21, 2.71],    // 斗宿一
          [1.96, 2.76],    // 斗宿四，壶把
          [0.00, 4.97],    // 斗宿五
          [1.69, 6.69]     // 斗宿六，壶底左
        ],
        path: [0, 1, 2, 3, 4, 5, 6, 7, 4, 2, 0, 7]
      },
      { // 2026：仙后座，逆时针转 12°
        w: 13.15, h: 5.72,
        stars: [
          [0.00, 0.00],    // 阁道二
          [3.54, 3.25],    // 阁道三
          [7.00, 2.19],    // 策
          [10.08, 5.72],   // 王良四
          [13.15, 1.87]    // 王良一
        ],
        path: [0, 1, 2, 3, 4]
      }
    ];
    var LEVEL = { gold: 3, silver: 2, bronze: 1 };   // 奖项档位 → 星星的大小（SHAPES 的级别）
    var FAR = 1e5;                                   // 「一直到最底下」：时间线展开后会往下长

    // 时间线里的奖项分组：按钮、它管的奖项和各自的档位
    var groups = list('.tl-gbtn').slice(0, SIGNS.length).map(function (btn) {
      return {
        btn: btn,
        items: (btn.getAttribute('aria-controls') || '').split(' ').map(function (id) { return document.getElementById(id); }).filter(Boolean)
      };
    });
    function tierOf(li) { return (/tl-tier-(\w+)/.exec(li ? li.className : '') || [])[1] || ''; }
    var awards = list('.tl-item--award').length;
    var pointed = null;                              // 鼠标停在哪个星座上

    // 时间线一行里的分组标签或 logo 占的地方；奖项那几行只有一个圆点，返回 null
    function markOf(li) {
      var label = li.querySelector('.tl-glabel'), logos = li.querySelector('.tl-logos');
      return label ? textBox(panel, label) : logos ? boxIn(panel, logos) : null;
    }

    function measure() {
      var t = boxIn(panel, timeline), p = boxIn(panel, profile);
      // marks：全部收起时标签和 logo 的位置，要减掉上面正展开着的部分；rows：行高之和
      var right = t.x0, rows = 0, open = 0, marks = [];
      list('.tl-item').forEach(function (li) {
        if (li.classList.contains('tl-item--award')) { open += li.offsetHeight; return; }
        var m = markOf(li), detail = li.querySelector('.tl-detail');
        if (m) {
          right = Math.max(right, m.x1);
          m.y0 -= open;
          m.y1 -= open;
          marks.push(m);
        }
        rows += li.querySelector('button').offsetHeight;
        if (detail) open += detail.offsetHeight;
      });
      var foot = t.y0 + 1.26 * rows;                 // 全部收起时时间线大致到哪（行高之和加上行距）
      var title = textBox(panel, heading);
      title.y0 = boxIn(panel, head).y0;              // 连同上面的小标题
      // 单栏时个人信息排在时间线下面，展开时跟着往下移：下面整条都让开
      if (p.x1 > t.x0) { p.y0 = foot; p.y1 = FAR; }
      // 切换面板的一瞬间，面板会被撑得和上一个面板一样高，所以按正文的高度算
      var cs = window.getComputedStyle(panel), body = boxIn(panel, grid);
      return {
        W: panel.clientWidth, H: Math.ceil(Math.max(body.y1 + parseFloat(cs.paddingBottom), parseFloat(cs.minHeight) || 0)),
        dpr: window.devicePixelRatio || 1,
        photo: boxIn(panel, photo), title: title, profile: p, marks: marks,
        rail: { x0: t.x0, y0: t.y0, x1: right, y1: FAR },                         // 年份、刻线、logo 和分组标签
        detail: { x0: right, y0: t.y0 + firstRow.offsetHeight, x1: t.x1, y1: FAR },   // 详情会在这里展开
        node: boxIn(panel, firstRow.querySelector('.tl-dot')).x1,                 // 刻线上的圆点到哪
        foot: foot
      };
    }
    // 面板高度不算在内：展开一行只是变高，星空不动
    function key(g) {
      return [g.W, g.dpr, Math.round(g.foot)].concat([g.photo, g.title, g.profile, g.rail, g.detail].map(boxKey)).join(',');
    }

    // 把星座一列一列摆进一块空地：取放得下的最大比例，富余的宽度一部分加到列间，其余两边平分
    function pack(area, columns, gx, gy, most) {
      var w = area.x1 - area.x0, h = area.y1 - area.y0, k = most, wide = 0;
      var cols = columns.map(function (ids) {
        var c = { ids: ids, w: 0, h: 0 };
        ids.forEach(function (i) { c.w = Math.max(c.w, SIGNS[i].w); c.h += SIGNS[i].h; });
        wide += c.w;
        k = Math.min(k, (h - gy * (ids.length - 1)) / c.h);
        return c;
      });
      k = Math.min(k, (w - gx * (cols.length - 1)) / wide);
      var tall = Math.max.apply(null, cols.map(function (c) { return c.h * k + gy * (c.ids.length - 1); }));
      var spare = w - wide * k - gx * (cols.length - 1), gap = cols.length > 1 ? gx + Math.min(48, 0.3 * spare) : 0;
      var x = area.x0 + (w - wide * k - gap * (cols.length - 1)) / 2, at = [];
      cols.forEach(function (c) {
        var room = c.ids.length > 1 ? Math.min(2.2 * gy, (tall - c.h * k) / (c.ids.length - 1)) : 0;
        var y = area.y0 + (h - c.h * k - room * (c.ids.length - 1)) / 2;
        c.ids.forEach(function (i) {
          at[i] = [x + (c.w - SIGNS[i].w) * k / 2, y];
          y += SIGNS[i].h * k + room;
        });
        x += c.w * k + gap;
      });
      return { k: k, at: at };
    }

    // 手机：从上往下一个个塞进时间线右侧，让开标签和 logo（它们各占一小段高度）。放不下返回 null
    function thread(g, ids, k, gap) {
      var y = g.rail.y0, x1 = g.W - 12, at = [];
      return ids.every(function (i) {
        var w = SIGNS[i].w * k, h = SIGNS[i].h * k, left = 0;
        for (;; y += 3) {
          if (y + h > g.foot + 24) return false;
          left = g.marks.reduce(function (x, m) { return m.y1 > y - 12 && m.y0 < y + h + 12 ? Math.max(x, m.x1) : x; }, g.node) + 16;
          if (left + w <= x1) break;
        }
        at[i] = [x1 - w - Math.min(46, (x1 - w - left) / 2), y];
        y += h + gap;
        return true;
      }) ? { k: k, at: at } : null;
    }

    // 星座放哪：标题（单栏时是照片）右边那块空地，展开的文字永远盖不到；手机上放不下，就竖着排在时间线右侧
    function arrange(g) {
      var ids = groups.map(function (_, i) { return i; });
      if (!ids.length) return null;
      var most = g.W >= 1800 ? 17.5 : 16, best = null;
      var left = Math.max(g.title.x1, g.photo.x1 + 12), first = g.marks[0];
      var low = g.title.y0 > g.photo.y1 ? g.photo.y1 + 12 : FAR;
      // 往下可以占到第一行，但要从那行的 logo 右边开始；或者停在第一行上面，左边就能多占一点
      [[Math.max(left, first ? first.x1 : 0), g.detail.y0 - 8], [left, g.rail.y0 - 16]].forEach(function (c) {
        var area = { x0: c[0] + 30, y0: 26, x1: g.W - 30, y1: Math.min(c[1], low) };
        [pack(area, [ids], 0, 34, most), ids.length > 2 && pack(area, [[0], ids.slice(1).reverse()], 44, 30, most)].forEach(function (a) {
          if (a && (!best || a.k > best.k)) best = a;
        });
      });
      if (best.k >= 9) return best;
      for (var k = 9.5; k >= 6.5; k -= 0.25) {
        var line = thread(g, ids, k, 52) || thread(g, ids, k, 38) || thread(g, ids, k, 24);
        if (line) return line;
      }
      return null;
    }

    // 没被盒子盖住的面积。单栏时几个盒子互相套着，按格子数比逐个相减准
    function openArea(W, H, boxes) {
      var n = 0;
      for (var x = 12; x < W; x += 24) for (var y = 12; y < H; y += 24) if (!hits(boxes, x, y, 0)) n++;
      return 576 * n;
    }

    function plan(g) {
      var W = g.W, foot = g.foot;
      // 画布一次画到全部展开时的高度，展开时露出下面本来就有的星空
      var H = Math.max(g.H, Math.round(foot) + 28 * awards + 430);
      var out = blankSky(g, H), cn = out.cn, cf = out.cf;
      out.text = [grow(g.title, 18, 12, 24, 14), grow(g.rail, 14, 14, 18, 0), grow(g.profile, 16, 14, 16, 14)];
      out.meteor = [15000, 20000, 14000];
      var solid = out.text.concat([grow(g.photo, 16, 16, 28, 28)]);
      var free = openArea(W, H, solid);

      /* 奖项星座，按年份依次点亮 */
      var spot = arrange(g), dustFree = solid.slice(), starFree = solid.concat([g.detail]);
      if (spot) spot.at.forEach(function (p, i) {
        var items = groups[i].items;
        var f = addFigure(out, SIGNS[i], p[0], p[1], spot.k, function (j) {
          var tier = tierOf(items[j]);
          return { base: LEVEL[tier] || 0, al: 1, c: LEVEL[tier] ? tier : 'ink', period: 9000 + 900 * ((j * 3 + i) % 8), phase: 2700 * j + 1100 * i };
        });
        f.group = groups[i];
        f.start = 600 + 950 * i;
        f.run = 950;
        f.lap = 1700;
        dustFree.push(grow(f.box, 16, 22, 16, 22));      // 上下多留一些，免得两个星座之间的窄缝里排出一行星尘
        starFree.push(grow(f.box, 34, 30, 34, 30));
      });
      out.enter = spot ? 3700 : 2200;

      /* 星尘弧线：从时间线的尽头出发，绕过右下的空地，一路升到星座那里 */
      var cx = 0.56 * W, cy = 0.26 * foot, rx = 0.36 * W, ry = 0.84 * foot;
      var turnOf = function (x, y) { return Math.atan2((y - cy) / ry, (x - cx) / rx) * 180 / Math.PI; };   // 0° 在最右，90° 在最下
      var arc = function (x, y) {
        var d = (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry) / (0.018 * W + 26);
        return Math.exp(-d * d) * smooth((118 - Math.abs(turnOf(x, y))) / 50);
      };
      var r = rng(W * 7 + 41);
      var scatter = scatterer(r, W, H);
      scatter(Math.min(700, Math.round(free / 3600)), 6, dustFree, 6, function (x, y) { return 0.02 + 0.98 * arc(x, y); }, function (x, y) {
        var u = r();
        out.dust.push({ x: cell(x, cf), y: cell(y, cf), al: 0.13 + 0.37 * u * u * (0.35 + 0.65 * arc(x, y)),
                        on: 200 + 1500 * clamp((110 - turnOf(x, y)) / 200, 0, 1) + 300 * r(), e: 0, q: 0, v: 1 });
      });

      /* 远处的小光点和近处的四角星；近处的不放在详情会展开的地方，也不用金银铜和橙色，留给奖项 */
      var even = function () { return 1; };
      scatter(Math.round(free / 26000), 50, dustFree, 10, even, function (x, y) {
        addStar(out, { near: false, x: cell(x, cf), y: cell(y, cf), base: 0, al: 0.35 + 0.35 * r(), c: r() < 0.16 ? 'cool' : 'ink',
                       period: 7000 + 9000 * r(), phase: 16000 * r(), on: 300 + 1500 * r() });
      });
      var SIZES = [1, 0, 1, 2, 0, 1];
      scatter(Math.min(24, Math.round(free / 90000)), Math.min(150, 0.18 * W), starFree, 14, even, function (x, y, i) {
        addStar(out, { near: true, x: cell(x, cn), y: cell(y, cn), base: SIZES[i % SIZES.length], al: 0.5 + 0.25 * r(),
                       c: i % 4 === 2 ? 'cool' : 'ink', period: 6000 + 8000 * r(), phase: 14000 * r(), on: 500 + 1500 * r() });
      }, W > 640 ? 30 : 12);

      return out;
    }

    function palette(set) {
      Object.keys(LEVEL).forEach(function (tier) {
        var li = timeline.querySelector('.tl-tier-' + tier);
        if (li) set(tier, window.getComputedStyle(li).getPropertyValue('--tier').trim());
      });
    }

    // 展开、悬停、键盘焦点 → 星座和星星的亮暗；展开的文字 → 哪些星星让开
    function link(sky) {
      var aimed = function (el) { return !!el && ((fineQuery.matches && el.matches(':hover')) || el.matches(':focus-visible')); };
      var shown = function (el) { return el.offsetHeight > 0; };
      sky.veils = list('.tl-date, .tl-title, .tl-desc').filter(shown).map(function (el) { return textBox(panel, el); });
      // 手机上星座排在时间线旁边，展开后标签往下移，也可能碰到它
      var cover = sky.veils.concat(list('.tl-item').filter(shown).map(markOf).filter(Boolean));
      var veiled = function (s, size) { return hits(sky.veils, s.x * size, s.y * size, 14); };
      sky.stars.forEach(function (s) { s.hid = veiled(s, s.near ? sky.cn : sky.cf); });
      sky.dust.forEach(function (d) { d.hid = veiled(d, sky.cf); });
      sky.figures.forEach(function (f) {
        var g = f.group;
        f.hot = f === pointed || g.btn.getAttribute('aria-expanded') === 'true' || aimed(g.btn);
        f.hid = cover.some(function (b) { return b.x1 > f.box.x0 - 8 && b.x0 < f.box.x1 + 8 && b.y1 > f.box.y0 - 8 && b.y0 < f.box.y1 + 8; });
        f.stars.forEach(function (s, i) {
          var li = g.items[i], hold = !!li && (li.classList.contains('is-open') || aimed(li.querySelector('.tl-row')));
          s.hid = f.hid;
          if (hold === !!s.hold) return;
          s.hold = hold;
          s.amp = hold ? 2 : 1;
          s.code = -2;                               // 级别可能没变，但大小变了，要重画
        });
      });
    }

    function point(f) {
      if (pointed) pointed.group.btn.classList.remove('is-starlit');
      pointed = f;
      if (f) f.group.btn.classList.add('is-starlit');
    }

    function watch(touch) {
      ['pointerover', 'pointerout', 'focusin', 'focusout'].forEach(function (type) { timeline.addEventListener(type, touch); });
      new MutationObserver(touch).observe(timeline, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
    }

    return { measure: measure, key: key, plan: plan, palette: palette, link: link, point: point, watch: watch };
  }

  [['index', homeScene], ['information', aboutScene]].forEach(function (p) {
    var host = document.getElementById(p[0]);
    var scene = host && p[1](host);
    if (scene) createSky(host, scene);
  });
})();
