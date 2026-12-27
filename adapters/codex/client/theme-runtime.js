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
      panelOpacity: "侧栏不透明度",
      washOpacity: "主区域遮罩",
      glassLevel: "磨砂效果",
      glassStd: "标准",
      glassLite: "轻量",
      sidebarAnim: "界面动效与性能",
      animOff: "静态关闭",
      animLite: "仅悬停",
      animSmart: "智能休眠",
      animFull: "仅后台休眠",
      animUnleashed: "制约解除",
      animHintOff: "关闭所有背景与光环循环动效，GPU 占用最低。",
      animHintLite: "默认静止，仅前台鼠标悬停侧栏时播放三角漂移。",
      animHintSmart: "前台交互时播放，静置 5 秒或窗口失焦后自动休眠（推荐）。",
      animHintFull: "前台全时流畅播放，仅窗口失焦或隐藏时暂停休眠。",
      animHintUnleashed: "完全解除所有限制，展示所有效果",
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
    ja: {
      title: "シッテムの箱",
      subtitle: "Shittim Chest · ゼロパッチ",
      settingsBtn: "シッテムの箱",
      fabTitle: "シッテムの箱の設定 (Ctrl+Shift+A)",
      close: "閉じる",
      replayBoot: "起動演出を再生",
      reset: "リセット",
      secBoot: "起動演出と入口",
      bootEnabled: "起動アニメーション",
      bootHint: "初回読み込み時に一度再生（Esc でスキップ）",
      floatingBtn: "右下のミニボタンを表示",
      floatingBtnHint: "非表示時は Ctrl+Shift+A または設定から開けます",
      secBackdrop: "昼夜の教室とすりガラス",
      bgMode: "背景イラスト",
      bgAuto: "自動",
      bgDay: "昼",
      bgNight: "夜",
      bgOff: "オフ",
      bgOpacity: "背景の不透明度",
      panelOpacity: "サイドバーの不透明度",
      washOpacity: "メイン領域のベール",
      glassLevel: "すりガラス効果",
      glassStd: "標準",
      glassLite: "軽量",
      sidebarAnim: "UI アニメーションとパフォーマンス",
      animOff: "静止オフ",
      animLite: "ホバー時",
      animSmart: "スマート",
      animFull: "バック時休止",
      animUnleashed: "制約解除",
      animHintOff: "背景とヘイローの循環アニメをすべて停止し、GPU 負荷を最小に抑えます。",
      animHintLite: "通常時は静止し、フォーカス中にサイドバーへカーソルを合わせた時のみ再生します。",
      animHintSmart: "操作中は滑らかに再生し、5秒間無操作または非フォーカス時に自動休止します（推奨）。",
      animHintFull: "フォアグラウンド中は常時再生し、非フォーカス・非表示時のみ休止します。",
      animHintUnleashed: "すべての制限を解除し、全エフェクトを表示します",
      secDecor: "ビジュアル装飾",
      themeDecor: "タイトル・新規チャット・Hero",
      composerDoodles: "入力欄の落書き (15種)",
      messageAvatars: "アシスタントアイコンとヘイロー",
      menuDecor: "メニューとダイアログのステッカー",
      secFx: "カーソルエフェクト",
      fxEnabled: "カーソルエフェクトを有効化",
      fxClick: "クリック波紋",
      fxTrail: "カーソル軌跡",
      fxAlways: "軌跡を常時表示",
      fxColorMode: "エフェクト配色",
      fxAuto: "自動",
      fxArona: "アロナ",
      fxPlana: "プラナ",
      fxCustom: "カスタム",
      fxCustomColor: "カスタムカラー",
      fxScale: "エフェクトサイズ",
      fxOpacity: "エフェクト不透明度",
      footerPrefix: "Ctrl+Shift+A · 匿名パイプ",
      aronaName: "ARONA",
      planaName: "PLANA"
    },
    en: {
      title: "Shittim Chest",
      subtitle: "Zero-patch · Codex Desktop",
      settingsBtn: "Shittim Chest",
      fabTitle: "Shittim Chest Settings (Ctrl+Shift+A)",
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
      panelOpacity: "Sidebar Opacity",
      washOpacity: "Main Area Veil",
      glassLevel: "Glass Blur",
      glassStd: "Standard",
      glassLite: "Lite",
      sidebarAnim: "UI Motion & Performance",
      animOff: "Off",
      animLite: "Hover",
      animSmart: "Smart",
      animFull: "Blur Sleep",
      animUnleashed: "Unleashed",
      animHintOff: "Disables all repeating motion for minimal GPU usage.",
      animHintLite: "Paused at rest; sidebar drifts only while hovered in focus.",
      animHintSmart: "Animates during activity; sleeps after 5s idle or blur (Recommended).",
      animHintFull: "Runs continuously in foreground; sleeps when unfocused or hidden.",
      animHintUnleashed: "Removes all limits and renders every effect",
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

  const SIDEBAR_ANIM_TIERS = new Set(["off", "lite", "smart", "full", "unleashed"]);
  const OPACITY_FAST_KEYS = new Set(["backgroundOpacity", "uiPanelOpacity", "mainWashOpacity"]);
  const FX_ONLY_KEYS = new Set(["cursorFxScale", "cursorFxOpacity", "cursorFxCustomColor"]);
  const RUNTIME_DEFAULTS = {
    bootEnabled: true,
    backgroundMode: "auto",
    backgroundOpacity: 1.0,
    uiPanelOpacity: 0.5,
    mainWashOpacity: 0.5,
    glassLevel: "standard",
    showThemeDecorations: true,
    showFloatingButton: true,
    showComposerDoodles: true,
    showMessageAvatars: true,
    showMenuDecorations: true,
    sidebarAnimation: "smart",
    cursorFxEnabled: true,
    cursorFxClickEnabled: true,
    cursorFxTrailEnabled: true,
    cursorFxTrailAlways: false,
    cursorFxColorMode: "auto",
    cursorFxCustomColor: "#4ca7ff",
    cursorFxScale: 1.0,
    cursorFxOpacity: 0.9,
    panelLanguage: "auto"
  };
  const ANIM_IDLE_MS = 5000;
  const HIGH_FREQ_ANIM_EVENTS = ["pointermove", "keydown", "wheel"];
  const ANIM_LISTENER_OPTS = { passive: true, capture: true };
  let animWindowFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
  let animPageHidden = Boolean(document.hidden);
  let animUserIdle = false;
  let animIdleTimer = 0;
  let lastPointerMoveWakeAt = 0;
  let activeSliderDragCount = 0;
  let highFreqAnimListenersBound = false;

  const DIRTY_ROOT = 1 << 0;
  const DIRTY_VEIL = 1 << 1;
  const DIRTY_SIDEBAR = 1 << 2;
  const DIRTY_HERO = 1 << 3;
  const DIRTY_COMPOSER = 1 << 4;
  const DIRTY_AVATARS = 1 << 5;
  const DIRTY_CODE = 1 << 6;
  const DIRTY_POPUPS = 1 << 7;
  const DIRTY_SETTINGS = 1 << 8;
  const DIRTY_ALL =
    DIRTY_ROOT | DIRTY_VEIL | DIRTY_SIDEBAR | DIRTY_HERO |
    DIRTY_COMPOSER | DIRTY_AVATARS | DIRTY_CODE | DIRTY_POPUPS | DIRTY_SETTINGS;
  let pendingDirtyMask = 0;
  let clickSyncTimer = 0;
  let clickDirtyMask = 0;
  let lastAppliedPathname = window.location ? String(window.location.pathname || "") : "";
  const rootVarCache = Object.create(null);

  function setAttrIfChanged(el, name, value) {
    if (el.getAttribute(name) !== value) {
      el.setAttribute(name, value);
    }
  }

  function resetRootVarCacheIfCleared(root) {
    if (root.getAttribute("data-shittim-codex") !== "1" || root.style.length === 0) {
      for (const k of Object.keys(rootVarCache)) {
        delete rootVarCache[k];
      }
    }
  }

  function setRootVarIfChanged(root, name, value) {
    if (rootVarCache[name] !== value) {
      rootVarCache[name] = value;
      root.style.setProperty(name, value);
    }
  }

  function syncHighFreqAnimListeners(mode) {
    const shouldBind = mode === "smart";
    if (shouldBind && !highFreqAnimListenersBound) {
      highFreqAnimListenersBound = true;
      for (const evtName of HIGH_FREQ_ANIM_EVENTS) {
        window.addEventListener(evtName, onAnimActivity, ANIM_LISTENER_OPTS);
      }
      document.addEventListener("scroll", onAnimActivity, ANIM_LISTENER_OPTS);
    } else if (!shouldBind && highFreqAnimListenersBound) {
      highFreqAnimListenersBound = false;
      for (const evtName of HIGH_FREQ_ANIM_EVENTS) {
        window.removeEventListener(evtName, onAnimActivity, ANIM_LISTENER_OPTS);
      }
      document.removeEventListener("scroll", onAnimActivity, ANIM_LISTENER_OPTS);
    }
  }

  function normalizeSidebarAnim(val) {
    return typeof val === "string" && SIDEBAR_ANIM_TIERS.has(val) ? val : "smart";
  }

  function computeAnimSleeping() {
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    if (mode === "unleashed") return false;
    if (animPageHidden || mode === "off" || !animWindowFocused) return true;
    if (mode === "smart" && animUserIdle) return true;
    return false;
  }

  function clearAnimIdleTimer() {
    if (animIdleTimer) {
      clearTimeout(animIdleTimer);
      animIdleTimer = 0;
    }
  }

  function scheduleAnimIdleTimer() {
    clearAnimIdleTimer();
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    if (mode !== "smart" || animPageHidden || !animWindowFocused) return;
    animIdleTimer = window.setTimeout(() => {
      animIdleTimer = 0;
      animUserIdle = true;
      refreshAnimSleepState();
    }, ANIM_IDLE_MS);
  }

  function refreshAnimSleepState() {
    const root = document.documentElement;
    if (!root) return;
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    syncHighFreqAnimListeners(mode);
    if (mode !== "smart" || animPageHidden || !animWindowFocused) {
      clearAnimIdleTimer();
    } else if (!animUserIdle && !animIdleTimer) {
      scheduleAnimIdleTimer();
    }
    const sleeping = computeAnimSleeping();
    const currentlySleeping = root.getAttribute("data-shittim-anim-sleep") === "1";
    if (sleeping && !currentlySleeping) {
      root.setAttribute("data-shittim-anim-sleep", "1");
    } else if (!sleeping && currentlySleeping) {
      root.removeAttribute("data-shittim-anim-sleep");
    }
  }

  function onAnimActivity(ev) {
    // Prevent cursor pass-by across an unfocused window from waking sleep/hover animations.
    if (!animWindowFocused) {
      if (typeof document.hasFocus === "function" && document.hasFocus()) {
        animWindowFocused = true;
      } else {
        return;
      }
    }
    if (ev && ev.type === "pointermove") {
      const now = Date.now();
      if (now - lastPointerMoveWakeAt < 250) return;
      lastPointerMoveWakeAt = now;
    }
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    if (mode === "unleashed" || mode === "off") return;
    animUserIdle = false;
    if (mode === "smart") scheduleAnimIdleTimer();
    refreshAnimSleepState();
  }

  function setSliderDragging(active) {
    const root = document.documentElement;
    if (!root) return;
    if (active) {
      activeSliderDragCount = 1;
      root.setAttribute("data-shittim-slider-dragging", "1");
    } else if (activeSliderDragCount > 0) {
      activeSliderDragCount = 0;
      root.removeAttribute("data-shittim-slider-dragging");
    }
  }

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
    // 严格跟随操作系统语言（优先由宿主启动器透传的系统语言，其次浏览器系统首选语言），不跟随 ChatGPT 页面内语言设置
    const navLang = (typeof navigator !== "undefined" && Array.isArray(navigator.languages) && navigator.languages[0])
      || (typeof navigator !== "undefined" && navigator.language)
      || "";
    const rawLocale = String((payload && payload.systemLocale) || navLang || "").trim();
    if (/^zh/i.test(rawLocale)) return "zh";
    if (/^ja/i.test(rawLocale)) return "ja";
    return "en";
  }

  function t(key) {
    const dict = I18N[resolveLang()] || I18N.en;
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

  // Exact 1:1 port of Antigravity renderer-theme.js buildShittimFolderSvgUri(nightMode, isOpen)
  function buildShittimFolderSvgUri(nightMode, isOpen) {
    const bodyFill = nightMode ? "#2C1E5C" : "#DCEFFF";
    const bodyFill2 = nightMode ? "#3B2878" : "#F0F8FF";
    const stroke = nightMode ? "#C2A8FF" : "#128AFA";
    const tabFill = nightMode ? "#6EE7FF" : "#2CA8FF";
    const subAccent = nightMode ? "#6EE7FF" : "#FF88BC";
    const starFill = nightMode ? "#E5DAFF" : "#0B6ED6";
    const sheetFill = nightMode ? "#F2EBFF" : "#FFFFFF";
    const inner = isOpen
      ? `<path d="M2.3 5.0 C2.3 4.1 3.0 3.5 3.9 3.5 L7.6 3.5 L9.1 5.0 L15.6 5.0 C16.3 5.0 16.9 5.6 16.9 6.3 L16.9 15.6 L2.3 15.6 Z" fill="${bodyFill}" stroke="${stroke}" stroke-width="1.15" stroke-linejoin="round"/>`
        + `<rect x="4.5" y="6.2" width="10.8" height="6.2" rx="1" fill="${sheetFill}" stroke="${stroke}" stroke-opacity="0.65" stroke-width="0.85"/>`
        + `<rect x="12.2" y="5.6" width="2.6" height="1.4" rx="0.5" fill="${subAccent}"/>`
        + `<line x1="6.1" y1="8.1" x2="11.2" y2="8.1" stroke="${stroke}" stroke-opacity="0.55" stroke-width="0.9" stroke-linecap="round"/>`
        + `<line x1="6.1" y1="9.6" x2="9.6" y2="9.6" stroke="${subAccent}" stroke-opacity="0.8" stroke-width="0.9" stroke-linecap="round"/>`
        + `<path d="M2.2 16.5 L4.1 9.8 L18.4 9.8 L16.7 16.5 Z" fill="${bodyFill2}" stroke="${stroke}" stroke-width="1.25" stroke-linejoin="round"/>`
        + `<path d="M10.4 11.4 L11.0 12.7 L12.3 13.3 L11.0 13.9 L10.4 15.2 L9.8 13.9 L8.5 13.3 L9.8 12.7 Z" fill="${starFill}"/>`
      : `<path d="M2.5 5.2 C2.5 4.3 3.2 3.6 4.1 3.6 L7.8 3.6 L9.3 5.2 L16.2 5.2 C16.9 5.2 17.5 5.8 17.5 6.5 L17.5 8.5 L2.5 8.5 Z" fill="${tabFill}" fill-opacity="0.35" stroke="${stroke}" stroke-width="1.15" stroke-linejoin="round"/>`
        + `<path d="M2.5 6.6 L16.4 6.6 C17.1 6.6 17.6 7.1 17.6 7.8 L17.6 14.3 L15.5 16.4 L3.7 16.4 C3.0 16.4 2.5 15.9 2.5 15.2 Z" fill="${bodyFill}" stroke="${stroke}" stroke-width="1.25" stroke-linejoin="round"/>`
        + `<line x1="3.8" y1="8.3" x2="15.8" y2="8.3" stroke="${sheetFill}" stroke-opacity="0.72" stroke-width="0.9" stroke-linecap="round"/>`
        + `<rect x="13.8" y="7.8" width="2.2" height="1.2" rx="0.5" fill="${subAccent}"/>`
        + `<path d="M10 9.0 L10.7 10.9 L12.6 11.6 L10.7 12.3 L10 14.2 L9.3 12.3 L7.4 11.6 L9.3 10.9 Z" fill="${starFill}"/>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">${inner}</svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }

  // Exact 1:1 port of Antigravity renderer-theme.js buildFolderLatticeSvgUri(nightMode, isActive)
  function buildFolderLatticeSvgUri(nightMode, isActive) {
    const s = 12;
    const h = s * 0.866;
    const halfS = s / 2;
    const fmt = (n) => n.toFixed(1);
    let seed = 73;
    const nextRand = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const palette = nightMode ? ["#C2A8FF", "#9F7BFF", "#6EE7FF"] : ["#128AFA", "#4DC2FF", "#FF88BC"];
    const maxFillOp = isActive ? 0.26 : 0.15;
    const maxStrokeOp = nightMode ? (isActive ? 0.28 : 0.16) : (isActive ? 0.24 : 0.14);
    const cells = [];

    for (let row = 0; row < 3; row += 1) {
      const y0 = row * h + 1.4;
      const y1 = y0 + h;
      for (let col = 6; col <= 23; col += 1) {
        const cx = col * halfS;
        const t = Math.max(0, Math.min(1, (cx - 34) / 106));
        const fade = Math.pow(t, 1.55);
        const rnd = nextRand();
        if (t <= 0.04 || fade * (0.55 + rnd * 0.75) < 0.09) continue;
        const pointUp = (row + col) % 2 === 0;
        const xL = cx - halfS;
        const xR = cx + halfS;
        const d = pointUp
          ? `M${fmt(cx)},${fmt(y0)} L${fmt(xR)},${fmt(y1)} L${fmt(xL)},${fmt(y1)} Z`
          : `M${fmt(xL)},${fmt(y0)} L${fmt(xR)},${fmt(y0)} L${fmt(cx)},${fmt(y1)} Z`;
        const color = rnd > 0.84 ? palette[2] : (row + col) % 3 === 0 ? palette[1] : palette[0];
        const fillOp = (maxFillOp * fade * (0.48 + rnd * 0.62)).toFixed(3);
        let strokeAttr = "";
        if (t > 0.56 && rnd > 0.35) {
          strokeAttr = ` stroke="${color}" stroke-opacity="${(maxStrokeOp * fade).toFixed(3)}" stroke-width="0.6" stroke-linejoin="round"`;
        }
        cells.push(`<path d="${d}" fill="${color}" fill-opacity="${fillOp}"${strokeAttr}/>`);
      }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="34" viewBox="0 0 140 34" preserveAspectRatio="xMaxYMid slice" fill="none">${cells.join("")}</svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }

  function clampFiniteNumber(val, low, high, fallback) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(low, Math.min(high, num));
  }

  function syncOpacityVarsFast() {
    const root = document.documentElement;
    if (!root) return;
    resetRootVarCacheIfCleared(root);
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    const bgOpacity = clampFiniteNumber(config.backgroundOpacity, 0.05, 1, 1.0);
    const panelOpacity = clampFiniteNumber(config.uiPanelOpacity, 0, 1, 0.5);
    const washSlider = clampFiniteNumber(config.mainWashOpacity, 0, 1, 0.5);
    // 0%-100% main area veil maps gently to 0.00-0.50 alpha so 50% gives a readable 0.25 translucent layer.
    const mainWash = washSlider * 0.5;
    const autoLiteGlass = mode !== "unleashed" && panelOpacity >= 0.95;

    setRootVarIfChanged(root, "--sc-bg-opacity", bgOpacity <= 0.055 ? "0" : String(bgOpacity));
    setRootVarIfChanged(root, "--sc-panel-opacity", String(panelOpacity));
    setRootVarIfChanged(root, "--sc-main-wash", mainWash.toFixed(3));
    const hasAutoLite = root.getAttribute("data-shittim-glass-auto-lite") === "1";
    if (autoLiteGlass && !hasAutoLite) {
      root.setAttribute("data-shittim-glass-auto-lite", "1");
    } else if (!autoLiteGlass && hasAutoLite) {
      root.removeAttribute("data-shittim-glass-auto-lite");
    }
  }

  function syncRootTokens() {
    const root = document.documentElement;
    resetRootVarCacheIfCleared(root);
    const isDark = detectHostDark();
    const persona = isDark ? "plana" : "arona";
    const animMode = normalizeSidebarAnim(config.sidebarAnimation);

    setAttrIfChanged(root, "data-shittim-codex", "1");
    setAttrIfChanged(root, "data-shittim-persona", persona);
    setAttrIfChanged(root, "data-shittim-glass", config.glassLevel === "lite" ? "lite" : "standard");
    setAttrIfChanged(root, "data-shittim-sidebar-anim", animMode);
    setAttrIfChanged(root, "data-shittim-decor", config.showThemeDecorations === false ? "0" : "1");
    setAttrIfChanged(root, "data-shittim-fab", config.showFloatingButton === false ? "0" : "1");
    setAttrIfChanged(root, "data-shittim-bg-off", config.backgroundMode === "off" ? "1" : "0");

    syncOpacityVarsFast();
    refreshAnimSleepState();

    const newSessionBg = isDark ? ASSETS.newSessionNight : ASSETS.newSessionDay;
    if (newSessionBg) {
      setRootVarIfChanged(root, "--sc-new-session-bg", `url("${newSessionBg}")`);
    }

    const folderDecorKey = `${isDark ? "night" : "day"}:${config.showThemeDecorations === false ? "0" : "1"}`;
    if (root.dataset.scFolderAssetsKey !== folderDecorKey || rootVarCache["--sc-folder-closed-svg"] === undefined) {
      root.dataset.scFolderAssetsKey = folderDecorKey;
      setRootVarIfChanged(root, "--sc-folder-closed-svg", buildShittimFolderSvgUri(isDark, false));
      setRootVarIfChanged(root, "--sc-folder-open-svg", buildShittimFolderSvgUri(isDark, true));
      const useDecor = config.showThemeDecorations !== false;
      setRootVarIfChanged(root, "--sc-folder-lattice-idle", useDecor ? buildFolderLatticeSvgUri(isDark, false) : "none");
      setRootVarIfChanged(root, "--sc-folder-lattice-active", useDecor ? buildFolderLatticeSvgUri(isDark, true) : "none");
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
    if (img) {
      const alt = t("title");
      if (img.alt !== alt) img.alt = alt;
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
    const check = (s) => /^(new\s*(chat|thread|conversation)|新建(聊天|会话|对话|线程)|新(聊天|会话|对话)|(?:新しい|新規)(?:チャット|スレッド|会話))(?:\s|$|ctrl|alt|⌘|⇧|\+)/i.test(s);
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

      syncSidebarFolders(sb);
    });
  }

  function isProjectFolderOpen(container, headerRow) {
    const checkAttrs = (el) => {
      if (!el) return null;
      const ariaExp = el.getAttribute("aria-expanded");
      if (ariaExp === "true") return true;
      if (ariaExp === "false") return false;
      const dataState = (el.getAttribute("data-state") || "").toLowerCase();
      if (dataState === "open" || dataState === "expanded") return true;
      if (dataState === "closed" || dataState === "collapsed") return false;
      const dataExp = el.getAttribute("data-expanded") || el.getAttribute("data-open");
      if (dataExp === "true" || dataExp === "1") return true;
      if (dataExp === "false" || dataExp === "0") return false;
      return null;
    };
    const direct = checkAttrs(headerRow) ?? checkAttrs(container);
    if (direct !== null) return direct;
    const toggle = headerRow.querySelector("[aria-expanded], [data-state]");
    const fromToggle = checkAttrs(toggle);
    if (fromToggle !== null) return fromToggle;
    // Fallback: inspect whether container has a visible child list/conversation below the header.
    const cRect = container.getBoundingClientRect();
    const hRect = headerRow.getBoundingClientRect();
    if (container !== headerRow && cRect.height > hRect.height + 18) return true;
    const next = container.nextElementSibling;
    if (next instanceof HTMLElement && !next.hasAttribute("data-sidebar-project-expandable")) {
      if (next.getAttribute("role") === "region" || next.getAttribute("role") === "group" || next.querySelector("a, [data-sidebar-active-conversation]")) {
        const nr = next.getBoundingClientRect();
        if (nr.height > 12 && next.getAttribute("aria-hidden") !== "true" && !next.hidden) return true;
      }
    }
    return false;
  }

  function syncSidebarFolders(sb) {
    const activeRows = new Set();
    const activeIcons = new Set();
    const activeActions = new Set();
    const rowWrites = [];
    const expandables = sb.querySelectorAll("[data-sidebar-project-expandable]");

    // Phase 1 (Read): gather all layout geometry before mutating attributes to avoid per-folder reflows.
    expandables.forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      const nr = node.getBoundingClientRect();
      if (nr.width < 80 || nr.height < 20) return;

      // Pick the single header row (never wrap nested child conversations inside the slanted folder card).
      let row = node;
      const hasNestedConv = Boolean(node.querySelector('[data-sidebar-active-conversation="true"], [aria-current="page"]'));
      if (nr.height > 54 || hasNestedConv) {
        const candidate = node.querySelector(':scope > button, :scope > a, :scope > [role="button"], :scope > div');
        if (candidate instanceof HTMLElement) {
          const cr = candidate.getBoundingClientRect();
          if (cr.height >= 22 && cr.height <= 54) {
            row = candidate;
          }
        }
      }
      const rowRect = row.getBoundingClientRect();
      if (rowRect.width < 80 || rowRect.height < 20 || rowRect.height > 56) return;

      const isOpen = isProjectFolderOpen(node, row);
      activeRows.add(row);
      rowWrites.push({ row, openFlag: isOpen ? "1" : "0" });

      // Locate leading folder SVG icon (strictly on the left half, skipping trailing action buttons & tiny chevrons).
      const svgs = row.querySelectorAll("svg");
      for (const svg of svgs) {
        if (!(svg instanceof SVGElement)) continue;
        const sr = svg.getBoundingClientRect();
        if (sr.width < 12 || sr.height < 12 || sr.width > 28 || sr.height > 28) continue;
        if (sr.left > rowRect.left + rowRect.width * 0.5) continue;
        const cls = (svg.getAttribute("class") || "").toLowerCase();
        if (cls.includes("chevron") || cls.includes("caret")) continue;
        let iconHost = svg;
        const parent = svg.parentElement;
        if (
          parent instanceof HTMLElement &&
          parent !== row &&
          parent.children.length === 1 &&
          (parent.textContent || "").trim() === ""
        ) {
          const pr = parent.getBoundingClientRect();
          if (pr.width <= 30 && pr.height <= 30) iconHost = parent;
        }
        activeIcons.add(iconHost);
        break;
      }

      // Mark compact trailing action buttons (+ / ...) inside the folder row so hover keeps crisp framing.
      row.querySelectorAll('button, [role="button"]').forEach((btn) => {
        if (!(btn instanceof HTMLElement) || btn === row) return;
        const br = btn.getBoundingClientRect();
        if (br.width > 0 && br.width <= 32 && br.height <= 32 && br.left >= rowRect.left + rowRect.width * 0.55) {
          activeActions.add(btn);
        }
      });
    });

    // Phase 2 (Write): commit attribute mutations in a single batch.
    for (const item of rowWrites) {
      setAttrIfChanged(item.row, "data-sc-project-folder", "1");
      setAttrIfChanged(item.row, "data-sc-folder-open", item.openFlag);
    }
    activeIcons.forEach((iconHost) => setAttrIfChanged(iconHost, "data-sc-folder-icon", "1"));
    activeActions.forEach((btn) => setAttrIfChanged(btn, "data-sc-project-action", "1"));

    sb.querySelectorAll('[data-sc-project-folder="1"]').forEach((el) => {
      if (!activeRows.has(el)) {
        el.removeAttribute("data-sc-project-folder");
        el.removeAttribute("data-sc-folder-open");
      }
    });
    sb.querySelectorAll('[data-sc-folder-icon="1"]').forEach((el) => {
      if (!activeIcons.has(el)) el.removeAttribute("data-sc-folder-icon");
    });
    sb.querySelectorAll('[data-sc-project-action="1"]').forEach((el) => {
      if (!activeActions.has(el)) el.removeAttribute("data-sc-project-action");
    });
  }

  function clearHiddenCodexIcons() {
    document.querySelectorAll('[data-shittim-hidden-codex-icon="1"]').forEach((el) => {
      el.removeAttribute("data-shittim-hidden-codex-icon");
    });
  }

  function findOutermostComposerAnchor(card) {
    let cur = card;
    for (let depth = 0; depth < 8; depth += 1) {
      const parent = cur.parentElement;
      if (!parent || parent === document.body || parent.tagName === "MAIN") break;
      // Never climb past a container that already holds the home icon or heading above the composer.
      if (parent.querySelector('[data-testid="home-icon"], h1, h2, h3')) break;
      const ancestorHasRail = Boolean(
        parent.querySelector("[data-composer-rail], [data-composer-utility-rail]") ||
        parent.parentElement?.querySelector?.("[data-composer-rail], [data-composer-utility-rail]")
      );
      const isComposerWrapper =
        parent.matches('[data-composer-match-home-size], [class*="ComposerLayoutRoot"], [data-codex-composer-reference-drop-target], form, .contents') ||
        ancestorHasRail;
      if (isComposerWrapper) {
        cur = parent;
        continue;
      }
      break;
    }
    return cur;
  }

  function isCodexBrandIconNode(el) {
    if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return false;
    if ((el.textContent || "").trim() !== "") return false;
    if (el.classList && el.classList.contains("sc-home-hero")) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 18 || r.height < 18 || r.width > 110 || r.height > 110) return false;
    return el.tagName.toLowerCase() === "svg" || Boolean(el.querySelector("svg, img"));
  }

  function findHomeHeadingAndIcon(scopeRoot, composerAnchor) {
    // Primary verified anchor in Codex / ChatGPT Desktop: [data-testid="home-icon"] sits directly above the title.
    const directHomeIcon = scopeRoot.querySelector('[data-testid="home-icon"]');
    if (
      directHomeIcon instanceof HTMLElement &&
      !directHomeIcon.closest('.app-shell-left-panel, [role="dialog"], [role="menu"], [data-settings-panel], #shittim-codex-popover')
    ) {
      return {
        heading: directHomeIcon.nextElementSibling instanceof HTMLElement ? directHomeIcon.nextElementSibling : null,
        iconNode: directHomeIcon,
        insertTarget: directHomeIcon,
        placement: "home-icon"
      };
    }

    const composerTop = composerAnchor.getBoundingClientRect().top;
    const headings = Array.from(scopeRoot.querySelectorAll("h1, h2, h3"));
    let bestHeading = null;
    let bestDist = Infinity;

    for (const h of headings) {
      if (!(h instanceof HTMLElement)) continue;
      if (h.closest('.app-shell-left-panel, [role="dialog"], [role="menu"], [data-settings-panel], #shittim-codex-popover, header')) continue;
      const txt = (h.textContent || "").trim();
      if (!txt || txt.length > 60) continue;
      const hr = h.getBoundingClientRect();
      if (hr.height < 16 || hr.bottom > composerTop + 20) continue;
      const dist = composerTop - hr.bottom;
      if (dist >= -20 && dist < 320 && dist < bestDist) {
        bestDist = dist;
        bestHeading = h;
      }
    }

    if (!bestHeading) return null;

    // Identify the small icon block directly above the heading (e.g. Codex speech-bubble/terminal glyph).
    let iconNode = null;
    const prev = bestHeading.previousElementSibling;
    if (prev && isCodexBrandIconNode(prev)) {
      iconNode = prev;
    } else if (bestHeading.parentElement && bestHeading.parentElement !== scopeRoot) {
      const parentPrev = bestHeading.parentElement.previousElementSibling;
      if (parentPrev && isCodexBrandIconNode(parentPrev)) {
        iconNode = parentPrev;
      } else {
        for (const child of Array.from(bestHeading.parentElement.children)) {
          if (child === bestHeading) break;
          if (isCodexBrandIconNode(child)) {
            iconNode = child;
            break;
          }
        }
      }
    }
    return { heading: bestHeading, iconNode, insertTarget: null, placement: "heading" };
  }

  function syncHomeHero() {
    const existing = document.querySelectorAll(".sc-home-hero");
    const hasTurns = Boolean(document.querySelector('[data-turn-key], [data-conversation-role="assistant"], [data-chatgpt-assistant-response], [data-message-author-role]'));
    if (config.showThemeDecorations === false || hasTurns) {
      existing.forEach((el) => el.remove());
      clearHiddenCodexIcons();
      return;
    }

    const rawComposer = document.querySelector('[data-composer-match-home-size], [data-testid="chatgpt-work-home-page"] [class*="ComposerLayoutRoot"], main [class*="ComposerLayoutRoot"], main .composer-surface-chrome');
    if (!(rawComposer instanceof HTMLElement) || !rawComposer.parentElement) return;
    const composerAnchor = findOutermostComposerAnchor(rawComposer);
    const scopeRoot = rawComposer.closest('[data-testid="chatgpt-work-home-page"], main') || document.body;
    const headingInfo = findHomeHeadingAndIcon(scopeRoot, composerAnchor);

    // Hide native Codex icon above the heading so A.R.O.N.A / P.L.A.N.A cleanly replaces it above the title.
    const nextHiddenIcon = headingInfo && headingInfo.iconNode ? headingInfo.iconNode : null;
    document.querySelectorAll('[data-shittim-hidden-codex-icon="1"]').forEach((el) => {
      if (el !== nextHiddenIcon) el.removeAttribute("data-shittim-hidden-codex-icon");
    });
    if (nextHiddenIcon && nextHiddenIcon.getAttribute("data-shittim-hidden-codex-icon") !== "1") {
      nextHiddenIcon.setAttribute("data-shittim-hidden-codex-icon", "1");
    }

    // Place hero strictly ABOVE the home heading (never between the project rail and composer box).
    let insertBeforeEl = composerAnchor;
    let placement = "composer";
    if (headingInfo && headingInfo.insertTarget && headingInfo.insertTarget.parentElement) {
      insertBeforeEl = headingInfo.insertTarget;
      placement = headingInfo.placement || "home-icon";
    } else if (headingInfo && headingInfo.heading && headingInfo.heading.parentElement) {
      const h = headingInfo.heading;
      placement = headingInfo.placement || "heading";
      if (
        h.parentElement !== scopeRoot &&
        h.parentElement.contains(nextHiddenIcon) &&
        h.parentElement.parentElement &&
        !h.parentElement.contains(composerAnchor)
      ) {
        insertBeforeEl = h.parentElement;
      } else {
        insertBeforeEl = h;
      }
    }
    const targetParent = insertBeforeEl.parentElement;
    if (!targetParent) return;

    const persona = resolvePersona();
    let hero = existing[0] || null;
    if (existing.length > 1) {
      for (let i = 1; i < existing.length; i += 1) existing[i].remove();
    }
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
    }
    if (hero.getAttribute("data-sc-hero-placement") !== placement) {
      hero.setAttribute("data-sc-hero-placement", placement);
    }
    if (hero.parentElement !== targetParent || hero.nextElementSibling !== insertBeforeEl) {
      targetParent.insertBefore(hero, insertBeforeEl);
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
    const stackedWrappers = new Set();
    // Only tag a fallback project bar when it is neither inside nor wrapping a native data-composer-rail.
    composerCards.forEach((card) => {
      // Elevate the composer wrapper sitting beside a native/fallback rail so the rail NEVER overlaps on top of the composer.
      let stackNode = card;
      for (let d = 0; d < 4; d += 1) {
        const parent = stackNode.parentElement;
        if (!parent || parent === document.body || parent.tagName === "MAIN") break;
        const sibRail = Array.from(parent.children).find(
          (ch) =>
            ch !== stackNode &&
            ch instanceof HTMLElement &&
            (ch.matches("[data-composer-rail], [data-sc-project-bar='1']") ||
              Boolean(ch.querySelector("[data-composer-rail], [data-composer-utility-rail]")))
        );
        if (sibRail) {
          stackedWrappers.add(stackNode);
          if (stackNode.getAttribute("data-sc-composer-stack") !== "top") {
            stackNode.setAttribute("data-sc-composer-stack", "top");
          }
          break;
        }
        stackNode = parent;
      }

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
          stackedWrappers.add(container === sib.parentElement ? card : container);
          const elevTarget = sib === container.nextElementSibling ? container : card;
          if (elevTarget.getAttribute("data-sc-composer-stack") !== "top") {
            elevTarget.setAttribute("data-sc-composer-stack", "top");
            stackedWrappers.add(elevTarget);
          }
        }
      });
    });

    document.querySelectorAll('[data-sc-composer-stack="top"]').forEach((el) => {
      if (!stackedWrappers.has(el)) el.removeAttribute("data-sc-composer-stack");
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

  const THINKING_LABEL_RE = /(?:^|\s)(?:用时|已思考|思考了|思考过程|已工作|工作了|已运行|步骤|思考時間|思考中|推論|作業時間|Thought\s+for|Worked\s+for|Thinking|Reasoning|Worked)/i;
  const DURATION_TOKEN_RE = /\d+\s*(?:秒|分钟|分|小时|時間|(?:ms|s|m)\b)/i;

  function isThinkingOrActivitySibling(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el.classList.contains("sc-turn-header")) return false;
    if (el.matches('[data-conversation-role="user"], [data-message-author-role="user"], [data-final-response], [data-chatgpt-assistant-response], [data-turn-key]')) {
      return false;
    }
    if (el.querySelector('[data-conversation-role="user"], [data-message-author-role="user"], [data-final-response], [data-chatgpt-assistant-response]')) {
      return false;
    }
    const testId = (el.getAttribute("data-testid") || "").toLowerCase();
    if (testId.includes("thought") || testId.includes("reason") || testId.includes("work") || testId.includes("activity") || testId.includes("duration") || testId.includes("thinking")) {
      return true;
    }
    if (el.querySelector('[data-testid*="thought"], [data-testid*="reason"], [data-testid*="activity"], [data-testid*="thinking"], [data-testid*="duration"]')) {
      return true;
    }
    const trigger = el.matches('button, [role="button"], summary')
      ? el
      : el.querySelector('button, [role="button"], summary');
    const sampleEl = trigger || el;
    const text = (sampleEl.textContent || "").replace(/\s+/g, " ").trim();
    if (text && text.length <= 72 && (THINKING_LABEL_RE.test(text) || (trigger && DURATION_TOKEN_RE.test(text)))) {
      return true;
    }
    return false;
  }

  function resolveAvatarMountAnchor(node) {
    const USER_SEL = '[data-conversation-role="user"], [data-message-author-role="user"]';
    const turnRoot = node.closest("[data-turn-key]");

    if (turnRoot instanceof HTMLElement) {
      const userBlock = turnRoot.querySelector(USER_SEL);

      // Step 1: Climb from the final response up to the highest assistant-only wrapper strictly inside turnRoot
      // (never crossing into a wrapper that also contains the user bubble or multiple assistant final responses).
      let assistantRoot = node;
      while (assistantRoot.parentElement && assistantRoot.parentElement !== turnRoot) {
        const parent = assistantRoot.parentElement;
        if (parent === document.body || parent.tagName === "MAIN") break;
        if (userBlock && parent.contains(userBlock)) break;
        if (parent.querySelectorAll('[data-final-response], [data-chatgpt-assistant-response]').length > 1) break;
        assistantRoot = parent;
      }

      // Step 2: Check whether assistantRoot's parent has earlier assistant siblings (e.g. "用时 18秒 v",
      // commentary, web search tool rows) strictly AFTER the user bubble and BEFORE assistantRoot.
      const container = assistantRoot.parentElement;
      if (container instanceof HTMLElement) {
        let userTopChild = null;
        if (userBlock && container.contains(userBlock)) {
          userTopChild = userBlock;
          while (userTopChild.parentElement && userTopChild.parentElement !== container) {
            userTopChild = userTopChild.parentElement;
          }
        }

        const siblings = Array.from(container.children).filter((ch) => ch instanceof HTMLElement);
        const startIdx = userTopChild ? siblings.indexOf(userTopChild) + 1 : 0;
        const endIdx = siblings.indexOf(assistantRoot);
        if (startIdx >= 0 && endIdx > startIdx) {
          for (let i = startIdx; i < endIdx; i += 1) {
            const sib = siblings[i];
            if (sib.classList.contains("sc-turn-header")) continue;
            if (sib.matches("script, style")) continue;
            if (sib.matches(USER_SEL) || sib.querySelector(USER_SEL)) continue;
            // First non-user assistant child after the user bubble (holds "用时 XX 秒" / thinking / tools).
            return { parent: container, beforeNode: sib };
          }
        }
      }

      // Otherwise assistantRoot itself already wraps the thinking/tools + final response (or has no prior steps).
      return { parent: assistantRoot, beforeNode: assistantRoot.firstElementChild || null };
    }

    // Fallback when [data-turn-key] is absent: climb up to 6 assistant-only levels checking thinking siblings.
    let bestBeforeNode = null;
    let cur = node;
    for (let depth = 0; depth < 6 && cur; depth += 1) {
      if (cur === document.body || cur.tagName === "MAIN" || cur.matches('.thread-scroll-container, [role="dialog"], [role="menu"]')) {
        break;
      }
      if (cur.querySelector(USER_SEL)) break;
      if (cur.querySelectorAll('[data-final-response], [data-chatgpt-assistant-response]').length > 1) break;

      let cursor = cur.previousElementSibling;
      let scanned = 0;
      let earliestHere = null;
      while (cursor && scanned < 6) {
        if (cursor.classList.contains("sc-turn-header")) {
          cursor = cursor.previousElementSibling;
          continue;
        }
        if (isThinkingOrActivitySibling(cursor)) {
          earliestHere = cursor;
          cursor = cursor.previousElementSibling;
          scanned += 1;
          continue;
        }
        break;
      }
      if (earliestHere) {
        bestBeforeNode = earliestHere;
      }
      cur = cur.parentElement;
    }

    if (bestBeforeNode && bestBeforeNode.parentElement) {
      return { parent: bestBeforeNode.parentElement, beforeNode: bestBeforeNode };
    }
    return { parent: node, beforeNode: node.firstElementChild || null };
  }

  const turnHeaderRefs = new WeakMap();

  function syncMessageAvatars() {
    if (config.showMessageAvatars === false) {
      document.querySelectorAll(".sc-turn-header").forEach((el) => el.remove());
      return;
    }
    const persona = resolvePersona();
    const avatarSrc = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
    const displayName = persona === "plana" ? t("planaName") : t("aronaName");
    const activeModel = readCurrentModelBadgeLabel();

    // Single pre-order querySelectorAll allows O(N) outermost-only deduplication via lastKept.contains().
    const rawCandidates = document.querySelectorAll(
      '[data-conversation-role="assistant"], [data-chatgpt-assistant-response], [data-message-author-role="assistant"], [data-final-response]'
    );

    const targets = [];
    let lastKept = null;
    for (const el of rawCandidates) {
      if (!(el instanceof HTMLElement)) continue;
      if (lastKept && lastKept.contains(el)) continue;
      if (el.closest('[role="dialog"], [role="menu"], #shittim-codex-popover, [data-conversation-role="user"], [data-message-author-role="user"]')) continue;
      // Never mount on a wrapper that also contains a user message bubble.
      if (el.querySelector('[data-conversation-role="user"], [data-message-author-role="user"]')) continue;
      targets.push(el);
      lastKept = el;
    }

    const validHeaders = new Set();

    targets.forEach((node) => {
      const mount = resolveAvatarMountAnchor(node);
      let ref = turnHeaderRefs.get(node);
      let header = ref && ref.header;
      if (!header || !header.isConnected) {
        // Reuse an adjacent existing header if already present right before beforeNode or as first child.
        const candidatePrev = mount.beforeNode ? mount.beforeNode.previousElementSibling : null;
        if (candidatePrev && candidatePrev.classList.contains("sc-turn-header") && !validHeaders.has(candidatePrev)) {
          header = candidatePrev;
        } else {
          const direct = mount.parent.querySelector(":scope > .sc-turn-header");
          if (direct && !validHeaders.has(direct)) {
            header = direct;
          } else {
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
          }
        }
        ref = {
          header,
          img: header.querySelector(".sc-turn-avatar-img"),
          nameEl: header.querySelector(".sc-turn-name"),
          modelEl: header.querySelector(".sc-turn-model")
        };
        turnHeaderRefs.set(node, ref);
      }
      if (mount.beforeNode && mount.beforeNode !== header) {
        if (header.parentElement !== mount.parent || header.nextElementSibling !== mount.beforeNode) {
          mount.parent.insertBefore(header, mount.beforeNode);
        }
      } else if (header.parentElement !== mount.parent || mount.parent.firstElementChild !== header) {
        mount.parent.prepend(header);
      }
      validHeaders.add(header);

      if (!turnModelCache.has(node)) {
        turnModelCache.set(node, activeModel);
      }
      const rememberedModel = turnModelCache.get(node) || activeModel;
      const { img, nameEl, modelEl } = ref;
      if (img && img.dataset.scPersona !== persona) {
        img.dataset.scPersona = persona;
        img.src = avatarSrc;
      }
      if (nameEl && nameEl.textContent !== displayName) nameEl.textContent = displayName;
      if (modelEl && modelEl.textContent !== rememberedModel) modelEl.textContent = rememberedModel;
    });

    // Remove any orphaned or misplaced headers.
    document.querySelectorAll(".sc-turn-header").forEach((hdr) => {
      if (!validHeaders.has(hdr)) {
        hdr.remove();
      }
    });
  }

  function syncMainShellVeil() {
    const root = document.documentElement;
    const inSettings = Boolean(
      (window.location && typeof window.location.pathname === "string" && window.location.pathname.includes("/settings")) ||
      document.querySelector('[data-settings-panel], [data-settings-nav-scroll-container], [data-settings-standard-rows]')
    );
    if (inSettings) {
      if (root.getAttribute("data-shittim-in-settings") !== "1") root.setAttribute("data-shittim-in-settings", "1");
    } else if (root.hasAttribute("data-shittim-in-settings")) {
      root.removeAttribute("data-shittim-in-settings");
    }

    // Clear rogue opaque/semi-opaque full-pane wrappers introduced in Codex 26.1218 so only [data-app-shell-main-surface] controls --sc-main-wash.
    const cleared = new Set();
    const mainSurface = document.querySelector("[data-app-shell-main-surface]");
    const seedNodes = [
      document.querySelector(".thread-scroll-container"),
      document.querySelector('[class*="scrollContainer-"]'),
      document.querySelector('[data-app-shell-main-pane] > main'),
      mainSurface
    ].filter((el) => el instanceof HTMLElement);

    const minW = Math.max(360, window.innerWidth * 0.42);
    const minH = Math.max(240, window.innerHeight * 0.42);
    const shouldSkipClear = (el) =>
      el === mainSurface ||
      el === document.body ||
      el === document.documentElement ||
      el.id === "root" ||
      el.matches('.app-shell-left-panel, #shittim-codex-popover, [role="dialog"], [data-settings-panel], [data-sc-doodle-host="1"], [data-sc-code-card="1"], [class*="CodeSurface-"], [data-final-response], [data-chatgpt-assistant-response], [data-conversation-role="assistant"], [data-turn-key]');

    seedNodes.forEach((seed) => {
      let cur = seed;
      for (let d = 0; d < 8 && cur instanceof HTMLElement; d += 1) {
        if (!shouldSkipClear(cur)) {
          const r = cur.getBoundingClientRect();
          if (r.width >= minW && r.height >= minH) {
            const alreadyCleared = cur.getAttribute("data-sc-shell-clear") === "1";
            const cs = alreadyCleared ? null : getComputedStyle(cur);
            const hasBg = alreadyCleared || Boolean(
              cs && (
                (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") ||
                (cs.backgroundImage && cs.backgroundImage !== "none")
              )
            );
            if (hasBg) {
              cleared.add(cur);
              if (!alreadyCleared) {
                cur.setAttribute("data-sc-shell-clear", "1");
              }
            }
          }
        }
        cur = cur.parentElement;
      }
    });

    document.querySelectorAll('[data-sc-shell-clear="1"]').forEach((el) => {
      if (!cleared.has(el)) el.removeAttribute("data-sc-shell-clear");
    });
  }

  function syncCodeBlocks() {
    const scopeSel = '.thread-scroll-container, [class*="scrollContainer-"], [data-final-response], [data-conversation-role="assistant"], [data-chatgpt-assistant-response], [data-turn-key]';
    const rawPreNodes = document.querySelectorAll(
      `${scopeSel} [class*="CodeSurface-"], ${scopeSel} [data-code-block-source], ${scopeSel} pre, ${scopeSel} [data-code-block], ${scopeSel} .cm-editor`
    );
    const taggedCards = new Set();
    const taggedHeaders = new Set();
    const taggedBodies = new Set();
    const taggedOuters = new Set();

    const isExcluded = (el) =>
      Boolean(
        el.closest(
          '#shittim-codex-popover, [data-settings-panel], .app-shell-left-panel, [data-diff-view], [data-terminal], .xterm, .monaco-editor, [data-app-shell-trailing-sidebar]'
        )
      );

    const mark = (el, attr, set) => {
      set.add(el);
      if (el.getAttribute(attr) !== "1") el.setAttribute(attr, "1");
    };

    const PROSE_OR_TURN_SEL = 'p, .sc-turn-header, .turn-action-controls, [class*="MarkdownRoot-"], ul, ol, table, blockquote, h1, h2, h3, h4, [data-final-response], [data-conversation-role]';

    rawPreNodes.forEach((node) => {
      if (!(node instanceof HTMLElement) || isExcluded(node)) return;

      // Pattern 0 (Codex 26.1218): .CodeSurface-* wraps .StickyActionBar-* ("</> 纯文本") + [data-code-block-source] > pre.
      const codeSurface = node.matches('[class*="CodeSurface-"]') ? node : node.closest('[class*="CodeSurface-"]');
      if (codeSurface instanceof HTMLElement && !isExcluded(codeSurface)) {
        mark(codeSurface, "data-sc-code-card", taggedCards);
        const bar = codeSurface.querySelector(':scope > [class*="StickyActionBar-"]');
        if (bar instanceof HTMLElement && !bar.matches("[data-code-block-source]") && !bar.querySelector("pre")) {
          mark(bar, "data-sc-code-header", taggedHeaders);
        }
        const src = codeSurface.querySelector("[data-code-block-source]");
        if (src instanceof HTMLElement) {
          mark(src, "data-sc-code-body", taggedBodies);
        }
        return;
      }

      // Pattern A: ChatGPT react-markdown wraps the entire code card INSIDE <pre> (pre > div > [header, sticky, code-body]).
      if (node.tagName === "PRE") {
        const directDiv = Array.from(node.children).find((ch) => ch instanceof HTMLElement && ch.tagName === "DIV");
        if (directDiv && directDiv.querySelector("code") && !directDiv.querySelector(PROSE_OR_TURN_SEL)) {
          mark(directDiv, "data-sc-code-card", taggedCards);
          mark(node, "data-sc-code-outer", taggedOuters);
          const kids = Array.from(directDiv.children).filter((ch) => ch instanceof HTMLElement);
          kids.forEach((child, idx) => {
            if (child.querySelector("code")) {
              mark(child, "data-sc-code-body", taggedBodies);
            } else if (idx === 0) {
              mark(child, "data-sc-code-header", taggedHeaders);
            }
          });
          return;
        }
      }

      // Pattern B (Strict fallback): ONLY climb to an immediate pure code-card wrapper (NEVER into an assistant message/markdown container).
      let card = node;
      let headerEl = null;
      let bodyEl = null;
      let cur = node.parentElement;
      for (let depth = 0; depth < 2 && cur; depth += 1) {
        if (cur === document.body || cur.tagName === "MAIN") break;
        if (cur.matches('[data-final-response], [data-conversation-role], [data-chatgpt-assistant-response], [data-turn-key], .thread-scroll-container, [class*="MarkdownRoot-"]')) {
          break;
        }
        // Strict guard: never tag any container holding prose paragraphs, lists, tables, turn headers, or reply action bars.
        if (cur.querySelector(PROSE_OR_TURN_SEL)) break;
        if (cur.querySelectorAll("pre").length > 1) break;
        const kids = Array.from(cur.children).filter((ch) => ch instanceof HTMLElement);
        if (kids.length >= 2 && kids.length <= 3) {
          const first = kids[0];
          const bodyChild = kids.find((ch) => ch === node || ch.contains(node));
          // Header MUST be the first child above the code body (never a bottom action bar!).
          if (bodyChild && first !== bodyChild && !first.contains(node) && (first.textContent || "").trim().length <= 40) {
            card = cur;
            headerEl = first;
            bodyEl = bodyChild;
            break;
          }
        }
        if (kids.length === 1) {
          cur = cur.parentElement;
          continue;
        }
        break;
      }

      mark(card, "data-sc-code-card", taggedCards);
      if (headerEl) mark(headerEl, "data-sc-code-header", taggedHeaders);
      if (bodyEl) mark(bodyEl, "data-sc-code-body", taggedBodies);
    });

    document.querySelectorAll('[data-sc-code-card="1"]').forEach((el) => {
      if (!taggedCards.has(el)) el.removeAttribute("data-sc-code-card");
    });
    document.querySelectorAll('[data-sc-code-header="1"]').forEach((el) => {
      if (!taggedHeaders.has(el)) el.removeAttribute("data-sc-code-header");
    });
    document.querySelectorAll('[data-sc-code-body="1"]').forEach((el) => {
      if (!taggedBodies.has(el)) el.removeAttribute("data-sc-code-body");
    });
    document.querySelectorAll('[data-sc-code-outer="1"]').forEach((el) => {
      if (!taggedOuters.has(el)) el.removeAttribute("data-sc-code-outer");
    });
  }

  function hashString(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i += 1) {
      h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function resolveFloatingPopups() {
    const baseSelector = [
      '[role="menu"]',
      '[role="listbox"]',
      '[role="dialog"]',
      '[role="alertdialog"]',
      ":popover-open",
      "[data-popup]",
      "[data-menu-popup]",
      "[data-floating-ui-floating]",
      "[data-radix-menu-content]",
      "[data-radix-popover-content]",
      "[data-radix-popper-content-wrapper] > *",
      '[data-slot="popover-content"]',
      '[data-slot="dropdown-menu-content"]',
      '[data-slot="dropdown-menu-sub-content"]',
      '[data-slot="menu-popup"]',
      "[data-popover-content]",
      "[data-menu-content]",
      "[data-floating-ui-portal] [data-side]",
      "[data-base-ui-portal] [data-side]",
      "[data-base-ui-portal] [data-open]",
      '[class*="suggestionMenu-"]',
      '[class*="compactSuggestionMenu-"]',
      ".composer-home-top-menu",
      '[class*="MenuList-"]',
      "[data-side][data-align]"
    ].join(", ");

    const raw = new Set(document.querySelectorAll(baseSelector));
    const explicitSet = new Set(raw);

    // Catch portal-rendered "+" menus & submenus that omit standard ARIA/data-slot attributes.
    if (document.body) {
      for (const child of Array.from(document.body.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (
          child.id === "root" ||
          child.id.startsWith("shittim-codex-") ||
          child.matches("script, style, link, [data-settings-panel], [role='tooltip']")
        ) {
          continue;
        }
        const portalCandidates = [child, ...Array.from(child.querySelectorAll("div, section"))].slice(0, 28);
        for (const el of portalCandidates) {
          if (!(el instanceof HTMLElement) || raw.has(el) || el.childElementCount === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.position !== "fixed" && cs.position !== "absolute") continue;
          const r = el.getBoundingClientRect();
          if (r.width < 120 || r.width > 640 || r.height < 44 || r.height > window.innerHeight * 0.88) continue;
          const itemCount = el.querySelectorAll('[role="menuitem"], [role="option"], button, a').length;
          if (itemCount >= 2 && el.querySelector("svg, img")) {
            raw.add(el);
            explicitSet.add(el);
          }
        }
      }
    }

    // Catch composer-anchored & in-#root floating "+" popups/submenus that omit standard ARIA/data-slot attributes.
    const rootScoped = document.querySelectorAll('#root [data-state="open"], #root [data-open], #root :popover-open, [data-codex-composer-reference-drop-target] *, [class*="ComposerLayoutRoot"] ~ div');
    for (const el of rootScoped) {
      if (!(el instanceof HTMLElement) || raw.has(el) || el.childElementCount === 0) continue;
      if (el.closest('#shittim-codex-popover, [data-settings-panel], .app-shell-left-panel, [role="tooltip"], [data-turn-key], [data-final-response], [data-conversation-role="assistant"], .sc-composer-doodles, [contenteditable="true"]')) continue;
      if (el.matches('[data-sc-doodle-host="1"], [data-composer-rail], [data-sc-project-bar="1"], [class*="scrollContainer-"], .thread-scroll-container, [data-app-shell-main-surface], [data-app-shell-main-pane], button, a, svg, img')) continue;
      if (el.querySelector('textarea, [contenteditable="true"], [data-sc-doodle-host="1"], [data-turn-key], [data-final-response]')) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "absolute") continue;
      const isOpenPopup = el.matches(':popover-open, [data-state="open"], [data-open], [data-popup]');
      if (!isOpenPopup && (cs.backgroundColor === "rgba(0, 0, 0, 0)" || cs.backgroundColor === "transparent") && cs.backgroundImage === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.width > 900 || r.height < 44 || r.height > window.innerHeight * 0.88) continue;
      const itemCount = el.querySelectorAll('[role="menuitem"], [role="option"], button, a, [role="button"]').length;
      if (itemCount >= 2 && el.querySelector("svg, img")) {
        raw.add(el);
        explicitSet.add(el);
      }
    }

    const filtered = [];
    raw.forEach((el) => {
      if (!(el instanceof HTMLElement)) return;
      if (el.closest('#shittim-codex-popover, [data-settings-panel], .monaco-editor, .cm-editor, .xterm, [role="tooltip"], .app-shell-left-panel')) return;
      if (el.matches('[class*="scrollContainer-"], .thread-scroll-container, [data-app-shell-main-surface], [data-app-shell-main-pane], [data-turn-key], [data-final-response]')) return;
      if (el.querySelector('[data-turn-key], [data-final-response], [class*="scrollContainer-"]')) return;
      if (!explicitSet.has(el) && el.closest("main")) return;
      const closed = el.hidden || el.getAttribute("aria-hidden") === "true" || el.getAttribute("data-state") === "closed";
      if (closed) return;
      const r = el.getBoundingClientRect();
      if (r.width < 110 || r.height < 40 || (r.width > window.innerWidth * 0.86 && r.height > window.innerHeight * 0.86)) return;
      filtered.push({ el, r });
    });

    // Keep distinct sibling submenus, but skip outer wrapper shells that tightly hug a single themed inner menu card.
    return filtered
      .filter(({ el, r }) => !filtered.some((other) => other.el !== el && el.contains(other.el) && Math.abs(other.r.width - r.width) < 16 && Math.abs(other.r.height - r.height) < 16))
      .map(({ el }) => el);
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
    const activePopups = new Set(resolveFloatingPopups());

    // Always tag active floating popovers/submenus so Shittim glass CSS covers them even if stickers are toggled off.
    document.querySelectorAll('[data-sc-popup-surface="1"]').forEach((el) => {
      if (!activePopups.has(el)) el.removeAttribute("data-sc-popup-surface");
    });
    activePopups.forEach((el) => {
      if (el.getAttribute("data-sc-popup-surface") !== "1") {
        el.setAttribute("data-sc-popup-surface", "1");
      }
    });

    if (config.showMenuDecorations === false) {
      clearMenuStickers();
      return;
    }

    document.querySelectorAll('[data-sc-crayon-host="1"]').forEach((el) => {
      if (!activePopups.has(el)) {
        el.querySelector(":scope > .sc-menu-crayon-layer")?.remove();
        el.removeAttribute("data-sc-crayon-host");
        if (el.getAttribute("data-sc-crayon-rel") === "1") {
          el.style.removeProperty("position");
          el.removeAttribute("data-sc-crayon-rel");
        }
      }
    });

    activePopups.forEach((el) => {
      if (el.getAttribute("data-sc-crayon-host") === "1" && el.querySelector(":scope > .sc-menu-crayon-layer")) {
        return;
      }
      if (getComputedStyle(el).position === "static") {
        el.style.position = "relative";
        el.setAttribute("data-sc-crayon-rel", "1");
      }
      el.setAttribute("data-sc-crayon-host", "1");

      const r = el.getBoundingClientRect();
      const role = el.getAttribute("role") || el.getAttribute("data-slot") || "menu";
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
      if (saveDebounceTimer) {
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = 0;
      }
      pendingAction = { type: "save", patch: Object.assign({}, (pendingAction && pendingAction.patch) || {}, patch) };
    }

    const keys = patch && typeof patch === "object" ? Object.keys(patch) : [];
    const isOpacityOnly = keys.length > 0 && keys.every((k) => OPACITY_FAST_KEYS.has(k));
    const isFxOnly = keys.length > 0 && keys.every((k) => FX_ONLY_KEYS.has(k));
    try {
      if (isOpacityOnly) {
        syncOpacityVarsFast();
      } else if (isFxOnly) {
        syncCursorFx();
      } else {
        if (keys.includes("sidebarAnimation")) {
          animUserIdle = false;
        }
        applyAll(true);
      }
    } finally {
      if (rerenderPanel && panelOpen) renderPanelBody();
    }
  }

  function queueConfigReset() {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = 0;
    }
    config = Object.assign({}, RUNTIME_DEFAULTS);
    animUserIdle = false;
    pendingAction = { type: "reset" };
    try {
      applyAll(true);
    } finally {
      if (panelOpen) renderPanelBody();
    }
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
    if (OPACITY_FAST_KEYS.has(key)) {
      input.addEventListener("pointerdown", () => setSliderDragging(true));
      input.addEventListener("blur", () => setSliderDragging(false));
    }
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

  function createWarnTriangleSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "sc-warn-ico");
    const tri = document.createElementNS(ns, "path");
    tri.setAttribute("d", "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z");
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "12");
    line.setAttribute("y1", "9");
    line.setAttribute("x2", "12");
    line.setAttribute("y2", "13.5");
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", "12");
    dot.setAttribute("cy", "17");
    dot.setAttribute("r", "1");
    dot.setAttribute("fill", "currentColor");
    dot.setAttribute("stroke", "none");
    svg.append(tri, line, dot);
    return svg;
  }

  function makePerfBlock() {
    const mode = normalizeSidebarAnim(config.sidebarAnimation);
    const block = document.createElement("div");
    block.className = "sc-perf-block";

    const head = document.createElement("div");
    head.className = "sc-perf-head";
    const title = document.createElement("span");
    title.className = "sc-perf-title";
    title.textContent = t("sidebarAnim");
    const hint = document.createElement("span");
    hint.className = "sc-perf-hint";
    const hintKeyMap = {
      off: "animHintOff",
      lite: "animHintLite",
      smart: "animHintSmart",
      full: "animHintFull",
      unleashed: "animHintUnleashed"
    };
    if (mode === "unleashed") {
      hint.setAttribute("data-warn", "1");
      hint.appendChild(createWarnTriangleSvg());
      const span = document.createElement("span");
      span.textContent = t(hintKeyMap[mode]);
      hint.appendChild(span);
    } else {
      hint.textContent = t(hintKeyMap[mode] || "animHintSmart");
    }
    head.append(title, hint);

    const grid = document.createElement("div");
    grid.className = "sc-perf-grid";
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", t("sidebarAnim"));

    const standardTiers = [
      { value: "off", label: t("animOff") },
      { value: "lite", label: t("animLite") },
      { value: "smart", label: t("animSmart") },
      { value: "full", label: t("animFull") }
    ];
    for (const opt of standardTiers) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sc-perf-btn";
      btn.textContent = opt.label;
      btn.setAttribute("data-tier", opt.value);
      btn.setAttribute("data-active", mode === opt.value ? "1" : "0");
      btn.setAttribute("aria-pressed", mode === opt.value ? "true" : "false");
      btn.addEventListener("click", () => queueConfigPatch({ sidebarAnimation: opt.value }));
      grid.appendChild(btn);
    }

    const unleashedBtn = document.createElement("button");
    unleashedBtn.type = "button";
    unleashedBtn.className = "sc-perf-unleashed";
    unleashedBtn.setAttribute("data-tier", "unleashed");
    unleashedBtn.setAttribute("data-active", mode === "unleashed" ? "1" : "0");
    unleashedBtn.setAttribute("aria-pressed", mode === "unleashed" ? "true" : "false");
    unleashedBtn.appendChild(createWarnTriangleSvg());
    const unleashedLabel = document.createElement("span");
    unleashedLabel.textContent = t("animUnleashed");
    unleashedBtn.appendChild(unleashedLabel);
    unleashedBtn.addEventListener("click", () => queueConfigPatch({ sidebarAnimation: "unleashed" }));
    grid.appendChild(unleashedBtn);

    block.append(head, grid);
    return block;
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
    setSliderDragging(false);
    const pop = ensurePopoverDom();
    const persona = resolvePersona();
    pop.setAttribute("aria-label", t("fabTitle"));
    const avatar = pop.querySelector(".sc-panel-avatar");
    if (avatar) {
      avatar.src = persona === "plana" ? (ASSETS.avatarPlana || "") : (ASSETS.avatarArona || "");
      avatar.alt = t("title");
    }
    pop.querySelector(".sc-panel-title").textContent = t("title");
    pop.querySelector(".sc-panel-subtitle").textContent = t("subtitle");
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
      makeRangeRow(t("panelOpacity"), "uiPanelOpacity", 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`),
      makeRangeRow(t("washOpacity"), "mainWashOpacity", 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`),
      makeSegmentRow(t("glassLevel"), "glassLevel", [
        { value: "standard", label: t("glassStd") },
        { value: "lite", label: t("glassLite") }
      ]),
      makePerfBlock()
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
    setSliderDragging(false);
    const pop = document.getElementById(POPOVER_ID);
    if (pop) pop.setAttribute("data-open", "0");
    ensureFloatingFab();
  }

  const STREAMING_LEAF_TAGS = new Set([
    "P", "SPAN", "STRONG", "EM", "B", "I", "U", "S", "CODE",
    "LI", "UL", "OL", "BR", "A", "HR", "BLOCKQUOTE", "TABLE", "THEAD",
    "TBODY", "TR", "TD", "TH", "H1", "H2", "H3", "H4", "H5", "H6"
  ]);
  const NON_STREAMING_OVERLAY_SEL =
    '[role="menu"], [role="dialog"], [role="listbox"], [role="alertdialog"], :popover-open, [data-popup], [data-menu-popup], [data-state="open"], [data-composer-rail], [data-composer-utility-rail]';

  function isStreamingTextOnlyMutation(m) {
    if (m.type === "characterData") return true;
    const targetEl = m.target instanceof Element ? m.target : m.target && m.target.parentElement;
    if (!targetEl) return false;

    // Fast-skip pure text/line edits strictly inside the contenteditable editor (never broad [data-composer-body]).
    const editable = targetEl.closest('[contenteditable="true"]');
    if (editable && editable.closest('[data-sc-doodle-host="1"]')) {
      const isEditableLeaf = (node) => {
        if (node.nodeType === 3 || node.nodeType !== 1) return true;
        if (node.matches(NON_STREAMING_OVERLAY_SEL) || (node.querySelector && node.querySelector(NON_STREAMING_OVERLAY_SEL))) {
          return false;
        }
        return STREAMING_LEAF_TAGS.has(node.tagName) || node.tagName === "DIV";
      };
      for (const n of m.addedNodes) {
        if (!isEditableLeaf(n)) return false;
      }
      for (const n of m.removedNodes) {
        if (!isEditableLeaf(n)) return false;
      }
      return true;
    }

    // Fast-skip syntax-token / CodeMirror line streaming inside an already-tagged real code block
    // (explicitly exclude scroll/turn wrappers that may also carry data-sc-code-card).
    const codeBody = targetEl.closest('[data-sc-code-body="1"], [data-code-block-source], [class*="CodeSurface-"], pre, .cm-editor');
    const codeCard = codeBody && (codeBody.matches('[data-sc-code-card="1"]') ? codeBody : codeBody.closest('[data-sc-code-card="1"]'));
    if (codeCard && !codeCard.matches('.thread-scroll-container, [class*="scrollContainer-"], [data-final-response], [data-conversation-role], [data-chatgpt-assistant-response], [data-turn-key]')) {
      const isCodeLeaf = (node) => {
        if (node.nodeType === 3 || node.nodeType !== 1) return true;
        if (
          node.tagName === "PRE" ||
          node.matches('[class*="CodeSurface-"], [data-code-block], [data-code-block-source], ' + NON_STREAMING_OVERLAY_SEL) ||
          (node.querySelector && node.querySelector('pre, [class*="CodeSurface-"], [data-code-block], ' + NON_STREAMING_OVERLAY_SEL))
        ) {
          return false;
        }
        return STREAMING_LEAF_TAGS.has(node.tagName) || (node.tagName === "DIV" && node.classList.contains("cm-line"));
      };
      for (const n of m.addedNodes) {
        if (!isCodeLeaf(n)) return false;
      }
      for (const n of m.removedNodes) {
        if (!isCodeLeaf(n)) return false;
      }
      return true;
    }

    const turn = targetEl.closest('[data-conversation-role="assistant"], [data-chatgpt-assistant-response], [data-final-response]');
    if (!turn) return false;
    if (config.showMessageAvatars !== false) {
      let hasHeader = false;
      for (let cur = turn; cur instanceof HTMLElement; cur = cur.parentElement) {
        const ref = turnHeaderRefs.get(cur);
        if (ref && ref.header && ref.header.isConnected) {
          hasHeader = true;
          break;
        }
        if (cur.matches("[data-turn-key]")) {
          if (cur.querySelector(":scope > .sc-turn-header")) hasHeader = true;
          break;
        }
        if (cur === document.body || cur.tagName === "MAIN") break;
      }
      if (!hasHeader) {
        hasHeader = Boolean(
          turn.querySelector(".sc-turn-header") ||
          (turn.parentElement && turn.parentElement.querySelector(":scope > .sc-turn-header"))
        );
      }
      if (!hasHeader) return false;
    }
    const isLeafNode = (node) => {
      if (node.nodeType === 3) return true; // Text node
      if (node.nodeType !== 1) return true;
      const el = node;
      if (
        el.tagName === "PRE" ||
        el.matches('[class*="CodeSurface-"], [data-code-block], .cm-editor, [data-conversation-role], [data-composer-body], ' + NON_STREAMING_OVERLAY_SEL)
      ) {
        return false;
      }
      if (el.querySelector && el.querySelector('pre, [class*="CodeSurface-"], [data-code-block], .cm-editor, ' + NON_STREAMING_OVERLAY_SEL)) {
        return false;
      }
      return STREAMING_LEAF_TAGS.has(el.tagName);
    };
    for (const n of m.addedNodes) {
      if (!isLeafNode(n)) return false;
    }
    for (const n of m.removedNodes) {
      if (!isLeafNode(n)) return false;
    }
    return true;
  }

  function hasSettingsNavNode(nodes) {
    for (const n of nodes) {
      if (n instanceof Element && (n.matches("[data-settings-nav-scroll-container]") || Boolean(n.querySelector("[data-settings-nav-scroll-container]")))) {
        return true;
      }
    }
    return false;
  }

  const domObserver = new MutationObserver((mutations) => {
    if (isApplying) return;
    let dirtyMask = 0;
    const curPath = window.location ? String(window.location.pathname || "") : "";
    const pathChanged = curPath !== lastAppliedPathname;
    for (const m of mutations) {
      const targetEl = m.target instanceof Element ? m.target : null;
      if (targetEl && targetEl.closest("#shittim-codex-popover, #shittim-codex-boot-overlay, #shittim-codex-backdrop, #shittim-codex-title-banner, #shittim-codex-fab, .sc-composer-doodles, .sc-sidebar-decor-layer, .sc-menu-crayon-layer, .sc-turn-header, .sc-home-hero")) {
        continue;
      }
      if (isStreamingTextOnlyMutation(m)) {
        continue;
      }
      if (pathChanged) {
        dirtyMask = DIRTY_ALL;
        break;
      }
      if (m.target === document.body) {
        let portalOnly = true;
        for (const list of [m.addedNodes, m.removedNodes]) {
          for (const n of list) {
            if (n instanceof Element && (n.id === "root" || n.id.startsWith("shittim-codex-"))) {
              portalOnly = false;
              break;
            }
          }
          if (!portalOnly) break;
        }
        dirtyMask |= portalOnly ? DIRTY_POPUPS : DIRTY_ALL;
        if (dirtyMask === DIRTY_ALL) break;
        continue;
      }
      if (
        targetEl &&
        targetEl.closest(".app-shell-left-panel") &&
        !targetEl.closest("[data-settings-nav-scroll-container]") &&
        !hasSettingsNavNode(m.addedNodes) &&
        !hasSettingsNavNode(m.removedNodes)
      ) {
        dirtyMask |= (DIRTY_SIDEBAR | DIRTY_POPUPS);
        continue;
      }
      dirtyMask = DIRTY_ALL;
      break;
    }
    if (dirtyMask) scheduleSync(dirtyMask);
  });

  function applyAll(includeFx, mask = DIRTY_ALL) {
    if (isApplying) return;
    isApplying = true;
    try {
      const curPath = window.location ? String(window.location.pathname || "") : "";
      let effectiveMask = mask;
      if (curPath !== lastAppliedPathname) {
        lastAppliedPathname = curPath;
        effectiveMask = DIRTY_ALL;
      }
      if (effectiveMask === DIRTY_ALL) {
        pendingDirtyMask = 0;
      }
      const steps = [ensureBaseStyle];
      if (effectiveMask & DIRTY_ROOT) steps.push(syncRootTokens);
      if (effectiveMask & DIRTY_VEIL) steps.push(syncMainShellVeil);
      if (effectiveMask & DIRTY_SIDEBAR) steps.push(syncSidebarDecor);
      if (effectiveMask & DIRTY_HERO) steps.push(syncHomeHero);
      if (effectiveMask & DIRTY_COMPOSER) steps.push(syncComposerDoodles);
      if (effectiveMask & DIRTY_AVATARS) steps.push(syncMessageAvatars);
      if (effectiveMask & DIRTY_CODE) steps.push(syncCodeBlocks);
      if (effectiveMask & DIRTY_POPUPS) steps.push(syncMenuStickers);
      if (effectiveMask & DIRTY_SETTINGS) steps.push(syncNativeSettingsEntry);
      if (includeFx) steps.push(syncCursorFx);
      for (const step of steps) {
        try {
          step();
        } catch (_err) {
          // Isolate per-module DOM edge cases so one failing scan never blocks panel updates or other modules.
        }
      }
    } finally {
      domObserver.takeRecords();
      isApplying = false;
    }
  }

  function scheduleSync(mask = DIRTY_ALL) {
    pendingDirtyMask |= (mask || DIRTY_ALL);
    if (syncTimer) return;
    syncTimer = window.setTimeout(() => {
      syncTimer = 0;
      requestAnimationFrame(() => {
        const maskToRun = pendingDirtyMask;
        pendingDirtyMask = 0;
        if (!maskToRun) return;
        applyAll(false, maskToRun);
      });
    }, 140);
  }

  window.addEventListener("focus", () => {
    animWindowFocused = true;
    animUserIdle = false;
    if (normalizeSidebarAnim(config.sidebarAnimation) === "smart") {
      scheduleAnimIdleTimer();
    }
    refreshAnimSleepState();
  });

  window.addEventListener("blur", () => {
    animWindowFocused = false;
    if (activeSliderDragCount > 0) {
      activeSliderDragCount = 0;
      document.documentElement.removeAttribute("data-shittim-slider-dragging");
    }
    refreshAnimSleepState();
  });

  document.addEventListener("visibilitychange", () => {
    animPageHidden = Boolean(document.hidden);
    if (animPageHidden) {
      setSliderDragging(false);
    } else if (animWindowFocused) {
      animUserIdle = false;
      if (normalizeSidebarAnim(config.sidebarAnimation) === "smart") {
        scheduleAnimIdleTimer();
      }
    }
    refreshAnimSleepState();
  });

  window.addEventListener("pointerup", () => setSliderDragging(false), { passive: true, capture: true });
  window.addEventListener("pointercancel", () => setSliderDragging(false), { passive: true, capture: true });

  // Keep pointerdown permanently bound for focus self-healing in lite/full; high-freq listeners attach only in smart.
  window.addEventListener("pointerdown", onAnimActivity, ANIM_LISTENER_OPTS);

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

  // Coalesce post-click popup/settings/folder scans into one 60ms timer with bitwise-OR domain accumulation.
  document.addEventListener("click", (ev) => {
    const target = ev.target;
    if (target instanceof Element && target.closest(`#${POPOVER_ID}, #${FAB_ID}`)) return;
    const curPath = window.location ? String(window.location.pathname || "") : "";
    const inSidebar = target instanceof Element && Boolean(target.closest(".app-shell-left-panel"));
    const mask = (inSidebar && curPath === lastAppliedPathname)
      ? (DIRTY_SIDEBAR | DIRTY_POPUPS | DIRTY_SETTINGS)
      : DIRTY_ALL;
    clickDirtyMask |= (mask || DIRTY_ALL);
    if (clickSyncTimer) return;
    clickSyncTimer = window.setTimeout(() => {
      clickSyncTimer = 0;
      const runMask = clickDirtyMask;
      clickDirtyMask = 0;
      if (!runMask) return;
      applyAll(false, runMask);
    }, 60);
  }, { passive: true, capture: true });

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
      animUserIdle = false;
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
