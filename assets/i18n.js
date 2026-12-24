/* Myuin — 多语言（en-US 默认 / zh-CN）
 * 正文的中文原文保留在 HTML 里；带 data-i18n 的元素在运行时按当前语言替换，
 * 缺失或未知的 key 一律回退到 HTML 原文，绝不置空。
 * 例外：<title> 与 meta 描述 / 社交标签的 HTML 原文是英文（给搜索引擎和链接预览看），
 * 它们的中文在下面的 ZH 词典里。
 * 同文件还负责同步 <html lang>、<title>、meta、aria-label 与语言按钮的选中态，
 * 并在首次换好字后移除 <head> 内联脚本加的 .i18n-pending（之前正文不绘制，见 site.css）。
 * 不依赖任何第三方库。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'myuin-lang';
  var DEFAULT_LANG = 'en-US';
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
    'hero.charmsAlt': 'Charms on a backpack: an orange pompom and a few RoboMaster cubes',

    /* 关于 */
    'about.eyebrow': 'About',
    'about.title': 'Experience',
    'about.focusLabel': 'Focus',
    'about.focusValue': 'Embedded Control · Embodied Intelligence · Robot Navigation · Agent Development',
    'about.locationLabel': 'Location',
    'about.locationValue': 'Guangdong · Guangzhou',

    /* 经历时间线 */
    'tl.m10': 'Oct',
    'tl.m11': 'Nov',
    'tl.aria.1': '2023 · Began undergraduate studies',
    'tl.aria.2': 'Oct 2023 · Joined the PIONEER Robotics Team',
    'tl.aria.3': 'Oct 2024 · Became Vice Captain of the PIONEER Robotics Team',
    'tl.aria.5': 'Nov 2026 · Confirmed recommendation for postgraduate study at the same college',
    'tl.1.title': 'Began undergraduate studies',
    'tl.1.desc': 'School of Information and Optoelectronic Science and Engineering, SCNU',
    'tl.2.title': 'Joined the <a href="https://github.com/SCNU-PIONEER" target="_blank" rel="noopener">PIONEER Robotics Team<span class="arrow" aria-hidden="true">↗</span></a>',
    'tl.2.desc': 'Joined the team as a core technical member, working on robot hardware, embedded software, and motion-control algorithm development.',
    'tl.3.title': 'Became Vice Captain of the PIONEER Robotics Team',
    'tl.5.title': 'Confirmed recommendation for postgraduate study at the same college',
    'aw.g1': '2024 awards · 7',
    'aw.g2': '2025 awards · 8',
    'aw.g3': '2026 awards · 5',
    'aw.aria.1': 'Apr 2024 · Second Prize, 2nd SCNU Robotics Competition (“Innovation Dream, Robotics Future”)',
    'aw.1.date': 'April 2024',
    'aw.1.title': 'Second Prize, 2nd SCNU Robotics Competition (“Innovation Dream, Robotics Future”)',
    'aw.aria.2': 'May 2024 · Second Prize, 11th Guangdong College Students’ “Holtek Cup” MCU Application Design Competition',
    'aw.2.date': 'May 2024',
    'aw.2.title': 'Second Prize, 11th Guangdong College Students’ “Holtek Cup” MCU Application Design Competition',
    'aw.aria.3': 'May 2024 · First Prize, Robot Competition Award, University League, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.3.date': 'May 2024',
    'aw.3.title': 'First Prize, Robot Competition Award, University League, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.aria.4': 'Jun 2024 · Second Prize, University Championship Regional Competition (Southern Region), the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.4.date': 'June 2024',
    'aw.4.title': 'Second Prize, University Championship Regional Competition (Southern Region), the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.aria.5': 'Jul 2024 · Third Prize, 9th SCNU Optoelectronic Design Competition',
    'aw.5.date': 'July 2024',
    'aw.5.title': 'Third Prize, 9th SCNU Optoelectronic Design Competition',
    'aw.aria.6': 'Aug 2024 · Second Prize, Robot Competition Award, University Championship, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.6.date': 'August 2024',
    'aw.6.title': 'Second Prize, Robot Competition Award, University Championship, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.aria.7': 'Aug 2024 · Third Prize, University Championship National Finals, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.7.date': 'August 2024',
    'aw.7.title': 'Third Prize, University Championship National Finals, the 23rd National College Students’ Robot Competition (RoboMaster 2024)',
    'aw.aria.8': 'Apr 2025 · Second Prize, 3rd SCNU Robotics Competition (“Innovation Dream, Robotics Future”)',
    'aw.8.date': 'April 2025',
    'aw.8.title': 'Second Prize, 3rd SCNU Robotics Competition (“Innovation Dream, Robotics Future”)',
    'aw.aria.9': 'May 2025 · Third Prize, University League (Guangxi Station), the 24th National College Students’ Robot Competition (RoboMaster 2025)',
    'aw.9.date': 'May 2025',
    'aw.9.title': 'Third Prize, University League (Guangxi Station), the 24th National College Students’ Robot Competition (RoboMaster 2025)',
    'aw.aria.10': 'May 2025 · Third Prize, Robot Competition Award, University League, the 24th National College Students’ Robot Competition (RoboMaster 2025)',
    'aw.10.date': 'May 2025',
    'aw.10.title': 'Third Prize, Robot Competition Award, University League, the 24th National College Students’ Robot Competition (RoboMaster 2025)',
    'aw.aria.11': 'May 2025 · First Prize, 10th SCNU Optoelectronic Design Competition (“Connecting with the World through Optoelectronics”)',
    'aw.11.date': 'May 2025',
    'aw.11.title': 'First Prize, 10th SCNU Optoelectronic Design Competition (“Connecting with the World through Optoelectronics”)',
    'aw.aria.12': 'Jun 2025 · Gold Award, SCNU Round of the China International College Students’ Innovation Competition (2025)',
    'aw.12.date': 'June 2025',
    'aw.12.title': 'Gold Award, SCNU Round of the China International College Students’ Innovation Competition (2025)',
    'aw.aria.13': 'Aug 2025 · Third Prize, Southeast Region, 13th National College Students Optoelectronic Design Competition',
    'aw.13.date': 'August 2025',
    'aw.13.title': 'Third Prize, Southeast Region, 13th National College Students Optoelectronic Design Competition',
    'aw.aria.14': 'Aug 2025 · Gold Award, Guangdong Provincial Round of the China International College Students’ Innovation Competition (2025)',
    'aw.14.date': 'August 2025',
    'aw.14.title': 'Gold Award, Guangdong Provincial Round of the China International College Students’ Innovation Competition (2025)',
    'aw.aria.15': 'Nov 2025 · Silver Award, National Finals of the China International College Students’ Innovation Competition (2025)',
    'aw.15.date': 'November 2025',
    'aw.15.title': 'Silver Award, National Finals of the China International College Students’ Innovation Competition (2025)',
    'aw.aria.16': 'May 2026 · Third Prize, University League (South China Station), the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.16.date': 'May 2026',
    'aw.16.title': 'Third Prize, University League (South China Station), the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.aria.17': 'May 2026 · Third Prize, Robot Competition Award, University League, the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.17.date': 'May 2026',
    'aw.17.title': 'Third Prize, Robot Competition Award, University League, the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.aria.18': 'Jun 2026 · First Prize, University Championship Regional Competition (Northern Region), the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.18.date': 'June 2026',
    'aw.18.title': 'First Prize, University Championship Regional Competition (Northern Region), the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.aria.19': 'Jul 2026 · Third Prize, Robot Competition Award, University Championship, the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.19.date': 'July 2026',
    'aw.19.title': 'Third Prize, Robot Competition Award, University Championship, the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.aria.20': 'Aug 2026 · Third Prize, University Championship National Finals, the 25th National College Students’ Robot Competition (RoboMaster 2026)',
    'aw.20.date': 'August 2026',
    'aw.20.title': 'Third Prize, University Championship National Finals, the 25th National College Students’ Robot Competition (RoboMaster 2026)',

    /* 项目 */
    'projects.eyebrow': 'Projects',
    'projects.title': "What I'm building",
    'projects.featEyebrow': 'RoboMaster',
    'projects.featText': 'Competed in RoboMaster 2026 as wheel-legged infantry robots (No. 3 and No. 4).',
    'projects.featRole': 'My role: whole-robot embedded system development · motion-control algorithm development',
    'projects.featAlt1': 'Photo of the PinyWheellegged No.1 robot',
    'projects.featAlt2': 'Photo of the PinyWheellegged No.2 robot',
    'projects.featCta': 'View project page',
    'projects.lgEyebrow': 'Wheel-legged robot',
    'projects.lgText': 'A wheel-legged robot with five-bar legs that jumps, crosses rough ground and gets back up after a fall.',
    'projects.lgRole': 'My role: embedded system and motion-control development',
    'projects.lgAlt': 'Studio photo of the Leggy wheel-legged robot',
    'projects.pcEyebrow': 'Embedded framework',
    'projects.pcText': "The PIONEER team's embedded robot framework: layered from the chip up to the application, running on FreeRTOS, with one shared foundation for every robot type.",
    'projects.pcRole': 'My role: framework architecture design · core module development',
    'projects.pcAlt': 'PinyCore architecture diagram: modules grouped into App, Common, System and Utils',
    'projects.shEyebrow': 'RoboMaster',
    'projects.shText': 'Competed in RoboMaster 2025 as an omni-wheel infantry robot (No. 3).',
    'projects.shRole': 'My role: whole-robot embedded system development · motion-control algorithm development',
    'projects.shAlt': 'Photo of the Shrimp omni-wheel infantry robot',
    'projects.shTagOmni': 'Omni wheels',
    'projects.moreTitle': 'More repositories',
    'projects.p1': 'An STM32H723 / FreeRTOS hardware debugging skill for coding agents: read registers and symbolic variables over J-Link with GDB, and profile CPU load with SEGGER SystemView for before/after comparisons. Windows / Linux, standard library only.',
    'projects.p2': 'MATLAB simulation and various calculation scripts for a wheel-legged robot — the first stop for modeling, trajectory, and controller validation.',
    'projects.p3': 'Control-side code for pig0, compiled, flashed, and debugged with Keil — from circuit board to a running control loop.',
    'projects.p4': 'A reinforcement learning sim2sim and sim2real deployment repo for the Season 26 wheel-legged infantry — policies are aligned in an isomorphic simulation first, then deployed to the real robot.',
    'projects.p5': 'Notes from tinkering with multi-model request multiplexing and scheduling, as a foundation for my own agent toolchain.',
    'projects.allTitle': 'All 15 repositories',
    'projects.moreBody': 'More repositories and forks, including smc_controller, iDeer, and CLIProxyAPIPlus, are all on GitHub.',
    'projects.tagSimulation': 'Simulation',
    'projects.tagEmbedded': 'Embedded',


    /* 页脚 */
    'footer.top': 'Back to top',
  };

  /* 中文词典：只放 HTML 原文是英文的元素（<title>、meta 描述 / 社交标签） */
  var ZH = {
    'meta.title': 'Mingyuan Yu',
    'meta.description': 'Mingyuan Yu 的个人主页。项目与代码都在 GitHub 上。',
    'meta.locale': 'zh_CN'
  };

  var textItems = [];
  var attrItems = [];
  var collected = false;

  // 子页面（如 projects/*.html）可在本脚本之前注入额外词条：
  // window.MYUIN_EN_EXTRA = { key: 'text' }（英文），window.MYUIN_ZH_EXTRA（HTML 原文是英文的元素的中文）
  if (window.MYUIN_EN_EXTRA && typeof window.MYUIN_EN_EXTRA === 'object') {
    Object.keys(window.MYUIN_EN_EXTRA).forEach(function (k) { EN[k] = window.MYUIN_EN_EXTRA[k]; });
  }
  if (window.MYUIN_ZH_EXTRA && typeof window.MYUIN_ZH_EXTRA === 'object') {
    Object.keys(window.MYUIN_ZH_EXTRA).forEach(function (k) { ZH[k] = window.MYUIN_ZH_EXTRA[k]; });
  }

  function normalize(lang) {
    return lang === 'zh-CN' || lang === 'en-US' ? lang : DEFAULT_LANG;
  }

  function current() {
    return normalize(root.getAttribute('lang'));
  }

  // 缓存 HTML 原文 / 原始属性，切回中文（ZH 里没有的 key）或 key 缺失时用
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
    var dict = lang === 'en-US' ? EN : ZH;
    root.setAttribute('lang', lang);
    root.setAttribute('data-lang', lang);

    textItems.forEach(function (item) {
      var next = item.html;
      if (typeof dict[item.key] === 'string' && dict[item.key] !== '') {
        next = dict[item.key];
      }
      if (item.el.innerHTML !== next) item.el.innerHTML = next;
    });

    attrItems.forEach(function (item) {
      var next = item.value;
      if (typeof dict[item.key] === 'string' && dict[item.key] !== '') {
        next = dict[item.key];
      }
      if (item.el.getAttribute(item.attr) !== next) item.el.setAttribute(item.attr, next);
    });

    // 语言按钮的选中态与换字同步，首屏显示时就是对的（site.js / project.js 之后也会同步）
    document.querySelectorAll('.lang-switch [data-lang]').forEach(function (btn) {
      var pressed = String(btn.getAttribute('data-lang') === lang);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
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

  // 初始应用：按已保存的偏好换字（没有偏好时英文）。<head> 内联脚本已按同一规则设好 <html lang>，
  // 并加了 .i18n-pending 让正文先不绘制；这里换完字再显示，首屏不会先闪出另一种语言。
  // <body lang="zh-CN"> 只描述无 JS 时的中文原文，有 JS 后统一由 <html lang> 决定。
  if (document.body) document.body.removeAttribute('lang');
  apply(stored());
  root.classList.remove('i18n-pending');
})();
