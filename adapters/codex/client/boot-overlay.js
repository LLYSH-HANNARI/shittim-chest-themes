(function createShittimBootOverlay(assets) {
  "use strict";

  // 1:1 port of core/startup/shittim-chest.html (BootScreen.tsx + GradientTriangleBackground.tsx)
  const OVERLAY_ID = "shittim-codex-boot-overlay";
  const STYLE_ID = "shittim-codex-boot-style";
  const SUBTITLE_LINE_1 = "WE THIRST FOR IMAGININGS";
  const SUBTITLE_LINE_2 = "WE ARE THE KOAN OF JERICHO";
  const GLITCH_CHARS = "/^¬↓♥⊳×∴⧗⌐░▒▓";

  const SUBPIXEL_PAD = 4;
  const GROUPS = [
    { seed: 7, cellSize: 480, perCell: 8, sizeRange: [60, 100], tiers: [0.04, 0.07, 0.11], dx: 480, dy: 288 },
    { seed: 23, cellSize: 400, perCell: 7, sizeRange: [40, 68], tiers: [0.05, 0.08, 0.12], dx: -280, dy: 400 },
    { seed: 61, cellSize: 320, perCell: 6, sizeRange: [26, 46], tiers: [0.06, 0.1, 0.15], dx: 160, dy: -320 }
  ];

  let activeCleanup = null;

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        z-index: 2147482500;
        background-color: #000000;
        opacity: 1 !important;
        pointer-events: auto !important;
        overflow: hidden;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        user-select: none;
        -webkit-user-select: none;
        transition: opacity 0.32s cubic-bezier(0.215, 0.61, 0.355, 1);
      }
      #${OVERLAY_ID}.is-removing {
        opacity: 0 !important;
        pointer-events: none !important;
      }
      #${OVERLAY_ID} * {
        box-sizing: border-box;
      }
      #${OVERLAY_ID} .sc-abs-fill {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }
      #${OVERLAY_ID} .sc-center-layer {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        pointer-events: none;
      }
      #${OVERLAY_ID} .sc-bg-layer {
        opacity: 0;
        pointer-events: none;
        overflow: hidden;
      }
      #${OVERLAY_ID} .sc-bg-linear-gradient {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        background: linear-gradient(180deg, #bfe7fb 17%, #f6d7ef 70%);
      }
      #${OVERLAY_ID} .sc-bg-clip {
        position: absolute;
        inset: 0;
        overflow: hidden;
      }
      #${OVERLAY_ID} .sc-bg-oversize {
        position: absolute;
      }
      @keyframes scBootTriScroll0 {
        from { transform: translate3d(0px, 0px, 0px); }
        to   { transform: translate3d(480px, 288px, 0px); }
      }
      @keyframes scBootTriScroll1 {
        from { transform: translate3d(0px, 0px, 0px); }
        to   { transform: translate3d(-280px, 400px, 0px); }
      }
      @keyframes scBootTriScroll2 {
        from { transform: translate3d(0px, 0px, 0px); }
        to   { transform: translate3d(160px, -320px, 0px); }
      }
      #${OVERLAY_ID} .sc-tri-group-0 { animation: scBootTriScroll0 26000ms linear infinite; will-change: transform; }
      #${OVERLAY_ID} .sc-tri-group-1 { animation: scBootTriScroll1 18000ms linear infinite; will-change: transform; }
      #${OVERLAY_ID} .sc-tri-group-2 { animation: scBootTriScroll2 12500ms linear infinite; will-change: transform; }
      @keyframes scBootStarTwinkle {
        0%   { opacity: 0.7; }
        50%  { opacity: 1; }
        100% { opacity: 0.7; }
      }
      #${OVERLAY_ID} .sc-star-layer {
        animation: scBootStarTwinkle 5200ms ease-in-out infinite;
        will-change: opacity;
      }
      #${OVERLAY_ID} .sc-loader-group { opacity: 1; }
      #${OVERLAY_ID} .sc-icon-group {
        opacity: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      #${OVERLAY_ID} .sc-ring-wrap {
        position: relative;
        width: 180px;
        height: 180px;
        display: flex;
        justify-content: center;
        align-items: center;
      }
      #${OVERLAY_ID} .sc-ring-content {
        position: absolute;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        gap: 10px;
      }
      #${OVERLAY_ID} .sc-arona-icon {
        width: 78px;
        height: 122px;
        object-fit: contain;
        display: block;
      }
      #${OVERLAY_ID} .sc-percent-text {
        color: #ffffff;
        font-size: 20px;
        font-weight: 600;
        letter-spacing: 1px;
        text-shadow: 0px 1px 4px rgba(0, 0, 0, 0.25);
        line-height: 1.2;
      }
      #${OVERLAY_ID} .sc-complete-text {
        color: #ffffff;
        font-size: 18px;
        font-weight: 600;
        letter-spacing: 1px;
        text-shadow: 0px 1px 4px rgba(0, 0, 0, 0.25);
        line-height: 1.2;
        opacity: 0;
        display: none;
      }
      #${OVERLAY_ID} .sc-logo-group {
        opacity: 0;
        transform: scale(0.85);
        will-change: opacity, transform;
      }
      #${OVERLAY_ID} .sc-logo-stack {
        position: relative;
        width: 220px;
        height: 220px;
        display: flex;
        justify-content: center;
        align-items: center;
      }
      #${OVERLAY_ID} .sc-spin-ring {
        position: absolute;
        border-radius: 999px;
        border-style: solid;
      }
      @keyframes scBootSpinCW {
        from { transform: rotate(0deg); }
        to   { transform: rotate(360deg); }
      }
      @keyframes scBootSpinCCW {
        from { transform: rotate(360deg); }
        to   { transform: rotate(0deg); }
      }
      #${OVERLAY_ID} .sc-spin-ring-outer {
        width: 220px;
        height: 220px;
        border-width: 1.5px;
        border-color: rgba(30, 58, 82, 0.4);
        animation: scBootSpinCW 9000ms linear infinite;
      }
      #${OVERLAY_ID} .sc-spin-ring-inner {
        width: 188px;
        height: 188px;
        border-width: 1px;
        border-color: rgba(30, 58, 82, 0.28);
        animation: scBootSpinCCW 7000ms linear infinite;
      }
      #${OVERLAY_ID} .sc-schale-mark {
        width: 96px;
        height: 141px;
        object-fit: contain;
        display: block;
        position: relative;
        z-index: 2;
      }
      #${OVERLAY_ID} .sc-subtitle-group {
        opacity: 0;
        margin-top: 22px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }
      #${OVERLAY_ID} .sc-subtitle-line {
        color: #ffffff;
        font-size: 12px;
        letter-spacing: 3px;
        text-align: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace;
        text-shadow: 0px 1px 3px rgba(0, 0, 0, 0.25);
        line-height: 1.45;
        white-space: pre;
      }
      #${OVERLAY_ID} .sc-blackout-layer {
        background-color: #000000;
        opacity: 0;
        pointer-events: none;
      }
      @media (prefers-reduced-motion: reduce) {
        #${OVERLAY_ID} .sc-tri-group-0,
        #${OVERLAY_ID} .sc-tri-group-1,
        #${OVERLAY_ID} .sc-tri-group-2,
        #${OVERLAY_ID} .sc-star-layer,
        #${OVERLAY_ID} .sc-spin-ring-outer,
        #${OVERLAY_ID} .sc-spin-ring-inner {
          animation: none !important;
          will-change: auto !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function makeRand(seed) {
    let s = seed;
    return function () {
      s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
  }

  function triPath(cx, cy, size, dir) {
    const h = size * 0.866;
    if (dir === 0) return `M${cx - size / 2},${cy + h / 2} L${cx},${cy - h / 2} L${cx + size / 2},${cy + h / 2} Z`;
    if (dir === 2) return `M${cx - size / 2},${cy - h / 2} L${cx},${cy + h / 2} L${cx + size / 2},${cy - h / 2} Z`;
    if (dir === 1) return `M${cx - h / 2},${cy - size / 2} L${cx + h / 2},${cy} L${cx - h / 2},${cy + size / 2} Z`;
    return `M${cx + h / 2},${cy - size / 2} L${cx - h / 2},${cy} L${cx + h / 2},${cy + size / 2} Z`;
  }

  function makePatternTile(g, idx, patX = 0, patY = 0) {
    const rand = makeRand(g.seed);
    const cellShapes = Array.from({ length: g.perCell }, () => ({
      cx: rand() * g.cellSize,
      cy: rand() * g.cellSize,
      size: g.sizeRange[0] + rand() * (g.sizeRange[1] - g.sizeRange[0]),
      dir: Math.floor(rand() * 4),
      tier: Math.floor(rand() * g.tiers.length)
    }));
    const tierPaths = g.tiers.map(() => "");
    for (let k = 0; k < cellShapes.length; k++) {
      const shape = cellShapes[k];
      const half = shape.size * 0.6;
      const dxList = [0];
      const dyList = [0];
      if (shape.cx - half < 0) dxList.push(g.cellSize);
      if (shape.cx + half > g.cellSize) dxList.push(-g.cellSize);
      if (shape.cy - half < 0) dyList.push(g.cellSize);
      if (shape.cy + half > g.cellSize) dyList.push(-g.cellSize);
      for (let xi = 0; xi < dxList.length; xi++) {
        for (let yi = 0; yi < dyList.length; yi++) {
          tierPaths[shape.tier] += triPath(shape.cx + dxList[xi], shape.cy + dyList[yi], shape.size, shape.dir) + " ";
        }
      }
    }
    const pathsHtml = tierPaths
      .map((d, tIdx) => (d ? `<path d="${d}" fill="#ffffff" fill-opacity="${g.tiers[tIdx]}" />` : ""))
      .join("");
    return `<svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="scBootTriPat${idx}" x="${patX}" y="${patY}" width="${g.cellSize}" height="${g.cellSize}" patternUnits="userSpaceOnUse">${pathsHtml}</pattern></defs><rect x="0" y="0" width="100%" height="100%" fill="url(#scBootTriPat${idx})" /></svg>`;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function destroy() {
    if (typeof activeCleanup === "function") {
      const fn = activeCleanup;
      activeCleanup = null;
      fn();
    }
    document.getElementById(OVERLAY_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
  }

  function isHostHydrated() {
    if (document.body && document.body.hasAttribute("data-desktop-starting")) {
      return false;
    }
    const root = document.getElementById("root");
    if (!root) return false;
    return !root.querySelector(".startup-loader") && root.children.length > 0;
  }

  function play() {
    if (!document.body || !document.head) return false;
    destroy();
    ensureStyle();

    const reducedMotion = Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );

    const SIZE = 180;
    const STROKE = 7;
    const RADIUS = (SIZE - STROKE) / 2;
    const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

    const root = document.createElement("div");
    root.id = OVERLAY_ID;
    root.setAttribute("aria-label", "Shittim Chest startup animation");
    root.innerHTML = `
      <div class="sc-bg-layer sc-abs-fill">
        <div class="sc-bg-linear-gradient"></div>
        <div class="sc-bg-clip"><div class="sc-bg-oversize sc-tri-group-0"></div></div>
        <div class="sc-bg-clip"><div class="sc-bg-oversize sc-tri-group-1"></div></div>
        <div class="sc-bg-clip"><div class="sc-bg-oversize sc-tri-group-2"></div></div>
        <div class="sc-bg-oversize sc-star-layer"></div>
        <div class="sc-bg-oversize sc-glow-layer"></div>
      </div>
      <div class="sc-loader-group sc-center-layer">
        <div class="sc-icon-group">
          <div class="sc-ring-wrap">
            <svg width="180" height="180" viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r="86.5" stroke="rgba(255,255,255,0.35)" stroke-width="7" fill="none" />
              <g transform="rotate(-90 90 90)">
                <circle class="sc-progress-circle" cx="90" cy="90" r="86.5" stroke="#ffffff" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="${CIRCUMFERENCE.toFixed(4)} ${CIRCUMFERENCE.toFixed(4)}" stroke-dashoffset="${CIRCUMFERENCE.toFixed(4)}" />
              </g>
            </svg>
            <div class="sc-ring-content">
              <img class="sc-arona-icon" alt="" />
              <div class="sc-percent-text">0%</div>
              <div class="sc-complete-text">Complete!</div>
            </div>
          </div>
        </div>
      </div>
      <div class="sc-logo-group sc-center-layer">
        <div class="sc-logo-stack">
          <div class="sc-spin-ring sc-spin-ring-outer"></div>
          <div class="sc-spin-ring sc-spin-ring-inner"></div>
          <img class="sc-schale-mark" alt="" />
        </div>
        <div class="sc-subtitle-group">
          <div class="sc-subtitle-line sc-sub1">${SUBTITLE_LINE_1}</div>
          <div class="sc-subtitle-line sc-sub2">${SUBTITLE_LINE_2}</div>
        </div>
      </div>
      <div class="sc-blackout-layer sc-abs-fill"></div>
    `;
    document.body.appendChild(root);

    const bgLayer = root.querySelector(".sc-bg-layer");
    const loaderGroup = root.querySelector(".sc-loader-group");
    const iconGroup = root.querySelector(".sc-icon-group");
    const progressCircle = root.querySelector(".sc-progress-circle");
    const aronaImg = root.querySelector(".sc-arona-icon");
    const percentText = root.querySelector(".sc-percent-text");
    const completeText = root.querySelector(".sc-complete-text");
    const logoGroup = root.querySelector(".sc-logo-group");
    const schaleImg = root.querySelector(".sc-schale-mark");
    const subtitleGroup = root.querySelector(".sc-subtitle-group");
    const sub1 = root.querySelector(".sc-sub1");
    const sub2 = root.querySelector(".sc-sub2");
    const blackoutLayer = root.querySelector(".sc-blackout-layer");

    if (aronaImg && assets.bootHalo) aronaImg.src = assets.bootHalo;
    if (schaleImg && assets.schaleMark) schaleImg.src = assets.schaleMark;
    if (assets.bootHeart) {
      const preloadHeart = new Image();
      preloadHeart.src = assets.bootHeart;
    }

    // Crop each animated triangle layer strictly to viewport + unidirectional delta + 4px pad,
    // aligning <pattern x/y> modulo cellSize to preserve exact pixel coordinates with the original oversize grid.
    const origW = Math.max(window.innerWidth || 1400, (window.screen && window.screen.width) || 2560, 2560);
    const origH = Math.max(window.innerHeight || 900, (window.screen && window.screen.height) || 1440, 1440);
    const origOffset = -Math.max(origW, origH) / 2;
    let maxViewW = Math.max(window.innerWidth > 0 ? window.innerWidth : 1400, 1400);
    let maxViewH = Math.max(window.innerHeight > 0 ? window.innerHeight : 900, 900);
    const triWraps = [];

    GROUPS.forEach((g, idx) => {
      const wrap = root.querySelector(`.sc-tri-group-${idx}`);
      if (!wrap) return;
      const left = (g.dx > 0 ? -g.dx : 0) - SUBPIXEL_PAD;
      const top = (g.dy > 0 ? -g.dy : 0) - SUBPIXEL_PAD;
      const extraW = Math.abs(g.dx) + SUBPIXEL_PAD * 2;
      const extraH = Math.abs(g.dy) + SUBPIXEL_PAD * 2;
      const patX = (((origOffset - left) % g.cellSize) + g.cellSize) % g.cellSize;
      const patY = (((origOffset - top) % g.cellSize) + g.cellSize) % g.cellSize;
      wrap.style.top = `${top}px`;
      wrap.style.left = `${left}px`;
      wrap.style.width = `${maxViewW + extraW}px`;
      wrap.style.height = `${maxViewH + extraH}px`;
      wrap.innerHTML = makePatternTile(g, idx, patX, patY);
      triWraps.push({ wrap, extraW, extraH });
    });

    const onResize = () => {
      const nextW = window.innerWidth > 0 ? window.innerWidth : 0;
      const nextH = window.innerHeight > 0 ? window.innerHeight : 0;
      if (nextW <= maxViewW && nextH <= maxViewH) return;
      if (nextW > maxViewW) maxViewW = nextW;
      if (nextH > maxViewH) maxViewH = nextH;
      for (const item of triWraps) {
        item.wrap.style.width = `${maxViewW + item.extraW}px`;
        item.wrap.style.height = `${maxViewH + item.extraH}px`;
      }
    };
    window.addEventListener("resize", onResize, { passive: true });

    const starWrap = root.querySelector(".sc-star-layer");
    if (starWrap) {
      starWrap.style.inset = "0";
      starWrap.style.width = "100%";
      starWrap.style.height = "100%";
      const viewW = Math.max(window.innerWidth || 1400, 1400);
      const viewH = Math.max(window.innerHeight || 900, 900);
      const rand = makeRand(42);
      let starsHtml = "";
      for (let i = 0; i < 36; i++) {
        const x = rand() * viewW;
        const y = rand() * viewH;
        const r = 0.6 + rand() * 1.6;
        const op = 0.15 + rand() * 0.45;
        starsHtml += `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" fill-opacity="${op}" />`;
      }
      starWrap.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${starsHtml}</svg>`;
    }

    const glowWrap = root.querySelector(".sc-glow-layer");
    if (glowWrap) {
      glowWrap.style.inset = "0";
      glowWrap.style.width = "100%";
      glowWrap.style.height = "100%";
      glowWrap.innerHTML = `
        <svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="scBootBgGlow" cx="150" cy="830" r="450" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#ffd9c2" stop-opacity="0.35" />
              <stop offset="1" stop-color="#ffd9c2" stop-opacity="0" />
            </radialGradient>
          </defs>
          <rect x="0" y="0" width="1000" height="1000" fill="url(#scBootBgGlow)" />
        </svg>
      `;
    }

    let cancelled = false;
    let isExiting = false;
    let glitchTimer = null;
    const activeTimers = new Set();
    const activeRafs = new Set();

    const wait = (ms) =>
      new Promise((resolve) => {
        const id = setTimeout(() => {
          activeTimers.delete(id);
          resolve();
        }, ms);
        activeTimers.add(id);
      });

    const animateValue = (fromVal, toVal, durationMs, onUpdate) =>
      new Promise((resolve) => {
        const start = performance.now();
        let rafId = 0;
        function step(now) {
          activeRafs.delete(rafId);
          if (cancelled) {
            resolve();
            return;
          }
          const rawT = durationMs <= 0 ? 1 : Math.min(1, (now - start) / durationMs);
          onUpdate(fromVal + (toVal - fromVal) * easeOutCubic(rawT));
          if (rawT < 1) {
            rafId = requestAnimationFrame(step);
            activeRafs.add(rafId);
          } else {
            resolve();
          }
        }
        rafId = requestAnimationFrame(step);
        activeRafs.add(rafId);
      });

    let currentProgress = 0;
    const setProgress = (val) => {
      currentProgress = val;
      const clamped = Math.max(0, Math.min(100, val));
      if (progressCircle) {
        progressCircle.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE * (1 - clamped / 100)));
      }
      if (percentText) {
        percentText.textContent = `${Math.round(clamped)}%`;
      }
    };

    const setGlitchActive = (active) => {
      if (glitchTimer) {
        clearInterval(glitchTimer);
        glitchTimer = null;
      }
      if (!active || reducedMotion) {
        if (sub1) sub1.textContent = SUBTITLE_LINE_1;
        if (sub2) sub2.textContent = SUBTITLE_LINE_2;
        return;
      }
      const glitchString = (source) =>
        source
          .split("")
          .map((ch) => {
            if (ch === " ") return ch;
            return Math.random() < 0.08
              ? GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)]
              : ch;
          })
          .join("");

      glitchTimer = setInterval(() => {
        if (cancelled) return;
        if (sub1) sub1.textContent = glitchString(SUBTITLE_LINE_1);
        if (sub2) sub2.textContent = glitchString(SUBTITLE_LINE_2);
      }, 130);
    };

    const clearInFlightHandles = () => {
      activeTimers.forEach((id) => clearTimeout(id));
      activeTimers.clear();
      activeRafs.forEach((id) => cancelAnimationFrame(id));
      activeRafs.clear();
    };

    const startFadeOut = () => {
      if (isExiting) return;
      isExiting = true;
      cancelled = true;
      setGlitchActive(false);
      clearInFlightHandles();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
      root.classList.add("is-removing");
      const id = setTimeout(() => {
        activeTimers.delete(id);
        root.remove();
        // Guard against replay race where a newer overlay already mounted.
        if (!document.getElementById(OVERLAY_ID)) {
          document.getElementById(STYLE_ID)?.remove();
        }
        if (activeCleanup === cleanup) {
          activeCleanup = null;
        }
      }, 340);
      activeTimers.add(id);
    };

    // Match Antigravity: silent Esc-only skip, no extra hint text, no accidental click skip.
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancelled = true;
        startFadeOut();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);

    const cleanup = () => {
      cancelled = true;
      setGlitchActive(false);
      clearInFlightHandles();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
    };
    activeCleanup = cleanup;

    (async () => {
      // 1. Arona halo fade in on black
      await animateValue(0, 1, reducedMotion ? 160 : 280, (v) => {
        if (iconGroup) iconGroup.style.opacity = String(v);
      });
      await wait(reducedMotion ? 40 : 80);
      if (cancelled) return;

      // 2. Fade in pink-blue gradient triangle background + progress 0 -> 20%
      void animateValue(0, 1, reducedMotion ? 260 : 550, (v) => {
        if (bgLayer) bgLayer.style.opacity = String(v);
      });
      await animateValue(0, 20, reducedMotion ? 140 : 260, setProgress);
      if (cancelled) return;

      // 3. Brief pause then progress 20% -> 100%
      await wait(reducedMotion ? 90 : 220);
      if (cancelled) return;
      await animateValue(currentProgress, 100, reducedMotion ? 140 : 220, setProgress);
      if (cancelled) return;

      // 4. Swap halo to heart & reveal Complete!
      if (aronaImg && assets.bootHeart) aronaImg.src = assets.bootHeart;
      if (percentText) percentText.style.display = "none";
      if (completeText) completeText.style.display = "block";
      await animateValue(0, 1, reducedMotion ? 120 : 200, (v) => {
        if (completeText) completeText.style.opacity = String(v);
      });
      await wait(reducedMotion ? 120 : 240);
      if (cancelled) return;

      // 5. Fade out loader group
      void animateValue(1, 0, reducedMotion ? 140 : 260, (v) => {
        if (loaderGroup) loaderGroup.style.opacity = String(v);
      });
      await wait(reducedMotion ? 40 : 80);
      if (cancelled) return;

      // 6. Schale mark + dual rings + glitch subtitles enter
      setGlitchActive(true);
      await Promise.all([
        animateValue(0, 1, reducedMotion ? 200 : 360, (v) => {
          if (logoGroup) logoGroup.style.opacity = String(v);
        }),
        animateValue(0.85, 1, reducedMotion ? 200 : 360, (v) => {
          if (logoGroup) logoGroup.style.transform = `scale(${v})`;
        }),
        animateValue(0, 1, reducedMotion ? 200 : 360, (v) => {
          if (subtitleGroup) subtitleGroup.style.opacity = String(v);
        })
      ]);
      if (cancelled) return;

      // 7. Hold Stage 2 minimum duration, then wait for host hydration (capped at 3.2s)
      await wait(reducedMotion ? 360 : 700);
      const hydrateDeadline = performance.now() + 2600;
      while (!cancelled && !isHostHydrated() && performance.now() < hydrateDeadline) {
        await wait(120);
      }
      if (cancelled) return;

      // 8. Smooth blackout transition -> fade out reveal
      await animateValue(0, 1, reducedMotion ? 160 : 280, (v) => {
        if (blackoutLayer) blackoutLayer.style.opacity = String(v);
      });
      if (!cancelled) {
        startFadeOut();
      }
    })();

    return true;
  }

  return { play, destroy };
})
