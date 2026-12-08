/* 禾见农创 · 全站轻交互特效（自包含 IIFE，无依赖、无外部资源）
 * 1) 点击特效：光标处涟漪圆环 + 叶片粒子（农业大地色系品牌绿）
 * 2) hero 鼠标视差：识别页面内 [data-speed] 分层元素缓动位移（无则整体跳过）
 * 两类特效均尊重 prefers-reduced-motion；兼容触控笔记本（any-hover: hover）。
 */
(() => {
  'use strict';

  function init() {
    if (!document.body || document.querySelector('.fx-layer')) return;

    const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const anyHoverMq = window.matchMedia('(any-hover: hover)');
    const hoverNoneMq = window.matchMedia('(hover: none)');
    const canHover = () => anyHoverMq.matches || !hoverNoneMq.matches;

    // 品牌绿大地色系（对应 portal.css --green:#14745a 及 #72ad78/#257759 等品牌色）
    const COLORS = ['#14745a', '#72ad78', '#257759', '#256a50', '#3d8b6e', '#5a9c77'];
    const pick = arr => arr[(Math.random() * arr.length) | 0];

    /* ================= 点击特效 ================= */

    const style = document.createElement('style');
    style.textContent =
      '.fx-layer{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}' +
      '.fx-ripple{position:absolute;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;' +
      'border:2px solid;opacity:.62;animation:fxRipple .62s ease-out forwards;will-change:transform,opacity}' +
      '.fx-leaf{position:absolute;border-radius:0 100% 0 100%;opacity:.92;pointer-events:none;' +
      'animation:fxLeaf .72s cubic-bezier(.22,.61,.36,1) forwards;will-change:transform,opacity}' +
      '.fx-ambient{position:absolute;pointer-events:none;border-radius:0 100% 0 100%;opacity:0;' +
      'animation:fxAmbient var(--fx-duration) ease-in-out var(--fx-delay) infinite;will-change:transform,opacity}' +
      '@keyframes fxRipple{from{transform:scale(.22)}to{transform:scale(1.35);opacity:0}}' +
      '@keyframes fxLeaf{from{transform:rotate(0deg) scale(.6)}' +
      'to{transform:translate(var(--fx-dx,0px),var(--fx-dy,-42px)) rotate(var(--fx-rot,140deg)) scale(1);opacity:0}}' +
      '@keyframes fxAmbient{0%{transform:translate3d(0,18px,0) rotate(0deg);opacity:0}' +
      '16%{opacity:.18}55%{transform:translate3d(var(--fx-drift),-44px,0) rotate(105deg);opacity:.13}' +
      '100%{transform:translate3d(var(--fx-drift-back),-104px,0) rotate(225deg);opacity:0}}';
    document.head.appendChild(style);

    const layer = document.createElement('div');
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);

    if (!reduceMq.matches) {
      const ambientCount = window.matchMedia('(max-width: 640px)').matches ? 6 : 10;
      for (let i = 0; i < ambientCount; i++) {
        const particle = document.createElement('span');
        const width = 8 + Math.random() * 9;
        particle.className = 'fx-ambient';
        particle.style.cssText =
          'left:' + (5 + Math.random() * 90).toFixed(2) + '%;' +
          'top:' + (18 + Math.random() * 74).toFixed(2) + '%;' +
          'width:' + width.toFixed(1) + 'px;' +
          'height:' + (width * 1.45).toFixed(1) + 'px;' +
          'background:' + pick(COLORS) + ';' +
          '--fx-duration:' + (14 + Math.random() * 10).toFixed(1) + 's;' +
          '--fx-delay:' + (-Math.random() * 20).toFixed(1) + 's;' +
          '--fx-drift:' + (8 + Math.random() * 24).toFixed(1) + 'px;' +
          '--fx-drift-back:' + (-8 - Math.random() * 20).toFixed(1) + 'px';
        layer.appendChild(particle);
      }
    }

    function spawnRipple(x, y) {
      const r = document.createElement('span');
      r.className = 'fx-ripple';
      r.style.left = x + 'px';
      r.style.top = y + 'px';
      r.style.borderColor = pick(COLORS);
      layer.appendChild(r);
      r.addEventListener('animationend', () => r.remove(), { once: true });
      setTimeout(() => r.remove(), 720);
    }

    function spawnLeaf(x, y) {
      const leaf = document.createElement('span');
      const w = 8 + Math.random() * 8;
      const h = w * (1.25 + Math.random() * 0.25);
      const rad = (-150 + Math.random() * 120) * Math.PI / 180;
      const dist = 30 + Math.random() * 46;
      leaf.className = 'fx-leaf';
      leaf.style.cssText =
        'left:' + x + 'px;top:' + y + 'px;' +
        'width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px;' +
        'margin:' + (-h / 2).toFixed(1) + 'px 0 0 ' + (-w / 2).toFixed(1) + 'px;' +
        'background:' + pick(COLORS) + ';' +
        '--fx-dx:' + (Math.cos(rad) * dist).toFixed(1) + 'px;' +
        '--fx-dy:' + (Math.sin(rad) * dist).toFixed(1) + 'px;' +
        '--fx-rot:' + ((Math.random() * 480 - 240) | 0) + 'deg';
      layer.appendChild(leaf);
      leaf.addEventListener('animationend', () => leaf.remove(), { once: true });
      setTimeout(() => leaf.remove(), 860);
    }

    document.addEventListener('pointerdown', e => {
      if (reduceMq.matches) return;
      spawnRipple(e.clientX, e.clientY);
      const n = 5 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) spawnLeaf(e.clientX, e.clientY);
    }, { passive: true });

    /* ================= hero 鼠标视差 ================= */

    const layers = document.querySelectorAll('[data-speed]');
    if (layers.length) {
      const items = [];
      layers.forEach(el => items.push({ el, speed: parseFloat(el.dataset.speed) || 0 }));
      let targetX = 0, targetY = 0, curX = 0, curY = 0, rafId = 0;
      let enabled = !reduceMq.matches && canHover();

      function render() {
        rafId = 0;
        if (document.hidden) return;
        const dx = targetX - curX, dy = targetY - curY;
        if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
          curX = targetX; curY = targetY;
          return;
        }
        curX += dx * 0.09;
        curY += dy * 0.09;
        for (const it of items) {
          it.el.style.transform =
            'translate3d(' + (-curX * it.speed * 100).toFixed(2) + 'px,' +
            (-curY * it.speed * 100).toFixed(2) + 'px,0)';
        }
        rafId = requestAnimationFrame(render);
      }

      function kick() { if (enabled && !rafId) rafId = requestAnimationFrame(render); }

      const onMove = e => {
        if (!enabled) return;
        targetX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        targetY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        kick();
      };
      document.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('mousemove', onMove, { passive: true });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        } else {
          kick();
        }
      });

      function applyPref() {
        enabled = !reduceMq.matches && canHover();
        if (!enabled) {
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
          for (const it of items) it.el.style.transform = '';
        }
      }
      reduceMq.addEventListener?.('change', applyPref);
      anyHoverMq.addEventListener?.('change', applyPref);
      hoverNoneMq.addEventListener?.('change', applyPref);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
