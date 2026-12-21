/* Myuin — 多语言（zh-CN 默认 / en-US）
 * 中文原文保留在 HTML 里；带 data-i18n 的元素在运行时按当前语言替换，
 * 缺失或未知的 key 一律回退到 HTML 原文，绝不置空。
 * 同文件还负责同步 <html lang>、<title>、meta 与 aria-label。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'myuin-lang';
  var DEFAULT_LANG = 'zh-CN';
  var root = document.documentElement;

  /* 英文词典（键名对应 HTML 中的 data-i18n / data-i18n-*） */
  var EN = {
    /* 页面元信息 */
    'meta.title': 'Mingyuan Yu — Personal Homepage',
    'meta.description': 'Personal homepage of Mingyuan Yu. Projects and code are on GitHub.',
    'meta.locale': 'en_US',

    /* 顶栏 / 导航 / 无障碍标签 */
    'skip': 'Skip to main content',
    'nav.label': 'Primary navigation',
    'nav.home': 'Home',
    'nav.about': 'About',
    'nav.projects': 'Projects',
    'nav.skills': 'Skills',
    'nav.contact': 'Contact',
    'nav.open': 'Open navigation menu',
    'nav.close': 'Close navigation menu',
    'lang.label': 'Language',
    'theme.toggle': 'Toggle dark / light theme',
    'theme.toLight': 'Switch to light theme',
    'theme.toDark': 'Switch to dark theme',

    /* 首页 */
    'hero.greeting': 'Hello, welcome to my personal homepage — I\'m Mingyuan Yu.',
    'hero.quote': 'Through hardships, to the stars.',
    'hero.projects': 'View projects',
    'hero.photoAlt': 'Mingyuan Yu crouching in front of a robot',

    /* 关于 */
    'about.eyebrow': 'About',
    'about.title': 'Experience',
    'about.focusLabel': 'Focus',
    'about.focusValue': 'Wheel-legged robotics · Embedded control · Reinforcement learning deployment',
    'about.locationLabel': 'Location',
    'about.locationValue': 'Guangdong · Guangzhou',

    /* 经历时间线 */
    'tl.now': 'Present',
    'tl.m10': 'Oct',
    'tl.m11': 'Nov',
    'tl.aria.1': '2023 · Began undergraduate studies',
    'tl.aria.2': 'Oct 2023 · Joined the PIONEER Robotics Team',
    'tl.aria.3': 'Oct 2024 · Became Vice Captain of the PIONEER Robotics Team',
    'tl.aria.4': 'Oct 2026 · Joined the Physical AI and Robotic Systems Lab, HKUST(GZ)',
    'tl.aria.5': 'Nov 2026 · Confirmed recommendation for postgraduate study at the same college',
    'tl.1.title': 'Began undergraduate studies',
    'tl.1.desc': 'School of Information and Optoelectronic Science and Engineering, SCNU',
    'tl.2.title': 'Joined the <a href="https://github.com/SCNU-PIONEER" target="_blank" rel="noopener">PIONEER Robotics Team<span class="arrow" aria-hidden="true">↗</span></a>',
    'tl.2.desc': 'Joined the team as a core technical member, working on robot hardware, embedded software, and motion-control algorithm development.',
    'tl.3.title': 'Became Vice Captain of the PIONEER Robotics Team',
    'tl.4.title': 'Joined the <a href="https://pairslab.github.io/" target="_blank" rel="noopener">Physical AI and Robotic Systems Lab<span class="arrow" aria-hidden="true">↗</span></a> at HKUST(GZ) as an R&amp;D Intern',
    'tl.5.title': 'Confirmed recommendation for postgraduate study at the same college',

    /* 项目 */
    'projects.eyebrow': 'Projects',
    'projects.title': "What I'm building",
    'projects.p1': 'An STM32H723 / FreeRTOS hardware debugging skill for coding agents: read registers and symbolic variables over J-Link with GDB, and profile CPU load with SEGGER SystemView for before/after comparisons. Windows / Linux, standard library only.',
    'projects.p2': 'MATLAB simulation and various calculation scripts for a wheel-legged robot — the first stop for modeling, trajectory, and controller validation.',
    'projects.p3': 'Control-side code for pig0, compiled, flashed, and debugged with Keil — from circuit board to a running control loop.',
    'projects.p4': 'A reinforcement learning sim2sim and sim2real deployment repo for the Season 26 wheel-legged infantry — policies are aligned in an isomorphic simulation first, then deployed to the real robot.',
    'projects.p5': 'Notes from tinkering with multi-model request multiplexing and scheduling, as a foundation for my own agent toolchain.',
    'projects.moreTitle': 'All 15 repositories',
    'projects.moreBody': 'More repositories and forks, including smc_controller, iDeer, and CLIProxyAPIPlus, are all on GitHub.',
    'projects.tagSimulation': 'Simulation',
    'projects.tagEmbedded': 'Embedded',

    /* 技术栈 */
    'skills.eyebrow': 'Tech stack',
    'skills.title': "Tools I've used",
    'skills.sub': 'Arranged from the board up to the policy.',
    'skills.g1': 'Embedded & real-time systems',
    'skills.g2': 'Robot control & learning',
    'skills.g3': 'Simulation & toolchain',
    'skills.chipSerial': 'CAN / serial communication',
    'skills.chipRL': 'Reinforcement learning',
    'skills.chipLocomotion': 'Wheel-legged / legged motion control',
    'skills.chipDynamics': 'Dynamics modeling',
    'skills.chipAgent': 'Agent Skill development',

    /* 联系 / 页脚 */
    'contact.eyebrow': 'Contact',
    'contact.title': "Let's build things<br>together",
    'contact.body': 'Have ideas about wheel-legged robotics, embedded debugging, or sim2real? Happy to chat on GitHub.',
    'contact.cta': 'Find me on GitHub',
    'footer.allRepos': 'All repositories',
    'footer.top': 'Back to top',
    'footer.hosted': 'Hosted on GitHub Pages',
    'footer.credits': 'Design guidelines reference <a href="https://github.com/TartSlayer/anthropic-style-cn" target="_blank" rel="noopener">anthropic-style-cn</a>; fonts Lora / Poppins / JetBrains Mono are licensed under SIL OFL 1.1'
  };

  var textItems = [];
  var attrItems = [];
  var collected = false;

  function normalize(lang) {
    return lang === 'en-US' ? 'en-US' : DEFAULT_LANG;
  }

  function current() {
    return normalize(root.getAttribute('lang'));
  }

  // 缓存 HTML 原文 / 原始属性，切回中文或 key 缺失时用
  function collect() {
    if (collected) return;
    collected = true;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      textItems.push({
        el: el,
        key: el.getAttribute('data-i18n'),
        html: el.innerHTML
      });
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
      attrItems.push({
        el: el,
        attr: 'aria-label',
        key: el.getAttribute('data-i18n-aria-label'),
        value: el.getAttribute('aria-label') || ''
      });
    });
    document.querySelectorAll('[data-i18n-alt]').forEach(function (el) {
      attrItems.push({
        el: el,
        attr: 'alt',
        key: el.getAttribute('data-i18n-alt'),
        value: el.getAttribute('alt') || ''
      });
    });
    document.querySelectorAll('[data-i18n-content]').forEach(function (el) {
      attrItems.push({
        el: el,
        attr: 'content',
        key: el.getAttribute('data-i18n-content'),
        value: el.getAttribute('content') || ''
      });
    });
  }

  function apply(lang) {
    collect();
    lang = normalize(lang);
    var useEn = lang === 'en-US';
    root.setAttribute('lang', lang);
    root.setAttribute('data-lang', lang);

    textItems.forEach(function (item) {
      var next = item.html;
      if (useEn && typeof EN[item.key] === 'string' && EN[item.key] !== '') {
        next = EN[item.key];
      }
      if (item.el.innerHTML !== next) item.el.innerHTML = next;
    });

    attrItems.forEach(function (item) {
      var next = item.value;
      if (useEn && typeof EN[item.key] === 'string' && EN[item.key] !== '') {
        next = EN[item.key];
      }
      if (item.el.getAttribute(item.attr) !== next) item.el.setAttribute(item.attr, next);
    });

    try {
      document.dispatchEvent(new CustomEvent('myuin:langchange', { detail: { lang: lang } }));
    } catch (e) { /* 忽略旧环境 */ }
  }

  function stored() {
    try {
      return normalize(localStorage.getItem(STORAGE_KEY));
    } catch (e) {
      return DEFAULT_LANG;
    }
  }

  function set(lang) {
    lang = normalize(lang);
    apply(lang);
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* 隐私模式下忽略 */ }
  }

  // 给 site.js 里动态生成的文案用；中文返回 null，由调用方提供中文兜底
  function t(key) {
    if (current() === 'en-US' && typeof EN[key] === 'string' && EN[key] !== '') {
      return EN[key];
    }
    return null;
  }

  window.MYUIN_I18N = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_LANG: DEFAULT_LANG,
    current: current,
    stored: stored,
    apply: apply,
    set: set,
    t: t
  };

  // 初始应用：<head> 内联脚本已按 localStorage 设好 <html lang>
  apply(current());
})();
