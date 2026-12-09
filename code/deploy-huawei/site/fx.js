/* 禾见农创 · 全站轻交互与植保巡检无人机特效（自包含 IIFE，无依赖、无外部资源）
 * 1) 点击特效：光标处涟漪圆环 + 叶片粒子（农业大地色系品牌绿）
 * 2) hero 鼠标视差：识别页面内 [data-speed] 分层元素缓动位移
 * 3) hero 植保无人机多航点巡检 + 自动雾化喷灌特效：跨空巡航、机身侧倾尾流、云台光谱巡检扫描束、双喷头雾化补水与冠层水纹涟漪
 */
(() => {
  'use strict';

  function init() {
    if (!document.body || document.querySelector('.fx-layer')) return;

    const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const anyHoverMq = window.matchMedia('(any-hover: hover)');
    const hoverNoneMq = window.matchMedia('(hover: none)');
    const canHover = () => anyHoverMq.matches || !hoverNoneMq.matches;

    const COLORS = ['#14745a', '#72ad78', '#257759', '#256a50', '#3d8b6e', '#5a9c77'];
    const pick = arr => arr[(Math.random() * arr.length) | 0];

    /* ================= 1. 全站点击涟漪与叶片粒子 ================= */

    const style = document.createElement('style');
    style.textContent =
      '.fx-layer{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}' +
      '.fx-ripple{position:absolute;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;' +
      'border:2px solid;opacity:.62;animation:fxRipple .62s ease-out forwards;will-change:transform,opacity}' +
      '.fx-leaf{position:absolute;border-radius:0 100% 0 100%;opacity:.92;pointer-events:none;' +
      'animation:fxLeaf .72s cubic-bezier(.22,.61,.36,1) forwards;will-change:transform,opacity}' +
      '@keyframes fxRipple{from{transform:scale(.22)}to{transform:scale(1.35);opacity:0}}' +
      '@keyframes fxLeaf{from{transform:rotate(0deg) scale(.6)}' +
      'to{transform:translate(var(--fx-dx,0px),var(--fx-dy,-42px)) rotate(var(--fx-rot,140deg)) scale(1);opacity:0}}';
    document.head.appendChild(style);

    const layer = document.createElement('div');
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);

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

    /* ================= 2. Hero 鼠标视差 ================= */

    let parallaxX = 0, parallaxY = 0;
    const layers = document.querySelectorAll('[data-speed]');
    if (layers.length) {
      const items = [];
      layers.forEach(el => items.push({ el, speed: parseFloat(el.dataset.speed) || 0 }));
      let targetX = 0, targetY = 0, curX = 0, curY = 0, rafId = 0;
      let enabled = !reduceMq.matches && canHover();

      function renderParallax() {
        rafId = 0;
        const dx = targetX - curX, dy = targetY - curY;
        if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
          curX = targetX; curY = targetY;
          return;
        }
        curX += dx * 0.09;
        curY += dy * 0.09;
        parallaxX = curX;
        parallaxY = curY;
        for (const it of items) {
          it.el.style.transform =
            'translate3d(' + (-curX * it.speed * 100).toFixed(2) + 'px,' +
            (-curY * it.speed * 100).toFixed(2) + 'px,0)';
        }
        rafId = requestAnimationFrame(renderParallax);
      }

      function kick() { if (enabled && !rafId) rafId = requestAnimationFrame(renderParallax); }

      const onMove = e => {
        if (!enabled) return;
        targetX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        targetY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        kick();
      };
      document.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('mousemove', onMove, { passive: true });
    }

    /* ================= 3. Hero 植保巡检无人机：多站点动态巡检 + 自动喷灌特效 ================= */

    const stage = document.getElementById('hero-drone-stage');
    const canvas = document.getElementById('hero-drone-canvas');
    const droneEl = document.getElementById('hero-drone');
    const statusTextEl = document.getElementById('drone-status-text');
    const dotsWrap = document.getElementById('hero-patrol-dots');

    if (stage && canvas && droneEl) {
      const ctx = canvas.getContext('2d');
      let cw = 0, ch = 0, dpr = 1;
      let droplets = [];
      let splashes = [];
      let trail = [];

      // 三个园区真实巡检航点（保持约 23%~30% 天空高度，覆盖前排梯田、中坡梯田、右侧玻璃温室）
      const WAYPOINTS = [
        { rx: 0.51, ry: 0.27, groundRatio: 0.77, scale: 1.05, label: '巡检喷灌 · 前排梯田 F01', mode: 'spray' },
        { rx: 0.69, ry: 0.22, groundRatio: 0.68, scale: 0.96, label: '自动补水 · 中坡梯田 F03', mode: 'both' },
        { rx: 0.87, ry: 0.26, groundRatio: 0.72, scale: 1.00, label: '光谱巡检 · 玻璃温室 G03', mode: 'scan' },
      ];
      // 循环巡检路线序列：0 -> 1 -> 2 -> 1 -> 0 ...
      const ROUTE = [0, 1, 2, 1];
      let routeIdx = 0;
      let activeWp = 0;
      let curX = 0, curY = 0, curScale = 1, vx = 0, vy = 0, bankDeg = 0;
      let legElapsed = 0;
      const LEG_TRAVEL_SEC = 2.6; // 跨站点巡航飞行时长（干脆利落、肉眼清晰可见划过天空）
      const LEG_HOVER_SEC = 1.25; // 到站悬停扫描/精准喷灌时长
      let manualTargetWp = null;
      let manualFrom = null;
      let lastTs = 0;
      let clock = 0;

      function resizeCanvas() {
        const rect = stage.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cw = Math.max(320, rect.width || window.innerWidth);
        ch = Math.max(260, rect.height || 452);
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!curX) {
          curX = cw * WAYPOINTS[0].rx;
          curY = ch * WAYPOINTS[0].ry;
        }
      }
      resizeCanvas();
      window.addEventListener('resize', resizeCanvas, { passive: true });

      function updateWaypointsUI(wpIndex) {
        if (activeWp === wpIndex) return;
        activeWp = wpIndex;
        if (statusTextEl) statusTextEl.textContent = WAYPOINTS[wpIndex].label;
        if (dotsWrap) {
          dotsWrap.querySelectorAll('button').forEach((b, idx) => {
            b.classList.toggle('is-active', idx === wpIndex);
          });
        }
      }
      if (statusTextEl) statusTextEl.textContent = WAYPOINTS[0].label;

      // 支持点击底部圆点直接调度无人机飞往指定园区航点巡检
      dotsWrap?.addEventListener('click', e => {
        const btn = e.target.closest('button[data-waypoint]');
        if (!btn) return;
        const idx = Number(btn.dataset.waypoint);
        if (Number.isFinite(idx) && WAYPOINTS[idx]) {
          manualFrom = { x: curX, y: curY, scale: curScale };
          manualTargetWp = idx;
          legElapsed = 0;
          updateWaypointsUI(idx);
        }
      });

      function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      }

      function stepFrame(nowMs) {
        const dt = lastTs ? Math.min(Math.max((nowMs - lastTs) / 1000, 0.004), 0.05) : 0.016;
        lastTs = nowMs;
        clock += dt;
        legElapsed += dt;

        const mobile = cw < 780;
        const xMinFactor = mobile ? 0.54 : 0;

        let fromX, fromY, fromS, toWpIdx, travelT;
        if (manualTargetWp !== null) {
          toWpIdx = manualTargetWp;
          const dest = WAYPOINTS[toWpIdx];
          fromX = manualFrom.x;
          fromY = manualFrom.y;
          fromS = manualFrom.scale;
          travelT = Math.min(1, legElapsed / 1.65);
          if (legElapsed >= 1.65 + LEG_HOVER_SEC) {
            routeIdx = ROUTE.indexOf(toWpIdx);
            if (routeIdx < 0) routeIdx = 0;
            manualTargetWp = null;
            legElapsed = 0;
          }
        } else {
          const fromWpIdx = ROUTE[routeIdx];
          toWpIdx = ROUTE[(routeIdx + 1) % ROUTE.length];
          const src = WAYPOINTS[fromWpIdx];
          const dest = WAYPOINTS[toWpIdx];
          fromX = cw * Math.max(xMinFactor, src.rx);
          fromY = ch * src.ry;
          fromS = src.scale * (mobile ? 0.86 : 1);
          travelT = Math.min(1, legElapsed / LEG_TRAVEL_SEC);

          if (travelT < 0.45) updateWaypointsUI(fromWpIdx);
          else updateWaypointsUI(toWpIdx);

          if (legElapsed >= LEG_TRAVEL_SEC + LEG_HOVER_SEC) {
            routeIdx = (routeIdx + 1) % ROUTE.length;
            legElapsed = 0;
          }
        }

        const destWp = WAYPOINTS[toWpIdx];
        const toX = cw * Math.max(xMinFactor, destWp.rx);
        const toY = ch * destWp.ry;
        const toS = destWp.scale * (mobile ? 0.86 : 1);

        const e = easeInOutCubic(travelT);
        // 巡航飞行时带一道轻盈的向上抛物弧线，悬停时带柔和呼吸浮动
        const arcLift = Math.sin(travelT * Math.PI) * -18;
        const hoverBob = Math.sin(clock * 3.1) * 4.2;

        const nextX = fromX + (toX - fromX) * e - parallaxX * 14;
        const nextY = fromY + (toY - fromY) * e + arcLift + hoverBob - parallaxY * 8;
        curScale = fromS + (toS - fromS) * e;

        vx = (nextX - curX) / Math.max(0.008, dt);
        vy = (nextY - curY) / Math.max(0.008, dt);
        curX = nextX;
        curY = nextY;

        // 划过天空时的动态机身倾角（加速前倾侧压，悬停回正）
        const targetBank = Math.max(-13.5, Math.min(13.5, vx * 0.055));
        bankDeg += (targetBank - bankDeg) * Math.min(1, dt * 10);

        droneEl.style.transform =
          `translate3d(${curX.toFixed(2)}px,${curY.toFixed(2)}px,0) rotate(${bankDeg.toFixed(2)}deg) scale(${curScale.toFixed(3)})`;

        // 记录双翼尖划过天空的气流尾迹
        const rad = bankDeg * Math.PI / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const wingSpan = 56 * curScale;
        const rotorY = -11 * curScale;
        trail.push({
          lx: curX - wingSpan * cos - rotorY * sin,
          ly: curY - wingSpan * sin + rotorY * cos,
          rx: curX + wingSpan * cos - rotorY * sin,
          ry: curY + wingSpan * sin + rotorY * cos,
          cx: curX,
          cy: curY - 5 * curScale,
          speed: Math.abs(vx),
          age: 0
        });
        for (let i = trail.length - 1; i >= 0; i--) {
          trail[i].age += dt;
          if (trail[i].age > 1.05) trail.splice(i, 1);
        }

        // 双侧喷头发射自动雾化灌溉水汽与水滴
        const nozzleOffsets = [-40 * curScale, 40 * curScale];
        const nozzleY = 11 * curScale;
        const groundY = Math.min(ch - 26, ch * destWp.groundRatio);

        for (const ox of nozzleOffsets) {
          const nx = curX + ox * cos - nozzleY * sin;
          const ny = curY + ox * sin + nozzleY * cos;
          for (let k = 0; k < 3; k++) {
            const isMist = k < 2;
            const spread = (Math.random() - 0.5) * (isMist ? 56 : 38);
            droplets.push({
              x: nx + (Math.random() - 0.5) * 8,
              y: ny + Math.random() * 5,
              vx: spread + vx * 0.14,
              vy: (isMist ? 56 : 92) + Math.random() * 54,
              r: isMist ? (3.8 + Math.random() * 5.8) : (1.0 + Math.random() * 1.4),
              alpha: isMist ? (0.18 + Math.random() * 0.15) : (0.44 + Math.random() * 0.34),
              life: 0,
              maxLife: isMist ? (0.85 + Math.random() * 0.45) : (1.05 + Math.random() * 0.5),
              targetY: groundY + (Math.random() - 0.5) * 38,
              mist: isMist
            });
          }
        }
        if (droplets.length > 340) droplets.splice(0, droplets.length - 340);

        ctx.clearRect(0, 0, cw, ch);

        // 1) 绘制划过天空的流光航迹与翼尖空气涡流丝带
        if (trail.length > 2) {
          ctx.save();
          ctx.lineCap = 'round';
          for (let i = 1; i < trail.length; i++) {
            const p0 = trail[i - 1], p1 = trail[i];
            const tNorm = 1 - p1.age / 1.05;
            if (tNorm <= 0) continue;
            const boost = Math.min(1.4, 0.45 + p1.speed / 140);
            ctx.beginPath();
            ctx.moveTo(p0.cx, p0.cy);
            ctx.lineTo(p1.cx, p1.cy);
            ctx.strokeStyle = `rgba(92, 218, 174, ${(tNorm * 0.18 * boost).toFixed(3)})`;
            ctx.lineWidth = 1.6 + tNorm * 5.0;
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 255, 255, ${(tNorm * 0.52 * boost).toFixed(3)})`;
            ctx.lineWidth = 0.9 + tNorm * 1.6;
            ctx.beginPath();
            ctx.moveTo(p0.lx, p0.ly);
            ctx.lineTo(p1.lx, p1.ly);
            ctx.moveTo(p0.rx, p0.ry);
            ctx.lineTo(p1.rx, p1.ry);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 2) 绘制云台相机向下投射的「农情光谱巡检扫描束 + 地面扫描光环」
        const camX = curX - 11 * sin * curScale;
        const camY = curY + 11 * cos * curScale;
        const scanSweepX = camX + Math.sin(clock * 2.6) * 34;
        const scanY = groundY - 6;
        const scanGrad = ctx.createLinearGradient(camX, camY, scanSweepX, scanY);
        scanGrad.addColorStop(0, 'rgba(72, 236, 178, 0.28)');
        scanGrad.addColorStop(0.65, 'rgba(72, 236, 178, 0.08)');
        scanGrad.addColorStop(1, 'rgba(72, 236, 178, 0)');
        ctx.fillStyle = scanGrad;
        ctx.beginPath();
        ctx.moveTo(camX - 3, camY);
        ctx.lineTo(scanSweepX - 48 * curScale, scanY);
        ctx.lineTo(scanSweepX + 48 * curScale, scanY);
        ctx.lineTo(camX + 3, camY);
        ctx.closePath();
        ctx.fill();

        // 巡检激光扫描线（上下往返扫描梯田与温室冠层）
        const laserT = 0.25 + 0.72 * (0.5 + 0.5 * Math.sin(clock * 3.4));
        const lxCenter = camX + (scanSweepX - camX) * laserT;
        const lyCenter = camY + (scanY - camY) * laserT;
        const lHalfW = 46 * curScale * laserT;
        ctx.strokeStyle = `rgba(110, 248, 198, ${(0.52 - laserT * 0.22).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(lxCenter - lHalfW, lyCenter);
        ctx.lineTo(lxCenter + lHalfW, lyCenter);
        ctx.stroke();

        // 地面巡检锁定脉冲椭圆环
        const pulse = (clock * 1.1) % 1;
        ctx.strokeStyle = `rgba(82, 232, 178, ${((1 - pulse) * 0.45).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(scanSweepX, scanY, (18 + pulse * 34) * curScale, (6 + pulse * 11) * curScale, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 3) 绘制双喷头自动灌溉扇形雾幕
        for (const ox of nozzleOffsets) {
          const nx = curX + ox * cos - nozzleY * sin;
          const ny = curY + ox * sin + nozzleY * cos;
          const coneH = 122 * curScale;
          const grad = ctx.createLinearGradient(nx, ny, nx, ny + coneH);
          grad.addColorStop(0, 'rgba(220, 254, 242, 0.50)');
          grad.addColorStop(0.42, 'rgba(154, 238, 210, 0.24)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(nx - 3, ny);
          ctx.lineTo(nx - 45 * curScale, ny + coneH);
          ctx.lineTo(nx + 45 * curScale, ny + coneH);
          ctx.lineTo(nx + 3, ny);
          ctx.closePath();
          ctx.fill();
        }

        // 4) 更新并绘制雾化水汽与下落水滴
        for (let i = droplets.length - 1; i >= 0; i--) {
          const p = droplets[i];
          p.life += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.982;
          p.vy += (p.mist ? 20 : 48) * dt;

          if (p.y >= p.targetY) {
            if (!p.mist && Math.random() < 0.45 && splashes.length < 52) {
              splashes.push({ x: p.x, y: p.targetY, r: 1.8, maxR: 8 + Math.random() * 9, alpha: 0.55 });
            }
            droplets.splice(i, 1);
            continue;
          }
          if (p.life >= p.maxLife) {
            droplets.splice(i, 1);
            continue;
          }

          const fade = 1 - p.life / p.maxLife;
          const a = p.alpha * fade;
          if (p.mist) {
            ctx.fillStyle = `rgba(234, 254, 247, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r * (1 + (1 - fade) * 0.75), 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.strokeStyle = `rgba(255, 255, 255, ${(a * 0.94).toFixed(3)})`;
            ctx.lineWidth = p.r;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - 3.4);
            ctx.lineTo(p.x + p.vx * 0.02, p.y + 2.4);
            ctx.stroke();
          }
        }

        // 5) 绘制梯田冠层滋润水纹涟漪
        for (let i = splashes.length - 1; i >= 0; i--) {
          const s = splashes[i];
          s.r += dt * 19;
          s.alpha -= dt * 0.92;
          if (s.alpha <= 0 || s.r >= s.maxR) {
            splashes.splice(i, 1);
            continue;
          }
          ctx.strokeStyle = `rgba(132, 238, 198, ${s.alpha.toFixed(3)})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.ellipse(s.x, s.y, s.r, s.r * 0.38, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // rAF 主循环 + 后台未聚焦时的轻量定时器兜底，保证分屏观看时无人机始终流畅巡检不停顿
      let rafActive = false;
      function loop(ts) {
        rafActive = false;
        if (document.hidden) return;
        stepFrame(ts);
        rafActive = true;
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !rafActive) {
          lastTs = 0;
          requestAnimationFrame(loop);
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
