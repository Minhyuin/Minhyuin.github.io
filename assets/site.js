/* Myuin — 交互脚本
 * 1) 滚动入场（IntersectionObserver，尊重 prefers-reduced-motion）
 * 2) 哈希路由：单页面板切换 #index / #information / #projects（三个面板）
 * 3) 滚轮切换面板（面板内容先自然滚动）
 * 4) 深色 / 浅色主题切换（localStorage 持久化）
 * 5) 移动端导航菜单
 * 6) 语言切换（zh-CN / en-US，词典在 assets/i18n.js）
 * 7) 页脚年份
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var i18n = window.MYUIN_I18N || null;

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  function liveReduced() { return reducedQuery.matches; }

  function motionReduced() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // 动态文案：英文取词典，中文走内联兜底；词典缺失时始终显示中文
  function msg(key, zhFallback) {
    var value = i18n ? i18n.t(key) : null;
    return value || zhFallback;
  }

  // 脚本已执行：取消 <head> 内联脚本里「site.js 加载失败」的兜底计时器
  root.classList.add('js');
  // 由路由统一管理切页后的滚动位置，避免浏览器恢复旧滚动位置盖掉 scrollToTop
  if ('scrollRestoration' in history) {
    try { history.scrollRestoration = 'manual'; } catch (e) { /* 忽略 */ }
  }

  /* ── 1. 滚动入场 ────────────────────────────────────────── */
  var targets = document.querySelectorAll('.scroll-reveal');

  function reveal(el) {
    if (el.classList.contains('is-visible')) return;
    // 同一屏内的元素错落 80ms 出现
    var siblings = el.parentNode ? Array.prototype.slice.call(el.parentNode.children) : [];
    var index = Math.min(Math.max(siblings.indexOf(el), 0), 6);
    if (el.classList.contains('tl-item')) index = index % 3;
    el.style.transitionDelay = (index * 80) + 'ms';
    el.classList.add('is-visible');
    // 入场完成后清掉内联延迟，免得它拖慢之后的悬停过渡
    var clear = function (e) {
      if (e.target !== el) return;
      el.style.transitionDelay = '';
      el.removeEventListener('transitionend', clear);
    };
    el.addEventListener('transitionend', clear);
  }

  function revealAll() {
    targets.forEach(function (el) { el.classList.add('is-visible'); });
  }

  if (prefersReduced || !('IntersectionObserver' in window)) {
    revealAll();
  } else {
    try {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          reveal(entry.target);
          observer.unobserve(entry.target);
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

      targets.forEach(function (el) { observer.observe(el); });
    } catch (e) {
      // 任何异常都退回到「全部可见」，宁可不动画也不要空白页
      revealAll();
    }
  }

  /* ── 2. 哈希路由面板 ────────────────────────────────────── */
  var ROUTES = ['index', 'information', 'projects'];
  var panels = {};
  ROUTES.forEach(function (route) {
    var el = document.querySelector('[data-panel="' + route + '"]');
    if (el) panels[route] = el;
  });
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-links a[href^="#"]'));
  var skipLink = document.querySelector('.skip-link');
  var main = document.querySelector('main.panels');
  var siteFooter = document.querySelector('.site-footer');
  var activeRoute = '';
  var mounted = false;
  var transitionTimer = 0;
  var transitionVersion = 0;
  var footerGhost = null;
  var wheelLocked = false;      // 滚轮已经触发过一次切换，等它停下来（见「滚轮切换面板」）

  function isRoute(name) {
    return ROUTES.indexOf(name) !== -1;
  }

  // 把 hash 规范化成已知路由；未知或空 hash 回退到 #index
  function normalizeUrl(route) {
    try {
      history.replaceState(null, '', location.pathname + location.search + '#' + route);
    } catch (e) {
      location.hash = route;
    }
  }

  function setNavState(route) {
    navLinks.forEach(function (link) {
      var target = link.getAttribute('href').slice(1);
      if (target === route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    // 跳转链接始终指向当前面板
    if (skipLink) skipLink.setAttribute('href', '#' + route);
    if (typeof placeIndicator === 'function') placeIndicator();
    if (typeof updateScroll === 'function') updateScroll();
  }

  function scrollToY(y) {
    try {
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    } catch (e) {
      window.scrollTo(0, y);
    }
  }
  function scrollToTop() { scrollToY(0); }

  function focusPanel(panel) {
    if (!panel) return;
    try { panel.focus({ preventScroll: true }); }
    catch (e) { panel.focus(); }
  }

  // 面板从 display:none 变为可见后，把视口内的入场元素揭示出来；
  // 其余元素继续交给 IntersectionObserver 在滚动时揭示。
  function revealPanel(panel) {
    if (!panel) return;
    var list = panel.querySelectorAll('.scroll-reveal');
    if (!list.length) return;
    if (prefersReduced || !('IntersectionObserver' in window)) {
      list.forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    requestAnimationFrame(function () {
      list.forEach(function (el) {
        if (el.classList.contains('is-visible')) return;
        var rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.94 && rect.bottom > 0) reveal(el);
      });
    });
  }

  /* ── 共享人像：首页 ⇄ 关于 的飞行过渡（FLIP） ──────────── */
  var flyer = null;
  var flyerAnim = null;
  var flyerTimer = 0;

  function endFlight() {
    window.clearTimeout(flyerTimer);
    flyerTimer = 0;
    if (flyerAnim) {
      try { flyerAnim.cancel(); } catch (e) { /* 忽略 */ }
      flyerAnim = null;
    }
    if (flyer && flyer.parentNode) flyer.parentNode.removeChild(flyer);
    flyer = null;
    root.classList.remove('photo-flying');
  }

  function sharedPhoto(route) {
    return panels[route] ? panels[route].querySelector('[data-shared-photo]') : null;
  }

  // 只在首页与关于之间飞；返回起点矩形（若上一次飞行未结束，从飞行层当前位置接力）
  function flightStart(fromRoute, toRoute) {
    var pair = (fromRoute === 'index' && toRoute === 'information') ||
               (fromRoute === 'information' && toRoute === 'index');
    if (!pair) return null;
    var rect = null;
    if (flyer) rect = flyer.getBoundingClientRect();
    else {
      var src = sharedPhoto(fromRoute);
      if (src) rect = src.getBoundingClientRect();
    }
    return rect && rect.width > 0 ? rect : null;
  }

  // 忽略 transform（面板入场动画带位移）的目标位置：沿 offsetParent 累加
  function layoutRect(el) {
    var x = 0, y = 0, n = el;
    while (n) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { left: x - window.scrollX, top: y - window.scrollY, width: el.offsetWidth, height: el.offsetHeight };
  }

  function startFlight(toRoute, from) {
    var dst = sharedPhoto(toRoute);
    var img = dst ? dst.querySelector('img') : null;
    if (!from || !dst || !img || typeof document.body.animate !== 'function') return;
    var to = layoutRect(dst);
    if (!to.width) return;

    flyer = document.createElement('div');
    flyer.className = 'photo-flyer';
    flyer.setAttribute('aria-hidden', 'true');
    flyer.style.width = from.width + 'px';
    flyer.style.height = from.height + 'px';
    var clone = document.createElement('img');
    clone.src = img.currentSrc || img.src;
    clone.alt = '';
    clone.decoding = 'sync';
    flyer.appendChild(clone);
    document.body.appendChild(flyer);
    root.classList.add('photo-flying');
    if (toRoute === 'index') root.classList.add('photo-travel');

    var sx = to.width / from.width, sy = to.height / from.height;
    flyerAnim = flyer.animate([
      { transform: 'translate3d(' + from.left + 'px,' + from.top + 'px,0) scale(1,1)' },
      { transform: 'translate3d(' + to.left + 'px,' + to.top + 'px,0) scale(' + sx + ',' + sy + ')' }
    ], { duration: 720, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' });
    flyerAnim.onfinish = endFlight;
    flyerTimer = window.setTimeout(endFlight, 1400);   // 兜底：动画异常也不会留下浮层
  }

  // 切换途中、滚轮还没停下来时，页面不能滚动。触控板的惯性和滚轮的余量多半已经不能 preventDefault，
  // 不锁住的话，往下翻时它们会接着滚新面板，落定时又被拉回顶部，看起来一顿一顿的
  function syncHold() {
    root.classList.toggle('is-held', wheelLocked || transitionTimer !== 0);
  }

  function clearPanelTransition() {
    transitionVersion += 1;
    window.clearTimeout(transitionTimer);
    transitionTimer = 0;
    if (footerGhost) footerGhost.parentNode.removeChild(footerGhost);
    footerGhost = null;
    ROUTES.forEach(function (route) {
      if (!panels[route]) return;
      panels[route].classList.remove(
        'panel-outgoing', 'panel-incoming', 'panel-next', 'panel-prev'
      );
    });
    syncHold();
  }

  // 页脚原来看得见（在 top 处），切换后被更高的新面板顶走了：留一个替身在原处，和旧面板一起淡出
  function ghostFooter(top, direction) {
    if (!siteFooter || top >= window.innerHeight || Math.abs(siteFooter.getBoundingClientRect().top - top) < 1) return;
    footerGhost = siteFooter.cloneNode(true);
    footerGhost.classList.add('footer-ghost', 'panel-outgoing', 'panel-' + direction);
    footerGhost.setAttribute('aria-hidden', 'true');
    footerGhost.style.top = top + 'px';
    Array.prototype.forEach.call(footerGhost.querySelectorAll('[id], a'), function (el) {
      el.removeAttribute('id');
      el.removeAttribute('href');
    });
    document.body.appendChild(footerGhost);
  }

  function settleRoute(route, opts) {
    opts = opts || {};
    activeRoute = route;
    root.setAttribute('data-route', route);
    // 离开首页后才清掉「人像落地」标记，避免首页入场动画在可见时重放
    if (route !== 'index') root.classList.remove('photo-travel');
    setNavState(route);
    closeMenu();
    if (panels.projects) panels.projects.style.scrollMarginTop = '';   // 见 returnToProject
    scrollToTop();
    if (opts.focus) focusPanel(panels[route] || panels.index);
    revealPanel(panels[route] || panels.index);
  }

  function showRoute(route, opts) {
    opts = opts || {};
    var panel = panels[route] || panels.index;
    if (!panel) return;
    var changed = activeRoute !== route || !mounted;

    if (changed) {
      var oldRoute = activeRoute || route;
      var oldPanel = panels[oldRoute] || null;
      var fromIndex = ROUTES.indexOf(oldRoute);
      var toIndex = ROUTES.indexOf(route);
      var direction = toIndex >= fromIndex ? 'next' : 'prev';
      var flightFrom = flightStart(oldRoute, route);
      endFlight();
      clearPanelTransition();

      if (!mounted || motionReduced() || prefersReduced || !oldPanel || oldPanel === panel) {
        settleRoute(route, opts);
        mounted = true;
        return;
      }

      // 旧面板脱离文档流，停在眼前的位置淡出：页面高度只变这一次，滚动位置归零时旧内容也不会跟着跳
      var outTop = main ? main.getBoundingClientRect().top : 0;
      var footTop = siteFooter ? siteFooter.getBoundingClientRect().top : Infinity;
      var version = transitionVersion;
      activeRoute = route;
      root.setAttribute('data-route', route);
      oldPanel.style.setProperty('--out-top', outTop + 'px');
      oldPanel.classList.add('panel-outgoing', 'panel-' + direction);
      panel.classList.add('panel-incoming', 'panel-' + direction);
      transitionTimer = window.setTimeout(function () {
        if (version !== transitionVersion) return;
        clearPanelTransition();
        settleRoute(route, opts);
      }, 520);
      syncHold();
      scrollToTop();
      setNavState(route);
      closeMenu();
      ghostFooter(footTop, direction);
      startFlight(route, flightFrom);
      if (opts.focus) focusPanel(panel);
      revealPanel(panel);
      mounted = true;
    } else if (opts.sameRoute) {
      endFlight();
      clearPanelTransition();
      settleRoute(route, opts);
    } else {
      clearPanelTransition();
      settleRoute(route, opts);
    }
  }

  function syncFromLocation(opts) {
    var raw = location.hash.replace(/^#/, '');
    var route = isRoute(raw) ? raw : 'index';
    var fallback = raw !== route;
    if (fallback) normalizeUrl(route);       // 规范化 URL，不新增历史记录
    showRoute(route, {
      focus: !!(opts && opts.focus),
      sameRoute: fallback
    });
  }

  // 浏览器前进 / 后退、手动改 hash、点击页内链接都会触发 hashchange
  window.addEventListener('hashchange', function () {
    syncFromLocation({ focus: true });
  });

  // 同路由链接不会触发 hashchange，这里拦截并做「回到顶部 + 聚焦」
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!link) return;
    if (link.target && link.target !== '_self') return;
    var href = link.getAttribute('href');
    if (!href || href.charAt(0) !== '#') return;
    var route = href.slice(1);
    if (!isRoute(route)) return;
    if (route === activeRoute) {
      e.preventDefault();
      showRoute(route, { focus: true, sameRoute: true });
    }
  });

  /* 从项目页回来：停在点进去时的位置，不再从第一张卡片看起。
     点进项目时记下链接在屏幕上的高度，回来后放回同一高度，中间换了语言也不会偏；
     没有记录（直接打开的项目页、从别的项目页转过去的）或窗口变小放不下时，让那张卡片居中。 */
  var LEFT_KEY = 'myuin-project-left';

  if (panels.projects) {
    panels.projects.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a[href^="projects/"]') : null;
      if (!link) return;
      try {
        sessionStorage.setItem(LEFT_KEY, JSON.stringify({
          href: link.getAttribute('href'), top: layoutRect(link).top, key: e.detail === 0   // key：用键盘按的
        }));
      } catch (err) { /* 隐私模式下忽略 */ }
    });
  }

  // 按后退键时，这一页多半是从浏览器缓存里原样恢复的：Chrome 还停在原处，
  // Safari 会因为 scrollRestoration 是 manual 而回到顶部，这里放回离开时的位置
  var leftY = 0;
  window.addEventListener('pagehide', function () { leftY = window.scrollY; });
  window.addEventListener('pageshow', function (e) { if (e.persisted) scrollToY(leftY); });

  // 其余情况网页会重新打开，启动时用一次；刷新、从别处进来都照旧从顶部开始
  function returnToProject() {
    var nav = window.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    var type = nav ? nav.type : 'navigate';
    var left = null, href = '';
    try { left = JSON.parse(sessionStorage.getItem(LEFT_KEY)); } catch (e) { /* 忽略 */ }
    if (type === 'back_forward') {                       // 浏览器的后退键
      href = left ? left.href : '';
    } else if (type === 'navigate' && document.referrer.indexOf(location.origin + '/') === 0) {   // 项目页上的链接
      href = (/\/(projects\/[\w-]+\.html)(?:[?#]|$)/.exec(document.referrer) || [])[1] || '';
    }
    var link = href ? panels.projects.querySelector('a[href="' + href + '"]') : null;
    if (!link) return;

    var at = left && left.href === href ? left.top : NaN, y = -1, watch = null;

    function end() {
      if (watch) watch.disconnect();
      watch = null;
      root.style.overflowAnchor = '';
    }

    function place() {
      // 已经不在上次放的位置：访客自己滚动了，或者切换了面板，不再插手
      var kept = y < 0 || Math.abs(window.scrollY - Math.min(y, root.scrollHeight - root.clientHeight)) < 2;
      if (!kept || activeRoute !== 'projects') { end(); return; }

      var head = header ? header.offsetHeight : 0, view = window.innerHeight;
      var box = layoutRect(link), top = at;
      if (!(at + box.height > head && at < view)) {
        box = layoutRect(link.closest('.feature-card') || link);
        top = head + Math.max(16, (view - head - box.height) / 2);
      }
      scrollToY(Math.max(0, window.scrollY + box.top - top));
      y = window.scrollY;
      // 页面解析完，浏览器还会自己滚到 #projects 的开头：把它的落点也改到这里，下次切换面板时还原
      var pad = parseFloat(window.getComputedStyle(root).scrollPaddingTop) || 0;
      panels.projects.style.scrollMarginTop = layoutRect(panels.projects).top - pad + 'px';
    }

    place();
    // 网页字体陆续换上时，上方文字的高度会变：加载完之前，高度一变就在同一帧里重新对齐
    if ('ResizeObserver' in window && document.fonts) {
      root.style.overflowAnchor = 'none';   // 不让浏览器也来调整，这样 scrollY 变了就一定是访客在滚
      watch = new ResizeObserver(place);
      watch.observe(panels.projects);
      window.addEventListener('load', function () {
        // 用键盘点进去的，焦点也放回这个链接，接着按 Tab 不会跳到列表开头
        var focused = document.activeElement;
        if (left && left.key && (focused === panels.projects || focused === document.body)) link.focus({ preventScroll: true });
        requestAnimationFrame(function () {   // 中文字体的样式表刚生效，等它开始下载字体
          requestAnimationFrame(function () { document.fonts.ready.then(end); });
        });
      });
    }

    // 看过的卡片直接显示，不重放入场
    targets.forEach(function (el) {
      if (!panels.projects.contains(el) || layoutRect(el).top >= window.innerHeight) return;
      el.style.transition = 'none';
      el.classList.add('is-visible');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { el.style.transition = ''; });
      });
    });
  }

  /* ── 3. 主题切换 ────────────────────────────────────────── */
  var STORAGE_KEY = 'myuin-theme';
  var toggle = document.querySelector('.theme-toggle');
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  var themeFadeTimer = 0;

  function currentTheme() {
    var explicit = root.getAttribute('data-theme');
    if (explicit === 'dark' || explicit === 'light') return explicit;
    return media.matches ? 'dark' : 'light';
  }

  function syncToggle() {
    if (!toggle) return;
    var isDark = currentTheme() === 'dark';
    toggle.setAttribute('aria-pressed', String(isDark));
    toggle.setAttribute('aria-label', isDark
      ? msg('theme.toLight', '切换到浅色主题')
      : msg('theme.toDark', '切换到深色主题'));
  }

  if (toggle) {
    syncToggle();
    toggle.addEventListener('click', function () {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      if (!liveReduced()) {
        root.classList.add('theme-fade');
        window.clearTimeout(themeFadeTimer);
        themeFadeTimer = window.setTimeout(function () { root.classList.remove('theme-fade'); }, 450);
      }
      root.setAttribute('data-theme', next);
      try { localStorage.setItem(STORAGE_KEY, next); } catch (e) { /* 忽略 */ }
      syncToggle();
    });
    // 未手动选择时，跟随系统变化
    var onSystemChange = function () {
      if (!root.getAttribute('data-theme')) syncToggle();
    };
    if (media.addEventListener) media.addEventListener('change', onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  /* ── 4. 移动端导航菜单 ──────────────────────────────────── */
  var navToggle = document.querySelector('.nav-toggle');
  var navList = document.getElementById('nav-links');
  var mobileQuery = window.matchMedia('(max-width: 640px)');

  function syncMenuLabel() {
    if (!navToggle) return;
    var open = navToggle.getAttribute('aria-expanded') === 'true';
    navToggle.setAttribute('aria-label', open
      ? msg('nav.close', '关闭导航菜单')
      : msg('nav.open', '打开导航菜单'));
  }

  function setMenu(open, opts) {
    if (!navToggle || !navList) return;
    navList.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    syncMenuLabel();
    if (!open && opts && opts.refocus) navToggle.focus();
  }

  function closeMenu(opts) {
    if (!navList || !navList.classList.contains('is-open')) return;
    setMenu(false, opts);
  }

  if (navToggle && navList) {
    syncMenuLabel();
    navToggle.addEventListener('click', function () {
      setMenu(navToggle.getAttribute('aria-expanded') !== 'true');
    });
    // 点击菜单外部关闭
    document.addEventListener('click', function (e) {
      if (!navList.classList.contains('is-open')) return;
      if (navList.contains(e.target) || navToggle.contains(e.target)) return;
      closeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navList.classList.contains('is-open')) {
        closeMenu({ refocus: true });
      }
    });
    var onBreakpoint = function () {
      if (!mobileQuery.matches) closeMenu();
    };
    if (mobileQuery.addEventListener) mobileQuery.addEventListener('change', onBreakpoint);
    else if (mobileQuery.addListener) mobileQuery.addListener(onBreakpoint);
  }

  /* ── 5. 滚轮切换面板 ─────────────────────────────────────── */
  var WHEEL_THRESHOLD = 80;
  var WHEEL_IDLE_DELAY = 180;
  var WHEEL_COOLDOWN = 560;
  var wheelDelta = 0;
  var wheelDirection = 0;
  var wheelLockUntil = 0;
  var wheelLockTimer = 0;
  var wheelLast = null;         // 锁住期间的上一个滚轮事件

  function resetWheelDelta() {
    wheelDelta = 0;
    wheelDirection = 0;
  }

  // 一次滚动 / 触控板惯性只切换一页，静止一会儿后才允许下一次切换
  function armWheelUnlock() {
    window.clearTimeout(wheelLockTimer);
    var delay = Math.max(WHEEL_IDLE_DELAY, wheelLockUntil - Date.now());
    wheelLockTimer = window.setTimeout(unlockWheel, delay);
  }

  function unlockWheel() {
    window.clearTimeout(wheelLockTimer);
    wheelLocked = false;
    resetWheelDelta();
    syncHold();
  }

  function noteWheel(e, size, direction, again) {
    wheelLast = { t: e.timeStamp, size: size, direction: direction, cancelable: e.cancelable, again: again };
  }

  // 锁住期间来的事件，是上一次滚动的惯性，还是又滚了一次？这几种都说明是新的一次：
  // - 停顿过。主线程忙的时候一串惯性会并成一个大事件，那种不算
  // - 反向了
  // - 一串不能取消的事件之后来了一个能取消的：浏览器只让每次滚动的第一个事件能取消
  // 新的一次来得太早时先记下，等切换动画放完再放行
  function isFreshWheel(e, size, direction) {
    var last = wheelLast;
    var again = last.again || (e.timeStamp - last.t > WHEEL_IDLE_DELAY && size < 3 * last.size) ||
      direction !== last.direction || (e.cancelable && !last.cancelable);
    noteWheel(e, size, direction, again);
    return again && Date.now() >= wheelLockUntil;
  }

  document.addEventListener('wheel', function (e) {
    // 保留浏览器缩放；菜单展开时不切换路由
    if (e.ctrlKey || e.metaKey || (navList && navList.classList.contains('is-open'))) {
      resetWheelDelta();
      return;
    }

    var deltaY = e.deltaY;
    if (e.deltaMode === 1) deltaY *= 16;
    else if (e.deltaMode === 2) deltaY *= window.innerHeight;
    if (!deltaY || Math.abs(e.deltaX) > Math.abs(deltaY)) {
      resetWheelDelta();
      return;
    }

    var direction = deltaY > 0 ? 1 : -1, size = Math.abs(deltaY);
    if (wheelLocked) {
      if (!isFreshWheel(e, size, direction)) {
        if (e.cancelable) e.preventDefault();
        armWheelUnlock();
        return;
      }
      unlockWheel();
    }

    var routeIndex = ROUTES.indexOf(activeRoute);
    var nextIndex = routeIndex + direction;
    if (nextIndex < 0 || nextIndex >= ROUTES.length) {
      resetWheelDelta();
      return;
    }

    // 面板内容超出视口时，先让文档自然滚动到对应边界
    var maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    var canScroll = direction > 0
      ? window.scrollY < maxScroll - 1
      : window.scrollY > 1;
    if (canScroll) {
      resetWheelDelta();
      return;
    }

    if (wheelDirection !== direction) {
      wheelDelta = 0;
      wheelDirection = direction;
    }
    wheelDelta += size;
    if (wheelDelta < WHEEL_THRESHOLD) return;

    if (e.cancelable) e.preventDefault();
    wheelLocked = true;
    wheelLockUntil = Date.now() + WHEEL_COOLDOWN;
    noteWheel(e, size, direction, false);
    resetWheelDelta();
    armWheelUnlock();
    syncHold();
    location.hash = ROUTES[nextIndex];
  }, { passive: false });

  /* ── 6. 语言切换（zh-CN / en-US） ───────────────────────── */
  var langTimer = 0;
  var langButtons = Array.prototype.slice.call(document.querySelectorAll('.lang-switch [data-lang]'));

  function syncLangButtons() {
    var current = i18n ? i18n.current() : 'zh-CN';
    langButtons.forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-lang') === current));
    });
  }

  if (i18n && langButtons.length) {
    syncLangButtons();
    langButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var lang = btn.getAttribute('data-lang');
        if (lang === i18n.current()) return;
        window.clearTimeout(langTimer);
        if (liveReduced() || !main) {
          i18n.set(lang);
          syncLangButtons();
          return;
        }
        // 先淡出正文，换字后再淡入；按钮状态立即反馈
        langButtons.forEach(function (b) {
          b.setAttribute('aria-pressed', String(b === btn));
        });
        main.classList.add('is-lang-swap');
        langTimer = window.setTimeout(function () {
          i18n.set(lang);
          syncLangButtons();
          placeIndicator();
          window.requestAnimationFrame(function () { main.classList.remove('is-lang-swap'); });
        }, 170);
      });
    });
    // 语言切换后同步动态 aria-label（主题按钮、导航菜单按钮）
    document.addEventListener('myuin:langchange', function () {
      syncLangButtons();
      syncToggle();
      syncMenuLabel();
    });
  } else {
    // 词典脚本缺失时隐藏语言按钮，避免出现点不动的控件；中文内容保持可见
    var langSwitch = document.querySelector('.lang-switch');
    if (langSwitch) langSwitch.style.display = 'none';
  }

  /* ── 8. 动效辅助：导航指示器 / 滚动进度 / 首页视差 ─────── */
  var header = document.querySelector('.site-header');
  var navEl = document.querySelector('.site-header .nav');
  var indicator = null;
  var indicatorTick = false;

  if (navEl && navLinks.length) {
    indicator = document.createElement('span');
    indicator.className = 'nav-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    navEl.appendChild(indicator);
  }

  function placeIndicator() {
    if (!indicator) return;
    var current = null;
    navLinks.forEach(function (l) { if (l.getAttribute('aria-current') === 'page') current = l; });
    // 手机端导航是下拉菜单，没有指示器
    if (!current || mobileQuery.matches || current.offsetParent === null) {
      root.classList.remove('has-nav-indicator');
      return;
    }
    var nr = navEl.getBoundingClientRect();
    var r = current.getBoundingClientRect();
    indicator.style.width = r.width + 'px';
    indicator.style.height = r.height + 'px';
    indicator.style.transform = 'translate3d(' + (r.left - nr.left) + 'px,' + (r.top - nr.top) + 'px,0)';
    root.classList.add('has-nav-indicator');
    if (!indicator.classList.contains('is-ready')) {
      // 第一次定位不做滑动动画
      window.requestAnimationFrame(function () { indicator.classList.add('is-ready'); });
    }
  }

  function schedulePlaceIndicator() {
    if (indicatorTick) return;
    indicatorTick = true;
    window.requestAnimationFrame(function () {
      indicatorTick = false;
      placeIndicator();
    });
  }
  window.addEventListener('resize', schedulePlaceIndicator);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedulePlaceIndicator);
  document.addEventListener('myuin:langchange', schedulePlaceIndicator);

  // 顶栏阴影 + 阅读进度（rAF 节流，只写 transform/opacity）
  var progress = null;
  var scrollTick = false;
  if (header) {
    progress = document.createElement('span');
    progress.className = 'scroll-progress';
    progress.setAttribute('aria-hidden', 'true');
    header.appendChild(progress);
  }

  function updateScroll() {
    scrollTick = false;
    if (!header) return;
    var y = window.scrollY || 0;
    var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    header.classList.toggle('is-scrolled', y > 8);
    if (progress) {
      var shown = max > 8 && y > 2;
      if (shown) progress.style.transform = 'scaleX(' + Math.min(1, y / max).toFixed(4) + ')';   // 隐藏时保持原长，原地淡出
      progress.style.opacity = shown ? '1' : '0';
    }
  }
  function scheduleScroll() {
    if (scrollTick) return;
    scrollTick = true;
    window.requestAnimationFrame(updateScroll);
  }
  window.addEventListener('scroll', scheduleScroll, { passive: true });
  window.addEventListener('resize', scheduleScroll);

  // 首页指针视差：只在精细指针 + 未减少动态时启用；首页隐藏时不会收到事件
  var heroPanel = panels.index;
  var heroStage = heroPanel ? heroPanel.querySelector('.hero-stage') : null;
  var fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (heroPanel && heroStage) {
    var px = 0, py = 0, parallaxTick = false;
    var applyParallax = function () {
      parallaxTick = false;
      heroStage.style.setProperty('--px', px.toFixed(3));
      heroStage.style.setProperty('--py', py.toFixed(3));
    };
    var setParallax = function (x, y) {
      px = x; py = y;
      if (!parallaxTick) {
        parallaxTick = true;
        window.requestAnimationFrame(applyParallax);
      }
    };
    heroPanel.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || !fineQuery.matches || liveReduced()) return;
      var r = heroPanel.getBoundingClientRect();
      if (!r.width || !r.height) return;
      setParallax(
        Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)),
        Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1))
      );
    });
    heroPanel.addEventListener('pointerleave', function () { setParallax(0, 0); });
  }

  /* 经历时间线：折叠为 logo 节点，点击展开详情（一次一个） */
  var timeline = document.querySelector('.timeline');
  var tlItems = timeline ? Array.prototype.slice.call(timeline.querySelectorAll('.tl-item')) : [];

  function tlSetOpen(item, open) {
    var btn = item.querySelector('.tl-row');
    var detail = item.querySelector('.tl-detail');
    if (!btn || !detail) return;
    btn.setAttribute('aria-expanded', String(open));
    detail.hidden = !open;
    item.classList.toggle('is-open', open);
  }

  if (timeline && tlItems.length) {
    timeline.classList.add('is-interactive');
    tlItems.forEach(function (item) {
      var btn = item.querySelector('.tl-row');
      if (!btn) return;
      btn.disabled = false;
      tlSetOpen(item, false);
      btn.addEventListener('click', function () {
        var wasOpen = item.classList.contains('is-open');
        tlItems.forEach(function (other) { tlSetOpen(other, false); });
        if (!wasOpen) {
          tlSetOpen(item, true);
        }
      });
    });
    // 奖项分组：默认折叠，点击分组行才展开
    var groupBtns = Array.prototype.slice.call(timeline.querySelectorAll('.tl-gbtn'));
    function tlSetGroup(btn, open) {
      btn.setAttribute('aria-expanded', String(open));
      (btn.getAttribute('aria-controls') || '').split(' ').forEach(function (id, i) {
        var li = document.getElementById(id);
        if (!li) return;
        li.classList.toggle('is-collapsed', !open);
        if (open) {
          li.style.animationDelay = (i * 35) + 'ms';
          li.classList.add('is-visible');
        } else {
          li.style.animationDelay = '';
          tlSetOpen(li, false);
        }
      });
    }
    groupBtns.forEach(function (btn) {
      tlSetGroup(btn, false);
      btn.addEventListener('click', function () {
        tlSetGroup(btn, btn.getAttribute('aria-expanded') !== 'true');
      });
    });
    // Esc 收起并把焦点留在节点上
    timeline.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var open = timeline.querySelector('.tl-item.is-open');
      if (!open) return;
      tlSetOpen(open, false);
      var b = open.querySelector('.tl-row');
      if (b) b.focus();
    });
  }

  placeIndicator();
  updateScroll();

  /* ── 7. 页脚年份 + 页脚高度（面板最小高度据此扣除） ────────── */
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
  function syncFooterHeight() {
    if (siteFooter) root.style.setProperty('--footer-height', siteFooter.offsetHeight + 'px');
  }
  syncFooterHeight();
  window.addEventListener('resize', syncFooterHeight);
  document.addEventListener('myuin:langchange', syncFooterHeight);
  if ('ResizeObserver' in window && siteFooter) new ResizeObserver(syncFooterHeight).observe(siteFooter);

  /* ── 启动 ───────────────────────────────────────────────── */
  syncFromLocation({ focus: false });
  if (activeRoute === 'projects') returnToProject();
  // 初始化全部完成后标记就绪，避免内联脚本的兜底计时器误触发
  root.setAttribute('data-panels-ready', '');
})();
