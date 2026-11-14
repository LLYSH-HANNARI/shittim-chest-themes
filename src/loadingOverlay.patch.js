"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachLoadingOverlay = attachLoadingOverlay;

const electron_1 = require("electron");
const fs = require("fs");

/**
 * 本地热加载 HTML 绝对路径占位符：
 * 在执行 scripts/asar-patcher.mjs 时，会自动替换为工程目录下 src/shittim-chest.html 的真实路径。
 * 这样用户直接用编辑器修改 src/shittim-chest.html 后，无需重新打包 app.asar，重启 Antigravity 即可生效。
 */
const HOT_RELOAD_HTML_PATH = "__SHITTIM_HOT_RELOAD_HTML_PATH__";

/**
 * 内联保底 HTML 内容（由补丁脚本在打包时将 src/shittim-chest.html Base64 编码注入此处）。
 * 当外部工程文件夹被移动或删除时，自动无缝回退至内联版本，绝不白屏。
 */
const FALLBACK_HTML_BASE64 = "__SHITTIM_FALLBACK_HTML_BASE64__";

/**
 * 读取什亭之匣启动动画 HTML 源码（优先热加载本地文件，失败则使用内联 Base64 保底）
 * @param {string} foregroundColor 宿主前景色
 * @param {string} backgroundColor 宿主背景色
 * @returns {string} 完整的 HTML 字符串
 */
function resolveShittimHtml(foregroundColor, backgroundColor) {
    try {
        if (HOT_RELOAD_HTML_PATH && !HOT_RELOAD_HTML_PATH.startsWith("__SHITTIM_") && fs.existsSync(HOT_RELOAD_HTML_PATH)) {
            return fs.readFileSync(HOT_RELOAD_HTML_PATH, "utf-8");
        }
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to read hot-reload HTML, using embedded fallback:", err);
    }

    if (FALLBACK_HTML_BASE64 && !FALLBACK_HTML_BASE64.startsWith("__SHITTIM_")) {
        try {
            return Buffer.from(FALLBACK_HTML_BASE64, "base64").toString("utf-8");
        }
        catch (_) {
            // Ignore decode error and use minimal emergency template
        }
    }

    // 极端情况下的最小保底模板
    return `<!DOCTYPE html><html><body style="margin:0;background:${backgroundColor};color:${foregroundColor};display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">SHITTIM CHEST OS INITIALIZING...</body></html>`;
}

/**
 * 探测底层 Antigravity 主界面 (#root) 是否已经真正完成了异步网络初始化与 React 树渲染，
 * 並且内部不再显示过渡态的 `.ripple-container` 加载动画。
 *
 * 原理说明：
 * Antigravity 的 index.html 下载完触发 `did-finish-load` 时，`<div id="root"></div>` 仍然是空的，
 * 随后 main.js 会执行 `await zAc()`（等待远程 Feature Flags、账号状态与 Language Server 配置），
 * 在网络不佳时这一步可能耗时数秒至数十秒。只有当 `#root` 挂载了实质 DOM 节点且完成了首帧绘制后，
 * 本函数才会 Resolve，从而彻底杜绝启动画面提前退出导致的黑屏/白屏空窗期。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @returns {Promise<void>}
 */
function waitForMainAppRootRendered(win) {
    const probeScript = `
      new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        };

        const isAppReady = () => {
          const root = document.getElementById("root");
          if (!root || root.childElementCount === 0) {
            return false;
          }
          // 确保 #root 内部不仅挂载了节点，且已经拥有可见的布局尺寸
          const rect = root.firstElementChild ? root.firstElementChild.getBoundingClientRect() : null;
          if (!rect || (rect.width === 0 && rect.height === 0)) {
            return false;
          }
          return true;
        };

        if (isAppReady()) {
          done();
          return;
        }

        const obs = new MutationObserver(() => {
          if (isAppReady()) {
            obs.disconnect();
            clearInterval(pollId);
            done();
          }
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });

        const pollId = setInterval(() => {
          if (isAppReady()) {
            obs.disconnect();
            clearInterval(pollId);
            done();
          }
        }, 100);
      });
    `;

    const runProbe = () => {
        if (win.isDestroyed() || win.webContents.isDestroyed()) {
            return Promise.resolve();
        }
        return win.webContents.executeJavaScript(probeScript).catch(() => {
            // 若页面在探测期间发生重定向（例如 Auto-Restart 端口切换），等待下一次 did-finish-load
        });
    };

    return new Promise((resolve) => {
        const onFinishLoad = () => {
            void runProbe().then(() => {
                if (!win.isDestroyed()) {
                    win.webContents.off("did-finish-load", onFinishLoad);
                }
                resolve();
            });
        };

        win.webContents.on("did-finish-load", onFinishLoad);
        if (!win.webContents.isLoading()) {
            onFinishLoad();
        }
    });
}

/**
 * 挂载什亭之匣 (Shittim Chest) 全屏启动动画遮罩层（WebContentsView）。
 * 采用「第二阶段夏莱徽标动态驻留 + 底层 #root 真实渲染探测 + 丝滑退场」机制：
 * 1. 动画正常播放完阶段 1（阿罗娜光环 0%->100% -> 粉红爱心 Complete!）并进入阶段 2（夏莱徽标 + 双环旋转 + 故障副标题）；
 * 2. 若此时网络较慢、底层 Antigravity 的 #root React 界面尚未挂载完成，则画面一直保持在阶段 2（双圆环持续旋转、背景粉蓝三角持续漂浮、副标题持续闪烁乱码），绝不提前黑屏或退出；
 * 3. 一旦探测到底层 #root 真正挂载渲染完毕（且阶段 2 已满 900ms 最低展示时间），立即通知动画执行 500ms blackout 与 320ms 淡出卸载。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} foregroundColor 前景色
 * @param {string} backgroundColor 背景色
 */
function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    const view = new electron_1.WebContentsView({
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    if (typeof view.setBackgroundColor === "function") {
        try {
            view.setBackgroundColor("#00000000");
        }
        catch (_) {
            // Ignore if unsupported
        }
    }

    const html = resolveShittimHtml(foregroundColor, backgroundColor);
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}#embedded`;
    void view.webContents.loadURL(dataUrl);

    win.contentView.addChildView(view);

    const updateBounds = () => {
        if (win.isDestroyed()) {
            return;
        }
        const [width, height] = win.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    };
    updateBounds();
    win.on("resize", updateBounds);

    let mainUiRendered = false;
    let stage2Ready = false;
    let blackoutTriggered = false;
    let fadeOutStarted = false;
    let overlayRemoved = false;

    /**
     * 最终从主窗口卸载遮罩视图并清理监听器
     */
    const removeOverlayCleanly = () => {
        if (overlayRemoved) {
            return;
        }
        overlayRemoved = true;
        clearTimeout(safetyTimer);
        try {
            if (!win.isDestroyed()) {
                win.off("resize", updateBounds);
                win.contentView.removeChildView(view);
            }
        }
        catch (_) {
            // Ignore if window was closed rapidly
        }
    };

    /**
     * 紧急跳过或完成 blackout 后的淡出卸载（340ms）
     */
    const triggerImmediateFadeOut = () => {
        if (fadeOutStarted || overlayRemoved) {
            return;
        }
        fadeOutStarted = true;
        try {
            if (!view.webContents.isDestroyed()) {
                void view.webContents
                    .executeJavaScript("window.__shittimStartFadeOut && window.__shittimStartFadeOut();")
                    .catch(() => {
                        removeOverlayCleanly();
                    });
                setTimeout(removeOverlayCleanly, 340);
                return;
            }
        }
        catch (_) {
            // Fall through
        }
        removeOverlayCleanly();
    };

    /**
     * 当「阶段 2 已展示满 900ms」与「底层 #root React 界面已真实挂载」同时满足时，
     * 通知动画解除阶段 2 驻留，进入最后的 500ms blackout + 320ms 淡出
     */
    const checkReadyToProceedBlackout = () => {
        if (!mainUiRendered || !stage2Ready || blackoutTriggered || overlayRemoved) {
            return;
        }
        blackoutTriggered = true;
        try {
            if (!view.webContents.isDestroyed()) {
                void view.webContents
                    .executeJavaScript("window.__shittimProceedToBlackout && window.__shittimProceedToBlackout();")
                    .catch(() => {
                        triggerImmediateFadeOut();
                    });
                // 兜底：500ms blackout + 340ms fadeout = 840ms，最多 1000ms 后确保移除
                setTimeout(removeOverlayCleanly, 1000);
                return;
            }
        }
        catch (_) {
            // Fall through
        }
        triggerImmediateFadeOut();
    };

    // 监听渲染层通过 document.title 发来的状态信号
    view.webContents.on("page-title-updated", (_event, title) => {
        if (title === "SHITTIM_FORCE_SKIP") {
            // 用户按 Esc 主动跳过：立即淡出
            triggerImmediateFadeOut();
        }
        else if (title === "SHITTIM_STAGE2_READY") {
            // 动画已到达第二阶段（夏莱徽标+双环旋转+乱码字幕）并展示了 900ms
            stage2Ready = true;
            checkReadyToProceedBlackout();
        }
        else if (title === "SHITTIM_FADEOUT_COMPLETE") {
            removeOverlayCleanly();
        }
    });

    // 启动底层 #root 真实 React 树挂载探测
    void waitForMainAppRootRendered(win).then(() => {
        mainUiRendered = true;
        checkReadyToProceedBlackout();
    });

    // 极端断网安全兜底放宽至 60 秒（期间用户随时可按 Esc 手动跳过）
    const safetyTimer = setTimeout(() => {
        triggerImmediateFadeOut();
    }, 60000);
}
