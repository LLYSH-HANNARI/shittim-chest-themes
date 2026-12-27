import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

const haloB64 = fs.readFileSync(path.join(PROJECT_ROOT, "core/assets/arona-halo.png")).toString("base64");
const heartB64 = fs.readFileSync(path.join(PROJECT_ROOT, "core/assets/arona-heart.png")).toString("base64");
const schaleB64 = fs.readFileSync(path.join(PROJECT_ROOT, "core/assets/schale-mark.png")).toString("base64");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SHITTIM_BOOTING</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background-color: #000000;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      user-select: none;
      -webkit-user-select: none;
      -webkit-app-region: drag;
    }

    /* 根容器：对应 BootScreen.tsx styles.container */
    #bootContainer {
      position: relative;
      width: 100vw;
      height: 100vh;
      background-color: #000000;
      overflow: hidden;
      transition: opacity 0.32s cubic-bezier(0.215, 0.61, 0.355, 1);
    }

    #bootContainer.is-removing {
      opacity: 0;
      pointer-events: none;
    }

    .abs-fill {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }

    .center-layer {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      pointer-events: none;
    }

    /* 背景层：对应 GradientTriangleBackground.tsx */
    #bgLayer {
      opacity: 0;
      pointer-events: none;
      overflow: hidden;
    }

    /* 粉蓝主渐变：start={{ x: 0.5, y: 0.17 }} end={{ x: 0.5, y: 0.7 }} colors={['#bfe7fb', '#f6d7ef']} */
    .bg-linear-gradient {
      position: absolute;
      background: linear-gradient(180deg, #bfe7fb 17%, #f6d7ef 70%);
    }

    .bg-clip {
      position: absolute;
      inset: 0;
      overflow: hidden;
    }

    .bg-oversize {
      position: absolute;
    }

    /* 散落三角形无限循环平移关键帧（由 JS 根据 GROUPS 参数注入精确距离） */
    @keyframes triScroll0 {
      from { transform: translate3d(0px, 0px, 0px); }
      to   { transform: translate3d(480px, 288px, 0px); }
    }
    @keyframes triScroll1 {
      from { transform: translate3d(0px, 0px, 0px); }
      to   { transform: translate3d(-280px, 400px, 0px); }
    }
    @keyframes triScroll2 {
      from { transform: translate3d(0px, 0px, 0px); }
      to   { transform: translate3d(160px, -320px, 0px); }
    }

    .tri-group-0 {
      will-change: transform;
      animation: triScroll0 26000ms linear infinite;
    }
    .tri-group-1 {
      will-change: transform;
      animation: triScroll1 18000ms linear infinite;
    }
    .tri-group-2 {
      will-change: transform;
      animation: triScroll2 12500ms linear infinite;
    }

    /* 星点呼吸闪烁：0.7 <-> 1.0, 2600ms each way */
    @keyframes starTwinkle {
      0%   { opacity: 0.7; }
      50%  { opacity: 1; }
      100% { opacity: 0.7; }
    }

    .star-layer {
      will-change: opacity;
      animation: starTwinkle 5200ms ease-in-out infinite;
    }

    /* 阶段 1：阿罗娜光环/爱心与环形进度条 (loaderGroup) */
    #loaderGroup {
      opacity: 1;
    }

    #iconGroup {
      opacity: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .ring-wrap {
      position: relative;
      width: 180px;
      height: 180px;
      display: flex;
      justify-content: center;
      align-items: center;
    }

    .ring-content {
      position: absolute;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      gap: 10px;
    }

    .arona-icon {
      width: 78px;
      height: 122px;
      object-fit: contain;
      display: block;
    }

    .percent-text {
      color: #ffffff;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: 1px;
      text-shadow: 0px 1px 4px rgba(0, 0, 0, 0.25);
      line-height: 1.2;
    }

    .complete-text {
      color: #ffffff;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: 1px;
      text-shadow: 0px 1px 4px rgba(0, 0, 0, 0.25);
      line-height: 1.2;
      opacity: 0;
      display: none;
    }

    /* 阶段 2：夏莱 (Schale) 徽标、双旋转圆环与故障副标题 (logoGroup) */
    #logoGroup {
      opacity: 0;
      transform: scale(0.85);
      will-change: opacity, transform;
    }

    .logo-stack {
      position: relative;
      width: 220px;
      height: 220px;
      display: flex;
      justify-content: center;
      align-items: center;
    }

    .spin-ring {
      position: absolute;
      border-radius: 999px;
      border-style: solid;
    }

    @keyframes spinCW {
      from { transform: rotate(0deg); }
      to   { transform: rotate(360deg); }
    }

    @keyframes spinCCW {
      from { transform: rotate(360deg); }
      to   { transform: rotate(0deg); }
    }

    .spin-ring-outer {
      width: 220px;
      height: 220px;
      border-width: 1.5px;
      border-color: rgba(30, 58, 82, 0.4);
      animation: spinCW 9000ms linear infinite;
    }

    .spin-ring-inner {
      width: 188px;
      height: 188px;
      border-width: 1px;
      border-color: rgba(30, 58, 82, 0.28);
      animation: spinCCW 7000ms linear infinite;
    }

    .schale-mark {
      width: 96px;
      height: 141px;
      object-fit: contain;
      display: block;
      position: relative;
      z-index: 2;
    }

    #subtitleGroup {
      opacity: 0;
      margin-top: 22px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }

    .subtitle-line {
      color: #ffffff;
      font-size: 12px;
      letter-spacing: 3px;
      text-align: center;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace;
      text-shadow: 0px 1px 3px rgba(0, 0, 0, 0.25);
      line-height: 1.45;
      white-space: pre;
    }

    /* 末尾 Blackout 遮罩层：对应 BootScreen.tsx styles.blackout */
    #blackoutLayer {
      background-color: #000000;
      opacity: 0;
      pointer-events: none;
    }
  </style>
</head>
<body>
  <div id="bootContainer">
    <!-- GradientTriangleBackground 1:1 复刻层 -->
    <div id="bgLayer" class="abs-fill">
      <div id="bgGradient" class="bg-linear-gradient"></div>
      <div class="bg-clip"><div id="triWrap0" class="bg-oversize tri-group-0"></div></div>
      <div class="bg-clip"><div id="triWrap1" class="bg-oversize tri-group-1"></div></div>
      <div class="bg-clip"><div id="triWrap2" class="bg-oversize tri-group-2"></div></div>
      <div id="starWrap" class="bg-oversize star-layer"></div>
      <div id="glowWrap" class="bg-oversize"></div>
    </div>

    <!-- Loader Group: ProgressRing + Arona Halo / Heart + Percent / Complete! -->
    <div id="loaderGroup" class="center-layer">
      <div id="iconGroup">
        <div class="ring-wrap">
          <svg width="180" height="180" viewBox="0 0 180 180">
            <circle
              cx="90"
              cy="90"
              r="86.5"
              stroke="rgba(255,255,255,0.35)"
              stroke-width="7"
              fill="none"
            />
            <g transform="rotate(-90 90 90)">
              <circle
                id="progressCircle"
                cx="90"
                cy="90"
                r="86.5"
                stroke="#ffffff"
                stroke-width="7"
                fill="none"
                stroke-linecap="round"
                stroke-dasharray="543.4955 543.4955"
                stroke-dashoffset="543.4955"
              />
            </g>
          </svg>
          <div class="ring-content">
            <img id="aronaImg" class="arona-icon" alt="" />
            <div id="percentText" class="percent-text">0%</div>
            <div id="completeText" class="complete-text">Complete!</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Logo Group: Schale Mark + Dual Spin Rings + Glitch Subtitles -->
    <div id="logoGroup" class="center-layer">
      <div class="logo-stack">
        <div class="spin-ring spin-ring-outer"></div>
        <div class="spin-ring spin-ring-inner"></div>
        <img id="schaleImg" class="schale-mark" alt="" />
      </div>
      <div id="subtitleGroup">
        <div id="subtitleLine1" class="subtitle-line">WE THIRST FOR IMAGININGS</div>
        <div id="subtitleLine2" class="subtitle-line">WE ARE THE KOAN OF JERICHO</div>
      </div>
    </div>

    <!-- Blackout Layer -->
    <div id="blackoutLayer" class="abs-fill"></div>
  </div>

  <script>
    (function () {
      /**
       * 检测是否在 Electron 内部挂载（data: 协议或带有 #embedded）
       */
      const isEmbeddedInElectron = window.location.hash.includes("embedded") || window.location.protocol === "data:";

      /**
       * 内联来自 Shittim-Chest-main/assets/boot/ 的三张原版高清 PNG 素材
       */
      const HALO_DATA_URI = "data:image/png;base64,${haloB64}";
      const HEART_DATA_URI = "data:image/png;base64,${heartB64}";
      const SCHALE_DATA_URI = "data:image/png;base64,${schaleB64}";

      const SUBTITLE_LINE_1 = "WE THIRST FOR IMAGININGS";
      const SUBTITLE_LINE_2 = "WE ARE THE KOAN OF JERICHO";
      const GLITCH_CHARS = "/^¬↓♥⊳×∴⧗⌐░▒▓";

      const SIZE = 180;
      const STROKE = 7;
      const RADIUS = (SIZE - STROKE) / 2;
      const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

      const bootContainer = document.getElementById("bootContainer");
      const bgLayer = document.getElementById("bgLayer");
      const loaderGroup = document.getElementById("loaderGroup");
      const iconGroup = document.getElementById("iconGroup");
      const progressCircle = document.getElementById("progressCircle");
      const aronaImg = document.getElementById("aronaImg");
      const percentText = document.getElementById("percentText");
      const completeText = document.getElementById("completeText");
      const logoGroup = document.getElementById("logoGroup");
      const schaleImg = document.getElementById("schaleImg");
      const subtitleGroup = document.getElementById("subtitleGroup");
      const subtitleLine1El = document.getElementById("subtitleLine1");
      const subtitleLine2El = document.getElementById("subtitleLine2");
      const blackoutLayer = document.getElementById("blackoutLayer");

      // 初始化图片源
      aronaImg.src = HALO_DATA_URI;
      schaleImg.src = SCHALE_DATA_URI;

      // 预热加载 heart 图标避免切换瞬间闪烁
      const preloadHeart = new Image();
      preloadHeart.src = HEART_DATA_URI;

      /**
       * 1:1 复刻 GradientTriangleBackground.tsx 的同余随机数与散落三角形平铺生成算法
       * 按各层平移向量精确裁剪最小覆盖盒（含 4px 高 DPI 亚像素余量），并通过 <pattern x/y> 同余对齐原 OFFSET 相位
       */
      const screenW = (window.screen && window.screen.width) || 2560;
      const screenH = (window.screen && window.screen.height) || 1440;
      const initialW = Math.max(window.innerWidth || 1400, screenW, 2560);
      const initialH = Math.max(window.innerHeight || 900, screenH, 1440);
      const LONGEST_EDGE = Math.max(initialW, initialH);
      const OFFSET = -LONGEST_EDGE / 2;
      const SUBPIXEL_PAD = 4;
      let boxViewportW = Math.max(window.innerWidth || 1400, screenW);
      let boxViewportH = Math.max(window.innerHeight || 900, screenH);
      const STAR_COUNT = 36;
      const triBoxes = [];

      function computeDirectionalBox(g) {
        const left = (g.dx > 0 ? -g.dx : 0) - SUBPIXEL_PAD;
        const top = (g.dy > 0 ? -g.dy : 0) - SUBPIXEL_PAD;
        const extraW = Math.abs(g.dx) + SUBPIXEL_PAD * 2;
        const extraH = Math.abs(g.dy) + SUBPIXEL_PAD * 2;
        return { left, top, extraW, extraH };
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
        if (dir === 0) return \`M\${cx - size / 2},\${cy + h / 2} L\${cx},\${cy - h / 2} L\${cx + size / 2},\${cy + h / 2} Z\`;
        if (dir === 2) return \`M\${cx - size / 2},\${cy - h / 2} L\${cx},\${cy + h / 2} L\${cx + size / 2},\${cy - h / 2} Z\`;
        if (dir === 1) return \`M\${cx - h / 2},\${cy - size / 2} L\${cx + h / 2},\${cy} L\${cx - h / 2},\${cy + size / 2} Z\`;
        return \`M\${cx + h / 2},\${cy - size / 2} L\${cx - h / 2},\${cy} L\${cx + h / 2},\${cy + size / 2} Z\`;
      }

      function makePatternTile(g, idx, boxLeft, boxTop) {
        const rand = makeRand(g.seed);
        const cellShapes = Array.from({ length: g.perCell }, () => ({
          cx: rand() * g.cellSize,
          cy: rand() * g.cellSize,
          size: g.sizeRange[0] + rand() * (g.sizeRange[1] - g.sizeRange[0]),
          dir: Math.floor(rand() * 4),
          tier: Math.floor(rand() * g.tiers.length),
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
          .map((d, tIdx) => d ? \`<path d="\${d}" fill="#ffffff" fill-opacity="\${g.tiers[tIdx]}" />\` : "")
          .join("");
        const patX = (((OFFSET - boxLeft) % g.cellSize) + g.cellSize) % g.cellSize;
        const patY = (((OFFSET - boxTop) % g.cellSize) + g.cellSize) % g.cellSize;
        return \`<svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="triPat\${idx}" x="\${patX}" y="\${patY}" width="\${g.cellSize}" height="\${g.cellSize}" patternUnits="userSpaceOnUse">\${pathsHtml}</pattern></defs><rect x="0" y="0" width="100%" height="100%" fill="url(#triPat\${idx})" /></svg>\`;
      }

      const GROUPS = [
        { seed: 7,  cellSize: 480, perCell: 8, sizeRange: [60, 100], tiers: [0.04, 0.07, 0.11], dx: 480,  dy: 288 },
        { seed: 23, cellSize: 400, perCell: 7, sizeRange: [40, 68],  tiers: [0.05, 0.08, 0.12], dx: -280, dy: 400 },
        { seed: 61, cellSize: 320, perCell: 6, sizeRange: [26, 46],  tiers: [0.06, 0.1, 0.15],  dx: 160,  dy: -320 },
      ];

      function initBackgroundDom() {
        const bgGradient = document.getElementById("bgGradient");
        bgGradient.style.inset = "0";
        bgGradient.style.width = "100%";
        bgGradient.style.height = "100%";

        GROUPS.forEach((g, i) => {
          const wrap = document.getElementById("triWrap" + i);
          const box = computeDirectionalBox(g);
          wrap.style.left = box.left + "px";
          wrap.style.top = box.top + "px";
          wrap.style.width = (boxViewportW + box.extraW) + "px";
          wrap.style.height = (boxViewportH + box.extraH) + "px";
          wrap.innerHTML = makePatternTile(g, i, box.left, box.top);
          triBoxes.push({ wrap, extraW: box.extraW, extraH: box.extraH });
        });

        // 窗口跨屏/放大超界时仅单调增大覆盖盒宽高，不触碰 left/top 或 innerHTML
        window.addEventListener("resize", () => {
          const nextW = Math.max(boxViewportW, window.innerWidth || 0);
          const nextH = Math.max(boxViewportH, window.innerHeight || 0);
          if (nextW === boxViewportW && nextH === boxViewportH) return;
          boxViewportW = nextW;
          boxViewportH = nextH;
          for (let i = 0; i < triBoxes.length; i++) {
            const box = triBoxes[i];
            box.wrap.style.width = (boxViewportW + box.extraW) + "px";
            box.wrap.style.height = (boxViewportH + box.extraH) + "px";
          }
        });

        const starWrap = document.getElementById("starWrap");
        starWrap.style.inset = "0";
        starWrap.style.width = "100%";
        starWrap.style.height = "100%";
        const viewW = Math.max(window.innerWidth || 1400, 1400);
        const viewH = Math.max(window.innerHeight || 900, 900);
        const rand = makeRand(42);
        let starsHtml = "";
        for (let i = 0; i < STAR_COUNT; i++) {
          const x = rand() * viewW;
          const y = rand() * viewH;
          const r = 0.6 + rand() * 1.6;
          const op = 0.15 + rand() * 0.45;
          starsHtml += \`<circle cx="\${x}" cy="\${y}" r="\${r}" fill="#ffffff" fill-opacity="\${op}" />\`;
        }
        starWrap.innerHTML = \`<svg width="100%" height="100%" viewBox="0 0 \${viewW} \${viewH}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">\${starsHtml}</svg>\`;

        const glowWrap = document.getElementById("glowWrap");
        glowWrap.style.inset = "0";
        glowWrap.style.width = "100%";
        glowWrap.style.height = "100%";
        glowWrap.innerHTML = \`
          <svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <radialGradient id="bg-glow" cx="150" cy="830" r="450" gradientUnits="userSpaceOnUse">
                <stop offset="0" stop-color="#ffd9c2" stop-opacity="0.35" />
                <stop offset="1" stop-color="#ffd9c2" stop-opacity="0" />
              </radialGradient>
            </defs>
            <rect x="0" y="0" width="1000" height="1000" fill="url(#bg-glow)" />
          </svg>
        \`;
      }

      initBackgroundDom();

      /**
       * 1:1 复刻 Easing.out(Easing.cubic) 数值插值函数 animate() 与 wait()
       */
      let isExiting = false;
      let cancelled = false;

      function easeOutCubic(t) {
        return 1 - Math.pow(1 - t, 3);
      }

      function animateValue(fromVal, toVal, durationMs, onUpdate) {
        return new Promise((resolve) => {
          if (cancelled || isExiting) {
            resolve();
            return;
          }
          const start = performance.now();
          function step(now) {
            if (cancelled || isExiting) {
              resolve();
              return;
            }
            const elapsed = now - start;
            const rawT = durationMs <= 0 ? 1 : Math.min(1, elapsed / durationMs);
            const easedT = easeOutCubic(rawT);
            const current = fromVal + (toVal - fromVal) * easedT;
            onUpdate(current);
            if (rawT < 1) {
              requestAnimationFrame(step);
            } else {
              resolve();
            }
          }
          requestAnimationFrame(step);
        });
      }

      function wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      /**
       * 更新环形进度条与百分比文字（对应 ProgressRing.tsx）
       */
      let currentProgress = 0;
      function setProgressValue(val) {
        currentProgress = val;
        const clamped = Math.max(0, Math.min(100, val));
        const offset = CIRCUMFERENCE * (1 - clamped / 100);
        progressCircle.setAttribute("stroke-dashoffset", String(offset));
        percentText.textContent = Math.round(clamped) + "%";
      }

      /**
       * 1:1 复刻 useGlitchText.ts（每 130ms 对每个非空格字符以 8% 概率替换为故障字符）
       */
      let glitchTimer = null;
      function setGlitchActive(active) {
        if (glitchTimer) {
          clearInterval(glitchTimer);
          glitchTimer = null;
        }
        if (!active) {
          subtitleLine1El.textContent = SUBTITLE_LINE_1;
          subtitleLine2El.textContent = SUBTITLE_LINE_2;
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
          subtitleLine1El.textContent = glitchString(SUBTITLE_LINE_1);
          subtitleLine2El.textContent = glitchString(SUBTITLE_LINE_2);
        }, 130);
      }

      /**
       * 宿主就绪握手 Promise：
       * 当动画进入第二阶段（夏莱徽标 + 双环旋转 + 故障字幕闪烁满 900ms）后，
       * 会在此处等待主进程确认底层 Antigravity 的 #root React 界面已真正渲染完成。
       * 在等待期间，背景三角漂浮、双圆环旋转、两行副标题乱码闪烁会一直持续，绝不提前黑屏或退出！
       */
      let resolveHostReady = null;
      const hostReadyPromise = new Promise((resolve) => {
        resolveHostReady = resolve;
      });

      // 供 Electron 主进程调用：通知底层 React 界面已挂载完毕，允许进入最后的 blackout 退场
      window.__shittimProceedToBlackout = function () {
        if (resolveHostReady) {
          resolveHostReady();
        }
      };

      // 供 Electron 主进程调用的最终卸载过渡函数（紧急跳过或淡出）
      window.__shittimStartFadeOut = function () {
        if (isExiting) return;
        isExiting = true;
        cancelled = true;
        if (glitchTimer) {
          clearInterval(glitchTimer);
          glitchTimer = null;
        }
        bootContainer.classList.add("is-removing");
        setTimeout(() => {
          document.title = "SHITTIM_FADEOUT_COMPLETE";
        }, 320);
      };

      /**
       * 1:1 执行 BootScreen.tsx 的 run() 异步时间轴
       */
      async function runBootSequence() {
        // 1. 初始图标入场
        await animateValue(0, 1, 280, (v) => {
          iconGroup.style.opacity = String(v);
        });
        if (cancelled || isExiting) return;
        await wait(80);
        if (cancelled || isExiting) return;

        // 2. 背景渐显 + 进度条推进至 20%
        document.title = "SHITTIM_BG_LIGHT";
        animateValue(0, 1, 550, (v) => {
          bgLayer.style.opacity = String(v);
        });
        await animateValue(0, 20, 260, (v) => {
          setProgressValue(v);
        });
        if (cancelled || isExiting) return;

        // 3. 短暂停顿后快速满进度
        await wait(220);
        if (cancelled || isExiting) return;

        // 4. 进度推进至 100%
        await animateValue(currentProgress, 100, 220, (v) => {
          setProgressValue(v);
        });
        if (cancelled || isExiting) return;

        // 5. 切换心形图标并显示完成文案
        aronaImg.src = HEART_DATA_URI;
        percentText.style.display = "none";
        completeText.style.display = "block";
        await animateValue(0, 1, 200, (v) => {
          completeText.style.opacity = String(v);
        });
        if (cancelled || isExiting) return;
        await wait(240);
        if (cancelled || isExiting) return;

        // 6. 进度组退场
        animateValue(1, 0, 260, (v) => {
          loaderGroup.style.opacity = String(v);
        });
        await wait(80);
        if (cancelled || isExiting) return;

        // 7. 夏莱徽标 + 副标题入场（此时累计约 1.8~2.0 秒，达到最短展示门槛）
        setGlitchActive(true);
        await Promise.all([
          animateValue(0, 1, 360, (v) => {
            logoGroup.style.opacity = String(v);
          }),
          animateValue(0.85, 1, 360, (v) => {
            logoGroup.style.transform = \`scale(\${v})\`;
          }),
          animateValue(0, 1, 360, (v) => {
            subtitleGroup.style.opacity = String(v);
          }),
        ]);
        if (cancelled || isExiting) return;

        // 8. 通知宿主已达到最短展示（夏莱徽标已出现）；若主界面已就绪则立即淡出，否则继续旋转等待
        document.title = "SHITTIM_STAGE2_READY";
        if (isEmbeddedInElectron) {
          await hostReadyPromise;
        } else {
          await wait(700);
        }
        if (cancelled || isExiting) return;

        // 9. 平滑黑场过渡并淡出进入主界面
        document.title = "SHITTIM_BG_BLACK";
        await animateValue(0, 1, 280, (v) => {
          blackoutLayer.style.opacity = String(v);
        });
        if (!cancelled && !isExiting) {
          window.__shittimStartFadeOut();
        }
      }

      // 仅保留按 Esc 键静默跳过（无任何多余按钮，禁用鼠标点击误触跳过）
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          cancelled = true;
          if (glitchTimer) {
            clearInterval(glitchTimer);
            glitchTimer = null;
          }
          document.title = "SHITTIM_FORCE_SKIP";
        }
      });

      runBootSequence();
    })();
  </script>
</body>
</html>
`;

const targetHtmlPath = path.join(PROJECT_ROOT, "core", "startup", "shittim-chest.html");
fs.writeFileSync(targetHtmlPath, html, "utf-8");
console.log("Successfully generated adaptive 1:1 replica core/startup/shittim-chest.html, size:", Buffer.byteLength(html), "bytes");
