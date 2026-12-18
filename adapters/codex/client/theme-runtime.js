(function createShittimCodexRuntime(payload, createBootOverlay) {
  "use strict";

  const STYLE_ID = "shittim-codex-theme-css";
  const BACKDROP_ID = "shittim-codex-backdrop";
  const TITLE_BANNER_ID = "shittim-codex-title-banner";
  const FAB_ID = "shittim-codex-fab";
  const POPOVER_ID = "shittim-codex-popover";

  const ASSETS = (payload && payload.assets) || {};
  const VERSION = (payload && payload.version) || "0.1.0";

  const COMPOSER_DOODLE_SPECS = [
    { id: "popperL", sx: 38, sy: 0, sw: 236, sh: 178, h: 34, pos: "top:-17px;left:-12px;", tier: "" },
    { id: "topFlowers", sx: 284, sy: 72, sw: 152, sh: 94, h: 19, pos: "top:-9px;left:46px;", tier: "sm" },
    { id: "topHearts", sx: 888, sy: 108, sw: 96, sh: 76, h: 18, pos: "top:-10px;left:50%;transform:translateX(-50%);", tier: "xs" },
    { id: "topStars", sx: 1240, sy: 108, sw: 120, sh: 68, h: 17, pos: "top:-8px;right:48px;", tier: "sm" },
    { id: "popperR", sx: 1408, sy: 0, sw: 236, sh: 176, h: 34, pos: "top:-17px;right:-12px;", tier: "" },
    { id: "shootingStar", sx: 16, sy: 440, sw: 136, sh: 276, h: 40, pos: "top:50%;left:-20px;transform:translateY(-50%);", tier: "short" },
    { id: "rightHearts", sx: 1612, sy: 328, sw: 50, sh: 88, h: 20, pos: "bottom:-11px;right:-14px;", tier: "short" },
    { id: "plana", sx: 1448, sy: 556, sw: 214, sh: 216, h: 42, pos: "top:18px;right:-22px;", tier: "" },
    { id: "gun", sx: 64, sy: 740, sw: 178, sh: 178, h: 30, pos: "bottom:-13px;left:-16px;", tier: "sm" },
    { id: "peroro", sx: 252, sy: 808, sw: 108, sh: 120, h: 24, pos: "bottom:-12px;left:30%;", tier: "md" },
    { id: "peach", sx: 384, sy: 824, sw: 104, sh: 105, h: 21, pos: "bottom:-11px;left:37%;", tier: "lg" },
    { id: "notes", sx: 536, sy: 788, sw: 160, sh: 132, h: 24, pos: "bottom:-12px;left:43%;", tier: "md" },
    { id: "botFlowers", sx: 848, sy: 824, sw: 148, sh: 88, h: 17, pos: "bottom:-10px;left:51%;", tier: "md" },
    { id: "arona", sx: 1080, sy: 736, sw: 216, sh: 193, h: 38, pos: "bottom:-12px;right:184px;", tier: "" },
    { id: "whale", sx: 1364, sy: 772, sw: 180, sh: 124, h: 24, pos: "bottom:-12px;left:59%;", tier: "lg" }
  ];

  const MENU_STICKER_PRESETS = [
    { main: { key: "catWink", w: 72, h: 38, pos: "right:8px;bottom:6px;transform:rotate(-3deg);" }, top: { key: "small01", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(6deg);" } },
    { main: { key: "catSmile", w: 68, h: 34, pos: "right:8px;bottom:6px;transform:rotate(-4deg);" }, top: { key: "small03", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(-6deg);" } },
    { main: { key: "catHappy", w: 70, h: 40, pos: "right:8px;bottom:6px;transform:rotate(-3deg);" }, top: { key: "small01", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(5deg);" } },
    { main: { key: "catLove", w: 70, h: 42, pos: "right:8px;bottom:6px;transform:rotate(-2deg);" }, top: { key: "small03", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(6deg);" } },
    { main: { key: "catSleep", w: 72, h: 46, pos: "right:8px;bottom:6px;transform:rotate(-3deg);" }, top: { key: "small04", w: 28, h: 44, pos: "right:8px;top:6px;transform:rotate(4deg);" } },
    { main: { key: "chickNotes", w: 80, h: 36, pos: "right:8px;bottom:6px;transform:rotate(-2deg);" }, top: { key: "small01", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(-5deg);" } },
    { main: { key: "cherryCone", w: 64, h: 44, pos: "right:8px;bottom:6px;transform:rotate(3deg);" }, top: { key: "small03", w: 24, h: 24, pos: "right:8px;top:6px;transform:rotate(5deg);" } }
  ];

  const I18N = {
    zh: {
      title: "什亭之匣",
      subtitle: "Shittim Chest · 零改包模式",
      settingsBtn: "什亭之匣",
      fabTitle: "什亭之匣设置 (Ctrl+Shift+A)",
      langToggle: "EN",
      close: "收起",
      replayBoot: "重播开屏",
      reset: "重置",
      secBoot: "入场与入口",
      bootEnabled: "启动入场动画",
      bootHint: "首次加载播放一次，Esc 静默跳过",
      floatingBtn: "显示右下角微缩按钮",
      floatingBtnHint: "关闭后可用 Ctrl+Shift+A 或设置页打开",
      secBackdrop: "昼夜教室与玻璃",
      bgMode: "背景插画",
      bgAuto: "跟随",
      bgDay: "白天",
      bgNight: "夜晚",
      bgOff: "关闭",
      bgOpacity: "背景不透明度",
      panelOpacity: "侧栏与遮罩",
      glassLevel: "磨砂效果",
      glassStd: "标准",
      glassLite: "轻量",
      sidebarAnim: "侧栏三角漂移",
      animFull: "完整",
      animLite: "精简",
      secDecor: "视觉装饰",
      themeDecor: "顶栏、新聊天与 Hero",
      composerDoodles: "输入框 15 枚涂鸦",
      messageAvatars: "助手头像与光环",
      menuDecor: "菜单与弹窗贴纸",
      secFx: "光标特效",
      fxEnabled: "启用光标特效",
      fxClick: "点击扩散波纹",
      fxTrail: "指针拖尾",
      fxAlways: "常驻拖尾",
      fxColorMode: "特效配色",
      fxAuto: "自动",
      fxArona: "阿罗娜",
      fxPlana: "普拉娜",
      fxCustom: "自定义",
      fxCustomColor: "自定义颜色",
      fxScale: "特效尺寸",
      fxOpacity: "特效透明度",
      footerPrefix: "Ctrl+Shift+A · 匿名管道",
      aronaName: "ARONA",
      planaName: "PLANA"
    },
    en: {
      title: "Shittim Chest",
      subtitle: "Zero-patch · Codex Desktop",
      settingsBtn: "Shittim Chest",
      fabTitle: "Shittim Chest Settings (Ctrl+Shift+A)",
      langToggle: "中文",
      close: "Hide",
      replayBoot: "Replay Boot",
      reset: "Reset",
      secBoot: "Startup & Trigger",
      bootEnabled: "Startup Animation",
      bootHint: "Plays once after mount, Esc to skip",
      floatingBtn: "Show Bottom-Right Button",
      floatingBtnHint: "Use Ctrl+Shift+A or Settings nav when hidden",
      secBackdrop: "Backdrop & Glass",
      bgMode: "Art",
      bgAuto: "Auto",
      bgDay: "Day",
      bgNight: "Night",
      bgOff: "Off",
      bgOpacity: "Backdrop Opacity",
      panelOpacity: "Sidebar & Wash",
      glassLevel: "Glass Blur",
      glassStd: "Standard",
      glassLite: "Lite",
      sidebarAnim: "Sidebar Triangles",
      animFull: "Full",
      animLite: "Lite",
      secDecor: "Decorations",
      themeDecor: "Title, New Chat & Hero",
      composerDoodles: "15 Composer Doodles",
      messageAvatars: "Assistant Avatar & Halo",
      menuDecor: "Menu & Dialog Stickers",
      secFx: "Cursor Effects",
      fxEnabled: "Enable Cursor FX",
      fxClick: "Click Ripples",
      fxTrail: "Pointer Trail",
      fxAlways: "Always-on Trail",
      fxColorMode: "Color",
      fxAuto: "Auto",
      fxArona: "Arona",
      fxPlana: "Plana",
      fxCustom: "Custom",
      fxCustomColor: "Custom Color",
      fxScale: "Scale",
      fxOpacity: "Opacity",
      footerPrefix: "Ctrl+Shift+A · Anonymous Pipe",
      aronaName: "ARONA",
      planaName: "PLANA"
    }
  };

  let config = Object.assign({}, (payload && payload.config) || {});
  let revision = Number(payload && payload.revision) || 1;
  let pendingAction = null;
  let panelOpen = false;
  let syncTimer = 0;
  let saveDebounceTimer = 0;
  let isApplying = false;
  let doodleSpritesPromise = null;
  let bootPlayedLocal = false;
  const turnModelCache = new WeakMap();
  const observedCards = new WeakSet();

  const bootOverlay = typeof createBootOverlay === "function" ? createBootOverlay(ASSETS) : null;

  function ensureBaseStyle() {
    let styleEl = document.getElementById(STYLE_ID);
    if (!styleEl && document.head) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = (payload && payload.css) || "";
      document.head.appendChild(styleEl);
    }
    return styleEl;
  }

  function detectHostDark() {
    const root = document.documentElement;
    const attr = (root.getAttribute("data-theme") || "").toLowerCase();
    if (attr === "dark") return true;
    if (attr === "light") return false;
    if (root.classList.contains("dark")) return true;
    if (root.classList.contains("light")) return false;
    if (window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  }

  function resolveLang() {
    if (config.panelLanguage === "zh" || config.panelLanguage === "en") {
      return config.panelLanguage;
    }
    const nav = (navigator.language || document.documentElement.lang || "zh").toLowerCase();
    return nav.startsWith("zh") ? "zh" : "en";
  }

  function t(key) {
    const dict = I18N[resolveLang()] || I18N.zh;
    return dict[key] || I18N.en[key] || key;
  }

  function resolvePersona() {
    return detectHostDark() ? "plana" : "arona";
  }

  function resolveBackdropArt(isDark) {
    const mode = config.backgroundMode || "auto";
    if (mode === "off") return "";
    if (mode === "day") return ASSETS.bgDay || "";
    if (mode === "night") return ASSETS.bgNight || "";
    return isDark ? (ASSETS.bgNight || "") : (ASSETS.bgDay || "");
  }

  // Exact 1:1 port of Antigravity renderer-theme.js buildSidebarTriangleSvgUri(nightMode, layerIdx)
  function buildSidebarTriangleSvgUri(nightMode, layerIdx) {
    const tile = layerIdx === 0 ? 240 : 180;
    const makeRand = (seed) => {
      let s = seed;
      return () => {
        s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
        return s / 0x7fffffff;
      };
    };
    const fmt = (n) => n.toFixed(1);
    const triPath = (cx, cy, size, dir) => {
      const h = size * 0.866;
      const half = size / 2;
      const halfH = h / 2;
      if (dir === 0) return `M${fmt(cx - half)},${fmt(cy + halfH)} L${fmt(cx)},${fmt(cy - halfH)} L${fmt(cx + half)},${fmt(cy + halfH)} Z`;
      if (dir === 2) return `M${fmt(cx - half)},${fmt(cy - halfH)} L${fmt(cx)},${fmt(cy + halfH)} L${fmt(cx + half)},${fmt(cy - halfH)} Z`;
      if (dir === 1) return `M${fmt(cx - halfH)},${fmt(cy - half)} L${fmt(cx + halfH)},${fmt(cy)} L${fmt(cx - halfH)},${fmt(cy + half)} Z`;
      return `M${fmt(cx + halfH)},${fmt(cy - half)} L${fmt(cx - halfH)},${fmt(cy)} L${fmt(cx + halfH)},${fmt(cy + half)} Z`;
    };
    const wrapOffsets = (coord, margin) => {
      const out = [0];
      if (coord < margin) out.push(tile);
      if (coord > tile - margin) out.push(-tile);
      return out;
    };

    const rand = makeRand(layerIdx === 0 ? 17 : 61);
    const fillPalette = nightMode ? ["#C2A8FF", "#9F7BFF", "#6EE7FF"] : ["#128AFA", "#4DC2FF", "#FF88BC"];
    const strokePalette = nightMode ? ["#C2A8FF", "#6EE7FF"] : ["#128AFA", "#FF88BC"];
    const count = layerIdx === 0 ? 7 : 6;
    const pieces = [];

    for (let i = 0; i < count; i += 1) {
      const cx = rand() * tile;
      const cy = rand() * tile;
      const size = layerIdx === 0 ? 22 + rand() * 22 : 11 + rand() * 11;
      const dir = Math.floor(rand() * 4);
      const isStroke = layerIdx === 0 ? i >= 5 : i >= 3;
      const xs = wrapOffsets(cx, size * 0.65);
      const ys = wrapOffsets(cy, size * 0.65);

      if (isStroke) {
        const sc = strokePalette[i % strokePalette.length];
        const sw = layerIdx === 0 ? "1.1" : "1";
        const so = layerIdx === 0
          ? (nightMode ? "0.20" : "0.18")
          : (0.16 + rand() * 0.06).toFixed(2);
        for (let xi = 0; xi < xs.length; xi += 1) {
          for (let yi = 0; yi < ys.length; yi += 1) {
            pieces.push(`<path d="${triPath(cx + xs[xi], cy + ys[yi], size, dir)}" stroke="${sc}" stroke-opacity="${so}" stroke-width="${sw}" stroke-linejoin="round"/>`);
          }
        }
      } else {
        const fc = fillPalette[i % fillPalette.length];
        const fo = layerIdx === 0
          ? (0.08 + rand() * 0.06).toFixed(2)
          : (0.11 + rand() * 0.07).toFixed(2);
        for (let xi = 0; xi < xs.length; xi += 1) {
          for (let yi = 0; yi < ys.length; yi += 1) {
            pieces.push(`<path d="${triPath(cx + xs[xi], cy + ys[yi], size, dir)}" fill="${fc}" fill-opacity="${fo}"/>`);
          }
        }
      }
    }

    if (layerIdx === 1) {
      for (let s = 0; s < 6; s += 1) {
        const sx = rand() * tile;
        const sy = rand() * tile;
        const sr = (0.9 + rand() * 0.8).toFixed(2);
        const sf = fillPalette[s % fillPalette.length];
        const so = (0.18 + rand() * 0.12).toFixed(2);
        const sxs = wrapOffsets(sx, 3);
        const sys = wrapOffsets(sy, 3);
        for (let xi = 0; xi < sxs.length; xi += 1) {
          for (let yi = 0; yi < sys.length; yi += 1) {
            pieces.push(`<circle cx="${fmt(sx + sxs[xi])}" cy="${fmt(sy + sys[yi])}" r="${sr}" fill="${sf}" fill-opacity="${so}"/>`);
          }
        }
      }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}" viewBox="0 0 ${tile} ${tile}" fill="none">${pieces.join("")}</svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }

  function syncRootTokens() {
    const root = document.documentElement;
    const isDark = detectHostDark();
    const persona = isDark ? "plana" : "arona";

    root.setAttribute("data-shittim-codex", "1");
    root.setAttribute("data-shittim-persona", persona);
    root.setAttribute("data-shittim-glass", config.glassLevel === "lite" ? "lite" : "standard");
    root.setAttribute("data-shittim-sidebar-anim", config.sidebarAnimation === "lite" ? "lite" : "full");
    root.setAttribute("data-shittim-decor", config.showThemeDecorations === false ? "0" : "1");
    root.setAttribute("data-shittim-fab", config.showFloatingButton === false ? "0" : "1");
    root.setAttribute("data-shittim-bg-off", config.backgroundMode === "off" ? "1" : "0");

    const bgOpacity = Math.max(0.05, Math.min(1, Number(config.backgroundOpacity) || 0.72));
    const panelOpacity = Math.max(0.5, Math.min(1, Number(config.uiPanelOpacity) || 0.82));
    const mainWash = Math.max(0.04, Math.min(0.42, (panelOpacity - 0.45) * 0.62));

    root.style.setProperty("--sc-bg-opacity", bgOpacity <= 0.055 ? "0" : String(bgOpacity));
    root.style.setProperty("--sc-panel-opacity", String(panelOpacity));
    root.style.setProperty("--sc-main-wash", mainWash.toFixed(3));

    const newSessionBg = isDark ? ASSETS.newSessionNight : ASSETS.newSessionDay;
    if (newSessionBg) {
      root.style.setProperty("--sc-new-session-bg", `url("${newSessionBg}")`);
    }

    ensureBackdrop(isDark);
    ensureTitleBanner(persona);
    ensureFloatingFab();
  }

  function ensureBackdrop(isDark) {
    if (!document.body) return;
    let host = document.getElementById(BACKDROP_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = BACKDROP_ID;
      host.setAttribute("aria-hidden", "true");
      host.innerHTML = '<div class="sc-backdrop-img"></div><div class="sc-backdrop-veil"></div>';
      document.body.prepend(host);
    }
    const imgLayer = host.querySelector(".sc-backdrop-img");
    const artUri = resolveBackdropArt(isDark);
    if (imgLayer) {
      const nextVal = artUri ? `url("${artUri}")` : "none";
      if (imgLayer.dataset.scArt !== nextVal) {
        imgLayer.dataset.scArt = nextVal;
        imgLayer.style.backgroundImage = nextVal;
      }
    }
  }

  function ensureTitleBanner(persona) {
    if (!document.body) return;
    let banner = document.getElementById(TITLE_BANNER_ID);
    if (!banner) {
      banner = document.createElement("div");
      banner.id = TITLE_BANNER_ID;
      banner.setAttribute("aria-hidden", "true");
      document.body.appendChild(banner);
    }
    const label = persona === "plana" ? "SHITTIM CHEST OS · PLANA" : "SHITTIM CHEST OS · ARONA";
    if (banner.dataset.scLabel !== label) {
      banner.dataset.scLabel = label;
      banner.innerHTML = `<span class="sc-title-diamond">◆</span><span>${label}</span><span class="sc-title-diamond">◆</span>`;
    }
  }

  function ensureFloatingFab() {
    if (!document.body) return;
    let fab = document.getElementById(FAB_ID);
    const persona = resolvePersona();
    if (!fab) {
      fab = document.createElement("button");
      fab.id = FAB_ID;
      fab.type = "button";
      fab.innerHTML = '<img alt="Shittim Chest" />';
      fab.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (panelOpen) closePanel();
        else openPanel();
      });
      document.body.appendChild(fab);
    }
    fab.setAttribute("data-open", panelOpen ? "1" : "0");
    const img = fab.querySelector("img");
    if (img && img.dataset.scPersona !== persona) {
      img.dataset.scPersona = persona;
      img.src = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
    }
    const title = t("fabTitle");
    if (fab.title !== title) {
      fab.title = title;
      fab.setAttribute("aria-label", title);
    }
  }

  function isNewChatControl(el) {
    if (!(el instanceof HTMLElement)) return false;
    const dest = (el.getAttribute("data-sidebar-destination") || "").toLowerCase();
    if (dest && (dest.includes("new-chat") || dest.includes("new_chat") || dest === "builtin:new-thread")) {
      return true;
    }
    const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
    const rawText = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    const check = (s) => /^(new\s*(chat|thread|conversation)|新建(聊天|会话|对话|线程)|新(聊天|会话|对话))(?:\s|$|ctrl|alt|⌘|⇧|\+)/i.test(s);
    return check(aria) || check(rawText);
  }

  function syncSidebarDecor() {
    const isDark = detectHostDark();
    document.querySelectorAll(".sc-sidebar-brand-bar").forEach((el) => el.remove());

    const sidebars = document.querySelectorAll(".app-shell-left-panel");
    sidebars.forEach((sb) => {
      if (!(sb instanceof HTMLElement)) return;
      const r = sb.getBoundingClientRect();
      if (sb.getAttribute("data-sidebar-collapsed") === "true" || r.width < 120 || r.height < 200) {
        sb.querySelector(":scope > .sc-sidebar-decor-layer")?.remove();
        return;
      }

      let decor = sb.querySelector(":scope > .sc-sidebar-decor-layer");
      if (!decor) {
        decor = document.createElement("div");
        decor.className = "sc-sidebar-decor-layer";
        decor.setAttribute("aria-hidden", "true");
        decor.innerHTML = '<div class="sc-sidebar-tri sc-tri-a"></div><div class="sc-sidebar-tri sc-tri-b"></div><div class="sc-sidebar-watermark"></div>';
        sb.prepend(decor);
      }
      const modeKey = isDark ? "night" : "day";
      if (decor.dataset.scMode !== modeKey) {
        decor.dataset.scMode = modeKey;
        const triA = decor.querySelector(".sc-tri-a");
        const triB = decor.querySelector(".sc-tri-b");
        const wm = decor.querySelector(".sc-sidebar-watermark");
        if (triA) triA.style.backgroundImage = buildSidebarTriangleSvgUri(isDark, 0);
        if (triB) triB.style.backgroundImage = buildSidebarTriangleSvgUri(isDark, 1);
        if (wm && ASSETS.schaleMark) {
          const maskUrl = `url("${ASSETS.schaleMark}")`;
          wm.style.webkitMaskImage = maskUrl;
          wm.style.maskImage = maskUrl;
        }
      }

      // Scan ALL interactive rows inside sidebar (not just nav) so New Chat applies immediately without waiting for hover.
      const candidates = sb.querySelectorAll('button, a, [role="button"], [data-sidebar-destination]');
      candidates.forEach((el) => {
        if (!(el instanceof HTMLElement)) return;
        const matched = isNewChatControl(el);
        if (matched && config.showThemeDecorations !== false) {
          if (el.getAttribute("data-shittim-new-session") !== "1") {
            el.setAttribute("data-shittim-new-session", "1");
          }
        } else if (el.getAttribute("data-shittim-new-session") === "1") {
          el.removeAttribute("data-shittim-new-session");
        }
      });
    });
  }

  function syncHomeHero() {
    const existing = document.querySelectorAll(".sc-home-hero");
    const hasTurns = Boolean(document.querySelector('[data-turn-key], [data-conversation-role="assistant"], [data-chatgpt-assistant-response], [data-message-author-role]'));
    if (config.showThemeDecorations === false || hasTurns) {
      existing.forEach((el) => el.remove());
      return;
    }

    const composer = document.querySelector('[data-composer-match-home-size], [data-testid="chatgpt-work-home-page"] [class*="ComposerLayoutRoot"], main [class*="ComposerLayoutRoot"], main .composer-surface-chrome');
    if (!composer || !composer.parentElement) return;
    const parent = composer.parentElement;
    let hero = parent.querySelector(":scope > .sc-home-hero");
    const persona = resolvePersona();
    if (!hero) {
      hero = document.createElement("div");
      hero.className = "sc-home-hero";
      hero.setAttribute("aria-hidden", "true");
      hero.innerHTML = `
        <div class="sc-home-hero-avatar-wrap">
          <div class="sc-home-hero-halo"></div>
          <img class="sc-home-hero-avatar" alt="" />
        </div>
        <div class="sc-home-hero-title"></div>
        <div class="sc-home-hero-sub">S.C.H.A.L.E. OS · SHITTIM CHEST</div>
      `;
      parent.insertBefore(hero, composer);
    }
    if (hero.dataset.scPersona !== persona) {
      hero.dataset.scPersona = persona;
      const img = hero.querySelector(".sc-home-hero-avatar");
      const title = hero.querySelector(".sc-home-hero-title");
      if (img) img.src = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
      if (title) title.textContent = persona === "plana" ? "P.L.A.N.A" : "A.R.O.N.A";
    }
  }

  function getSlicedDoodleSprites() {
    if (!ASSETS.composerDoodles) return Promise.resolve(null);
    if (doodleSpritesPromise) return doodleSpritesPromise;
    doodleSpritesPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const out = {};
          const cvs = document.createElement("canvas");
          const ctx = cvs.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          for (const spec of COMPOSER_DOODLE_SPECS) {
            cvs.width = spec.sw;
            cvs.height = spec.sh;
            ctx.clearRect(0, 0, spec.sw, spec.sh);
            ctx.drawImage(img, spec.sx, spec.sy, spec.sw, spec.sh, 0, 0, spec.sw, spec.sh);
            out[spec.id] = {
              url: cvs.toDataURL("image/png"),
              w: Math.max(8, Math.round((spec.h * spec.sw) / spec.sh)),
              h: spec.h
            };
          }
          resolve(out);
        } catch (_) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = ASSETS.composerDoodles;
    });
    return doodleSpritesPromise;
  }

  function updateDoodleViewport(card) {
    if (!card || !card.isConnected) return;
    const r = card.getBoundingClientRect();
    const wTier = r.width < 360 ? "xs" : r.width < 480 ? "sm" : r.width < 620 ? "md" : r.width < 760 ? "lg" : "xl";
    const hTier = r.height < 96 ? "short" : "tall";
    if (card.getAttribute("data-sc-doodle-w") !== wTier) card.setAttribute("data-sc-doodle-w", wTier);
    if (card.getAttribute("data-sc-doodle-h") !== hTier) card.setAttribute("data-sc-doodle-h", hTier);
  }

  function resolveComposerCards() {
    // Prefer the single rounded composer surface (.composer-surface-chrome / [data-composer-surface-variant])
    // rather than outer rectangular layout wrappers, preventing nested right-angle boxes.
    const primarySel = ".composer-surface-chrome, [data-composer-surface-variant], [data-composer-floating-surface]";
    let raw = Array.from(document.querySelectorAll(primarySel));
    if (raw.length === 0) {
      raw = Array.from(document.querySelectorAll('[class*="ComposerLayoutRoot"]'));
    }
    const visible = raw.filter((card) => {
      if (!(card instanceof HTMLElement)) return false;
      if (card.closest('[role="menu"], [role="listbox"], [role="dialog"], #shittim-codex-popover')) return false;
      const r = card.getBoundingClientRect();
      return r.width >= 200 && r.height >= 44;
    });
    // Pick the outermost among matched rounded surfaces so no nested child gets double-styled.
    return visible.filter((card) => !visible.some((other) => other !== card && other.contains(card)));
  }

  function syncProjectSelectorBar(composerCards) {
    // Only tag a fallback project bar when it is neither inside nor wrapping a native data-composer-rail.
    composerCards.forEach((card) => {
      const container = card.closest('[class*="ComposerLayoutRoot"], .thread-composer-column, form') || card.parentElement;
      if (!container) return;
      const siblings = [container.nextElementSibling, card.nextElementSibling].filter(Boolean);
      siblings.forEach((sib) => {
        if (!(sib instanceof HTMLElement)) return;
        if (
          sib.matches("[data-composer-rail], [data-composer-utility-rail], [data-composer-utility-bar-scroll-area], .sc-composer-doodles") ||
          sib.closest("[data-composer-rail]") ||
          sib.querySelector("[data-composer-rail], [data-composer-utility-rail]")
        ) {
          sib.removeAttribute("data-sc-project-bar");
          return;
        }
        const r = sib.getBoundingClientRect();
        if (r.width >= 160 && r.height >= 26 && r.height <= 64 && sib.querySelector('button, [role="button"]')) {
          if (sib.getAttribute("data-sc-project-bar") !== "1") {
            sib.setAttribute("data-sc-project-bar", "1");
          }
        }
      });
    });
  }

  function syncComposerDoodles() {
    const cards = resolveComposerCards();
    syncProjectSelectorBar(cards);

    // Clear stale host markers from elements no longer selected
    document.querySelectorAll('[data-sc-doodle-host="1"]').forEach((el) => {
      if (!cards.includes(el)) {
        el.removeAttribute("data-sc-doodle-host");
        el.querySelector(":scope > .sc-composer-doodles")?.remove();
      }
    });

    cards.forEach((card) => {
      if (card.getAttribute("data-sc-doodle-host") !== "1") {
        card.setAttribute("data-sc-doodle-host", "1");
      }
    });

    if (config.showComposerDoodles === false) {
      document.querySelectorAll(".sc-composer-doodles").forEach((el) => el.remove());
      return;
    }
    if (cards.length === 0) return;

    void getSlicedDoodleSprites().then((sprites) => {
      if (!sprites || config.showComposerDoodles === false) return;
      cards.forEach((card) => {
        if (!card.isConnected) return;
        updateDoodleViewport(card);
        if (!observedCards.has(card) && typeof ResizeObserver === "function") {
          observedCards.add(card);
          new ResizeObserver(() => updateDoodleViewport(card)).observe(card);
        }
        if (card.querySelector(":scope > .sc-composer-doodles")) return;

        const wrap = document.createElement("div");
        wrap.className = "sc-composer-doodles";
        wrap.setAttribute("aria-hidden", "true");
        for (const spec of COMPOSER_DOODLE_SPECS) {
          const sprite = sprites[spec.id];
          if (!sprite) continue;
          const item = document.createElement("div");
          item.className = "sc-doodle-item sc-doodle-" + spec.id + (spec.tier ? " sc-doodle-tier-" + spec.tier : "");
          item.style.cssText = `${spec.pos}width:${sprite.w}px;height:${sprite.h}px;background-image:url("${sprite.url}");`;
          wrap.appendChild(item);
        }
        card.appendChild(wrap);
      });
    });
  }

  function readCurrentModelBadgeLabel() {
    // Only reads the UI model selector label (never reads conversation content).
    const el = document.querySelector("[data-model-selection-label], [data-composer-model-picker] button");
    if (!el) return "GPT / Codex";
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 36) return "GPT / Codex";
    return text;
  }

  function syncMessageAvatars() {
    if (config.showMessageAvatars === false) {
      document.querySelectorAll(".sc-turn-header").forEach((el) => el.remove());
      return;
    }
    const persona = resolvePersona();
    const avatarSrc = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
    const displayName = persona === "plana" ? t("planaName") : t("aronaName");
    const activeModel = readCurrentModelBadgeLabel();

    // Target ONLY the assistant response block itself (never climb up to [data-turn-key],
    // which wraps the User bubble above it).
    const rawCandidates = [
      ...document.querySelectorAll('[data-conversation-role="assistant"]'),
      ...document.querySelectorAll("[data-chatgpt-assistant-response]"),
      ...document.querySelectorAll('[data-message-author-role="assistant"]'),
      ...document.querySelectorAll("[data-final-response]")
    ];

    const filtered = [];
    const seen = new Set();
    for (const el of rawCandidates) {
      if (!(el instanceof HTMLElement) || seen.has(el)) continue;
      if (el.closest('[role="dialog"], [role="menu"], #shittim-codex-popover, [data-conversation-role="user"], [data-message-author-role="user"]')) continue;
      // Never mount on a wrapper that also contains a user message bubble.
      if (el.querySelector('[data-conversation-role="user"], [data-message-author-role="user"]')) continue;
      seen.add(el);
      filtered.push(el);
    }

    // Deduplicate nested assistant nodes (keep the outermost assistant-only block per turn).
    const targets = filtered.filter((el) => !filtered.some((other) => other !== el && other.contains(el)));

    // Remove any misplaced headers left on non-target nodes (e.g. old [data-turn-key] headers).
    document.querySelectorAll(".sc-turn-header").forEach((hdr) => {
      if (!hdr.parentElement || !targets.includes(hdr.parentElement)) {
        hdr.remove();
      }
    });

    targets.forEach((node) => {
      let header = node.querySelector(":scope > .sc-turn-header");
      if (!header) {
        header = document.createElement("div");
        header.className = "sc-turn-header";
        header.setAttribute("aria-hidden", "true");
        header.innerHTML = `
          <div class="sc-turn-avatar-box">
            <img class="sc-turn-avatar-img" alt="" />
          </div>
          <div class="sc-turn-meta">
            <span class="sc-turn-name"></span>
            <span class="sc-turn-model"></span>
          </div>
        `;
        node.prepend(header);
      }
      if (!turnModelCache.has(node)) {
        turnModelCache.set(node, activeModel);
      }
      const rememberedModel = turnModelCache.get(node) || activeModel;
      const img = header.querySelector(".sc-turn-avatar-img");
      const nameEl = header.querySelector(".sc-turn-name");
      const modelEl = header.querySelector(".sc-turn-model");
      if (img && img.dataset.scPersona !== persona) {
        img.dataset.scPersona = persona;
        img.src = avatarSrc;
      }
      if (nameEl && nameEl.textContent !== displayName) nameEl.textContent = displayName;
      if (modelEl && modelEl.textContent !== rememberedModel) modelEl.textContent = rememberedModel;
    });
  }

  function hashString(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i += 1) {
      h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function clearMenuStickers() {
    document.querySelectorAll(".sc-menu-crayon-layer").forEach((el) => el.remove());
    document.querySelectorAll('[data-sc-crayon-host="1"]').forEach((el) => {
      el.removeAttribute("data-sc-crayon-host");
      if (el.getAttribute("data-sc-crayon-rel") === "1") {
        el.style.removeProperty("position");
        el.removeAttribute("data-sc-crayon-rel");
      }
    });
  }

  function syncMenuStickers() {
    if (config.showMenuDecorations === false) {
      clearMenuStickers();
      return;
    }
    const candidates = document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]');
    candidates.forEach((el) => {
      if (!(el instanceof HTMLElement)) return;
      if (el.closest("#shittim-codex-popover, [data-settings-panel], .monaco-editor, .cm-editor, .xterm")) return;
      const closed = el.hidden || el.getAttribute("aria-hidden") === "true" || el.getAttribute("data-state") === "closed";
      const r = el.getBoundingClientRect();
      const tooSmallOrFull = r.width < 140 || r.height < 64 || (r.width > window.innerWidth * 0.86 && r.height > window.innerHeight * 0.86);
      if (closed || tooSmallOrFull) {
        el.querySelector(":scope > .sc-menu-crayon-layer")?.remove();
        el.removeAttribute("data-sc-crayon-host");
        return;
      }
      if (el.getAttribute("data-sc-crayon-host") === "1" && el.querySelector(":scope > .sc-menu-crayon-layer")) {
        return;
      }
      if (getComputedStyle(el).position === "static") {
        el.style.position = "relative";
        el.setAttribute("data-sc-crayon-rel", "1");
      }
      el.setAttribute("data-sc-crayon-host", "1");

      const role = el.getAttribute("role") || "menu";
      const seed = hashString(`${role}:${Math.round(r.width / 40)}:${el.children.length}`);
      const preset = MENU_STICKER_PRESETS[seed % MENU_STICKER_PRESETS.length];
      const layer = document.createElement("div");
      layer.className = "sc-menu-crayon-layer";
      layer.setAttribute("aria-hidden", "true");

      if (preset.main && ASSETS[preset.main.key]) {
        const s1 = document.createElement("div");
        s1.className = "sc-crayon-sticker";
        s1.style.cssText = `${preset.main.pos}width:${preset.main.w}px;height:${preset.main.h}px;background-image:url("${ASSETS[preset.main.key]}");`;
        layer.appendChild(s1);
      }
      if (preset.top && r.height >= 180 && ASSETS[preset.top.key]) {
        const s2 = document.createElement("div");
        s2.className = "sc-crayon-sticker";
        s2.style.cssText = `${preset.top.pos}width:${preset.top.w}px;height:${preset.top.h}px;background-image:url("${ASSETS[preset.top.key]}");`;
        layer.appendChild(s2);
      }
      el.prepend(layer);
    });
  }

  function syncNativeSettingsEntry() {
    const navs = document.querySelectorAll("[data-settings-nav-scroll-container]");
    navs.forEach((nav) => {
      if (!(nav instanceof HTMLElement)) return;
      let btn = nav.querySelector(".sc-native-settings-nav-item");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sc-native-settings-nav-item";
        btn.innerHTML = '<span class="sc-nav-icon" aria-hidden="true"></span><span class="sc-nav-label"></span>';
        const icon = btn.querySelector(".sc-nav-icon");
        if (icon && ASSETS.schaleMark) {
          const maskUrl = `url("${ASSETS.schaleMark}")`;
          icon.style.webkitMaskImage = maskUrl;
          icon.style.maskImage = maskUrl;
        }
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openPanel();
        });
        nav.appendChild(btn);
      }
      const span = btn.querySelector(".sc-nav-label");
      if (span) span.textContent = t("settingsBtn");
    });
  }

  function syncCursorFx() {
    const controller = globalThis.__shittimCursorFx;
    if (!controller || typeof controller.apply !== "function") return;
    const isNight = detectHostDark();
    const enabled = Boolean(config.cursorFxEnabled);
    if (!enabled) {
      controller.destroy();
      return;
    }
    controller.apply({
      enabled: true,
      clickEnabled: config.cursorFxClickEnabled !== false,
      trailEnabled: config.cursorFxTrailEnabled !== false,
      trailAlways: Boolean(config.cursorFxTrailAlways),
      colorMode: config.cursorFxColorMode || "auto",
      customColor: config.cursorFxCustomColor || "#4ca7ff",
      scale: Number(config.cursorFxScale) || 1.0,
      opacity: Number(config.cursorFxOpacity) || 0.9,
      isNight,
      zIndex: 2147481500,
      lazy: true
    });
  }

  function queueConfigPatch(patch, { rerenderPanel = true, debounceSave = false } = {}) {
    config = Object.assign({}, config, patch);
    if (debounceSave) {
      if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
      saveDebounceTimer = setTimeout(() => {
        saveDebounceTimer = 0;
        pendingAction = { type: "save", patch: Object.assign({}, (pendingAction && pendingAction.patch) || {}, config) };
      }, 120);
    } else {
      pendingAction = { type: "save", patch: Object.assign({}, (pendingAction && pendingAction.patch) || {}, patch) };
    }
    applyAll(true);
    if (rerenderPanel && panelOpen) renderPanelBody();
  }

  function queueConfigReset() {
    pendingAction = { type: "reset" };
    if (panelOpen) renderPanelBody();
  }

  function ensurePopoverDom() {
    let pop = document.getElementById(POPOVER_ID);
    if (pop) return pop;
    pop = document.createElement("aside");
    pop.id = POPOVER_ID;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Shittim Chest Settings");
    pop.innerHTML = `
      <div class="sc-panel-header">
        <div class="sc-panel-title-wrap">
          <img class="sc-panel-avatar" alt="Shittim Chest" />
          <div>
            <h2 class="sc-panel-title"></h2>
            <p class="sc-panel-subtitle"></p>
          </div>
        </div>
        <div class="sc-panel-header-actions">
          <button type="button" class="sc-panel-btn" data-sc-act="lang"></button>
          <button type="button" class="sc-panel-btn" data-sc-act="close"></button>
        </div>
      </div>
      <div class="sc-panel-body"></div>
      <div class="sc-panel-footer">
        <span class="sc-panel-status"></span>
        <div class="sc-panel-header-actions">
          <button type="button" class="sc-panel-btn" data-sc-act="replay"></button>
          <button type="button" class="sc-panel-btn" data-sc-act="reset"></button>
        </div>
      </div>
    `;
    pop.querySelector('[data-sc-act="close"]').addEventListener("click", closePanel);
    pop.querySelector('[data-sc-act="lang"]').addEventListener("click", () => {
      queueConfigPatch({ panelLanguage: resolveLang() === "zh" ? "en" : "zh" });
    });
    pop.querySelector('[data-sc-act="replay"]').addEventListener("click", () => {
      closePanel();
      if (bootOverlay) bootOverlay.play();
    });
    pop.querySelector('[data-sc-act="reset"]').addEventListener("click", () => {
      queueConfigReset();
    });
    document.body.appendChild(pop);
    return pop;
  }

  function makeSwitchRow(label, key, hint) {
    const row = document.createElement("label");
    row.className = "sc-row";
    row.innerHTML = `<span class="sc-row-label"><span>${label}</span>${hint ? `<span class="sc-row-hint">${hint}</span>` : ""}</span><input type="checkbox" class="sc-switch" />`;
    const input = row.querySelector("input");
    input.checked = Boolean(config[key]);
    input.addEventListener("change", () => queueConfigPatch({ [key]: input.checked }));
    return row;
  }

  function makeSegmentRow(label, key, options) {
    const row = document.createElement("div");
    row.className = "sc-row";
    const lbl = document.createElement("span");
    lbl.textContent = label;
    const grp = document.createElement("div");
    grp.className = "sc-seg-group";
    for (const opt of options) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sc-seg-btn";
      btn.textContent = opt.label;
      btn.setAttribute("data-active", config[key] === opt.value ? "1" : "0");
      btn.addEventListener("click", () => queueConfigPatch({ [key]: opt.value }));
      grp.appendChild(btn);
    }
    row.append(lbl, grp);
    return row;
  }

  function setRangeFill(input, min, max, val) {
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--sc-range-pct", `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`);
  }

  function makeRangeRow(label, key, min, max, step, format) {
    const row = document.createElement("div");
    row.className = "sc-row";
    const lbl = document.createElement("span");
    lbl.textContent = label;
    const wrap = document.createElement("div");
    wrap.className = "sc-range-wrap";
    const input = document.createElement("input");
    input.type = "range";
    input.className = "sc-range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const initialVal = Number(config[key] ?? min);
    input.value = String(initialVal);
    setRangeFill(input, min, max, initialVal);
    const valEl = document.createElement("span");
    valEl.className = "sc-range-val";
    valEl.textContent = format(initialVal);
    // Live smooth drag without rebuilding the popover DOM so thumb never drops focus.
    input.addEventListener("input", () => {
      const num = Number(input.value);
      valEl.textContent = format(num);
      setRangeFill(input, min, max, num);
      queueConfigPatch({ [key]: num }, { rerenderPanel: false, debounceSave: true });
    });
    input.addEventListener("change", () => {
      const num = Number(input.value);
      queueConfigPatch({ [key]: num }, { rerenderPanel: false, debounceSave: false });
    });
    wrap.append(input, valEl);
    row.append(lbl, wrap);
    return row;
  }

  function makeCard(title, rows) {
    const card = document.createElement("section");
    card.className = "sc-panel-card";
    const h = document.createElement("h3");
    h.className = "sc-panel-card-title";
    h.textContent = title;
    card.appendChild(h);
    rows.forEach((r) => card.appendChild(r));
    return card;
  }

  function renderPanelBody() {
    const pop = ensurePopoverDom();
    const persona = resolvePersona();
    const avatar = pop.querySelector(".sc-panel-avatar");
    if (avatar) avatar.src = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
    pop.querySelector(".sc-panel-title").textContent = t("title");
    pop.querySelector(".sc-panel-subtitle").textContent = t("subtitle");
    pop.querySelector('[data-sc-act="lang"]').textContent = t("langToggle");
    pop.querySelector('[data-sc-act="close"]').textContent = t("close");
    pop.querySelector('[data-sc-act="replay"]').textContent = t("replayBoot");
    pop.querySelector('[data-sc-act="reset"]').textContent = t("reset");
    pop.querySelector(".sc-panel-status").textContent = `v${VERSION} · ${t("footerPrefix")}`;

    const body = pop.querySelector(".sc-panel-body");
    body.innerHTML = "";

    body.appendChild(makeCard(t("secBoot"), [
      makeSwitchRow(t("bootEnabled"), "bootEnabled", t("bootHint")),
      makeSwitchRow(t("floatingBtn"), "showFloatingButton", t("floatingBtnHint"))
    ]));

    body.appendChild(makeCard(t("secBackdrop"), [
      makeSegmentRow(t("bgMode"), "backgroundMode", [
        { value: "auto", label: t("bgAuto") },
        { value: "day", label: t("bgDay") },
        { value: "night", label: t("bgNight") },
        { value: "off", label: t("bgOff") }
      ]),
      makeRangeRow(t("bgOpacity"), "backgroundOpacity", 0.05, 1, 0.01, (v) => `${Math.round(v * 100)}%`),
      makeRangeRow(t("panelOpacity"), "uiPanelOpacity", 0.5, 1, 0.01, (v) => `${Math.round(v * 100)}%`),
      makeSegmentRow(t("glassLevel"), "glassLevel", [
        { value: "standard", label: t("glassStd") },
        { value: "lite", label: t("glassLite") }
      ]),
      makeSegmentRow(t("sidebarAnim"), "sidebarAnimation", [
        { value: "full", label: t("animFull") },
        { value: "lite", label: t("animLite") }
      ])
    ]));

    body.appendChild(makeCard(t("secDecor"), [
      makeSwitchRow(t("themeDecor"), "showThemeDecorations"),
      makeSwitchRow(t("composerDoodles"), "showComposerDoodles"),
      makeSwitchRow(t("messageAvatars"), "showMessageAvatars"),
      makeSwitchRow(t("menuDecor"), "showMenuDecorations")
    ]));

    const fxRows = [
      makeSwitchRow(t("fxEnabled"), "cursorFxEnabled"),
      makeSwitchRow(t("fxClick"), "cursorFxClickEnabled"),
      makeSwitchRow(t("fxTrail"), "cursorFxTrailEnabled"),
      makeSwitchRow(t("fxAlways"), "cursorFxTrailAlways"),
      makeSegmentRow(t("fxColorMode"), "cursorFxColorMode", [
        { value: "auto", label: t("fxAuto") },
        { value: "arona", label: t("fxArona") },
        { value: "plana", label: t("fxPlana") },
        { value: "custom", label: t("fxCustom") }
      ])
    ];
    if (config.cursorFxColorMode === "custom") {
      const colorRow = document.createElement("label");
      colorRow.className = "sc-row";
      colorRow.innerHTML = `<span>${t("fxCustomColor")}</span><input type="color" class="sc-color-input" />`;
      const input = colorRow.querySelector("input");
      input.value = config.cursorFxCustomColor || "#4ca7ff";
      input.addEventListener("input", () => queueConfigPatch({ cursorFxCustomColor: input.value }, { rerenderPanel: false, debounceSave: true }));
      fxRows.push(colorRow);
    }
    fxRows.push(
      makeRangeRow(t("fxScale"), "cursorFxScale", 0.5, 1.8, 0.01, (v) => `${v.toFixed(2)}x`),
      makeRangeRow(t("fxOpacity"), "cursorFxOpacity", 0.2, 1.0, 0.01, (v) => `${Math.round(v * 100)}%`)
    );
    body.appendChild(makeCard(t("secFx"), fxRows));
  }

  function openPanel() {
    panelOpen = true;
    const pop = ensurePopoverDom();
    renderPanelBody();
    pop.setAttribute("data-open", "1");
    ensureFloatingFab();
  }

  function closePanel() {
    panelOpen = false;
    const pop = document.getElementById(POPOVER_ID);
    if (pop) pop.setAttribute("data-open", "0");
    ensureFloatingFab();
  }

  const domObserver = new MutationObserver((mutations) => {
    if (isApplying) return;
    for (const m of mutations) {
      if (m.target instanceof Element && m.target.closest("#shittim-codex-popover, #shittim-codex-boot-overlay, #shittim-codex-backdrop, #shittim-codex-title-banner, #shittim-codex-fab, .sc-composer-doodles, .sc-sidebar-decor-layer, .sc-menu-crayon-layer, .sc-turn-header, .sc-home-hero")) {
        continue;
      }
      scheduleSync();
      break;
    }
  });

  function applyAll(includeFx) {
    if (isApplying) return;
    isApplying = true;
    try {
      ensureBaseStyle();
      syncRootTokens();
      syncSidebarDecor();
      syncHomeHero();
      syncComposerDoodles();
      syncMessageAvatars();
      syncMenuStickers();
      syncNativeSettingsEntry();
      if (includeFx) syncCursorFx();
    } finally {
      domObserver.takeRecords();
      isApplying = false;
    }
  }

  function scheduleSync() {
    if (syncTimer) return;
    syncTimer = window.setTimeout(() => {
      syncTimer = 0;
      requestAnimationFrame(() => applyAll(false));
    }, 140);
  }

  window.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey && ev.shiftKey && !ev.altKey && (ev.key === "A" || ev.key === "a")) {
      ev.preventDefault();
      ev.stopPropagation();
      if (panelOpen) closePanel();
      else openPanel();
    } else if (ev.key === "Escape" && panelOpen) {
      ev.preventDefault();
      closePanel();
    }
  }, true);

  // Close compact popover when clicking outside it and outside the bottom-right trigger button.
  document.addEventListener("pointerdown", (ev) => {
    if (!panelOpen) return;
    const target = ev.target;
    if (target instanceof Element && target.closest(`#${POPOVER_ID}, #${FAB_ID}, .sc-native-settings-nav-item`)) {
      return;
    }
    closePanel();
  }, true);

  const rootAttrObserver = new MutationObserver(() => {
    if (isApplying) return;
    applyAll(true);
    if (panelOpen) renderPanelBody();
  });
  rootAttrObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class"]
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true });
  }

  applyAll(true);

  // Hydration follow-up scans ensure New Chat & sidebar styling apply immediately on startup without waiting for hover.
  [260, 800, 1600, 3000].forEach((delay) => {
    window.setTimeout(() => applyAll(false), delay);
  });

  if (payload && payload.playBoot && bootOverlay && !bootPlayedLocal) {
    bootPlayedLocal = true;
    bootOverlay.play();
  }

  const bridge = {
    pollState() {
      const styleEl = document.getElementById(STYLE_ID);
      return {
        ready: Boolean(styleEl && styleEl.sheet && document.getElementById(BACKDROP_ID)),
        cssLoaded: Boolean(styleEl && styleEl.sheet),
        persona: resolvePersona(),
        revision,
        panelOpen,
        cursorFxLoaded: Boolean(globalThis.__shittimCursorFx),
        pendingAction
      };
    },
    ackPendingAction() {
      pendingAction = null;
      return true;
    },
    applyConfig(nextCfg, nextRev) {
      if (nextCfg && typeof nextCfg === "object") {
        config = Object.assign({}, config, nextCfg);
      }
      if (typeof nextRev === "number") {
        revision = nextRev;
      }
      applyAll(true);
      if (panelOpen) renderPanelBody();
      return true;
    },
    onCursorFxReady() {
      syncCursorFx();
      return Boolean(globalThis.__shittimCursorFx);
    },
    triggerBootOnce() {
      if (bootPlayedLocal || !bootOverlay || config.bootEnabled === false) return false;
      bootPlayedLocal = true;
      return bootOverlay.play();
    },
    openPanel() {
      openPanel();
      return true;
    },
    closePanel() {
      closePanel();
      return true;
    }
  };

  globalThis.__shittimCodex = bridge;
  return bridge;
})
