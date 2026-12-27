/*!
 * Shittim Chest OS Renderer Theme Runtime
 * 单次注入、增量更新、低开销事件与样式隔离架构
 */
(function (global) {
  "use strict";
  if (global.__shittimRuntimeVersion === 2 && global.__shittimRuntime) {
    return;
  }

  const activeObjectUrls = new Set();
  const normalizeSidebarAnimMode = (val) =>
    val === "off" || val === "lite" || val === "smart" || val === "full" || val === "unleashed" ? val : "smart";
  const canvasToAssetUrl = (cvs, mime, quality) =>
    new Promise((resolve) => {
      try {
        if (typeof cvs.toBlob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
          cvs.toBlob(
            (blob) => {
              if (blob) {
                const u = URL.createObjectURL(blob);
                activeObjectUrls.add(u);
                resolve(u);
                return;
              }
              try {
                resolve(quality !== undefined ? cvs.toDataURL(mime, quality) : cvs.toDataURL(mime));
              } catch (_) {
                resolve("");
              }
            },
            mime,
            quality
          );
          return;
        }
        resolve(quality !== undefined ? cvs.toDataURL(mime, quality) : cvs.toDataURL(mime));
      } catch (_) {
        resolve("");
      }
    });

  const revokeUrlList = (urls) => {
    if (!Array.isArray(urls) || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
    for (let i = 0; i < urls.length; i += 1) {
      const u = urls[i];
      if (typeof u === "string" && u.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(u);
        } catch (_) {}
        activeObjectUrls.delete(u);
      }
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        activeObjectUrls.forEach((u) => {
          try {
            URL.revokeObjectURL(u);
          } catch (_) {}
        });
      }
      activeObjectUrls.clear();
    });
  }

  let __lastHostIsDarkSent = null;
  let __lastCursorFxSig = "";
  let __lastAppliedFastMeta = null;
  let __bgTransitionRestoreTimer = null;
  const BG_LAYER_BASE_TRANSITION = "opacity 0.28s ease, background-image 0.45s ease";
  const uiTargetColorCache = new WeakMap();
  const SURFACE_ALPHA_VARS = [
    "--shittim-surface-chrome",
    "--shittim-surface-topbar",
    "--shittim-surface-composer",
    "--shittim-surface-read",
    "--shittim-surface-card-solid",
    "--shittim-surface-bubble",
    "--shittim-surface-code",
  ];

  // O(1) 原地更新 7 个随 uiAlpha 变化的表面透明度变量，避免重写整个 tokens 样式表并冲毁预光栅化 PNG 缓存
  const applySurfaceAlphaVars = (uiAlpha, isNight, isLite) => {
    const rootStyle = document.documentElement && document.documentElement.style;
    if (!rootStyle) return;
    const k = Math.max(0, Math.min(1, uiAlpha));
    const calcAlpha = (floorVal, ceilVal, liteBoost = 0) => {
      const base = floorVal + (ceilVal - floorVal) * k;
      return Math.min(0.98, base + (isLite ? liteBoost : 0)).toFixed(3);
    };
    const chromeAlpha = calcAlpha(isNight ? 0.60 : 0.62, isNight ? 0.92 : 0.94, isNight ? 0.05 : 0.04);
    const topbarAlpha = calcAlpha(isNight ? 0.72 : 0.70, 0.90, 0.04);
    const composerAlpha = calcAlpha(isNight ? 0.70 : 0.72, isNight ? 0.94 : 0.96, isNight ? 0.04 : 0.03);
    const readAlpha = calcAlpha(isNight ? 0.36 : 0.38, isNight ? 0.68 : 0.72, 0.06);
    const cardSolidAlpha = calcAlpha(isNight ? 0.74 : 0.76, isNight ? 0.92 : 0.94, isNight ? 0.04 : 0.03);
    const bubbleAlpha = calcAlpha(isNight ? 0.56 : 0.60, isNight ? 0.80 : 0.84, isNight ? 0.04 : 0.03);
    const codeAlpha = calcAlpha(isNight ? 0.80 : 0.82, isNight ? 0.94 : 0.96, isNight ? 0.03 : 0.02);

    if (isNight) {
      rootStyle.setProperty("--shittim-surface-chrome", "rgba(24, 18, 54, " + chromeAlpha + ")");
      rootStyle.setProperty("--shittim-surface-topbar", "rgba(22, 16, 50, " + topbarAlpha + ")");
      rootStyle.setProperty("--shittim-surface-composer", "rgba(28, 20, 62, " + composerAlpha + ")");
      rootStyle.setProperty("--shittim-surface-read", "rgba(20, 15, 46, " + readAlpha + ")");
      rootStyle.setProperty("--shittim-surface-card-solid", "rgba(29, 21, 64, " + cardSolidAlpha + ")");
      rootStyle.setProperty("--shittim-surface-bubble", "rgba(54, 38, 108, " + bubbleAlpha + ")");
      rootStyle.setProperty("--shittim-surface-code", "rgba(16, 12, 38, " + codeAlpha + ")");
    } else {
      rootStyle.setProperty("--shittim-surface-chrome", "rgba(248, 252, 255, " + chromeAlpha + ")");
      rootStyle.setProperty("--shittim-surface-topbar", "rgba(244, 250, 255, " + topbarAlpha + ")");
      rootStyle.setProperty("--shittim-surface-composer", "rgba(252, 254, 255, " + composerAlpha + ")");
      rootStyle.setProperty("--shittim-surface-read", "rgba(255, 255, 255, " + readAlpha + ")");
      rootStyle.setProperty("--shittim-surface-card-solid", "rgba(250, 253, 255, " + cardSolidAlpha + ")");
      rootStyle.setProperty("--shittim-surface-bubble", "rgba(223, 242, 255, " + bubbleAlpha + ")");
      rootStyle.setProperty("--shittim-surface-code", "rgba(244, 249, 255, " + codeAlpha + ")");
    }
  };

  const clearSurfaceAlphaVars = () => {
    const rootStyle = document.documentElement && document.documentElement.style;
    if (!rootStyle) return;
    for (let i = 0; i < SURFACE_ALPHA_VARS.length; i += 1) {
      rootStyle.removeProperty(SURFACE_ALPHA_VARS[i]);
    }
  };

  // 原地重算已打标内联背景节点的透明度（零 getComputedStyle / 零全页重扫）
  const updateTaggedUiTargetsAlpha = (uiAlpha) => {
    const tagged = document.querySelectorAll('[data-shittim-ui-target="1"]');
    if (!tagged || tagged.length === 0) return;
    const sideItemAlpha = Math.max(0.18, uiAlpha * 0.75);
    for (let i = 0; i < tagged.length; i += 1) {
      const el = tagged[i];
      const meta = uiTargetColorCache.get(el);
      if (!meta) continue;
      const finalAlpha = meta.isSideItem
        ? Math.max(0.18, Math.min(1, meta.baseA * sideItemAlpha))
        : Math.max(0, Math.min(1, meta.baseA * uiAlpha));
      el.style.setProperty(
        "background-color",
        "rgba(" + meta.outR + ", " + meta.outG + ", " + meta.outB + ", " + finalAlpha.toFixed(3) + ")",
        "important"
      );
    }
  };

  // 高频拖动背景透明度时临时关闭 0.28s 缓动防止打断闪烁，停手后平滑恢复
  const setBgLayerOpacityFast = (layer, nextOpacity) => {
    if (!layer) return;
    if (layer.style.transition !== "none") {
      layer.style.transition = "none";
    }
    layer.style.opacity = String(nextOpacity);
    if (__bgTransitionRestoreTimer !== null) {
      clearTimeout(__bgTransitionRestoreTimer);
    }
    __bgTransitionRestoreTimer = setTimeout(() => {
      __bgTransitionRestoreTimer = null;
      const curLayer = document.getElementById("shittim-arona-bg-layer");
      if (curLayer && curLayer.style.transition === "none") {
        curLayer.style.transition = BG_LAYER_BASE_TRANSITION;
      }
    }, 180);
  };

  const ensureLayer = () => {
              let layer = document.getElementById("shittim-arona-bg-layer");
              if (!layer && document.body) {
                layer = document.createElement("div");
                layer.id = "shittim-arona-bg-layer";
                layer.style.cssText = [
                  "position: fixed",
                  "inset: 0",
                  "width: 100vw",
                  "height: 100vh",
                  "pointer-events: none",
                  "z-index: 0",
                  "background-size: cover",
                  "background-position: center center",
                  "background-repeat: no-repeat",
                  "transition: opacity 0.28s ease, background-image 0.45s ease",
                  "opacity: 0"
                ].join(";");
                document.body.prepend(layer);
              }
              return layer;
            };

            const colorCanvas = document.createElement("canvas");
            colorCanvas.width = 1;
            colorCanvas.height = 1;
            const colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });
            const colorCache = new Map();

            const parseRgba = (colorStr) => {
              if (!colorStr || colorStr === "transparent" || colorStr === "none") return null;
              if (colorCache.has(colorStr)) return colorCache.get(colorStr);
              let res = null;
              const match = colorStr.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+%?))?\s*\)/i);
              if (match) {
                let a = 1;
                if (match[4] !== undefined) {
                  a = match[4].endsWith("%") ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
                }
                if (a > 0.02) {
                  res = { r: parseInt(match[1], 10), g: parseInt(match[2], 10), b: parseInt(match[3], 10), a };
                }
              } else if (colorCtx) {
                colorCtx.clearRect(0, 0, 1, 1);
                colorCtx.fillStyle = "rgba(0,0,0,0)";
                colorCtx.fillStyle = colorStr;
                colorCtx.fillRect(0, 0, 1, 1);
                const d = colorCtx.getImageData(0, 0, 1, 1).data;
                if (d[3] > 5) {
                  res = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
                }
              }
              if (colorCache.size > 500) colorCache.clear();
              colorCache.set(colorStr, res);
              return res;
            };

            const clearPreviousOverrides = () => {
              document.querySelectorAll("[data-shittim-bg-cleared='1']").forEach((el) => {
                el.style.removeProperty("background-color");
                el.style.removeProperty("background-image");
                el.style.removeProperty("box-shadow");
                el.removeAttribute("data-shittim-bg-cleared");
              });
              document.querySelectorAll("[data-shittim-ui-target='1']").forEach((el) => {
                el.style.removeProperty("background-color");
                el.removeAttribute("data-shittim-ui-target");
                uiTargetColorCache.delete(el);
              });
              document.querySelectorAll("[data-shittim-topbar='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar");
                el.removeAttribute("data-shittim-topbar-empty-center");
              });
              document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar-host");
              });
              document.querySelectorAll("[data-shittim-topbar-controls='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar-controls");
              });
              document.querySelectorAll("[data-shittim-right-ctrl-btn='1']").forEach((el) => {
                el.removeAttribute("data-shittim-right-ctrl-btn");
                el.removeAttribute("data-shittim-right-max-btn");
              });
              document.querySelectorAll("[data-shittim-new-conv='1']").forEach((el) => {
                el.removeAttribute("data-shittim-new-conv");
              });
              document.querySelectorAll("[data-shittim-sidebar='1']").forEach((el) => {
                el.removeAttribute("data-shittim-sidebar");
              });
              document.querySelectorAll("[data-shittim-dialog-backdrop='1']").forEach((el) => {
                el.removeAttribute("data-shittim-dialog-backdrop");
              });
              document.querySelectorAll("[data-shittim-settings-modal='1']").forEach((el) => {
                el.removeAttribute("data-shittim-settings-modal");
              });
            };

            const ensureStickyClearStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-anti-sticky-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-anti-sticky-style";
                styleEl.textContent = [
                  "[data-shittim-bg-cleared='1'],",
                  "[data-shittim-bg-cleared='1']::before,",
                  "[data-shittim-bg-cleared='1']::after {",
                  "  background-color: transparent !important;",
                  "  box-shadow: none !important;",
                  "}",
                  "[data-shittim-bg-cleared='1'],",
                  "[data-shittim-bg-cleared='1']::before,",
                  "[data-shittim-bg-cleared='1']::after {",
                  "  background-image: none !important;",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const resolveShittimTheme = (latestCfg) => {
              const hostIsDark = detectIsDarkTheme(latestCfg && latestCfg.hostIsDarkHint);
              if (__lastHostIsDarkSent !== hostIsDark) {
                __lastHostIsDarkSent = hostIsDark;
                console.log("__SHITTIM_HOST_THEME__:" + (hostIsDark ? "1" : "0"));
              }
              const mode = latestCfg && latestCfg.mode ? latestCfg.mode : "auto";
              const isNight = mode === "night" ? true : mode === "day" ? false : hostIsDark;
              return {
                isNight,
                hostIsDark,
                persona: isNight ? "plana" : "arona",
                mismatch: isNight !== hostIsDark
              };
            };

            const getProcessedThemeAssets = (bank) => {
              if (!bank) return null;
              const bpUrl = bank.battlePassUrl || "";
              const bp2Url = bank.battlePass2Url || "";
              const cdUrl = bank.clueDecoUrl || "";
              const slUrl = bank.schaleLoginUrl || "";
              const gsUrl = bank.gscMarkUrl || "";
              const sig = ["v3", bpUrl.length, bp2Url.length, cdUrl.length, slUrl.length, gsUrl.length].join(":");
              if (sig === "v3:0:0:0:0:0") return null;

              const cache = window.__shittimProcessedAssets;
              if (cache && cache.sig === sig) {
                return cache.status === "ready" ? cache.data : null;
              }
              if (cache && cache.urls) {
                revokeUrlList(cache.urls);
              }

              const entry = { sig, status: "pending", data: null, urls: [] };
              window.__shittimProcessedAssets = entry;

              const loadImg = (url) =>
                new Promise((resolve) => {
                  if (!url) {
                    resolve(null);
                    return;
                  }
                  const img = new Image();
                  img.onload = () => resolve(img);
                  img.onerror = () => resolve(null);
                  img.src = url;
                });

              const cropImg = (img, sx, sy, sw, sh, dw, dh, mime, quality) => {
                if (!img) return Promise.resolve("");
                try {
                  const cvs = document.createElement("canvas");
                  cvs.width = dw;
                  cvs.height = dh;
                  const ctx = cvs.getContext("2d");
                  if (!ctx) return Promise.resolve("");
                  const iw = img.naturalWidth || img.width;
                  const ih = img.naturalHeight || img.height;
                  const canExact = iw >= sx + sw && ih >= sy + sh;
                  const rx = canExact ? sx : 0;
                  const ry = canExact ? sy : 0;
                  const rw = canExact ? sw : iw;
                  const rh = canExact ? sh : ih;
                  ctx.drawImage(img, rx, ry, rw, rh, 0, 0, dw, dh);
                  return canvasToAssetUrl(cvs, mime, quality);
                } catch (_) {
                  return Promise.resolve("");
                }
              };

              const tintMono = (img, dw, dh, fillStyle, transformMode) => {
                if (!img) return Promise.resolve("");
                try {
                  const cvs = document.createElement("canvas");
                  cvs.width = dw;
                  cvs.height = dh;
                  const ctx = cvs.getContext("2d");
                  if (!ctx) return Promise.resolve("");
                  ctx.save();
                  if (transformMode === "flipX") {
                    ctx.translate(dw, 0);
                    ctx.scale(-1, 1);
                  } else if (transformMode === "rotate180") {
                    ctx.translate(dw, dh);
                    ctx.rotate(Math.PI);
                  }
                  ctx.drawImage(img, 0, 0, dw, dh);
                  ctx.restore();
                  ctx.globalCompositeOperation = "source-in";
                  ctx.fillStyle = fillStyle;
                  ctx.fillRect(0, 0, dw, dh);
                  return canvasToAssetUrl(cvs, "image/png");
                } catch (_) {
                  return Promise.resolve("");
                }
              };

              void Promise.all([
                loadImg(bpUrl),
                loadImg(bp2Url),
                loadImg(cdUrl),
                loadImg(slUrl),
                loadImg(gsUrl)
              ]).then(async ([bpImg, bp2Img, cdImg, slImg, gsImg]) => {
                if (window.__shittimProcessedAssets !== entry) return;
                const urls = await Promise.all([
                  cropImg(bpImg, 16, 10, 524, 78, 524, 78, "image/png"),
                  cropImg(bp2Img, 16, 10, 524, 78, 524, 78, "image/png"),
                  cropImg(bp2Img, 16, 30, 524, 58, 524, 58, "image/png"),
                  tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "none"),
                  tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "none"),
                  tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "flipX"),
                  tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "flipX"),
                  tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "rotate180"),
                  tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "rotate180"),
                  tintMono(slImg, 240, 283, "rgba(18, 138, 250, 0.13)", "none"),
                  tintMono(slImg, 240, 283, "rgba(194, 168, 255, 0.16)", "none"),
                  tintMono(gsImg, 240, 218, "rgba(18, 138, 250, 0.12)", "none"),
                  tintMono(gsImg, 240, 218, "rgba(194, 168, 255, 0.16)", "none")
                ]);
                if (window.__shittimProcessedAssets !== entry) {
                  revokeUrlList(urls);
                  return;
                }
                entry.urls = urls;
                entry.data = {
                  battlePassBannerUrl: urls[0],
                  battlePass2BannerUrl: urls[1],
                  battlePass2TopbarUrl: urls[2],
                  clueTlDayUrl: urls[3],
                  clueTlNightUrl: urls[4],
                  clueTrDayUrl: urls[5],
                  clueTrNightUrl: urls[6],
                  clueBrDayUrl: urls[7],
                  clueBrNightUrl: urls[8],
                  schaleLoginDayUrl: urls[9],
                  schaleLoginNightUrl: urls[10],
                  gscMarkDayUrl: urls[11],
                  gscMarkNightUrl: urls[12]
                };
                entry.status = "ready";
                if (window.__shittimScheduleApply) {
                  window.__shittimScheduleApply(false);
                }
              });

              return null;
            };

            const ensureGlassThemeStyle = (enabled, uiAlpha, theme, glassLevel, showDecorations, processedAssets, sidebarAnimation) => {
              let tokensStyleEl = document.getElementById("shittim-arona-tokens-style");
              let styleEl = document.getElementById("shittim-arona-glass-style");
              if (!enabled) {
                if (tokensStyleEl) tokensStyleEl.remove();
                if (styleEl) styleEl.remove();
                clearSurfaceAlphaVars();
                document.documentElement.removeAttribute("data-shittim-persona");
                document.documentElement.removeAttribute("data-shittim-mismatch");
                return;
              }
              if (!tokensStyleEl && document.head) {
                tokensStyleEl = document.createElement("style");
                tokensStyleEl.id = "shittim-arona-tokens-style";
                document.head.appendChild(tokensStyleEl);
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-arona-glass-style";
                document.head.appendChild(styleEl);
              }
              if (!tokensStyleEl || !styleEl) return;

              const isNight = Boolean(theme && theme.isNight);
              const persona = theme && theme.persona ? theme.persona : (isNight ? "plana" : "arona");
              const mismatch = Boolean(theme && theme.mismatch);
              const useDecor = showDecorations !== false;
              const animMode = normalizeSidebarAnimMode(sidebarAnimation);
              const isStaticAnim = animMode === "off";
              const isUnleashed = animMode === "unleashed";
              const isContinuousAnim = animMode === "smart" || animMode === "full" || isUnleashed;
              const isLite = glassLevel === "lite" || (!isUnleashed && uiAlpha >= 0.95);
              const pa = processedAssets || {};
              const processedReady = Boolean(processedAssets);

              const activeBannerUrl = useDecor
                ? (isNight ? (pa.battlePassBannerUrl || "") : (pa.battlePass2TopbarUrl || pa.battlePass2BannerUrl || ""))
                : "";
              const activeDayBtnBannerUrl = useDecor ? (pa.battlePass2BannerUrl || "") : "";
              const activeClueTlUrl = useDecor ? (isNight ? (pa.clueTlNightUrl || "") : (pa.clueTlDayUrl || "")) : "";
              const activeClueTrUrl = useDecor ? (isNight ? (pa.clueTrNightUrl || "") : (pa.clueTrDayUrl || "")) : "";
              const activeClueBrUrl = useDecor ? (isNight ? (pa.clueBrNightUrl || "") : (pa.clueBrDayUrl || "")) : "";
              const activeWingLeftUrl = useDecor ? (isNight ? (pa.schaleLoginNightUrl || "") : (pa.schaleLoginDayUrl || "")) : "";
              const activeWingRightUrl = useDecor ? (isNight ? (pa.gscMarkNightUrl || "") : (pa.gscMarkDayUrl || "")) : "";

              document.documentElement.setAttribute("data-shittim-persona", persona);
              if (mismatch) {
                document.documentElement.setAttribute("data-shittim-mismatch", "1");
              } else {
                document.documentElement.removeAttribute("data-shittim-mismatch");
              }

              // 仅通过根行内变量原地更新 7 项透明度材质，不把 uiAlpha 写入 tokenKey 以防重建整张样式表并冲毁预光栅化 PNG 缓存
              applySurfaceAlphaVars(uiAlpha, isNight, isLite);

              const tokenKey = [
                isNight ? "night" : "day",
                isLite ? "lite" : "std",
                useDecor ? "d1" : "d0",
                isUnleashed ? "u1" : "u0",
                processedReady ? "p1" : "p0"
              ].join(":");

              const modeKey = [
                "ba11",
                isNight ? "night" : "day",
                mismatch ? "m1" : "m0",
                isLite ? "lite" : "std",
                useDecor ? "d1" : "d0",
                "anim-" + animMode,
                processedReady ? "p1" : "p0"
              ].join(":");

              const needTokensUpdate = tokensStyleEl.dataset.tokenKey !== tokenKey;
              const needRulesUpdate = styleEl.dataset.modeKey !== modeKey;
              if (!needTokensUpdate && !needRulesUpdate) return;

              // 定制什亭之匣双色几何档案夹矢量图标（展开/收起双态 × 日/夜双生）
              // 底层内置纯矢量半透明柔边光晕（零运行时 CSS filter: drop-shadow 离屏模糊开销），满屏密集文件夹共享单张小纹理缓存
              const buildShittimFolderSvgUri = (nightMode, isOpen) => {
                const bodyFill = nightMode ? "#2C1E5C" : "#DCEFFF";
                const bodyFill2 = nightMode ? "#3B2878" : "#F0F8FF";
                const stroke = nightMode ? "#C2A8FF" : "#128AFA";
                const glowStroke = nightMode ? "#C2A8FF" : "#4DC2FF";
                const tabFill = nightMode ? "#6EE7FF" : "#2CA8FF";
                const subAccent = nightMode ? "#6EE7FF" : "#FF88BC";
                const starFill = nightMode ? "#E5DAFF" : "#0B6ED6";
                const sheetFill = nightMode ? "#F2EBFF" : "#FFFFFF";
                const inner = isOpen
                  ? '<path d="M2.3 5.0 C2.3 4.1 3.0 3.5 3.9 3.5 L7.6 3.5 L9.1 5.0 L15.6 5.0 C16.3 5.0 16.9 5.6 16.9 6.3 L16.9 15.6 L2.3 15.6 Z" stroke="' + glowStroke + '" stroke-opacity="0.28" stroke-width="3.2" stroke-linejoin="round"/>' +
                    '<path d="M2.2 16.5 L4.1 9.8 L18.4 9.8 L16.7 16.5 Z" stroke="' + glowStroke + '" stroke-opacity="0.30" stroke-width="3.4" stroke-linejoin="round"/>' +
                    '<path d="M2.3 5.0 C2.3 4.1 3.0 3.5 3.9 3.5 L7.6 3.5 L9.1 5.0 L15.6 5.0 C16.3 5.0 16.9 5.6 16.9 6.3 L16.9 15.6 L2.3 15.6 Z" fill="' + bodyFill + '" stroke="' + stroke + '" stroke-width="1.15" stroke-linejoin="round"/>' +
                    '<rect x="4.5" y="6.2" width="10.8" height="6.2" rx="1" fill="' + sheetFill + '" stroke="' + stroke + '" stroke-opacity="0.65" stroke-width="0.85"/>' +
                    '<rect x="12.2" y="5.6" width="2.6" height="1.4" rx="0.5" fill="' + subAccent + '"/>' +
                    '<line x1="6.1" y1="8.1" x2="11.2" y2="8.1" stroke="' + stroke + '" stroke-opacity="0.55" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<line x1="6.1" y1="9.6" x2="9.6" y2="9.6" stroke="' + subAccent + '" stroke-opacity="0.8" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<path d="M2.2 16.5 L4.1 9.8 L18.4 9.8 L16.7 16.5 Z" fill="' + bodyFill2 + '" stroke="' + stroke + '" stroke-width="1.25" stroke-linejoin="round"/>' +
                    '<path d="M10.4 11.4 L11.0 12.7 L12.3 13.3 L11.0 13.9 L10.4 15.2 L9.8 13.9 L8.5 13.3 L9.8 12.7 Z" fill="' + starFill + '"/>'
                  : '<path d="M2.5 6.6 L16.4 6.6 C17.1 6.6 17.6 7.1 17.6 7.8 L17.6 14.3 L15.5 16.4 L3.7 16.4 C3.0 16.4 2.5 15.9 2.5 15.2 Z" stroke="' + glowStroke + '" stroke-opacity="0.22" stroke-width="3.0" stroke-linejoin="round"/>' +
                    '<path d="M2.5 5.2 C2.5 4.3 3.2 3.6 4.1 3.6 L7.8 3.6 L9.3 5.2 L16.2 5.2 C16.9 5.2 17.5 5.8 17.5 6.5 L17.5 8.5 L2.5 8.5 Z" fill="' + tabFill + '" fill-opacity="0.35" stroke="' + stroke + '" stroke-width="1.15" stroke-linejoin="round"/>' +
                    '<path d="M2.5 6.6 L16.4 6.6 C17.1 6.6 17.6 7.1 17.6 7.8 L17.6 14.3 L15.5 16.4 L3.7 16.4 C3.0 16.4 2.5 15.9 2.5 15.2 Z" fill="' + bodyFill + '" stroke="' + stroke + '" stroke-width="1.25" stroke-linejoin="round"/>' +
                    '<line x1="3.8" y1="8.3" x2="15.8" y2="8.3" stroke="' + sheetFill + '" stroke-opacity="0.72" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<rect x="13.8" y="7.8" width="2.2" height="1.2" rx="0.5" fill="' + subAccent + '"/>' +
                    '<path d="M10 9.0 L10.7 10.9 L12.6 11.6 L10.7 12.3 L10 14.2 L9.3 12.3 L7.4 11.6 L9.3 10.9 Z" fill="' + starFill + '"/>';
                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">' +
                  inner +
                  "</svg>";
                return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
              };

              // 复刻开屏动画同源的四向等边三角矩阵 SVG 平铺纹（Layer 0 大三角 / Layer 1 小三角 + 微星点）
              const buildSidebarTriangleSvgUri = (nightMode, layerIdx) => {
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
                  if (dir === 0) {
                    return "M" + fmt(cx - half) + "," + fmt(cy + halfH) + " L" + fmt(cx) + "," + fmt(cy - halfH) + " L" + fmt(cx + half) + "," + fmt(cy + halfH) + " Z";
                  }
                  if (dir === 2) {
                    return "M" + fmt(cx - half) + "," + fmt(cy - halfH) + " L" + fmt(cx) + "," + fmt(cy + halfH) + " L" + fmt(cx + half) + "," + fmt(cy - halfH) + " Z";
                  }
                  if (dir === 1) {
                    return "M" + fmt(cx - halfH) + "," + fmt(cy - half) + " L" + fmt(cx + halfH) + "," + fmt(cy) + " L" + fmt(cx - halfH) + "," + fmt(cy + half) + " Z";
                  }
                  return "M" + fmt(cx + halfH) + "," + fmt(cy - half) + " L" + fmt(cx - halfH) + "," + fmt(cy) + " L" + fmt(cx + halfH) + "," + fmt(cy + half) + " Z";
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
                        pieces.push('<path d="' + triPath(cx + xs[xi], cy + ys[yi], size, dir) + '" stroke="' + sc + '" stroke-opacity="' + so + '" stroke-width="' + sw + '" stroke-linejoin="round"/>');
                      }
                    }
                  } else {
                    const fc = fillPalette[i % fillPalette.length];
                    const fo = layerIdx === 0
                      ? (0.08 + rand() * 0.06).toFixed(2)
                      : (0.11 + rand() * 0.07).toFixed(2);
                    for (let xi = 0; xi < xs.length; xi += 1) {
                      for (let yi = 0; yi < ys.length; yi += 1) {
                        pieces.push('<path d="' + triPath(cx + xs[xi], cy + ys[yi], size, dir) + '" fill="' + fc + '" fill-opacity="' + fo + '"/>');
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
                        pieces.push('<circle cx="' + fmt(sx + sxs[xi]) + '" cy="' + fmt(sy + sys[yi]) + '" r="' + sr + '" fill="' + sf + '" fill-opacity="' + so + '"/>');
                      }
                    }
                  }
                }

                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="' + tile + '" height="' + tile + '" viewBox="0 0 ' + tile + " " + tile + '" fill="none">' +
                  pieces.join("") +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 选中态对话卡片右侧微型等边三角几何微簇
              const buildSelectedRowTriSvgUri = (nightMode) => {
                const mainColor = nightMode ? "#C2A8FF" : "#128AFA";
                const subColor = nightMode ? "#6EE7FF" : "#FF88BC";
                const sparkColor = nightMode ? "#F3EEFF" : "#4DC2FF";
                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32" fill="none">' +
                  '<path d="M40.0,19.9 L44.5,12.1 L49.0,19.9 Z" fill="' + mainColor + '" fill-opacity="0.16"/>' +
                  '<path d="M51.2,11.0 L58.4,15.2 L51.2,19.4 Z" stroke="' + subColor + '" stroke-opacity="0.22" stroke-width="1" stroke-linejoin="round"/>' +
                  '<circle cx="33.5" cy="10.5" r="1.3" fill="' + sparkColor + '" fill-opacity="0.20"/>' +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 参考 Field_Campaign_Result_Bg.png 的右侧 ▲▼▲▼ 晶格等边三角阵（由右向左平滑渐隐透明）
              const buildFolderLatticeSvgUri = (nightMode, isActive) => {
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
                    if (t <= 0.04 || fade * (0.55 + rnd * 0.75) < 0.09) {
                      continue;
                    }
                    const pointUp = (row + col) % 2 === 0;
                    const xL = cx - halfS;
                    const xR = cx + halfS;
                    const d = pointUp
                      ? "M" + fmt(cx) + "," + fmt(y0) + " L" + fmt(xR) + "," + fmt(y1) + " L" + fmt(xL) + "," + fmt(y1) + " Z"
                      : "M" + fmt(xL) + "," + fmt(y0) + " L" + fmt(xR) + "," + fmt(y0) + " L" + fmt(cx) + "," + fmt(y1) + " Z";
                    const color = rnd > 0.84 ? palette[2] : (row + col) % 3 === 0 ? palette[1] : palette[0];
                    const fillOp = (maxFillOp * fade * (0.48 + rnd * 0.62)).toFixed(3);
                    let strokeAttr = "";
                    if (t > 0.56 && rnd > 0.35) {
                      const sOp = (maxStrokeOp * fade).toFixed(3);
                      strokeAttr = ' stroke="' + color + '" stroke-opacity="' + sOp + '" stroke-width="0.6" stroke-linejoin="round"';
                    }
                    cells.push('<path d="' + d + '" fill="' + color + '" fill-opacity="' + fillOp + '"' + strokeAttr + "/>");
                  }
                }

                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="34" viewBox="0 0 140 34" preserveAspectRatio="xMaxYMid slice" fill="none">' +
                  cells.join("") +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 多层 background 组装辅助：确保 background-image/size/position/repeat 数量严格对齐
              const buildLayeredBgProps = (layers) => {
                const valid = layers.filter(Boolean);
                if (valid.length === 0) {
                  return ["  background-image: none !important;"];
                }
                return [
                  "  background-image: " + valid.map((l) => l.image).join(", ") + " !important;",
                  "  background-size: " + valid.map((l) => l.size).join(", ") + " !important;",
                  "  background-position: " + valid.map((l) => l.pos).join(", ") + " !important;",
                  "  background-repeat: " + valid.map((l) => l.repeat).join(", ") + " !important;"
                ];
              };

              if (needTokensUpdate) {
                const blurChrome = isLite ? "none" : "blur(14px) saturate(155%)";
                const blurComposer = isLite ? "none" : "blur(18px) saturate(165%)";
                const blurFloat = isLite ? "none" : "blur(24px) saturate(170%)";

                const tokens = isNight
                  ? [
                      "--shittim-base-top: #100E2E;",
                      "--shittim-base-bottom: #23184A;",
                      "--shittim-accent: #C2A8FF;",
                      "--shittim-accent-strong: #E1D4FF;",
                      "--shittim-accent-light: #A98BFF;",
                      "--shittim-accent-sub: #6EE7FF;",
                      "--shittim-accent-sub-soft: rgba(110, 231, 255, 0.16);",
                      "--shittim-accent-soft: rgba(194, 168, 255, 0.16);",
                      "--shittim-accent-hud: rgba(194, 168, 255, 0.56);",
                      "--shittim-warm: rgba(255, 217, 194, 0.55);",
                      "--shittim-persona-ring: #C2A8FF;",
                      "--shittim-persona-glow: rgba(194, 168, 255, 0.30);",
                      "--shittim-surface-trace: rgba(18, 13, 44, 0.24);",
                      "--shittim-trace-rail: rgba(110, 231, 255, 0.34);",
                      "--shittim-trace-rail-active: rgba(194, 168, 255, 0.68);",
                      "--shittim-surface-popup: rgba(24, 18, 54, 0.94);",
                      "--shittim-surface-capsule: #120D2C;",
                      "--shittim-surface-frosted: rgba(32, 24, 70, 0.84);",
                      "--shittim-surface-hover: rgba(194, 168, 255, 0.14);",
                      "--shittim-surface-active: rgba(194, 168, 255, 0.24);",
                      "--shittim-text-primary: #F3EEFF;",
                      "--shittim-text-secondary: #C4B8E4;",
                      "--shittim-text-muted: #8E82B4;",
                      "--shittim-text-on-accent: #140D2E;",
                      "--shittim-inline-code-bg: rgba(194, 168, 255, 0.20);",
                      "--shittim-inline-code-text: #DFD2FF;",
                      "--shittim-hairline: rgba(194, 168, 255, 0.24);",
                      "--shittim-border: rgba(194, 168, 255, 0.42);",
                      "--shittim-border-active: rgba(214, 194, 255, 0.84);",
                      "--shittim-highlight-inset: inset 0 1px 0 rgba(226, 210, 255, 0.18);",
                      "--shittim-edge-glow: 0 0 0 1px rgba(194, 168, 255, 0.12);",
                      "--shittim-shadow-sm: 0 2px 0 rgba(10, 6, 28, 0.56), 0 4px 14px rgba(8, 4, 24, 0.44);",
                      "--shittim-shadow-md: 0 3px 0 rgba(10, 6, 28, 0.64), 0 10px 26px rgba(8, 4, 24, 0.54);",
                      "--shittim-shadow-lg: 0 4px 0 rgba(10, 6, 28, 0.72), 0 18px 42px rgba(4, 2, 16, 0.68);",
                      "--shittim-focus-ring: 0 0 0 3px rgba(194, 168, 255, 0.28);",
                      "--shittim-header-tint: rgba(194, 168, 255, 0.13);",
                      "--shittim-selected-start: rgba(194, 168, 255, 0.24);",
                      "--shittim-selected-end: rgba(110, 231, 255, 0.07);",
                      "--shittim-section-title: #D2BEFF;",
                      "--shittim-folder-text-closed: #CFC2ED;",
                      "--shittim-folder-text-open: #F7F2FF;",
                      "--shittim-folder-edge-closed: rgba(194, 168, 255, 0.46);",
                      "--shittim-folder-slant-bg: rgba(194, 168, 255, 0.05);",
                      "--shittim-folder-slant-bg-open: rgba(194, 168, 255, 0.11);",
                      "--shittim-folder-slant-tint: rgba(194, 168, 255, 0.07);",
                      "--shittim-folder-slant-tint-open: rgba(194, 168, 255, 0.16);",
                      "--shittim-folder-slant-border-idle: rgba(194, 168, 255, 0.18);",
                      "--shittim-folder-slant-border-open: rgba(194, 168, 255, 0.40);",
                      "--shittim-surface-sticky-mask: rgba(24, 18, 54, 0.96);",
                      "--shittim-surface-sticky-mid: rgba(24, 18, 54, 0.84);",
                      "--shittim-surface-sticky-soft: rgba(24, 18, 54, 0.38);",
                      "--shittim-surface-sticky-fade: rgba(24, 18, 54, 0);"
                    ]
                  : [
                      "--shittim-base-top: #C9ECFF;",
                      "--shittim-base-bottom: #F4FAFF;",
                      "--shittim-accent: #128AFA;",
                      "--shittim-accent-strong: #0B6ED6;",
                      "--shittim-accent-light: #4DC2FF;",
                      "--shittim-accent-sub: #FF88BC;",
                      "--shittim-accent-sub-soft: rgba(255, 136, 188, 0.16);",
                      "--shittim-accent-soft: rgba(18, 138, 250, 0.12);",
                      "--shittim-accent-hud: rgba(18, 138, 250, 0.55);",
                      "--shittim-warm: #FFD9C2;",
                      "--shittim-persona-ring: #128AFA;",
                      "--shittim-persona-glow: rgba(18, 138, 250, 0.24);",
                      "--shittim-surface-trace: rgba(244, 250, 255, 0.26);",
                      "--shittim-trace-rail: rgba(18, 138, 250, 0.36);",
                      "--shittim-trace-rail-active: rgba(18, 138, 250, 0.72);",
                      "--shittim-surface-popup: rgba(250, 253, 255, 0.94);",
                      "--shittim-surface-capsule: #E6F3FF;",
                      "--shittim-surface-frosted: rgba(246, 251, 255, 0.86);",
                      "--shittim-surface-hover: rgba(18, 138, 250, 0.10);",
                      "--shittim-surface-active: rgba(18, 138, 250, 0.18);",
                      "--shittim-text-primary: #132844;",
                      "--shittim-text-secondary: #436185;",
                      "--shittim-text-muted: #728CA8;",
                      "--shittim-text-on-accent: #FFFFFF;",
                      "--shittim-inline-code-bg: rgba(255, 136, 188, 0.16);",
                      "--shittim-inline-code-text: #C23676;",
                      "--shittim-hairline: rgba(18, 138, 250, 0.24);",
                      "--shittim-border: rgba(18, 138, 250, 0.42);",
                      "--shittim-border-active: rgba(18, 138, 250, 0.85);",
                      "--shittim-highlight-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);",
                      "--shittim-edge-glow: 0 0 0 1px rgba(255, 255, 255, 0.65);",
                      "--shittim-shadow-sm: 0 2px 0 rgba(18, 96, 176, 0.14), 0 4px 12px rgba(24, 90, 160, 0.10);",
                      "--shittim-shadow-md: 0 3px 0 rgba(18, 96, 176, 0.16), 0 8px 22px rgba(24, 90, 160, 0.14);",
                      "--shittim-shadow-lg: 0 4px 0 rgba(18, 96, 176, 0.18), 0 16px 38px rgba(18, 72, 138, 0.20);",
                      "--shittim-focus-ring: 0 0 0 3px rgba(18, 138, 250, 0.22);",
                      "--shittim-header-tint: rgba(18, 138, 250, 0.10);",
                      "--shittim-selected-start: rgba(18, 138, 250, 0.16);",
                      "--shittim-selected-end: rgba(18, 138, 250, 0.05);",
                      "--shittim-section-title: #1472CE;",
                      "--shittim-folder-text-closed: #284970;",
                      "--shittim-folder-text-open: #0C2545;",
                      "--shittim-folder-edge-closed: rgba(18, 138, 250, 0.44);",
                      "--shittim-folder-slant-bg: rgba(18, 138, 250, 0.04);",
                      "--shittim-folder-slant-bg-open: rgba(18, 138, 250, 0.09);",
                      "--shittim-folder-slant-tint: rgba(18, 138, 250, 0.055);",
                      "--shittim-folder-slant-tint-open: rgba(18, 138, 250, 0.13);",
                      "--shittim-folder-slant-border-idle: rgba(18, 138, 250, 0.17);",
                      "--shittim-folder-slant-border-open: rgba(18, 138, 250, 0.36);",
                      "--shittim-surface-sticky-mask: rgba(246, 251, 255, 0.96);",
                      "--shittim-surface-sticky-mid: rgba(246, 251, 255, 0.84);",
                      "--shittim-surface-sticky-soft: rgba(246, 251, 255, 0.38);",
                      "--shittim-surface-sticky-fade: rgba(246, 251, 255, 0);"
                    ];

                const svgFolderClosed = buildShittimFolderSvgUri(isNight, false);
                const svgFolderOpen = buildShittimFolderSvgUri(isNight, true);
                const svgTriA = useDecor ? buildSidebarTriangleSvgUri(isNight, 0) : "none";
                const svgTriB = useDecor ? buildSidebarTriangleSvgUri(isNight, 1) : "none";
                const svgSelectedTri = useDecor ? buildSelectedRowTriSvgUri(isNight) : "none";
                const svgLatticeIdle = useDecor ? buildFolderLatticeSvgUri(isNight, false) : "none";
                const svgLatticeActive = useDecor ? buildFolderLatticeSvgUri(isNight, true) : "none";

                const rasterKey = (isNight ? "night" : "day") + ":" + (useDecor ? "d1" : "d0");
                if (!window.__shittimSidebarRasterCache) {
                  window.__shittimSidebarRasterCache = {};
                }
                const rasterEntry = isUnleashed ? null : window.__shittimSidebarRasterCache[rasterKey];
                const tex = !isUnleashed && rasterEntry && rasterEntry.status === "ready" ? rasterEntry.data : null;

                // 共用几何、磨砂分级与预光栅化纹理（制约解除模式保留原生矢量 SVG 全精度；常规模式首帧 SVG、后台预光栅化为静态 PNG）
                tokens.push(
                  "--shittim-blur-chrome: " + blurChrome + ";",
                  "--shittim-blur-composer: " + blurComposer + ";",
                  "--shittim-blur-float: " + blurFloat + ";",
                  "--shittim-radius-lg: 8px;",
                  "--shittim-radius-md: 6px;",
                  "--shittim-radius-sm: 4px;",
                  "--shittim-skew: -12deg;",
                  "--shittim-folder-closed-svg: " + (tex && tex.folderClosed ? tex.folderClosed : svgFolderClosed) + ";",
                  "--shittim-folder-open-svg: " + (tex && tex.folderOpen ? tex.folderOpen : svgFolderOpen) + ";",
                  "--shittim-tri-layer-a: " + (useDecor ? (tex && tex.triA ? tex.triA : svgTriA) : "none") + ";",
                  "--shittim-tri-layer-b: " + (useDecor ? (tex && tex.triB ? tex.triB : svgTriB) : "none") + ";",
                  "--shittim-selected-tri-svg: " + (useDecor ? (tex && tex.selectedTri ? tex.selectedTri : svgSelectedTri) : "none") + ";",
                  "--shittim-folder-lattice-idle: " + (useDecor ? (tex && tex.latticeIdle ? tex.latticeIdle : svgLatticeIdle) : "none") + ";",
                  "--shittim-folder-lattice-active: " + (useDecor ? (tex && tex.latticeActive ? tex.latticeActive : svgLatticeActive) : "none") + ";",
                  "--shittim-campaign-text: " + (isNight ? "#F2F8FF" : (activeDayBtnBannerUrl ? "#16325C" : "#FFFFFF")) + ";"
                );

                tokensStyleEl.dataset.tokenKey = tokenKey;
                const nextTokensCss = ":root { " + tokens.join(" ") + " }";
                if (tokensStyleEl.textContent !== nextTokensCss) {
                  tokensStyleEl.textContent = nextTokensCss;
                }

                // 后台一次性将侧栏高频平铺/斜切 SVG 纹理预光栅化为 PNG Blob 位图，消除滚动期 Skia 矢量仿射重光栅化
                if (!isUnleashed && !rasterEntry && typeof Image === "function" && typeof document.createElement === "function") {
                  const pendingEntry = { status: "pending", data: null, urls: [] };
                  window.__shittimSidebarRasterCache[rasterKey] = pendingEntry;
                  const extractRawUri = (cssUrl) => {
                    if (!cssUrl || cssUrl === "none") return "";
                    const m = cssUrl.match(/^url\("(.+)"\)$/);
                    return m ? m[1] : "";
                  };
                  const rasterSpecs = [
                    { key: "folderClosed", cssVar: "--shittim-folder-closed-svg", origCssVal: svgFolderClosed, raw: extractRawUri(svgFolderClosed), w: 20, h: 20 },
                    { key: "folderOpen", cssVar: "--shittim-folder-open-svg", origCssVal: svgFolderOpen, raw: extractRawUri(svgFolderOpen), w: 20, h: 20 }
                  ];
                  if (useDecor) {
                    rasterSpecs.push(
                      { key: "triA", cssVar: "--shittim-tri-layer-a", origCssVal: svgTriA, raw: extractRawUri(svgTriA), w: 240, h: 240 },
                      { key: "triB", cssVar: "--shittim-tri-layer-b", origCssVal: svgTriB, raw: extractRawUri(svgTriB), w: 180, h: 180 },
                      { key: "selectedTri", cssVar: "--shittim-selected-tri-svg", origCssVal: svgSelectedTri, raw: extractRawUri(svgSelectedTri), w: 64, h: 32 },
                      { key: "latticeIdle", cssVar: "--shittim-folder-lattice-idle", origCssVal: svgLatticeIdle, raw: extractRawUri(svgLatticeIdle), w: 140, h: 34 },
                      { key: "latticeActive", cssVar: "--shittim-folder-lattice-active", origCssVal: svgLatticeActive, raw: extractRawUri(svgLatticeActive), w: 140, h: 34 }
                    );
                  }
                  const dpr = Math.max(1, Math.min(2, Number(window.devicePixelRatio) || 1));
                  const rasterizeOne = (spec) =>
                    new Promise((resolve) => {
                      if (!spec.raw) {
                        resolve(null);
                        return;
                      }
                      const img = new Image();
                      img.onload = async () => {
                        try {
                          const cvs = document.createElement("canvas");
                          cvs.width = Math.round(spec.w * dpr);
                          cvs.height = Math.round(spec.h * dpr);
                          const ctx = cvs.getContext("2d");
                          if (!ctx) {
                            resolve(null);
                            return;
                          }
                          ctx.clearRect(0, 0, cvs.width, cvs.height);
                          ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
                          const pngUrl = await canvasToAssetUrl(cvs, "image/png");
                          if (pngUrl) {
                            if (pngUrl.startsWith("blob:")) pendingEntry.urls.push(pngUrl);
                            resolve('url("' + pngUrl + '")');
                            return;
                          }
                        } catch (_) {}
                        resolve(null);
                      };
                      img.onerror = () => resolve(null);
                      img.src = spec.raw;
                    });
                  void Promise.all(rasterSpecs.map(rasterizeOne)).then((results) => {
                    const out = {};
                    let count = 0;
                    for (let i = 0; i < rasterSpecs.length; i += 1) {
                      if (results[i]) {
                        out[rasterSpecs[i].key] = results[i];
                        count += 1;
                      }
                    }
                    if (count === 0) {
                      pendingEntry.status = "failed";
                      return;
                    }
                    pendingEntry.data = out;
                    pendingEntry.status = "ready";
                    const liveTokensEl = document.getElementById("shittim-arona-tokens-style");
                    if (liveTokensEl && liveTokensEl.dataset.tokenKey === tokenKey) {
                      let patched = liveTokensEl.textContent || "";
                      for (let i = 0; i < rasterSpecs.length; i += 1) {
                        const sp = rasterSpecs[i];
                        const nextVal = out[sp.key];
                        if (!nextVal || !sp.origCssVal) continue;
                        const exactTarget = sp.cssVar + ": " + sp.origCssVal + ";";
                        if (patched.includes(exactTarget)) {
                          patched = patched.split(exactTarget).join(sp.cssVar + ": " + nextVal + ";");
                        }
                      }
                      if (patched && patched !== liveTokensEl.textContent) {
                        liveTokensEl.textContent = patched;
                      }
                    }
                  });
                }
              }

              if (!needRulesUpdate) return;
              styleEl.dataset.modeKey = modeKey;

              const baseLayerBg = isNight
                ? "radial-gradient(62% 42% at 78% 4%, rgba(194, 168, 255, 0.24), transparent), radial-gradient(48% 36% at 14% 86%, rgba(110, 231, 255, 0.12), transparent), linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)"
                : "linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)";

              const sidebarRootSelector =
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)):not([role="navigation"] [data-testid="conversation-list-sidebar"]):not([data-shittim-sidebar="1"] [data-shittim-sidebar="1"])';

              const newConvBtnSelector =
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)) :is(button, a, [role="button"]):is([data-shittim-new-conv="1"], [class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i]):not([aria-label*="in Project" i]):not([aria-label*="in Folder" i]):not([aria-label*="in Workspace" i]):not([title*="in Project" i]):not([data-testid*="in-project" i]):not([data-testid*="project-new" i]):not([data-shittim-project-action="1"]):not([data-shittim-project-folder="1"] *):not([data-shittim-section-btn="1"]):not([data-shittim-section-new-btn="1"]):not([data-shittim-section-header="1"] *)';

              const sidePanelBtnMatch =
                ':is(button, [role="button"]):is([data-shittim-right-ctrl-btn="1"]:not([data-shittim-right-max-btn="1"]), [aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i])';

              const maximizeBtnMatch =
                ':is(button, [role="button"]):is([data-shittim-right-max-btn="1"], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])';

              const rightCtrlBtnMatch = ":is(" + sidePanelBtnMatch + ", " + maximizeBtnMatch + ")";

              const chromeHostScope =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header)';

              const paneChromeScope =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body])';

              const popupAndCtrlExclude =
                ':not(button):not([role="button"]):not(a):not(input):not(textarea):not([role="menu"]):not([role="menu"] *):not([role="listbox"]):not([role="listbox"] *):not([role="dialog"]):not([role="dialog"] *):not([role="alertdialog"]):not([role="alertdialog"] *):not([role="tooltip"]):not([role="tooltip"] *):not([data-radix-popper-content-wrapper]):not([data-radix-popper-content-wrapper] *):not([class*="bg-popover"]):not([class*="bg-popover"] *):not([data-testid="custom-window-controls"]):not([data-testid="custom-window-controls"] *):not([data-window-controls]):not([data-window-controls] *):not([id^="shittim-"]):not([class*="shittim-"])';

              const shellBoundaryExclude =
                ':not([data-shittim-topbar="1"]):not([data-shittim-sidebar="1"]):not([data-testid="conversation-list-sidebar"]):not([data-testid="settings-sidebar"]):not([role="navigation"]):not(.agy-shell):not(.agy-inset-shell):not(.agy-sheet):not(.agy-home):not([data-tiling-pane]):not([data-pane-id]):not([data-main-content-body]):not([data-side-panel-body]):not(.animate-overview-panel):not([data-testid="conversation-view"]):not([data-testid="autoscroll-viewport"])';

              const rightCtrlWrapSelector =
                chromeHostScope +
                " :is(div, span)" +
                popupAndCtrlExclude +
                shellBoundaryExclude +
                ":is(:has(> " +
                rightCtrlBtnMatch +
                "), :has(> :is(div, span)" +
                popupAndCtrlExclude +
                " > " +
                rightCtrlBtnMatch +
                "), :has(> :is(div, span)" +
                popupAndCtrlExclude +
                " > :is(div, span)" +
                popupAndCtrlExclude +
                " > " +
                rightCtrlBtnMatch +
                "))";

              const topbarMenuBtnBaseSelector =
                ':is([data-shittim-topbar="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header) :is(button, a, [role="button"], [role="menuitem"]):not([data-shittim-topbar-controls="1"] *):not([data-shittim-right-ctrl-btn="1"]):not([aria-label*="Side Panel" i]):not([title*="Side Panel" i]):not([data-tooltip*="Side Panel" i]):not([aria-label*="侧边面板"]):not([data-testid*="side-panel" i]):not([data-testid*="right-panel" i]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not([id*="shittim-"]):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([data-side] *):not([class*="bg-popover"] *):not([class*="absolute"] *):not([class*="fixed"] *):not(ul *)';

              const topbarMaximizeBtnSelector =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell) :is(button, [role="button"]):is([data-shittim-right-max-btn="1"], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([class*="bg-popover"] *)';

              const topbarMenuBtnSelector = ":is(" + topbarMenuBtnBaseSelector + ", " + topbarMaximizeBtnSelector + ")";

              const topbarRightBtnSelector =
                ':is([data-shittim-topbar-controls="1"] :is(button, a, [role="button"], [role="menuitem"]):not([data-shittim-right-max-btn="1"]):not([aria-label*="Maximize" i]):not([title*="Maximize" i]):not([data-tooltip*="Maximize" i]):not([aria-label*="Restore" i]):not([title*="Restore" i]):not([data-tooltip*="Restore" i]):not([aria-label*="最大化"]):not([aria-label*="还原"]):not([class*="absolute"] *):not([class*="fixed"] *), html body :is(button, [role="button"]):is([data-shittim-right-ctrl-btn="1"]:not([data-shittim-right-max-btn="1"]), [aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i])):not([id*="shittim-"]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([data-side] *):not([class*="bg-popover"] *):not(ul *)';

              const topbarBgLayers = [
                {
                  image: "linear-gradient(90deg, transparent 0%, var(--shittim-accent) 26%, var(--shittim-accent-sub) 74%, transparent 100%)",
                  size: "100% 1.5px",
                  pos: "bottom center",
                  repeat: "no-repeat"
                }
              ];
              if (activeBannerUrl) {
                topbarBgLayers.push(
                  {
                    image: isNight
                      ? "linear-gradient(90deg, rgba(22, 15, 52, 0.68) 0%, rgba(28, 18, 64, 0.36) 50%, rgba(22, 15, 52, 0.66) 100%)"
                      : "linear-gradient(90deg, rgba(232, 246, 255, 0.78) 0%, rgba(244, 249, 255, 0.46) 24%, rgba(255, 248, 252, 0.26) 50%, rgba(244, 249, 255, 0.46) 76%, rgba(232, 246, 255, 0.76) 100%)",
                    size: "100% 100%",
                    pos: "0 0",
                    repeat: "no-repeat"
                  },
                  {
                    image: 'url("' + activeBannerUrl + '")',
                    size: "cover",
                    pos: "center center",
                    repeat: "no-repeat"
                  }
                );
              }

              const leftSidebarBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 74%, var(--shittim-accent-sub) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                {
                  image: "linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 56px)",
                  size: "100% 56px",
                  pos: "0 3px",
                  repeat: "no-repeat"
                },
                activeClueTlUrl
                  ? {
                      image: 'url("' + activeClueTlUrl + '")',
                      size: "148px auto",
                      pos: "0 3px",
                      repeat: "no-repeat"
                    }
                  : null,
                activeWingLeftUrl
                  ? {
                      image: 'url("' + activeWingLeftUrl + '")',
                      size: "118px auto",
                      pos: "right 12px bottom 12px",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const rightPanelBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent-sub) 0%, var(--shittim-accent-light) 30%, var(--shittim-accent) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                {
                  image: "linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 56px)",
                  size: "100% 56px",
                  pos: "0 3px",
                  repeat: "no-repeat"
                },
                activeClueTrUrl
                  ? {
                      image: 'url("' + activeClueTrUrl + '")',
                      size: "148px auto",
                      pos: "right 0 top 3px",
                      repeat: "no-repeat"
                    }
                  : null,
                activeWingRightUrl
                  ? {
                      image: 'url("' + activeWingRightUrl + '")',
                      size: "112px auto",
                      pos: "right 14px bottom 14px",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const dialogBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 74%, var(--shittim-accent-sub) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                activeClueBrUrl
                  ? {
                      image: 'url("' + activeClueBrUrl + '")',
                      size: "136px auto",
                      pos: "right bottom",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const newBtnBeforeBg = isNight
                ? activeBannerUrl
                  ? [
                      "  background-color: #261B5C !important;",
                      '  background-image: linear-gradient(110deg, rgba(22, 14, 58, 0.48) 0%, rgba(40, 24, 88, 0.28) 55%, rgba(56, 28, 98, 0.42) 100%), url("' + activeBannerUrl + '") !important;',
                      "  background-size: 100% 100%, cover !important;",
                      "  background-position: 0 0, center center !important;",
                      "  background-repeat: no-repeat, no-repeat !important;",
                      "  border: 1px solid rgba(194, 168, 255, 0.66) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(232, 218, 255, 0.38), 0 3px 0 #10092A, 0 6px 16px rgba(138, 92, 246, 0.38) !important;"
                    ].join(" ")
                  : [
                      "  background: linear-gradient(108deg, #322178 0%, #5638B8 60%, #7C52D8 100%) !important;",
                      "  border: 1px solid rgba(194, 168, 255, 0.60) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(232, 218, 255, 0.34), 0 3px 0 #10092A, 0 6px 14px rgba(138, 92, 246, 0.34) !important;"
                    ].join(" ")
                : activeDayBtnBannerUrl
                  ? [
                      "  background-color: #FCE6DE !important;",
                      '  background-image: linear-gradient(108deg, rgba(255, 250, 248, 0.14) 0%, rgba(255, 236, 232, 0.06) 55%, rgba(210, 234, 255, 0.16) 100%), url("' + activeDayBtnBannerUrl + '") !important;',
                      "  background-size: 100% 100%, cover !important;",
                      "  background-position: 0 0, center center !important;",
                      "  background-repeat: no-repeat, no-repeat !important;",
                      "  border: 1px solid rgba(18, 138, 250, 0.44) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 3px 0 rgba(164, 114, 136, 0.46), 0 6px 14px rgba(196, 138, 162, 0.24) !important;"
                    ].join(" ")
                  : [
                      "  background: linear-gradient(108deg, #128AFA 0%, #2CA8FF 74%, #5AC2FF 100%) !important;",
                      "  border: 1px solid rgba(255, 255, 255, 0.58) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.68), 0 3px 0 #0B63C4, 0 6px 14px rgba(18, 138, 250, 0.30) !important;"
                    ].join(" ");

              const newBtnAfterProps = [
                "  background-image: linear-gradient(105deg, transparent 0%, transparent 36%, " +
                  (isNight ? "rgba(224, 206, 255, 0.40)" : (activeDayBtnBannerUrl ? "rgba(255, 255, 255, 0.62)" : "rgba(255, 255, 255, 0.42)")) +
                  " 50%, transparent 64%, transparent 100%) !important;",
                "  background-size: 220% 100% !important;",
                "  background-position: 140% 0 !important;",
                "  background-repeat: no-repeat !important;",
                "  opacity: 0.85 !important;"
              ].join(" ");

              const newBtnAfterHoverProps =
                "opacity: 1 !important; filter: brightness(1.08) !important; background-position: -35% 0 !important;";

              const popupOpenGuard =
                ':not([data-state="closed"]):not([data-closed]):not([hidden]):not([aria-hidden="true"]):not([data-shittim-popup-empty="1"]):not([data-shittim-popup-stale="1"]):not([data-shittim-dialog-backdrop="1"])';

              const rules = [
                /* 00. L0 澄澈品牌色基座（晴空蓝白 / 星海钴靛） */
                "html, body {",
                "  background: " + baseLayerBg + " fixed !important;",
                "}",

                /* 0. 顶部导航栏（日夜双生横幅底条 + 洁净无框菜单 + 右侧无框功能图标） */
                '[data-shittim-topbar="1"] {',
                "  position: relative !important;",
                "  z-index: 900 !important;",
                "  overflow: visible !important;",
                "  background-color: var(--shittim-surface-topbar) !important;",
                buildLayeredBgProps(topbarBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[data-shittim-topbar-host="1"] {',
                "  position: relative !important;",
                "  z-index: 900 !important;",
                "  overflow: visible !important;",
                "}",
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"] {',
                "  position: relative !important;",
                "}",
                /* 使用 UTF-8 实字符 ◆ 与 ·，避免外层模板字符串与 executeJavaScript 二次求值将 \25 / \00 吞为八进制控制字符并残留 C6 / B7，同时保留对称间距 */
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "◆  SHITTIM CHEST OS  ·  ARONA  ◆";',
                "  position: absolute;",
                "  left: 50%;",
                "  top: 50%;",
                "  transform: translate(-50%, -50%);",
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;',
                "  font-size: 10.5px;",
                "  font-weight: 700;",
                "  letter-spacing: 2px;",
                "  color: var(--shittim-text-primary);",
                "  opacity: 0.72;",
                "  pointer-events: none;",
                "  white-space: nowrap;",
                "}",
                ':root[data-shittim-persona="plana"] [data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "◆  SHITTIM CHEST OS  ·  PLANA  ◆";',
                "}",
                topbarMenuBtnSelector + " {",
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: color 0.14s ease !important;",
                "}",
                topbarMenuBtnSelector + "::before {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 3px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  border-radius: 4px !important;",
                "  transform: skewX(-10deg) !important;",
                "  background-color: transparent !important;",
                "  border: 1px solid transparent !important;",
                "  box-shadow: none !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                topbarMaximizeBtnSelector + "::before {",
                "  inset: 1px 0px !important;",
                "}",
                topbarMenuBtnSelector + ':is(:hover, :active, [data-state="open"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "}",
                topbarMenuBtnSelector + ':is(:hover, :active, [data-state="open"])::before {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "  box-shadow: inset 0 -2px 0 var(--shittim-accent), var(--shittim-highlight-inset) !important;",
                "}",
                ':is([data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header), :is([data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header) :is(div, nav):has(> :is(button, a, [role="button"])) {',
                "  overflow: visible !important;",
                "}",
                topbarRightBtnSelector + " {",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 5px !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  opacity: 0.84 !important;",
                "  transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease !important;",
                "}",
                topbarRightBtnSelector + ':is([aria-pressed="true"], [aria-expanded="true"], [data-state="on"], [data-state="open"]) {',
                "  background-color: transparent !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  opacity: 1 !important;",
                "}",
                topbarRightBtnSelector + ":is(:hover, :active, :focus-visible) {",
                "  background-color: var(--shittim-surface-active) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  opacity: 1 !important;",
                "  box-shadow: inset 0 0 0 1px var(--shittim-hairline) !important;",
                "}",
                topbarRightBtnSelector + ":active {",
                "  transform: translateY(1px) scale(0.96) !important;",
                "}",
                chromeHostScope + ' :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [class*="bg-background"], [class*="bg-sidebar"], [class*="bg-card"], [class*="bg-secondary"], [class*="bg-muted"], [class*="bg-accent"], [class*="bg-zinc"], [class*="bg-neutral"], [class*="bg-slate"], [class*="bg-black"], [class*="bg-["], [style*="linear-gradient"], [style*="background"], [class*="pointer-events-none"])' + popupAndCtrlExclude + ",",
                '[data-shittim-topbar-controls="1"] :is(div, span)' + popupAndCtrlExclude + ",",
                rightCtrlWrapSelector + ",",
                rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + ",",
                rightCtrlWrapSelector + "::before, " + rightCtrlWrapSelector + "::after,",
                rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + "::before, " + rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + "::after,",
                chromeHostScope + ' :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [style*="linear-gradient"])' + popupAndCtrlExclude + shellBoundaryExclude + ":has(~ :is(div, span):has(" + rightCtrlBtnMatch + ")) {",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-topbar="1"] > :is(div, nav, header):not([role="menu"]):not([role="listbox"]):not([role="dialog"]),',
                '[data-testid="legacy-window-controls-reserve"], [data-testid="legacy-window-controls-reserve"]::before, [data-testid="legacy-window-controls-reserve"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-testid="custom-window-controls"], [data-window-controls], [data-testid="custom-window-controls"]::before, [data-testid="custom-window-controls"]::after, [data-window-controls]::before, [data-window-controls]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-testid="custom-window-controls"] button, [data-window-controls] button {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 5px !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  opacity: 0.84 !important;",
                "  transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                '[data-testid="custom-window-controls"] button:hover, [data-window-controls] button:hover {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  opacity: 1 !important;",
                "  box-shadow: inset 0 0 0 1px var(--shittim-hairline) !important;",
                "}",
                '[data-testid="custom-window-controls"] [data-testid="window-control-close"]:hover, [data-window-controls] [data-testid="window-control-close"]:hover {',
                "  background-color: rgba(232, 65, 92, 0.88) !important;",
                "  color: #FFFFFF !important;",
                "  box-shadow: 0 0 8px rgba(232, 65, 92, 0.36) !important;",
                "}",
                '[data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], [data-main-content-header]::before, [data-main-content-header]::after, [data-testid="pane-titlebar-toolbar"]::before, [data-testid="pane-titlebar-toolbar"]::after, [data-shittim-topbar-controls="1"]::before, [data-shittim-topbar-controls="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",

                /* 1. 左侧双翼导航栏（8px 利落高实 BA 卡片 + 顶部节奏条 + 左上 ClueSearch 角纹 + 右下夏莱水印 + 交互唤醒开屏同源三角视差 + 立体斜切主按钮） */
                sidebarRootSelector + " {",
                "  z-index: 1 !important;",
                "  isolation: isolate !important;",
                "  background-color: var(--shittim-surface-chrome) !important;",
                buildLayeredBgProps(leftSidebarBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  margin: 6px 0 6px 6px !important;",
                "  width: calc(100% - 6px) !important;",
                "  height: calc(100% - 12px) !important;",
                "  overflow: hidden !important;",
                "  contain: paint;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                useDecor
                  ? [
                      isStaticAnim ? "" : "@keyframes shittimTriDriftA { from { transform: translate3d(0px, 0px, 0px); } to { transform: translate3d(240px, 240px, 0px); } }",
                      isStaticAnim ? "" : "@keyframes shittimTriDriftB { from { transform: translate3d(0px, 0px, 0px); } to { transform: translate3d(-180px, 180px, 0px); } }",
                      sidebarRootSelector + "::before {",
                      '  content: "" !important;',
                      "  position: absolute !important;",
                      "  top: -240px !important;",
                      "  left: -240px !important;",
                      "  right: 0 !important;",
                      "  bottom: 0 !important;",
                      "  z-index: -1 !important;",
                      "  pointer-events: none !important;",
                      "  background-image: var(--shittim-tri-layer-a) !important;",
                      "  background-repeat: repeat !important;",
                      "  background-size: 240px 240px !important;",
                      "  opacity: 0.86 !important;",
                      isContinuousAnim ? "  will-change: transform;" : "",
                      isStaticAnim ? "" : "  animation: shittimTriDriftA 38s linear infinite !important;",
                      isStaticAnim ? "" : ("  animation-play-state: " + (isContinuousAnim ? "running" : "paused") + " !important;"),
                      "  transition: opacity 0.32s ease !important;",
                      "}",
                      sidebarRootSelector + "::after {",
                      '  content: "" !important;',
                      "  position: absolute !important;",
                      "  top: -180px !important;",
                      "  right: -180px !important;",
                      "  left: 0 !important;",
                      "  bottom: 0 !important;",
                      "  z-index: -1 !important;",
                      "  pointer-events: none !important;",
                      "  background-image: var(--shittim-tri-layer-b) !important;",
                      "  background-repeat: repeat !important;",
                      "  background-size: 180px 180px !important;",
                      "  opacity: 0.88 !important;",
                      isContinuousAnim ? "  will-change: transform;" : "",
                      isStaticAnim ? "" : "  animation: shittimTriDriftB 26s linear infinite !important;",
                      isStaticAnim ? "" : ("  animation-play-state: " + (isContinuousAnim ? "running" : "paused") + " !important;"),
                      "  transition: opacity 0.32s ease !important;",
                      "}",
                      animMode === "lite"
                        ? [
                            'html:not([data-shittim-hidden="1"]):not([data-shittim-anim-sleep="1"]) ' + sidebarRootSelector + ":hover::before, " +
                              'html:not([data-shittim-hidden="1"]):not([data-shittim-anim-sleep="1"]) ' + sidebarRootSelector + ":hover::after {",
                            "  will-change: transform;",
                            "  animation-play-state: running !important;",
                            "  opacity: 1 !important;",
                            "}"
                          ].join(" ")
                        : [
                            sidebarRootSelector + ":hover::before, " + sidebarRootSelector + ":hover::after {",
                            "  opacity: 1 !important;",
                            "}"
                          ].join(" "),
                      (isStaticAnim || isUnleashed)
                        ? ""
                        : [
                            'html[data-shittim-hidden="1"] ' + sidebarRootSelector + "::before, " +
                              'html[data-shittim-hidden="1"] ' + sidebarRootSelector + "::after, " +
                              'html[data-shittim-anim-sleep="1"] ' + sidebarRootSelector + "::before, " +
                              'html[data-shittim-anim-sleep="1"] ' + sidebarRootSelector + "::after {",
                            "  animation-play-state: paused !important;",
                            "  will-change: auto !important;",
                            "}"
                          ].join(" "),
                      animMode === "lite"
                        ? "@media (prefers-reduced-motion: reduce) { " + sidebarRootSelector + ":hover::before, " + sidebarRootSelector + ":hover::after { animation-play-state: paused !important; } }"
                        : ""
                    ].join(" ")
                  : "",
                'div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *) [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-action-btn="1"]), [data-shittim-sidebar="1"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-action-btn="1"]), [data-testid="conversation-list-sidebar"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-action-btn="1"]), [data-testid="settings-sidebar"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-action-btn="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                newConvBtnSelector + " {",
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-campaign-text) !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 0.3px !important;",
                "  transition: transform 0.14s ease, color 0.15s ease !important;",
                "}",
                newConvBtnSelector + ":active {",
                "  transform: translateY(2px) scale(0.992) !important;",
                "}",
                newConvBtnSelector + "::before {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 0 6px !important;",
                "  z-index: -2 !important;",
                newBtnBeforeBg,
                "  transform: skewX(var(--shittim-skew)) !important;",
                "  border-radius: 5px !important;",
                "  transition: filter 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease !important;",
                "}",
                newConvBtnSelector + "::after {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 4px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  clip-path: polygon(7.5px 0, calc(100% - 1px) 0, calc(100% - 8.5px) 100%, 0 100%) !important;",
                "  border-radius: 4px !important;",
                newBtnAfterProps,
                "  transition: background-position 0.55s cubic-bezier(0.22, 1, 0.36, 1), filter 0.2s ease, opacity 0.2s ease !important;",
                "}",
                newConvBtnSelector + ":hover::before {",
                "  filter: brightness(1.06) saturate(1.05) !important;",
                "}",
                newConvBtnSelector + ":hover::after {",
                "  " + newBtnAfterHoverProps,
                "}",
                newConvBtnSelector + ":focus-visible::before {",
                "  box-shadow: var(--shittim-focus-ring) !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *) [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([data-shittim-new-conv="1"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]):not([data-shittim-project-folder="1"]):not([data-shittim-project-folder="1"] *):not([data-shittim-project-action="1"]):not([data-shittim-section-header="1"]):not([data-shittim-section-btn="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-capsule="1"] *):not([data-shittim-row-action-btn="1"]):not([data-shittim-row-mask-clear="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: background-color 0.15s ease, border-color 0.15s ease !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *) [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([data-shittim-new-conv="1"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]):not([data-shittim-project-folder="1"]):not([data-shittim-project-folder="1"] *):not([data-shittim-project-action="1"]):not([data-shittim-section-header="1"]):not([data-shittim-section-btn="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-capsule="1"] *):not([data-shittim-row-action-btn="1"]):not([data-shittim-row-mask-clear="1"]):is(:hover, :active) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)) :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [style*="linear-gradient"]):not([data-shittim-project-folder="1"]):not([data-shittim-section-header="1"]):not([data-shittim-sticky-pinned="1"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-action-btn="1"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row) :is(div, span):not(button):not([role="button"]):not([data-shittim-row-capsule="1"]):not([data-shittim-row-capsule="1"] *):not([data-shittim-row-action-btn="1"]):not(.agy-row-shortcut-badge):not(.agy-shortcut-keycap):not([data-testid="sidebar-row-shortcut-badge"]):not([data-selected="true"]):not([aria-selected="true"]):is([class~="bg-sidebar"], [class*="bg-sidebar/"], [class*="bg-background"], [class*="bg-popover"], [class*="bg-card"], [class*="bg-muted"], [class*="bg-secondary"], [class*="bg-accent"], [class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [class*="pointer-events-none"], [style*="linear-gradient"], [style*="background"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-row-mask-clear="1"], [data-shittim-row-mask-clear="1"]::before, [data-shittim-row-mask-clear="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-row-spacer="1"] {',
                "  display: none !important;",
                "}",
                '[data-shittim-row-capsule="1"] {',
                "  left: auto !important;",
                "  width: fit-content !important;",
                "  min-width: 0 !important;",
                "  height: auto !important;",
                "  min-height: 26px !important;",
                "  padding: 2px 3px !important;",
                "  align-items: center !important;",
                "  overflow: hidden !important;",
                "  box-sizing: border-box !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-row-capsule="1"][class*="absolute"] {',
                "  top: 50% !important;",
                "  bottom: auto !important;",
                "  transform: translateY(-50%) !important;",
                "}",
                '[data-shittim-row-capsule="1"]:not([class*="absolute"]) {',
                "  position: relative !important;",
                "  align-self: center !important;",
                "  margin-top: 0 !important;",
                "  margin-bottom: 0 !important;",
                "}",
                ':is([data-shittim-row-host="1"]:hover, [data-shittim-row-host="1"]:focus-within) [data-shittim-row-capsule-wrap="1"] {',
                "  z-index: 20 !important;",
                "}",
                ':is([data-shittim-row-host="1"]:hover, [data-shittim-row-host="1"]:focus-within) [data-shittim-row-capsule="1"],',
                '[data-shittim-row-capsule="1"]:is(:hover, :focus-within, [data-shittim-capsule-open="1"]) {',
                "  z-index: 20 !important;",
                "  background: var(--shittim-surface-capsule) !important;",
                "  background-color: var(--shittim-surface-capsule) !important;",
                "  border-color: var(--shittim-border) !important;",
                "}",
                '[data-shittim-row-capsule="1"] > :first-child {',
                "  margin-left: 0 !important;",
                "}",
                '[data-shittim-row-capsule="1"]::before, [data-shittim-row-capsule="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-shittim-row-capsule="1"] :is(button, [role="button"]) {',
                "  position: relative !important;",
                "  display: inline-flex !important;",
                "  align-items: center !important;",
                "  justify-content: center !important;",
                "  height: 20px !important;",
                "  min-height: 20px !important;",
                "  min-width: 24px !important;",
                "  padding: 0 5px !important;",
                "  box-sizing: border-box !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 4px !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.12s ease, color 0.12s ease !important;",
                "}",
                '[data-shittim-row-capsule="1"] :is(button, [role="button"]):is(:hover, :active, [data-state="open"], [aria-expanded="true"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  box-shadow: inset 0 0 0 1px var(--shittim-hairline) !important;",
                "}",
                '[data-shittim-row-capsule="1"] [data-shittim-row-action-next="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: 0 !important;",
                "  top: 50% !important;",
                "  transform: translateY(-50%) !important;",
                "  width: 1px !important;",
                "  height: 14px !important;",
                "  background-color: var(--shittim-hairline) !important;",
                "  pointer-events: none !important;",
                "  transition: opacity 0.12s ease !important;",
                "}",
                '[data-shittim-row-capsule="1"] [data-shittim-row-action-next="1"]:is(:hover, :active, [data-state="open"], [aria-expanded="true"])::before {',
                "  opacity: 0.2 !important;",
                "}",
                '[data-shittim-row-action-btn="1"] {',
                "  background: var(--shittim-surface-capsule) !important;",
                "  background-color: var(--shittim-surface-capsule) !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-row-action-btn="1"]:is(:hover, :active, [data-state="open"], [aria-expanded="true"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                '[data-sidebar-modifier-held="true"] :is([data-shittim-row-capsule="1"][data-shittim-shortcut-masked="1"], .agy-shortcut-masked-actions, [data-shittim-row-action-btn="1"][data-shittim-shortcut-masked="1"]) {',
                "  opacity: 0 !important;",
                "  visibility: hidden !important;",
                "  pointer-events: none !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)) :is(.agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  padding-left: 0 !important;",
                "  padding-right: 2px !important;",
                "  transition: opacity 0.12s ease !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)) .agy-shortcut-keycap {',
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace !important;',
                "  height: 18px !important;",
                "  padding: 0 6px !important;",
                "  border-radius: 4px !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, transparent 100%) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 1.5px 0 var(--shittim-hairline), 0 2px 6px rgba(8, 16, 48, 0.16) !important;",
                "  font-size: 10.5px !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 0.03em !important;",
                "  line-height: 1 !important;",
                "}",
                newConvBtnSelector + ' :is(.agy-shortcut-keycap, .agy-sidebar-shortcut-hint, [data-testid="new-conversation-shortcut"]) {',
                "  position: relative !important;",
                "  z-index: 2 !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  border-color: var(--shittim-border) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::before, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::after {',
                "  -webkit-mask-image: none !important;",
                "  mask-image: none !important;",
                "}",
                ':is([data-shittim-row-host="1"]:hover, [data-shittim-row-host="1"]:focus-within, [data-testid="conversation-row-sidebar"]:hover, .agy-sidebar-row:hover) > :is(div.grow.min-w-0, .grow.min-w-0, .truncate, [class*="truncate"]),',
                ':is([data-shittim-row-host="1"]:hover, [data-shittim-row-host="1"]:focus-within) :is([data-testid="conversation-row-sidebar"], .agy-sidebar-row) > :is(div.grow.min-w-0, .grow.min-w-0, .truncate, [class*="truncate"]) {',
                "  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 56px), transparent calc(100% - 50px)) !important;",
                "  mask-image: linear-gradient(to right, #000 calc(100% - 56px), transparent calc(100% - 50px)) !important;",
                "}",
                '[data-sidebar-modifier-held="true"] :is([data-testid="conversation-row-sidebar"], .agy-sidebar-row) > div.grow.min-w-0 {',
                "  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%) !important;",
                "  mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)) :is([class~="bg-sidebar-secondary"], [data-selected="true"], [aria-selected="true"]) {',
                useDecor
                  ? [
                      "  background-color: transparent !important;",
                      "  background-image: var(--shittim-selected-tri-svg), linear-gradient(90deg, var(--shittim-selected-start), var(--shittim-selected-end)) !important;",
                      "  background-size: 64px 32px, 100% 100% !important;",
                      "  background-position: right 8px center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background: linear-gradient(90deg, var(--shittim-selected-start), var(--shittim-selected-end)) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: inset 4px 0 0 var(--shittim-accent), var(--shittim-highlight-inset) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",

                /* 1b. 侧边栏分组标题栏（无框等宽小字 + 极细渐隐底线）与项目文件夹（极客微标流：无底板 + 发光菱形状态点 + 定制双色夏莱图标） */
                '[data-shittim-section-header="1"] {',
                "  background-color: transparent !important;",
                "  background-image: linear-gradient(90deg, var(--shittim-hairline) 0%, transparent 88%) !important;",
                "  background-size: 100% 1px !important;",
                "  background-position: left bottom !important;",
                "  background-repeat: no-repeat !important;",
                "}",
                '[data-shittim-section-label="1"] {',
                "  display: inline-flex !important;",
                "  align-items: center !important;",
                "  gap: 5px !important;",
                "  padding: 0 !important;",
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace !important;',
                "  font-size: 10.5px !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 1.1px !important;",
                "  text-transform: uppercase !important;",
                "  color: var(--shittim-section-title) !important;",
                "  background: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                useDecor
                  ? [
                      '[data-shittim-section-label="1"]::before {',
                      '  content: "" !important;',
                      "  display: inline-block !important;",
                      "  width: 6px !important;",
                      "  height: 7px !important;",
                      "  flex-shrink: 0 !important;",
                      "  background: linear-gradient(135deg, var(--shittim-accent) 0%, var(--shittim-accent-sub) 100%) !important;",
                      "  clip-path: polygon(0 0, 100% 50%, 0 100%) !important;",
                      "}"
                    ].join(" ")
                  : "",
                '[data-shittim-section-btn="1"] {',
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: color 0.14s ease, transform 0.12s ease !important;",
                "}",
                '[data-shittim-section-btn="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  border-radius: 4px !important;",
                "  transform: skewX(-10deg) !important;",
                "  background-color: transparent !important;",
                "  border: 1px solid transparent !important;",
                "  box-shadow: none !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                '[data-shittim-section-btn="1"]::after {',
                "  content: none !important;",
                "  display: none !important;",
                "}",
                '[data-shittim-section-btn="1"]:is(:hover, :active, :focus-visible, [data-state="open"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "}",
                '[data-shittim-section-btn="1"]:is(:hover, :focus-visible, [data-state="open"])::before {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-border) !important;",
                "  box-shadow: var(--shittim-highlight-inset), 0 0 8px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-section-btn="1"]:active {',
                "  transform: translateY(1px) scale(0.95) !important;",
                "}",
                '[data-shittim-section-new-btn="1"] {',
                "  color: var(--shittim-accent) !important;",
                "}",
                '[data-shittim-section-new-btn="1"]::before {',
                "  background-color: var(--shittim-accent-soft) !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-highlight-inset) !important;",
                "}",
                '[data-shittim-section-new-btn="1"]:is(:hover, :focus-visible, [data-state="open"])::before {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  background-image: linear-gradient(135deg, var(--shittim-selected-start) 0%, var(--shittim-accent-sub-soft) 100%) !important;",
                "  border-color: var(--shittim-border-active) !important;",
                "  box-shadow: var(--shittim-highlight-inset), 0 0 10px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-project-folder="1"] {',
                "  isolation: isolate !important;",
                "  contain: layout style;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-folder-text-closed) !important;",
                "  font-weight: 600 !important;",
                "  transition: color 0.14s ease !important;",
                "}",
                '[data-shittim-pos-rel="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-project-folder="1"]:is(:hover, :active) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-project-folder="1"] :is(button, [role="button"], div, span):not([data-shittim-project-action="1"]):not([data-shittim-folder-icon="1"]),',
                '[data-shittim-project-folder="1"] :is(button, [role="button"], div, span):not([data-shittim-project-action="1"]):not([data-shittim-folder-icon="1"]):is(:hover, :active, :focus) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-project-folder="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 4px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  border-radius: 4px !important;",
                "  transform: skewX(-10deg) !important;",
                "  overflow: hidden !important;",
                "  background-color: var(--shittim-folder-slant-bg) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-idle), linear-gradient(90deg, var(--shittim-folder-slant-tint) 0%, transparent 72%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint) 0%, transparent 72%) !important;",
                "  border: 1px solid var(--shittim-folder-slant-border-idle) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-folder-edge-closed) !important;",
                "  transition: background-color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"]::before {',
                "  background-color: var(--shittim-folder-slant-bg-open) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-active), linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 76%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 76%) !important;",
                "  border-color: var(--shittim-folder-slant-border-open) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-accent), var(--shittim-highlight-inset), 0 0 10px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-project-folder="1"]:is(:hover, :active)::before {',
                "  background-color: var(--shittim-surface-hover) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-active), linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 82%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 82%) !important;",
                "  border-color: var(--shittim-border) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-accent), inset 0 -1.5px 0 var(--shittim-accent-hud), var(--shittim-highlight-inset), 0 0 10px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-folder-icon="1"] {',
                "  width: 18px !important;",
                "  height: 18px !important;",
                "  min-width: 18px !important;",
                "  min-height: 18px !important;",
                "  flex-shrink: 0 !important;",
                "  background-color: transparent !important;",
                "  background-image: var(--shittim-folder-closed-svg) !important;",
                "  background-size: contain !important;",
                "  background-position: center center !important;",
                "  background-repeat: no-repeat !important;",
                isUnleashed
                  ? ("  filter: drop-shadow(0 0 4px " + (isNight ? "rgba(194, 168, 255, 0.56)" : "rgba(18, 138, 250, 0.44)") + ") !important;")
                  : "",
                "  transition: transform 0.16s ease !important;",
                "}",
                '[data-shittim-project-folder="1"] [data-shittim-folder-icon="1"] {',
                "  margin-left: 4px !important;",
                "}",
                '[data-shittim-folder-icon="1"] > * {',
                "  opacity: 0 !important;",
                "  visibility: hidden !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"] [data-shittim-folder-icon="1"] {',
                "  background-image: var(--shittim-folder-open-svg) !important;",
                "}",
                '[data-shittim-project-folder="1"]:hover [data-shittim-folder-icon="1"] {',
                "  transform: scale(1.06) !important;",
                "}",
                '[data-shittim-project-action="1"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: 4px !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease !important;",
                "}",
                '[data-shittim-project-action="1"]::before, [data-shittim-project-action="1"]::after {',
                "  content: none !important;",
                "  display: none !important;",
                "}",
                '[data-shittim-project-action="1"]:is(:hover, :focus-visible, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "}",
                '[data-shittim-sticky-pinned="1"], [data-shittim-sticky-pinned="1"][data-shittim-project-folder="1"], [data-shittim-sticky-pinned="1"][data-shittim-section-header="1"] {',
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background-color: transparent !important;",
                "  background-image: linear-gradient(180deg, var(--shittim-surface-sticky-mask) 0%, var(--shittim-surface-sticky-mask) 80%, var(--shittim-surface-sticky-mid) 100%) !important;",
                "  background-size: 100% 100% !important;",
                "  background-position: 0 0 !important;",
                "  background-repeat: no-repeat !important;",
                "  box-shadow: 0 -4px 0 0 var(--shittim-surface-sticky-mask), inset 0 -1px 0 var(--shittim-hairline) !important;",
                "  z-index: 8 !important;",
                "}",
                '[data-shittim-sticky-pinned="1"]::after {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: 0 !important;",
                "  right: 0 !important;",
                "  top: 100% !important;",
                "  height: 14px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  background: linear-gradient(180deg, var(--shittim-surface-sticky-mid) 0%, var(--shittim-surface-sticky-soft) 46%, var(--shittim-surface-sticky-fade) 100%) !important;",
                "}",

                /* 2. 底部输入框与交互接管卡片（8px 利落高实 BA 卡，移除四角 HUD 括号与刻度，让位 15 枚手绘涂鸦） */
                ':is(.surface-composer, .agy-takeover-frame, [data-testid="interaction-takeover-card"], [data-testid="agent-input-box"] [class~="bg-card-border"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]):not([role="listbox"]):not([role="menu"]):not([role="dialog"]):not([data-radix-popper-content-wrapper])) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  padding: 0 !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  overflow: visible !important;",
                "  box-shadow: none !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])) {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1.5px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  overflow: visible !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-composer) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-composer) !important;",
                "  transition: border-color 0.18s ease, box-shadow 0.18s ease !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):is(:hover, :active, :focus) {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):focus-within {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "  background-image: linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 72%, var(--shittim-accent-sub) 100%) !important;",
                "  background-size: 100% 2px !important;",
                "  background-position: top center !important;",
                "  background-repeat: no-repeat !important;",
                "  border-color: var(--shittim-border-active) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-focus-ring), var(--shittim-shadow-md) !important;",
                "}",
                '[data-testid="input-box-bottom-toolbar"] {',
                "  background-image: none !important;",
                "  border-top: 1px solid var(--shittim-hairline) !important;",
                "}",
                '.surface-composer [data-testid="running-items-panel"].grid-rows-\[1fr\] > div > div, .surface-composer > :has(> [data-testid="input-box-bottom-toolbar"]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  margin-bottom: 6px !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-testid="agent-input-box"] :is(form, [contenteditable="true"], textarea, input, [class*="bg-muted"]:not(button):not([role="button"]), [class*="bg-accent"]:not(button):not([role="button"])):is(*, :hover, :active, :focus) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-testid="agent-input-box"] :is(textarea, input, [contenteditable="true"]) {',
                "  color: var(--shittim-text-primary) !important;",
                "  caret-color: var(--shittim-accent) !important;",
                "}",
                '[data-testid="agent-input-box"] :is(textarea, input)::placeholder {',
                "  color: var(--shittim-text-muted) !important;",
                "}",

                /* 3. L1 壳层清透（2.32.2 .agy-inset-shell 等）+ 新会话主页夏莱水印 + L2 用户气泡（BA 实卡右上尖角） */
                'html body :is(.agy-shell, .agy-inset-shell, .agy-sheet, .agy-sheet[data-sheet-inset], .browser-hole-opaque, .browser-hole-ancestor, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"], [data-split-sash], [data-testid="tiling-splitter"] > [data-splitter-band], .agy-home, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]), html body [class*="bg-background"]:not([role="dialog"]):not([role="menu"]):not([role="listbox"]):not([class*="bg-card"]):not(.agy-scroll-bottom), html body [class*="bg-content"], html body [class*="bg-editor"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '.agy-sheet[data-sheet-inset] [data-main-content-body]::before, .agy-sheet[data-sheet-inset] [data-main-content-body]::after, [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane]::before, [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane]::after, .agy-inset-shell [data-side-panel-body]::before, .agy-inset-shell [data-side-panel-body]::after {',
                "  display: none !important;",
                "  content: none !important;",
                "  background: none !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                'div[role="article"].sticky, div[role="article"][aria-label="User message"], div[role="article"]:has([data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble), div[data-testid="conversation-view"] .sticky.top-0, .md-sticky-message-bleed, div[data-testid="conversation-view"] :is([class*="sticky"], [class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-background"], [class*="via-background"], [style*="linear-gradient"]):not(button):not([role="button"]):not([data-testid="user-message-bubble"]):not([class~="bg-card"]):not(.agy-scroll-bottom) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                '.md-sticky-message-bleed::before, .md-sticky-message-bleed::after, [role="article"][aria-label="User message"]::before, [role="article"][aria-label="User message"]::after, [role="article"]:has([data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble)::before, [role="article"]:has([data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble)::after {',
                "  display: none !important;",
                "  content: none !important;",
                "  background: none !important;",
                "  background-image: none !important;",
                "}",
                '[class*="user-input-step"], [class*="user-input-step"] > div:not([data-testid="user-message-bubble"]):not([class~="bg-card"]), [data-testid="user-input-step"], [data-testid="user-input-step"] > div:not([data-testid="user-message-bubble"]):not([class~="bg-card"]), body .agy-user-bubble-frame, body [class*="group/user-input-step"] [class*="bg-card-border"], body [data-testid="user-input-step"] [class*="bg-card-border"], [data-testid="user-input-step"] [data-testid="lifted-context-menu-trigger"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                ':is(.agy-user-bubble, [data-testid="user-message-bubble"], [data-testid="user-input-step"] [data-testid="lifted-context-menu-trigger"] > [class~="bg-card"], [class*="group/user-input-step"] [class*="bg-card-border"] > [class~="bg-card"], [data-testid="user-input-step"] [class*="bg-card-border"] > [class~="bg-card"]) {',
                "  background-color: var(--shittim-surface-bubble) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: 8px 2px 8px 8px !important;",
                "  box-shadow: inset -3px 0 0 var(--shittim-accent), var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '.agy-user-bubble-card .user-input-buttons-container {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",

                /* 4. 轻卡片通透流（AI 回复轻底无框 + 左侧 3px 引导线）+ 产物实卡 + 右侧双翼面板（联邦学生会水印） */
                ':is([data-markdown-root], div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [class*="prose"], [data-bubble-side="agent"] > div):not(label) {',
                "  background-color: var(--shittim-surface-read) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: none !important;",
                "  border-radius: 4px 8px 8px 4px !important;",
                "  padding: 12px 16px 12px 18px !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-persona-ring) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                ':is([data-markdown-root], .leading-relaxed, [class*="prose"], .agy-user-bubble, [data-testid="user-message-bubble"], [data-testid="user-input-step"], [class*="user-input-step"], [role="article"][aria-label="User message"], [role="article"]:has([data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble), .agy-takeover-card, .artifact-card, .agy-card, .agy-callout, .agy-tip-card) :is([data-markdown-root], .leading-relaxed, [class*="prose"]), label.leading-relaxed {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  padding: 0 !important;",
                "}",

                /* 4a. Markdown 表格：收进回复卡片内对齐（通透透明底 + 细发丝边框，超宽时内部横向滚动，绝不切穿左紫线） */
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) :is(div, section):has(table) {',
                "  margin-left: 0 !important;",
                "  margin-right: 0 !important;",
                "  padding-left: 0 !important;",
                "  padding-right: 0 !important;",
                "  left: auto !important;",
                "  right: auto !important;",
                "  transform: none !important;",
                "  width: 100% !important;",
                "  min-width: 0 !important;",
                "  max-width: 100% !important;",
                "  overflow-x: auto !important;",
                "  overflow-y: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  box-sizing: border-box !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table {',
                "  width: 100% !important;",
                "  min-width: 100% !important;",
                "  max-width: none !important;",
                "  margin: 8px 0 !important;",
                "  left: auto !important;",
                "  right: auto !important;",
                "  transform: none !important;",
                "  table-layout: auto !important;",
                "  border-collapse: separate !important;",
                "  border-spacing: 0 !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  background-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(th, td) {',
                "  border-top: none !important;",
                "  border-left: none !important;",
                "  border-right: 1px solid var(--shittim-hairline) !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(th, td):last-child {',
                "  border-right: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead th, tr:first-child > th) {',
                "  background-color: transparent !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  font-weight: 600 !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table tbody tr:last-child :is(th, td), div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table > tr:last-child > :is(th, td) {',
                "  border-bottom: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead tr:first-child > th:first-child, > tr:first-child > th:first-child) {',
                "  border-top-left-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead tr:first-child > th:last-child, > tr:first-child > th:last-child) {',
                "  border-top-right-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(tbody tr:last-child > :is(th, td):first-child, > tr:last-child > :is(th, td):first-child) {',
                "  border-bottom-left-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(tbody tr:last-child > :is(th, td):last-child, > tr:last-child > :is(th, td):last-child) {',
                "  border-bottom-right-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table tbody tr:hover td {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                ':is(.artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, div[data-testid="conversation-view"] .agy-pill.surface-opaque) {',
                "  background-color: var(--shittim-surface-card-solid) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                activeClueBrUrl
                  ? [
                      ":is(.artifact-card, .agy-card, .agy-callout, .agy-tip-card) {",
                      '  background-image: url("' + activeClueBrUrl + '") !important;',
                      "  background-size: 96px auto !important;",
                      "  background-position: right bottom !important;",
                      "  background-repeat: no-repeat !important;",
                      "}"
                    ].join(" ")
                  : "",
                ':is(.animate-overview-panel, .agy-inset-shell [data-side-panel-body]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                buildLayeredBgProps(rightPanelBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[class~="bg-card"] [class~="bg-card"]:not(button):not([role="button"]):not(a):not(.agy-overlay):not(.surface-glass):not([role="menu"]):not([role="listbox"]):not([role="dialog"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",

                /* 4b. Worked / Thought / Thinking / Working 步骤区：差异化「什亭 OS 轨迹日志」轻风格，严格仅命中步骤折叠触发器与思考/工作状态，不误伤内部工具调用与文件芯片按钮 */
                'div[data-testid="conversation-view"] :is(button, [role="button"], summary):is([data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-step-trigger="1"]):not([data-testid="user-message-bubble"]):not(.agy-user-bubble) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-trace-rail) !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.15s ease, box-shadow 0.15s ease, color 0.15s ease !important;",
                "}",
                'div[data-testid="conversation-view"] :is(button, [role="button"], summary):is([data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-step-trigger="1"]):not([data-testid="user-message-bubble"]):not(.agy-user-bubble):is(:hover, :active, [aria-expanded="true"], [data-state="open"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-trace-rail-active) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'div[data-testid="conversation-view"] [data-shittim-step-status="1"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-left: 2px solid var(--shittim-trace-rail) !important;",
                "  border-radius: 0 !important;",
                "  padding: 2px 8px 2px 10px !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-testid="worked-for-collapsible"], [data-testid*="worked-for" i], [data-testid*="thinking" i]:not([data-testid="thinking-collapsible-trigger"]), [data-testid="thinking-collapsible-trigger"] + *, [data-testid*="working" i], [data-testid="tool-group-collapsible"], [data-shittim-step-block="1"], [data-shittim-step-body="1"]):is([data-markdown-root], div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [class*="prose"], [data-bubble-side="agent"] > div),',
                'div[data-testid="conversation-view"] :is([data-testid="worked-for-collapsible"], [data-testid*="worked-for" i], [data-testid*="thinking" i]:not([data-testid="thinking-collapsible-trigger"]), [data-testid="thinking-collapsible-trigger"] + *, [data-testid*="working" i], [data-testid="tool-group-collapsible"], [data-shittim-step-block="1"], [data-shittim-step-body="1"]) :is([data-markdown-root], div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [class*="prose"], [data-bubble-side="agent"] > div):not(label):not([data-shittim-step-status="1"]) {',
                "  background-color: var(--shittim-surface-trace) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  border: none !important;",
                "  border-left: 1.5px dashed var(--shittim-trace-rail) !important;",
                "  border-radius: 0 6px 6px 0 !important;",
                "  padding: 6px 10px 6px 12px !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"] + *, [data-testid="tool-group-collapsible"], [data-shittim-step-block="1"], [data-shittim-step-body="1"]) :is([data-markdown-root], .leading-relaxed, [class*="prose"]) :is([data-markdown-root], .leading-relaxed, [class*="prose"]),',
                'div[data-testid="conversation-view"] :is([data-testid="thinking-collapsible-trigger"], [data-shittim-step-trigger="1"]):is([data-markdown-root], div.leading-relaxed, [class*="prose"]),',
                'div[data-testid="conversation-view"] :is([data-testid="thinking-collapsible-trigger"], [data-shittim-step-trigger="1"]) :is([data-markdown-root], div.leading-relaxed, [class*="prose"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-left: none !important;",
                "  border-radius: 0 !important;",
                "  padding: 0 !important;",
                "  box-shadow: none !important;",
                "}",

                /* 5. 代码块与行内代码（高实 BA 代码块 + 顶部 2px 强调线） */
                ':is([class*="code-block"]:not(.code-block), pre > div[class*="rounded-xl"][class*="bg-muted"], pre > div[class*="rounded-lg"][class*="bg-muted"], .leading-relaxed div[class*="rounded-xl"][class*="bg-muted"], .leading-relaxed div[class*="rounded-lg"][class*="bg-muted"], pre > code:only-child) {',
                "  background-color: var(--shittim-surface-code) !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: inset 0 2px 0 var(--shittim-accent), var(--shittim-shadow-sm) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'html body :is([class*="code-block"]:not(.code-block), div[class*="rounded-xl"][class*="bg-muted"], div[class*="rounded-lg"][class*="bg-muted"]) :is(pre, .code-block, pre > code:only-child) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                'div[data-testid="conversation-view"] :not(pre) > code {',
                "  background-color: var(--shittim-inline-code-bg) !important;",
                "  color: var(--shittim-inline-code-text) !important;",
                "  border-radius: 4px !important;",
                "  padding: 1px 5px !important;",
                "}",

                /* 6. L4 浮层（高实磨砂玻璃 + 菜单左竖条悬停 + 弹窗顶部节奏条与 ClueSearch 角纹 + 空壳/关闭态强制隔离） */
                ':is([role="menu"]:not(:empty), [role="listbox"]:not(:empty), [role="dialog"], [role="alertdialog"], [role="tooltip"]:not(span):not(:empty), .surface-glass, [data-radix-popper-content-wrapper] > *:not(:empty), [data-side]:not(:empty), [class*="bg-popover"]:not(:empty))' + popupOpenGuard + ' {',
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  backdrop-filter: var(--shittim-blur-float) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-float) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "}",
                '[role="dialog"]' + popupOpenGuard + ', [data-shittim-settings-modal="1"] {',
                buildLayeredBgProps(dialogBgLayers).join(" "),
                "}",
                '[data-shittim-settings-modal="1"] {',
                "  background-color: var(--shittim-surface-popup) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  backdrop-filter: var(--shittim-blur-float) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-float) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "}",
                ':is([data-radix-popper-content-wrapper], [role="tooltip"], [data-side]) :is([class*="bg-popover"], [class*="bg-card"], [class*="bg-background"], [class*="bg-muted"], [data-side]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '[data-radix-popper-content-wrapper] span[role="tooltip"] {',
                "  background: transparent !important;",
                "  border: 0 !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                ':is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"]):hover, :is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"])[data-highlighted] {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",
                ':is([role="menu"], [role="listbox"], [role="tooltip"]:not(span), [data-radix-popper-content-wrapper] > *, [data-side], [class*="bg-popover"]):is(:empty, [data-state="closed"], [data-closed], [hidden], [aria-hidden="true"], [data-shittim-popup-empty="1"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border: 0 !important;",
                "  box-shadow: none !important;",
                "}",
                ':is([role="menu"], [role="listbox"], [role="tooltip"]:not(span), [data-radix-popper-content-wrapper] > *, [data-side], [class*="bg-popover"]):is(:empty, [data-shittim-popup-empty="1"]) {',
                "  padding: 0 !important;",
                "  min-height: 0 !important;",
                "  height: 0 !important;",
                "  overflow: hidden !important;",
                "  pointer-events: none !important;",
                "}",
                '[data-shittim-popup-stale="1"] {',
                "  display: none !important;",
                "  pointer-events: none !important;",
                "}",
                'html body :is([data-radix-popper-content-wrapper], [role="listbox"]:not(:empty), [role="menu"]:not(:empty), [role="tooltip"]:not(span):not(:empty))' + popupOpenGuard + ' {',
                "  z-index: 2147483640 !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]):not(:empty) {',
                "  z-index: 2147483640 !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                (isLite ? "" : "  backdrop-filter: var(--shittim-blur-float) !important; -webkit-backdrop-filter: var(--shittim-blur-float) !important;"),
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]) :is(button, a, [role="button"], [role="menuitem"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]) :is(button, a, [role="button"], [role="menuitem"]):is(:hover, [data-highlighted], :focus-visible) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",

                /* 7. 主/次文字颜色与强制日/夜反向模式文字兜底 */
                ':root[data-shittim-mismatch="1"] :is(div[data-testid="conversation-view"], [data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), [data-side-panel-body], [data-testid="agent-input-box"]) :where(span, div, p, li, h1, h2, h3, h4, h5, h6, label, strong, em, td, th):not(pre *):not(code *) {',
                "  color: var(--shittim-text-primary) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), div[data-testid="conversation-view"], [data-side-panel-body], [data-testid="agent-input-box"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [data-side]) :is([class*="text-foreground"], h1, h2, h3, h4, h5, h6, p, li, label) {',
                "  color: var(--shittim-text-primary) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), div[data-testid="conversation-view"], [data-side-panel-body], [data-testid="agent-input-box"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [data-side]) :is([class*="text-muted-foreground"], [class*="text-secondary"]) {',
                "  color: var(--shittim-text-secondary) !important;",
                "}",
                'div[data-testid="conversation-view"] {',
                "  color: var(--shittim-text-primary) !important;",
                "  text-shadow: none;",
                "}",
                '[data-shittim-section-label="1"] {',
                "  color: var(--shittim-section-title) !important;",
                "}",
                '[data-shittim-project-folder="1"], [data-shittim-project-folder="1"] :is(button, span, div):not([data-shittim-project-action="1"]):not([data-shittim-project-action="1"] *) {',
                "  color: var(--shittim-folder-text-closed) !important;",
                "  font-weight: 600 !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"], [data-shittim-project-folder="1"][data-shittim-folder-open="1"] :is(button, span, div):not([data-shittim-project-action="1"]):not([data-shittim-project-action="1"] *) {',
                "  color: var(--shittim-folder-text-open) !important;",
                "  font-weight: 600 !important;",
                "}",
                newConvBtnSelector + ", " + newConvBtnSelector + " :is(span, div, svg, path) {",
                "  color: var(--shittim-campaign-text) !important;",
                "}",

                /* 8. Settings 分段胶囊切换按钮（日间晴空蓝 / 夜间星海紫高实主题胶囊） */
                '[data-shittim-capsule-track="1"] {',
                "  background-color: " + (isNight ? "rgba(18, 12, 46, 0.72)" : "rgba(18, 138, 250, 0.10)") + " !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: 9999px !important;",
                "  box-shadow: inset 0 1px 2px " + (isNight ? "rgba(4, 2, 16, 0.45)" : "rgba(18, 96, 176, 0.10)") + " !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "  border-radius: 9999px !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]):is(button, [role="radio"], [role="tab"]) :is(span, svg, div) {',
                "  color: inherit !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]):hover {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-capsule-track="1"]:not([data-shittim-capsule-has-thumb="1"]) [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"], [data-shittim-capsule-track="1"] [data-shittim-capsule-thumb="1"] {',
                "  background-color: " + (isNight ? "#8E6BFF" : "#128AFA") + " !important;",
                "  background-image: " + (isNight ? "linear-gradient(135deg, #A384FF 0%, #7C5CE6 100%)" : "linear-gradient(135deg, #2CA8FF 0%, #128AFA 100%)") + " !important;",
                "  border: 1px solid " + (isNight ? "rgba(226, 210, 255, 0.36)" : "rgba(255, 255, 255, 0.45)") + " !important;",
                "  border-radius: 9999px !important;",
                "  box-shadow: " + (isNight ? "inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 2px 8px rgba(124, 92, 230, 0.42)" : "inset 0 1px 0 rgba(255, 255, 255, 0.48), 0 2px 6px rgba(18, 138, 250, 0.30)") + " !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"] {',
                "  color: #FFFFFF !important;",
                "  font-weight: 600 !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"] :is(span, svg, div) {',
                "  color: #FFFFFF !important;",
                "}"
              ];

              const nextCss = rules.filter(Boolean).join(" ");
              if (styleEl.textContent !== nextCss) {
                styleEl.textContent = nextCss;
              }
            };

            const detectIsDarkTheme = (hostIsDarkHint) => {
              const rootEl = document.documentElement;
              const attrTheme = (
                rootEl.getAttribute("data-theme") ||
                rootEl.getAttribute("data-color-mode") ||
                rootEl.className ||
                document.body?.getAttribute("data-theme") ||
                document.body?.className ||
                ""
              ).toLowerCase();
              if (attrTheme.includes("light")) return false;
              if (attrTheme.includes("dark")) return true;

              const rootStyle = getComputedStyle(rootEl);
              const bgVar = (rootStyle.getPropertyValue("--background") || "").trim();
              if (bgVar) {
                const hexM = bgVar.match(/^#([0-9a-f]{6})$/i);
                if (hexM) {
                  const n = parseInt(hexM[1], 16);
                  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
                  return lum < 0.5;
                }
                const bgRgba = parseRgba(bgVar);
                if (bgRgba && bgRgba.a > 0.1) {
                  const lum = (0.299 * bgRgba.r + 0.587 * bgRgba.g + 0.114 * bgRgba.b) / 255;
                  return lum < 0.5;
                }
              }
              const scheme = (rootStyle.colorScheme || "").toLowerCase();
              if (scheme === "light") return false;
              if (scheme === "dark") return true;

              const candidates = [
                document.getElementById("root")?.firstElementChild,
                document.getElementById("root"),
                document.body?.firstElementChild,
                document.body,
                rootEl
              ];
              for (const el of candidates) {
                if (!el || el.id === "shittim-arona-bg-layer") continue;
                const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                if (rgba && rgba.a > 0.1) {
                  const lum = (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255;
                  return lum < 0.5;
                }
              }

              if (typeof hostIsDarkHint === "boolean") {
                return hostIsDarkHint;
              }

              const fgSource = document.body || rootEl;
              if (fgSource) {
                const fgRgba = parseRgba(getComputedStyle(fgSource).color);
                if (fgRgba) {
                  const fgLum = (0.299 * fgRgba.r + 0.587 * fgRgba.g + 0.114 * fgRgba.b) / 255;
                  if (fgLum > 0.55) return true;
                  if (fgLum < 0.45) return false;
                }
              }

              return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
            };

            const CONVERSATION_CONTENT_EXCLUDE_SEL =
              '[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [role="article"], [data-markdown-root], [data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"]';
            const SIDEBAR_SEMANTIC_SEL =
              '[data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)';
            const TOPBAR_HOST_BOUNDARY_SEL =
              '.agy-shell, .agy-inset-shell, .agy-sheet, .agy-home, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], [role="navigation"]';
            const FLOATING_OVERLAY_EXCLUDE_SEL =
              '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]';

            const isInsideScrollableContainer = (node, getCs = getComputedStyle) => {
              let p = node ? node.parentElement : null;
              for (let d = 0; p && d < 8 && p !== document.body && p !== document.documentElement; d += 1, p = p.parentElement) {
                const oy = getCs(p).overflowY;
                if (oy === "auto" || oy === "scroll" || oy === "overlay") {
                  return true;
                }
              }
              return false;
            };

            const isValidTopbarCandidate = (el, rect, vw, getCs = getComputedStyle) => {
              if (!el || el.nodeType !== 1 || !rect) return false;
              if (el.id === "root" || el.id === "shittim-arona-bg-layer" || el.classList.contains("agy-shell")) return false;
              // 必须位于视口顶部正区间，防止滚出视口上方导致 rect.top < 0 的历史对话短消息被误判为顶栏
              if (rect.top < -4 || rect.top > 10 || rect.bottom <= 12) return false;
              if (rect.height < 24 || rect.height > 56 || rect.width < vw * 0.55) return false;
              if (el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) return false;
              if (el.closest(SIDEBAR_SEMANTIC_SEL)) return false;
              if (el.closest(FLOATING_OVERLAY_EXCLUDE_SEL)) return false;
              if (isInsideScrollableContainer(el, getCs)) return false;
              return true;
            };

            const markTopbarHostWrappers = (topbarTarget) => {
              document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((node) => {
                node.removeAttribute("data-shittim-topbar-host");
              });
              if (!topbarTarget || !topbarTarget.isConnected) return;
              // 仅给顶栏上方最多 2 层、高度 ≤64px 且非外壳/非滚动区的薄包装层抬升 z-index，避免污染 .agy-shell 或滚动容器
              let host = topbarTarget.parentElement;
              for (let d = 0; host && d < 2 && host !== document.body && host !== document.documentElement && host.id !== "root"; d += 1, host = host.parentElement) {
                if (host.matches(TOPBAR_HOST_BOUNDARY_SEL)) break;
                if (
                  host.querySelector(SIDEBAR_SEMANTIC_SEL) ||
                  host.querySelector('[data-shittim-sidebar="1"], [data-main-content-body], [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]')
                ) {
                  break;
                }
                const hCs = getComputedStyle(host);
                if (hCs.overflowY === "auto" || hCs.overflowY === "scroll" || hCs.overflowY === "overlay") break;
                const hr = host.getBoundingClientRect();
                if (hr.top < -4 || hr.top > 12 || hr.height < 24 || hr.height > 64) break;
                host.setAttribute("data-shittim-topbar-host", "1");
              }
            };

            const isValidSidebarFallbackCandidate = (el, rect, vh) => {
              if (!el || el.nodeType !== 1 || !rect) return false;
              if (rect.left > 32 || rect.left < -16) return false;
              if (rect.top < -4 || rect.top > 96) return false;
              if (rect.width < 150 || rect.width > 480 || rect.height < vh * 0.45) return false;
              if (el.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) return false;
              if (
                el.matches(
                  '.agy-shell, .agy-inset-shell, .agy-sheet, .agy-home, [data-tiling-pane], [data-pane-id], [data-shittim-topbar="1"], [data-shittim-topbar-host="1"]'
                )
              ) {
                return false;
              }
              if (el.querySelector('[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="agent-input-box"]')) {
                return false;
              }
              if (el.closest(FLOATING_OVERLAY_EXCLUDE_SEL)) return false;
              return true;
            };

            const collectUiTargets = () => {
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const targets = new Set();
              const sidebarItems = new Set();
              const fullWrappers = new Set();
              const stickyWrappers = new Set();
              // 单次扫描局部只读缓存与待写内存态，杜绝扫描期读写交错并严格禁止跨次缓存
              const rectCache = new Map();
              const csCache = new Map();
              const rgbaMap = new Map();
              const getRectCached = (el) => {
                let r = rectCache.get(el);
                if (!r) {
                  r = el.getBoundingClientRect();
                  rectCache.set(el, r);
                }
                return r;
              };
              const getCsCached = (el) => {
                let cs = csCache.get(el);
                if (!cs) {
                  cs = getComputedStyle(el);
                  csCache.set(el, cs);
                }
                return cs;
              };
              const pendingSidebarEls = new Set();
              const pendingSidebarNeedsRel = new Map();
              const pendingTopbarControls = new Set();
              const pendingTopbarClearControls = new Set();
              const pendingTopbarHosts = new Set();
              let pendingTopbarEl = null;
              let pendingTopbarPrevEl = null;
              let pendingTopbarEmptyCenter = false;
              let pendingRootEl = null;
              let pendingRootNeedsRel = false;
              let topbarAssigned = false;
              let hasVisibleSemanticSidebar = false;

              const isPendingTopbarOrInside = (node) =>
                Boolean(pendingTopbarEl && (node === pendingTopbarEl || pendingTopbarEl.contains(node)));
              const isPendingTopbarOrHost = (node) =>
                Boolean(node === pendingTopbarEl || pendingTopbarHosts.has(node));
              const isPendingTopbarControl = (node) =>
                Boolean(pendingTopbarControls.has(node) && !pendingTopbarClearControls.has(node));
              const isInPendingSidebar = (node) => {
                for (const sb of pendingSidebarEls) {
                  if (node === sb || sb.contains(node)) return true;
                }
                return false;
              };

              const root = document.getElementById("root") || (document.body ? document.body.children[1] : null);
              if (root && root.id !== "shittim-arona-bg-layer") {
                pendingRootEl = root;
                pendingRootNeedsRel = getCsCached(root).position === "static";
                fullWrappers.add(root);
              }

              const isSkippedTag = (el) => {
                const tag = el.tagName;
                return (
                  tag === "HTML" || tag === "BODY" || tag === "SCRIPT" || tag === "STYLE" ||
                  tag === "SVG" || tag === "PATH" || tag === "IMG" || tag === "BUTTON" ||
                  tag === "INPUT" || tag === "SELECT" || tag === "A"
                );
              };

              const addPanelAndInnerLayers = (panelEl, panelRect, isLeftSidebar) => {
                // 语义侧栏及其全部后代均受 isProtectedSurface 保护，仅标记侧栏根节点并跳过必被丢弃的子树遍历
                if (isLeftSidebar && panelEl.matches(SIDEBAR_SEMANTIC_SEL)) {
                  pendingSidebarEls.add(panelEl);
                  pendingSidebarNeedsRel.set(panelEl, getCsCached(panelEl).position === "static");
                  return;
                }

                targets.add(panelEl);
                const panelRgba = parseRgba(getCsCached(panelEl).backgroundColor);
                if (panelRgba) rgbaMap.set(panelEl, panelRgba);
                panelEl.querySelectorAll("div, aside, nav, section, header, footer, ul").forEach((child) => {
                  if (isSkippedTag(child)) return;
                  const cRect = getRectCached(child);
                  if (cRect.width < panelRect.width * 0.55 && cRect.height < panelRect.height * 0.4) return;
                  const cRgba = parseRgba(getCsCached(child).backgroundColor);
                  if (cRgba) {
                    targets.add(child);
                    rgbaMap.set(child, cRgba);
                  }
                });

                if (isLeftSidebar) {
                  pendingSidebarEls.add(panelEl);
                  pendingSidebarNeedsRel.set(panelEl, getCsCached(panelEl).position === "static");
                  panelEl.querySelectorAll("button, a, [role='button'], div").forEach((item) => {
                    const iRect = getRectCached(item);
                    if (iRect.width < panelRect.width * 0.48 || iRect.height < 22 || iRect.height > 64) return;
                    const iRgba = parseRgba(getCsCached(item).backgroundColor);
                    if (iRgba) {
                      sidebarItems.add(item);
                      rgbaMap.set(item, iRgba);
                    }
                  });
                }
              };

              // 0. 优先按官方语义锚点识别可见左侧边栏，避免窄竖屏/侧栏收起态下几何扫描误伤对话流
              document.querySelectorAll(SIDEBAR_SEMANTIC_SEL).forEach((sb) => {
                if (sb.parentElement && sb.parentElement.closest(SIDEBAR_SEMANTIC_SEL)) return;
                const sbCs = getCsCached(sb);
                if (sbCs.display === "none" || sbCs.visibility === "hidden") return;
                const sbRect = getRectCached(sb);
                if (sbRect.width < 120 || sbRect.height < vh * 0.35 || sbRect.right <= 0) return;
                addPanelAndInnerLayers(sb, sbRect, true);
                hasVisibleSemanticSidebar = true;
              });

              // 1. 定位对话输入框外层卡片容器及其内部背景层
              document.querySelectorAll("textarea, [contenteditable='true']").forEach((inputEl) => {
                const inputRgba = parseRgba(getCsCached(inputEl).backgroundColor);
                if (inputRgba) {
                  targets.add(inputEl);
                  rgbaMap.set(inputEl, inputRgba);
                }
                const chain = [];
                let p = inputEl.parentElement;
                for (let depth = 0; p && depth < 7 && p !== document.body; depth += 1, p = p.parentElement) {
                  const rect = getRectCached(p);
                  if (rect.width < 180 || rect.height < 36 || rect.height > 420) continue;
                  const cs = getCsCached(p);
                  const rgba = parseRgba(cs.backgroundColor);
                  if (rgba) {
                    chain.push({ node: p, rgba });
                  }
                  const br = parseFloat(cs.borderTopLeftRadius) || 0;
                  if (rgba && (br >= 6 || p.tagName === "FORM")) {
                    for (let ci = 0; ci < chain.length; ci += 1) {
                      targets.add(chain[ci].node);
                      rgbaMap.set(chain[ci].node, chain[ci].rgba);
                    }
                    break;
                  }
                }
              });

              // 2. 扫描布局容器：全屏底色透出 + 左侧边栏 + 右侧 Overview + 中间对话气泡及外层黑边
              // 前置廉价属性/祖先短路：同时跳过必被 isProtectedSurface 丢弃的语义侧栏与浮层子树，大幅降低同步回流开销
              const FAST_SKIP_ANCESTOR_SEL =
                '[data-testid="custom-window-controls"], [data-window-controls], [data-shittim-topbar="1"], [data-markdown-root], pre, code, table, .shittim-gemini-header, [data-shittim-project-folder="1"], ' +
                SIDEBAR_SEMANTIC_SEL + ", " + FLOATING_OVERLAY_EXCLUDE_SEL;
              const SHELL_WRAPPER_SEL =
                '.agy-shell, .agy-inset-shell, .agy-sheet, .browser-hole-opaque, .browser-hole-ancestor, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"], [data-split-sash], .agy-home, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]';
              const allEls = document.body
                ? document.body.querySelectorAll("div, aside, section, nav, main, header, footer, article, ul, form")
                : [];
              // 利用 querySelectorAll 严格 DOM 前序特性，对已命中的排除子树直接以原生 Node.contains 短路跳过数千后代
              let skippedSubtreeRoot = null;
              allEls.forEach((el) => {
                if (skippedSubtreeRoot) {
                  if (skippedSubtreeRoot.contains(el)) return;
                  skippedSubtreeRoot = null;
                }
                if (
                  isSkippedTag(el) ||
                  el.tagName === "TEXTAREA" ||
                  el.id === "shittim-arona-bg-layer" ||
                  el.classList.contains("shittim-composer-doodles") ||
                  el.classList.contains("shittim-doodle-item") ||
                  el.classList.contains("shittim-menu-crayon-layer") ||
                  el.classList.contains("shittim-crayon-sticker") ||
                  el.classList.contains("shittim-panel-crayon-peek")
                ) {
                  return;
                }
                if (isPendingTopbarOrInside(el)) {
                  skippedSubtreeRoot = pendingTopbarEl;
                  return;
                }
                const skipAnc = el.closest(FAST_SKIP_ANCESTOR_SEL);
                if (skipAnc) {
                  skippedSubtreeRoot = skipAnc;
                  return;
                }
                // 2.32.2 新增中间容器与主布局壳层：前置归入全透包装层，避免不必要的几何与样式计算
                if (el.matches(SHELL_WRAPPER_SEL)) {
                  fullWrappers.add(el);
                  return;
                }
                const rect = getRectCached(el);
                if (rect.width <= 0 || rect.height <= 0) return;

                const cs = getCsCached(el);
                const rgba = parseRgba(cs.backgroundColor);
                const hasGradient = Boolean(cs.backgroundImage && cs.backgroundImage.includes("gradient"));
                const isStickyBar = cs.position === "sticky" && rect.height <= 220 && rect.width >= 180;
                const inSidebar = Boolean(el.closest('[data-shittim-sidebar="1"]') || isInPendingSidebar(el));
                const inConvContent = Boolean(el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL));

                // 对话区或顶栏内的渐变遮罩条 / sticky 吸顶条（无论侧边栏是否收起、无论是否全宽，全部清理）
                if (!inSidebar && (hasGradient || isStickyBar) && (rect.width >= 180 || (hasGradient && rect.top >= -4 && rect.top <= 96 && rect.height <= 64 && rect.right >= vw - 480)) && rect.height <= 240 && !el.matches('[data-testid="user-message-bubble"], .agy-user-bubble')) {
                  stickyWrappers.add(el);
                  if (isStickyBar) return;
                }

                // 右上角 Toggle Side Panel / Maximize Pane 及其外层渐变/实底控件区（排除新版自定义窗口控制按钮预留位与对话正文）
                const inTopRightBand =
                  !inSidebar &&
                  !inConvContent &&
                  rect.top >= -4 &&
                  rect.top <= 96 &&
                  rect.bottom > 0 &&
                  rect.height >= 20 &&
                  rect.height <= 64 &&
                  rect.width <= 380;
                const hasRightCtrlBtn = inTopRightBand && Boolean(
                  el.querySelector(':is([data-shittim-right-ctrl-btn="1"], [aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])') ||
                  (rect.right >= vw - 460 && el.querySelector('button svg, [role="button"] svg'))
                );
                if (
                  inTopRightBand &&
                  (rgba || hasGradient || hasRightCtrlBtn) &&
                  (hasRightCtrlBtn || rect.right >= vw - 480) &&
                  !isPendingTopbarOrHost(el) &&
                  !el.matches('[data-shittim-topbar="1"], [data-shittim-topbar-host="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="legacy-window-controls-reserve"], [data-testid="custom-window-controls"], [data-window-controls]')
                ) {
                  pendingTopbarControls.add(el);
                  if (hasGradient) stickyWrappers.add(el);
                }

                if (!rgba) return;

                // 全屏/准全屏底色包装层：透出底层阿罗娜房间背景
                if (!inSidebar && rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
                  fullWrappers.add(el);
                  return;
                }

                // 顶部标题栏 / 菜单栏（Antigravity / File / View / Window）
                // 严格限制单一顶栏命中 + 视口正区间 + 排除对话区与滚动容器，防止竖屏下滚出顶部的消息卡被误标并摧毁滚动
                if (!topbarAssigned && !inSidebar && isValidTopbarCandidate(el, rect, vw, getCsCached)) {
                  let topbarTarget = el;
                  const parentEl = el.parentElement;
                  if (
                    parentEl &&
                    parentEl !== document.body &&
                    parentEl.id !== "root" &&
                    !parentEl.matches(TOPBAR_HOST_BOUNDARY_SEL)
                  ) {
                    const pRect = getRectCached(parentEl);
                    if (
                      pRect.top >= -4 &&
                      pRect.top <= 10 &&
                      pRect.bottom > 12 &&
                      pRect.height >= 24 &&
                      pRect.height <= 56 &&
                      pRect.width >= vw * 0.95 &&
                      Math.abs(pRect.height - rect.height) <= 4
                    ) {
                      topbarTarget = parentEl;
                    }
                  }
                  topbarAssigned = true;
                  pendingTopbarEl = topbarTarget;
                  pendingTopbarControls.delete(topbarTarget);
                  pendingTopbarClearControls.add(topbarTarget);
                  if (topbarTarget !== el) {
                    pendingTopbarPrevEl = el;
                    pendingTopbarControls.delete(el);
                    pendingTopbarClearControls.add(el);
                  }
                  // 纯读收集待抬升的顶栏薄包装层（同步镜像 markTopbarHostWrappers 判定）
                  let host = topbarTarget.parentElement;
                  for (let d = 0; host && d < 2 && host !== document.body && host !== document.documentElement && host.id !== "root"; d += 1, host = host.parentElement) {
                    if (host.matches(TOPBAR_HOST_BOUNDARY_SEL)) break;
                    let hostWrapsPendingSb = false;
                    for (const sb of pendingSidebarEls) {
                      if (host.contains(sb)) {
                        hostWrapsPendingSb = true;
                        break;
                      }
                    }
                    if (
                      hostWrapsPendingSb ||
                      host.querySelector(SIDEBAR_SEMANTIC_SEL) ||
                      host.querySelector('[data-shittim-sidebar="1"], [data-main-content-body], [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]')
                    ) {
                      break;
                    }
                    const hCs = getCsCached(host);
                    if (hCs.overflowY === "auto" || hCs.overflowY === "scroll" || hCs.overflowY === "overlay") break;
                    const hr = getRectCached(host);
                    if (hr.top < -4 || hr.top > 12 || hr.height < 24 || hr.height > 64) break;
                    pendingTopbarHosts.add(host);
                  }
                  const centerLeft = vw * 0.5 - 110;
                  const centerRight = vw * 0.5 + 110;
                  let centerBusy = false;
                  topbarTarget.querySelectorAll("button, a, input, [role='button'], [role='menuitem'], span, p").forEach((child) => {
                    if (centerBusy) return;
                    const cr = getRectCached(child);
                    if (cr.width <= 0 || cr.height <= 0) return;
                    if (cr.right < centerLeft || cr.left > centerRight) return;
                    if (child.matches("button, a, input, [role='button'], [role='menuitem']") || (child.textContent || "").trim()) {
                      centerBusy = true;
                    }
                  });
                  pendingTopbarEmptyCenter = !centerBusy;
                  return;
                }

                // 左侧边栏 / 历史窗口（仅在未命中语义侧栏时启用受限几何兜底，且严禁命中对话流与外壳）
                if (!hasVisibleSemanticSidebar && !inSidebar && !isPendingTopbarOrHost(el) && isValidSidebarFallbackCandidate(el, rect, vh)) {
                  addPanelAndInnerLayers(el, rect, true);
                  return;
                }

                // 右侧 Overview 组件
                if (
                  rect.right >= vw - 32 &&
                  rect.width >= 180 &&
                  rect.width <= 640 &&
                  rect.height >= vh * 0.35
                ) {
                  addPanelAndInnerLayers(el, rect, false);
                  return;
                }

                // 中间对话记录气泡（兼容侧边栏/Overview收起时的宽度变化）
                const br = parseFloat(cs.borderTopLeftRadius) || 0;
                if (
                  br >= 6 &&
                  rect.width >= 100 &&
                  rect.width <= vw * 0.88 &&
                  rect.height >= 26 &&
                  rect.height <= vh * 0.85
                ) {
                  targets.add(el);
                  rgbaMap.set(el, rgba);

                  // 向上清理紧邻的 sticky/row 矩形黑边父容器及其兄弟遮罩节点（复用 rectCache/csCache 零重复测量）
                  let wp = el.parentElement;
                  for (let d = 0; wp && d < 6 && wp !== document.body && wp.id !== "root"; d += 1, wp = wp.parentElement) {
                    const wpRect = getRectCached(wp);
                    if (wpRect.height <= rect.height + 160) {
                      const wpCs = getCsCached(wp);
                      if (
                        parseRgba(wpCs.backgroundColor) ||
                        (wpCs.backgroundImage && wpCs.backgroundImage !== "none") ||
                        (wpCs.boxShadow && wpCs.boxShadow !== "none")
                      ) {
                        stickyWrappers.add(wp);
                      }
                      Array.from(wp.children).forEach((sib) => {
                        if (sib === el || sib.contains(el) || isSkippedTag(sib)) return;
                        const sRect = getRectCached(sib);
                        if (sRect.height <= 120 && sRect.width >= 120) {
                          const sCs = getCsCached(sib);
                          if (parseRgba(sCs.backgroundColor) || (sCs.backgroundImage && sCs.backgroundImage.includes("gradient"))) {
                            stickyWrappers.add(sib);
                          }
                        }
                      });
                    }
                  }
                }
              });

              // 3. 精准清理用户消息（User message / user-input-step）外层全宽吸顶黑条与底部黑渐变遮罩层
              const convView = document.querySelector('div[data-testid="conversation-view"]');
              if (convView) {
                convView.querySelectorAll(".md-sticky-message-bleed").forEach((bleedEl) => {
                  targets.delete(bleedEl);
                  stickyWrappers.add(bleedEl);
                });
                const userAnchors = convView.querySelectorAll('[role="article"][aria-label="User message"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble');
                // 仅在 pRect 符合阈值并完成 p.children 扫描后登记，避免嵌套锚点重复遍历公共祖先兄弟而不中断向上爬升
                const visitedUserParents = new Set();
                userAnchors.forEach((uEl) => {
                  const uRect = getRectCached(uEl);
                  let p = uEl;
                  for (let d = 0; p && d < 6 && p !== convView && p !== document.body; d += 1, p = p.parentElement) {
                    const pRect = getRectCached(p);
                    if (pRect.height <= uRect.height + 160) {
                      const isBubbleItself = p.matches('[data-testid="user-message-bubble"], .agy-user-bubble');
                      if (!isBubbleItself && p !== uEl) {
                        targets.delete(p);
                        stickyWrappers.add(p);
                      } else if (p === uEl && !isBubbleItself) {
                        targets.delete(p);
                        stickyWrappers.add(p);
                      }
                      if (visitedUserParents.has(p)) continue;
                      Array.from(p.children).forEach((sib) => {
                        if (sib === uEl || sib.contains(uEl) || isSkippedTag(sib)) return;
                        const sRect = getRectCached(sib);
                        if (sRect.height <= 120 && sRect.width >= 120) {
                          const sCs = getCsCached(sib);
                          const sibTextEmpty =
                            (sib.textContent || "").trim() === "" ||
                            ((sCs.visibility === "hidden" || sCs.display === "none" || sib.childElementCount > 0) &&
                              (sib.innerText || "").trim() === "");
                          const isDecor =
                            sCs.pointerEvents === "none" ||
                            (sCs.backgroundImage && sCs.backgroundImage !== "none") ||
                            sibTextEmpty;
                          if (isDecor) {
                            targets.delete(sib);
                            stickyWrappers.add(sib);
                          }
                        }
                      });
                      visitedUserParents.add(p);
                    }
                  }
                });
              }

              const isProtectedSurface = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (isPendingTopbarOrInside(node)) return true;
                if (
                  node.matches(
                    '.surface-composer, .surface-composer-card, .shittim-composer-doodles, .shittim-doodle-item, .shittim-menu-crayon-layer, .shittim-crayon-sticker, .shittim-panel-crayon-peek, .agy-takeover-frame, .agy-takeover-card, [data-testid="interaction-takeover-card"], [data-testid="agent-input-box"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, [class*="prose"], .artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, .animate-overview-panel, [data-side-panel-body], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-step-block="1"], [data-shittim-step-body="1"], [data-shittim-step-trigger="1"], [data-shittim-step-status="1"], [data-shittim-topbar="1"], [data-shittim-row-capsule="1"], [data-shittim-row-action-btn="1"], [data-shittim-row-mask-clear="1"], [data-shittim-section-header="1"], [data-shittim-section-label="1"], [data-shittim-section-btn="1"], [data-shittim-project-folder="1"], [data-shittim-project-action="1"], [data-shittim-folder-icon="1"], [data-shittim-sticky-pinned="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), [data-testid="conversation-row-sidebar"], .agy-sidebar-row, [class~="bg-sidebar"], [class~="bg-sidebar-secondary"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]'
                  )
                ) {
                  return true;
                }
                if (node.matches('[class~="bg-card"]') && node.closest('[data-testid="agent-input-box"], [data-testid="lifted-context-menu-trigger"], [data-testid="user-input-step"]')) {
                  return true;
                }
                return Boolean(node.closest('[data-testid="agent-input-box"] [class~="bg-card"], .surface-composer-card, .agy-takeover-card, [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, .artifact-card, .agy-card, .animate-overview-panel, [data-side-panel-body], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-step-block="1"], [data-shittim-step-body="1"], [data-shittim-step-trigger="1"], [data-shittim-step-status="1"], [data-shittim-topbar="1"], [data-shittim-project-folder="1"], [data-shittim-project-action="1"], [data-shittim-section-header="1"], [data-shittim-sticky-pinned="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]'));
              };

              const isTopbarOrPaneGradientOverlay = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (isPendingTopbarOrHost(node)) return false;
                if (node.matches('button, [role="button"], a, [data-shittim-topbar="1"], [data-shittim-topbar-host="1"], .animate-overview-panel, [data-side-panel-body], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]')) {
                  return false;
                }
                if (node.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]')) {
                  return false;
                }
                if (node.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || node.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) {
                  return false;
                }
                if (isPendingTopbarControl(node) || (node.getAttribute("data-shittim-topbar-controls") === "1" && !pendingTopbarClearControls.has(node))) {
                  return true;
                }
                const r = getRectCached(node);
                if (r.top < -4 || r.top > 96 || r.height > 64) return false;
                return Boolean(isPendingTopbarOrInside(node) || node.closest('[data-shittim-topbar="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell, [data-tiling-pane], [data-pane-id], .animate-overview-panel'));
              };

              stickyWrappers.forEach((node) => {
                if (isProtectedSurface(node) && !isTopbarOrPaneGradientOverlay(node)) stickyWrappers.delete(node);
              });
              fullWrappers.forEach((node) => {
                if (isProtectedSurface(node)) fullWrappers.delete(node);
              });
              targets.forEach((node) => {
                if (isProtectedSurface(node)) targets.delete(node);
              });
              sidebarItems.forEach((node) => {
                if (isProtectedSurface(node)) sidebarItems.delete(node);
              });

              // 4. 纯读与过滤全部完成后统一落盘结构属性与根层级样式，消除扫描期强制回流
              if (pendingRootEl) {
                if (pendingRootNeedsRel) {
                  pendingRootEl.style.position = "relative";
                }
                pendingRootEl.style.zIndex = "1";
              }
              pendingSidebarEls.forEach((sb) => {
                if (sb.getAttribute("data-shittim-sidebar") !== "1") {
                  sb.setAttribute("data-shittim-sidebar", "1");
                }
                if (pendingSidebarNeedsRel.get(sb)) {
                  sb.style.position = "relative";
                }
              });
              pendingTopbarControls.forEach((el) => {
                if (!pendingTopbarClearControls.has(el) && el.getAttribute("data-shittim-topbar-controls") !== "1") {
                  el.setAttribute("data-shittim-topbar-controls", "1");
                }
              });
              if (pendingTopbarEl) {
                if (pendingTopbarEl.getAttribute("data-shittim-topbar") !== "1") {
                  pendingTopbarEl.setAttribute("data-shittim-topbar", "1");
                }
                pendingTopbarEl.removeAttribute("data-shittim-topbar-controls");
                if (pendingTopbarPrevEl && pendingTopbarPrevEl !== pendingTopbarEl) {
                  pendingTopbarPrevEl.removeAttribute("data-shittim-topbar");
                  pendingTopbarPrevEl.removeAttribute("data-shittim-topbar-empty-center");
                  pendingTopbarPrevEl.removeAttribute("data-shittim-topbar-controls");
                }
                document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((node) => {
                  if (!pendingTopbarHosts.has(node)) {
                    node.removeAttribute("data-shittim-topbar-host");
                  }
                });
                pendingTopbarHosts.forEach((host) => {
                  if (host.getAttribute("data-shittim-topbar-host") !== "1") {
                    host.setAttribute("data-shittim-topbar-host", "1");
                  }
                });
                if (pendingTopbarEmptyCenter) {
                  if (pendingTopbarEl.getAttribute("data-shittim-topbar-empty-center") !== "1") {
                    pendingTopbarEl.setAttribute("data-shittim-topbar-empty-center", "1");
                  }
                }
              }

              return { targets, sidebarItems, fullWrappers, stickyWrappers, rgbaMap };
            };

            /**
             * 轻量即时同步顶栏与右上角窗格工具栏（Toggle Side Panel / Maximize Pane）：
             * 仅查询固定锚点，毫秒级补标并清理新挂载的渐变/实色遮罩，避免切换会话或展开右侧面板时出现短暂黑块。
             */
            const syncTopbarAndPaneControls = (themeEnabled, isBgEnabled) => {
              if (!themeEnabled) return;
              const vw = window.innerWidth || 1;
              // 单次局部读缓存与待写内存态镜像，彻底隔离纯读阶段与末尾差量批写阶段，消除读写交错强制回流
              const rectCache = new Map();
              const csCache = new Map();
              const getRectCached = (el) => {
                let r = rectCache.get(el);
                if (!r) {
                  r = el.getBoundingClientRect();
                  rectCache.set(el, r);
                }
                return r;
              };
              const getCsCached = (el) => {
                let cs = csCache.get(el);
                if (!cs) {
                  cs = getComputedStyle(el);
                  csCache.set(el, cs);
                }
                return cs;
              };

              const pendingShellBgClear = new Set();
              const removedTopbarEls = new Set();
              const pendingTopbarHosts = new Set();
              const pendingRightCtrlBtns = new Map();
              const pendingTopbarControls = new Set();
              const pendingFullBgClear = new Set();
              let pendingTopbarEl = null;
              let pendingTopbarIsNew = false;
              let needRewriteTopbarHosts = false;

              if (isBgEnabled) {
                const shellSel = '.agy-shell, .agy-inset-shell, .agy-sheet, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"]';
                document.querySelectorAll(shellSel).forEach((el) => {
                  if (el.getAttribute("data-shittim-bg-cleared") !== "1") {
                    pendingShellBgClear.add(el);
                  }
                });
              }

              const collectPendingTopbarHosts = (topbarTarget) => {
                needRewriteTopbarHosts = true;
                pendingTopbarHosts.clear();
                if (!topbarTarget || !topbarTarget.isConnected) return;
                let host = topbarTarget.parentElement;
                for (let d = 0; host && d < 2 && host !== document.body && host !== document.documentElement && host.id !== "root"; d += 1, host = host.parentElement) {
                  if (host.matches(TOPBAR_HOST_BOUNDARY_SEL)) break;
                  if (
                    host.querySelector(SIDEBAR_SEMANTIC_SEL) ||
                    host.querySelector('[data-shittim-sidebar="1"], [data-main-content-body], [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]')
                  ) {
                    break;
                  }
                  const hCs = getCsCached(host);
                  if (hCs.overflowY === "auto" || hCs.overflowY === "scroll" || hCs.overflowY === "overlay") break;
                  const hr = getRectCached(host);
                  if (hr.top < -4 || hr.top > 12 || hr.height < 24 || hr.height > 64) break;
                  pendingTopbarHosts.add(host);
                }
              };

              const existingTopbars = Array.from(document.querySelectorAll('[data-shittim-topbar="1"]'));
              let validTopbar = null;
              existingTopbars.forEach((tb) => {
                if (!validTopbar && tb.isConnected && isValidTopbarCandidate(tb, getRectCached(tb), vw, getCsCached)) {
                  validTopbar = tb;
                } else {
                  removedTopbarEls.add(tb);
                }
              });
              if (validTopbar) {
                pendingTopbarEl = validTopbar;
                if (!document.querySelector('[data-shittim-topbar-host="1"]')) {
                  collectPendingTopbarHosts(validTopbar);
                }
              } else {
                const topCandidates = document.querySelectorAll("header, nav, div");
                for (let i = 0; i < topCandidates.length && i < 160; i += 1) {
                  const el = topCandidates[i];
                  const rect = getRectCached(el);
                  if (!isValidTopbarCandidate(el, rect, vw, getCsCached)) continue;
                  if (pendingShellBgClear.has(el) || !parseRgba(getCsCached(el).backgroundColor)) continue;
                  let topbarTarget = el;
                  const parentEl = el.parentElement;
                  if (
                    parentEl &&
                    parentEl !== document.body &&
                    parentEl.id !== "root" &&
                    !parentEl.matches(TOPBAR_HOST_BOUNDARY_SEL)
                  ) {
                    const pRect = getRectCached(parentEl);
                    if (pRect.top >= -4 && pRect.top <= 10 && pRect.bottom > 12 && pRect.height >= 24 && pRect.height <= 56 && pRect.width >= vw * 0.95 && Math.abs(pRect.height - rect.height) <= 4) {
                      topbarTarget = parentEl;
                    }
                  }
                  pendingTopbarEl = topbarTarget;
                  pendingTopbarIsNew = true;
                  removedTopbarEls.delete(topbarTarget);
                  collectPendingTopbarHosts(topbarTarget);
                  break;
                }
              }

              const isEffectiveTopbarOrHost = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (node === pendingTopbarEl) return true;
                if (!removedTopbarEls.has(node) && node.getAttribute("data-shittim-topbar") === "1") return true;
                if (needRewriteTopbarHosts) {
                  return pendingTopbarHosts.has(node);
                }
                return node.getAttribute("data-shittim-topbar-host") === "1";
              };
              const isEffectiveTopbarControl = (node) =>
                Boolean(node && (pendingTopbarControls.has(node) || node.getAttribute("data-shittim-topbar-controls") === "1"));

              // 兼顾既有语义锚点与语言无关右上角图标按钮几何扫描（先零回流剪枝并合并 closest，最后再按需测布局）
              const ctrlBtnSet = new Set(
                document.querySelectorAll(
                  ':is(button, [role="button"]):is([data-shittim-right-ctrl-btn="1"], [aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])'
                )
              );
              const maxAttrRe = /(maximize|restore|最大化|还原)/i;
              const btnScanExcludeSel =
                '[data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [data-shittim-sidebar="1"], ' +
                CONVERSATION_CONTENT_EXCLUDE_SEL +
                ", " +
                SIDEBAR_SEMANTIC_SEL;
              document.querySelectorAll('button, [role="button"]').forEach((btn) => {
                if (ctrlBtnSet.has(btn)) return;
                if (btn.id && btn.id.startsWith("shittim-")) return;
                const txtLen = (btn.textContent || "").replace(/\s+/g, "").length;
                if (txtLen > 2 || !btn.querySelector("svg")) return;
                if (btn.closest(btnScanExcludeSel)) return;
                const br = getRectCached(btn);
                if (br.width < 18 || br.width > 52 || br.height < 18 || br.height > 52) return;
                if (br.top < -4 || br.top > 72 || br.bottom <= 0 || br.right < vw - 460) return;
                ctrlBtnSet.add(btn);
              });
              const ctrlBtns = Array.from(ctrlBtnSet);
              const skipCtrlBoundaryStatic =
                '[data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="legacy-window-controls-reserve"], [data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]';
              const isSkipCtrlBoundary = (node) =>
                Boolean(node && (isEffectiveTopbarOrHost(node) || node.matches(skipCtrlBoundaryStatic)));
              const isClearableChromeNode = (node) =>
                Boolean(
                  node &&
                  node.nodeType === 1 &&
                  !isEffectiveTopbarOrHost(node) &&
                  !node.matches('button, [role="button"], a, input, textarea, .animate-overview-panel, [data-side-panel-body], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]') &&
                  !node.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]') &&
                  !node.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)
                );

              ctrlBtns.forEach((btn) => {
                if (btn.closest('[data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper]') || btn.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) {
                  return;
                }
                const br = getRectCached(btn);
                if (br.width <= 0 || br.height <= 0 || br.top < -4 || br.top > 96 || br.bottom <= 0) return;
                const metaStr = (btn.getAttribute("aria-label") || "") + " " + (btn.getAttribute("title") || "") + " " + (btn.getAttribute("data-tooltip") || "");
                pendingRightCtrlBtns.set(btn, maxAttrRe.test(metaStr));

                let p = btn.parentElement;
                for (let d = 0; p && d < 3 && p !== document.body && p.id !== "root"; d += 1, p = p.parentElement) {
                  if (isSkipCtrlBoundary(p) || p.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) break;
                  const pr = getRectCached(p);
                  if (pr.top >= -4 && pr.top <= 96 && pr.bottom > 0 && pr.height >= 20 && pr.height <= 64 && pr.width <= 380) {
                    pendingTopbarControls.add(p);
                    if (isBgEnabled) {
                      const pcs = getCsCached(p);
                      if (parseRgba(pcs.backgroundColor) || (pcs.backgroundImage && pcs.backgroundImage.includes("gradient"))) {
                        pendingFullBgClear.add(p);
                      }
                      p.querySelectorAll("div, span").forEach((ch) => {
                        if (!isClearableChromeNode(ch)) return;
                        const ccs = getCsCached(ch);
                        if (parseRgba(ccs.backgroundColor) || (ccs.backgroundImage && ccs.backgroundImage.includes("gradient"))) {
                          pendingFullBgClear.add(ch);
                        }
                      });
                    }
                  }
                  if (isBgEnabled && p.parentElement && p.parentElement !== document.body) {
                    Array.from(p.parentElement.children).forEach((sib) => {
                      if (sib === p || !isClearableChromeNode(sib)) return;
                      const sr = getRectCached(sib);
                      if (sr.height > 64 || sr.top < -4 || sr.top > 96 || sr.bottom <= 0) return;
                      const scs = getCsCached(sib);
                      if (scs.backgroundImage && scs.backgroundImage.includes("gradient")) {
                        pendingFullBgClear.add(sib);
                      }
                    });
                  }
                }
              });

              // 补扫新版右上角窗口控制区（custom-window-controls / legacy-window-controls-reserve / 无传统顶栏的悬浮右上控件带）
              const rightWindowAnchors = document.querySelectorAll(
                '[data-testid="custom-window-controls"], [data-window-controls], [data-testid="legacy-window-controls-reserve"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"]'
              );
              const clearTopRightBox = (el) => {
                if (!el || el.nodeType !== 1 || !isClearableChromeNode(el)) return;
                if (isSkipCtrlBoundary(el)) return;
                const r = getRectCached(el);
                if (r.width <= 0 || r.height < 18 || r.height > 64 || r.width > 420 || r.top < -4 || r.top > 96 || r.bottom <= 0) return;
                if (r.right < vw - 480) return;
                const cs = getCsCached(el);
                const hasBg = Boolean(parseRgba(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage.includes("gradient")));
                if (!hasBg && !isEffectiveTopbarControl(el)) return;
                pendingTopbarControls.add(el);
                if (isBgEnabled && hasBg) {
                  pendingFullBgClear.add(el);
                }
              };
              rightWindowAnchors.forEach((anchor) => {
                if (!anchor || !anchor.isConnected) return;
                if (isBgEnabled && anchor.matches('[data-testid="legacy-window-controls-reserve"], [data-testid="custom-window-controls"], [data-window-controls]')) {
                  pendingFullBgClear.add(anchor);
                }
                let p = anchor.parentElement;
                for (let d = 0; p && d < 3 && p !== document.body && p.id !== "root"; d += 1, p = p.parentElement) {
                  if (isSkipCtrlBoundary(p) || p.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) break;
                  clearTopRightBox(p);
                  if (p.parentElement && p.parentElement !== document.body) {
                    Array.from(p.parentElement.children).forEach(clearTopRightBox);
                  }
                }
                if (anchor.matches('[data-main-content-header], [data-testid="pane-titlebar-toolbar"]')) {
                  anchor.querySelectorAll("div, span").forEach(clearTopRightBox);
                }
              });

              // 统一差量批量写入阶段：所有布局/样式读取均已结束，杜绝写后读回流
              pendingShellBgClear.forEach((el) => {
                if (el.getAttribute("data-shittim-bg-cleared") !== "1" || el.style.getPropertyValue("background-color") !== "transparent") {
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                }
              });
              removedTopbarEls.forEach((tb) => {
                tb.removeAttribute("data-shittim-topbar");
                tb.removeAttribute("data-shittim-topbar-empty-center");
              });
              if (pendingTopbarIsNew && pendingTopbarEl && pendingTopbarEl.getAttribute("data-shittim-topbar") !== "1") {
                pendingTopbarEl.setAttribute("data-shittim-topbar", "1");
              }
              if (needRewriteTopbarHosts) {
                document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((node) => {
                  if (!pendingTopbarHosts.has(node)) {
                    node.removeAttribute("data-shittim-topbar-host");
                  }
                });
                pendingTopbarHosts.forEach((host) => {
                  if (host.getAttribute("data-shittim-topbar-host") !== "1") {
                    host.setAttribute("data-shittim-topbar-host", "1");
                  }
                });
              }
              pendingRightCtrlBtns.forEach((isMax, btn) => {
                if (btn.getAttribute("data-shittim-right-ctrl-btn") !== "1") {
                  btn.setAttribute("data-shittim-right-ctrl-btn", "1");
                }
                if (isMax) {
                  if (btn.getAttribute("data-shittim-right-max-btn") !== "1") {
                    btn.setAttribute("data-shittim-right-max-btn", "1");
                  }
                } else if (btn.hasAttribute("data-shittim-right-max-btn")) {
                  btn.removeAttribute("data-shittim-right-max-btn");
                }
              });
              pendingTopbarControls.forEach((el) => {
                if (el.getAttribute("data-shittim-topbar-controls") !== "1") {
                  el.setAttribute("data-shittim-topbar-controls", "1");
                }
              });
              pendingFullBgClear.forEach((el) => {
                if (
                  el.getAttribute("data-shittim-bg-cleared") !== "1" ||
                  el.style.getPropertyValue("background-color") !== "transparent" ||
                  el.style.getPropertyValue("background-image") !== "none"
                ) {
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                  el.style.setProperty("background-image", "none", "important");
                  el.style.setProperty("box-shadow", "none", "important");
                }
              });
            };
            window.__shittimSyncTopbarControls = () => {
              const c = window.__shittimBgConfig;
              if (!c) return;
              const bgOn = c.mode !== "off";
              const uiOn = bgOn || (typeof c.uiOpacity === "number" ? c.uiOpacity : 0.88) < 0.999;
              syncTopbarAndPaneControls(uiOn, bgOn);
            };

            const markFirstPaintReady = (bgUrl) => {
              if (!bgUrl) {
                window.__shittimFirstPaintReady = true;
                return;
              }
              if (window.__shittimDecodedBgUrl === bgUrl) {
                window.__shittimFirstPaintReady = true;
                return;
              }
              if (window.__shittimDecodingBgUrl === bgUrl) {
                return;
              }
              window.__shittimDecodingBgUrl = bgUrl;
              const finishDecode = () => {
                if (window.__shittimDecodingBgUrl === bgUrl) {
                  window.__shittimDecodedBgUrl = bgUrl;
                  window.__shittimFirstPaintReady = true;
                }
              };
              try {
                const bgImg = new Image();
                bgImg.onload = () => {
                  if (typeof bgImg.decode === "function") {
                    bgImg.decode().then(finishDecode, finishDecode);
                  } else {
                    finishDecode();
                  }
                };
                bgImg.onerror = finishDecode;
                bgImg.src = bgUrl;
              } catch (_) {
                finishDecode();
              }
            };

            const applyLayer = (forceRescan = false) => {
              const cur = window.__shittimBgConfig;
              const layer = ensureLayer();
              if (!layer || !cur) return;

              const isBgEnabled = cur.mode !== "off";
              ensureStickyClearStyle(isBgEnabled);

              const theme = resolveShittimTheme(cur);
              const useNight = theme.isNight;

              const targetUrl = useNight ? cur.nightUrl : cur.dayUrl;
              if (!isBgEnabled || !targetUrl) {
                layer.style.opacity = "0";
              } else {
                const nextBgImage = 'url("' + targetUrl + '")';
                if (layer.style.backgroundImage !== nextBgImage) {
                  layer.style.backgroundImage = nextBgImage;
                }
                layer.style.opacity = String(cur.opacity);
              }

              const uiAlpha = typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88;
              const needUiAlpha = uiAlpha < 0.999;
              const glassLevel = cur.glassLevel || "standard";
              const showThemeDecorations = cur.showThemeDecorations !== false;
              const showComposerDoodles = cur.showComposerDoodles !== false;
              const sidebarAnimation = normalizeSidebarAnimMode(cur.sidebarAnimation);
              const themeEnabled = isBgEnabled || needUiAlpha;
              if (window.__shittimAnimSleepController && typeof window.__shittimAnimSleepController.setMode === "function") {
                window.__shittimAnimSleepController.setMode(themeEnabled ? sidebarAnimation : "off");
              }
              const processedAssets = themeEnabled && showThemeDecorations ? getProcessedThemeAssets(cur) : null;
              ensureGlassThemeStyle(
                themeEnabled,
                uiAlpha,
                theme,
                glassLevel,
                showThemeDecorations,
                processedAssets,
                sidebarAnimation
              );
              syncComposerDoodles(themeEnabled && showComposerDoodles, cur.composerDecorUrl || "");
              syncMenuCrayonDoodles(themeEnabled && showComposerDoodles, cur.crayonDecorUrls || null);
              applyShittimHomeHero(cur);
              tagConversationStepBlocks(themeEnabled);
              applyGeminiAvatars(cur);
              if (window.__shittimCursorFx && cur.cursorFx) {
                const cfxPayload = { ...cur.cursorFx, isNight: useNight };
                const cfxSig = JSON.stringify(cfxPayload);
                if (cfxSig !== __lastCursorFxSig) {
                  __lastCursorFxSig = cfxSig;
                  window.__shittimCursorFx.apply(cfxPayload);
                }
              }

              const stateKey = [
                cur.mode,
                glassLevel,
                needUiAlpha ? "ua1" : "ua0",
                useNight ? 1 : 0,
                theme.hostIsDark ? 1 : 0
              ].join("|");
              const cursorFxSigForFast = cur.cursorFx ? JSON.stringify(cur.cursorFx) : "";
              const isLiteForFast = glassLevel === "lite" || (sidebarAnimation !== "unleashed" && uiAlpha >= 0.95);
              __lastAppliedFastMeta = {
                structuralSig: [
                  cur.mode,
                  glassLevel,
                  isLiteForFast ? 1 : 0,
                  needUiAlpha ? 1 : 0,
                  cur.showAvatar !== false ? 1 : 0,
                  showComposerDoodles ? 1 : 0,
                  showThemeDecorations ? 1 : 0,
                  sidebarAnimation,
                  cur.hostIsDarkHint ? 1 : 0,
                  cursorFxSigForFast,
                ].join("|"),
                isBgEnabled,
                useNight,
                isLite: isLiteForFast,
                themeEnabled,
                needUiAlpha,
                lastOpacity: cur.opacity,
                lastUiOpacity: uiAlpha,
              };
              const startupNeedAnchors = themeEnabled && Boolean(window.__shittimStartupHydrating) && (
                !document.querySelector('[data-shittim-topbar="1"]') ||
                !document.querySelector('[data-shittim-sidebar="1"]')
              );
              if (!forceRescan && !startupNeedAnchors && window.__shittimAppliedKey === stateKey) {
                if (needUiAlpha) {
                  updateTaggedUiTargetsAlpha(uiAlpha);
                }
                syncTopbarAndPaneControls(themeEnabled, isBgEnabled);
                syncSidebarFolders(themeEnabled);
                syncSettingsCapsuleToggles(themeEnabled);
                if (typeof window.__shittimCheckStartupHydration === "function") {
                  window.__shittimCheckStartupHydration();
                }
                markFirstPaintReady(isBgEnabled ? targetUrl : "");
                return;
              }
              const stateChanged = window.__shittimAppliedKey !== stateKey;
              window.__shittimAppliedKey = stateKey;

              // 仅在关闭主题或主题状态实质变化时才全量清理，防止点击重扫撕裂顶栏与设置弹窗引起闪烁
              if (!themeEnabled || stateChanged) {
                clearPreviousOverrides();
              }

              if (!themeEnabled) {
                syncSidebarFolders(false);
                syncSettingsCapsuleToggles(false);
                markFirstPaintReady(isBgEnabled ? targetUrl : "");
                return;
              }

              const { targets, sidebarItems, fullWrappers, stickyWrappers, rgbaMap } = collectUiTargets();

              // 写前纯读：复用本次 rgbaMap 并剔除会被 fullWrappers/stickyWrappers 清透的重叠项，避免写后读触发 Style Thrashing
              const pendingTargetWrites = [];
              const pendingSideItemWrites = [];
              if (needUiAlpha) {
                targets.forEach((el) => {
                  if (el.getAttribute("data-shittim-ui-target") === "1" || el.matches('button, [role="button"], [role="switch"]')) return;
                  if (isBgEnabled && fullWrappers.has(el)) return;
                  const rgba = rgbaMap.has(el) ? rgbaMap.get(el) : parseRgba(getComputedStyle(el).backgroundColor);
                  if (rgba) pendingTargetWrites.push({ el, rgba });
                });
                sidebarItems.forEach((el) => {
                  if (targets.has(el) || el.getAttribute("data-shittim-ui-target") === "1" || el.matches('button, [role="button"], [role="switch"]')) return;
                  if (isBgEnabled && (fullWrappers.has(el) || stickyWrappers.has(el))) return;
                  const rgba = rgbaMap.has(el) ? rgbaMap.get(el) : parseRgba(getComputedStyle(el).backgroundColor);
                  if (rgba) pendingSideItemWrites.push({ el, rgba });
                });
              }

              if (isBgEnabled) {
                fullWrappers.forEach((el) => {
                  if (el.getAttribute("data-shittim-bg-cleared") === "1") return;
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                });
                stickyWrappers.forEach((el) => {
                  if (targets.has(el) || el.getAttribute("data-shittim-bg-cleared") === "1") return;
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                  el.style.setProperty("background-image", "none", "important");
                  el.style.setProperty("box-shadow", "none", "important");
                });
              }

              if (needUiAlpha) {
                const chromeRgb = useNight ? [24, 18, 54] : [248, 252, 255];
                for (let i = 0; i < pendingTargetWrites.length; i += 1) {
                  const { el, rgba } = pendingTargetWrites[i];
                  const finalAlpha = Math.max(0, Math.min(1, rgba.a * uiAlpha));
                  const isNeutral = Math.max(rgba.r, rgba.g, rgba.b) - Math.min(rgba.r, rgba.g, rgba.b) < 18;
                  const outR = isNeutral ? chromeRgb[0] : rgba.r;
                  const outG = isNeutral ? chromeRgb[1] : rgba.g;
                  const outB = isNeutral ? chromeRgb[2] : rgba.b;
                  el.setAttribute("data-shittim-ui-target", "1");
                  uiTargetColorCache.set(el, { outR, outG, outB, baseA: rgba.a, isSideItem: false });
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + outR + ", " + outG + ", " + outB + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                }

                const sideItemAlpha = Math.max(0.18, uiAlpha * 0.75);
                for (let i = 0; i < pendingSideItemWrites.length; i += 1) {
                  const { el, rgba } = pendingSideItemWrites[i];
                  const finalAlpha = Math.max(0.18, Math.min(1, rgba.a * sideItemAlpha));
                  const isNeutral = Math.max(rgba.r, rgba.g, rgba.b) - Math.min(rgba.r, rgba.g, rgba.b) < 18;
                  const outR = isNeutral ? chromeRgb[0] : rgba.r;
                  const outG = isNeutral ? chromeRgb[1] : rgba.g;
                  const outB = isNeutral ? chromeRgb[2] : rgba.b;
                  el.setAttribute("data-shittim-ui-target", "1");
                  uiTargetColorCache.set(el, { outR, outG, outB, baseA: rgba.a, isSideItem: true });
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + outR + ", " + outG + ", " + outB + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                }
              }

              // 必须在 collectUiTargets() 为侧栏打上 data-shittim-sidebar="1" 之后运行
              syncTopbarAndPaneControls(themeEnabled, isBgEnabled);
              ensureTopbarMenuObserver();
              syncSidebarFolders(themeEnabled);
              syncSettingsCapsuleToggles(themeEnabled);
              if (typeof window.__shittimCheckStartupHydration === "function") {
                window.__shittimCheckStartupHydration();
              }
              markFirstPaintReady(isBgEnabled ? targetUrl : "");
            };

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
              { id: "arona", sx: 1080, sy: 736, sw: 216, sh: 193, h: 38, pos: "bottom:-12px;right:196px;", tier: "" },
              { id: "whale", sx: 1364, sy: 772, sw: 180, sh: 124, h: 24, pos: "bottom:-12px;left:59%;", tier: "lg" }
            ];

            const ensureComposerDoodleStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-composer-doodle-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-composer-doodle-style";
                styleEl.textContent = [
                  ".shittim-composer-doodles {",
                  "  position: absolute;",
                  "  inset: 0;",
                  "  pointer-events: none;",
                  "  overflow: visible;",
                  "  z-index: 3;",
                  "  opacity: 0.76;",
                  "  transition: opacity 0.2s ease, filter 0.2s ease;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-composer-doodles {',
                  "  filter: saturate(1.42) contrast(1.16) drop-shadow(0 1px 2px rgba(18, 92, 170, 0.22));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-composer-doodles {',
                  "  opacity: 0.80;",
                  "  filter: brightness(1.18) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.42)) drop-shadow(0 1px 3px rgba(12, 6, 34, 0.55));",
                  "}",
                  ':is(.surface-composer-card, [class~="bg-card"]):is(:hover, :focus-within) > .shittim-composer-doodles {',
                  "  opacity: 0.94;",
                  "}",
                  ':root[data-shittim-persona="plana"] :is(.surface-composer-card, [class~="bg-card"]):is(:hover, :focus-within) > .shittim-composer-doodles {',
                  "  opacity: 0.96;",
                  "}",
                  ".shittim-doodle-item {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  background-repeat: no-repeat;",
                  "  background-size: 100% 100%;",
                  "}",
                  '[data-doodle-w="xs"] .shittim-doodle-tier-xs, [data-doodle-w="xs"] .shittim-doodle-tier-sm, [data-doodle-w="xs"] .shittim-doodle-tier-md, [data-doodle-w="xs"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="sm"] .shittim-doodle-tier-sm, [data-doodle-w="sm"] .shittim-doodle-tier-md, [data-doodle-w="sm"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="md"] .shittim-doodle-tier-md, [data-doodle-w="md"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="lg"] .shittim-doodle-tier-lg,',
                  '[data-doodle-h="short"] .shittim-doodle-tier-short {',
                  "  display: none;",
                  "}",
                  '[data-doodle-w="xs"] .shittim-doodle-arona,',
                  '[data-doodle-w="sm"] .shittim-doodle-arona {',
                  "  left: 52% !important;",
                  "  right: auto !important;",
                  "  transform: translateX(-50%);",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const getSlicedDoodleSprites = (srcUrl) => {
              if (!srcUrl) return Promise.resolve(null);
              const cache = window.__shittimDoodleCache;
              if (cache && cache.srcUrl === srcUrl) {
                return cache.promise;
              }
              if (cache && Array.isArray(cache.urls)) {
                revokeUrlList(cache.urls);
              }
              const entry = { srcUrl, urls: [], promise: null };
              entry.promise = new Promise((resolve) => {
                const img = new Image();
                img.onload = async () => {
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
                      const spriteUrl = await canvasToAssetUrl(cvs, "image/png");
                      if (spriteUrl && spriteUrl.startsWith("blob:")) entry.urls.push(spriteUrl);
                      out[spec.id] = {
                        url: spriteUrl,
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
                img.src = srcUrl;
              });
              window.__shittimDoodleCache = entry;
              return entry.promise;
            };

            const updateComposerDoodleViewport = (cardEl) => {
              if (!cardEl || !cardEl.isConnected) return;
              const r = cardEl.getBoundingClientRect();
              const wTier = r.width < 360 ? "xs" : r.width < 480 ? "sm" : r.width < 620 ? "md" : r.width < 760 ? "lg" : "xl";
              const hTier = r.height < 96 ? "short" : "tall";
              if (cardEl.getAttribute("data-doodle-w") !== wTier) {
                cardEl.setAttribute("data-doodle-w", wTier);
              }
              if (cardEl.getAttribute("data-doodle-h") !== hTier) {
                cardEl.setAttribute("data-doodle-h", hTier);
              }
            };

            const syncComposerDoodles = (enabled, srcUrl) => {
              if (!enabled || !srcUrl) {
                ensureComposerDoodleStyle(false);
                document.querySelectorAll(".shittim-composer-doodles").forEach((el) => el.remove());
                return;
              }
              ensureComposerDoodleStyle(true);

              const cardSel = '.surface-composer > .surface-composer-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"]';
              const cards = Array.from(document.querySelectorAll(cardSel)).filter((card) => {
                if (card.closest('[role="menu"], [role="listbox"], [role="dialog"], .agy-takeover-card')) return false;
                if (card.matches('.agy-takeover-card')) return false;
                if (card.querySelector(cardSel)) return false;
                const r = card.getBoundingClientRect();
                return r.width >= 180 && r.height >= 44;
              });
              if (cards.length === 0) return;

              void getSlicedDoodleSprites(srcUrl).then((sprites) => {
                if (!sprites) return;
                cards.forEach((card) => {
                  if (!card.isConnected) return;
                  if (getComputedStyle(card).position === "static") {
                    card.style.position = "relative";
                  }
                  updateComposerDoodleViewport(card);
                  if (!card.dataset.shittimDoodleObserved && typeof ResizeObserver === "function") {
                    card.dataset.shittimDoodleObserved = "1";
                    const dObs = new ResizeObserver(() => updateComposerDoodleViewport(card));
                    dObs.observe(card);
                  }
                  if (card.querySelector(":scope > .shittim-composer-doodles")) return;

                  const wrap = document.createElement("div");
                  wrap.className = "shittim-composer-doodles";
                  wrap.setAttribute("aria-hidden", "true");
                  for (const spec of COMPOSER_DOODLE_SPECS) {
                    const sprite = sprites[spec.id];
                    if (!sprite) continue;
                    const item = document.createElement("div");
                    item.className = "shittim-doodle-item shittim-doodle-" + spec.id + (spec.tier ? " shittim-doodle-tier-" + spec.tier : "");
                    item.style.cssText = spec.pos + "width:" + sprite.w + "px;height:" + sprite.h + 'px;background-image:url("' + sprite.url + '");';
                    wrap.appendChild(item);
                  }
                  card.appendChild(wrap);
                });
                if (typeof window.__shittimCheckStartupHydration === "function") {
                  window.__shittimCheckStartupHydration();
                }
              });
            };

            const ensureMenuCrayonStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-menu-crayon-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-menu-crayon-style";
                styleEl.textContent = [
                  "@keyframes shittimCrayonIn {",
                  "  from { opacity: 0; transform: translateY(3px) scale(0.96); }",
                  "  to { opacity: 1; transform: translateY(0) scale(1); }",
                  "}",
                  '[data-shittim-crayon-host="1"] {',
                  "  isolation: isolate !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  '  content: "" !important;',
                  "  position: absolute !important;",
                  "  inset: 0 !important;",
                  "  margin: 0 !important;",
                  "  padding: 0 !important;",
                  "  border: 0 !important;",
                  "  width: auto !important;",
                  "  height: auto !important;",
                  "  min-height: 0 !important;",
                  "  pointer-events: none !important;",
                  "  user-select: none !important;",
                  "  border-radius: inherit !important;",
                  "  z-index: -1 !important;",
                  "  background-image: var(--shittim-crayon-bg, none) !important;",
                  "  background-size: var(--shittim-crayon-size, auto) !important;",
                  "  background-position: var(--shittim-crayon-pos, right 8px bottom 5px) !important;",
                  "  background-repeat: no-repeat !important;",
                  "  opacity: 0.54 !important;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:hover::after {',
                  "  opacity: 0.66 !important;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  "  filter: saturate(1.38) contrast(1.12) !important;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  "  opacity: 0.50 !important;",
                  "  filter: brightness(1.16) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.36)) !important;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:hover::after {',
                  "  opacity: 0.62 !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:is(:empty, [data-state="closed"], [data-closed], [hidden], [aria-hidden="true"], [data-shittim-popup-empty="1"], [data-shittim-popup-stale="1"])::after {',
                  "  display: none !important;",
                  "  background-image: none !important;",
                  "}",
                  ".shittim-menu-crayon-layer {",
                  "  position: absolute !important;",
                  "  inset: 0 !important;",
                  "  margin: 0 !important;",
                  "  padding: 0 !important;",
                  "  border: 0 !important;",
                  "  min-height: 0 !important;",
                  "  height: auto !important;",
                  "  flex: none !important;",
                  "  pointer-events: none !important;",
                  "  user-select: none !important;",
                  "  overflow: hidden !important;",
                  "  border-radius: inherit !important;",
                  "  z-index: -1 !important;",
                  "  opacity: 0.54;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease;",
                  "}",
                  ".shittim-menu-crayon-layer.shittim-crayon-large {",
                  "  opacity: 0.60;",
                  "}",
                  ".shittim-menu-crayon-layer.shittim-crayon-panel {",
                  "  opacity: 0.56;",
                  "}",
                  '[data-shittim-crayon-host="1"]:hover > .shittim-menu-crayon-layer {',
                  "  opacity: 0.66;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-menu-crayon-layer {',
                  "  filter: saturate(1.38) contrast(1.12);",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-menu-crayon-layer {',
                  "  opacity: 0.50;",
                  "  filter: brightness(1.16) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.36));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-menu-crayon-layer.shittim-crayon-large {',
                  "  opacity: 0.56;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"]:hover > .shittim-menu-crayon-layer {',
                  "  opacity: 0.62;",
                  "}",
                  ".shittim-crayon-sticker {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  background-repeat: no-repeat;",
                  "  background-size: contain;",
                  "  background-position: center;",
                  "  animation: shittimCrayonIn 0.18s ease-out both;",
                  "}",
                  ".shittim-panel-crayon-peek {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  z-index: 4;",
                  "  overflow: visible;",
                  "  background-repeat: no-repeat;",
                  "  background-size: contain;",
                  "  background-position: center;",
                  "  opacity: 0.84;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease;",
                  "  animation: shittimCrayonIn 0.22s ease-out both;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-panel-crayon-peek {',
                  "  filter: saturate(1.36) contrast(1.12) drop-shadow(0 1px 2px rgba(18, 92, 170, 0.18));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-panel-crayon-peek {',
                  "  opacity: 0.86;",
                  "  filter: brightness(1.18) saturate(1.26) contrast(1.06) drop-shadow(0 0 5px rgba(194, 168, 255, 0.44)) drop-shadow(0 1px 3px rgba(12, 6, 34, 0.55));",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const clearCrayonHostDecor = (el) => {
              if (!el || el.nodeType !== 1) return;
              el.querySelectorAll(":scope > .shittim-menu-crayon-layer, :scope > .shittim-panel-crayon-peek").forEach((c) => c.remove());
              el.removeAttribute("data-shittim-crayon-host");
              el.removeAttribute("data-shittim-crayon-preset");
              el.removeAttribute("data-shittim-crayon-mode");
              el.style.removeProperty("--shittim-crayon-bg");
              el.style.removeProperty("--shittim-crayon-size");
              el.style.removeProperty("--shittim-crayon-pos");
              if (el.getAttribute("data-shittim-crayon-rel") === "1") {
                el.style.removeProperty("position");
                el.removeAttribute("data-shittim-crayon-rel");
              }
            };

            const clearAllMenuCrayonDoodles = () => {
              ensureMenuCrayonStyle(false);
              document.querySelectorAll(".shittim-menu-crayon-layer, .shittim-panel-crayon-peek").forEach((el) => el.remove());
              document.querySelectorAll('[data-shittim-crayon-host="1"]').forEach((el) => {
                el.removeAttribute("data-shittim-crayon-host");
                el.removeAttribute("data-shittim-crayon-preset");
                el.removeAttribute("data-shittim-crayon-mode");
                el.style.removeProperty("--shittim-crayon-bg");
                el.style.removeProperty("--shittim-crayon-size");
                el.style.removeProperty("--shittim-crayon-pos");
              });
              document.querySelectorAll('[data-shittim-crayon-rel="1"]').forEach((el) => {
                el.style.removeProperty("position");
                el.removeAttribute("data-shittim-crayon-rel");
              });
            };

            const hashCrayonString = (str) => {
              let h = 5381;
              for (let i = 0; i < str.length; i += 1) {
                h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
              }
              return h;
            };

            const CRAYON_MENU_PRESETS = {
              model: {
                main: { key: "catWink", w: 72, h: 38, pos: "right:10px;top:8px;", bgPos: "right 10px top 8px" },
                top: null
              },
              antigravity: {
                main: { key: "catSmile", w: 68, h: 32, pos: "right:8px;bottom:5px;transform:rotate(-4deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small01", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
              },
              workspace: {
                main: { key: "small02", w: 88, h: 58, pos: "right:6px;bottom:4px;transform:rotate(-2deg);", bgPos: "right 6px bottom 4px" },
                top: { key: "small03", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(8deg);", bgPos: "right 8px top 6px" }
              },
              view: {
                main: { key: "catSleep", w: 72, h: 46, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small04", w: 34, h: 54, pos: "right:8px;top:6px;transform:rotate(4deg);", bgPos: "right 8px top 6px" }
              },
              plugins: {
                main: { key: "chickNotes", w: 84, h: 36, pos: "right:8px;bottom:5px;transform:rotate(-2deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small01", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(-6deg);", bgPos: "right 8px top 6px" }
              },
              sidepanel: {
                main: { key: "catWink", w: 74, h: 40, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "cherryCone", w: 34, h: 26, pos: "right:8px;top:6px;transform:rotate(5deg);", bgPos: "right 8px top 6px" }
              },
              general: [
                {
                  main: { key: "catLove", w: 70, h: 42, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "catHappy", w: 70, h: 40, pos: "right:8px;bottom:5px;transform:rotate(-4deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-5deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "cherryCone", w: 68, h: 46, pos: "right:8px;bottom:5px;transform:rotate(3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "small02", w: 84, h: 54, pos: "right:6px;bottom:4px;transform:rotate(-2deg);", bgPos: "right 6px bottom 4px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "small04", w: 42, h: 68, pos: "right:8px;bottom:5px;transform:rotate(4deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-5deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "catWink", w: 72, h: 38, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(5deg);", bgPos: "right 8px top 6px" }
                }
              ]
            };

            const classifyMenuCrayonPreset = (el, rect) => {
              const items = Array.from(el.querySelectorAll('[role="menuitem"], [role="option"], button, a')).slice(0, 10);
              const sampleText = (items.map((n) => (n.textContent || "").trim()).filter(Boolean).join(" | ") || (el.innerText || "").slice(0, 260)).toLowerCase();
              const vw = window.innerWidth || 1280;

              let category = "general";
              let preset = null;
              if (
                /(gemini|claude|gpt|sonnet|opus|haiku|flash|reasoning|effort|google ai ultra|upgrade to.{0,24}ultra|升级.{0,12}ultra|ultra.{0,8}套餐|选择模型|model)/.test(sampleText)
              ) {
                category = "model";
                preset = CRAYON_MENU_PRESETS.model;
              } else if (/(about antigravity|check for updates|preferences|sign out|quit antigravity|设置|偏好|检查更新|退出)/.test(sampleText)) {
                category = "antigravity";
                preset = CRAYON_MENU_PRESETS.antigravity;
              } else if (/(workspace|open folder|new window|close folder|add folder|recent|工作区|打开文件夹|新建窗口)/.test(sampleText)) {
                category = "workspace";
                preset = CRAYON_MENU_PRESETS.workspace;
              } else if (/(appearance|zoom in|zoom out|fullscreen|toggle.*sidebar|layout|theme|外观|缩放|全屏|侧边栏)/.test(sampleText)) {
                category = "view";
                preset = CRAYON_MENU_PRESETS.view;
              } else if (/(plugin|extension|marketplace|mcp server|install.*plugin|插件|扩展|市场)/.test(sampleText)) {
                category = "plugins";
                preset = CRAYON_MENU_PRESETS.plugins;
              } else if (
                /(side panel|overview|terminal|artifacts|changes|files|browser|inspect|侧边面板|概览|终端)/.test(sampleText) ||
                (rect.right > vw * 0.65 && rect.top < 96 && rect.height < 360)
              ) {
                category = "sidepanel";
                preset = CRAYON_MENU_PRESETS.sidepanel;
              } else {
                const seedText = items.slice(0, 2).map((n) => (n.textContent || "").trim()).join("|") || sampleText.slice(0, 60);
                const pool = CRAYON_MENU_PRESETS.general;
                const idx = hashCrayonString(seedText || "shittim") % pool.length;
                category = "general-" + idx;
                preset = pool[idx];
              }

              const compact = rect.height < 130 || rect.width < 180;
              const scale = compact ? (category === "model" ? 0.82 : 0.78) : 1;
              const stickers = [
                {
                  key: preset.main.key,
                  w: Math.round(preset.main.w * scale),
                  h: Math.round(preset.main.h * scale),
                  pos: preset.main.pos,
                  bgPos: preset.main.bgPos || "right 8px bottom 5px"
                }
              ];
              if (!compact && rect.height >= 180 && rect.width >= 190 && preset.top) {
                stickers.push({
                  key: preset.top.key,
                  w: preset.top.w,
                  h: preset.top.h,
                  pos: preset.top.pos,
                  bgPos: preset.top.bgPos || "right 8px top 6px"
                });
              }
              return { id: category + (compact ? ":c" : ":n"), stickers };
            };

            const mountMenuCrayonPseudo = (hostEl, presetId, stickers, crayonUrls) => {
              if (!hostEl || !hostEl.isConnected || !crayonUrls) return;
              if (
                hostEl.getAttribute("data-shittim-crayon-host") === "1" &&
                hostEl.getAttribute("data-shittim-crayon-mode") === "pseudo" &&
                hostEl.getAttribute("data-shittim-crayon-preset") === presetId
              ) {
                return;
              }

              hostEl.querySelectorAll(":scope > .shittim-menu-crayon-layer, :scope > .shittim-panel-crayon-peek").forEach((n) => n.remove());

              const bgImages = [];
              const bgSizes = [];
              const bgPositions = [];
              for (let i = 0; i < stickers.length; i += 1) {
                const s = stickers[i];
                const url = crayonUrls[s.key];
                if (!url) continue;
                bgImages.push('url("' + url + '")');
                bgSizes.push(s.w + "px " + s.h + "px");
                bgPositions.push(s.bgPos || "right 8px bottom 5px");
              }

              if (bgImages.length === 0) {
                clearCrayonHostDecor(hostEl);
                return;
              }

              const cs = getComputedStyle(hostEl);
              if (cs.position === "static") {
                hostEl.style.setProperty("position", "relative", "important");
                hostEl.setAttribute("data-shittim-crayon-rel", "1");
              }

              hostEl.style.setProperty("--shittim-crayon-bg", bgImages.join(", "));
              hostEl.style.setProperty("--shittim-crayon-size", bgSizes.join(", "));
              hostEl.style.setProperty("--shittim-crayon-pos", bgPositions.join(", "));
              hostEl.setAttribute("data-shittim-crayon-host", "1");
              hostEl.setAttribute("data-shittim-crayon-mode", "pseudo");
              hostEl.setAttribute("data-shittim-crayon-preset", presetId);
            };

            const mountCrayonStickers = (hostEl, presetId, stickers, crayonUrls, layerVariantClass, peekSpec) => {
              if (!hostEl || !hostEl.isConnected || !crayonUrls) return;
              const existingLayer = hostEl.querySelector(":scope > .shittim-menu-crayon-layer");
              if (
                hostEl.getAttribute("data-shittim-crayon-host") === "1" &&
                hostEl.getAttribute("data-shittim-crayon-preset") === presetId &&
                existingLayer
              ) {
                return;
              }

              const cs = getComputedStyle(hostEl);
              if (cs.position === "static") {
                hostEl.style.setProperty("position", "relative", "important");
                hostEl.setAttribute("data-shittim-crayon-rel", "1");
              }

              if (existingLayer) existingLayer.remove();
              hostEl.querySelectorAll(":scope > .shittim-panel-crayon-peek").forEach((n) => n.remove());

              const layer = document.createElement("div");
              layer.className = "shittim-menu-crayon-layer" + (layerVariantClass ? " " + layerVariantClass : "");
              layer.setAttribute("aria-hidden", "true");

              let mountedCount = 0;
              for (let i = 0; i < stickers.length; i += 1) {
                const s = stickers[i];
                const url = crayonUrls[s.key];
                if (!url) continue;
                const item = document.createElement("div");
                item.className = "shittim-crayon-sticker";
                item.style.cssText = s.pos + "width:" + s.w + "px;height:" + s.h + 'px;background-image:url("' + url + '");';
                layer.appendChild(item);
                mountedCount += 1;
              }

              if (mountedCount === 0) {
                clearCrayonHostDecor(hostEl);
                return;
              }

              hostEl.setAttribute("data-shittim-crayon-host", "1");
              hostEl.setAttribute("data-shittim-crayon-preset", presetId);
              hostEl.appendChild(layer);

              if (peekSpec && crayonUrls[peekSpec.key]) {
                const peekEl = document.createElement("div");
                peekEl.className = "shittim-panel-crayon-peek";
                peekEl.setAttribute("aria-hidden", "true");
                peekEl.style.cssText = peekSpec.pos + "width:" + peekSpec.w + "px;height:" + peekSpec.h + 'px;background-image:url("' + crayonUrls[peekSpec.key] + '");';
                hostEl.appendChild(peekEl);
              }
            };

            const isPopupClosedOrEmpty = (node) => {
              if (!node || node.nodeType !== 1 || !node.isConnected) return true;
              if (node.id && node.id.startsWith("shittim-")) return true;
              if (node.closest('[id^="shittim-"]')) return true;
              const ds = node.getAttribute("data-state");
              if (
                ds === "closed" ||
                node.hasAttribute("data-closed") ||
                node.hasAttribute("hidden") ||
                node.getAttribute("aria-hidden") === "true" ||
                node.getAttribute("data-shittim-popup-empty") === "1" ||
                node.getAttribute("data-shittim-popup-stale") === "1"
              ) {
                return true;
              }
              const cs = getComputedStyle(node);
              return cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.02;
            };

            const syncMenuCrayonDoodles = (enabled, crayonUrls) => {
              if (!enabled || !crayonUrls) {
                clearAllMenuCrayonDoodles();
                return;
              }
              ensureMenuCrayonStyle(true);

              const decoratedThisPass = new Set();

              syncSettingsModalShell();
              const settingsMainPanel = resolveSettingsContentPanel();

              // 1. 居中弹窗 [role="dialog"] / [role="alertdialog"]（排除全屏遮罩包装层与已由 Settings 接管的弹窗）
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              document.querySelectorAll('[role="dialog"], [role="alertdialog"]').forEach((dlg) => {
                if (isPopupClosedOrEmpty(dlg)) {
                  clearCrayonHostDecor(dlg);
                  return;
                }
                if (settingsMainPanel && dlg === settingsMainPanel) {
                  return;
                }
                const rect = dlg.getBoundingClientRect();
                if (
                  rect.width < 260 ||
                  rect.height < 150 ||
                  dlg.getAttribute("data-shittim-dialog-backdrop") === "1" ||
                  (rect.width >= vw * 0.88 && rect.height >= vh * 0.88) ||
                  dlg.querySelector('[data-testid="settings-sidebar"]')
                ) {
                  clearCrayonHostDecor(dlg);
                  return;
                }
                if (dlg.parentElement && dlg.parentElement.closest('[data-shittim-crayon-host="1"]')) return;
                const cs = getComputedStyle(dlg);
                const canPeekTop = cs.overflow !== "hidden" && cs.overflowY !== "hidden" && rect.top >= 34;
                const stickers = [
                  { key: "catHappy", w: 86, h: 48, pos: "left:10px;bottom:8px;transform:rotate(-3deg);" },
                  { key: "cherryCone", w: 44, h: 34, pos: "right:12px;top:10px;transform:rotate(5deg);" }
                ];
                let peekSpec = null;
                if (canPeekTop) {
                  peekSpec = { key: "catSmile", w: 64, h: 30, pos: "top:-20px;right:28px;transform:rotate(-3deg);" };
                } else {
                  stickers.push({ key: "small01", w: 30, h: 30, pos: "left:10px;top:10px;transform:rotate(-6deg);" });
                }
                decoratedThisPass.add(dlg);
                mountCrayonStickers(dlg, canPeekTop ? "dialog:peek" : "dialog:in", stickers, crayonUrls, "shittim-crayon-large", peekSpec);
              });

              // 2. 下拉二级菜单与选择浮层（覆盖顶栏菜单、Side Panel 菜单、右键/模型选择菜单等，排除 Tooltip 与纯预览）
              const menuNodes = Array.from(
                document.querySelectorAll(
                  '[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper] > *, [data-shittim-topbar="1"] :is([class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"])'
                )
              );
              menuNodes.forEach((node) => {
                if (!node || node.nodeType !== 1 || !node.isConnected) return;
                if (node.matches('button, [role="button"], a, svg, input, textarea, [role="tooltip"], [role="dialog"], [role="alertdialog"]')) return;
                if (isPopupClosedOrEmpty(node)) {
                  clearCrayonHostDecor(node);
                  return;
                }
                if (node.closest('[role="dialog"], [role="alertdialog"], [data-shittim-crayon-host="1"]')) {
                  if (node.closest('[data-shittim-crayon-host="1"]') !== node) return;
                }
                // 若外层容器内部直接包着语义 [role="menu"] / [role="listbox"]，优先装饰内层菜单本身
                if (!node.matches('[role="menu"], [role="listbox"]') && node.querySelector('[role="menu"], [role="listbox"]')) {
                  return;
                }
                const hasInteractiveControls = Boolean(
                  node.querySelector('[role="menuitem"], [role="option"], [role="menuitemcheckbox"], [role="menuitemradio"], button, a, input')
                );
                if (!hasInteractiveControls) return;
                const rect = node.getBoundingClientRect();
                if (rect.width < 116 || rect.height < 56) {
                  clearCrayonHostDecor(node);
                  return;
                }
                const spec = classifyMenuCrayonPreset(node, rect);
                decoratedThisPass.add(node);
                mountMenuCrayonPseudo(node, "menu:" + spec.id, spec.stickers, crayonUrls);
              });

              // 3. Settings 设置界面侧栏与主内容区（含安全卡片压边探头）
              const settingsSidebar = document.querySelector('[data-testid="settings-sidebar"]');
              if (settingsSidebar && !isPopupClosedOrEmpty(settingsSidebar)) {
                const sRect = settingsSidebar.getBoundingClientRect();
                if (sRect.width >= 140 && sRect.height >= 200) {
                  decoratedThisPass.add(settingsSidebar);
                  mountCrayonStickers(
                    settingsSidebar,
                    "settings:sidebar",
                    [
                      { key: "catSleep", w: 86, h: 56, pos: "left:12px;bottom:14px;transform:rotate(-2deg);" },
                      { key: "small03", w: 28, h: 28, pos: "right:12px;top:14px;transform:rotate(8deg);" }
                    ],
                    crayonUrls,
                    "shittim-crayon-panel",
                    null
                  );
                }

                // 查找 Settings 主内容区：复用顶部解析出的可见设置面板
                const settingsMain = settingsMainPanel;
                const mainHost = settingsMain ? settingsMain.closest('[data-shittim-crayon-host="1"]') : null;
                if (settingsMain && (!mainHost || mainHost === settingsMain)) {
                  decoratedThisPass.add(settingsMain);
                  mountCrayonStickers(
                    settingsMain,
                    "settings:main",
                    [
                      { key: "catLove", w: 124, h: 74, pos: "right:20px;bottom:14px;transform:rotate(-3deg);" },
                      { key: "chickNotes", w: 112, h: 48, pos: "left:22px;bottom:16px;transform:rotate(2deg);" },
                      { key: "small04", w: 56, h: 92, pos: "right:20px;top:18px;transform:rotate(5deg);" }
                    ],
                    crayonUrls,
                    "shittim-crayon-large",
                    null
                  );

                  // 为首个安全设置分区/卡片加 1 枚压边探头主角贴纸
                  const mainRect = settingsMain.getBoundingClientRect();
                  const cardCandidates = settingsMain.querySelectorAll('section, [class*="rounded-xl"], [class*="rounded-lg"], [class~="bg-card"]');
                  for (let i = 0; i < cardCandidates.length; i += 1) {
                    const card = cardCandidates[i];
                    const cardHost = card.closest('[data-shittim-crayon-host="1"]');
                    if (isPopupClosedOrEmpty(card) || (cardHost && cardHost !== settingsMain && cardHost !== card)) {
                      continue;
                    }
                    const cr = card.getBoundingClientRect();
                    const cCs = getComputedStyle(card);
                    if (
                      cr.width >= 300 &&
                      cr.height >= 90 &&
                      cr.top >= 48 &&
                      cr.top - mainRect.top >= 22 &&
                      cCs.overflow !== "hidden" &&
                      cCs.overflowY !== "hidden"
                    ) {
                      decoratedThisPass.add(card);
                      mountCrayonStickers(
                        card,
                        "settings:card-peek",
                        [{ key: "small01", w: 28, h: 28, pos: "right:12px;bottom:8px;transform:rotate(-5deg);" }],
                        crayonUrls,
                        "shittim-crayon-panel",
                        { key: "catWink", w: 64, h: 35, pos: "top:-21px;right:24px;transform:rotate(-3deg);" }
                      );
                      break;
                    }
                  }
                }
              }

              // 4. 右侧 Side Panel / Overview 主体（避开右上 activeClueTrUrl 与右下联邦学生会水印）
              document.querySelectorAll('.animate-overview-panel, .agy-inset-shell [data-side-panel-body]').forEach((panel) => {
                if (isPopupClosedOrEmpty(panel)) {
                  clearCrayonHostDecor(panel);
                  return;
                }
                if (panel.closest('[data-shittim-crayon-host="1"]') && panel.closest('[data-shittim-crayon-host="1"]') !== panel) return;
                const pr = panel.getBoundingClientRect();
                if (pr.width < 220 || pr.height < 240) return;
                decoratedThisPass.add(panel);
                mountCrayonStickers(
                  panel,
                  "sidepanel:body",
                  [
                    { key: "small02", w: 94, h: 62, pos: "left:12px;bottom:10px;transform:rotate(-2deg);" },
                    { key: "small03", w: 30, h: 30, pos: "left:12px;top:12px;transform:rotate(-6deg);" }
                  ],
                  crayonUrls,
                  "shittim-crayon-panel",
                  null
                );
              });

              // 5. 清理已消失或不再符合条件的旧宿主
              document.querySelectorAll('[data-shittim-crayon-host="1"]').forEach((host) => {
                if (!decoratedThisPass.has(host)) {
                  clearCrayonHostDecor(host);
                }
              });
            };

            let menuCrayonRaf = 0;
            const scheduleMenuCrayonSync = () => {
              if (menuCrayonRaf) return;
              menuCrayonRaf = requestAnimationFrame(() => {
                menuCrayonRaf = 0;
                const cur = window.__shittimBgConfig;
                if (!cur) return;
                const uiAlphaNow = typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88;
                const active = cur.mode !== "off" || uiAlphaNow < 0.999;
                syncMenuCrayonDoodles(active && cur.showComposerDoodles !== false, cur.crayonDecorUrls || null);
              });
            };
            window.__shittimSyncMenuCrayonDoodles = scheduleMenuCrayonSync;

            const ensureTopbarMenuObserver = () => {
              const tb = document.querySelector('[data-shittim-topbar="1"]');
              if (!tb || tb.dataset.shittimMenuObserved === "1" || typeof MutationObserver !== "function") return;
              tb.dataset.shittimMenuObserved = "1";
              const tbObs = new MutationObserver((mutations) => {
                for (let i = 0; i < mutations.length; i += 1) {
                  const m = mutations[i];
                  const t = m.target && m.target.nodeType === 1 ? m.target : null;
                  if (t && (t.closest(".shittim-menu-crayon-layer, .shittim-panel-crayon-peek") || (t.id && t.id.startsWith("shittim-")))) {
                    continue;
                  }
                  scheduleMenuCrayonSync();
                  break;
                }
              });
              tbObs.observe(tb, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["data-state", "aria-expanded", "hidden"]
              });
            };

            const resolveSettingsContentPanel = () => {
              const settingsSidebar = document.querySelector('[data-testid="settings-sidebar"]');
              if (!settingsSidebar || isPopupClosedOrEmpty(settingsSidebar)) return null;
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const hasSettingsContent = (el) =>
                Boolean(el && el.querySelector('h1, h2, h3, button, input, select, [role="switch"], [role="radiogroup"]'));

              const drillToVisibleBox = (root) => {
                let cur = root;
                for (let depth = 0; depth < 6 && cur; depth += 1) {
                  const r = cur.getBoundingClientRect();
                  const cs = getComputedStyle(cur);
                  const bg = parseRgba(cs.backgroundColor);
                  const borderW = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderLeftWidth) || 0);
                  const isFull = r.width >= vw * 0.90 && r.height >= vh * 0.90;
                  const isTransparent = (!bg || bg.a < 0.08) && borderW === 0;
                  if (!isFull && !isTransparent) break;

                  const children = Array.from(cur.children).filter((ch) => {
                    if (ch === settingsSidebar || ch.contains(settingsSidebar) || isPopupClosedOrEmpty(ch)) return false;
                    const cr = ch.getBoundingClientRect();
                    return cr.width >= 320 && cr.height >= 240 && hasSettingsContent(ch);
                  });
                  if (children.length !== 1) break;
                  const ch = children[0];
                  const cr = ch.getBoundingClientRect();
                  const cCs = getComputedStyle(ch);
                  const cBg = parseRgba(cCs.backgroundColor);
                  const cBorder = (parseFloat(cCs.borderTopWidth) || 0) + (parseFloat(cCs.borderLeftWidth) || 0);
                  const cRadius = parseFloat(cCs.borderTopLeftRadius) || 0;
                  const isSmaller = cr.width < r.width - 12 || cr.height < r.height - 12;
                  const hasSurface = (cBg && cBg.a >= 0.25) || cBorder > 0 || cRadius >= 6;
                  if (!isFull && !isSmaller && !hasSurface) break;
                  cur = ch;
                }
                return cur;
              };

              const candidates = [];
              if (settingsSidebar.parentElement) {
                Array.from(settingsSidebar.parentElement.children).forEach((sib) => {
                  if (sib !== settingsSidebar && !isPopupClosedOrEmpty(sib)) {
                    candidates.push(sib);
                  }
                });
              }
              document.querySelectorAll('[role="dialog"]:not([data-state="closed"]):not([hidden])').forEach((dlg) => {
                if (!isPopupClosedOrEmpty(dlg)) candidates.push(dlg);
              });
              const mainCand = document.querySelector('[data-main-content-body]');
              if (mainCand && !isPopupClosedOrEmpty(mainCand)) {
                candidates.push(mainCand);
              }

              for (let i = 0; i < candidates.length; i += 1) {
                const cand = candidates[i];
                const cr = cand.getBoundingClientRect();
                if (cr.width < 320 || cr.height < 240 || !hasSettingsContent(cand)) continue;
                const box = drillToVisibleBox(cand);
                if (!box) continue;
                const br = box.getBoundingClientRect();
                const bCs = getComputedStyle(box);
                const bBg = parseRgba(bCs.backgroundColor);
                const isTransparentFull = br.width >= vw * 0.94 && br.height >= vh * 0.94 && (!bBg || bBg.a < 0.1);
                if (!isTransparentFull && br.width >= 320 && br.height >= 240 && hasSettingsContent(box)) {
                  return box;
                }
              }
              return null;
            };

            const syncSettingsModalShell = () => {
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const backdropSet = new Set();
              const modalSet = new Set();
              const settingsPanel = resolveSettingsContentPanel();

              document.querySelectorAll('[role="dialog"], [role="alertdialog"]').forEach((dlg) => {
                if (isPopupClosedOrEmpty(dlg)) return;
                const dr = dlg.getBoundingClientRect();
                const isFullViewport = dr.width >= vw * 0.88 && dr.height >= vh * 0.88;
                const wrapsSettingsPanel = Boolean(settingsPanel && dlg !== settingsPanel && dlg.contains(settingsPanel));
                if (isFullViewport || wrapsSettingsPanel) {
                  backdropSet.add(dlg);
                }
              });

              if (settingsPanel) {
                modalSet.add(settingsPanel);
              }

              document.querySelectorAll("[data-shittim-dialog-backdrop='1']").forEach((el) => {
                if (!backdropSet.has(el)) el.removeAttribute("data-shittim-dialog-backdrop");
              });
              backdropSet.forEach((el) => {
                if (el.getAttribute("data-shittim-dialog-backdrop") !== "1") {
                  el.setAttribute("data-shittim-dialog-backdrop", "1");
                }
              });
              document.querySelectorAll("[data-shittim-settings-modal='1']").forEach((el) => {
                if (!modalSet.has(el)) el.removeAttribute("data-shittim-settings-modal");
              });
              modalSet.forEach((el) => {
                if (el.getAttribute("data-shittim-settings-modal") !== "1") {
                  el.setAttribute("data-shittim-settings-modal", "1");
                }
              });
            };

            const clearSettingsCapsuleTags = () => {
              document.querySelectorAll("[data-shittim-settings-main='1']").forEach((el) => el.removeAttribute("data-shittim-settings-main"));
              document.querySelectorAll("[data-shittim-capsule-track='1']").forEach((el) => {
                el.removeAttribute("data-shittim-capsule-track");
                el.removeAttribute("data-shittim-capsule-has-thumb");
              });
              document.querySelectorAll("[data-shittim-capsule-item='1']").forEach((el) => {
                el.removeAttribute("data-shittim-capsule-item");
                el.removeAttribute("data-shittim-capsule-active");
              });
              document.querySelectorAll("[data-shittim-capsule-thumb='1']").forEach((el) => el.removeAttribute("data-shittim-capsule-thumb"));
            };

            const syncSettingsCapsuleToggles = (enabled) => {
              if (!enabled) {
                clearSettingsCapsuleTags();
                return;
              }
              syncSettingsModalShell();
              const roots = [];
              const settingsMain = resolveSettingsContentPanel();
              if (settingsMain) {
                settingsMain.setAttribute("data-shittim-settings-main", "1");
                roots.push(settingsMain);
              }
              document.querySelectorAll('[role="dialog"]:not([data-state="closed"]):not([hidden])').forEach((dlg) => {
                if (!roots.some((r) => r === dlg || r.contains(dlg))) {
                  const dr = dlg.getBoundingClientRect();
                  if (dr.width >= 320 && dr.height >= 200) roots.push(dlg);
                }
              });
              if (roots.length === 0) return;

              const trackedSet = new Set();
              const itemSet = new Set();
              const activeSet = new Set();
              const thumbSet = new Set();
              const hasThumbSet = new Set();

              const attachSettingsObserver = (root) => {
                if (!root || root.dataset.shittimSettingsObserved === "1" || typeof MutationObserver !== "function") return;
                root.dataset.shittimSettingsObserved = "1";
                let sRaf = 0;
                // 仅监听结构与交互状态属性，绝不监听 data-shittim-* 或 style 防止自触发循环
                const sObs = new MutationObserver(() => {
                  if (sRaf) return;
                  sRaf = requestAnimationFrame(() => {
                    sRaf = 0;
                    syncSettingsCapsuleToggles(resolveFolderThemeActive());
                  });
                });
                sObs.observe(root, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  attributeFilter: ["class", "aria-checked", "aria-selected", "aria-pressed", "data-state", "data-selected", "data-active", "data-checked"]
                });
              };

              const resolveActiveCapsuleOption = (trackEl, btns) => {
                for (let i = 0; i < btns.length; i += 1) {
                  const b = btns[i];
                  const ds = b.getAttribute("data-state");
                  if (
                    b.getAttribute("aria-checked") === "true" ||
                    b.getAttribute("aria-selected") === "true" ||
                    b.getAttribute("aria-pressed") === "true" ||
                    ds === "active" ||
                    ds === "checked" ||
                    ds === "on" ||
                    b.getAttribute("data-selected") === "true" ||
                    b.getAttribute("data-active") === "true" ||
                    (b.hasAttribute("data-checked") && b.getAttribute("data-checked") !== "false")
                  ) {
                    return { activeBtn: b, thumbEl: null };
                  }
                }

                // 若使用绝对定位滑动胶囊指示器，按水平中心最近原则匹配当前选中项
                const childEls = Array.from(trackEl.children);
                for (let i = 0; i < childEls.length; i += 1) {
                  const ch = childEls[i];
                  if (ch.matches('button, [role="radio"], [role="tab"]') || ch.querySelector('button, [role="radio"], [role="tab"]')) {
                    continue;
                  }
                  const chCs = getComputedStyle(ch);
                  const chRect = ch.getBoundingClientRect();
                  const chBg = parseRgba(chCs.backgroundColor);
                  if (
                    chCs.position === "absolute" &&
                    chRect.width >= 16 &&
                    chRect.height >= 16 &&
                    ((chBg && chBg.a > 0.05) || (chCs.boxShadow && chCs.boxShadow !== "none"))
                  ) {
                    const thumbCx = (chRect.left + chRect.right) / 2;
                    let bestBtn = null;
                    let bestDist = Infinity;
                    for (let j = 0; j < btns.length; j += 1) {
                      const br = btns[j].getBoundingClientRect();
                      const dist = Math.abs((br.left + br.right) / 2 - thumbCx);
                      if (dist < bestDist) {
                        bestDist = dist;
                        bestBtn = btns[j];
                      }
                    }
                    return { activeBtn: bestBtn, thumbEl: ch };
                  }
                }

                // 纯 React + Tailwind 胶囊按钮：暂时剥离本插件属性以读取原生背景与阴影差异
                const prevStates = btns.map((b) => ({
                  btn: b,
                  hadItem: b.hasAttribute("data-shittim-capsule-item"),
                  hadActive: b.hasAttribute("data-shittim-capsule-active")
                }));
                prevStates.forEach((s) => {
                  if (s.hadItem) s.btn.removeAttribute("data-shittim-capsule-item");
                  if (s.hadActive) s.btn.removeAttribute("data-shittim-capsule-active");
                });

                let bestScore = -1;
                let bestBtn = null;
                const scores = btns.map((b) => {
                  const bCs = getComputedStyle(b);
                  const bg = parseRgba(bCs.backgroundColor);
                  let score = 0;
                  if (bg && bg.a > 0.04) {
                    score += bg.a * 100;
                    const lum = (0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b) / 255;
                    score += lum * 12;
                  }
                  if (bCs.boxShadow && bCs.boxShadow !== "none") {
                    score += 30;
                  }
                  const cls = typeof b.className === "string" ? b.className : "";
                  if (/\b(bg-card|bg-background|bg-popover|bg-accent|bg-secondary|bg-primary|shadow-sm|shadow)\b/.test(cls) && !/\bbg-transparent\b/.test(cls)) {
                    score += 20;
                  }
                  return score;
                });

                prevStates.forEach((s) => {
                  if (s.hadItem) s.btn.setAttribute("data-shittim-capsule-item", "1");
                  if (s.hadActive) s.btn.setAttribute("data-shittim-capsule-active", "1");
                });

                const minScore = Math.min(...scores);
                const maxScore = Math.max(...scores);
                if (maxScore > minScore + 2) {
                  for (let i = 0; i < scores.length; i += 1) {
                    if (scores[i] > bestScore) {
                      bestScore = scores[i];
                      bestBtn = btns[i];
                    }
                  }
                }
                return { activeBtn: bestBtn, thumbEl: null };
              };

              roots.forEach((root) => {
                attachSettingsObserver(root);
                const candidates = root.querySelectorAll('[role="radiogroup"], [role="tablist"], div');
                for (let i = 0; i < candidates.length; i += 1) {
                  const el = candidates[i];
                  if (el.closest('[data-shittim-topbar="1"], [data-shittim-sidebar="1"], [data-testid="settings-sidebar"], [data-testid="conversation-list-sidebar"], [data-testid="agent-input-box"], [data-testid="conversation-view"], [role="menu"], [role="listbox"]')) {
                    continue;
                  }
                  const rect = el.getBoundingClientRect();
                  if (rect.width < 60 || rect.width > 540 || rect.height < 22 || rect.height > 48) continue;

                  const cs = getComputedStyle(el);
                  const disp = cs.display;
                  if (disp !== "flex" && disp !== "inline-flex" && disp !== "grid" && disp !== "inline-grid") continue;

                  const radiusPx = parseFloat(cs.borderTopLeftRadius) || 0;
                  const cls = typeof el.className === "string" ? el.className : "";
                  if (radiusPx < 12 && !/\brounded-full\b/.test(cls)) continue;

                  const rawBtns = Array.from(el.querySelectorAll('button, [role="radio"], [role="tab"]')).filter((b) => {
                    const br = b.getBoundingClientRect();
                    return br.width >= 16 && br.height >= 18;
                  });
                  if (rawBtns.length < 2 || rawBtns.length > 6) continue;

                  // 确保当前节点是最内层包裹这组按钮的胶囊轨道，避免外层容器误打标
                  const childHasAll = Array.from(el.children).some((ch) =>
                    rawBtns.every((b) => ch === b || ch.contains(b))
                  );
                  if (childHasAll) continue;

                  let minTop = Infinity;
                  let maxTop = -Infinity;
                  let validBtns = true;
                  const btnRects = [];
                  for (let j = 0; j < rawBtns.length; j += 1) {
                    const b = rawBtns[j];
                    const br = b.getBoundingClientRect();
                    if (br.height > 44 || br.height < rect.height * 0.5) {
                      validBtns = false;
                      break;
                    }
                    if (((b.textContent || "").trim()).length > 45) {
                      validBtns = false;
                      break;
                    }
                    if (br.top < minTop) minTop = br.top;
                    if (br.top > maxTop) maxTop = br.top;
                    btnRects.push(br);
                  }
                  if (!validBtns || maxTop - minTop > 8) continue;
                  if (btnRects[1].left < btnRects[0].right - 6) continue;

                  trackedSet.add(el);
                  rawBtns.forEach((b) => itemSet.add(b));
                  const { activeBtn, thumbEl } = resolveActiveCapsuleOption(el, rawBtns);
                  if (activeBtn) activeSet.add(activeBtn);
                  if (thumbEl) {
                    thumbSet.add(thumbEl);
                    hasThumbSet.add(el);
                  }
                }
              });

              document.querySelectorAll("[data-shittim-capsule-track='1']").forEach((el) => {
                if (!trackedSet.has(el)) {
                  el.removeAttribute("data-shittim-capsule-track");
                  el.removeAttribute("data-shittim-capsule-has-thumb");
                }
              });
              document.querySelectorAll("[data-shittim-capsule-item='1']").forEach((el) => {
                if (!itemSet.has(el)) {
                  el.removeAttribute("data-shittim-capsule-item");
                  el.removeAttribute("data-shittim-capsule-active");
                }
              });
              document.querySelectorAll("[data-shittim-capsule-active='1']").forEach((el) => {
                if (!activeSet.has(el)) el.removeAttribute("data-shittim-capsule-active");
              });
              document.querySelectorAll("[data-shittim-capsule-thumb='1']").forEach((el) => {
                if (!thumbSet.has(el)) el.removeAttribute("data-shittim-capsule-thumb");
              });

              trackedSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-track") !== "1") {
                  el.setAttribute("data-shittim-capsule-track", "1");
                }
                if (hasThumbSet.has(el)) {
                  if (el.getAttribute("data-shittim-capsule-has-thumb") !== "1") {
                    el.setAttribute("data-shittim-capsule-has-thumb", "1");
                  }
                } else if (el.hasAttribute("data-shittim-capsule-has-thumb")) {
                  el.removeAttribute("data-shittim-capsule-has-thumb");
                }
              });
              itemSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-item") !== "1") {
                  el.setAttribute("data-shittim-capsule-item", "1");
                }
              });
              activeSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-active") !== "1") {
                  el.setAttribute("data-shittim-capsule-active", "1");
                }
              });
              thumbSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-thumb") !== "1") {
                  el.setAttribute("data-shittim-capsule-thumb", "1");
                }
              });
            };
            window.__shittimSyncSettingsCapsules = () => syncSettingsCapsuleToggles(resolveFolderThemeActive());

            const clearSidebarFolderTags = () => {
              document.querySelectorAll("[data-shittim-section-header='1']").forEach((el) => el.removeAttribute("data-shittim-section-header"));
              document.querySelectorAll("[data-shittim-section-label='1']").forEach((el) => el.removeAttribute("data-shittim-section-label"));
              document.querySelectorAll("[data-shittim-section-btn='1']").forEach((el) => el.removeAttribute("data-shittim-section-btn"));
              document.querySelectorAll("[data-shittim-section-new-btn='1']").forEach((el) => el.removeAttribute("data-shittim-section-new-btn"));
              document.querySelectorAll("[data-shittim-new-conv='1']").forEach((el) => el.removeAttribute("data-shittim-new-conv"));
              document.querySelectorAll("[data-shittim-project-folder='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-folder");
                el.removeAttribute("data-shittim-folder-open");
              });
              document.querySelectorAll("[data-shittim-project-action='1']").forEach((el) => el.removeAttribute("data-shittim-project-action"));
              document.querySelectorAll("[data-shittim-folder-icon='1']").forEach((el) => el.removeAttribute("data-shittim-folder-icon"));
              document.querySelectorAll("[data-shittim-pos-rel='1']").forEach((el) => el.removeAttribute("data-shittim-pos-rel"));
              document.querySelectorAll("[data-shittim-sticky-watch='1']").forEach((el) => el.removeAttribute("data-shittim-sticky-watch"));
              document.querySelectorAll("[data-shittim-sticky-pinned='1']").forEach((el) => el.removeAttribute("data-shittim-sticky-pinned"));
              document.querySelectorAll("[data-shittim-row-capsule='1']").forEach((el) => el.removeAttribute("data-shittim-row-capsule"));
              document.querySelectorAll("[data-shittim-row-action-btn='1']").forEach((el) => el.removeAttribute("data-shittim-row-action-btn"));
              document.querySelectorAll("[data-shittim-row-action-next='1']").forEach((el) => el.removeAttribute("data-shittim-row-action-next"));
              document.querySelectorAll("[data-shittim-row-mask-clear='1']").forEach((el) => el.removeAttribute("data-shittim-row-mask-clear"));
              document.querySelectorAll("[data-shittim-row-spacer='1']").forEach((el) => el.removeAttribute("data-shittim-row-spacer"));
              document.querySelectorAll("[data-shittim-shortcut-masked='1']").forEach((el) => el.removeAttribute("data-shittim-shortcut-masked"));
              document.querySelectorAll("[data-shittim-row-host='1']").forEach((el) => el.removeAttribute("data-shittim-row-host"));
              document.querySelectorAll("[data-shittim-row-tagged='1']").forEach((el) => el.removeAttribute("data-shittim-row-tagged"));
              document.querySelectorAll("[data-shittim-capsule-open='1']").forEach((el) => el.removeAttribute("data-shittim-capsule-open"));
              document.querySelectorAll("[data-shittim-row-capsule-wrap='1']").forEach((el) => el.removeAttribute("data-shittim-row-capsule-wrap"));
            };

            const SIDEBAR_ROW_SEL = '[data-testid="conversation-row-sidebar"], .agy-sidebar-row';
            const SIDEBAR_HOST_SEL = '[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)';

            // 零布局读取同步预打标：绝不调用 getComputedStyle / getBoundingClientRect，滚动与悬停永不拆标
            const tagConversationRowCapsule = (row, force = false) => {
              if (!row || row.nodeType !== 1) return;
              if (!force && row.getAttribute("data-shittim-row-tagged") === "1") return;
              const collectBtns = (container, excludeSubtree) => {
                const list = [];
                const all = container.querySelectorAll("button, [role='button']");
                for (let i = 0; i < all.length; i += 1) {
                  const btn = all[i];
                  if (btn === row || (excludeSubtree && excludeSubtree.contains(btn))) continue;
                  if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-shittim-section-header="1"], [data-shittim-project-folder="1"], .agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"]')) {
                    continue;
                  }
                  if (!btn.querySelector("svg") && !btn.getAttribute("aria-label") && !btn.getAttribute("title")) {
                    continue;
                  }
                  if ((btn.textContent || "").replace(/\s+/g, "").length > 2) {
                    continue;
                  }
                  list.push(btn);
                }
                return list;
              };

              let scopeRoot = row;
              let btns = collectBtns(row, null);
              if (btns.length === 0 && row.parentElement && row.parentElement !== document.body && !row.parentElement.matches(SIDEBAR_HOST_SEL)) {
                const parent = row.parentElement;
                if (parent.querySelectorAll(SIDEBAR_ROW_SEL).length === 1) {
                  btns = collectBtns(parent, row);
                  if (btns.length > 0) {
                    scopeRoot = parent;
                  }
                }
              }
              if (btns.length === 0 || btns.length > 5) return;

              let capsule = null;
              const isInvalidCapsule = (el) =>
                !el ||
                el === scopeRoot ||
                el === row ||
                el === document.body ||
                el.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [role="button"], li, a, .grow, .agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"]');

              if (btns.length === 1) {
                const p1 = btns[0].parentElement;
                if (!isInvalidCapsule(p1)) {
                  capsule = p1;
                }
              } else {
                for (let p = btns[0].parentElement; p && p !== scopeRoot && p !== row && p !== document.body; p = p.parentElement) {
                  if (isInvalidCapsule(p)) continue;
                  let containsAll = true;
                  for (let k = 1; k < btns.length; k += 1) {
                    if (!p.contains(btns[k])) {
                      containsAll = false;
                      break;
                    }
                  }
                  if (containsAll) {
                    capsule = p;
                    break;
                  }
                }
              }

              const isShortcutMasked = Boolean(
                row.querySelector(".agy-shortcut-masked-actions") ||
                (capsule && (capsule.matches(".agy-shortcut-masked-actions") || capsule.closest(".agy-shortcut-masked-actions") || capsule.querySelector(".agy-shortcut-masked-actions")))
              );
              let isOpen = false;
              for (let i = 0; i < btns.length; i += 1) {
                if (btns[i].getAttribute("data-state") === "open" || btns[i].getAttribute("aria-expanded") === "true") {
                  isOpen = true;
                  break;
                }
              }

              if (capsule) {
                if (capsule.getAttribute("data-shittim-row-capsule") !== "1") {
                  capsule.setAttribute("data-shittim-row-capsule", "1");
                }
                if (isOpen) {
                  if (capsule.getAttribute("data-shittim-capsule-open") !== "1") {
                    capsule.setAttribute("data-shittim-capsule-open", "1");
                  }
                } else if (capsule.hasAttribute("data-shittim-capsule-open")) {
                  capsule.removeAttribute("data-shittim-capsule-open");
                }
                if (isShortcutMasked) {
                  if (capsule.getAttribute("data-shittim-shortcut-masked") !== "1") {
                    capsule.setAttribute("data-shittim-shortcut-masked", "1");
                  }
                } else if (capsule.hasAttribute("data-shittim-shortcut-masked")) {
                  capsule.removeAttribute("data-shittim-shortcut-masked");
                }

                const capChildren = capsule.children;
                for (let i = 0; i < capChildren.length; i += 1) {
                  const ch = capChildren[i];
                  if (ch.matches("button, [role='button']") || ch.querySelector("button, [role='button'], svg")) continue;
                  if (!(ch.textContent || "").replace(/\s+/g, "")) {
                    if (ch.getAttribute("data-shittim-row-spacer") !== "1") {
                      ch.setAttribute("data-shittim-row-spacer", "1");
                    }
                  }
                }

                if (btns[0].hasAttribute("data-shittim-row-action-next")) {
                  btns[0].removeAttribute("data-shittim-row-action-next");
                }
                for (let i = 1; i < btns.length; i += 1) {
                  if (btns[i].getAttribute("data-shittim-row-action-next") !== "1") {
                    btns[i].setAttribute("data-shittim-row-action-next", "1");
                  }
                }

                let curChild = capsule;
                let wp = capsule.parentElement;
                for (let d = 0; wp && d < 4 && wp !== document.body; d += 1, curChild = wp, wp = wp.parentElement) {
                  const sibs = wp.children;
                  for (let i = 0; i < sibs.length; i += 1) {
                    const sib = sibs[i];
                    if (sib === curChild || sib.contains(curChild) || curChild.contains(sib)) continue;
                    if (sib.matches('button, [role="button"], .grow, [data-selected="true"], [aria-selected="true"], [class~="bg-sidebar-secondary"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row, .agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"], [role="status"], [role="progressbar"], span[class*="rounded-full"]')) {
                      continue;
                    }
                    if (!sib.querySelector("button, [role='button']") && !(sib.textContent || "").replace(/\s+/g, "")) {
                      if (sib.getAttribute("data-shittim-row-mask-clear") !== "1") {
                        sib.setAttribute("data-shittim-row-mask-clear", "1");
                      }
                    }
                  }
                  if (wp === scopeRoot || wp === row) break;
                  if (!wp.matches('[data-selected="true"], [aria-selected="true"], [class~="bg-sidebar-secondary"], .agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"], .grow')) {
                    if (wp.getAttribute("data-shittim-row-mask-clear") !== "1") {
                      wp.setAttribute("data-shittim-row-mask-clear", "1");
                    }
                    if (wp.getAttribute("data-shittim-row-capsule-wrap") !== "1") {
                      wp.setAttribute("data-shittim-row-capsule-wrap", "1");
                    }
                  }
                }
                if (scopeRoot.getAttribute("data-shittim-row-host") !== "1") {
                  scopeRoot.setAttribute("data-shittim-row-host", "1");
                }
                if (row.getAttribute("data-shittim-row-tagged") !== "1") {
                  row.setAttribute("data-shittim-row-tagged", "1");
                }
              } else {
                for (let i = 0; i < btns.length; i += 1) {
                  const btn = btns[i];
                  if (btn.getAttribute("data-shittim-row-action-btn") !== "1") {
                    btn.setAttribute("data-shittim-row-action-btn", "1");
                  }
                  if (isShortcutMasked) {
                    if (btn.getAttribute("data-shittim-shortcut-masked") !== "1") {
                      btn.setAttribute("data-shittim-shortcut-masked", "1");
                    }
                  } else if (btn.hasAttribute("data-shittim-shortcut-masked")) {
                    btn.removeAttribute("data-shittim-shortcut-masked");
                  }
                }
                if (scopeRoot.getAttribute("data-shittim-row-host") !== "1") {
                  scopeRoot.setAttribute("data-shittim-row-host", "1");
                }
                if (row.getAttribute("data-shittim-row-tagged") !== "1") {
                  row.setAttribute("data-shittim-row-tagged", "1");
                }
              }
            };

            const tagSidebarRowCapsulesInRoot = (root) => {
              if (!root || root.nodeType !== 1) return;
              if (root.matches && root.matches(SIDEBAR_ROW_SEL)) {
                tagConversationRowCapsule(root);
                return;
              }
              if (root.querySelectorAll) {
                const rows = root.querySelectorAll(SIDEBAR_ROW_SEL);
                for (let i = 0; i < rows.length; i += 1) {
                  tagConversationRowCapsule(rows[i]);
                }
              }
            };

            const resolveFolderThemeActive = () => {
              const curCfg = window.__shittimBgConfig;
              if (!curCfg) return false;
              const uiAlphaNow = typeof curCfg.uiOpacity === "number" ? curCfg.uiOpacity : 0.88;
              return curCfg.mode !== "off" || uiAlphaNow < 0.999;
            };

            const stickyHostMetaCache = typeof WeakMap === "function" ? new WeakMap() : null;
            const SIDEBAR_SECTION_TITLE_RE = /^(projects|pinned|recents?|recent chats?|conversations?|workspaces?|folders?|archived|favorites?|starred|all chats?|history|项目|置顶|最近|会话|对话|工作区|文件夹|归档)$/i;

            // 文件夹 SVG 形态判定（复用至全量重扫与虚拟滚动增量快速路径，零重复闭包分配）
            const classifyFolderSvg = (svg) => {
              const meta = [
                svg.getAttribute("class") || "",
                svg.getAttribute("data-lucide") || "",
                svg.getAttribute("data-icon") || "",
                svg.getAttribute("aria-label") || ""
              ].join(" ").toLowerCase();
              if (/(folder-plus|folder-add|folder-minus|folder-x|folder-search|file-plus|plus|more|dots|ellipsis|chevron|arrow|trash|edit|pencil)/.test(meta)) {
                return null;
              }
              if (/folder-open/.test(meta)) return "open";
              if (/\bfolder\b/.test(meta)) return "closed";

              const paths = Array.from(svg.querySelectorAll("path")).map((p) => p.getAttribute("d") || "").join(" ");
              const lines = Array.from(svg.querySelectorAll("line")).map((l) => [l.getAttribute("x1"), l.getAttribute("y1"), l.getAttribute("x2"), l.getAttribute("y2")].join(",")).join(" ");
              const circles = svg.querySelectorAll("circle").length;
              if (circles >= 3 && !paths) return null;
              if (!paths || paths.length < 24) return null;
              // 排除纯折线小箭头 chevron（如 "M9 18 6-6" / "m6 9 6 6 6-6"）
              if (/^\s*m\s*[\d.]+[,\s]+[\d.]+(?:\s*l?\s*[-\d.]+[,\s]+[-\d.]+){2,3}\s*$/i.test(paths)) {
                return null;
              }
              if (/(m12\s*10v6|m9\s*13h6|m12\s*11v6|m9\s*14h6|m15\s*19v-6|m12\s*16h6)/i.test(paths) || /12,10,12,16|9,13,15,13/.test(lines)) {
                return null;
              }
              if (/(m6\s*14|1\.5-2\.9|1\.45-2\.9|1\.94\s*2\.86|20a2\s+2\s+0\s+0\s+1-1\.94|9\.24\s*10h20)/i.test(paths)) {
                return "open";
              }
              if (/(h4a2\s+2\s+0\s+0\s+1-2-2v5|v5a2\s+2\s+0\s+0\s+1\s+2-2h3\.9|h3\.93a2|20a2\s+2\s+0\s+0\s+0\s+2-2v8|m4\s+20h16a2|m2\s+6a2\s+2\s+0\s+0\s+1\s+2-2h5l2\s+2|m10\s*4h4|m14\.5\s*3|m20\s*6h-8)/i.test(paths)) {
                return "closed";
              }
              return "unknown";
            };

            // 虚拟滚动增量快速打标：返回 "handled"（已精准打标或确认纯普通占位/空文案节点无需重扫）或 "rescan"（命中分组头/吸顶条需回退全量同步）
            const tryIncrementalTagFolderNode = (sidebar, node, sRect) => {
              if (!node || node.nodeType !== 1) return "handled";
              if (node.matches('[class*="sticky"], [data-shittim-section-header="1"]') || node.querySelector('[class*="sticky"], [data-shittim-section-header="1"]')) {
                return "rescan";
              }
              const txtShort = (node.textContent || "").replace(/\s+/g, " ").trim();
              if (txtShort && txtShort.length <= 24 && SIDEBAR_SECTION_TITLE_RE.test(txtShort)) {
                return "rescan";
              }
              // 若新增节点不含任何 svg（例如 "No conversations yet" 空提示、分隔线、虚拟列表 spacer），直接跳过不触发全量重扫
              const svgs = node.tagName === "SVG" ? [node] : Array.from(node.querySelectorAll("svg"));
              if (svgs.length === 0) return "handled";

              const sWidth = sRect ? sRect.width : sidebar.getBoundingClientRect().width;
              for (let i = 0; i < svgs.length; i += 1) {
                const svg = svgs[i];
                if (svg.getAttribute("data-shittim-folder-icon") === "1") continue;
                if (svg.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-section-header="1"]')) {
                  continue;
                }
                const nearBtn = svg.closest("button, a, [role='button']");
                if (nearBtn) {
                  const lbl = (nearBtn.getAttribute("aria-label") || nearBtn.textContent || "").trim();
                  if (/new\s+(conversation|chat)/i.test(lbl)) continue;
                }
                const svgKind = classifyFolderSvg(svg);
                if (svgKind === null) continue;
                const sr = svg.getBoundingClientRect();
                if (sr.width < 11 || sr.width > 24 || sr.height < 11 || sr.height > 24) continue;

                // 仅在新增节点内部向上查找单行文件夹容器，保证零跨节点误伤
                let row = null;
                let rowRect = null;
                let curr = svg.parentElement;
                for (let d = 0; curr && d < 5 && curr !== sidebar && curr !== document.body; d += 1, curr = curr.parentElement) {
                  if (curr.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) break;
                  const cr = curr.getBoundingClientRect();
                  if (cr.width < sWidth * 0.42 || cr.height < 20 || cr.height > 52) {
                    if (curr === node) break;
                    continue;
                  }
                  if (sr.left - cr.left > 52) {
                    if (curr === node) break;
                    continue;
                  }
                  const rTxt = (curr.textContent || "").replace(/\s+/g, " ").trim();
                  if (!rTxt || rTxt.length > 180) {
                    if (curr === node) break;
                    continue;
                  }
                  row = curr;
                  rowRect = cr;
                  if (curr === node) break;
                }
                if (!row || !rowRect) continue;

                // 兼容 "unknown" 图标路径：需具备折叠属性、项目 testid 或行内新建项目对话按钮才认定为文件夹行
                if (svgKind === "unknown") {
                  const hasMeta = Boolean(
                    row.matches('[aria-expanded], [data-state], [data-testid*="project" i], [data-testid*="folder" i]') ||
                    row.querySelector('[aria-expanded], [data-state], [aria-label*="in Project" i], [aria-label*="in Workspace" i], [aria-label*="in Folder" i]')
                  );
                  if (!hasMeta) continue;
                }

                if (row.getAttribute("data-shittim-ui-target") === "1") {
                  row.style.removeProperty("background-color");
                  row.removeAttribute("data-shittim-ui-target");
                }
                if (row.getAttribute("data-shittim-project-folder") !== "1") {
                  row.setAttribute("data-shittim-project-folder", "1");
                }
                const expNode = row.matches("[aria-expanded]") ? row : row.querySelector("[aria-expanded]");
                const dsNode = row.matches("[data-state]") ? row : row.querySelector("[data-state]");
                const expAttr = expNode ? expNode.getAttribute("aria-expanded") : null;
                const dsAttr = dsNode ? dsNode.getAttribute("data-state") : null;
                const isOpen = expAttr === "true" || dsAttr === "open" ? true : (expAttr === "false" || dsAttr === "closed" ? false : svgKind === "open");
                const openVal = isOpen ? "1" : "0";
                if (row.getAttribute("data-shittim-folder-open") !== openVal) {
                  row.setAttribute("data-shittim-folder-open", openVal);
                }
                if (svg.getAttribute("data-shittim-folder-icon") !== "1") {
                  svg.setAttribute("data-shittim-folder-icon", "1");
                }
                if (
                  !row.matches('[class*="sticky"], [class*="absolute"], [class*="fixed"]') &&
                  !(row.style && (row.style.position === "absolute" || row.style.position === "sticky" || row.style.position === "fixed")) &&
                  row.getAttribute("data-shittim-pos-rel") !== "1"
                ) {
                  row.setAttribute("data-shittim-pos-rel", "1");
                }
                row.querySelectorAll("button, [role='button']").forEach((btn) => {
                  if (btn === row || btn.contains(row)) return;
                  const br = btn.getBoundingClientRect();
                  if (br.width >= 12 && br.width <= 38 && br.height >= 12 && br.height <= 38 && br.left > rowRect.left + rowRect.width * 0.45) {
                    if (btn.getAttribute("data-shittim-project-action") !== "1") {
                      btn.setAttribute("data-shittim-project-action", "1");
                    }
                  }
                });
              }
              return "handled";
            };

            const updateSidebarStickyPins = (sidebarEl) => {
              const sb = sidebarEl || document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)');
              if (!sb) return;
              const watched = Array.isArray(sb.__shittimStickyWatched)
                ? sb.__shittimStickyWatched
                : sb.querySelectorAll("[data-shittim-sticky-watch='1']");
              if (!watched || watched.length === 0) return;

              // Phase 1 纯读：复用同一滚动容器 spRect，并连同 probe 兄弟几何一次性读完，避免滚动帧内读写交错
              const spRectCache = new Map();
              const spScrollTopCache = new Map();
              const pendingPins = [];
              for (let i = 0; i < watched.length; i += 1) {
                const host = watched[i];
                if (!host || !host.isConnected) continue;
                let meta = stickyHostMetaCache ? stickyHostMetaCache.get(host) : null;
                if (!meta || (meta.sp && !meta.sp.isConnected)) {
                  const hCs = getComputedStyle(host);
                  if (hCs.position !== "sticky") {
                    pendingPins.push({ host, pinned: false });
                    continue;
                  }
                  let sp = host.parentElement;
                  while (sp && sp !== document.body && sp !== document.documentElement) {
                    const spCs = getComputedStyle(sp);
                    const ov = spCs.overflowY;
                    if ((ov === "auto" || ov === "scroll" || ov === "overlay") && sp.scrollHeight > sp.clientHeight + 2) {
                      break;
                    }
                    if (sp === sb) break;
                    sp = sp.parentElement;
                  }
                  const rawTop = parseFloat(hCs.top);
                  meta = {
                    sp: sp && sp !== document.body && sp !== document.documentElement ? sp : null,
                    stickyTop: Number.isFinite(rawTop) ? rawTop : 0
                  };
                  if (stickyHostMetaCache && meta.sp) {
                    stickyHostMetaCache.set(host, meta);
                  }
                }
                const sp = meta.sp;
                if (!sp) {
                  pendingPins.push({ host, pinned: false });
                  continue;
                }
                let spScrollTop = spScrollTopCache.get(sp);
                if (spScrollTop === undefined) {
                  spScrollTop = sp.scrollTop;
                  spScrollTopCache.set(sp, spScrollTop);
                }
                if (spScrollTop <= 2) {
                  pendingPins.push({ host, pinned: false });
                  continue;
                }
                const stickyTop = meta.stickyTop;
                const hostRect = host.getBoundingClientRect();
                let spRect = spRectCache.get(sp);
                if (!spRect) {
                  spRect = sp.getBoundingClientRect();
                  spRectCache.set(sp, spRect);
                }
                let overlappedByNext = false;
                let probe = host.nextElementSibling || (host.parentElement && host.parentElement !== sp ? host.parentElement.nextElementSibling : null);
                for (let step = 0; probe && step < 2; step += 1, probe = probe.nextElementSibling) {
                  const pr = probe.getBoundingClientRect();
                  if (pr.height > 0 && pr.top < hostRect.bottom - 2) {
                    overlappedByNext = true;
                    break;
                  }
                }
                const pinned = hostRect.height > 0 && (hostRect.top <= spRect.top + stickyTop + 6 || overlappedByNext);
                pendingPins.push({ host, pinned });
              }

              // Phase 2 纯写：统一差量同步 data-shittim-sticky-pinned
              for (let i = 0; i < pendingPins.length; i += 1) {
                const { host, pinned } = pendingPins[i];
                if (pinned) {
                  if (host.getAttribute("data-shittim-sticky-pinned") !== "1") {
                    host.setAttribute("data-shittim-sticky-pinned", "1");
                  }
                } else if (host.hasAttribute("data-shittim-sticky-pinned")) {
                  host.removeAttribute("data-shittim-sticky-pinned");
                }
              }
            };

            const syncSidebarFolders = (enabled) => {
              if (!enabled) {
                clearSidebarFolderTags();
                return;
              }
              let sidebar = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)');
              if (!sidebar) {
                const vhNow = window.innerHeight || 1;
                const candidates = document.querySelectorAll("div, aside, nav");
                for (let i = 0; i < candidates.length; i += 1) {
                  const cand = candidates[i];
                  const cr = cand.getBoundingClientRect();
                  if (isValidSidebarFallbackCandidate(cand, cr, vhNow) && cand.querySelector("button, [role='button']")) {
                    sidebar = cand;
                    break;
                  }
                }
              }
              if (!sidebar) {
                clearSidebarFolderTags();
                return;
              }

              // 监听侧栏子树变化与折叠状态（绝不监听 data-shittim-* 或 style 防止自触发循环）
              if (!sidebar.dataset.shittimFolderObserved) {
                sidebar.dataset.shittimFolderObserved = "1";
                let folderRaf = 0;
                let folderThrottleTimer = 0;
                let scrollingUntil = 0;
                const folderObs = new MutationObserver((mutations) => {
                  const themeActive = resolveFolderThemeActive();
                  let needFolderRescan = false;
                  const pendingFolderNodes = [];
                  if (Array.isArray(mutations)) {
                    for (let i = 0; i < mutations.length; i += 1) {
                      const m = mutations[i];
                      const tEl = m.target && m.target.nodeType === 1 ? m.target : null;
                      if (m.type === "attributes") {
                        const cap = tEl && tEl.closest ? tEl.closest('[data-shittim-row-capsule="1"]') : null;
                        if (cap) {
                          const isOpen = Boolean(cap.querySelector('[data-state="open"], [aria-expanded="true"]'));
                          if (isOpen) {
                            if (cap.getAttribute("data-shittim-capsule-open") !== "1") {
                              cap.setAttribute("data-shittim-capsule-open", "1");
                            }
                          } else if (cap.hasAttribute("data-shittim-capsule-open")) {
                            cap.removeAttribute("data-shittim-capsule-open");
                          }
                          continue;
                        }
                        if (!tEl || !(tEl.closest && tEl.closest(SIDEBAR_ROW_SEL))) {
                          needFolderRescan = true;
                        }
                        continue;
                      }
                      const tRow = tEl && tEl.closest ? tEl.closest(SIDEBAR_ROW_SEL) : null;
                      if (tRow) {
                        if (themeActive) {
                          tagConversationRowCapsule(tRow, true);
                        }
                        continue;
                      }
                      const added = m.addedNodes;
                      if (added && added.length > 0) {
                        for (let j = 0; j < added.length; j += 1) {
                          const n = added[j];
                          if (!n || n.nodeType !== 1) continue;
                          if (n.matches && n.matches(SIDEBAR_ROW_SEL)) {
                            if (themeActive) tagConversationRowCapsule(n, false);
                          } else if (n.querySelectorAll) {
                            const rows = n.querySelectorAll(SIDEBAR_ROW_SEL);
                            if (rows.length > 0) {
                              if (themeActive) {
                                for (let k = 0; k < rows.length; k += 1) {
                                  tagConversationRowCapsule(rows[k], false);
                                }
                              }
                              if (rows.length > 1 || n.children.length > 2 || n.querySelector('[data-shittim-project-folder="1"], [data-shittim-section-header="1"]')) {
                                pendingFolderNodes.push(n);
                              }
                            } else {
                              pendingFolderNodes.push(n);
                            }
                          }
                        }
                      }
                      const removed = m.removedNodes;
                      if (!needFolderRescan && removed && removed.length > 0) {
                        for (let j = 0; j < removed.length; j += 1) {
                          const rn = removed[j];
                          if (!rn || rn.nodeType !== 1) continue;
                          // 虚拟滚动移除旧行或旧文件夹节点无需全量重扫；仅在移除分组头或吸顶锚点时才重扫
                          const removedStructuralAnchor = Boolean(
                            (rn.matches && rn.matches('[data-shittim-section-header="1"], [data-shittim-sticky-watch="1"]')) ||
                            (rn.querySelector && rn.querySelector('[data-shittim-section-header="1"], [data-shittim-sticky-watch="1"]'))
                          );
                          if (removedStructuralAnchor) {
                            needFolderRescan = true;
                            break;
                          }
                        }
                      }
                      if (themeActive && tEl && !tEl.matches(SIDEBAR_ROW_SEL)) {
                        const directRows = tEl.querySelectorAll(':scope > [data-testid="conversation-row-sidebar"], :scope > .agy-sidebar-row');
                        if (directRows.length === 1) {
                          tagConversationRowCapsule(directRows[0], true);
                        }
                      }
                    }
                  } else {
                    needFolderRescan = true;
                  }

                  // 优先走 O(新增节点) 增量快速打标，虚拟列表滚动密集文件夹与空文案占位时零全量重扫
                  if (themeActive && !needFolderRescan && pendingFolderNodes.length > 0) {
                    const sbRectNow = sidebar.getBoundingClientRect();
                    for (let i = 0; i < pendingFolderNodes.length; i += 1) {
                      if (tryIncrementalTagFolderNode(sidebar, pendingFolderNodes[i], sbRectNow) === "rescan") {
                        needFolderRescan = true;
                        break;
                      }
                    }
                  }

                  if (!needFolderRescan) return;
                  // 仅用纯内存时间戳判定滚动期节流，绝不在 sidebar 根节点写属性避免触发整侧栏树 Style Invalidation
                  if (Date.now() < scrollingUntil) {
                    if (folderThrottleTimer) return;
                    folderThrottleTimer = setTimeout(() => {
                      folderThrottleTimer = 0;
                      syncSidebarFolders(resolveFolderThemeActive());
                    }, 140);
                    return;
                  }
                  if (folderRaf) return;
                  folderRaf = requestAnimationFrame(() => {
                    folderRaf = 0;
                    syncSidebarFolders(resolveFolderThemeActive());
                  });
                });
                folderObs.observe(sidebar, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  attributeFilter: ["aria-expanded", "data-state"]
                });
                let stickyScrollRaf = 0;
                sidebar.addEventListener("scroll", () => {
                  scrollingUntil = Date.now() + 200;
                  if (stickyScrollRaf) return;
                  stickyScrollRaf = requestAnimationFrame(() => {
                    stickyScrollRaf = 0;
                    updateSidebarStickyPins(sidebar);
                  });
                }, { capture: true, passive: true });
              }

              const sRect = sidebar.getBoundingClientRect();
              if (sRect.width <= 0 || sRect.height <= 0) {
                return;
              }
              // 单次只读扫描局部布局缓存（严格限定在 step 0-4，绝不跨末尾 DOM 写入复用）
              const rectCache = new Map();
              rectCache.set(sidebar, sRect);
              const getRectCached = (el) => {
                let r = rectCache.get(el);
                if (!r) {
                  r = el.getBoundingClientRect();
                  rectCache.set(el, r);
                }
                return r;
              };

              // 0. 语言无关识别侧栏顶部「新建对话」主横幅按钮（免疫多语言文本与描边样式变更）
              let primaryNewConvBtn = null;
              const topBtns = sidebar.querySelectorAll('button, a, [role="button"]');
              for (let i = 0; i < topBtns.length; i += 1) {
                const btn = topBtns[i];
                // 首行零回流文本长度剪枝，提前跳过空文本图标按钮与长标题会话项
                const btnTxt = (btn.textContent || "").replace(/\s+/g, " ").trim();
                if (!btnTxt || btnTxt.length > 42) continue;
                if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) continue;
                const br = getRectCached(btn);
                if (br.width < sRect.width * 0.58 || br.height < 26 || br.height > 56) continue;
                if (br.top < sRect.top - 4 || br.top > sRect.top + 150 || br.top > sRect.bottom - 90) continue;
                const meta = (btn.getAttribute("data-testid") || "") + " " + (btn.getAttribute("aria-label") || "") + " " + (btn.getAttribute("title") || "");
                if (/in[\s-]*(project|folder|workspace)|project-new/i.test(meta)) continue;
                const bCs = getComputedStyle(btn);
                const borderW = (parseFloat(bCs.borderTopWidth) || 0) + (parseFloat(bCs.borderBottomWidth) || 0);
                const bgRgba = parseRgba(bCs.backgroundColor);
                const hasSolidBg = Boolean(bgRgba && bgRgba.a >= 0.15);
                const hasTestIdOrBorder = /new[-_\s]*(chat|conversation)/i.test(meta) || borderW > 0 || hasSolidBg;
                const hasIcon = Boolean(btn.querySelector("svg"));
                if (hasTestIdOrBorder || hasIcon) {
                  primaryNewConvBtn = btn;
                  break;
                }
              }
              const nextNewConvBtns = new Set(primaryNewConvBtn ? [primaryNewConvBtn] : []);

              const nextHeaders = new Set();
              const nextLabels = new Set();
              const nextSectionBtns = new Set();
              const nextSectionNewBtns = new Set();
              const nextFolders = new Map();
              const nextProjectActions = new Set();
              const nextFolderIcons = new Set();

              // 1. 识别侧栏分组标题栏（多语言关键词 + 语言无关结构化兜底，覆盖 Pinned / 已固定 / Projects / 项目及任意语种）
              const sectionTitleRe = /^(projects|pinned|recents?|recent chats?|conversations?|workspaces?|folders?|archived|favorites?|starred|all chats?|history|项目|置顶|已固定|已置顶|固定|最近|会话|对话|全部对话|所有对话|历史记录|工作区|文件夹|归档)$/i;
              const projectSectionRe = /^(projects|workspaces?|folders?|项目|工作区|文件夹)$/i;
              const sectionNewBtnRe = /(new\s+(?:conversation|chat)|新建对话|新建会话)/i;
              const timeSuffixRe = /^\d+\s*(?:s|m|h|d|w|mo|y|秒|分|小时|天|周|月|年)$/i;
              let projectsHeaderBottom = -1;

              const getDirectText = (node) => {
                let txt = "";
                for (let i = 0; i < node.childNodes.length; i += 1) {
                  if (node.childNodes[i].nodeType === 3) {
                    txt += node.childNodes[i].nodeValue || "";
                  }
                }
                return txt.replace(/\s+/g, " ").trim();
              };

              const isCompactNewConvBtn = (btn) => {
                if (!btn || btn.nodeType !== 1) return false;
                if (btn === primaryNewConvBtn) return false;
                const meta = [
                  btn.getAttribute("aria-label") || "",
                  btn.getAttribute("title") || "",
                  btn.getAttribute("data-tooltip") || "",
                  btn.getAttribute("data-testid") || ""
                ].join(" ");
                return sectionNewBtnRe.test(meta);
              };

              const resolveHeaderRowForLabel = (el) => {
                let headerRow = null;
                let p = el;
                for (let d = 0; p && d <= 5 && p !== sidebar && p !== document.body; d += 1, p = p.parentElement) {
                  if (p.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) break;
                  if (primaryNewConvBtn && (p === primaryNewConvBtn || p.contains(primaryNewConvBtn))) break;
                  const pr = getRectCached(p);
                  if (pr.height < 14 || pr.height > 56) {
                    if (pr.height > 56) break;
                    continue;
                  }
                  if (pr.width >= sRect.width * 0.42) {
                    const totalTxt = (p.textContent || "").replace(/\s+/g, " ").trim();
                    if (totalTxt.length <= 48) {
                      headerRow = p;
                      const isSelfTriggerBtn = p.matches('button, [role="button"]');
                      const hasActionSiblingBtn = Array.from(p.querySelectorAll("button, a, [role='button']")).some(
                        (b) => b !== el && !b.contains(el) && b !== p
                      );
                      if (!isSelfTriggerBtn && hasActionSiblingBtn && pr.width >= sRect.width * 0.72) {
                        break;
                      }
                    }
                  }
                }
                return headerRow;
              };

              const registerSectionHeader = (headerRow, labelEl, rawTxt) => {
                if (!headerRow) return;
                nextHeaders.add(headerRow);
                if (labelEl) nextLabels.add(labelEl);
                if (rawTxt && projectSectionRe.test(rawTxt)) {
                  projectsHeaderBottom = Math.max(projectsHeaderBottom, getRectCached(headerRow).bottom);
                }
                headerRow.querySelectorAll("button, a, [role='button']").forEach((btn) => {
                  if (btn === labelEl || (labelEl && btn.contains(labelEl))) return;
                  const br = getRectCached(btn);
                  if (br.width < 12 || br.width > 42 || br.height < 12 || br.height > 42) return;
                  const bTxt = (btn.textContent || "").replace(/\s+/g, " ").trim();
                  if (bTxt.length <= 2) {
                    nextSectionBtns.add(btn);
                    if (isCompactNewConvBtn(btn)) {
                      nextSectionNewBtns.add(btn);
                    }
                  }
                });
              };

              // 仅缓存仅取决于 headerRow 自身拓扑的元数据，严禁缓存依赖具体子标签 el 的 hasRightCompactBtn
              const headerRowMetaCache = new Map();
              const getHeaderRowMeta = (headerRow, hRect) => {
                let meta = headerRowMetaCache.get(headerRow);
                if (!meta) {
                  const rowSvgs = Array.from(headerRow.querySelectorAll("svg"));
                  const rowHasFolderSvg = rowSvgs.some((svg) => {
                    const k = classifyFolderSvg(svg);
                    return k === "open" || k === "closed";
                  });
                  const hasExpandState = Boolean(
                    headerRow.matches("[aria-expanded], [data-state]") ||
                    headerRow.querySelector("[aria-expanded], [data-state]")
                  );
                  const hasSmallChevron =
                    !rowHasFolderSvg &&
                    rowSvgs.some((svg) => {
                      const sr = getRectCached(svg);
                      return sr.width >= 7 && sr.width <= 15 && sr.height >= 7 && sr.height <= 15 && sr.left - hRect.left <= 28;
                    });
                  meta = { rowHasFolderSvg, hasExpandState, hasSmallChevron };
                  headerRowMetaCache.set(headerRow, meta);
                }
                return meta;
              };

              sidebar.querySelectorAll("span, div, p, h2, h3, h4, label, button").forEach((el) => {
                if (el.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                if (primaryNewConvBtn && (el === primaryNewConvBtn || primaryNewConvBtn.contains(el))) return;
                if (el.childElementCount > 2) return;
                const rawTxt = el.childElementCount === 0
                  ? (el.textContent || "").replace(/\s+/g, " ").trim()
                  : getDirectText(el);
                if (!rawTxt || rawTxt.length > 24 || timeSuffixRe.test(rawTxt)) return;
                const r = getRectCached(el);
                if (r.width <= 0 || r.height <= 0 || r.height > 36) return;
                // 排除顶部主新建区上方与底部 Settings 固定栏
                if (r.top < sRect.top + 88 || r.top > sRect.bottom - 64) return;

                if (sectionTitleRe.test(rawTxt)) {
                  registerSectionHeader(resolveHeaderRowForLabel(el), el, rawTxt);
                  return;
                }

                // 语言无关结构兜底：侧栏内带折叠箭头或右侧紧凑功能按钮（如排序/筛选/+）的紧凑短标题行
                const headerRow = resolveHeaderRowForLabel(el);
                if (!headerRow || nextHeaders.has(headerRow)) return;
                const hRect = getRectCached(headerRow);
                if (hRect.height < 16 || hRect.height > 40) return;
                // 若行内含文件夹图标则属于项目文件夹行，跳过
                const rowMeta = getHeaderRowMeta(headerRow, hRect);
                if (rowMeta.rowHasFolderSvg) return;
                const hasRightCompactBtn = Array.from(headerRow.querySelectorAll("button, [role='button']")).some((b) => {
                  if (b === el || b.contains(el) || b === headerRow) return false;
                  const br = getRectCached(b);
                  return br.width >= 12 && br.width <= 38 && br.height >= 12 && br.height <= 38 && br.left >= hRect.left + hRect.width * 0.55 && (b.textContent || "").trim().length <= 2;
                });
                if (hasRightCompactBtn || (rowMeta.hasExpandState && rowMeta.hasSmallChevron)) {
                  registerSectionHeader(headerRow, el, rawTxt);
                  if (rowMeta.hasExpandState && rowMeta.hasSmallChevron && projectsHeaderBottom < 0) {
                    projectsHeaderBottom = Math.max(projectsHeaderBottom, hRect.bottom);
                  }
                }
              });

              // 兜底保护：侧栏内任何小型图标级 New Conversation/New Chat 按钮（非顶部宽大主按钮）统一归入微斜切分组按钮，严禁命中大横幅斜切规则
              sidebar
                .querySelectorAll('button, a, [role="button"]')
                .forEach((btn) => {
                  if (nextSectionBtns.has(btn) || btn.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                  if (!isCompactNewConvBtn(btn)) return;
                  const meta = (btn.getAttribute("aria-label") || btn.getAttribute("title") || btn.getAttribute("data-testid") || "").toLowerCase();
                  if (/in\s+(project|folder|workspace)|in-project|project-new/.test(meta)) return;
                  const br = getRectCached(btn);
                  const bTxt = (btn.textContent || "").replace(/\s+/g, " ").trim();
                  if (br.width >= 12 && br.width <= 44 && br.height >= 12 && br.height <= 44 && bTxt.length <= 2) {
                    nextSectionBtns.add(btn);
                    nextSectionNewBtns.add(btn);
                  }
                });

              const isInsideHeader = (node) => {
                for (const h of nextHeaders) {
                  if (h === node || h.contains(node)) return true;
                }
                return false;
              };

              // 2. 识别项目文件夹行、定制双态图标与行内 + / ⋮ 操作按钮（复用顶层 classifyFolderSvg）
              const isLayoutPositionedWrapper = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (node.style && (node.style.transform || node.style.top || node.style.bottom)) {
                  return true;
                }
                const nPos = getComputedStyle(node).position;
                return nPos === "absolute" || nPos === "fixed" || nPos === "sticky";
              };

              const resolveFolderRowFromChild = (childEl, allowLeftIconOnly) => {
                const candidates = [];
                let curr = childEl.parentElement;
                const childRect = getRectCached(childEl);
                for (let d = 0; curr && d < 6 && curr !== sidebar && curr !== document.body; d += 1, curr = curr.parentElement) {
                  if (isInsideHeader(curr)) break;
                  if (candidates.length > 0 && isLayoutPositionedWrapper(curr)) break;
                  if (curr.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) continue;
                  const cr = getRectCached(curr);
                  if (cr.width < sRect.width * 0.42 || cr.height < 20 || cr.height > 52) continue;
                  if (allowLeftIconOnly && childRect.left - cr.left > 52) continue;
                  const txt = (curr.textContent || "").replace(/\s+/g, " ").trim();
                  if (!txt || txt.length > 180) continue;
                  candidates.push({ el: curr, rect: cr });
                }
                if (candidates.length === 0) return null;
                const baseHeight = candidates[0].rect.height;
                let chosen = candidates[0];
                for (let i = 1; i < candidates.length; i += 1) {
                  const cand = candidates[i];
                  if (cand.rect.height <= Math.min(52, baseHeight + 12) && cand.rect.width >= chosen.rect.width - 2) {
                    chosen = cand;
                  }
                }
                return chosen.el;
              };

              const pickLeftFolderSvg = (row, rowRect) => {
                const svgs = Array.from(row.querySelectorAll("svg"));
                let fallbackSvg = null;
                for (let i = 0; i < svgs.length; i += 1) {
                  const svg = svgs[i];
                  if (nextProjectActions.has(svg) || svg.closest("[data-shittim-project-action='1']")) continue;
                  const nearActionBtn = svg.closest("button, [role='button']");
                  if (nearActionBtn && nearActionBtn !== row && nextProjectActions.has(nearActionBtn)) continue;
                  const sr = getRectCached(svg);
                  if (sr.width < 11 || sr.width > 24 || sr.height < 11 || sr.height > 24) continue;
                  if (sr.left - rowRect.left > 48) continue;
                  const kind = classifyFolderSvg(svg);
                  if (kind === "open" || kind === "closed") {
                    return { svg, svgRect: sr, kind };
                  }
                  if (kind === "unknown" && !fallbackSvg) {
                    fallbackSvg = { svg, svgRect: sr, kind };
                  }
                }
                return fallbackSvg;
              };

              const collectedActionRows = new Set();
              const collectRowActions = (row, rowRect) => {
                if (collectedActionRows.has(row)) return;
                collectedActionRows.add(row);
                row.querySelectorAll("button, [role='button']").forEach((btn) => {
                  if (btn === row || btn.contains(row)) return;
                  const br = getRectCached(btn);
                  if (br.width < 12 || br.width > 38 || br.height < 12 || br.height > 38) return;
                  if (br.left > rowRect.left + rowRect.width * 0.45) {
                    nextProjectActions.add(btn);
                  }
                });
              };

              // 锚点 1：精确命中带有 "New Conversation in Project" 等语义标签的文件夹行内 + 按钮
              const projectActionSel = '[aria-label*="New Conversation in Project" i], [title*="New Conversation in Project" i], [data-tooltip*="New Conversation in Project" i], [aria-label*="in Project" i], [aria-label*="in Workspace" i], [aria-label*="in Folder" i]';
              sidebar.querySelectorAll(projectActionSel).forEach((btn) => {
                if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"]')) return;
                if (isInsideHeader(btn)) return;
                nextProjectActions.add(btn);
                const row = resolveFolderRowFromChild(btn, false);
                if (!row) return;
                const rowRect = getRectCached(row);
                collectRowActions(row, rowRect);
                const iconInfo = pickLeftFolderSvg(row, rowRect);
                if (iconInfo && !nextFolders.has(row)) {
                  nextFolders.set(row, {
                    svg: iconInfo.svg,
                    svgRect: iconInfo.svgRect,
                    kind: iconInfo.kind,
                    rowRect,
                    fromActionAnchor: true
                  });
                }
              });

              // 锚点 2：多库 SVG 路径 + Projects 分组下方结构兜底识别
              sidebar.querySelectorAll("svg").forEach((svg) => {
                if (svg.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                if (isInsideHeader(svg)) return;
                const nearBtn = svg.closest("button, a, [role='button']");
                if (nearBtn) {
                  if (nextProjectActions.has(nearBtn) || nearBtn === primaryNewConvBtn) return;
                  const lbl = (nearBtn.getAttribute("aria-label") || nearBtn.textContent || "").trim();
                  if (/new\s+(conversation|chat)/i.test(lbl)) return;
                }
                const svgRect = getRectCached(svg);
                if (svgRect.width < 11 || svgRect.width > 24 || svgRect.height < 11 || svgRect.height > 24) return;

                const svgKind = classifyFolderSvg(svg);
                if (svgKind === null) return;

                const row = resolveFolderRowFromChild(svg, true);
                if (!row) return;
                const rowRect = getRectCached(row);
                const inProjectsZone = projectsHeaderBottom > 0 && rowRect.top >= projectsHeaderBottom - 2;

                const rowExpHost = row.matches("[aria-expanded], [data-state]")
                  ? row
                  : row.querySelector("[aria-expanded], [data-state]") || row.closest("[aria-expanded], [data-state]");
                const hasProjectMeta = Boolean(
                  rowExpHost ||
                  row.matches('[data-testid*="project" i], [data-testid*="folder" i]') ||
                  row.closest('[data-testid*="project" i], [data-testid*="folder" i]')
                );
                if (svgKind === "unknown" && !hasProjectMeta && !inProjectsZone) return;

                collectRowActions(row, rowRect);
                const existing = nextFolders.get(row);
                if (existing && svgKind === "unknown" && existing.kind !== "unknown") return;
                if (existing && existing.fromActionAnchor) return;

                nextFolders.set(row, { svg, svgRect, kind: svgKind, rowRect, fromActionAnchor: false });
              });

              // 双重去重防线 1（O(F * depth) 叶子反链去重）：若祖先容器同时被识别为文件夹行，
              // 仅当其内部只包含唯一一条子行时保留外层并移除内层；若其跨越多条互不相交的文件夹行，移除误判外层。
              if (nextFolders.size > 1) {
                const depthMap = new Map();
                const getDepth = (el) => {
                  let d = 0;
                  for (let p = el; p && p !== sidebar; p = p.parentElement) d += 1;
                  return d;
                };
                for (const row of nextFolders.keys()) {
                  depthMap.set(row, getDepth(row));
                }
                const sortedRows = Array.from(nextFolders.keys()).sort((a, b) => depthMap.get(b) - depthMap.get(a));
                const hasDescendant = new Set();
                for (const row of sortedRows) {
                  for (let p = row.parentElement; p && p !== sidebar; p = p.parentElement) {
                    if (nextFolders.has(p)) {
                      hasDescendant.add(p);
                    }
                  }
                }
                const leafCount = new Map();
                const firstLeafOf = new Map();
                for (const leaf of sortedRows) {
                  if (hasDescendant.has(leaf)) continue;
                  for (let p = leaf.parentElement; p && p !== sidebar; p = p.parentElement) {
                    if (nextFolders.has(p)) {
                      const cnt = (leafCount.get(p) || 0) + 1;
                      leafCount.set(p, cnt);
                      if (cnt === 1) firstLeafOf.set(p, leaf);
                    }
                  }
                }
                const shallowToDeep = sortedRows.slice().reverse();
                for (const rowA of shallowToDeep) {
                  if (!nextFolders.has(rowA)) continue;
                  const lc = leafCount.get(rowA) || 0;
                  if (lc === 0) continue;
                  const infoA = nextFolders.get(rowA);
                  const wrapsMultipleFolders =
                    lc >= 2 ||
                    (infoA && infoA.rowRect && infoA.rowRect.height > 56) ||
                    getRectCached(rowA).height > 56;
                  if (wrapsMultipleFolders) {
                    nextFolders.delete(rowA);
                  } else {
                    for (let cur = firstLeafOf.get(rowA); cur && cur !== rowA; cur = cur.parentElement) {
                      if (nextFolders.has(cur)) {
                        const infoB = nextFolders.get(cur);
                        if (infoA && infoB && infoA.kind === "unknown" && infoB.kind !== "unknown") {
                          infoA.svg = infoB.svg;
                          infoA.svgRect = infoB.svgRect;
                          infoA.kind = infoB.kind;
                        }
                        nextFolders.delete(cur);
                      }
                    }
                  }
                }
              }

              // 双重去重防线 2：确保同一个左侧文件夹 SVG 仅归属唯一一条规范行
              const svgOwnerMap = new Map();
              nextFolders.forEach((info, row) => {
                if (!info || !info.svg) return;
                const prevRow = svgOwnerMap.get(info.svg);
                if (!prevRow || !nextFolders.has(prevRow)) {
                  svgOwnerMap.set(info.svg, row);
                  return;
                }
                const prevInfo = nextFolders.get(prevRow);
                const keepCurr =
                  (info.fromActionAnchor && (!prevInfo || !prevInfo.fromActionAnchor)) ||
                  (info.fromActionAnchor === Boolean(prevInfo && prevInfo.fromActionAnchor) &&
                    info.rowRect &&
                    prevInfo &&
                    prevInfo.rowRect &&
                    info.rowRect.width > prevInfo.rowRect.width);
                if (keepCurr) {
                  nextFolders.delete(prevRow);
                  svgOwnerMap.set(info.svg, row);
                } else {
                  nextFolders.delete(row);
                }
              });

              nextFolders.forEach((info, row) => {
                if (info && info.svg) {
                  nextFolderIcons.add(info.svg);
                }
                collectRowActions(row, info && info.rowRect ? info.rowRect : getRectCached(row));
              });

              // 3. 精确判定展开/收起状态（严禁越界读外层或右侧 Tooltip 的 data-state）
              const isSectionOrFolderBlock = (el) => {
                if (!el || el.nodeType !== 1) return false;
                if (nextHeaders.has(el) || nextFolders.has(el)) return true;
                for (const h of nextHeaders) {
                  if (el.contains(h)) return true;
                }
                for (const f of nextFolders.keys()) {
                  if (el.contains(f)) return true;
                }
                return false;
              };

              const parseExplicitState = (node) => {
                if (!node || node.nodeType !== 1) return null;
                const ariaExp = node.getAttribute("aria-expanded");
                if (ariaExp === "true") return true;
                if (ariaExp === "false") return false;
                const ds = node.getAttribute("data-state");
                if (ds === "open") return true;
                if (ds === "closed") return false;
                return null;
              };

              const readRowExpandedState = (row, rowRect) => {
                const selfState = parseExplicitState(row);
                if (selfState !== null) return selfState;

                const triggers = row.querySelectorAll("button, [role='button'], [role='treeitem'], summary");
                for (let i = 0; i < triggers.length; i += 1) {
                  const trg = triggers[i];
                  if (nextProjectActions.has(trg) || trg.closest("[data-shittim-project-action='1']")) continue;
                  const tr = getRectCached(trg);
                  if (tr.left > rowRect.left + rowRect.width * 0.45 && tr.width <= 42) continue;
                  const st = parseExplicitState(trg);
                  if (st !== null) return st;
                }

                const p1 = row.parentElement;
                if (p1 && p1 !== sidebar && p1 !== document.body) {
                  let wrapsOther = false;
                  for (const h of nextHeaders) {
                    if (p1.contains(h)) {
                      wrapsOther = true;
                      break;
                    }
                  }
                  if (!wrapsOther) {
                    for (const f of nextFolders.keys()) {
                      if (f !== row && p1.contains(f)) {
                        wrapsOther = true;
                        break;
                      }
                    }
                  }
                  if (!wrapsOther) {
                    const p1State = parseExplicitState(p1);
                    if (p1State !== null) return p1State;
                  }
                }
                return null;
              };

              const hasVisibleFolderChildren = (row, rowRect) => {
                const anchors = [row];
                const p1 = row.parentElement;
                if (p1 && p1 !== sidebar && p1 !== document.body && p1.children.length <= 2) {
                  let wrapsOther = false;
                  for (const f of nextFolders.keys()) {
                    if (f !== row && p1.contains(f)) {
                      wrapsOther = true;
                      break;
                    }
                  }
                  if (!wrapsOther && getRectCached(p1).height <= rowRect.height + 16) {
                    anchors.push(p1);
                  }
                }
                for (const anc of anchors) {
                  const sib = anc.nextElementSibling;
                  if (!sib || isSectionOrFolderBlock(sib)) continue;
                  const cs = getComputedStyle(sib);
                  if (cs.display === "none" || cs.visibility === "hidden") continue;
                  const sr = getRectCached(sib);
                  if (sr.height < 18 || sr.width < sRect.width * 0.42) continue;
                  if (!(sib.textContent || "").trim()) continue;
                  if (
                    sib.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, a, button, [role="button"]') ||
                    sib.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, a, button, [role="button"]')
                  ) {
                    return true;
                  }
                }
                return false;
              };

              nextFolders.forEach((info, row) => {
                const rowRect = info.rowRect || getRectCached(row);
                const explicitState = readRowExpandedState(row, rowRect);
                if (explicitState !== null) {
                  info.isOpen = explicitState;
                } else if (hasVisibleFolderChildren(row, rowRect)) {
                  info.isOpen = true;
                } else {
                  info.isOpen = info.kind === "open";
                }
              });

              // 4. 先完成 pos-rel 与 sticky-watch 全部只读计算，再统一差量写入，消除尾部连续写→读强制样式回流
              const nextPosRel = new Set();
              nextFolders.forEach((_info, el) => {
                if (
                  !el.matches('[class*="sticky"], [class*="absolute"], [class*="fixed"]') &&
                  !(el.style && (el.style.position === "absolute" || el.style.position === "sticky" || el.style.position === "fixed")) &&
                  (el.getAttribute("data-shittim-pos-rel") === "1" || getComputedStyle(el).position === "static")
                ) {
                  nextPosRel.add(el);
                }
              });
              // 先移除已失效的旧 data-shittim-pos-rel，防止 position: relative !important 遮蔽同元素的 position: sticky（常态 0 写入）
              document.querySelectorAll("[data-shittim-pos-rel='1']").forEach((el) => {
                if (!nextPosRel.has(el)) {
                  el.removeAttribute("data-shittim-pos-rel");
                  rectCache.delete(el);
                }
              });

              const posCache = new Map();
              const getPosCached = (el) => {
                let p = posCache.get(el);
                if (p === undefined) {
                  p = getComputedStyle(el).position;
                  posCache.set(el, p);
                }
                return p;
              };
              const nextStickyWatch = new Set();
              const findStickyHost = (el) => {
                let cur = el;
                for (let d = 0; cur && d <= 5 && cur !== sidebar && cur !== document.body; d += 1, cur = cur.parentElement) {
                  if (d > 0) {
                    if (cur.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) break;
                    let multiFolders = 0;
                    for (const f of nextFolders.keys()) {
                      if (cur.contains(f)) multiFolders += 1;
                      if (multiFolders > 1) break;
                    }
                    if (multiFolders > 1) break;
                  }
                  if (getPosCached(cur) === "sticky") {
                    return cur;
                  }
                }
                return null;
              };
              nextHeaders.forEach((h) => {
                const sh = findStickyHost(h);
                if (sh) nextStickyWatch.add(sh);
              });
              nextFolders.forEach((_info, el) => {
                const sh = findStickyHost(el);
                if (sh) nextStickyWatch.add(sh);
              });
              // 仅按 [class*="sticky"] 轻量兜底捕获吸顶标题条，避免全侧栏数百个普通 div 的 getComputedStyle 开销
              sidebar.querySelectorAll('[class*="sticky"]').forEach((cand) => {
                if (nextStickyWatch.has(cand)) return;
                if (cand.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row') || cand.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                if (getPosCached(cand) !== "sticky") return;
                const cr = getRectCached(cand);
                if (cr.width >= sRect.width * 0.42 && cr.height >= 14 && cr.height <= 64) {
                  nextStickyWatch.add(cand);
                }
              });

              // 统一批量差量写入 DOM 属性
              const clearUiTarget = (el) => {
                if (el.getAttribute("data-shittim-ui-target") === "1") {
                  el.style.removeProperty("background-color");
                  el.removeAttribute("data-shittim-ui-target");
                }
              };
              nextHeaders.forEach(clearUiTarget);
              nextProjectActions.forEach(clearUiTarget);
              nextFolders.forEach((_info, el) => clearUiTarget(el));

              const syncBoolSet = (attrName, targetSet) => {
                document.querySelectorAll("[" + attrName + "='1']").forEach((el) => {
                  if (!targetSet.has(el)) {
                    el.removeAttribute(attrName);
                  }
                });
                targetSet.forEach((el) => {
                  if (el.getAttribute(attrName) !== "1") {
                    el.setAttribute(attrName, "1");
                  }
                });
              };

              syncBoolSet("data-shittim-new-conv", nextNewConvBtns);
              syncBoolSet("data-shittim-section-header", nextHeaders);
              syncBoolSet("data-shittim-section-label", nextLabels);
              syncBoolSet("data-shittim-section-btn", nextSectionBtns);
              syncBoolSet("data-shittim-section-new-btn", nextSectionNewBtns);
              syncBoolSet("data-shittim-project-action", nextProjectActions);
              syncBoolSet("data-shittim-folder-icon", nextFolderIcons);

              document.querySelectorAll("[data-shittim-project-folder='1']").forEach((el) => {
                if (!nextFolders.has(el)) {
                  el.removeAttribute("data-shittim-project-folder");
                  el.removeAttribute("data-shittim-folder-open");
                }
              });
              nextFolders.forEach((info, el) => {
                if (el.getAttribute("data-shittim-project-folder") !== "1") {
                  el.setAttribute("data-shittim-project-folder", "1");
                }
                const openVal = info.isOpen ? "1" : "0";
                if (el.getAttribute("data-shittim-folder-open") !== openVal) {
                  el.setAttribute("data-shittim-folder-open", openVal);
                }
              });

              nextPosRel.forEach((el) => {
                if (el.getAttribute("data-shittim-pos-rel") !== "1") {
                  el.setAttribute("data-shittim-pos-rel", "1");
                }
              });
              sidebar.__shittimStickyWatched = Array.from(nextStickyWatch);
              syncBoolSet("data-shittim-sticky-watch", nextStickyWatch);
              document.querySelectorAll("[data-shittim-sticky-pinned='1']").forEach((el) => {
                if (!nextStickyWatch.has(el)) {
                  el.removeAttribute("data-shittim-sticky-pinned");
                }
              });
              updateSidebarStickyPins(sidebar);
              tagSidebarRowCapsulesInRoot(sidebar);
            };

            const resolveShittimAvatarProfile = (latestCfg) => {
              if (!latestCfg) return { url: "", speakerName: "Arona" };
              const theme = resolveShittimTheme(latestCfg);
              return theme.isNight
                ? { url: latestCfg.planaUrl || latestCfg.aronaUrl || "", speakerName: "Plana" }
                : { url: latestCfg.aronaUrl || latestCfg.planaUrl || "", speakerName: "Arona" };
            };

            const ensureAvatarStyle = () => {
              let styleEl = document.getElementById("shittim-gemini-avatar-style");
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-gemini-avatar-style";
                styleEl.textContent = [
                  ".shittim-discord-turn {",
                  "  position: relative !important;",
                  "  min-height: 58px;",
                  "}",
                  'div[data-testid="conversation-view"]:not(.shittim-compact-mode) .shittim-discord-turn {',
                  "  overflow: visible !important;",
                  "}",
                  ".shittim-gemini-header {",
                  "  position: relative;",
                  "  display: block;",
                  "  width: var(--shittim-header-width, 100%);",
                  "  margin: 0 0 6px var(--shittim-header-inset, 0px);",
                  "  box-sizing: border-box;",
                  "  align-self: stretch;",
                  "  flex-shrink: 0;",
                  "  overflow: visible !important;",
                  "  text-align: left;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col {",
                  "  position: absolute;",
                  "  left: -62px;",
                  "  top: 4px;",
                  "  width: 52px;",
                  "  height: 52px;",
                  "  pointer-events: none;",
                  "  z-index: 2;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col::before {",
                  '  content: "";',
                  "  position: absolute;",
                  "  left: 8px;",
                  "  top: -9px;",
                  "  width: 34px;",
                  "  height: 8px;",
                  "  border-radius: 50%;",
                  "  border: 1.5px solid var(--shittim-persona-ring, #4AAEFF);",
                  "  box-shadow: 0 0 6px var(--shittim-persona-glow, rgba(74, 174, 255, 0.30));",
                  "  opacity: 0.88;",
                  "  pointer-events: none;",
                  "}",
                  ".shittim-gemini-avatar-img {",
                  "  width: 50px;",
                  "  height: 50px;",
                  "  border-radius: 50%;",
                  "  object-fit: cover;",
                  "  display: block;",
                  "  border: 2px solid var(--shittim-persona-ring, #4AAEFF);",
                  "  box-shadow: 0 0 0 3px var(--shittim-persona-glow, rgba(74, 174, 255, 0.20)), var(--shittim-shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.28));",
                  "}",
                  ".shittim-gemini-meta {",
                  "  display: block;",
                  "  min-width: 0;",
                  "}",
                  ".shittim-gemini-name-row {",
                  "  font-size: 18px;",
                  "  font-weight: 700;",
                  "  line-height: 24px;",
                  "  margin: 2px 0 3px 0;",
                  "  color: var(--shittim-accent-strong, inherit) !important;",
                  "  letter-spacing: 0.6px;",
                  "  opacity: 0.98;",
                  "  user-select: none;",
                  "  text-align: left;",
                  "}",
                  ".shittim-gemini-model-row {",
                  "  position: relative;",
                  "  isolation: isolate;",
                  "  display: inline-block;",
                  '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;',
                  "  font-size: 10.5px;",
                  "  font-weight: 600;",
                  "  line-height: 15px;",
                  "  letter-spacing: 0.4px;",
                  "  text-transform: uppercase;",
                  "  padding: 1px 8px;",
                  "  margin: 0;",
                  "  color: var(--shittim-text-secondary, inherit) !important;",
                  "  opacity: 0.92;",
                  "  user-select: none;",
                  "  text-align: left;",
                  "}",
                  ".shittim-gemini-model-row::before {",
                  '  content: "";',
                  "  position: absolute;",
                  "  inset: 0;",
                  "  z-index: -1;",
                  "  background: var(--shittim-accent-sub-soft, rgba(143, 211, 244, 0.16));",
                  "  border: 1px solid var(--shittim-hairline, rgba(143, 211, 244, 0.24));",
                  "  border-radius: 3px;",
                  "  transform: skewX(var(--shittim-skew, -12deg));",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-header {",
                  "  display: flex;",
                  "  flex-direction: row;",
                  "  align-items: flex-start;",
                  "  gap: 10px;",
                  "  margin: 4px 0 8px 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-avatar-col {",
                  "  position: relative;",
                  "  left: auto;",
                  "  top: auto;",
                  "  flex-shrink: 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-meta {",
                  "  display: flex;",
                  "  flex-direction: column;",
                  "  align-items: flex-start;",
                  "  justify-content: flex-start;",
                  "  padding-top: 2px;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-name-row {",
                  "  line-height: 24px;",
                  "  margin: 0 0 3px 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-model-row {",
                  "  line-height: 15px;",
                  "  margin: 0;",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const detectModelName = () => {
              const inputBox = document.querySelector('[data-testid="agent-input-box"]');
              if (!inputBox) return "Gemini";
              const btns = inputBox.querySelectorAll("button, [role='button']");
              const modelPattern = /(gemini|claude|gpt|hydrogen|argon|sonnet|opus|flash|pro|thinking)/i;
              for (let i = 0; i < btns.length; i += 1) {
                const rawText = (btns[i].innerText || btns[i].textContent || "").replace(/\s+/g, " ").trim();
                if (rawText.length >= 3 && rawText.length <= 64 && modelPattern.test(rawText)) {
                  return rawText;
                }
              }
              return "Gemini";
            };

            const USER_MSG_ANCHOR_SEL =
              '[data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [role="article"][aria-label="User message"]';

            const isUserMessageNode = (node) => {
              if (!node || node.nodeType !== 1) return false;
              if (node.matches(USER_MSG_ANCHOR_SEL)) {
                return true;
              }
              return Boolean(node.querySelector(USER_MSG_ANCHOR_SEL));
            };

            const isHorizontalLayoutNode = (el) => {
              if (!el || el.nodeType !== 1) return false;
              const cs = getComputedStyle(el);
              if (cs.display === "grid" || cs.display === "inline-grid") return true;
              if (cs.display.includes("flex") && cs.flexDirection.startsWith("row")) return true;
              return false;
            };

            const resolveSafeVerticalTurnContainer = (rootNode) => {
              let curr = rootNode;
              for (let depth = 0; curr && depth < 6; depth += 1) {
                if (isHorizontalLayoutNode(curr)) {
                  // 若命中横排 flex-row / grid 容器，向内下钻到真正承载 AI 回复卡片的垂直列容器，避免在左侧挤出一列
                  const candidates = Array.from(curr.children).filter((child) => {
                    if (!child || child.nodeType !== 1) return false;
                    if (
                      child.classList.contains("shittim-gemini-header") ||
                      child.classList.contains("shittim-gemini-avatar-col")
                    ) {
                      return false;
                    }
                    if (isUserMessageNode(child) || child.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]')) {
                      return false;
                    }
                    const r = child.getBoundingClientRect();
                    if (r.width < 160 || r.height < 20) return false;
                    return Boolean(
                      child.matches('[data-markdown-root], .leading-relaxed, [role="article"]') ||
                      child.querySelector('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-markdown-root], .leading-relaxed, p, pre, ul, ol')
                    );
                  });
                  if (candidates.length === 1) {
                    curr = candidates[0];
                    continue;
                  }
                  if (candidates.length > 1) {
                    candidates.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
                    curr = candidates[0];
                    continue;
                  }
                  return null;
                }

                // 穿透全宽外包层 / autoscroll-viewport，下钻到真正居中的正文列
                const currRect = curr.getBoundingClientRect();
                const visibleChildren = Array.from(curr.children).filter((child) => {
                  if (!child || child.nodeType !== 1) return false;
                  if (child.classList.contains("shittim-gemini-header") || child.classList.contains("shittim-gemini-avatar-col")) {
                    return false;
                  }
                  const cCs = getComputedStyle(child);
                  if (cCs.display === "none" || cCs.visibility === "hidden") return false;
                  const cr = child.getBoundingClientRect();
                  return cr.width >= 10 && cr.height >= 10;
                });
                if (visibleChildren.length === 1) {
                  const only = visibleChildren[0];
                  const onlyRect = only.getBoundingClientRect();
                  if (
                    !isUserMessageNode(only) &&
                    !only.querySelector('[data-testid="agent-input-box"]') &&
                    onlyRect.width >= 180 &&
                    onlyRect.height >= 20 &&
                    (curr.matches('[data-testid="autoscroll-viewport"]') || onlyRect.left - currRect.left >= 16 || currRect.width - onlyRect.width >= 36)
                  ) {
                    curr = only;
                    continue;
                  }
                }
                break;
              }
              if (!curr || isHorizontalLayoutNode(curr) || curr.matches('[data-testid="autoscroll-viewport"]')) {
                return null;
              }
              return curr;
            };

            const isAssistantTurnNode = (node) => {
              if (!node || node.nodeType !== 1) return false;
              if (
                node.classList.contains("shittim-gemini-header") ||
                node.classList.contains("shittim-gemini-meta") ||
                node.classList.contains("shittim-gemini-avatar-col") ||
                node.classList.contains("shittim-gemini-name-row") ||
                node.classList.contains("shittim-gemini-model-row")
              ) {
                return false;
              }
              const cs = getComputedStyle(node);
              if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" || cs.position === "sticky") {
                return false;
              }
              // 排除用户消息及包含输入框的外层容器
              if (isUserMessageNode(node)) return false;
              if (node.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]')) {
                return false;
              }
              if (node.querySelector('[data-testid="tool-group-collapsible"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"]')) {
                return true;
              }
              const article = node.matches('[role="article"]') ? node : node.querySelector('[role="article"]');
              if (article && !isUserMessageNode(article)) {
                return true;
              }
              const rect = node.getBoundingClientRect();
              if (rect.width < 180 || rect.height < 24) return false;
              return Boolean(node.querySelector("p, pre, ul, ol, h1, h2, h3, blockquote"));
            };

            const resolveTurnRootFromAnchor = (anchor, conv, excludeSelector, cache) => {
              const selKey = excludeSelector || "";
              let blockedMap = null;
              let resolvedMap = null;
              if (cache) {
                blockedMap = cache.blockedBySel.get(selKey);
                if (!blockedMap) {
                  blockedMap = new Map();
                  cache.blockedBySel.set(selKey, blockedMap);
                }
                resolvedMap = cache.resolvedBySel.get(selKey);
                if (!resolvedMap) {
                  resolvedMap = new Map();
                  cache.resolvedBySel.set(selKey, resolvedMap);
                }
              }
              const getRect = (el) => {
                if (!cache) return el.getBoundingClientRect();
                let r = cache.rectMap.get(el);
                if (!r) {
                  r = el.getBoundingClientRect();
                  cache.rectMap.set(el, r);
                }
                return r;
              };
              const isParentBlocked = (parent) => {
                if (blockedMap && blockedMap.has(parent)) return blockedMap.get(parent);
                let blocked = Boolean(
                  parent.matches('[data-testid="autoscroll-viewport"], [role="log"], [role="feed"]') ||
                  parent.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]') ||
                  isUserMessageNode(parent) ||
                  parent.querySelectorAll('[role="article"]').length > 1 ||
                  (excludeSelector && parent.querySelectorAll(excludeSelector).length > 1)
                );
                if (!blocked) {
                  let oy = cache ? cache.overflowYMap.get(parent) : undefined;
                  if (oy === undefined) {
                    oy = getComputedStyle(parent).overflowY;
                    if (cache) cache.overflowYMap.set(parent, oy);
                  }
                  if (oy === "auto" || oy === "scroll" || oy === "overlay") {
                    blocked = true;
                  }
                }
                if (blockedMap) blockedMap.set(parent, blocked);
                return blocked;
              };

              let curr = anchor;
              let best = anchor;
              const visited = resolvedMap ? [anchor] : null;
              while (curr && curr.parentElement && curr.parentElement !== conv) {
                if (resolvedMap && resolvedMap.has(curr)) {
                  best = resolvedMap.get(curr);
                  break;
                }
                const parent = curr.parentElement;
                if (isParentBlocked(parent)) {
                  break;
                }
                // 居中列屏障：curr 明显收窄居中而 parent 是全宽外层壳时，停在居中列内
                const currRect = getRect(curr);
                const parentRect = getRect(parent);
                if (currRect.width >= 180 && parentRect.width - currRect.width >= 36 && currRect.left - parentRect.left >= 16) {
                  break;
                }
                best = parent;
                curr = parent;
                if (visited) visited.push(curr);
              }
              if (resolvedMap && visited) {
                for (let i = 0; i < visited.length; i += 1) {
                  resolvedMap.set(visited[i], best);
                }
              }
              return best;
            };

            const collectAssistantTurnNodes = (conv) => {
              const rawTurnSet = new Set();
              const turnWalkCache = {
                rectMap: new Map(),
                overflowYMap: new Map(),
                blockedBySel: new Map(),
                resolvedBySel: new Map(),
              };

              // 1. 优先通过 AI 回复核心锚点（Worked / Thinking / Tool Group）自底向上精确反推所属回合根节点
              const aiAnchors = Array.from(
                conv.querySelectorAll('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]')
              );
              aiAnchors.forEach((anchor) => {
                if (anchor.closest('[data-testid="agent-input-box"]')) return;
                const turnRoot = resolveTurnRootFromAnchor(
                  anchor,
                  conv,
                  '[data-testid="worked-for-collapsible"]',
                  turnWalkCache
                );
                if (turnRoot && !isUserMessageNode(turnRoot) && !turnRoot.querySelector('[data-testid="agent-input-box"]')) {
                  rawTurnSet.add(turnRoot);
                }
              });

              // 2. 借助已识别出的回合节点（或用户消息节点）的父容器，补充纯文本 AI 回复回合
              let feedContainer = null;
              if (rawTurnSet.size > 0) {
                feedContainer = Array.from(rawTurnSet)[0].parentElement;
              } else {
                const userAnchor = conv.querySelector(USER_MSG_ANCHOR_SEL);
                if (userAnchor) {
                  const userTurn = resolveTurnRootFromAnchor(
                    userAnchor,
                    conv,
                    USER_MSG_ANCHOR_SEL,
                    turnWalkCache
                  );
                  if (userTurn && userTurn.parentElement && userTurn.parentElement !== conv) {
                    feedContainer = userTurn.parentElement;
                  }
                }
              }

              if (feedContainer) {
                Array.from(feedContainer.children).forEach((child) => {
                  if (rawTurnSet.has(child)) return;
                  if (isAssistantTurnNode(child)) {
                    rawTurnSet.add(child);
                  }
                });
              }

              // 3. 过滤横排 flex-row / grid 壳层，确保始终锚定在垂直列容器内
              const safeTurns = new Set();
              rawTurnSet.forEach((candidate) => {
                const safeNode = resolveSafeVerticalTurnContainer(candidate);
                if (safeNode && !isUserMessageNode(safeNode) && !safeNode.querySelector('[data-testid="agent-input-box"]')) {
                  safeTurns.add(safeNode);
                }
              });

              return Array.from(safeTurns);
            };

            const cleanupTurnAvatar = (turnEl) => {
              turnEl.classList.remove("shittim-discord-turn");
              turnEl.querySelectorAll(":scope > .shittim-gemini-header, :scope > .shittim-gemini-avatar-col, :scope > .shittim-gemini-name-row, :scope > .shittim-gemini-model-row").forEach((el) => el.remove());
            };

            const pickActiveConversationView = () => {
              const views = Array.from(document.querySelectorAll('div[data-testid="conversation-view"]'));
              let best = null;
              let bestArea = 0;
              for (const v of views) {
                const r = v.getBoundingClientRect();
                const cs = getComputedStyle(v);
                if (cs.display === "none" || cs.visibility === "hidden" || r.width < 200 || r.height < 150) {
                  continue;
                }
                const area = r.width * r.height;
                if (area > bestArea) {
                  bestArea = area;
                  best = v;
                }
              }
              return best;
            };

            const scheduleAvatarOnly = () => {
              if (window.__shittimAvatarTimer) return;
              const runQuickSync = () => {
                const cur = window.__shittimBgConfig;
                const active = Boolean(cur && (cur.mode !== "off" || (typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88) < 0.999));
                applyShittimHomeHero(cur);
                tagConversationStepBlocks(active);
                applyGeminiAvatars(cur);
                if (cur && cur.showComposerDoodles !== false && !document.querySelector(".shittim-composer-doodles")) {
                  syncComposerDoodles(active, cur.composerDecorUrl || "");
                }
              };
              const now = Date.now();
              if (!window.__shittimAvatarLastAt || now - window.__shittimAvatarLastAt >= 200) {
                window.__shittimAvatarLastAt = now;
                requestAnimationFrame(runQuickSync);
                return;
              }
              window.__shittimAvatarTimer = setTimeout(() => {
                window.__shittimAvatarTimer = null;
                window.__shittimAvatarLastAt = Date.now();
                requestAnimationFrame(runQuickSync);
              }, 200);
            };

            /**
             * 为主页面夏莱徽标（schale-mark.png）生成昼/夜双版本着色图：
             * 原图为纯白透明底，白天 Arona 浅色背景下需着半透明夏莱蓝以保证对比度，
             * 夜晚 Plana 深色背景下着柔白淡紫并附带柔和微光；异步结果缓存于 window.__shittimSchaleMarkCache。
             */
            const getProcessedSchaleMarkAssets = (schaleUrl) => {
              if (!schaleUrl) return null;
              const sig = "mark-v2:" + schaleUrl.length;
              const cache = window.__shittimSchaleMarkCache;
              if (cache && cache.sig === sig) {
                return cache.status === "ready" ? cache.data : null;
              }
              if (cache && Array.isArray(cache.urls)) {
                revokeUrlList(cache.urls);
              }
              const entry = { sig, status: "pending", data: null, urls: [] };
              window.__shittimSchaleMarkCache = entry;

              const img = new Image();
              img.onload = async () => {
                if (window.__shittimSchaleMarkCache !== entry) return;
                const renderTinted = async (fillStyle, shadowColor, shadowBlur) => {
                  try {
                    const natW = Math.max(1, img.naturalWidth || 200);
                    const natH = Math.max(1, img.naturalHeight || 236);
                    const dw = 220;
                    const dh = Math.max(1, Math.round((dw * natH) / natW));
                    const pad = 28;
                    const tmp = document.createElement("canvas");
                    tmp.width = dw + pad * 2;
                    tmp.height = dh + pad * 2;
                    const tCtx = tmp.getContext("2d");
                    if (!tCtx) return "";
                    tCtx.drawImage(img, pad, pad, dw, dh);
                    tCtx.globalCompositeOperation = "source-in";
                    tCtx.fillStyle = fillStyle;
                    tCtx.fillRect(0, 0, tmp.width, tmp.height);

                    const out = document.createElement("canvas");
                    out.width = tmp.width;
                    out.height = tmp.height;
                    const oCtx = out.getContext("2d");
                    if (!oCtx) return "";
                    oCtx.shadowColor = shadowColor;
                    oCtx.shadowBlur = shadowBlur;
                    oCtx.drawImage(tmp, 0, 0);
                    const u = await canvasToAssetUrl(out, "image/png");
                    if (u && u.startsWith("blob:")) entry.urls.push(u);
                    return u;
                  } catch (_) {
                    return "";
                  }
                };
                const [dayBaseUrl, dayGlowUrl, nightBaseUrl, nightGlowUrl] = await Promise.all([
                  renderTinted("rgba(18, 138, 250, 0.78)", "rgba(18, 138, 250, 0.30)", 10),
                  renderTinted("rgba(18, 138, 250, 0.88)", "rgba(18, 138, 250, 0.50)", 20),
                  renderTinted("rgba(224, 210, 255, 0.84)", "rgba(194, 168, 255, 0.42)", 12),
                  renderTinted("rgba(235, 224, 255, 0.94)", "rgba(194, 168, 255, 0.68)", 22)
                ]);
                if (window.__shittimSchaleMarkCache !== entry) return;
                entry.data = { dayBaseUrl, dayGlowUrl, nightBaseUrl, nightGlowUrl };
                entry.status = "ready";
                if (typeof window.__shittimScheduleApply === "function") {
                  window.__shittimScheduleApply(false);
                }
              };
              img.onerror = () => {
                entry.status = "error";
              };
              img.src = schaleUrl;
              return null;
            };

            /**
             * 注入/更新主页面夏莱徽标与问候语样式：
             * 全程采用 CSS 隐藏原文本 + ::before/::after 伪元素替换展示，
             * 绝不直接修改 React 管理的 textContent 或移除原节点，避免切换会话时触发 React removeChild 异常。
             * 呼吸光晕使用预渲染双层静态贴图 + 纯 GPU opacity 动画，零每帧 filter: drop-shadow 重绘。
             */
            const ensureHomeHeroStyle = (baseUrl, glowUrl, isNight, breatheEnabled, greetingText, isUnleashed = false) => {
              let styleEl = document.getElementById("shittim-home-hero-style");
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-home-hero-style";
                document.head.appendChild(styleEl);
              }
              if (!styleEl) return;

              const escapedGreeting = String(greetingText || "")
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"');
              const textColorFallback = isNight ? "rgba(240, 244, 255, 0.92)" : "rgba(22, 34, 56, 0.88)";
              const baseBgCss = baseUrl ? 'url("' + baseUrl + '")' : "none";
              const glowBgCss = glowUrl ? 'url("' + glowUrl + '")' : "none";

              const nextCss = [
                "@keyframes shittim-home-mark-glow-breathe {",
                "  0%, 100% { opacity: 0.14; }",
                "  50% { opacity: 0.92; }",
                "}",
                '[data-shittim-home-logo="1"] {',
                "  opacity: 0 !important;",
                "  pointer-events: none !important;",
                "}",
                '[data-shittim-home-logo-wrap="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-home-logo-wrap="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: var(--shittim-logo-cx, 50%) !important;",
                "  top: var(--shittim-logo-cy, 50%) !important;",
                "  transform: translate(-50%, -50%) !important;",
                "  width: 85px !important;",
                "  height: 100px !important;",
                "  pointer-events: none !important;",
                "  background-image: " + baseBgCss + " !important;",
                "  background-size: contain !important;",
                "  background-repeat: no-repeat !important;",
                "  background-position: center !important;",
                "  opacity: 0.92 !important;",
                "}",
                (breatheEnabled && glowUrl) ? [
                  '[data-shittim-home-logo-wrap="1"][data-shittim-home-logo-dual="1"]::after {',
                  '  content: "" !important;',
                  "  position: absolute !important;",
                  "  left: var(--shittim-logo-cx, 50%) !important;",
                  "  top: var(--shittim-logo-cy, 50%) !important;",
                  "  transform: translate(-50%, -50%) !important;",
                  "  width: 85px !important;",
                  "  height: 100px !important;",
                  "  pointer-events: none !important;",
                  "  background-image: " + glowBgCss + " !important;",
                  "  background-size: contain !important;",
                  "  background-repeat: no-repeat !important;",
                  "  background-position: center !important;",
                  "  will-change: opacity;",
                  "  animation: shittim-home-mark-glow-breathe 3.8s ease-in-out infinite !important;",
                  "}",
                  isUnleashed
                    ? ""
                    : [
                        'html[data-shittim-hidden="1"] [data-shittim-home-logo-wrap="1"][data-shittim-home-logo-dual="1"]::after, ' +
                          'html[data-shittim-anim-sleep="1"] [data-shittim-home-logo-wrap="1"][data-shittim-home-logo-dual="1"]::after {',
                        "  animation-play-state: paused !important;",
                        "  will-change: auto !important;",
                        "}"
                      ].join(" ")
                ].join(" ") : "",
                '[data-shittim-home-greeting="1"] {',
                "  color: transparent !important;",
                "  font-size: 0 !important;",
                "  line-height: 0 !important;",
                "  letter-spacing: 0 !important;",
                "}",
                '[data-shittim-home-greeting="1"] > *:not([data-shittim-home-logo="1"]):not(:has([data-shittim-home-logo="1"])) {',
                "  display: none !important;",
                "}",
                '[data-shittim-home-greeting="1"] * {',
                "  color: transparent !important;",
                "  font-size: 0 !important;",
                "  line-height: 0 !important;",
                "  letter-spacing: 0 !important;",
                "}",
                '[data-shittim-home-greeting="1"]::after {',
                '  content: "' + escapedGreeting + '" !important;',
                "  display: block !important;",
                "  margin: 0 auto !important;",
                "  font-size: clamp(16px, 2vw, 22px) !important;",
                "  line-height: 1.45 !important;",
                "  font-weight: 500 !important;",
                "  letter-spacing: 0.35px !important;",
                "  color: var(--shittim-text-primary, " + textColorFallback + ") !important;",
                "  text-align: center !important;",
                "  white-space: pre-wrap !important;",
                "}"
              ].join("\n");

              if (styleEl.textContent !== nextCss) {
                styleEl.textContent = nextCss;
              }
            };

            /**
             * 扫描并替换主页面（空白新会话 / 欢迎页）的反重力徽标与问候语：
             * - 称呼统一为「老师 / Sensei」
             * - 语言跟随系统/界面语言（中文环境显示中文，其他统一英文）
             * - 文案随 Arona（白天）/ Plana（夜晚）双人格自动切换
             */
            const applyShittimHomeHero = (latestCfg) => {
              const pickVisibleScopeRoot = () => {
                const selectors = [".agy-home", '[data-main-content-body]', 'div[data-testid="conversation-view"]'];
                for (let s = 0; s < selectors.length; s += 1) {
                  const list = document.querySelectorAll(selectors[s]);
                  for (let i = 0; i < list.length; i += 1) {
                    const r = list[i].getBoundingClientRect();
                    const cs = getComputedStyle(list[i]);
                    if (cs.display !== "none" && cs.visibility !== "hidden" && r.width > 100 && r.height > 100) {
                      return list[i];
                    }
                  }
                }
                return document.body;
              };

              const scopeRoot = pickVisibleScopeRoot();
              if (!scopeRoot) return;

              const hasConvMessages = Boolean(
                scopeRoot.querySelector('[role="article"], [data-testid="user-input-step"], [data-testid="worked-for-collapsible"], [data-markdown-root], [data-testid="interaction-takeover-card"]')
              );
              // 已有真实对话消息且无残留首页标记时 O(1) 快速退出，跳过样式拼接与首页节点遍历
              if (
                hasConvMessages &&
                !document.querySelector('[data-shittim-home-greeting="1"], [data-shittim-home-logo="1"]')
              ) {
                return;
              }

              const theme = resolveShittimTheme(latestCfg);
              const rawLang = String((typeof navigator !== "undefined" && navigator.language) || document.documentElement.lang || "en").toLowerCase();
              const isZh = rawLang.startsWith("zh");
              const greetingText = theme.persona === "plana"
                ? (isZh ? "连接稳定，老师。什亭之箱待命中，请下达指令。" : "Connection stable, Sensei. Shittim Chest is standing by.")
                : (isZh ? "老师，什亭之箱已就绪，今天要构筑什么？" : "Sensei, Shittim Chest is ready. What should we build today?");

              const rawSchaleUrl = latestCfg && latestCfg.schaleUrl ? latestCfg.schaleUrl : "";
              const markAssets = getProcessedSchaleMarkAssets(rawSchaleUrl);
              const markBaseUrl = markAssets
                ? (theme.isNight ? (markAssets.nightBaseUrl || rawSchaleUrl) : (markAssets.dayBaseUrl || rawSchaleUrl))
                : rawSchaleUrl;
              const markGlowUrl = markAssets
                ? (theme.isNight ? (markAssets.nightGlowUrl || "") : (markAssets.dayGlowUrl || ""))
                : "";
              const heroAnimMode = normalizeSidebarAnimMode(latestCfg && latestCfg.sidebarAnimation);
              const isHeroUnleashed = heroAnimMode === "unleashed";
              const breatheEnabled =
                (!latestCfg || latestCfg.showThemeDecorations !== false) &&
                (heroAnimMode === "smart" || heroAnimMode === "full" || isHeroUnleashed);

              ensureHomeHeroStyle(markBaseUrl, markGlowUrl, theme.isNight, breatheEnabled, greetingText, isHeroUnleashed);

              const clearHomeLogoMarks = (keepLogo, keepWrap) => {
                document.querySelectorAll('[data-shittim-home-logo="1"]').forEach((el) => {
                  if (el !== keepLogo) {
                    el.removeAttribute("data-shittim-home-logo");
                  }
                });
                document.querySelectorAll('[data-shittim-home-logo-wrap="1"]').forEach((el) => {
                  if (el !== keepWrap) {
                    el.removeAttribute("data-shittim-home-logo-wrap");
                    el.removeAttribute("data-shittim-home-logo-dual");
                    el.style.removeProperty("--shittim-logo-cx");
                    el.style.removeProperty("--shittim-logo-cy");
                  }
                });
              };

              const isGreetingText = (txt) => {
                if (!txt || txt.length > 160) return false;
                return (
                  /^(?:Hey|Hi|Hello|Good\s+(?:morning|afternoon|evening))[\s,，]+.+?[,.!。！？\s]+(?:what should we build today|what's next|where should we pick up|what are we working on|how can i help|ready to build)/i.test(txt) ||
                  /^(?:Good to see you|Welcome back|Nice to see you|Great to see you)[\s,，]+.+/i.test(txt) ||
                  /^(?:What should we build today|What's next|Where should we pick up|What are we working on|Ready when you are)\??$/i.test(txt) ||
                  /^(?:嗨|你好|早上好|下午好|晚上好|欢迎回来|很高兴见到你)[，,\s]+.*(?:今天|接下来|继续|开始|构建|做|写|开发).*$/i.test(txt)
                );
              };
              const isValidGreetCandidate = (el) => {
                if (!el || el.closest('[role="navigation"], [data-testid="conversation-list-sidebar"], [role="dialog"], [role="menu"], [data-testid="agent-input-box"], [data-testid="user-message-bubble"], [role="article"], button, [role="button"], a')) {
                  return false;
                }
                if (el.querySelector('button, [role="button"], a, input, textarea, [data-testid="agent-input-box"], svg, img')) {
                  return false;
                }
                const txt = (el.textContent || "").trim();
                if (!txt || txt.length > 160) return false;
                const r = el.getBoundingClientRect();
                return r.width >= 60 && r.height >= 14 && r.height <= 140;
              };

              let greetEl = document.querySelector('[data-shittim-home-greeting="1"]');
              if (
                greetEl &&
                (
                  !greetEl.isConnected ||
                  !scopeRoot.contains(greetEl) ||
                  hasConvMessages ||
                  !(greetEl.textContent || "").trim()
                )
              ) {
                greetEl.removeAttribute("data-shittim-home-greeting");
                greetEl = null;
              }

              if (!greetEl && !hasConvMessages) {
                const candidates = scopeRoot.querySelectorAll("h1, h2, h3, p, div, span");
                for (let i = 0; i < candidates.length; i += 1) {
                  const el = candidates[i];
                  if (el.children.length > 6) continue;
                  if (!isValidGreetCandidate(el)) continue;
                  const txt = (el.textContent || "").trim();
                  if (!isGreetingText(txt)) continue;
                  greetEl = el;
                  break;
                }
              }

              // 结构化兜底：若未来 Antigravity 新增未知欢迎语，在空白主页（存在输入框且无消息）下按“居中徽标 + 紧邻下方居中文案”配对识别
              if (!greetEl && !hasConvMessages) {
                const inputBox = scopeRoot.querySelector('[data-testid="agent-input-box"]');
                if (inputBox) {
                  const inputRect = inputBox.getBoundingClientRect();
                  const inputCenterX = inputRect.left + inputRect.width / 2;
                  const marks = scopeRoot.querySelectorAll("svg, img");
                  for (let i = 0; i < marks.length; i += 1) {
                    const m = marks[i];
                    if (m.closest('button, [role="button"], a, [data-testid="agent-input-box"], [role="navigation"], [data-testid="conversation-list-sidebar"]')) continue;
                    const mr = m.getBoundingClientRect();
                    if (mr.width < 24 || mr.width > 180 || mr.height < 24 || mr.height > 180) continue;
                    if (mr.bottom > inputRect.top - 10) continue;
                    const mCenterX = mr.left + mr.width / 2;
                    if (Math.abs(mCenterX - inputCenterX) > 100) continue;

                    const textCandidates = scopeRoot.querySelectorAll("h1, h2, h3, p, div, span");
                    let bestEl = null;
                    let bestDy = 1e9;
                    for (let j = 0; j < textCandidates.length; j += 1) {
                      const el = textCandidates[j];
                      if (el.children.length > 6) continue;
                      if (!isValidGreetCandidate(el)) continue;
                      const r = el.getBoundingClientRect();
                      const dy = r.top - mr.bottom;
                      if (dy < -16 || dy > 80 || r.bottom > inputRect.top + 8) continue;
                      const elCenterX = r.left + r.width / 2;
                      if (Math.abs(elCenterX - mCenterX) > 100) continue;
                      if (dy < bestDy) {
                        bestDy = dy;
                        bestEl = el;
                      }
                    }
                    if (bestEl) {
                      greetEl = bestEl;
                      break;
                    }
                  }
                }
              }

              if (!greetEl) {
                clearHomeLogoMarks(null, null);
                return;
              }
              if (greetEl.getAttribute("data-shittim-home-greeting") !== "1") {
                greetEl.setAttribute("data-shittim-home-greeting", "1");
              }

              const greetRect = greetEl.getBoundingClientRect();
              const greetCenterX = greetRect.left + greetRect.width / 2;
              const isLogoNearGreeting = (m) => {
                if (!m || !m.isConnected || !scopeRoot.contains(m)) return false;
                if (m.closest("button, [role='button'], [data-testid='agent-input-box']")) return false;
                const mr = m.getBoundingClientRect();
                if (mr.width < 24 || mr.width > 180 || mr.height < 24 || mr.height > 180) return false;
                if (mr.bottom > greetRect.top + 24 || greetRect.top - mr.bottom > 140) return false;
                const mCenterX = mr.left + mr.width / 2;
                return Math.abs(mCenterX - greetCenterX) <= 110;
              };

              // 校验已绑定徽标是否仍有效且与当前欢迎语配对，否则回溯 1~4 层容器重新定位原版徽标
              let foundLogo = document.querySelector('[data-shittim-home-logo="1"]');
              if (!isLogoNearGreeting(foundLogo)) {
                foundLogo = null;
                let container = greetEl.parentElement;
                for (let depth = 0; container && depth < 4 && container !== document.body; depth += 1, container = container.parentElement) {
                  const marks = container.querySelectorAll("svg, img");
                  for (let j = 0; j < marks.length; j += 1) {
                    if (isLogoNearGreeting(marks[j])) {
                      foundLogo = marks[j];
                      break;
                    }
                  }
                  if (foundLogo) break;
                }
              }

              if (foundLogo) {
                const lp = foundLogo.parentElement;
                if (lp && lp !== document.body) {
                  clearHomeLogoMarks(foundLogo, lp);
                  if (foundLogo.getAttribute("data-shittim-home-logo") !== "1") {
                    foundLogo.setAttribute("data-shittim-home-logo", "1");
                  }
                  if (lp.getAttribute("data-shittim-home-logo-wrap") !== "1") {
                    lp.setAttribute("data-shittim-home-logo-wrap", "1");
                  }
                  const canDualLayer = lp !== greetEl && !lp.contains(greetEl);
                  if (canDualLayer) {
                    if (lp.getAttribute("data-shittim-home-logo-dual") !== "1") {
                      lp.setAttribute("data-shittim-home-logo-dual", "1");
                    }
                  } else if (lp.hasAttribute("data-shittim-home-logo-dual")) {
                    lp.removeAttribute("data-shittim-home-logo-dual");
                  }
                  if (lp !== greetEl && !lp.contains(greetEl) && lp.children.length === 1) {
                    lp.style.removeProperty("--shittim-logo-cx");
                    lp.style.removeProperty("--shittim-logo-cy");
                  } else {
                    const mr = foundLogo.getBoundingClientRect();
                    const lr = lp.getBoundingClientRect();
                    const cx = Math.round(mr.left + mr.width / 2 - lr.left) + "px";
                    const cy = Math.round(mr.top + mr.height / 2 - lr.top) + "px";
                    if (lp.style.getPropertyValue("--shittim-logo-cx") !== cx) {
                      lp.style.setProperty("--shittim-logo-cx", cx);
                    }
                    if (lp.style.getPropertyValue("--shittim-logo-cy") !== cy) {
                      lp.style.setProperty("--shittim-logo-cy", cy);
                    }
                  }
                }
              } else {
                clearHomeLogoMarks(null, null);
              }
            };

            const STEP_TRIGGER_TEXT_RE = /^(?:thinking|thought(?:\s+for\b|\b)|working|worked\s+for\b|analyzing|planning|思考中|已思考|思考了|正在处理|正在工作|已处理|已工作)/i;
            const STEP_STATUS_TEXT_RE = /^(?:thinking(?:\.{1,3}|…)?|working(?:\.{1,3}|…)?|thought\s+for\s+\S+.*|worked\s+for\s+\S+.*|analyzing(?:\.{1,3}|…)?|planning(?:\.{1,3}|…)?|思考中(?:…|\.{1,3})?|正在处理(?:…|\.{1,3})?|正在工作(?:…|\.{1,3})?|思考了.+|已思考.+|已工作.+)$/i;

            /**
             * 为新版 Antigravity 中 Thinking / Working / Thought / Worked 步骤标题、实时状态条与展开面板打轻量标记，
             * 使步骤区采用「什亭 OS 轨迹日志」轻风格，彻底与正式 AI 回复卡片区分开，严禁误伤正式回复、用户气泡或工具/文件芯片按钮。
             */
            const tagConversationStepBlocks = (enabled) => {
              const clearAll = () => {
                document.querySelectorAll('[data-shittim-step-trigger="1"]').forEach((el) => el.removeAttribute("data-shittim-step-trigger"));
                document.querySelectorAll('[data-shittim-step-block="1"]').forEach((el) => el.removeAttribute("data-shittim-step-block"));
                document.querySelectorAll('[data-shittim-step-body="1"]').forEach((el) => el.removeAttribute("data-shittim-step-body"));
                document.querySelectorAll('[data-shittim-step-status="1"]').forEach((el) => el.removeAttribute("data-shittim-step-status"));
              };
              if (!enabled) {
                clearAll();
                return;
              }
              const conv = pickActiveConversationView();
              if (!conv) return;

              const nextTriggers = new Set();
              const nextBlocks = new Set();
              const nextBodies = new Set();
              const nextStatuses = new Set();

              const isUnsafeStepContainer = (el) => {
                if (!el || el.nodeType !== 1 || el === conv || el === document.body) return true;
                if (
                  el.matches(
                    '.shittim-discord-turn, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"]'
                  )
                ) {
                  return true;
                }
                if (el.querySelector('[data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"]')) {
                  return true;
                }
                return false;
              };

              const markTriggerAndPanel = (triggerEl, isExplicitTestId) => {
                if (!triggerEl || triggerEl.nodeType !== 1) return;
                if (triggerEl.closest('[data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"], [role="menu"], [role="listbox"], [role="dialog"]')) {
                  return;
                }
                nextTriggers.add(triggerEl);

                // 若 trigger 自身就是包裹整个折叠块的容器（如 worked-for-collapsible / tool-group-collapsible）
                if (
                  isExplicitTestId &&
                  !triggerEl.matches('button, [role="button"], summary') &&
                  !isUnsafeStepContainer(triggerEl)
                ) {
                  nextBlocks.add(triggerEl);
                }

                // 查找紧邻的展开内容面板（仅限共享紧凑折叠容器或明确 region/open-state 的直接兄弟节点）
                const parent = triggerEl.parentElement;
                const sibling = triggerEl.nextElementSibling;
                if (
                  sibling &&
                  !isUnsafeStepContainer(sibling) &&
                  !sibling.matches('.shittim-gemini-header, button, [role="button"]') &&
                  !sibling.querySelector('[data-testid="worked-for-collapsible"], [data-testid="tool-group-collapsible"]')
                ) {
                  const isCollapsibleParent = Boolean(
                    parent &&
                    !isUnsafeStepContainer(parent) &&
                    (parent.hasAttribute("data-state") ||
                      parent.tagName === "DETAILS" ||
                      parent.matches('[data-testid*="thinking" i], [data-testid*="worked" i], [data-testid*="working" i], [data-testid*="collapsible" i]') ||
                      (parent.children.length <= 2 && parent.firstElementChild === triggerEl))
                  );
                  const isExplicitPanel = Boolean(
                    sibling.matches('[role="region"], [data-state="open"], [data-testid*="thinking" i], [data-testid*="worked" i], [data-testid*="working" i], [data-testid*="step" i]')
                  );
                  if (isCollapsibleParent || isExplicitPanel) {
                    nextBodies.add(sibling);
                    if (isCollapsibleParent && parent.children.length <= 2) {
                      nextBlocks.add(parent);
                    }
                  }
                }
              };

              conv
                .querySelectorAll('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]')
                .forEach((el) => markTriggerAndPanel(el, true));

              // 零回流 textContent 超集预过滤：对含子元素节点绝不按 textContent 长度提前剪枝，先过关键词正则再按需读 innerText
              const STEP_KEYWORD_PREFILTER_RE = /think|thought|work|analyz|plan|思考|处理|工作/i;
              const candidates = conv.querySelectorAll('button, [role="button"], summary, [aria-expanded], [data-state]');
              for (let i = 0; i < candidates.length; i += 1) {
                const el = candidates[i];
                if (nextTriggers.has(el)) continue;
                if (el.closest('pre, code, table, [data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"]')) {
                  continue;
                }
                const tc = (el.textContent || "").replace(/\s+/g, " ").trim();
                if (!tc || !STEP_KEYWORD_PREFILTER_RE.test(tc)) continue;
                const txt = el.childElementCount === 0
                  ? tc
                  : (el.innerText || tc).replace(/\s+/g, " ").trim();
                if (!txt || txt.length > 72) continue;
                if (STEP_TRIGGER_TEXT_RE.test(txt)) {
                  markTriggerAndPanel(el, false);
                }
              }

              // 识别暴露在折叠器外部的实时状态 div（如 Working / Thinking 渲染在 div.leading-relaxed 上，避免命中正式回复重卡片）
              const statusCandidates = conv.querySelectorAll('div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [data-markdown-root], [class*="prose"]');
              for (let i = 0; i < statusCandidates.length; i += 1) {
                const el = statusCandidates[i];
                if (el.closest('[data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"], pre, code, table')) {
                  continue;
                }
                if (el.querySelector('ul, ol, pre, table, blockquote, h1, h2, h3, h4')) {
                  continue;
                }
                if (el.querySelectorAll('p').length > 1) {
                  continue;
                }
                const tc = (el.textContent || "").replace(/\s+/g, " ").trim();
                if (!tc || !STEP_KEYWORD_PREFILTER_RE.test(tc)) continue;
                const txt = el.childElementCount === 0
                  ? tc
                  : (el.innerText || tc).replace(/\s+/g, " ").trim();
                if (!txt || txt.length > 56) continue;
                if (STEP_STATUS_TEXT_RE.test(txt)) {
                  nextStatuses.add(el);
                }
              }

              const syncAttrSet = (attr, set) => {
                conv.querySelectorAll("[" + attr + "='1']").forEach((el) => {
                  if (!set.has(el)) el.removeAttribute(attr);
                });
                set.forEach((el) => {
                  if (el.getAttribute(attr) !== "1") el.setAttribute(attr, "1");
                });
              };
              syncAttrSet("data-shittim-step-trigger", nextTriggers);
              syncAttrSet("data-shittim-step-block", nextBlocks);
              syncAttrSet("data-shittim-step-body", nextBodies);
              syncAttrSet("data-shittim-step-status", nextStatuses);
            };

            const applyGeminiAvatars = (latestCfg) => {
              const profile = resolveShittimAvatarProfile(latestCfg);
              const activeAvatarUrl = profile.url;
              const speakerName = profile.speakerName;

              if (!latestCfg || !latestCfg.showAvatar || !activeAvatarUrl) {
                document.querySelectorAll(".shittim-discord-turn").forEach((el) => el.classList.remove("shittim-discord-turn"));
                document.querySelectorAll(".shittim-gemini-header, .shittim-gemini-avatar-col, .shittim-gemini-name-row, .shittim-gemini-model-row").forEach((el) => el.remove());
                return;
              }

              ensureAvatarStyle();

              const conv = pickActiveConversationView();
              if (!conv) return;

              if (!conv.dataset.shittimConvRootObserved) {
                conv.dataset.shittimConvRootObserved = "1";
                const rootObs = new MutationObserver((mutations) => {
                  // O(1) 流式输出快速过滤：Markdown/代码块高频打字变更与自注入头栏不触发全回合扫描
                  let needSync = false;
                  for (let i = 0; i < mutations.length; i += 1) {
                    const m = mutations[i];
                    const tEl = m.target && m.target.nodeType === 1 ? m.target : null;
                    if (tEl && tEl.closest('[data-markdown-root], pre, code, .shittim-gemini-header')) {
                      continue;
                    }
                    const added = m.addedNodes;
                    if (added && added.length > 0) {
                      for (let j = 0; j < added.length; j += 1) {
                        const an = added[j];
                        if (!an || an.nodeType !== 1) continue;
                        if (an.classList && (an.classList.contains("shittim-gemini-header") || an.classList.contains("shittim-composer-doodles"))) {
                          continue;
                        }
                        needSync = true;
                        break;
                      }
                    } else if (m.removedNodes && m.removedNodes.length > 0) {
                      needSync = true;
                    }
                    if (needSync) break;
                  }
                  if (needSync) {
                    scheduleAvatarOnly();
                  }
                });
                rootObs.observe(conv, { childList: true, subtree: true });
                if (typeof ResizeObserver === "function") {
                  const rObs = new ResizeObserver(scheduleAvatarOnly);
                  rObs.observe(conv);
                }
              }

              if (!window.__shittimConvModels) {
                window.__shittimConvModels = {};
                window.__shittimSetConvModel = (key, modelName, foundDb) => {
                  window.__shittimConvModels[key] = {
                    pending: false,
                    modelName: modelName || "",
                    foundDb: Boolean(foundDb),
                  };
                  scheduleAvatarOnly();
                };
              }

              const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
              const urlMatch = (window.location.href || "").match(uuidRe);
              let convId = urlMatch ? urlMatch[0] : "";
              if (!convId) {
                const elWithId = conv.closest("[data-conversation-id]") || document.querySelector("[data-conversation-id]");
                if (elWithId) {
                  const m = (elWithId.getAttribute("data-conversation-id") || "").match(uuidRe);
                  if (m) convId = m[0];
                }
              }
              let snippet = "";
              if (!convId || !window.__shittimConvModels[convId]) {
                const firstUser = conv.querySelector(USER_MSG_ANCHOR_SEL);
                if (firstUser) {
                  const firstTc = (firstUser.textContent || "").replace(/\s+/g, " ").trim();
                  if (firstTc) {
                    snippet = (firstUser.childElementCount === 0 ? firstTc : (firstUser.innerText || firstTc))
                      .replace(/\s+/g, " ")
                      .trim()
                      .slice(0, 48);
                  }
                }
              }
              const convKey = convId || snippet || "__empty__";

              if (window.__shittimLastConvKey !== convKey) {
                window.__shittimLastConvKey = convKey;
                setTimeout(scheduleAvatarOnly, 160);
                setTimeout(scheduleAvatarOnly, 360);
              }

              if (convKey !== "__empty__" && !window.__shittimConvModels[convKey]) {
                window.__shittimConvModels[convKey] = { pending: true, modelName: "", foundDb: false };
                console.log("__SHITTIM_AVATAR_QUERY__:" + JSON.stringify({ key: convKey, convId, snippet }));
              }

              const resolvedEntry = window.__shittimConvModels[convKey];
              let displayModelName = "Gemini";
              if (resolvedEntry && !resolvedEntry.pending) {
                displayModelName = resolvedEntry.modelName || "Gemini";
              } else {
                displayModelName = detectModelName();
              }

              const resolveTurnContentMetrics = (turnEl) => {
                const turnRect = turnEl.getBoundingClientRect();
                const contentEl = turnEl.querySelector(
                  '[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-markdown-root], .leading-relaxed, [role="article"]'
                );
                if (contentEl) {
                  const cRect = contentEl.getBoundingClientRect();
                  if (cRect.width >= 160 && cRect.left - turnRect.left > 20) {
                    return {
                      effectiveLeft: cRect.left,
                      insetPx: Math.round(cRect.left - turnRect.left),
                      widthPx: Math.round(cRect.width)
                    };
                  }
                }
                return { effectiveLeft: turnRect.left, insetPx: 0, widthPx: 0 };
              };

              const rawTurns = collectAssistantTurnNodes(conv);
              const candidateTurns = rawTurns.filter((node) => {
                if (node.matches('[data-testid="autoscroll-viewport"]')) return false;
                for (const other of rawTurns) {
                  if (other !== node && other.contains(node)) return false;
                }
                const cs = getComputedStyle(node);
                if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" || cs.position === "sticky") return false;
                const r = node.getBoundingClientRect();
                return r.width >= 160 && r.height >= 24;
              });

              const WORK_BLOCK_SELECTOR =
                '[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]';
              const isWorkBlockNode = (el) =>
                Boolean(el && (el.matches(WORK_BLOCK_SELECTOR) || el.querySelector(WORK_BLOCK_SELECTOR)));
              const userNodes = Array.from(
                conv.querySelectorAll('[data-testid="user-input-step"], [role="article"][aria-label="User message"]')
              );
              if (userNodes.length === 0) {
                conv.querySelectorAll('[data-testid="user-message-bubble"], .agy-user-bubble').forEach((el) => {
                  userNodes.push(el.closest('[role="article"]') || el);
                });
              }
              const timeline = [];
              userNodes.forEach((el) => timeline.push({ type: "user", el }));
              candidateTurns.forEach((el) => timeline.push({ type: "assistant", el }));
              timeline.sort((a, b) => {
                if (a.el === b.el) return a.type === "user" ? -1 : 1;
                const pos = a.el.compareDocumentPosition(b.el);
                if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
                if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
                return 0;
              });
              const turns = [];
              let hasHeaderSinceLastUser = false;
              for (const item of timeline) {
                if (item.type === "user") {
                  hasHeaderSinceLastUser = false;
                  continue;
                }
                if (isWorkBlockNode(item.el)) {
                  turns.push(item.el);
                  hasHeaderSinceLastUser = true;
                } else if (!hasHeaderSinceLastUser) {
                  turns.push(item.el);
                  hasHeaderSinceLastUser = true;
                }
              }

              if (turns.length > 0) {
                const vhNow = window.innerHeight || 1;
                const sampleTurn =
                  turns.find((t) => {
                    const tr = t.getBoundingClientRect();
                    return tr.bottom > 0 && tr.top < vhNow;
                  }) || turns[0];
                const sampleMetrics = resolveTurnContentMetrics(sampleTurn);
                const viewportEl = conv.querySelector('[data-testid="autoscroll-viewport"]') || conv;
                let clipLeft = Math.max(conv.getBoundingClientRect().left, viewportEl.getBoundingClientRect().left);
                let anc = sampleTurn.parentElement;
                for (let d = 0; anc && d < 8 && anc !== conv; d += 1, anc = anc.parentElement) {
                  const ox = getComputedStyle(anc).overflowX;
                  if (ox === "hidden" || ox === "clip") {
                    clipLeft = Math.max(clipLeft, anc.getBoundingClientRect().left);
                  }
                }
                const leftSpace = sampleMetrics.effectiveLeft - clipLeft;
                conv.classList.toggle("shittim-compact-mode", leftSpace < 66);
              }

              const validTurnSet = new Set(turns);
              document.querySelectorAll(".shittim-discord-turn").forEach((oldEl) => {
                if (!validTurnSet.has(oldEl)) {
                  cleanupTurnAvatar(oldEl);
                }
              });

              // Phase 1 纯读（位于 compact-mode 与旧标记清理之后）：批量读取所有回合排布与水平对齐指标，消除循环内 O(T) 读写回流
              const turnPlans = [];
              for (let i = 0; i < turns.length; i += 1) {
                const turnEl = turns[i];
                if (
                  turnEl.classList.contains("shittim-gemini-header") ||
                  turnEl.classList.contains("shittim-gemini-meta") ||
                  turnEl.classList.contains("shittim-gemini-avatar-col") ||
                  turnEl.classList.contains("shittim-gemini-name-row") ||
                  turnEl.classList.contains("shittim-gemini-model-row")
                ) {
                  continue;
                }
                if (isUserMessageNode(turnEl) || isHorizontalLayoutNode(turnEl)) {
                  turnPlans.push({ turnEl, cleanupOnly: true, metrics: null });
                  continue;
                }
                turnPlans.push({
                  turnEl,
                  cleanupOnly: false,
                  metrics: resolveTurnContentMetrics(turnEl),
                });
              }

              // Phase 2 纯写：统一挂载/更新头像头栏与对齐变量
              for (let i = 0; i < turnPlans.length; i += 1) {
                const { turnEl, cleanupOnly, metrics: turnMetrics } = turnPlans[i];
                if (cleanupOnly) {
                  cleanupTurnAvatar(turnEl);
                  continue;
                }

                turnEl.classList.add("shittim-discord-turn");

                let headerEl = turnEl.querySelector(":scope > .shittim-gemini-header");
                if (!headerEl) {
                  headerEl = document.createElement("div");
                  headerEl.className = "shittim-gemini-header";

                  const avatarCol = document.createElement("div");
                  avatarCol.className = "shittim-gemini-avatar-col";
                  const img = document.createElement("img");
                  img.className = "shittim-gemini-avatar-img";
                  img.src = activeAvatarUrl;
                  img.alt = speakerName;
                  avatarCol.appendChild(img);

                  const metaCol = document.createElement("div");
                  metaCol.className = "shittim-gemini-meta";

                  const nameRow = document.createElement("div");
                  nameRow.className = "shittim-gemini-name-row";
                  nameRow.textContent = speakerName;

                  const modelRow = document.createElement("div");
                  modelRow.className = "shittim-gemini-model-row";
                  modelRow.textContent = displayModelName;

                  metaCol.appendChild(nameRow);
                  metaCol.appendChild(modelRow);
                  headerEl.appendChild(avatarCol);
                  headerEl.appendChild(metaCol);
                  turnEl.prepend(headerEl);
                } else {
                  const img = headerEl.querySelector(".shittim-gemini-avatar-img");
                  if (img && img.src !== activeAvatarUrl) {
                    img.src = activeAvatarUrl;
                  }
                  if (img && img.alt !== speakerName) {
                    img.alt = speakerName;
                  }
                  const nameRow = headerEl.querySelector(".shittim-gemini-name-row");
                  if (nameRow && nameRow.textContent !== speakerName) {
                    nameRow.textContent = speakerName;
                  }
                  const modelRow = headerEl.querySelector(".shittim-gemini-model-row");
                  if (modelRow && modelRow.textContent !== displayModelName) {
                    modelRow.textContent = displayModelName;
                  }
                }

                if (turnMetrics && turnMetrics.insetPx > 20) {
                  const nextInset = turnMetrics.insetPx + "px";
                  const nextWidth = turnMetrics.widthPx + "px";
                  if (headerEl.style.getPropertyValue("--shittim-header-inset") !== nextInset) {
                    headerEl.style.setProperty("--shittim-header-inset", nextInset);
                  }
                  if (headerEl.style.getPropertyValue("--shittim-header-width") !== nextWidth) {
                    headerEl.style.setProperty("--shittim-header-width", nextWidth);
                  }
                } else {
                  headerEl.style.removeProperty("--shittim-header-inset");
                  headerEl.style.removeProperty("--shittim-header-width");
                }
              }
            };

            if (!window.__shittimBgObserverInstalled) {
              window.__shittimBgObserverInstalled = true;
              let rafPending = false;
              let lastRescanAt = 0;
              let rescanTimer = null;

              const scheduleApply = (force = false) => {
                if (force) {
                  window.__shittimForceNextRescan = true;
                }
                if (rafPending) return;
                rafPending = true;
                requestAnimationFrame(() => {
                  rafPending = false;
                  const doForce = Boolean(window.__shittimForceNextRescan);
                  window.__shittimForceNextRescan = false;
                  applyLayer(doForce);
                });
              };
              window.__shittimScheduleApply = scheduleApply;

              const scheduleDebouncedRescan = () => {
                if (rescanTimer) clearTimeout(rescanTimer);
                const now = Date.now();
                const waitMs = Math.max(420, 1500 - (now - lastRescanAt));
                rescanTimer = setTimeout(() => {
                  rescanTimer = null;
                  lastRescanAt = Date.now();
                  scheduleApply(true);
                }, waitMs);
              };

              const obs = new MutationObserver(() => scheduleApply(false));
              obs.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ["class", "style", "data-theme", "data-color-mode"]
              });
              if (document.body) {
                obs.observe(document.body, {
                  attributes: true,
                  attributeFilter: ["class", "style", "data-theme", "data-color-mode"]
                });
              }

              if (window.matchMedia) {
                const mq = window.matchMedia("(prefers-color-scheme: dark)");
                if (typeof mq.addEventListener === "function") {
                  mq.addEventListener("change", () => scheduleApply(true));
                }
              }

              // 侧边栏指针状态与浮层安全兜底状态
              let lastPointerInSidebar = false;
              let popupSanitizeRaf = 0;
              let stalePopupTimer = null;

              const clearStalePopupMarks = () => {
                document.querySelectorAll("[data-shittim-popup-stale='1']").forEach((el) => {
                  el.removeAttribute("data-shittim-popup-stale");
                });
              };

              const isElementVisiblyShown = (el) => {
                if (!el || el.nodeType !== 1 || !el.isConnected) return false;
                const cs = getComputedStyle(el);
                return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.02;
              };

              const sanitizeFloatingPopups = () => {
                const nodes = document.querySelectorAll('[data-radix-popper-content-wrapper] > *, [role="menu"], [role="listbox"], [data-side]');
                for (let i = 0; i < nodes.length; i += 1) {
                  const node = nodes[i];
                  if (node.tagName === "SPAN" && node.getAttribute("role") === "tooltip") continue;
                  const ds = node.getAttribute("data-state");
                  if (ds === "closed" || node.hasAttribute("data-closed") || node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") {
                    if (node.hasAttribute("data-shittim-popup-empty")) {
                      node.removeAttribute("data-shittim-popup-empty");
                    }
                    clearCrayonHostDecor(node);
                    continue;
                  }
                  const srNodes = node.querySelectorAll('span[role="tooltip"]');
                  let srText = "";
                  for (let j = 0; j < srNodes.length; j += 1) {
                    srText += srNodes[j].textContent || "";
                  }
                  const totalTxt = (node.innerText || node.textContent || "").replace(/\s+/g, " ").trim();
                  const srClean = srText.replace(/\s+/g, " ").trim();
                  let hasMeaningfulText = totalTxt.length > 0 && totalTxt !== srClean;
                  if (hasMeaningfulText && srClean && totalTxt.includes(srClean)) {
                    hasMeaningfulText = totalTxt.replace(srClean, "").trim().length > 0;
                  }
                  const hasVisibleControls = Boolean(
                    node.querySelector('button, [role="menuitem"], [role="option"], input, textarea, a, img, svg')
                  );
                  const rect = node.getBoundingClientRect();
                  const isEmptyShell = (!hasMeaningfulText && !hasVisibleControls) || (rect.height < 8 && !hasMeaningfulText);
                  if (isEmptyShell) {
                    if (node.getAttribute("data-shittim-popup-empty") !== "1") {
                      node.setAttribute("data-shittim-popup-empty", "1");
                    }
                    clearCrayonHostDecor(node);
                  } else if (node.hasAttribute("data-shittim-popup-empty")) {
                    node.removeAttribute("data-shittim-popup-empty");
                  }
                }
              };

              const scheduleSanitizeFloatingPopups = () => {
                if (popupSanitizeRaf) return;
                popupSanitizeRaf = requestAnimationFrame(() => {
                  popupSanitizeRaf = 0;
                  sanitizeFloatingPopups();
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                });
              };

              if (document.body && typeof MutationObserver === "function") {
                let portalRaf = 0;
                const portalObs = new MutationObserver(() => {
                  scheduleSanitizeFloatingPopups();
                  if (portalRaf) return;
                  portalRaf = requestAnimationFrame(() => {
                    portalRaf = 0;
                    if (typeof window.__shittimSyncSettingsCapsules === "function") {
                      window.__shittimSyncSettingsCapsules();
                    }
                  });
                });
                portalObs.observe(document.body, { childList: true });
              }

              const dispatchNativeLeave = (el) => {
                if (!el || !el.isConnected) return;
                try {
                  el.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
                  el.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
                } catch (_) {
                  // Ignore environments without PointerEvent constructor
                }
                el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
                el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
              };

              const scheduleStalePopupCleanup = (reason, clickedEl) => {
                if (stalePopupTimer) {
                  clearTimeout(stalePopupTimer);
                }
                stalePopupTimer = setTimeout(() => {
                  stalePopupTimer = null;
                  sanitizeFloatingPopups();

                  const wrappers = document.querySelectorAll("[data-radix-popper-content-wrapper]");
                  if (wrappers.length === 0) return;

                  const shouldHidePreview = !lastPointerInSidebar || reason === "sidebar-scroll" || reason === "window-blur";
                  if (shouldHidePreview) {
                    const previewWrappers = [];
                    wrappers.forEach((wrapper) => {
                      if (!isElementVisiblyShown(wrapper)) return;
                      if (wrapper.matches(":hover") || wrapper.querySelector(":hover")) return;
                      if (wrapper.querySelector('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], button, input, textarea, [role="menuitem"]')) {
                        return;
                      }
                      previewWrappers.push(wrapper);
                    });
                    if (previewWrappers.length > 0) {
                      const sb = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)');
                      if (sb) {
                        sb.querySelectorAll('[data-state="delayed-open"], [data-state="instant-open"]').forEach(dispatchNativeLeave);
                      }
                      setTimeout(() => {
                        previewWrappers.forEach((wrapper) => {
                          if (!wrapper.isConnected || !isElementVisiblyShown(wrapper)) return;
                          if (wrapper.matches(":hover") || wrapper.querySelector(":hover")) return;
                          if (reason !== "sidebar-scroll" && reason !== "window-blur" && lastPointerInSidebar) return;
                          if (wrapper.getAttribute("data-shittim-popup-stale") !== "1") {
                            wrapper.setAttribute("data-shittim-popup-stale", "1");
                          }
                        });
                      }, 80);
                    }
                  }

                  if (reason === "conv-click" || reason === "window-blur") {
                    document.querySelectorAll('[data-radix-popper-content-wrapper] [role="menu"]:not([data-state="closed"])').forEach((menu) => {
                      if (!isElementVisiblyShown(menu)) return;
                      if (menu.matches(":hover") || menu.contains(document.activeElement)) return;
                      if (clickedEl && (menu === clickedEl || menu.contains(clickedEl))) return;
                      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
                    });
                  }
                }, 140);
              };

              // 仅在必要区域滚动/点击或窗口缩放时低频补扫，待机与打字流式输出期间零无效重扫
              window.addEventListener("scroll", (ev) => {
                const t = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                if (t && t.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)')) {
                  if (document.querySelector("[data-radix-popper-content-wrapper]")) {
                    scheduleStalePopupCleanup("sidebar-scroll", null);
                  }
                  return;
                }
                if (!t || t === document.documentElement || t === document.body || t.closest('[data-testid="conversation-view"], [data-testid="autoscroll-viewport"]')) {
                  scheduleAvatarOnly();
                }
              }, { capture: true, passive: true });
              let clickSyncTimer = 0;
              window.addEventListener("click", (ev) => {
                const t = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                const inSidebarClick = Boolean(t && t.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)'));
                const inPureContentClick = Boolean(
                  t &&
                  !inSidebarClick &&
                  !t.closest('button, [role="button"], a, [role="menuitem"], [role="tab"], [role="switch"], [data-shittim-topbar="1"], [data-shittim-topbar-controls="1"]') &&
                  t.closest('textarea, input, [contenteditable="true"], [data-markdown-root], pre, code')
                );
                if (inSidebarClick) {
                  requestAnimationFrame(() => {
                    syncSidebarFolders(resolveFolderThemeActive());
                  });
                  setTimeout(scheduleAvatarOnly, 120);
                  setTimeout(scheduleAvatarOnly, 340);
                } else if (t && t.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
                  // menu click handled by debounced sync below
                } else if (t) {
                  scheduleStalePopupCleanup("conv-click", t);
                }
                if (inPureContentClick) {
                  return;
                }
                requestAnimationFrame(() => {
                  if (typeof window.__shittimSyncTopbarControls === "function") {
                    window.__shittimSyncTopbarControls();
                  }
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                  if (typeof window.__shittimSyncSettingsCapsules === "function") {
                    window.__shittimSyncSettingsCapsules();
                  }
                });
                if (clickSyncTimer) clearTimeout(clickSyncTimer);
                clickSyncTimer = setTimeout(() => {
                  clickSyncTimer = 0;
                  if (inSidebarClick) {
                    syncSidebarFolders(resolveFolderThemeActive());
                  }
                  if (typeof window.__shittimSyncTopbarControls === "function") {
                    window.__shittimSyncTopbarControls();
                  }
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                  if (typeof window.__shittimSyncSettingsCapsules === "function") {
                    window.__shittimSyncSettingsCapsules();
                  }
                }, 90);
                scheduleDebouncedRescan();
              }, true);
              window.addEventListener("keydown", (ev) => {
                if (!ev) return;
                if (ev.key === "Escape" || ev.key === "Enter" || ev.ctrlKey || ev.metaKey || ev.altKey) {
                  setTimeout(() => {
                    if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                      window.__shittimSyncMenuCrayonDoodles();
                    }
                  }, 60);
                }
              }, true);
              window.addEventListener("blur", () => {
                lastPointerInSidebar = false;
                scheduleStalePopupCleanup("window-blur", null);
              });
              window.addEventListener("resize", scheduleDebouncedRescan, { passive: true });

              // 启动期轻量挂载监听：延迟到 window.__shittimRuntime.apply() 写入配置后再激活，彻底消除“配置未到即提前断开”缺陷；
              // 覆盖右上角控件带黑底、传统顶栏、侧栏文件夹、输入框涂鸦、主页 Hero 与直达对话页（气泡/头像/步骤日志），就绪后即刻断开（待机零开销）。
              (() => {
                const MAX_HYDRATE_MS = 20000;
                const SIDEBAR_QUERY_SEL = '[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)';
                const COMPOSER_CARD_SEL = '.surface-composer > .surface-composer-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"]';
                const RIGHT_CTRL_BTN_SEL = '[data-shittim-right-ctrl-btn="1"], [aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i], [aria-label*="Maximize" i], [title*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i]';
                const RIGHT_CTRL_HOST_SEL = '[data-testid="custom-window-controls"], [data-window-controls], [data-testid="legacy-window-controls-reserve"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"]';

                let startAt = 0;
                let hydrateTimer = null;
                let maxExpireTimer = null;
                let checkpointTimers = [];
                let mountObs = null;
                window.__shittimStartupHydrating = false;
                window.__shittimBootHydrationReady = false;

                const clearCheckpointTimers = () => {
                  for (let i = 0; i < checkpointTimers.length; i += 1) {
                    clearTimeout(checkpointTimers[i]);
                  }
                  checkpointTimers = [];
                };

                // 合并检测传统全宽顶栏候选与右上角残留实底/渐变控件，单次遍历避免重复布局读取
                const scanTopChromeState = (hasTopbarEl) => {
                  const curCfg = window.__shittimBgConfig;
                  const needBgCheck = Boolean(curCfg && curCfg.mode !== "off");
                  const vw = window.innerWidth || 1;
                  const boundarySel =
                    '.agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-shittim-topbar="1"], [data-shittim-topbar-host="1"], [data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]';
                  const isUncleanTopRightEl = (el) => {
                    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
                    if (el.id === "shittim-arona-bg-layer" || (el.id && el.id.startsWith("shittim-"))) return false;
                    if (el.matches('button, [role="button"], a, input, textarea, svg, path, img') || el.matches(boundarySel)) return false;
                    if (el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL) || el.closest(SIDEBAR_SEMANTIC_SEL) || el.closest('[data-shittim-sidebar="1"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]')) return false;
                    if (el.getAttribute("data-shittim-topbar-controls") === "1" || el.getAttribute("data-shittim-bg-cleared") === "1") return false;
                    const pr = el.getBoundingClientRect();
                    if (pr.width <= 0 || pr.width > 420 || pr.height < 18 || pr.height > 64 || pr.top < -4 || pr.top > 96 || pr.bottom <= 0) return false;
                    if (pr.right < vw - 480) return false;
                    const pcs = getComputedStyle(el);
                    return Boolean(parseRgba(pcs.backgroundColor) || (pcs.backgroundImage && pcs.backgroundImage.includes("gradient")));
                  };

                  let hasVisibleTopbar = false;
                  let hasUncleanTopRight = false;

                  if (needBgCheck) {
                    const anchors = document.querySelectorAll(RIGHT_CTRL_BTN_SEL + ", " + RIGHT_CTRL_HOST_SEL);
                    for (let i = 0; i < anchors.length && !hasUncleanTopRight; i += 1) {
                      const anchor = anchors[i];
                      if (!anchor || !anchor.isConnected) continue;
                      const ar = anchor.getBoundingClientRect();
                      if (ar.width <= 0 || ar.height <= 0 || ar.top < -4 || ar.top > 96 || ar.bottom <= 0 || ar.right < vw - 480) continue;
                      let p = anchor.parentElement;
                      for (let d = 0; p && d < 3 && p !== document.body && p.id !== "root"; d += 1, p = p.parentElement) {
                        if (p.matches(boundarySel)) break;
                        if (isUncleanTopRightEl(p)) {
                          hasUncleanTopRight = true;
                          break;
                        }
                      }
                    }
                  }

                  if (!hasTopbarEl || (needBgCheck && !hasUncleanTopRight)) {
                    const topNodes = document.querySelectorAll("header, nav, div");
                    const limit = Math.min(topNodes.length, 200);
                    for (let i = 0; i < limit; i += 1) {
                      const el = topNodes[i];
                      if (!hasTopbarEl && !hasVisibleTopbar && i < 160) {
                        const rect = el.getBoundingClientRect();
                        if (isValidTopbarCandidate(el, rect, vw) && parseRgba(getComputedStyle(el).backgroundColor)) {
                          hasVisibleTopbar = true;
                        }
                      }
                      if (needBgCheck && !hasUncleanTopRight && isUncleanTopRightEl(el)) {
                        hasUncleanTopRight = true;
                      }
                      if ((hasTopbarEl || hasVisibleTopbar) && (!needBgCheck || hasUncleanTopRight)) {
                        break;
                      }
                    }
                  }
                  return { hasVisibleTopbar, hasUncleanTopRight };
                };

                const inspectHydrationState = () => {
                  const curCfg = window.__shittimBgConfig;
                  if (!curCfg || !resolveFolderThemeActive()) {
                    return {
                      ready: true,
                      needFullRescan: false,
                      needFolders: false,
                      needDoodles: false,
                      needAvatars: false
                    };
                  }

                  const hasTopbarEl = Boolean(document.querySelector('[data-shittim-topbar="1"]'));
                  const topChromeState = scanTopChromeState(hasTopbarEl);
                  const topbarReady = hasTopbarEl || !topChromeState.hasVisibleTopbar;
                  const hasRightBtn = Boolean(document.querySelector(RIGHT_CTRL_BTN_SEL));
                  const hasRightHost = Boolean(document.querySelector(RIGHT_CTRL_HOST_SEL));
                  const topbarControlsReady =
                    (!hasRightBtn || Boolean(document.querySelector('[data-shittim-topbar-controls="1"]'))) &&
                    !topChromeState.hasUncleanTopRight &&
                    (hasTopbarEl || hasRightBtn || hasRightHost);

                  const sidebarEl = document.querySelector(SIDEBAR_QUERY_SEL);
                  const sidebarVisible = Boolean(sidebarEl && sidebarEl.getBoundingClientRect().width >= 100);
                  const hasSidebarTag = Boolean(sidebarEl && sidebarEl.getAttribute("data-shittim-sidebar") === "1");
                  const sidebarObserved = Boolean(sidebarEl && sidebarEl.dataset.shittimFolderObserved === "1");
                  const hasTaggedFolder = Boolean(sidebarEl && sidebarEl.querySelector('[data-shittim-project-folder="1"]'));
                  const hasTaggedHeader = Boolean(sidebarEl && sidebarEl.querySelector('[data-shittim-section-header="1"]'));
                  const hasUntaggedProjectCandidate = Boolean(
                    sidebarEl &&
                    !hasTaggedFolder &&
                    (sidebarEl.querySelector('[aria-label*="New Conversation in Project" i], [aria-label*="in Project" i], [aria-label*="in Workspace" i], [aria-label*="in Folder" i]') ||
                      (hasTaggedHeader && Array.from(sidebarEl.querySelectorAll("svg")).some((svg) => {
                        if (svg.closest('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-section-header="1"], [data-shittim-folder-icon="1"]')) return false;
                        const btn = svg.closest("button, a, [role='button']");
                        if (btn && (btn.getAttribute("data-shittim-new-conv") === "1" || /new\s+(conversation|chat)/i.test((btn.getAttribute("aria-label") || btn.textContent || "").trim()))) return false;
                        const sr = svg.getBoundingClientRect();
                        return sr.width >= 11 && sr.width <= 24 && sr.height >= 11 && sr.height <= 24;
                      })))
                  );
                  // 若可见侧栏尚未挂出，或未打标/未挂 folderObs，或有尚未识别的文件夹图标，继续等待补扫
                  const foldersReady =
                    !sidebarVisible ||
                    (hasSidebarTag && sidebarObserved && (hasTaggedFolder || (hasTaggedHeader && !hasUntaggedProjectCandidate)));

                  const wantDoodles = curCfg.showComposerDoodles !== false && Boolean(curCfg.composerDecorUrl);
                  let composerCards = [];
                  if (wantDoodles) {
                    composerCards = Array.from(document.querySelectorAll(COMPOSER_CARD_SEL)).filter((card) => {
                      if (card.closest('[role="menu"], [role="listbox"], [role="dialog"], .agy-takeover-card')) return false;
                      if (card.matches(".agy-takeover-card") || card.querySelector(COMPOSER_CARD_SEL)) return false;
                      const r = card.getBoundingClientRect();
                      return r.width >= 180 && r.height >= 44;
                    });
                  }
                  const hasMissingDoodle =
                    wantDoodles &&
                    composerCards.some((card) => !card.querySelector(":scope > .shittim-composer-doodles"));

                  const activeConv = pickActiveConversationView();
                  const hasConvMessages = Boolean(
                    activeConv &&
                    activeConv.querySelector('[role="article"], [data-testid="user-input-step"], [data-testid="worked-for-collapsible"], [data-markdown-root]')
                  );
                  const hasAssistantContent = Boolean(
                    activeConv &&
                    activeConv.querySelector('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-markdown-root]')
                  );
                  const hasAvatarAsset = Boolean(resolveShittimAvatarProfile(curCfg).url);
                  const needAvatars = Boolean(
                    curCfg.showAvatar !== false &&
                    hasAvatarAsset &&
                    hasAssistantContent &&
                    !activeConv.querySelector(".shittim-gemini-header")
                  );
                  const hasHomeHeroReady = Boolean(
                    (document.querySelector('[data-shittim-home-greeting="1"]') && document.querySelector('[data-shittim-home-logo="1"]')) ||
                    (hasConvMessages && !needAvatars)
                  );
                  // 输入框尚未挂载（冷启动早期）或涂鸦未挂齐时均视为未就绪
                  const doodlesReady = !wantDoodles || (composerCards.length > 0 && !hasMissingDoodle);

                  const needFullRescan =
                    !topbarReady ||
                    !topbarControlsReady ||
                    (sidebarVisible && !hasSidebarTag) ||
                    (!sidebarVisible && !hasConvMessages && !document.querySelector('[data-shittim-home-greeting="1"]'));

                  const ready =
                    topbarReady &&
                    topbarControlsReady &&
                    Boolean(sidebarVisible ? hasSidebarTag : true) &&
                    foldersReady &&
                    doodlesReady &&
                    hasHomeHeroReady;

                  return {
                    ready,
                    needFullRescan,
                    needFolders: sidebarVisible && !foldersReady,
                    needDoodles: wantDoodles && (composerCards.length === 0 || hasMissingDoodle),
                    needAvatars
                  };
                };

                const isChromeAndFoldersReady = () => inspectHydrationState().ready;

                const stopHydrationWatch = () => {
                  window.__shittimStartupHydrating = false;
                  if (hydrateTimer) {
                    clearTimeout(hydrateTimer);
                    hydrateTimer = null;
                  }
                  if (maxExpireTimer) {
                    clearTimeout(maxExpireTimer);
                    maxExpireTimer = null;
                  }
                  clearCheckpointTimers();
                  if (mountObs) {
                    mountObs.disconnect();
                    mountObs = null;
                  }
                };

                window.__shittimCheckStartupHydration = () => {
                  const st = inspectHydrationState();
                  if (st.ready) {
                    window.__shittimBootHydrationReady = true;
                    if (window.__shittimStartupHydrating) {
                      stopHydrationWatch();
                    }
                    return true;
                  }
                  if (window.__shittimStartupHydrating && startAt > 0 && Date.now() - startAt >= MAX_HYDRATE_MS) {
                    stopHydrationWatch();
                  }
                  return false;
                };

                const runHydrationCheck = () => {
                  hydrateTimer = null;
                  if (!window.__shittimStartupHydrating) return;
                  const curCfg = window.__shittimBgConfig;
                  if (!curCfg) return;
                  const st = inspectHydrationState();
                  if (st.ready) {
                    window.__shittimBootHydrationReady = true;
                    stopHydrationWatch();
                    return;
                  }
                  if (startAt > 0 && Date.now() - startAt >= MAX_HYDRATE_MS) {
                    stopHydrationWatch();
                    return;
                  }
                  if (st.needFullRescan) {
                    scheduleApply(true);
                    return;
                  }
                  if (typeof window.__shittimSyncTopbarControls === "function") {
                    window.__shittimSyncTopbarControls();
                  }
                  if (st.needFolders) {
                    syncSidebarFolders(resolveFolderThemeActive());
                  }
                  if (st.needDoodles) {
                    syncComposerDoodles(true, curCfg.composerDecorUrl || "");
                  }
                  applyShittimHomeHero(curCfg);
                  tagConversationStepBlocks(resolveFolderThemeActive());
                  if (st.needAvatars) {
                    applyGeminiAvatars(curCfg);
                  }
                  window.__shittimCheckStartupHydration();
                };

                const scheduleHydrationCheck = (mutations) => {
                  if (!window.__shittimStartupHydrating) return;
                  if (Array.isArray(mutations)) {
                    let hasAppDom = false;
                    for (let i = 0; i < mutations.length; i += 1) {
                      if (mutations[i].type === "characterData") {
                        hasAppDom = true;
                        break;
                      }
                      const added = mutations[i].addedNodes;
                      for (let j = 0; j < added.length; j += 1) {
                        const n = added[j];
                        if (!n) continue;
                        if (n.nodeType === 3) {
                          if ((n.nodeValue || "").trim()) {
                            hasAppDom = true;
                            break;
                          }
                          continue;
                        }
                        if (n.nodeType !== 1) continue;
                        if (
                          n.id === "shittim-arona-bg-layer" ||
                          (n.classList && (n.classList.contains("shittim-gemini-header") || n.classList.contains("shittim-composer-doodles") || n.classList.contains("shittim-menu-crayon-layer") || n.classList.contains("shittim-panel-crayon-peek")))
                        ) {
                          continue;
                        }
                        hasAppDom = true;
                        break;
                      }
                      if (hasAppDom) break;
                    }
                    if (!hasAppDom) return;
                  }
                  if (hydrateTimer) return;
                  hydrateTimer = setTimeout(runHydrationCheck, 80);
                };

                const ensureStartupHydrationWatch = () => {
                  const curCfg = window.__shittimBgConfig;
                  if (!curCfg || !resolveFolderThemeActive()) {
                    stopHydrationWatch();
                    window.__shittimBootHydrationReady = true;
                    return;
                  }
                  if (isChromeAndFoldersReady()) {
                    window.__shittimBootHydrationReady = true;
                    stopHydrationWatch();
                    return;
                  }
                  window.__shittimBootHydrationReady = false;
                  if (window.__shittimStartupHydrating && mountObs) {
                    if (!hydrateTimer) {
                      hydrateTimer = setTimeout(runHydrationCheck, 80);
                    }
                    return;
                  }
                  stopHydrationWatch();
                  startAt = Date.now();
                  window.__shittimStartupHydrating = true;
                  const targetRoot = document.getElementById("root") || document.body || document.documentElement;
                  if (targetRoot && typeof MutationObserver === "function") {
                    mountObs = new MutationObserver(scheduleHydrationCheck);
                    mountObs.observe(targetRoot, { childList: true, subtree: true, characterData: true });
                  }
                  maxExpireTimer = setTimeout(stopHydrationWatch, MAX_HYDRATE_MS);
                  // 3 个轻量定时兜底检查点（就绪后立即清除），防止纯样式/布局晚到或无 DOM 变更窗口漏扫
                  checkpointTimers = [120, 450, 1100].map((delayMs) =>
                    setTimeout(() => {
                      if (window.__shittimStartupHydrating) {
                        runHydrationCheck();
                      }
                    }, delayMs)
                  );
                };

                window.__shittimEnsureStartupHydration = ensureStartupHydrationWatch;
                window.__shittimBootSyncAndCheck = () => {
                  const curCfg = window.__shittimBgConfig;
                  if (!curCfg) return false;
                  if (!resolveFolderThemeActive()) {
                    window.__shittimBootHydrationReady = true;
                    return Boolean(window.__shittimFirstPaintReady);
                  }
                  const stBefore = inspectHydrationState();
                  if (!stBefore.ready) {
                    if (stBefore.needFullRescan) {
                      applyLayer(true);
                    } else {
                      if (typeof window.__shittimSyncTopbarControls === "function") {
                        window.__shittimSyncTopbarControls();
                      }
                      if (stBefore.needFolders) {
                        syncSidebarFolders(true);
                      }
                      if (stBefore.needDoodles) {
                        syncComposerDoodles(true, curCfg.composerDecorUrl || "");
                      }
                      applyShittimHomeHero(curCfg);
                      tagConversationStepBlocks(true);
                      if (stBefore.needAvatars) {
                        applyGeminiAvatars(curCfg);
                      }
                    }
                    ensureStartupHydrationWatch();
                  }
                  const readyNow = isChromeAndFoldersReady();
                  if (readyNow) {
                    window.__shittimBootHydrationReady = true;
                    stopHydrationWatch();
                  }
                  return Boolean(window.__shittimFirstPaintReady && readyNow);
                };
              })();

              // 主页内容区轻量监听：启动异步重绘或切回主页（含空白 conversation-view 及文本更新）时立即重绑夏莱徽标与欢迎语；
              // 已有真实消息的对话流、侧栏与浮层直接 O(1) 跳过，确保流式输出与面板动画零卡顿。
              (() => {
                const heroRoot = document.getElementById("root") || document.body;
                if (!heroRoot || typeof MutationObserver !== "function") return;
                let heroRaf = 0;
                const ignoredZoneSel = '[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), [data-side-panel-body], .animate-overview-panel, [role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [id^="shittim-"], .shittim-composer-doodles, .shittim-menu-crayon-layer, .shittim-panel-crayon-peek, .shittim-gemini-header';
                const chromeSkipTargetSel = '[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *), [role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [role="article"], [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="user-input-step"], [data-testid="agent-input-box"], [id^="shittim-"]';
                const editableZoneSel = 'textarea, input, [contenteditable="true"]';
                const composerCardMountSel = '.surface-composer-card, [class~="bg-card"]';
                const chromeMountSel = '[data-main-content-header], [data-testid="pane-titlebar-toolbar"], [data-testid="custom-window-controls"], [data-window-controls], [data-testid="legacy-window-controls-reserve"], .animate-overview-panel, [data-side-panel-body], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"], [data-shittim-right-ctrl-btn="1"], [aria-label*="Side Panel" i], [title*="Side Panel" i], [aria-label*="侧边面板"], [aria-label*="Maximize" i], [title*="Maximize" i]';
                let chromeRaf = 0;
                const scheduleChromeSync = () => {
                  if (chromeRaf) return;
                  chromeRaf = requestAnimationFrame(() => {
                    chromeRaf = 0;
                    if (typeof window.__shittimSyncTopbarControls === "function") {
                      window.__shittimSyncTopbarControls();
                    }
                    if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                      window.__shittimSyncMenuCrayonDoodles();
                    }
                  });
                };
                let stepTagRaf = 0;
                const scheduleStepBlockSync = () => {
                  if (stepTagRaf) return;
                  stepTagRaf = requestAnimationFrame(() => {
                    stepTagRaf = 0;
                    tagConversationStepBlocks(resolveFolderThemeActive());
                  });
                };
                const homeObs = new MutationObserver((mutations) => {
                  let needSync = false;
                  let needChromeSync = false;
                  let needStepSync = false;
                  // 单批局部缓存，避免 React 批量提交对同一目标/对话容器反复执行 closest 与全子树 querySelector
                  const skipMdCache = new Map();
                  const skipChromeCache = new Map();
                  const ignoredCache = new Map();
                  const editableCache = new Map();
                  const inputBoxCache = new Map();
                  const convAncestorCache = new Map();
                  const convHasMsgsCache = new Map();
                  let liveDoodlesMissing = null;

                  const checkCachedClosest = (cache, el, sel) => {
                    if (!el) return false;
                    let v = cache.get(el);
                    if (v === undefined) {
                      v = Boolean(el.closest(sel));
                      cache.set(el, v);
                    }
                    return v;
                  };

                  for (let i = 0; i < mutations.length; i += 1) {
                    const m = mutations[i];
                    const tEl = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement ? m.target.parentElement : null);
                    // AI 流式输出高频字符/Markdown 变更 O(1) 快速跳过
                    if (checkCachedClosest(skipMdCache, tEl, '[data-markdown-root], .leading-relaxed, pre, code')) {
                      continue;
                    }
                    // 前置过滤永不挂载顶栏/侧面板的内部区，杜绝侧栏滚动/弹窗期间反复扫描 chromeMountSel
                    if (!needChromeSync && m.addedNodes && m.addedNodes.length > 0 && !checkCachedClosest(skipChromeCache, tEl, chromeSkipTargetSel)) {
                      for (let k = 0; k < m.addedNodes.length; k += 1) {
                        const an = m.addedNodes[k];
                        if (!an || an.nodeType !== 1) continue;
                        if (an.id && an.id.startsWith("shittim-")) continue;
                        if ((an.matches && an.matches(chromeMountSel)) || (an.querySelector && an.querySelector(chromeMountSel))) {
                          needChromeSync = true;
                          break;
                        }
                      }
                    }
                    if (checkCachedClosest(ignoredCache, tEl, ignoredZoneSel)) continue;
                    // 输入区精确过滤：打字 characterData 与可编辑节点内变更 100% 跳过，同时完整保留整卡卸载与异步挂载 bg-card 的涂鸦补挂
                    if (checkCachedClosest(editableCache, tEl, editableZoneSel)) continue;
                    if (checkCachedClosest(inputBoxCache, tEl, '[data-testid="agent-input-box"]')) {
                      if (m.type === "characterData") continue;
                      if (!needSync && m.removedNodes && m.removedNodes.length > 0) {
                        for (let r = 0; r < m.removedNodes.length; r += 1) {
                          const rn = m.removedNodes[r];
                          if (!rn || rn.nodeType !== 1) continue;
                          if ((rn.matches && rn.matches(".shittim-composer-doodles")) || (rn.querySelector && rn.querySelector(".shittim-composer-doodles"))) {
                            needSync = true;
                            break;
                          }
                        }
                      }
                      if (!needSync && m.addedNodes && m.addedNodes.length > 0) {
                        if (liveDoodlesMissing === null) {
                          liveDoodlesMissing = !document.querySelector(".shittim-composer-doodles");
                        }
                        if (liveDoodlesMissing) {
                          for (let k = 0; k < m.addedNodes.length; k += 1) {
                            const an = m.addedNodes[k];
                            if (!an || an.nodeType !== 1) continue;
                            if ((an.matches && an.matches(composerCardMountSel)) || (an.querySelector && an.querySelector(composerCardMountSel))) {
                              needSync = true;
                              break;
                            }
                          }
                        }
                      }
                      if (needSync) break;
                      continue;
                    }
                    let convAncestor = null;
                    if (tEl) {
                      if (convAncestorCache.has(tEl)) {
                        convAncestor = convAncestorCache.get(tEl);
                      } else {
                        convAncestor = tEl.closest('[data-testid="conversation-view"]');
                        convAncestorCache.set(tEl, convAncestor);
                      }
                    }
                    let convHasMsgs = false;
                    if (convAncestor) {
                      if (convHasMsgsCache.has(convAncestor)) {
                        convHasMsgs = convHasMsgsCache.get(convAncestor);
                      } else {
                        convHasMsgs = Boolean(convAncestor.querySelector('[role="article"], [data-testid="user-input-step"], [data-markdown-root]'));
                        convHasMsgsCache.set(convAncestor, convHasMsgs);
                      }
                    }
                    if (convAncestor && convHasMsgs) {
                      if (!needStepSync && m.addedNodes && m.addedNodes.length > 0) {
                        for (let k = 0; k < m.addedNodes.length; k += 1) {
                          const an = m.addedNodes[k];
                          if (!an || an.nodeType !== 1) continue;
                          if (an.id && an.id.startsWith("shittim-")) continue;
                          if (an.classList && (an.classList.contains("shittim-gemini-header") || an.classList.contains("shittim-composer-doodles"))) continue;
                          if (
                            (an.matches && an.matches('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], button, [role="button"], [data-state], .leading-relaxed, [class*="prose"]')) ||
                            (an.querySelector && an.querySelector('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], button[aria-expanded], [data-state], .leading-relaxed'))
                          ) {
                            needStepSync = true;
                            break;
                          }
                        }
                      }
                      continue;
                    }
                    if (m.type === "characterData") {
                      if ((m.target.nodeValue || "").trim()) {
                        needSync = true;
                        break;
                      }
                      continue;
                    }
                    const added = m.addedNodes;
                    for (let j = 0; j < added.length; j += 1) {
                      const n = added[j];
                      if (!n) continue;
                      if (n.nodeType === 3) {
                        if ((n.nodeValue || "").trim()) {
                          needSync = true;
                          break;
                        }
                        continue;
                      }
                      if (n.nodeType !== 1) continue;
                      if (n.id && n.id.startsWith("shittim-")) continue;
                      if (n.classList && (n.classList.contains("shittim-composer-doodles") || n.classList.contains("shittim-menu-crayon-layer") || n.classList.contains("shittim-panel-crayon-peek") || n.classList.contains("shittim-gemini-header"))) continue;
                      needSync = true;
                      break;
                    }
                    if (!needSync && m.removedNodes && m.removedNodes.length > 0 && (!document.querySelector('[data-shittim-home-greeting="1"]') || !document.querySelector('[data-shittim-home-logo="1"]'))) {
                      needSync = true;
                    }
                    if (needSync) break;
                  }
                  if (needChromeSync) {
                    scheduleChromeSync();
                  }
                  if (needStepSync) {
                    scheduleStepBlockSync();
                  }
                  if (!needSync || heroRaf) return;
                  heroRaf = requestAnimationFrame(() => {
                    heroRaf = 0;
                    const curCfg = window.__shittimBgConfig;
                    const active = resolveFolderThemeActive();
                    applyShittimHomeHero(curCfg);
                    if (active && curCfg && curCfg.showComposerDoodles !== false && curCfg.composerDecorUrl && !document.querySelector(".shittim-composer-doodles")) {
                      syncComposerDoodles(true, curCfg.composerDecorUrl);
                    }
                    const sbNow = document.querySelector('[data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)');
                    if (active && sbNow && (sbNow.getAttribute("data-shittim-sidebar") !== "1" || sbNow.dataset.shittimFolderObserved !== "1") && sbNow.getBoundingClientRect().width >= 100) {
                      scheduleApply(true);
                    }
                  });
                });
                homeObs.observe(heroRoot, { childList: true, subtree: true, characterData: true });

                // 监听宿主多语言切换（<html lang/dir> 变更或整页文案刷新）：瞬时同步顶栏/右上角按钮并重扫侧栏
                if (document.documentElement) {
                  let localeRescanTimerA = 0;
                  let localeRescanTimerB = 0;
                  let lastLang = document.documentElement.lang || "";
                  let lastDir = document.documentElement.dir || "";
                  const triggerLocaleRescan = () => {
                    if (typeof window.__shittimSyncTopbarControls === "function") {
                      window.__shittimSyncTopbarControls();
                    }
                    scheduleApply(true);
                    clearTimeout(localeRescanTimerA);
                    clearTimeout(localeRescanTimerB);
                    localeRescanTimerA = setTimeout(() => {
                      if (typeof window.__shittimSyncTopbarControls === "function") {
                        window.__shittimSyncTopbarControls();
                      }
                      scheduleApply(true);
                    }, 120);
                    localeRescanTimerB = setTimeout(() => {
                      if (typeof window.__shittimSyncTopbarControls === "function") {
                        window.__shittimSyncTopbarControls();
                      }
                      scheduleApply(true);
                    }, 480);
                  };
                  const langObs = new MutationObserver(() => {
                    const nextLang = document.documentElement.lang || "";
                    const nextDir = document.documentElement.dir || "";
                    if (nextLang === lastLang && nextDir === lastDir) return;
                    lastLang = nextLang;
                    lastDir = nextDir;
                    if (!window.__shittimBgConfig || !resolveFolderThemeActive()) return;
                    triggerLocaleRescan();
                  });
                  langObs.observe(document.documentElement, {
                    attributes: true,
                    attributeFilter: ["lang", "dir"]
                  });
                }
              })();

              let lastPointerTarget = null;
              document.addEventListener("pointermove", (ev) => {
                const targetEl = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                if (!targetEl || targetEl === lastPointerTarget) return;
                lastPointerTarget = targetEl;
                if (targetEl.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
                  return;
                }
                if (targetEl.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)')) {
                  lastPointerInSidebar = true;
                  clearStalePopupMarks();
                } else {
                  const wasInSidebar = lastPointerInSidebar;
                  lastPointerInSidebar = false;
                  if (wasInSidebar) {
                    scheduleStalePopupCleanup("outside-move", targetEl);
                  }
                }
              }, { capture: true, passive: true });

              document.addEventListener("mouseleave", () => {
                lastPointerTarget = null;
                lastPointerInSidebar = false;
              });
            }

            if (!window.__shittimVisibilityBound && typeof document !== "undefined") {
              window.__shittimVisibilityBound = true;
              const IDLE_SLEEP_MS = 5000;
              const ACTIVITY_THROTTLE_MS = 500;
              let sleepMode = "smart";
              let isHidden = Boolean(document.hidden);
              let isFocused = typeof document.hasFocus === "function" ? Boolean(document.hasFocus()) : true;
              let isIdle = false;
              let sleeping = null;
              let idleTimer = null;
              let lastActivityAt = 0;

              const clearIdleTimer = () => {
                if (idleTimer !== null) {
                  clearTimeout(idleTimer);
                  idleTimer = null;
                }
              };

              const computeSleeping = () => {
                if (sleepMode === "unleashed") return false;
                if (isHidden || sleepMode === "off" || !isFocused) return true;
                if (sleepMode === "smart" && isIdle) return true;
                return false;
              };

              const syncSleepAttr = () => {
                const nextSleeping = computeSleeping();
                if (nextSleeping === sleeping) return;
                sleeping = nextSleeping;
                if (!document.documentElement) return;
                if (nextSleeping) {
                  document.documentElement.setAttribute("data-shittim-anim-sleep", "1");
                } else {
                  document.documentElement.removeAttribute("data-shittim-anim-sleep");
                }
              };

              const armIdleTimer = () => {
                clearIdleTimer();
                if (sleepMode !== "smart" || isHidden || !isFocused) return;
                idleTimer = setTimeout(() => {
                  idleTimer = null;
                  if (sleepMode === "smart" && !isHidden && isFocused) {
                    isIdle = true;
                    syncSleepAttr();
                  }
                }, IDLE_SLEEP_MS);
              };

              const syncDocVisibility = () => {
                isHidden = Boolean(document.hidden);
                if (document.documentElement) {
                  document.documentElement.setAttribute("data-shittim-hidden", isHidden ? "1" : "0");
                }
                if (isHidden) {
                  clearIdleTimer();
                } else if (isFocused) {
                  isIdle = false;
                  armIdleTimer();
                }
                syncSleepAttr();
              };

              const onWindowBlur = () => {
                isFocused = false;
                clearIdleTimer();
                syncSleepAttr();
              };

              const onWindowFocus = () => {
                isFocused = true;
                isIdle = false;
                lastActivityAt = Date.now();
                syncSleepAttr();
                armIdleTimer();
              };

              const onUserActivity = () => {
                if (sleepMode !== "smart" || isHidden) return;
                if (!isFocused) {
                  if (typeof document.hasFocus === "function" && document.hasFocus()) {
                    isFocused = true;
                  } else {
                    return;
                  }
                }
                const now = Date.now();
                if (isIdle) {
                  isIdle = false;
                  lastActivityAt = now;
                  syncSleepAttr();
                  armIdleTimer();
                  return;
                }
                if (now - lastActivityAt < ACTIVITY_THROTTLE_MS) return;
                lastActivityAt = now;
                armIdleTimer();
              };

              const setMode = (nextRawMode) => {
                const nextMode = normalizeSidebarAnimMode(nextRawMode);
                const changed = nextMode !== sleepMode;
                sleepMode = nextMode;
                if (sleepMode === "smart") {
                  if (!isHidden && isFocused) {
                    if (changed || (!isIdle && idleTimer === null)) {
                      isIdle = false;
                      lastActivityAt = Date.now();
                      armIdleTimer();
                    }
                  } else {
                    clearIdleTimer();
                  }
                } else {
                  clearIdleTimer();
                  isIdle = false;
                }
                syncSleepAttr();
              };

              window.__shittimAnimSleepController = {
                setMode,
                getState: () => ({ mode: sleepMode, isHidden, isFocused, isIdle, sleeping: Boolean(sleeping) }),
              };

              syncDocVisibility();
              document.addEventListener("visibilitychange", syncDocVisibility);
              if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                window.addEventListener("blur", onWindowBlur);
                window.addEventListener("focus", onWindowFocus);
              }
              const activityOpts = { capture: true, passive: true };
              document.addEventListener("pointermove", onUserActivity, activityOpts);
              document.addEventListener("pointerdown", onUserActivity, activityOpts);
              document.addEventListener("wheel", onUserActivity, activityOpts);
              document.addEventListener("keydown", onUserActivity, activityOpts);
            }

  global.__shittimRuntime = {
    setAssetBank(bank) {
      if (bank && typeof bank === "object") {
        global.__shittimAssetBank = bank;
      }
    },
    apply(cfg) {
      const merged = Object.assign({}, global.__shittimAssetBank || {}, cfg || {});
      window.__shittimBgConfig = merged;

      // 纯透明度调节 O(1) 极速通路：未跨结构/阈值边界时直接原地更新，跳过整页 DOM 扫描与样式表重建
      if (__lastAppliedFastMeta && !window.__shittimStartupHydrating) {
        const uiAlpha = typeof merged.uiOpacity === "number" ? merged.uiOpacity : 0.88;
        const glassLevel = merged.glassLevel || "standard";
        const animModeNow = normalizeSidebarAnimMode(merged.sidebarAnimation);
        const isLiteNow = glassLevel === "lite" || (animModeNow !== "unleashed" && uiAlpha >= 0.95);
        const needUiAlphaNow = uiAlpha < 0.999;
        const nextStructuralSig = [
          merged.mode,
          glassLevel,
          isLiteNow ? 1 : 0,
          needUiAlphaNow ? 1 : 0,
          merged.showAvatar !== false ? 1 : 0,
          merged.showComposerDoodles !== false ? 1 : 0,
          merged.showThemeDecorations !== false ? 1 : 0,
          animModeNow,
          merged.hostIsDarkHint ? 1 : 0,
          merged.cursorFx ? JSON.stringify(merged.cursorFx) : "",
        ].join("|");
        if (nextStructuralSig === __lastAppliedFastMeta.structuralSig) {
          const opacityChanged = merged.opacity !== __lastAppliedFastMeta.lastOpacity;
          const uiOpacityChanged = uiAlpha !== __lastAppliedFastMeta.lastUiOpacity;
          if (opacityChanged || uiOpacityChanged) {
            if (opacityChanged && __lastAppliedFastMeta.isBgEnabled) {
              const layer = document.getElementById("shittim-arona-bg-layer");
              if (layer) {
                setBgLayerOpacityFast(layer, merged.opacity);
              }
            }
            if (uiOpacityChanged && __lastAppliedFastMeta.themeEnabled) {
              applySurfaceAlphaVars(uiAlpha, __lastAppliedFastMeta.useNight, __lastAppliedFastMeta.isLite);
              if (needUiAlphaNow) {
                updateTaggedUiTargetsAlpha(uiAlpha);
              }
            }
            __lastAppliedFastMeta.lastOpacity = merged.opacity;
            __lastAppliedFastMeta.lastUiOpacity = uiAlpha;
            return;
          }
        }
      }

      applyLayer(false);
      if (typeof window.__shittimEnsureStartupHydration === "function") {
        window.__shittimEnsureStartupHydration();
      }
    },
  };
  global.__shittimRuntimeVersion = 2;
})(typeof window !== "undefined" ? window : globalThis);
