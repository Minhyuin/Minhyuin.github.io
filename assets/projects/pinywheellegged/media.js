/* 实拍短片：只在画面内播放；系统要求减少动态时不自动播放；右下角按钮可随时暂停 / 播放。
 * 无脚本时 <video controls> 仍可手动播放。 */
(function () {
  'use strict';
  var clips = Array.prototype.slice.call(document.querySelectorAll('[data-pw-clip]'));
  if (!clips.length || !('IntersectionObserver' in window)) return;
  var I18N = window.MYUIN_I18N;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  function msg(key, zh) { return (I18N && I18N.t && I18N.t(key)) || zh; }

  var items = clips.map(function (box) {
    var it = {
      video: box.querySelector('video'), btn: box.querySelector('button'), name: box.parentNode.querySelector('figcaption'),
      visible: false, wanted: !reduced.matches
    };
    it.video.controls = false;
    it.video.muted = true;
    it.btn.hidden = false;
    it.btn.addEventListener('click', function () { it.wanted = !it.wanted; update(it); });
    label(it);
    return it;
  });

  function label(it) {
    it.btn.classList.toggle('is-paused', !it.wanted);
    it.btn.setAttribute('aria-label', (it.wanted ? msg('pw.media.pause', '暂停') : msg('pw.media.play', '播放')) + ' · ' + it.name.textContent.trim());
  }
  function update(it) {
    label(it);
    if (it.wanted && it.visible) {
      var p = it.video.play();
      if (p && p.catch) p.catch(function (e) {
        /* 浏览器拒绝自动播放（如省电模式）：按钮改为「播放」。AbortError 只是滚出画面时的正常中断 */
        if (e.name === 'NotAllowedError') { it.wanted = false; label(it); }
      });
    } else {
      it.video.pause();
    }
  }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      items.forEach(function (it) {
        if (it.video === en.target) { it.visible = en.isIntersecting; update(it); }
      });
    });
  }, { threshold: 0.25 });
  items.forEach(function (it) { io.observe(it.video); });

  if (reduced.addEventListener) reduced.addEventListener('change', function () {
    items.forEach(function (it) { it.wanted = !reduced.matches; update(it); });
  });
  document.addEventListener('myuin:langchange', function () { items.forEach(label); });
})();
