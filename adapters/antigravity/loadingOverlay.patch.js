"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initShittimRuntime = initShittimRuntime;
exports.attachLoadingOverlay = attachLoadingOverlay;
exports.getSessionWindowIcon = getSessionWindowIcon;
exports.getSessionWindowIconPath = getSessionWindowIconPath;
exports.getSessionTrayIcon = getSessionTrayIcon;
exports.getLocalizedAppDisplayName = getLocalizedAppDisplayName;
exports.applyRandomTaskbarIcon = applyRandomTaskbarIcon;
exports.healPollutedStartMenuShortcut = healPollutedStartMenuShortcut;

const electron_1 = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

let shittimCore = null;
try {
    shittimCore = require("./shittim-core");
}
catch (_) {
    try {
        shittimCore = require("../../core/theme/shittim-core");
    }
    catch (_) {
        shittimCore = null;
    }
}

const safeInlineJson = (shittimCore && shittimCore.safeInlineJson) || ((val) => JSON.stringify(val)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029"));

const mergeTitleBarOverlayOptions = (shittimCore && shittimCore.mergeTitleBarOverlayOptions) || ((prev, next) => ({
    ...(prev && typeof prev === "object" ? prev : {}),
    ...(next && typeof next === "object" ? next : {}),
}));

const extractConsoleMessageText = (shittimCore && shittimCore.extractConsoleMessageText) || ((...args) => {
    const first = args[0];
    if (first && typeof first === "object" && typeof first.message === "string") {
        return first.message;
    }
    if (typeof args[2] === "string") {
        return args[2];
    }
    return "";
});

/**
 * 推导默认运行时目录与素材目录：
 * - 生产插件布局（runtime/loadingOverlay.js）：同级存在 shittim-chest.html 与 assets/
 * - 仓库开发布局（adapters/antigravity/loadingOverlay.patch.js）：core/startup/shittim-chest.html 与 core/assets/
 */
function resolveDefaultRuntimePaths() {
    const prodHtml = path.join(__dirname, "shittim-chest.html");
    const prodAssets = path.join(__dirname, "assets");
    if (fs.existsSync(prodAssets)) {
        return {
            runtimeDir: __dirname,
            htmlPath: prodHtml,
            assetsDir: prodAssets,
        };
    }
    return {
        runtimeDir: __dirname,
        htmlPath: path.resolve(__dirname, "..", "..", "core", "startup", "shittim-chest.html"),
        assetsDir: path.resolve(__dirname, "..", "..", "core", "assets"),
    };
}

const defaultPaths = resolveDefaultRuntimePaths();

/**
 * 运行时上下文：由 ASAR 引导垫片（loader-shim.js）在确认插件已启用后通过 initShittimRuntime 注入。
 */
const runtimeContext = {
    pluginRoot: "",
    runtimeDir: defaultPaths.runtimeDir,
    htmlPath: defaultPaths.htmlPath,
    assetsDir: defaultPaths.assetsDir,
    isDevMode: false,
    devRepoRoot: "",
    loaderVersion: 1,
    version: "1.8.3",
    hostBridge: null,
};

/**
 * Antigravity 原生进程 AUMID（与安装包快捷方式一致）。
 * Electron 44 的 windows_toast_activator.cc 在触发通知时会将进程级 AUMID 同步写入开始菜单 Antigravity.lnk；
 * 因此进程级必须始终保持原版 AUMID，绝不能传入什亭窗口级 AUMID，避免开始菜单彩虹 A 快捷方式劫持任务栏。
 */
const OFFICIAL_PROCESS_APP_USER_MODEL_ID = "com.google.antigravity";

/** 进程级 AUMID 解耦幂等标记 */
let processAumidDecoupled = false;

/** 开始菜单受污染快捷方式洗白幂等标记 */
let pollutedStartMenuShortcutHealed = false;

/** 记录所有已挂载的窗口同步回调，修改设置后可实时广播至所有打开的窗口 */
const activeWindowControllers = new Set();

/** 记录所有已打开的 Ctrl+Shift+A 悬浮面板同步回调（外部 Sidecar 改配置时联动刷新） */
const activePanelSyncers = new Set();

/** 最近一次已广播的配置序列化指纹，防止外部 fs.watch 产生重复广播 */
let lastBroadcastConfigJson = "";

/** 外部配置文件监听器幂等标志与实际健康状态 */
let configWatcherStarted = false;
let configWatcherHealthy = false;

/** 缓存已解析的背景图 Data URL，避免重复读取大文件 */
let cachedBgDataUrls = null;

/** 缓存已解析的 Arona / Plana 头像 Data URL */
let cachedAvatarDataUrls = null;

/** 缓存已解析的夏莱徽标 / 光环 Data URL */
let cachedDecorDataUrls = null;

/** 缓存已读取的光标特效精简运行时源码（避免每次同步配置重复读盘） */
let cachedCursorFxRuntimeScript = null;

/** 当前进程会话级随机任务栏与托盘图标信息（同一次启动内多窗口保持一致） */
let cachedSessionTaskbarIconInfo = undefined;

/** 缓存已解析的本地化软件显示名（仅在 app ready 后固化，避免过早读取空 locale） */
let cachedLocalizedAppDisplayName = "";

/**
 * 解析外置素材文件的绝对路径
 * @param {string} fileName
 * @returns {string}
 */
function resolveAssetPath(fileName) {
    if (!fileName) return "";
    const baseDir = runtimeContext.assetsDir || defaultPaths.assetsDir;
    return path.join(baseDir, fileName);
}

/**
 * 由 loader-shim.js 调用：注入外置插件上下文并按需触发早期 Win32 AppUserModelID 绑定
 * @param {object} ctx
 */
function initShittimRuntime(ctx) {
    if (ctx && typeof ctx === "object") {
        const prevAssetsDir = runtimeContext.assetsDir;
        if (typeof ctx.pluginRoot === "string") runtimeContext.pluginRoot = ctx.pluginRoot;
        if (typeof ctx.runtimeDir === "string" && ctx.runtimeDir) runtimeContext.runtimeDir = ctx.runtimeDir;
        if (typeof ctx.htmlPath === "string" && ctx.htmlPath) runtimeContext.htmlPath = ctx.htmlPath;
        if (typeof ctx.assetsDir === "string" && ctx.assetsDir) runtimeContext.assetsDir = ctx.assetsDir;
        if (typeof ctx.isDevMode === "boolean") runtimeContext.isDevMode = ctx.isDevMode;
        if (typeof ctx.devRepoRoot === "string") runtimeContext.devRepoRoot = ctx.devRepoRoot;
        if (typeof ctx.loaderVersion === "number") runtimeContext.loaderVersion = ctx.loaderVersion;
        if (typeof ctx.version === "string" && ctx.version) runtimeContext.version = ctx.version;
        if (ctx.hostBridge && typeof ctx.hostBridge === "object") runtimeContext.hostBridge = ctx.hostBridge;

        // 若运行期素材目录发生切换，清空 Data URL 缓存以确保读取最新目录
        if (prevAssetsDir !== runtimeContext.assetsDir) {
            cachedBgDataUrls = null;
            cachedAvatarDataUrls = null;
            cachedDecorDataUrls = null;
        }
        cachedCursorFxRuntimeScript = null;
    }

    // 仅在确认插件启用且完成 initShittimRuntime 后解耦进程级 AUMID、洗白受污染快捷方式并初始化窗口级 v5 图标信息
    if (process.platform === "win32") {
        try {
            ensureProcessAumidDecoupled();
            resolveSessionTaskbarIconInfo();
        }
        catch (_) {
            // Ignore non-Electron or standalone syntax checks
        }
    }
}

const DEFAULT_CONFIG = {
    bootEnabled: true,
    shortcut: "Ctrl+Shift+A",
    shortcutVersion: 2,
    backgroundMode: "auto", // "auto" | "day" | "night" | "off"
    backgroundOpacity: 0.60,
    uiPanelOpacity: 0.88,
    glassLevel: "standard", // "standard" | "lite"
    showGeminiAvatar: true,
    showComposerDoodles: true,
    showThemeDecorations: true,
    sidebarAnimation: "smart", // "off" | "lite" | "smart" | "full" | "unleashed"
    cursorFxEnabled: true,
    cursorFxClickEnabled: true,
    cursorFxTrailEnabled: true,
    cursorFxTrailAlways: false,
    cursorFxColorMode: "auto", // "auto" | "arona" | "plana" | "custom"
    cursorFxCustomColor: "#4ca7ff",
    cursorFxScale: 1.0,
    cursorFxOpacity: 0.90,
};

/**
 * 读取任务栏图标二进制数据
 * @param {string} fileName
 */
function loadTaskbarIconBuffer(fileName) {
    const filePath = resolveAssetPath(fileName);
    if (filePath && fs.existsSync(filePath)) {
        try {
            return fs.readFileSync(filePath);
        }
        catch (_) {
            // Ignore read failure
        }
    }
    return null;
}

/**
 * 将 NativeImage 转为标准 Windows 32bpp 透明 DIB/BMP 帧（BITMAPINFOHEADER + 底向上 BGRA + 1bpp AND 掩码）
 * 供 16~128px 任务栏/壳层图标使用，确保 Win10 Explorer 与 RelaunchIconResource 100% 兼容。
 * @param {import('electron').NativeImage} img
 * @param {number} w
 * @param {number} h
 * @returns {Buffer | null}
 */
function buildDibFrameFromNativeImage(img, w, h) {
    try {
        if (!img || typeof img.toBitmap !== "function") {
            return null;
        }
        const bmp = img.toBitmap();
        if (!Buffer.isBuffer(bmp) || bmp.length !== w * h * 4) {
            return null;
        }
        const headerSize = 40;
        const xorSize = w * h * 4;
        const andRowBytes = Math.ceil(w / 32) * 4;
        const andSize = andRowBytes * h;
        const out = Buffer.alloc(headerSize + xorSize + andSize);

        out.writeUInt32LE(headerSize, 0); // biSize
        out.writeInt32LE(w, 4); // biWidth
        out.writeInt32LE(h * 2, 8); // biHeight = XOR + AND
        out.writeUInt16LE(1, 12); // biPlanes
        out.writeUInt16LE(32, 14); // biBitCount
        out.writeUInt32LE(0, 16); // biCompression = BI_RGB
        out.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

        for (let y = 0; y < h; y += 1) {
            const srcY = h - 1 - y;
            for (let x = 0; x < w; x += 1) {
                const srcOff = (srcY * w + x) * 4;
                const dstOff = headerSize + (y * w + x) * 4;
                let b = bmp[srcOff];
                let g = bmp[srcOff + 1];
                let r = bmp[srcOff + 2];
                const a = bmp[srcOff + 3];
                if (a > 0 && a < 255) {
                    b = Math.min(255, Math.round((b * 255) / a));
                    g = Math.min(255, Math.round((g * 255) / a));
                    r = Math.min(255, Math.round((r * 255) / a));
                }
                out[dstOff] = b;
                out[dstOff + 1] = g;
                out[dstOff + 2] = r;
                out[dstOff + 3] = a;
                if (a === 0) {
                    const andOff = headerSize + xorSize + y * andRowBytes + (x >> 3);
                    out[andOff] |= 0x80 >> (x & 7);
                }
            }
        }
        return out;
    }
    catch (_) {
        return null;
    }
}

/**
 * 将多个分辨率的 DIB/PNG 帧封装为标准 Windows 多帧 .ico Buffer（16~128px DIB + 256px PNG）
 * @param {Array<Buffer | { w: number, h: number, buf: Buffer, isDib?: boolean }>} frameItems
 * @returns {Buffer}
 */
function buildMultiResIcoBuffer(frameItems) {
    const validEntries = [];
    for (let i = 0; i < frameItems.length; i += 1) {
        const item = frameItems[i];
        if (Buffer.isBuffer(item)) {
            if (item.length < 24) continue;
            if (item[0] !== 0x89 || item[1] !== 0x50 || item[2] !== 0x4e || item[3] !== 0x47) continue;
            const w = item.readUInt32BE(16);
            const h = item.readUInt32BE(20);
            if (w <= 0 || h <= 0) continue;
            validEntries.push({ w, h, buf: item });
        }
        else if (item && Buffer.isBuffer(item.buf) && item.w > 0 && item.h > 0) {
            if (item.isDib) {
                if (item.buf.length < 40) continue;
                validEntries.push({ w: item.w, h: item.h, buf: item.buf });
            }
            else {
                if (item.buf.length < 24) continue;
                if (item.buf[0] !== 0x89 || item.buf[1] !== 0x50 || item.buf[2] !== 0x4e || item.buf[3] !== 0x47) continue;
                validEntries.push({ w: item.w, h: item.h, buf: item.buf });
            }
        }
    }
    if (validEntries.length === 0) {
        return Buffer.alloc(0);
    }

    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0); // Reserved
    header.writeUInt16LE(1, 2); // Resource Type: 1 = ICON
    header.writeUInt16LE(validEntries.length, 4); // Image count

    const dirBuffers = [];
    let dataOffset = 6 + validEntries.length * 16;
    for (let i = 0; i < validEntries.length; i += 1) {
        const entry = validEntries[i];
        const dir = Buffer.alloc(16);
        dir.writeUInt8(entry.w >= 256 ? 0 : entry.w & 0xff, 0);
        dir.writeUInt8(entry.h >= 256 ? 0 : entry.h & 0xff, 1);
        dir.writeUInt8(0, 2); // ColorCount
        dir.writeUInt8(0, 3); // Reserved
        dir.writeUInt16LE(1, 4); // Planes
        dir.writeUInt16LE(32, 6); // BitCount (32bpp ARGB)
        dir.writeUInt32LE(entry.buf.length, 8); // BytesInRes
        dir.writeUInt32LE(dataOffset, 12); // ImageOffset
        dirBuffers.push(dir);
        dataOffset += entry.buf.length;
    }

    return Buffer.concat([header, ...dirBuffers, ...validEntries.map((e) => e.buf)]);
}

/**
 * 校验磁盘多帧 ICO 文件前 6 字节头（00 00 01 00 06 00）与精确字节长度
 * @param {string} icoPath
 * @param {number} expectedByteLen
 * @returns {boolean}
 */
function isCachedSixFrameIcoValid(icoPath, expectedByteLen) {
    if (!Number.isInteger(expectedByteLen) || expectedByteLen < 1024) {
        return false;
    }
    let fd = -1;
    try {
        const st = fs.statSync(icoPath);
        if (st.size !== expectedByteLen) {
            return false;
        }
        const head = Buffer.allocUnsafe(6);
        fd = fs.openSync(icoPath, "r");
        const bytesRead = fs.readSync(fd, head, 0, 6, 0);
        return bytesRead === 6
            && head[0] === 0x00 && head[1] === 0x00
            && head[2] === 0x01 && head[3] === 0x00
            && head[4] === 0x06 && head[5] === 0x00;
    }
    catch (_) {
        return false;
    }
    finally {
        if (fd !== -1) {
            try {
                fs.closeSync(fd);
            }
            catch (_) {
                // Ignore close error
            }
        }
    }
}

/**
 * 为指定 PNG Buffer 生成 Win10 混合多帧 .ico（16~128px DIB + 256px PNG）并落盘
 * 热启动时通过内容 SHA-256 + 目标长度签名与 6 字节 ICO 头校验直接复用磁盘缓存
 * @param {string} fileName
 * @param {Buffer} sourcePngBuf
 * @param {{ baseImg?: import('electron').NativeImage | null, onResized32?: (img: import('electron').NativeImage) => void }} [options]
 * @returns {string}
 */
function ensureIcoFileOnDisk(fileName, sourcePngBuf, options) {
    try {
        let baseDir = os.tmpdir();
        try {
            if (electron_1.app && typeof electron_1.app.getPath === "function") {
                baseDir = electron_1.app.getPath("userData") || baseDir;
            }
        }
        catch (_) {
            // Fallback to tmpdir
        }
        const iconDir = path.join(baseDir, "shittim-icons");
        const icoPath = path.join(iconDir, fileName);
        const sigPath = `${icoPath}.sig`;
        const srcHash = crypto.createHash("sha256").update(sourcePngBuf).digest("hex");
        const sigPrefix = `${srcHash}:v5-dib6:`;

        try {
            const existingSig = fs.readFileSync(sigPath, "utf8").trim();
            if (existingSig.startsWith(sigPrefix)) {
                const expectedLen = Number(existingSig.slice(sigPrefix.length));
                if (isCachedSixFrameIcoValid(icoPath, expectedLen)) {
                    return icoPath;
                }
            }
        }
        catch (_) {
            // Signature missing or unreadable; rebuild below
        }

        const reusedBaseImg = options && options.baseImg ? options.baseImg : null;
        const baseImg = reusedBaseImg
            || (electron_1.nativeImage && typeof electron_1.nativeImage.createFromBuffer === "function"
                ? electron_1.nativeImage.createFromBuffer(sourcePngBuf)
                : null);
        const targetSizes = [16, 32, 48, 64, 128, 256];
        const icoFrames = [];

        if (baseImg && typeof baseImg.isEmpty === "function" && !baseImg.isEmpty() && typeof baseImg.resize === "function") {
            for (let i = 0; i < targetSizes.length; i += 1) {
                const sz = targetSizes[i];
                try {
                    const resized = baseImg.resize({ width: sz, height: sz, quality: "best" });
                    if (resized && !resized.isEmpty()) {
                        if (sz === 32 && options && typeof options.onResized32 === "function") {
                            options.onResized32(resized);
                        }
                        // 256px 用 PNG 压缩，16~128px 优先用标准 32bpp DIB 以兼容 Win10 任务栏与壳层提取
                        if (sz < 256) {
                            const dib = buildDibFrameFromNativeImage(resized, sz, sz);
                            if (dib) {
                                icoFrames.push({ w: sz, h: sz, buf: dib, isDib: true });
                                continue;
                            }
                        }
                        const png = resized.toPNG();
                        if (Buffer.isBuffer(png) && png.length >= 24) {
                            icoFrames.push({ w: sz, h: sz, buf: png, isDib: false });
                        }
                    }
                }
                catch (_) {
                    // Skip failed size and keep other resolutions
                }
            }
        }
        if (icoFrames.length === 0) {
            icoFrames.push(sourcePngBuf);
        }

        const icoBuf = buildMultiResIcoBuffer(icoFrames);
        if (!icoBuf || icoBuf.length === 0) {
            return "";
        }

        fs.mkdirSync(iconDir, { recursive: true });
        let needWrite = true;
        if (fs.existsSync(icoPath)) {
            try {
                const existingBuf = fs.readFileSync(icoPath);
                if (existingBuf.equals(icoBuf)) {
                    needWrite = false;
                }
            }
            catch (_) {
                needWrite = true;
            }
        }
        if (needWrite) {
            const tmpPath = `${icoPath}.tmp.${process.pid}`;
            try {
                fs.writeFileSync(tmpPath, icoBuf);
                fs.renameSync(tmpPath, icoPath);
            }
            catch (writeErr) {
                try {
                    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
                }
                catch (_) {
                    // Ignore cleanup failure
                }
                throw writeErr;
            }
        }
        if (icoFrames.length === targetSizes.length && icoBuf.length >= 1024) {
            try {
                fs.writeFileSync(sigPath, `${sigPrefix}${icoBuf.length}`, "utf8");
            }
            catch (_) {
                // Signature write failure must not block startup
            }
        }
        return icoPath;
    }
    catch (_) {
        return "";
    }
}

/**
 * 判断快捷方式中记录的 AppUserModelID 是否为旧版什亭之匣写入的污染值
 * @param {unknown} appId
 * @returns {boolean}
 */
function isPollutedShittimAppUserModelId(appId) {
    return typeof appId === "string"
        && /^(?:Google\.Antigravity\.Shittim|com\.google\.antigravity\.shittim)\./i.test(appId.trim());
}

/**
 * 清理旧版因进程级 AUMID 与窗口级共用导致被 Electron ToastActivator 自动改写的开始菜单快捷方式：
 * 仅当检测到目标 .lnk 的 appUserModelId 确实为什亭旧版 ID 时，才通过 read-merge-write 还原为官方 com.google.antigravity，
 * 保留原有的 target、cwd、args、description、icon 与 toastActivatorClsid，绝不触碰未被污染的快捷方式。
 * @returns {boolean} 是否实际执行了洗白写入
 */
function healPollutedStartMenuShortcut() {
    if (process.platform !== "win32" || pollutedStartMenuShortcutHealed) {
        return false;
    }
    const shellApi = electron_1 && electron_1.shell;
    if (!shellApi
        || typeof shellApi.readShortcutLink !== "function"
        || typeof shellApi.writeShortcutLink !== "function") {
        return false;
    }
    pollutedStartMenuShortcutHealed = true;

    let appDataDir = typeof process.env.APPDATA === "string" ? process.env.APPDATA.trim() : "";
    if (!appDataDir) {
        try {
            if (electron_1.app && typeof electron_1.app.getPath === "function") {
                appDataDir = electron_1.app.getPath("appData") || "";
            }
        }
        catch (_) {
            appDataDir = "";
        }
    }
    if (!appDataDir) {
        appDataDir = path.join(os.homedir(), "AppData", "Roaming");
    }

    const candidates = [
        path.join(appDataDir, "Microsoft", "Windows", "Start Menu", "Programs", "Antigravity.lnk"),
        path.join(appDataDir, "Microsoft", "Windows", "Start Menu", "Programs", "Antigravity", "Antigravity.lnk"),
    ];

    let healedAny = false;
    for (let i = 0; i < candidates.length; i += 1) {
        const lnkPath = candidates[i];
        if (!fs.existsSync(lnkPath)) continue;
        try {
            const existing = shellApi.readShortcutLink(lnkPath);
            if (!existing || !isPollutedShittimAppUserModelId(existing.appUserModelId)) {
                continue;
            }
            const updateDetails = {
                target: existing.target || process.execPath,
                appUserModelId: OFFICIAL_PROCESS_APP_USER_MODEL_ID,
            };
            if (typeof existing.cwd === "string" && existing.cwd) {
                updateDetails.cwd = existing.cwd;
            }
            if (typeof existing.args === "string") {
                updateDetails.args = existing.args;
            }
            if (typeof existing.description === "string") {
                updateDetails.description = existing.description;
            }
            if (typeof existing.icon === "string" && existing.icon.trim()) {
                updateDetails.icon = existing.icon;
                if (typeof existing.iconIndex === "number") {
                    updateDetails.iconIndex = existing.iconIndex;
                }
            }
            if (typeof existing.toastActivatorClsid === "string" && existing.toastActivatorClsid) {
                updateDetails.toastActivatorClsid = existing.toastActivatorClsid;
            }
            if (shellApi.writeShortcutLink(lnkPath, "update", updateDetails)) {
                healedAny = true;
            }
        }
        catch (_) {
            // Ignore shortcut read/write errors so startup is never blocked
        }
    }
    return healedAny;
}

/**
 * 将进程级 AUMID 固定解耦为官方 com.google.antigravity，并洗白旧版污染的开始菜单快捷方式。
 * 这样即使后续任意模块触发 Windows Toast 通知，Electron 也只会把原版 ID 写入 .lnk，永不劫持窗口级 v5 图标。
 */
function ensureProcessAumidDecoupled() {
    if (process.platform !== "win32") return;
    if (!processAumidDecoupled && electron_1 && electron_1.app && typeof electron_1.app.setAppUserModelId === "function") {
        try {
            electron_1.app.setAppUserModelId(OFFICIAL_PROCESS_APP_USER_MODEL_ID);
            processAumidDecoupled = true;
        }
        catch (_) {
            // Ignore AppUserModelId override failures
        }
    }
    healPollutedStartMenuShortcut();
}

/**
 * 在主进程每次启动时 50/50 随机择一初始化窗口与托盘图标信息（并生成 Win10 混合多帧 .ico 与原生 NativeImage）
 */
function resolveSessionTaskbarIconInfo() {
    if (cachedSessionTaskbarIconInfo !== undefined) {
        return cachedSessionTaskbarIconInfo;
    }
    ensureProcessAumidDecoupled();
    const candidates = [
        {
            idx: 0,
            fileName: "WorldRaid_Icon_Siddim_01.png",
            icoName: "siddim_01_v5.ico",
            appId: "Google.Antigravity.Shittim.Siddim01.v5",
        },
        {
            idx: 1,
            fileName: "WorldRaid_Icon_Siddim_02.png",
            icoName: "siddim_02_v5.ico",
            appId: "Google.Antigravity.Shittim.Siddim02.v5",
        },
    ];
    const firstIdx = Math.random() < 0.5 ? 0 : 1;
    const ordered = [candidates[firstIdx], candidates[1 - firstIdx]];

    for (let i = 0; i < ordered.length; i += 1) {
        const item = ordered[i];
        const buf = loadTaskbarIconBuffer(item.fileName);
        if (!buf || buf.length === 0) continue;
        try {
            if (!electron_1.nativeImage || typeof electron_1.nativeImage.createFromBuffer !== "function") {
                continue;
            }
            const baseImg = electron_1.nativeImage.createFromBuffer(buf);
            if (!baseImg || typeof baseImg.isEmpty !== "function" || baseImg.isEmpty()) {
                continue;
            }
            let reusedTrayImg = null;
            const icoPath = ensureIcoFileOnDisk(item.icoName, buf, {
                baseImg,
                onResized32(img32) {
                    reusedTrayImg = img32;
                },
            });

            let iconImg = null;
            if (icoPath && typeof electron_1.nativeImage.createFromPath === "function") {
                try {
                    const fromIco = electron_1.nativeImage.createFromPath(icoPath);
                    if (fromIco && typeof fromIco.isEmpty === "function" && !fromIco.isEmpty()) {
                        iconImg = fromIco;
                    }
                }
                catch (_) {
                    iconImg = null;
                }
            }
            if (!iconImg) {
                iconImg = baseImg;
            }

            let trayImg = reusedTrayImg || baseImg;
            if (!reusedTrayImg && typeof baseImg.resize === "function") {
                try {
                    const resizedTray = baseImg.resize({ width: 32, height: 32, quality: "best" });
                    if (resizedTray && !resizedTray.isEmpty()) {
                        trayImg = resizedTray;
                    }
                }
                catch (_) {
                    trayImg = baseImg;
                }
            }

            ensureProcessAumidDecoupled();

            cachedSessionTaskbarIconInfo = {
                idx: item.idx,
                appId: item.appId,
                icoPath,
                iconImg,
                trayImg,
            };
            return cachedSessionTaskbarIconInfo;
        }
        catch (_) {
            // Try next candidate
        }
    }

    cachedSessionTaskbarIconInfo = null;
    return null;
}

/**
 * 供 dist/utils.js 在创建 BaseWindow 时直接传入多分辨率 .ico 路径（win32）或 NativeImage
 * @returns {import('electron').NativeImage | string}
 */
function getSessionWindowIcon() {
    const info = resolveSessionTaskbarIconInfo();
    if (!info) return "";
    if (process.platform === "win32" && info.icoPath) {
        return info.icoPath;
    }
    return info.iconImg || info.icoPath || "";
}

/**
 * 供 dist/utils.js 在创建 BaseWindow 时读取本次会话随机多分辨率 .ico 路径
 * @returns {string}
 */
function getSessionWindowIconPath() {
    const info = resolveSessionTaskbarIconInfo();
    return info && info.icoPath ? info.icoPath : "";
}

/**
 * 供 dist/tray.js 创建系统托盘时同步获取本次会话随机蓝匣/紫匣图标
 */
function getSessionTrayIcon() {
    const info = resolveSessionTaskbarIconInfo();
    return info && info.trayImg ? info.trayImg : null;
}

/**
 * 解析面向 Windows 壳层的本地化软件显示名称（中文系统显示「什亭之匣」，其余语言显示「Shittim Chest」）。
 * 注意：仅用于窗口标题、任务栏属性与系统托盘提示，绝不修改 app.setName()，以免影响 userData 路径与协议注册。
 * @returns {string}
 */
function normalizeUiLocale(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s.startsWith("zh")) return "zh";
    if (s.startsWith("ja")) return "ja";
    return "en";
}

function detectHostUiLocale() {
    const isAppReady = !electron_1.app
        || typeof electron_1.app.isReady !== "function"
        || electron_1.app.isReady();
    let detectedLocale = "";
    // 严格跟随操作系统显示语言（不读取 Antigravity 内部 agy.locale 或应用包语言）
    try {
        if (electron_1.app && typeof electron_1.app.getPreferredSystemLanguages === "function") {
            const preferredList = electron_1.app.getPreferredSystemLanguages();
            if (Array.isArray(preferredList)) {
                const firstValid = preferredList.find((item) => typeof item === "string" && item.trim());
                if (firstValid) detectedLocale = firstValid.trim();
            }
        }
    }
    catch (_) {}
    if (!detectedLocale && isAppReady) {
        try {
            if (electron_1.app && typeof electron_1.app.getSystemLocale === "function") {
                const sysLocale = electron_1.app.getSystemLocale();
                if (typeof sysLocale === "string" && sysLocale.trim()) detectedLocale = sysLocale.trim();
            }
        }
        catch (_) {}
    }
    if (!detectedLocale) {
        try {
            const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
            if (typeof intlLocale === "string" && intlLocale.trim()) detectedLocale = intlLocale.trim();
        }
        catch (_) {}
    }
    if (!detectedLocale) {
        detectedLocale = String(
            process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || ""
        ).trim();
    }
    return normalizeUiLocale(detectedLocale);
}

function getLocalizedAppDisplayName() {
    if (cachedLocalizedAppDisplayName) {
        return cachedLocalizedAppDisplayName;
    }

    const isAppReady = !electron_1.app
        || typeof electron_1.app.isReady !== "function"
        || electron_1.app.isReady();
    const uiLocale = detectHostUiLocale();
    const localizedName = uiLocale === "zh"
        ? "什亭之匣"
        : (uiLocale === "ja" ? "シッテムの箱" : "Shittim Chest");
    if (isAppReady) {
        cachedLocalizedAppDisplayName = localizedName;
    }
    return localizedName;
}

/**
 * 将本次启动随机选定的什亭图标、独立 AppUserModelID 与本地化名称应用到 Windows 任务栏 / 窗口
 * @param {import('electron').BaseWindow | import('electron').BrowserWindow} win
 */
function applyRandomTaskbarIcon(win) {
    if (!win || win.isDestroyed()) return;
    if (win.__shittimTaskbarIconHooked) return;
    win.__shittimTaskbarIconHooked = true;

    const info = resolveSessionTaskbarIconInfo();
    const displayName = getLocalizedAppDisplayName();
    const applyOnce = () => {
        if (!win || win.isDestroyed()) return;
        const currentDisplayName = getLocalizedAppDisplayName() || displayName;
        // 兜底同步窗口标题：即便底层 dist/utils.js 标题补丁因结构变更被跳过，仍可修正初始或带后缀的标题
        try {
            if (typeof win.getTitle === "function" && typeof win.setTitle === "function") {
                const curTitle = String(win.getTitle() || "");
                const rawAppName = (electron_1.app && typeof electron_1.app.getName === "function" ? electron_1.app.getName() : "Antigravity") || "Antigravity";
                if (!curTitle || curTitle === rawAppName) {
                    win.setTitle(currentDisplayName);
                }
                else if (curTitle.startsWith(`${rawAppName} (`)) {
                    win.setTitle(`${currentDisplayName}${curTitle.slice(rawAppName.length)}`);
                }
            }
        }
        catch (_) {
            // Ignore unsupported window title overrides
        }
        if (!info) return;
        try {
            if (process.platform === "win32" && typeof win.setAppDetails === "function" && info.icoPath) {
                win.setAppDetails({
                    appId: info.appId,
                    appIconPath: info.icoPath,
                    appIconIndex: 0,
                    relaunchCommand: `"${process.execPath}"`,
                    relaunchDisplayName: currentDisplayName,
                });
            }
        }
        catch (_) {
            // Ignore unsupported setAppDetails call
        }
        try {
            if (typeof win.setIcon === "function") {
                // Windows 下优先使用磁盘多帧 DIB+PNG .ico 路径，确保 ICON_SMALL(16) 与 ICON_BIG(32/48) 同时就绪
                const iconCandidates = process.platform === "win32"
                    ? [info.icoPath, info.iconImg]
                    : [info.iconImg, info.icoPath];
                for (let i = 0; i < iconCandidates.length; i += 1) {
                    const candidate = iconCandidates[i];
                    if (!candidate) continue;
                    try {
                        win.setIcon(candidate);
                        break;
                    }
                    catch (_) {
                        // Try next icon representation
                    }
                }
            }
            if (process.platform === "darwin" && info.iconImg && electron_1.app && electron_1.app.dock && typeof electron_1.app.dock.setIcon === "function") {
                electron_1.app.dock.setIcon(info.iconImg);
            }
        }
        catch (_) {
            // Ignore unsupported window icon overrides
        }
    };
    applyOnce();
    if (typeof win.once === "function") {
        win.once("ready-to-show", applyOnce);
        win.once("show", applyOnce);
    }
    setTimeout(applyOnce, 600);
}

/**
 * 获取持久化配置文件路径（%APPDATA%/Antigravity/shittim-config.json）
 * @returns {string}
 */
function getConfigFilePath() {
    try {
        if (electron_1.app && typeof electron_1.app.getPath === "function") {
            return path.join(electron_1.app.getPath("userData"), "shittim-config.json");
        }
    }
    catch (_) {
        // Fallback below
    }
    return path.join(os.homedir(), ".shittim-config.json");
}

/**
 * 规范化并校验配置对象
 * @param {object} raw
 */
function normalizeConfig(raw) {
    const incoming = raw && typeof raw === "object" ? raw : {};
    const cfg = { ...DEFAULT_CONFIG, ...incoming };
    cfg.bootEnabled = typeof cfg.bootEnabled === "boolean" ? cfg.bootEnabled : DEFAULT_CONFIG.bootEnabled;

    // 从旧版 Ctrl+Alt+A 自动迁移至新版默认 Ctrl+Shift+A
    if (!incoming.shortcutVersion && cfg.shortcut === "Ctrl+Alt+A") {
        cfg.shortcut = DEFAULT_CONFIG.shortcut;
    }
    cfg.shortcutVersion = 2;
    cfg.shortcut = typeof cfg.shortcut === "string" && cfg.shortcut.trim() ? cfg.shortcut.trim() : DEFAULT_CONFIG.shortcut;

    if (!["auto", "day", "night", "off"].includes(cfg.backgroundMode)) {
        cfg.backgroundMode = DEFAULT_CONFIG.backgroundMode;
    }
    const bgOpacityNum = Number(cfg.backgroundOpacity);
    cfg.backgroundOpacity = Number.isFinite(bgOpacityNum)
        ? Math.max(0.05, Math.min(1.0, Math.round(bgOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.backgroundOpacity;

    const uiOpacityNum = Number(cfg.uiPanelOpacity);
    cfg.uiPanelOpacity = Number.isFinite(uiOpacityNum)
        ? Math.max(0.0, Math.min(1.0, Math.round(uiOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.uiPanelOpacity;

    cfg.glassLevel = ["standard", "lite"].includes(cfg.glassLevel) ? cfg.glassLevel : DEFAULT_CONFIG.glassLevel;
    cfg.showGeminiAvatar = typeof cfg.showGeminiAvatar === "boolean" ? cfg.showGeminiAvatar : DEFAULT_CONFIG.showGeminiAvatar;
    cfg.showComposerDoodles = typeof cfg.showComposerDoodles === "boolean" ? cfg.showComposerDoodles : DEFAULT_CONFIG.showComposerDoodles;
    cfg.showThemeDecorations = typeof cfg.showThemeDecorations === "boolean" ? cfg.showThemeDecorations : DEFAULT_CONFIG.showThemeDecorations;
    cfg.sidebarAnimation = ["off", "lite", "smart", "full", "unleashed"].includes(cfg.sidebarAnimation)
        ? cfg.sidebarAnimation
        : DEFAULT_CONFIG.sidebarAnimation;

    cfg.cursorFxEnabled = typeof cfg.cursorFxEnabled === "boolean"
        ? cfg.cursorFxEnabled
        : DEFAULT_CONFIG.cursorFxEnabled;
    cfg.cursorFxClickEnabled = typeof cfg.cursorFxClickEnabled === "boolean"
        ? cfg.cursorFxClickEnabled
        : DEFAULT_CONFIG.cursorFxClickEnabled;
    cfg.cursorFxTrailEnabled = typeof cfg.cursorFxTrailEnabled === "boolean"
        ? cfg.cursorFxTrailEnabled
        : DEFAULT_CONFIG.cursorFxTrailEnabled;
    cfg.cursorFxTrailAlways = typeof cfg.cursorFxTrailAlways === "boolean"
        ? cfg.cursorFxTrailAlways
        : DEFAULT_CONFIG.cursorFxTrailAlways;
    cfg.cursorFxColorMode = ["auto", "arona", "plana", "custom"].includes(cfg.cursorFxColorMode)
        ? cfg.cursorFxColorMode
        : DEFAULT_CONFIG.cursorFxColorMode;
    cfg.cursorFxCustomColor = typeof cfg.cursorFxCustomColor === "string" && /^#[0-9a-fA-F]{6}$/.test(cfg.cursorFxCustomColor.trim())
        ? cfg.cursorFxCustomColor.trim().toLowerCase()
        : DEFAULT_CONFIG.cursorFxCustomColor;
    const cursorScaleNum = Number(cfg.cursorFxScale);
    cfg.cursorFxScale = Number.isFinite(cursorScaleNum)
        ? Math.max(0.5, Math.min(1.8, Math.round(cursorScaleNum * 100) / 100))
        : DEFAULT_CONFIG.cursorFxScale;
    const cursorOpacityNum = Number(cfg.cursorFxOpacity);
    cfg.cursorFxOpacity = Number.isFinite(cursorOpacityNum)
        ? Math.max(0.2, Math.min(1.0, Math.round(cursorOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.cursorFxOpacity;

    return cfg;
}

let cachedConfig = null;
let cachedConfigMtimeMs = -1;
let pendingConfigWriteTimer = null;
let pendingConfigWriteData = null;
let pendingConfigWritePath = "";
let beforeQuitFlushBound = false;
const activeHostThemeSyncers = new Set();

function flushPendingConfigWrite() {
    if (pendingConfigWriteTimer) {
        clearTimeout(pendingConfigWriteTimer);
        pendingConfigWriteTimer = null;
    }
    if (pendingConfigWriteData === null || !pendingConfigWritePath) {
        return;
    }
    const targetPath = pendingConfigWritePath;
    const content = pendingConfigWriteData;
    pendingConfigWriteData = null;
    try {
        const dir = path.dirname(targetPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const tmpPath = `${targetPath}.tmp`;
        fs.writeFileSync(tmpPath, content, "utf-8");
        fs.renameSync(tmpPath, targetPath);
        try {
            cachedConfigMtimeMs = fs.statSync(targetPath).mtimeMs;
        }
        catch (_) {
            cachedConfigMtimeMs = -1;
        }
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to save config:", err);
    }
}

function scheduleConfigWrite(filePath, jsonText) {
    pendingConfigWritePath = filePath;
    pendingConfigWriteData = jsonText;
    if (!beforeQuitFlushBound && electron_1.app && typeof electron_1.app.on === "function") {
        beforeQuitFlushBound = true;
        electron_1.app.on("before-quit", flushPendingConfigWrite);
    }
    if (pendingConfigWriteTimer) {
        clearTimeout(pendingConfigWriteTimer);
    }
    pendingConfigWriteTimer = setTimeout(() => {
        pendingConfigWriteTimer = null;
        flushPendingConfigWrite();
    }, 150);
}

/**
 * 读取本地持久化配置（带 mtimeMs 内存缓存，避免高频热路径重复磁盘 I/O）
 */
function loadConfig() {
    try {
        if (pendingConfigWriteData !== null && cachedConfig) {
            return { ...cachedConfig };
        }
        const filePath = getConfigFilePath();
        const st = fs.statSync(filePath);
        if (cachedConfig && st.mtimeMs === cachedConfigMtimeMs) {
            return { ...cachedConfig };
        }
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        cachedConfig = normalizeConfig(parsed);
        cachedConfigMtimeMs = st.mtimeMs;
        return { ...cachedConfig };
    }
    catch (_) {
        // Ignore missing/corrupt config and use defaults
    }
    cachedConfig = { ...DEFAULT_CONFIG };
    cachedConfigMtimeMs = -1;
    return { ...cachedConfig };
}

/**
 * 广播已规范化的配置到所有打开窗口与悬浮面板（不写盘，供外部文件监听调用）
 * @param {object} nextConfig
 */
function broadcastConfigToAll(nextConfig) {
    lastBroadcastConfigJson = JSON.stringify(nextConfig);
    for (const ctrl of activeWindowControllers) {
        try {
            ctrl.applyConfig(nextConfig);
        }
        catch (_) {
            // Ignore destroyed windows
        }
    }
    for (const syncFn of activePanelSyncers) {
        try {
            syncFn(nextConfig);
        }
        catch (_) {
            // Ignore closed panel
        }
    }
}

/**
 * 解析 Antigravity ~/.gemini/config 目录与联动插件 antigravity-geminichat-avatar 状态
 */
function getGeminiConfigDir() {
    const envCfg = process.env.AG_SHITTIM_CONFIG_DIR;
    if (envCfg && envCfg.trim()) {
        return envCfg.trim();
    }
    return path.join(os.homedir(), ".gemini", "config");
}

function getCustomAvatarConfigPath() {
    const envDir = process.env.AG_GEMINICHAT_USER_DATA_DIR;
    if (envDir && envDir.trim()) {
        return path.join(envDir.trim(), "config.json");
    }
    return path.join(path.dirname(getConfigFilePath()), "geminichat-avatar", "config.json");
}

function readCustomAvatarStatus() {
    const fallback = {
        installed: false,
        pluginEnabled: false,
        enabled: false,
        downloadUrl: "https://github.com/LLYSH-HANNARI/antigravity-geminichat-avatar/releases/latest",
    };
    try {
        const cfgDir = getGeminiConfigDir();
        const pluginRoot = process.env.AG_GEMINICHAT_PLUGIN_ROOT && process.env.AG_GEMINICHAT_PLUGIN_ROOT.trim()
            ? process.env.AG_GEMINICHAT_PLUGIN_ROOT.trim()
            : path.join(cfgDir, "plugins", "antigravity-geminichat-avatar");
        const installed = fs.existsSync(path.join(pluginRoot, "plugin.json"));
        if (!installed) {
            return fallback;
        }
        let pluginEnabled = true;
        const rootCfgPath = path.join(cfgDir, "config.json");
        if (fs.existsSync(rootCfgPath)) {
            const rootCfg = JSON.parse(fs.readFileSync(rootCfgPath, "utf-8"));
            if (rootCfg?.plugins?.["antigravity-geminichat-avatar"]?.enabled === false) {
                pluginEnabled = false;
            }
        }
        let enabled = false;
        if (pluginEnabled) {
            const customCfgPath = getCustomAvatarConfigPath();
            if (fs.existsSync(customCfgPath)) {
                const parsed = JSON.parse(fs.readFileSync(customCfgPath, "utf-8"));
                enabled = parsed.enabled !== false;
            }
            else {
                enabled = true;
            }
        }
        return {
            installed,
            pluginEnabled,
            enabled,
            downloadUrl: fallback.downloadUrl,
        };
    }
    catch (_) {
        return fallback;
    }
}

function writeCustomAvatarEnabled(enabled) {
    try {
        const cfgPath = getCustomAvatarConfigPath();
        let data = {
            enabled: Boolean(enabled),
            avatarSize: 42,
            speakerName: "Gemini",
            showModelName: true,
            perModelEnabled: false,
            defaultAvatarFile: "",
            modelSettings: {},
        };
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
            if (parsed && typeof parsed === "object") {
                data = { ...data, ...parsed, enabled: Boolean(enabled) };
            }
        }
        const dir = path.dirname(cfgPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(cfgPath, JSON.stringify(data, null, 2), "utf-8");
        return true;
    }
    catch (_) {
        return false;
    }
}

/**
 * 联动插件 antigravity-shittim-quota-widget 的路径解析、状态读取与部分字段写入
 */
function getQuotaWidgetConfigPath() {
    const envDir = process.env.AG_SHITTIM_WIDGET_USER_DATA_DIR;
    if (envDir && envDir.trim()) {
        return path.join(envDir.trim(), "config.json");
    }
    return path.join(path.dirname(getConfigFilePath()), "shittim-quota-widget", "config.json");
}

function getQuotaWidgetStandaloneRoot() {
    const envDir = process.env.AG_SHITTIM_STANDALONE_ROOT;
    if (envDir && envDir.trim()) {
        return envDir.trim();
    }
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "ShittimQuotaWidget");
}

function isPidAliveFast(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (err) {
        return Boolean(err && err.code === "EPERM");
    }
}

function readQuotaWidgetStatus() {
    const fallback = {
        installed: false,
        standalone: false,
        running: false,
        appVersion: null,
        pluginEnabled: false,
        enabled: false,
        characterMode: "auto",
        displayMode: "host",
        downloadUrl: "https://github.com/LLYSH-HANNARI/antigravity-shittim-quota-widget/releases/latest",
    };
    try {
        const qwCfgPath = getQuotaWidgetConfigPath();
        const qwCfgDir = path.dirname(qwCfgPath);
        const cfgExists = fs.existsSync(qwCfgPath);
        let running = false;
        const lockPath = path.join(qwCfgDir, ".app.lock");
        if (fs.existsSync(lockPath)) {
            try {
                const rawLock = fs.readFileSync(lockPath, "utf-8");
                let pid = 0;
                try {
                    const parsedLock = JSON.parse(rawLock);
                    pid = Number(parsedLock && parsedLock.pid) || 0;
                }
                catch (_) {
                    pid = Number(String(rawLock || "").trim()) || 0;
                }
                running = isPidAliveFast(pid);
            }
            catch (_) {}
        }

        let appVersion = null;
        let standaloneStateExists = false;
        const statePath = path.join(getQuotaWidgetStandaloneRoot(), "state.json");
        if (fs.existsSync(statePath)) {
            standaloneStateExists = true;
            try {
                const st = JSON.parse(fs.readFileSync(statePath, "utf-8"));
                if (st && typeof st.version === "string" && st.version.trim()) {
                    appVersion = st.version.trim();
                }
            }
            catch (_) {}
        }

        const standaloneDetected = cfgExists || standaloneStateExists || running;
        const cfgDir = getGeminiConfigDir();
        const pluginRoot = process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT && process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT.trim()
            ? process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT.trim()
            : path.join(cfgDir, "plugins", "antigravity-shittim-quota-widget");
        const legacyPluginInstalled = fs.existsSync(path.join(pluginRoot, "plugin.json"));
        const installed = standaloneDetected || legacyPluginInstalled;
        if (!installed) {
            return fallback;
        }

        let pluginEnabled = true;
        if (!standaloneDetected && legacyPluginInstalled) {
            const rootCfgPath = path.join(cfgDir, "config.json");
            if (fs.existsSync(rootCfgPath)) {
                const rootCfg = JSON.parse(fs.readFileSync(rootCfgPath, "utf-8"));
                if (rootCfg?.plugins?.["antigravity-shittim-quota-widget"]?.enabled === false) {
                    pluginEnabled = false;
                }
            }
        }
        let enabled = false;
        let characterMode = "auto";
        let displayMode = "host";
        if (pluginEnabled) {
            if (cfgExists) {
                const parsed = JSON.parse(fs.readFileSync(qwCfgPath, "utf-8"));
                enabled = parsed.enabled !== false;
                if (["auto", "arona", "plana"].includes(parsed.characterMode)) {
                    characterMode = parsed.characterMode;
                }
                if (["host", "desktop"].includes(parsed.displayMode)) {
                    displayMode = parsed.displayMode;
                }
            }
            else {
                enabled = true;
            }
        }
        return {
            installed,
            standalone: standaloneDetected,
            running,
            appVersion,
            pluginEnabled,
            enabled,
            characterMode,
            displayMode,
            downloadUrl: fallback.downloadUrl,
        };
    }
    catch (_) {
        return fallback;
    }
}

function writeQuotaWidgetPartial(partial) {
    try {
        const cfgPath = getQuotaWidgetConfigPath();
        let data = {
            enabled: true,
            characterMode: "auto",
            displayMode: "host",
        };
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
            if (parsed && typeof parsed === "object") {
                data = { ...data, ...parsed };
            }
        }
        if (partial && typeof partial === "object") {
            if (typeof partial.enabled === "boolean") {
                data.enabled = partial.enabled;
            }
            if (["auto", "arona", "plana"].includes(partial.characterMode)) {
                data.characterMode = partial.characterMode;
            }
            if (["host", "desktop"].includes(partial.displayMode)) {
                data.displayMode = partial.displayMode;
            }
        }
        const dir = path.dirname(cfgPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(cfgPath, JSON.stringify(data, null, 2), "utf-8");
        return true;
    }
    catch (_) {
        return false;
    }
}

/**
 * 监听外部（如右侧 Overview -> Plugins Sidecar 面板）对 shittim-config.json 的修改并实时热同步
 */
function ensureExternalConfigWatcher() {
    if (configWatcherStarted) {
        return;
    }
    configWatcherStarted = true;
    configWatcherHealthy = false;
    try {
        const filePath = getConfigFilePath();
        const dir = path.dirname(filePath);
        const targetBase = path.basename(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        let debounceTimer = null;
        const watcher = fs.watch(dir, (_eventType, filename) => {
            if (filename && String(filename) !== targetBase) {
                return;
            }
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                try {
                    // 150ms 防抖写盘期间跳过外部回读，避免旧磁盘态覆盖更新中的内存配置
                    if (pendingConfigWriteData !== null) return;
                    const st = fs.statSync(filePath);
                    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
                    const normalized = normalizeConfig(parsed);
                    cachedConfig = normalized;
                    cachedConfigMtimeMs = st.mtimeMs;
                    const serialized = JSON.stringify(normalized);
                    if (serialized !== lastBroadcastConfigJson) {
                        broadcastConfigToAll(normalized);
                    }
                }
                catch (_) {
                    // Ignore missing file or partial write mid-flush
                }
            }, 16);
        });
        configWatcherHealthy = true;
        if (typeof watcher.on === "function") {
            watcher.on("error", () => {
                configWatcherHealthy = false;
            });
            watcher.on("close", () => {
                configWatcherHealthy = false;
            });
        }
        if (typeof watcher.unref === "function") {
            watcher.unref();
        }
        // 只读监听联动插件 geminichat-avatar/config.json，同步刷新主窗与悬浮面板状态（绝不反写）
        const customDir = path.dirname(getCustomAvatarConfigPath());
        if (fs.existsSync(customDir)) {
            let customTimer = null;
            const cw = fs.watch(customDir, (_ev, filename) => {
                if (filename && String(filename) !== "config.json") return;
                if (customTimer) clearTimeout(customTimer);
                customTimer = setTimeout(() => {
                    broadcastConfigToAll(loadConfig());
                }, 60);
            });
            if (typeof cw.unref === "function") {
                cw.unref();
            }
        }
        // 只读监听联动插件 shittim-quota-widget/config.json，仅刷新已打开的悬浮面板（绝不反写）
        const qwDir = path.dirname(getQuotaWidgetConfigPath());
        if (fs.existsSync(qwDir)) {
            let qwTimer = null;
            const qww = fs.watch(qwDir, (_ev, filename) => {
                if (filename && String(filename) !== "config.json") return;
                if (qwTimer) clearTimeout(qwTimer);
                qwTimer = setTimeout(() => {
                    if (activePanelSyncers.size === 0) return;
                    const curCfg = loadConfig();
                    for (const syncFn of activePanelSyncers) {
                        try {
                            syncFn(curCfg);
                        }
                        catch (_) {
                            // Ignore closed panel
                        }
                    }
                }, 60);
            });
            if (typeof qww.unref === "function") {
                qww.unref();
            }
        }
    }
    catch (_) {
        configWatcherHealthy = false;
    }
}

/**
 * 保存配置到本地文件并广播到所有已打开窗口
 * @param {object} partial
 */
function updateAndBroadcastConfig(partial) {
    const nextConfig = normalizeConfig({ ...loadConfig(), ...partial });
    cachedConfig = nextConfig;
    lastBroadcastConfigJson = JSON.stringify(nextConfig);
    scheduleConfigWrite(getConfigFilePath(), JSON.stringify(nextConfig, null, 2));

    if (partial && partial.showGeminiAvatar === true) {
        const customStatus = readCustomAvatarStatus();
        if (customStatus.installed && customStatus.pluginEnabled) {
            writeCustomAvatarEnabled(false);
        }
    }

    broadcastConfigToAll(nextConfig);
    return nextConfig;
}

/**
 * 从外置运行目录读取图片文件并转为 Data URL
 * @param {string} fileName
 * @param {string} mimeType
 */
function resolveImageDataUrl(fileName, mimeType = "image/jpeg") {
    try {
        const localPath = resolveAssetPath(fileName);
        if (localPath && fs.existsSync(localPath)) {
            const b64 = fs.readFileSync(localPath).toString("base64");
            return `data:${mimeType};base64,${b64}`;
        }
    }
    catch (_) {
        // Ignore read error
    }
    return "";
}

/**
 * 获取白天与黑夜背景图 Data URL
 */
function getBackgroundDataUrls() {
    if (!cachedBgDataUrls) {
        cachedBgDataUrls = {
            day: resolveImageDataUrl("BG_AronaRoom.jpg", "image/jpeg"),
            night: resolveImageDataUrl("BG_AronaRoom_Night.jpg", "image/jpeg"),
        };
    }
    return cachedBgDataUrls;
}

/**
 * 获取 Arona（白天）与 Plana（暗色）圆形头像 Data URL
 */
function getAvatarDataUrls() {
    if (!cachedAvatarDataUrls) {
        cachedAvatarDataUrls = {
            day: resolveImageDataUrl("A.R.O.N.A-Arona-avatar.png", "image/png"),
            night: resolveImageDataUrl("A.R.O.N.A-Plana-avatar.png", "image/png"),
        };
    }
    return cachedAvatarDataUrls;
}

/**
 * 获取夏莱徽标、光环与各主题官方装饰素材 Data URL
 */
function getDecorDataUrls() {
    if (!cachedDecorDataUrls) {
        cachedDecorDataUrls = {
            schale: resolveImageDataUrl("schale-mark.png", "image/png"),
            composerDecor: resolveImageDataUrl("Image_Attend_Event20Days_1015.png", "image/png"),
            battlePass: resolveImageDataUrl("Emblem_BG_BattlePass_1.png", "image/png"),
            battlePass2: resolveImageDataUrl("Emblem_BG_BattlePass_2.png", "image/png"),
            clueDeco: resolveImageDataUrl("Img_ClueSearch_BgComplete_Deco_857.png", "image/png"),
            schaleLogin: resolveImageDataUrl("Login_Image_SCHALE.png", "image/png"),
            gscMark: resolveImageDataUrl("联邦学生会.png", "image/png"),
            crayonSmall01: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_01.png", "image/png"),
            crayonSmall02: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_02.png", "image/png"),
            crayonSmall03: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_03.png", "image/png"),
            crayonSmall04: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_04.png", "image/png"),
            crayonCatSmile: resolveImageDataUrl("crayon-deco-cat-smile.png", "image/png"),
            crayonCatWink: resolveImageDataUrl("crayon-deco-cat-wink.png", "image/png"),
            crayonCatLove: resolveImageDataUrl("crayon-deco-cat-love.png", "image/png"),
            crayonCatSleep: resolveImageDataUrl("crayon-deco-cat-sleep.png", "image/png"),
            crayonCatHappy: resolveImageDataUrl("crayon-deco-cat-happy.png", "image/png"),
            crayonChickNotes: resolveImageDataUrl("crayon-deco-chick-notes.png", "image/png"),
            crayonCherryCone: resolveImageDataUrl("crayon-deco-cherry-cone.png", "image/png"),
        };
    }
    return cachedDecorDataUrls;
}

let cachedRendererThemeScript = null;
/**
 * 读取并缓存渲染进程主题运行时脚本（renderer-theme.js）
 * @returns {string}
 */
function getRendererThemeScript() {
    if (typeof cachedRendererThemeScript === "string") {
        return cachedRendererThemeScript;
    }
    const candidates = [
        path.join(runtimeContext.runtimeDir || defaultPaths.runtimeDir, "renderer-theme.js"),
        path.join(__dirname, "renderer-theme.js"),
    ];
    for (let i = 0; i < candidates.length; i += 1) {
        const p = candidates[i];
        try {
            if (p && fs.existsSync(p)) {
                cachedRendererThemeScript = fs.readFileSync(p, "utf8");
                return cachedRendererThemeScript;
            }
        }
        catch (_) {
            // Try next candidate
        }
    }
    cachedRendererThemeScript = "";
    return "";
}

/**
 * 读取并缓存光标特效精简运行时脚本（cursor-fx.runtime.js）
 * @returns {string}
 */
function getCursorFxRuntimeScript() {
    if (typeof cachedCursorFxRuntimeScript === "string") {
        return cachedCursorFxRuntimeScript;
    }
    const candidates = [
        path.join(runtimeContext.runtimeDir || defaultPaths.runtimeDir, "cursor-fx.runtime.js"),
        path.join(__dirname, "cursor-fx.runtime.js"),
        runtimeContext.devRepoRoot ? path.join(runtimeContext.devRepoRoot, "core", "fx", "cursor-fx.runtime.js") : "",
        path.resolve(__dirname, "..", "..", "core", "fx", "cursor-fx.runtime.js"),
    ];
    for (let i = 0; i < candidates.length; i += 1) {
        const p = candidates[i];
        try {
            if (p && fs.existsSync(p)) {
                cachedCursorFxRuntimeScript = fs.readFileSync(p, "utf8");
                return cachedCursorFxRuntimeScript;
            }
        }
        catch (_) {
            // Try next candidate
        }
    }
    cachedCursorFxRuntimeScript = "";
    return "";
}

/**
 * 组装下发给浏览器端 __shittimCursorFx.apply(...) 的标准配置载荷
 * @param {object} cfg
 * @param {boolean} isNight
 */
function buildCursorFxPayload(cfg, isNight) {
    return {
        enabled: cfg.cursorFxEnabled !== false,
        clickEnabled: cfg.cursorFxClickEnabled !== false,
        trailEnabled: cfg.cursorFxTrailEnabled !== false,
        trailAlways: Boolean(cfg.cursorFxTrailAlways),
        colorMode: cfg.cursorFxColorMode || "auto",
        customColor: cfg.cursorFxCustomColor || "#4ca7ff",
        scale: Number.isFinite(Number(cfg.cursorFxScale)) ? Number(cfg.cursorFxScale) : 1.0,
        opacity: Number.isFinite(Number(cfg.cursorFxOpacity)) ? Number(cfg.cursorFxOpacity) : 0.90,
        isNight: Boolean(isNight),
        lazy: true,
    };
}

/**
 * 直接读取 Antigravity 本身的主题配置（~/.gemini/config/config.json 中的 userSettings.themeMode）
 * 并兼容 THEME_MODE_INHERIT 回退至 Electron nativeTheme，避免系统深浅色与 IDE 设置不一致时误判。
 * @returns {boolean}
 */
function readAntigravitySettingsIsDark() {
    try {
        const utilsMod = require("./utils");
        if (utilsMod && typeof utilsMod.isLightTheme === "function") {
            return !utilsMod.isLightTheme();
        }
    }
    catch (_) {
        // Ignore when ./utils is unavailable (e.g. standalone test)
    }
    try {
        const settingsPath = path.join(os.homedir(), ".gemini", "config", "config.json");
        if (fs.existsSync(settingsPath)) {
            const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
            const themeMode = String(parsed && parsed.userSettings && parsed.userSettings.themeMode || "");
            if (themeMode) {
                if (themeMode.includes("INHERIT")) {
                    if (electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean") {
                        return electron_1.nativeTheme.shouldUseDarkColors;
                    }
                    return true;
                }
                if (themeMode.includes("LIGHT")) {
                    return false;
                }
                return true;
            }
        }
    }
    catch (_) {
        // Ignore malformed config.json
    }
    try {
        if (electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean") {
            return electron_1.nativeTheme.shouldUseDarkColors;
        }
    }
    catch (_) {
        // Ignore
    }
    return true;
}

/**
 * 在主进程侧统一解析当前生效的日/夜模式（供标题栏图标色与设置面板使用）
 * @param {object} cfg
 * @param {boolean} [hostIsDarkOverride] 来自宿主主窗口渲染层的实时主题判定结果
 */
function resolveEffectiveIsNight(cfg, hostIsDarkOverride) {
    if (cfg && cfg.backgroundMode === "night") {
        return true;
    }
    if (cfg && cfg.backgroundMode === "day") {
        return false;
    }
    if (typeof hostIsDarkOverride === "boolean") {
        return hostIsDarkOverride;
    }
    return readAntigravitySettingsIsDark();
}

/**
 * 探测宿主主窗口渲染层当前真实的明/暗主题（优先读取 <html> --background 与属性，兜底读取 Antigravity themeMode 设置）
 * @param {import('electron').BrowserWindow | import('electron').BaseWindow} win
 * @returns {Promise<boolean>}
 */
async function detectWindowHostIsDark(win) {
    const fallback = readAntigravitySettingsIsDark();
    let targetWc = null;
    try {
        if (win && !win.isDestroyed()) {
            if (win.webContents && typeof win.webContents.executeJavaScript === "function" && !win.webContents.isDestroyed()) {
                targetWc = win.webContents;
            }
            else {
                const utilsMod = require("./utils");
                if (utilsMod && typeof utilsMod.getHubWebContents === "function") {
                    const hubWc = utilsMod.getHubWebContents(win);
                    if (hubWc && typeof hubWc.executeJavaScript === "function" && !hubWc.isDestroyed()) {
                        targetWc = hubWc;
                    }
                }
            }
        }
    }
    catch (_) {
        targetWc = null;
    }
    if (!targetWc) {
        return fallback;
    }
    try {
        const res = await targetWc.executeJavaScript(`(() => {
            try {
                const rootEl = document.documentElement;
                const attrTheme = (
                    rootEl.getAttribute("data-theme") ||
                    rootEl.getAttribute("data-color-mode") ||
                    rootEl.className ||
                    (document.body && (document.body.getAttribute("data-theme") || document.body.className)) ||
                    ""
                ).toLowerCase();
                if (attrTheme.includes("light")) return false;
                if (attrTheme.includes("dark")) return true;

                // 读取 Antigravity preload 同步使用的根级 --background 变量（不受背景透明化影响）
                const rootStyle = getComputedStyle(rootEl);
                const bgVar = (rootStyle.getPropertyValue("--background") || "").trim();
                if (bgVar) {
                    const hexM = bgVar.match(/^#([0-9a-f]{6})$/i);
                    if (hexM) {
                        const n = parseInt(hexM[1], 16);
                        const luma = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
                        return luma < 140;
                    }
                    const rgbM = bgVar.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/i);
                    if (rgbM) {
                        const luma = 0.2126 * Number(rgbM[1]) + 0.7152 * Number(rgbM[2]) + 0.0722 * Number(rgbM[3]);
                        return luma < 140;
                    }
                }
                const scheme = (rootStyle.colorScheme || "").toLowerCase();
                if (scheme === "light") return false;
                if (scheme === "dark") return true;

                const candidates = [
                    document.getElementById("root") && document.getElementById("root").firstElementChild,
                    document.getElementById("root"),
                    document.body && document.body.firstElementChild,
                    document.body
                ].filter(Boolean);
                for (let i = 0; i < candidates.length; i += 1) {
                    const bg = getComputedStyle(candidates[i]).backgroundColor;
                    const m = bg && bg.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i);
                    if (!m) continue;
                    const a = m[4] === undefined ? 1 : parseFloat(m[4]);
                    if (a < 0.25) continue;
                    const luma = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
                    return luma < 140;
                }
            } catch (_) {}
            return null;
        })();`);
        if (typeof res === "boolean") {
            return res;
        }
    }
    catch (_) {
        // Fallback to Antigravity settings when executeJavaScript fails
    }
    return fallback;
}

const SHITTIM_CONV_DB_CACHE_MAX = 500;
const SHITTIM_SNIPPET_FILE_CACHE_MAX = 200;
const SHITTIM_SNIPPET_MISS_CACHE_MAX = 200;
const SHITTIM_SNIPPET_MISS_TTL_MS = 5000;
const DB_MODEL_START_MARKER = Buffer.from([0xe2, 0x01]);
const DB_MODEL_ID_RE = /^(gemini|claude|gpt|o\d)[a-z0-9._-]+$/i;

const shittimConvDbModelCache = new Map();
const shittimSnippetToFileCache = new Map();
const shittimSnippetMissCache = new Map();

function setBoundedMapEntry(map, key, value, maxSize) {
    if (!map.has(key) && map.size >= maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey !== undefined) {
            map.delete(oldestKey);
        }
    }
    map.set(key, value);
}

function formatModelDisplayName(rawId) {
    if (!rawId) return "";
    const tokens = String(rawId).trim().split("-").filter(Boolean);
    if (tokens.length === 0) return "";
    if (tokens.length > 2 && /^(n|default)$/i.test(tokens[tokens.length - 1])) {
        tokens.pop();
    }
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const t = tokens[i];
        if (/^\d+$/.test(t) && i + 1 < tokens.length && /^\d+$/.test(tokens[i + 1]) && tokens[0].toLowerCase() === "claude") {
            out.push(`${t}.${tokens[i + 1]}`);
            i += 1;
            continue;
        }
        if (/^\d+(?:\.\d+)?$/.test(t)) {
            out.push(t);
        } else if (/^gpt$/i.test(t)) {
            out.push("GPT");
        } else {
            out.push(t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
        }
    }
    return out.join(" ");
}

function extractModelFromDbBuffer(buf) {
    if (shittimCore && typeof shittimCore.extractModelFromDbBuffer === "function") {
        return shittimCore.extractModelFromDbBuffer(buf);
    }
    if (!buf || typeof buf.length !== "number" || buf.length < 11) return "";
    const view = Buffer.isBuffer(buf)
        ? buf
        : (ArrayBuffer.isView(buf)
            ? Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
            : Buffer.from(buf));
    let pos = view.length - 11;
    while (pos >= 0) {
        const idx = view.lastIndexOf(DB_MODEL_START_MARKER, pos);
        if (idx < 0) break;
        const len = view[idx + 2];
        if (len >= 6 && len <= 64 && idx + 4 + len < view.length
            && view[idx + 3 + len] === 0xf2 && view[idx + 4 + len] === 0x01) {
            const candidate = view.toString("ascii", idx + 3, idx + 3 + len);
            if (DB_MODEL_ID_RE.test(candidate)) {
                return formatModelDisplayName(candidate);
            }
        }
        if (idx <= 0) break;
        pos = idx - 1;
    }
    return "";
}

async function readModelFromDbFile(dbPath) {
    try {
        const stat = await fs.promises.stat(dbPath);
        if (stat.size > 16 * 1024 * 1024) {
            return "";
        }
        const cached = shittimConvDbModelCache.get(dbPath);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
            return cached.modelName;
        }
        const buf = await fs.promises.readFile(dbPath);
        const modelName = extractModelFromDbBuffer(buf);
        setBoundedMapEntry(shittimConvDbModelCache, dbPath, { mtimeMs: stat.mtimeMs, modelName }, SHITTIM_CONV_DB_CACHE_MAX);
        return modelName;
    } catch (_) {
        return "";
    }
}

async function resolveConversationModel(query) {
    const dir = path.join(os.homedir(), ".gemini", "antigravity", "conversations");
    let dirStat = null;
    try {
        dirStat = await fs.promises.stat(dir);
    } catch (_) {
        return { foundDb: false, modelName: "" };
    }
    const convId = query && typeof query.convId === "string" ? query.convId.trim() : "";
    if (convId) {
        const directDb = path.join(dir, `${convId}.db`);
        try {
            await fs.promises.access(directDb);
            return { foundDb: true, modelName: await readModelFromDbFile(directDb) };
        } catch (_) {}
        const directPb = path.join(dir, `${convId}.pb`);
        try {
            await fs.promises.access(directPb);
            return { foundDb: false, modelName: "" };
        } catch (_) {}
    }
    const snippet = query && typeof query.snippet === "string" ? query.snippet.trim() : "";
    if (snippet.length >= 6) {
        const cachedFile = shittimSnippetToFileCache.get(snippet);
        if (cachedFile) {
            try {
                await fs.promises.access(cachedFile);
                return { foundDb: true, modelName: await readModelFromDbFile(cachedFile) };
            } catch (_) {}
        }
        const now = Date.now();
        const missEntry = shittimSnippetMissCache.get(snippet);
        if (missEntry) {
            if (now < missEntry.expiresAt && missEntry.dirMtimeMs === dirStat.mtimeMs) {
                return { foundDb: false, modelName: "" };
            }
            shittimSnippetMissCache.delete(snippet);
        }
        try {
            const needle = Buffer.from(snippet, "utf-8");
            const names = (await fs.promises.readdir(dir)).filter((f) => f.endsWith(".db"));
            const statList = await Promise.all(names.map(async (f) => {
                const full = path.join(dir, f);
                try {
                    const st = await fs.promises.stat(full);
                    return { full, mtimeMs: st.mtimeMs, size: st.size };
                } catch (_) {
                    return null;
                }
            }));
            const files = statList
                .filter((item) => item && item.size <= 16 * 1024 * 1024)
                .sort((a, b) => b.mtimeMs - a.mtimeMs)
                .slice(0, 20);
            for (const item of files) {
                const buf = await fs.promises.readFile(item.full);
                if (buf.includes(needle)) {
                    shittimSnippetMissCache.delete(snippet);
                    setBoundedMapEntry(shittimSnippetToFileCache, snippet, item.full, SHITTIM_SNIPPET_FILE_CACHE_MAX);
                    const modelName = extractModelFromDbBuffer(buf);
                    setBoundedMapEntry(shittimConvDbModelCache, item.full, { mtimeMs: item.mtimeMs, modelName }, SHITTIM_CONV_DB_CACHE_MAX);
                    return { foundDb: true, modelName };
                }
            }
            setBoundedMapEntry(
                shittimSnippetMissCache,
                snippet,
                { expiresAt: Date.now() + SHITTIM_SNIPPET_MISS_TTL_MS, dirMtimeMs: dirStat.mtimeMs },
                SHITTIM_SNIPPET_MISS_CACHE_MAX
            );
        } catch (_) {
            // Ignore scan errors
        }
    }
    return { foundDb: false, modelName: "" };
}

/**
 * 读取什亭之匣启动动画 HTML 源码（从外置运行目录或开发源码目录读取）
 * @param {string} foregroundColor 宿主前景色
 * @param {string} backgroundColor 宿主背景色
 * @returns {string} 完整的 HTML 字符串
 */
function resolveShittimHtml(foregroundColor, backgroundColor) {
    try {
        const htmlPath = runtimeContext.htmlPath || defaultPaths.htmlPath;
        if (htmlPath && fs.existsSync(htmlPath)) {
            return fs.readFileSync(htmlPath, "utf-8");
        }
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to read shittim-chest.html, using emergency fallback:", err);
    }

    return `<!DOCTYPE html><html><body style="margin:0;background:${backgroundColor};color:${foregroundColor};display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">SHITTIM CHEST OS INITIALIZING...</body></html>`;
}

/**
 * 在主窗口上安装统一的 titleBarOverlay 托管器，兼顾启动动画伪装与主界面透明底色保持。
 *
 * @param {import('electron').BrowserWindow} win
 * @param {string} initialFg
 * @param {string} initialBg
 */
function ensureTitleBarHost(win, initialFg, initialBg) {
    if (win.__shittimTitleBarHost) {
        return win.__shittimTitleBarHost;
    }
    if (process.platform !== "win32" || typeof win.setTitleBarOverlay !== "function") {
        win.__shittimTitleBarHost = null;
        return null;
    }

    const originalSetTitleBarOverlay = win.setTitleBarOverlay.bind(win);
    const host = {
        originalSetTitleBarOverlay,
        savedHostOptions: {
            color: initialBg,
            symbolColor: initialFg,
            height: 30,
        },
        bootCamouflageActive: false,
    };

    win.setTitleBarOverlay = (options) => {
        if (options && typeof options === "object") {
            host.savedHostOptions = mergeTitleBarOverlayOptions(host.savedHostOptions, options);
        }
        if (!host.bootCamouflageActive && !win.isDestroyed()) {
            syncTitleBarOverlayForConfig(win, loadConfig());
        }
    };

    win.__shittimTitleBarHost = host;
    return host;
}

/**
 * 根据当前配置同步主界面右上角窗口控制按钮（titleBarOverlay）：
 * - 当背景开启或 UI 组件透明度 < 100% 时，保持按钮底色全透明 (#00000000)，图标色跟随宿主主题；
 * - 当背景关闭且 UI 透明度为 100% 时，还原宿主原版底色。
 *
 * @param {import('electron').BrowserWindow} win
 * @param {object} cfg
 */
function syncTitleBarOverlayForConfig(win, cfg) {
    const host = win && win.__shittimTitleBarHost;
    if (!host || host.bootCamouflageActive || win.isDestroyed()) {
        return;
    }
    const needTransparent = cfg.backgroundMode !== "off" || (typeof cfg.uiPanelOpacity === "number" && cfg.uiPanelOpacity < 0.999);
    const symbolColor = cfg.backgroundMode === "day"
        ? "#14263D"
        : cfg.backgroundMode === "night"
            ? "#F1EAFF"
            : host.savedHostOptions.symbolColor;
    try {
        if (needTransparent) {
            host.originalSetTitleBarOverlay({
                color: "#00000000",
                symbolColor,
                height: host.savedHostOptions.height || 30,
            });
        }
        else {
            host.originalSetTitleBarOverlay(host.savedHostOptions);
        }
    }
    catch (_) {
        // Ignore if unsupported
    }
}

/**
 * 创建 Windows 原生右上角窗口控制按钮（titleBarOverlay）Alpha 透明与同色隐形守卫。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} initialFg 初始前景色
 * @param {string} initialBg 初始背景色
 */
function createTitleBarOverlayCamouflage(win, initialFg, initialBg) {
    const host = ensureTitleBarHost(win, initialFg, initialBg);
    if (!host) {
        return {
            transitionTo() {},
            restore() {},
        };
    }

    host.bootCamouflageActive = true;
    let isCamouflaged = true;
    let interpTimer = null;

    const applyTransparentOverlay = (symbolHex) => {
        if (!isCamouflaged || win.isDestroyed()) {
            return;
        }
        try {
            host.originalSetTitleBarOverlay({
                color: "#00000000",
                symbolColor: symbolHex,
                height: 30,
            });
        }
        catch (_) {
            try {
                host.originalSetTitleBarOverlay({
                    color: symbolHex,
                    symbolColor: symbolHex,
                    height: 30,
                });
            }
            catch (__) {
                // Ignore
            }
        }
    };

    const parseHexRgb = (hexStr) => {
        const clean = String(hexStr || "#000000").replace("#", "");
        return [
            parseInt(clean.substring(0, 2), 16) || 0,
            parseInt(clean.substring(2, 4), 16) || 0,
            parseInt(clean.substring(4, 6), 16) || 0,
        ];
    };

    const rgbToHex = (r, g, b) => {
        const pad = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
        return `#${pad(r)}${pad(g)}${pad(b)}`;
    };

    applyTransparentOverlay("#000000");

    return {
        transitionTo(startHex, targetHex, durationMs) {
            if (!isCamouflaged || win.isDestroyed()) {
                return;
            }
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            if (durationMs <= 0) {
                applyTransparentOverlay(targetHex);
                return;
            }
            const [r1, g1, b1] = parseHexRgb(startHex);
            const [r2, g2, b2] = parseHexRgb(targetHex);
            const startTime = Date.now();
            interpTimer = setInterval(() => {
                if (!isCamouflaged || win.isDestroyed()) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                    return;
                }
                const rawT = Math.min(1, (Date.now() - startTime) / durationMs);
                const easedT = 1 - Math.pow(1 - rawT, 3);
                const curHex = rgbToHex(
                    r1 + (r2 - r1) * easedT,
                    g1 + (g2 - g1) * easedT,
                    b1 + (b2 - b1) * easedT
                );
                applyTransparentOverlay(curHex);
                if (rawT >= 1) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                }
            }, 32);
        },

        restore() {
            if (!isCamouflaged) {
                return;
            }
            isCamouflaged = false;
            host.bootCamouflageActive = false;
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            syncTitleBarOverlayForConfig(win, loadConfig());
        },
    };
}

/**
 * 获取主窗口实际承载 Hub UI 的 WebContents（兼容 BaseWindow + WebContentsView 架构）。
 *
 * @param {import('electron').BrowserWindow | import('electron').BaseWindow} win
 * @returns {import('electron').WebContents | null}
 */
function getTargetHubWebContents(win) {
    if (!win) {
        return null;
    }
    try {
        const utilsMod = require("./utils");
        if (utilsMod && typeof utilsMod.getHubWebContents === "function") {
            const hubWc = utilsMod.getHubWebContents(win);
            if (hubWc) {
                return hubWc;
            }
        }
    }
    catch (_) {
        // Ignore when ./utils is unavailable
    }
    return win.webContents || null;
}

/**
 * 判断 WebContents 当前 URL 是否已进入真实应用页面（排除尚未导航前的空白页）。
 *
 * @param {string} url
 * @returns {boolean}
 */
function isRealAppUrl(url) {
    if (typeof url !== "string") {
        return false;
    }
    const trimmed = url.trim().toLowerCase();
    if (!trimmed) {
        return false;
    }
    return !trimmed.startsWith("about:");
}

/**
 * 探测底层 Antigravity 主界面 (#root) 是否已经真正完成了异步初始化、转圈加载消退与首帧渲染。
 * 返回 { promise, cancel }，支持在提前跳过或关闭窗口时及时解绑所有主进程监听。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {{ expectThemeReady?: boolean, expectBgImage?: boolean }} [options]
 * @returns {{ promise: Promise<void>, cancel: () => void }}
 */
function waitForMainAppRootRendered(win, options = {}) {
    const targetWc = getTargetHubWebContents(win);
    if (!win || win.isDestroyed() || !targetWc || targetWc.isDestroyed()) {
        return {
            promise: Promise.resolve(),
            cancel() {},
        };
    }

    const expectThemeReady = Boolean(options && options.expectThemeReady);
    const expectBgImage = Boolean(options && options.expectBgImage);

    const probeScript = `
      new Promise((resolve) => {
        if (typeof window.__shittimCancelBootProbe === "function") {
          try {
            window.__shittimCancelBootProbe();
          } catch (_) {}
        }
        let settled = false;
        let obs = null;
        let pollId = null;
        let checkTimer = null;
        let safetyTimeoutId = null;
        const probeCreatedAt = Date.now();
        let firstNonBlockingAt = 0;
        let stableSince = 0;
        let themeWaitStartAt = 0;
        let lastBootSyncAt = 0;

        const done = (ok) => {
          if (settled) return;
          settled = true;
          if (obs) {
            obs.disconnect();
            obs = null;
          }
          if (pollId) {
            clearInterval(pollId);
            pollId = null;
          }
          if (checkTimer) {
            clearTimeout(checkTimer);
            checkTimer = null;
          }
          if (safetyTimeoutId) {
            clearTimeout(safetyTimeoutId);
            safetyTimeoutId = null;
          }
          if (window.__shittimCancelBootProbe === cancelFn) {
            delete window.__shittimCancelBootProbe;
          }
          if (!ok) {
            resolve(false);
            return;
          }
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        };

        const cancelFn = () => done(false);
        window.__shittimCancelBootProbe = cancelFn;

        const getVisibleMetrics = (el) => {
          if (!el || !el.isConnected) return null;
          const rect = el.getBoundingClientRect();
          if (!rect || rect.width <= 0.5 || rect.height <= 0.5) return null;
          const vw = window.innerWidth || document.documentElement.clientWidth || 0;
          const vh = window.innerHeight || document.documentElement.clientHeight || 0;
          if (vw > 0 && vh > 0) {
            if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) {
              return null;
            }
          }
          const style = window.getComputedStyle(el);
          if (!style || style.display === "none" || style.visibility === "hidden") return null;
          const op = parseFloat(style.opacity);
          if (Number.isFinite(op) && op <= 0.05) return null;
          return { rect, style };
        };

        const isElementVisible = (el) => Boolean(getVisibleMetrics(el));

        const hasMainShellAnchor = () => {
          const strongSelectors = [
            '[data-testid="conversation-list-sidebar"]',
            '[data-testid="settings-sidebar"]',
            'div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)',
            '[data-testid="agent-input-box"]',
            '.agy-home',
            '[data-testid="conversation-view"]',
            '[data-main-content-header]',
            '[data-testid="pane-titlebar-toolbar"]'
          ];
          for (let i = 0; i < strongSelectors.length; i += 1) {
            const list = document.querySelectorAll(strongSelectors[i]);
            for (let j = 0; j < list.length; j += 1) {
              if (isElementVisible(list[j])) return true;
            }
          }
          const shells = document.querySelectorAll('.agy-shell, .agy-inset-shell');
          for (let i = 0; i < shells.length; i += 1) {
            if (isElementVisible(shells[i])) {
              const interactive = shells[i].querySelector('button, textarea, [contenteditable="true"], a[href]');
              if (interactive && isElementVisible(interactive)) return true;
            }
          }
          return false;
        };

        const hasAuthOrErrorUi = (root) => {
          const interactiveList = root.querySelectorAll('button, input, form, a[href]');
          let hasInteractive = false;
          for (let i = 0; i < interactiveList.length; i += 1) {
            if (isElementVisible(interactiveList[i])) {
              hasInteractive = true;
              break;
            }
          }
          if (!hasInteractive) return false;
          const textLen = (root.innerText || "").trim().length;
          return textLen >= 10;
        };

        const hasSubstantialContent = (root) => {
          const textLen = (root.innerText || "").trim().length;
          if (textLen >= 20) return true;
          const els = root.querySelectorAll('div, section, main, nav, header, button, svg');
          let visibleCount = 0;
          for (let i = 0; i < els.length; i += 1) {
            if (isElementVisible(els[i])) {
              visibleCount += 1;
              if (visibleCount >= 8) return true;
            }
          }
          return false;
        };

        const hasBlockingLoadingSpinner = (root, hasShell) => {
          const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
          const vh = window.innerHeight || document.documentElement.clientHeight || 800;
          const candidates = root.querySelectorAll(
            'svg, [role="progressbar"], [aria-busy="true"], [data-loading="true"], [class*="animate-spin"], [class*="spinner" i], [class*="loading" i], [data-testid*="loading" i], [data-testid*="spinner" i]'
          );
          for (let i = 0; i < candidates.length; i += 1) {
            const el = candidates[i];
            if (!el) continue;
            if (el.id && el.id.startsWith("shittim-")) continue;
            if (el.closest('[id^="shittim-"], .shittim-composer-doodles, .shittim-menu-crayon-layer, .shittim-panel-crayon-peek, .shittim-gemini-header, .shittim-avatar-badge')) continue;
            // 排除侧边栏与对话流内后台运行中的局部小转圈（先做零布局排除，避免无效重排）
            if (el.closest('[data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"]:not([role="dialog"] *):not([role="menu"] *):not([role="listbox"] *):not([data-testid="conversation-view"] *)')) continue;
            if (el.closest('[data-testid="running-items-panel"], [data-testid="tool-group-collapsible"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [role="article"], [data-markdown-root], [data-testid="agent-input-box"]')) continue;
            if (hasShell && el.closest('button, a, [role="button"], [role="menuitem"], [role="tab"]')) continue;
            const metrics = getVisibleMetrics(el);
            if (!metrics) continue;

            const cls = typeof el.className === "string" ? el.className : (el.getAttribute("class") || "");
            const testId = el.getAttribute("data-testid") || "";
            const role = el.getAttribute("role") || "";
            const ariaBusy = el.getAttribute("aria-busy") === "true";
            const dataLoading = el.getAttribute("data-loading") === "true";
            const explicitSpinner =
              role === "progressbar" ||
              ariaBusy ||
              dataLoading ||
              cls.includes("animate-spin") ||
              /spinner/i.test(cls) ||
              /loading|spinner/i.test(testId);

            const style = metrics.style;
            const animName = (style && style.animationName) || "none";
            const animState = (style && style.animationPlayState) || "running";
            const animIter = (style && style.animationIterationCount) || "";
            const isInfiniteAnim = animName !== "none" && animState !== "paused" && animIter === "infinite";
            const rect = metrics.rect;
            const maxDim = Math.max(rect.width, rect.height);
            const isSquareIcon = maxDim >= 14 && maxDim <= 140 && Math.abs(rect.width - rect.height) <= 16;
            const animSpinner = isInfiniteAnim && (/spin|rotat|load|dash|circle/i.test(animName) || isSquareIcon);
            const smilSpinner = el.tagName.toLowerCase() === "svg" && Boolean(el.querySelector("animateTransform, animate"));
            const pulsePreShell = !hasShell && isInfiniteAnim && /pulse/i.test(animName) && el.tagName.toLowerCase() === "svg";

            if (!explicitSpinner && !animSpinner && !smilSpinner && !pulsePreShell) {
              continue;
            }

            if (!hasShell) {
              return true;
            }

            // 已有主壳层时，仅拦截全屏或主内容区居中的加载转圈/遮罩
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const inMainViewportBand = cx >= vw * 0.15 && cx <= vw * 0.90 && cy >= vh * 0.12 && cy <= vh * 0.88;

            let hasCenteredOverlayParent = false;
            let p = el.parentElement;
            for (let depth = 0; p && p !== root && depth < 5; depth += 1) {
              const pRect = p.getBoundingClientRect();
              if (
                pRect.width >= 200 &&
                pRect.height >= 140 &&
                !p.querySelector('[data-testid="agent-input-box"], [role="article"], [data-markdown-root]') &&
                (p.innerText || "").trim().length < 100
              ) {
                const pStyle = window.getComputedStyle(p);
                if (
                  pStyle &&
                  (pStyle.position === "fixed" || pStyle.position === "absolute" || pStyle.display === "flex" || pStyle.display === "grid")
                ) {
                  hasCenteredOverlayParent = true;
                  break;
                }
              }
              p = p.parentElement;
            }

            if (hasCenteredOverlayParent && maxDim >= 14) {
              return true;
            }
            if ((role === "progressbar" || ariaBusy) && (rect.width >= 200 || rect.height >= 140)) {
              return true;
            }
            if (maxDim >= 24 && inMainViewportBand && explicitSpinner) {
              return true;
            }
          }
          return false;
        };

        const isThemeFirstPaintReady = () => {
          if (!${expectThemeReady}) return true;
          const baseReady = (() => {
            if (window.__shittimFirstPaintReady === true) return true;
            const styleEl = document.getElementById("shittim-arona-glass-style");
            if (!styleEl) return false;
            if (${expectBgImage}) {
              const bgLayer = document.getElementById("shittim-arona-bg-layer");
              if (!bgLayer || !bgLayer.style.backgroundImage) return false;
            }
            return true;
          })();
          if (!baseReady) return false;
          if (window.__shittimBootHydrationReady === true) return true;
          if (typeof window.__shittimBootSyncAndCheck === "function") {
            const nowTs = Date.now();
            if (!lastBootSyncAt || nowTs - lastBootSyncAt >= 120) {
              lastBootSyncAt = nowTs;
              try {
                if (window.__shittimBootSyncAndCheck() === true) {
                  return true;
                }
              } catch (_) {
                return true;
              }
            }
            return window.__shittimBootHydrationReady === true;
          }
          return true;
        };

        const evaluate = () => {
          if (settled) return;
          const now = Date.now();
          const root = document.getElementById("root");
          const hasRootChild = Boolean(root && root.childElementCount > 0 && root.firstElementChild);
          const firstRect = hasRootChild ? root.firstElementChild.getBoundingClientRect() : null;
          const rootSized = Boolean(firstRect && (firstRect.width > 0 || firstRect.height > 0));

          if (document.readyState !== "complete" || !hasRootChild || !rootSized) {
            firstNonBlockingAt = 0;
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          const hasShell = hasMainShellAnchor();
          if (hasBlockingLoadingSpinner(root, hasShell)) {
            firstNonBlockingAt = 0;
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          if (!firstNonBlockingAt) {
            firstNonBlockingAt = now;
          }
          const unknownDomFallback = hasSubstantialContent(root) && (now - firstNonBlockingAt >= 2500 || now - probeCreatedAt >= 4500);
          if (!hasShell && !hasAuthOrErrorUi(root) && !unknownDomFallback) {
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          if (!stableSince) {
            stableSince = now;
            return;
          }
          if (now - stableSince < 180) {
            return;
          }

          if (!themeWaitStartAt) {
            themeWaitStartAt = now;
          }
          if (isThemeFirstPaintReady() || now - themeWaitStartAt >= 850) {
            done(true);
          }
        };

        const scheduleEvaluate = () => {
          if (settled || checkTimer) return;
          checkTimer = setTimeout(() => {
            checkTimer = null;
            evaluate();
          }, 30);
        };

        obs = new MutationObserver(scheduleEvaluate);
        obs.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "aria-busy", "data-loading"]
        });

        pollId = setInterval(evaluate, 60);
        safetyTimeoutId = setTimeout(() => done(false), 65000);
        evaluate();
      });
    `;

    let settled = false;
    let probeSeq = 0;
    let failReleaseTimer = null;
    let resolvePromise = null;

    const promise = new Promise((resolve) => {
        resolvePromise = resolve;
    });

    const cleanupListeners = () => {
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
        try {
            if (!targetWc.isDestroyed()) {
                targetWc.off("did-start-navigation", onStartNavigation);
                targetWc.off("did-finish-load", onFinishLoad);
                targetWc.off("did-fail-load", onFailLoad);
                targetWc.off("destroyed", finish);
            }
        }
        catch (_) {
            // Ignore destroyed webContents
        }
        try {
            if (!win.isDestroyed()) {
                win.off("closed", finish);
            }
        }
        catch (_) {
            // Ignore destroyed window
        }
    };

    const finish = () => {
        if (settled) {
            return;
        }
        settled = true;
        cleanupListeners();
        if (resolvePromise) {
            resolvePromise();
        }
    };

    const runProbe = (seq) => {
        if (settled || win.isDestroyed() || targetWc.isDestroyed()) {
            return Promise.resolve(false);
        }
        // 页面导航中断或重载会导致 executeJavaScript reject，此时绝不能误判为已就绪
        return targetWc.executeJavaScript(probeScript).catch(() => false).then((ok) => {
            if (settled || seq !== probeSeq) {
                return false;
            }
            if (ok === true && !win.isDestroyed() && !targetWc.isDestroyed() && !targetWc.isLoading()) {
                finish();
                return true;
            }
            return false;
        });
    };

    const onStartNavigation = (_event, _url, isInPlace, isMainFrame) => {
        if (settled || !isMainFrame || isInPlace) {
            return;
        }
        // 主文档发生真实跳转时，使此前未完成的探针失效并等待新文档 did-finish-load
        probeSeq += 1;
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
    };

    const onFinishLoad = () => {
        if (settled || win.isDestroyed() || targetWc.isDestroyed()) {
            return;
        }
        if (!isRealAppUrl(targetWc.getURL())) {
            return;
        }
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
        probeSeq += 1;
        void runProbe(probeSeq);
    };

    const onFailLoad = (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
        // 忽略子框架及正常的重定向中止（ERR_ABORTED = -3）
        if (settled || !isMainFrame || errorCode === -3) {
            return;
        }
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
        }
        failReleaseTimer = setTimeout(finish, 300);
    };

    targetWc.on("did-start-navigation", onStartNavigation);
    targetWc.on("did-finish-load", onFinishLoad);
    targetWc.on("did-fail-load", onFailLoad);
    targetWc.once("destroyed", finish);
    win.once("closed", finish);

    if (!targetWc.isLoading() && isRealAppUrl(targetWc.getURL())) {
        onFinishLoad();
    }

    return {
        promise,
        cancel() {
            if (settled) {
                return;
            }
            settled = true;
            probeSeq += 1;
            cleanupListeners();
            try {
                if (!win.isDestroyed() && targetWc && !targetWc.isDestroyed()) {
                    void targetWc
                        .executeJavaScript("window.__shittimCancelBootProbe && window.__shittimCancelBootProbe();")
                        .catch(() => {});
                }
            }
            catch (_) {
                // Ignore destroyed webContents during teardown
            }
        },
    };
}

/**
 * 播放一次什亭之匣全屏启动动画遮罩层（WebContentsView）
 *
 * @param {import('electron').BrowserWindow} win
 * @param {string} foregroundColor
 * @param {string} backgroundColor
 */
function playBootOverlay(win, foregroundColor, backgroundColor) {
    if (win.isDestroyed()) {
        return;
    }

    const titleBarCamouflage = createTitleBarOverlayCamouflage(win, foregroundColor, backgroundColor);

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

    let mainUiRendered = false;
    let stage2Ready = false;
    let blackoutTriggered = false;
    let fadeOutStarted = false;
    let overlayRemoved = false;
    let rootRenderWaiter = null;

    const updateBounds = () => {
        if (win.isDestroyed() || overlayRemoved) {
            return;
        }
        const [width, height] = win.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    };
    const scheduleUpdateBounds = () => {
        updateBounds();
        setImmediate(updateBounds);
        setTimeout(updateBounds, 80);
    };
    updateBounds();
    win.on("resize", scheduleUpdateBounds);
    win.on("maximize", scheduleUpdateBounds);
    win.on("unmaximize", scheduleUpdateBounds);
    win.on("enter-full-screen", scheduleUpdateBounds);
    win.on("leave-full-screen", scheduleUpdateBounds);

    const removeOverlayCleanly = () => {
        if (overlayRemoved) {
            return;
        }
        overlayRemoved = true;
        clearTimeout(safetyTimer);
        if (rootRenderWaiter && typeof rootRenderWaiter.cancel === "function") {
            rootRenderWaiter.cancel();
        }
        titleBarCamouflage.restore();
        try {
            const hubWc = getTargetHubWebContents(win);
            if (!win.isDestroyed() && hubWc && !hubWc.isDestroyed()) {
                void hubWc
                    .executeJavaScript("window.__shittimEnsureStartupHydration && window.__shittimEnsureStartupHydration();")
                    .catch(() => {});
            }
        }
        catch (_) {
            // Ignore if target webContents is already gone
        }
        try {
            if (!win.isDestroyed()) {
                win.off("resize", scheduleUpdateBounds);
                win.off("maximize", scheduleUpdateBounds);
                win.off("unmaximize", scheduleUpdateBounds);
                win.off("enter-full-screen", scheduleUpdateBounds);
                win.off("leave-full-screen", scheduleUpdateBounds);
                win.contentView.removeChildView(view);
            }
            if (!view.webContents.isDestroyed()) {
                view.webContents.close();
            }
        }
        catch (_) {
            // Ignore if window was closed rapidly
        }
    };

    const triggerImmediateFadeOut = () => {
        if (fadeOutStarted || overlayRemoved) {
            return;
        }
        fadeOutStarted = true;
        titleBarCamouflage.restore();
        try {
            const hubWc = getTargetHubWebContents(win);
            if (!win.isDestroyed() && hubWc && !hubWc.isDestroyed()) {
                void hubWc
                    .executeJavaScript("window.__shittimEnsureStartupHydration && window.__shittimEnsureStartupHydration();")
                    .catch(() => {});
            }
        }
        catch (_) {
            // Ignore if target webContents is already gone
        }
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
                setTimeout(removeOverlayCleanly, 1000);
                return;
            }
        }
        catch (_) {
            // Fall through
        }
        triggerImmediateFadeOut();
    };

    view.webContents.on("page-title-updated", (_event, title) => {
        if (title === "SHITTIM_BG_LIGHT") {
            titleBarCamouflage.transitionTo("#000000", "#c7e5f9", 550);
        }
        else if (title === "SHITTIM_BG_BLACK") {
            titleBarCamouflage.transitionTo("#c7e5f9", "#000000", 280);
        }
        else if (title === "SHITTIM_FORCE_SKIP") {
            triggerImmediateFadeOut();
        }
        else if (title === "SHITTIM_STAGE2_READY") {
            stage2Ready = true;
            checkReadyToProceedBlackout();
        }
        else if (title === "SHITTIM_FADEOUT_COMPLETE") {
            removeOverlayCleanly();
        }
    });

    const bootCfg = loadConfig();
    const expectBgImage = bootCfg.backgroundMode !== "off";
    const expectThemeReady = expectBgImage || bootCfg.uiPanelOpacity < 0.999;
    rootRenderWaiter = waitForMainAppRootRendered(win, { expectThemeReady, expectBgImage });
    void rootRenderWaiter.promise.then(() => {
        mainUiRendered = true;
        checkReadyToProceedBlackout();
    });

    const safetyTimer = setTimeout(() => {
        triggerImmediateFadeOut();
    }, 60000);
}

/**
 * 向主窗口注入阿罗娜房间动态背景控制器，支持：
 * - auto（跟随 Antigravity 页面亮度，兼容 Ctrl+Shift+P 的 Toggle Between Light/Dark Themes）
 * - day（强制使用 BG_AronaRoom）
 * - night（强制使用 BG_AronaRoom_Night）
 * - off（关闭背景）
 *
 * @param {import('electron').BrowserWindow} win
 */
function setupBackgroundController(win) {
    const bgUrls = getBackgroundDataUrls();
    const decorUrls = getDecorDataUrls();
    const avatarUrls = getAvatarDataUrls();
    const targetWc = getTargetHubWebContents(win);
    let rendererAssetsSynced = false;
    let rendererCursorFxInjected = false;
    let cachedSyncMetaAt = 0;
    let cachedCustomAvatarStatus = null;
    let cachedHostIsDarkHint = null;
    let lastSyncedAvatarPref = null;

    const buildAssetBankPayload = () => ({
        dayUrl: bgUrls.day,
        nightUrl: bgUrls.night,
        schaleUrl: decorUrls.schale,
        composerDecorUrl: decorUrls.composerDecor,
        battlePassUrl: decorUrls.battlePass,
        battlePass2Url: decorUrls.battlePass2,
        clueDecoUrl: decorUrls.clueDeco,
        schaleLoginUrl: decorUrls.schaleLogin,
        gscMarkUrl: decorUrls.gscMark,
        crayonDecorUrls: {
            small01: decorUrls.crayonSmall01,
            small02: decorUrls.crayonSmall02,
            small03: decorUrls.crayonSmall03,
            small04: decorUrls.crayonSmall04,
            catSmile: decorUrls.crayonCatSmile,
            catWink: decorUrls.crayonCatWink,
            catLove: decorUrls.crayonCatLove,
            catSleep: decorUrls.crayonCatSleep,
            catHappy: decorUrls.crayonCatHappy,
            chickNotes: decorUrls.crayonChickNotes,
            cherryCone: decorUrls.crayonCherryCone,
        },
        aronaUrl: avatarUrls.day,
        planaUrl: avatarUrls.night,
    });

    const syncBackgroundToRenderer = (cfg) => {
        if (win.isDestroyed() || !targetWc || targetWc.isDestroyed()) {
            return;
        }
        const nowTs = Date.now();
        const needFreshMeta =
            !cachedCustomAvatarStatus ||
            cachedHostIsDarkHint === null ||
            lastSyncedAvatarPref !== cfg.showGeminiAvatar ||
            nowTs - cachedSyncMetaAt > 400;
        if (needFreshMeta) {
            cachedCustomAvatarStatus = readCustomAvatarStatus();
            cachedHostIsDarkHint = readAntigravitySettingsIsDark();
            cachedSyncMetaAt = nowTs;
            lastSyncedAvatarPref = cfg.showGeminiAvatar;
        }
        const customAvatarStatus = cachedCustomAvatarStatus;
        const effectiveShowAvatar =
            cfg.showGeminiAvatar !== false &&
            !(customAvatarStatus.installed && customAvatarStatus.pluginEnabled && customAvatarStatus.enabled);
        const deltaPayload = JSON.stringify({
            mode: cfg.backgroundMode,
            opacity: cfg.backgroundOpacity,
            uiOpacity: cfg.uiPanelOpacity,
            glassLevel: cfg.glassLevel || "standard",
            showAvatar: effectiveShowAvatar,
            showComposerDoodles: cfg.showComposerDoodles !== false,
            showThemeDecorations: cfg.showThemeDecorations !== false,
            sidebarAnimation: ["off", "lite", "smart", "full", "unleashed"].includes(cfg.sidebarAnimation) ? cfg.sidebarAnimation : "smart",
            hostIsDarkHint: cachedHostIsDarkHint,
            cursorFx: buildCursorFxPayload(cfg, false),
        });

        const needCursorFxInject = cfg.cursorFxEnabled !== false && !rendererCursorFxInjected;
        let preflightPromise = Promise.resolve();
        if (needCursorFxInject) {
            const fxRuntimeCode = getCursorFxRuntimeScript();
            if (fxRuntimeCode) {
                rendererCursorFxInjected = true;
                preflightPromise = targetWc.executeJavaScript(fxRuntimeCode).catch(() => {
                    rendererCursorFxInjected = false;
                });
            }
        }

        const needRuntimeInit = !rendererAssetsSynced;
        if (needRuntimeInit) {
            rendererAssetsSynced = true;
            const themeScript = getRendererThemeScript();
            const bankJson = JSON.stringify(buildAssetBankPayload());
            const initScript = [
                themeScript,
                `window.__shittimRuntime && window.__shittimRuntime.setAssetBank(${bankJson});`,
                `window.__shittimRuntime && window.__shittimRuntime.apply(${deltaPayload});`
            ].join("\n");
            void preflightPromise.then(() => {
                if (win.isDestroyed() || !targetWc || targetWc.isDestroyed()) return;
                return targetWc.executeJavaScript(initScript).catch(() => {
                    rendererAssetsSynced = false;
                });
            });
            return;
        }

        const deltaScript = `window.__shittimRuntime && window.__shittimRuntime.apply(${deltaPayload});`;
        void preflightPromise.then(() => {
            if (win.isDestroyed() || !targetWc || targetWc.isDestroyed()) return;
            return targetWc.executeJavaScript(deltaScript).catch(() => {
                rendererAssetsSynced = false;
            });
        });
    };

    const onConsoleMessage = async (...args) => {
        const message = extractConsoleMessageText(...args);
        if (typeof message !== "string" || !message) {
            return;
        }
        if (message.startsWith("__SHITTIM_HOST_THEME__:")) {
            const nextHostDark = message.endsWith(":1");
            for (const syncHostFn of activeHostThemeSyncers) {
                try { syncHostFn(nextHostDark); } catch (_) {}
            }
            return;
        }
        if (!message.startsWith("__SHITTIM_AVATAR_QUERY__:")) {
            return;
        }
        try {
            const q = JSON.parse(message.slice("__SHITTIM_AVATAR_QUERY__:".length));
            const res = await resolveConversationModel(q);
            if (!win.isDestroyed() && targetWc && !targetWc.isDestroyed()) {
                const call = `window.__shittimSetConvModel && window.__shittimSetConvModel(${JSON.stringify(q.key || "")}, ${JSON.stringify(res.modelName || "")}, ${Boolean(res.foundDb)});`;
                void targetWc.executeJavaScript(call).catch(() => {});
            }
        } catch (_) {
            // Ignore malformed query
        }
    };
    if (targetWc && !targetWc.isDestroyed()) {
        targetWc.on("console-message", onConsoleMessage);
    }

    const onDidFinishLoad = () => {
        rendererAssetsSynced = false;
        rendererCursorFxInjected = false;
        syncBackgroundToRenderer(loadConfig());
    };
    if (targetWc && !targetWc.isDestroyed()) {
        targetWc.on("did-finish-load", onDidFinishLoad);
        if (!targetWc.isLoading() && isRealAppUrl(targetWc.getURL())) {
            syncBackgroundToRenderer(loadConfig());
        }
    }

    return {
        applyConfig(nextCfg) {
            syncBackgroundToRenderer(nextCfg);
        },
        dispose() {
            try {
                if (!win.isDestroyed() && targetWc && !targetWc.isDestroyed()) {
                    targetWc.off("did-finish-load", onDidFinishLoad);
                    targetWc.off("console-message", onConsoleMessage);
                }
            }
            catch (_) {
                // Ignore already-destroyed webContents on window close
            }
        },
    };
}

/**
 * 构建什亭之匣设置面板（WebContentsView）HTML
 * 大体积静态装饰资源通过 did-finish-load 后的 executeJavaScript 注入，避免触碰 data URL 长度限制
 * @param {object} cfg
 * @param {boolean} initialIsNight
 * @param {boolean} [hostIsDark] 来自宿主主窗口的真实明/暗主题
 */
function buildSettingsPanelHtml(cfg, initialIsNight, hostIsDark, updateState, customAvatarStatus, quotaWidgetStatus, hostLocale) {
    const safeCfg = safeInlineJson(cfg);
    const resolvedUiLocale = normalizeUiLocale(hostLocale || detectHostUiLocale());
    const safeUiLocale = safeInlineJson(resolvedUiLocale);
    const htmlLangAttr = resolvedUiLocale === "zh" ? "zh-CN" : (resolvedUiLocale === "ja" ? "ja" : "en");
    const safeCustomAvatar = safeInlineJson(
        customAvatarStatus && typeof customAvatarStatus === "object"
            ? customAvatarStatus
            : readCustomAvatarStatus()
    );
    const safeQuotaWidget = safeInlineJson(
        quotaWidgetStatus && typeof quotaWidgetStatus === "object"
            ? quotaWidgetStatus
            : readQuotaWidgetStatus()
    );
    const safeUpdateState = safeInlineJson(
        updateState && typeof updateState === "object"
            ? updateState
            : {
                version: runtimeContext.version || "1.8.3",
                loaderVersion: runtimeContext.loaderVersion || 1,
                autoUpdate: true,
                checkIntervalHours: 12,
                mirrorPrefix: "",
                lastCheckAt: 0,
                pendingUpdateVersion: null,
                pendingUpdateNotes: null,
                pendingLoaderUpgrade: false,
                isDevMode: Boolean(runtimeContext.isDevMode),
                canRelaunch: true,
            }
    );
    const safeHostIsDark = typeof hostIsDark === "boolean"
        ? hostIsDark
        : Boolean(
            electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean"
                ? electron_1.nativeTheme.shouldUseDarkColors
                : initialIsNight
        );
    return `<!DOCTYPE html>
<html lang="${htmlLangAttr}" data-theme="${initialIsNight ? "night" : "day"}">
<head>
  <meta charset="UTF-8" />
  <title>SHITTIM_SETTINGS</title>
  <style>
    :root {
      --backdrop: rgba(192, 232, 255, 0.30);
      --panel-bg: rgba(250, 253, 255, 0.95);
      --panel-border: rgba(18, 138, 250, 0.42);
      --panel-shadow: 0 4px 0 rgba(18, 96, 176, 0.16), 0 22px 52px rgba(18, 72, 138, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      --row-bg: rgba(238, 247, 255, 0.82);
      --row-border: rgba(18, 138, 250, 0.22);
      --accent: #128AFA;
      --accent-strong: #0B6ED6;
      --accent-light: #4DC2FF;
      --accent-sub: #FF88BC;
      --accent-soft: rgba(18, 138, 250, 0.12);
      --text-primary: #132844;
      --text-secondary: #436185;
      --text-muted: #728CA8;
      --text-on-accent: #FFFFFF;
      --top-bar: linear-gradient(90deg, #128AFA 0%, #4DC2FF 72%, #FF88BC 100%);
      --header-scrim: linear-gradient(90deg, rgba(236, 248, 255, 0.80) 0%, rgba(255, 248, 252, 0.38) 56%, rgba(236, 248, 255, 0.76) 100%);
      --btn-shadow: 0 2px 0 #0B63C4;
    }
    :root[data-theme="night"] {
      color-scheme: dark;
      --backdrop: rgba(10, 6, 28, 0.54);
      --panel-bg: rgba(24, 18, 54, 0.95);
      --panel-border: rgba(194, 168, 255, 0.42);
      --panel-shadow: 0 4px 0 rgba(10, 6, 28, 0.70), 0 22px 54px rgba(4, 2, 16, 0.70), inset 0 1px 0 rgba(226, 210, 255, 0.18);
      --row-bg: rgba(34, 25, 74, 0.74);
      --row-border: rgba(194, 168, 255, 0.24);
      --accent: #C2A8FF;
      --accent-strong: #E1D4FF;
      --accent-light: #A98BFF;
      --accent-sub: #6EE7FF;
      --accent-soft: rgba(194, 168, 255, 0.16);
      --text-primary: #F3EEFF;
      --text-secondary: #C4B8E4;
      --text-muted: #8E82B4;
      --text-on-accent: #140D2E;
      --top-bar: linear-gradient(90deg, #C2A8FF 0%, #A98BFF 62%, #6EE7FF 100%);
      --header-scrim: linear-gradient(90deg, rgba(22, 15, 52, 0.76) 0%, rgba(30, 20, 68, 0.38) 60%, rgba(22, 15, 52, 0.72) 100%);
      --btn-shadow: 0 2px 0 rgba(10, 6, 28, 0.72);
    }
    /* 黑夜模式专属精修（仅作用域为 data-theme="night"，白天样式 100% 保持不变） */
    :root[data-theme="night"] .panel {
      background-color: var(--panel-bg);
      background-image:
        radial-gradient(85% 42% at 14% 0%, rgba(194, 168, 255, 0.14), transparent 65%),
        radial-gradient(60% 35% at 88% 100%, rgba(110, 231, 255, 0.08), transparent 70%);
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar {
      width: 6px;
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-track {
      background: rgba(16, 12, 38, 0.55);
      border-radius: 999px;
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-thumb {
      background: rgba(194, 168, 255, 0.34);
      border-radius: 999px;
      border: 1px solid rgba(226, 210, 255, 0.16);
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-thumb:hover {
      background: rgba(194, 168, 255, 0.56);
    }
    :root[data-theme="night"] .close-btn {
      background: rgba(34, 25, 74, 0.85);
      color: #D8CCF4;
    }
    :root[data-theme="night"] .section-label::before {
      box-shadow: 0 0 10px rgba(194, 168, 255, 0.22);
    }
    :root[data-theme="night"] .row,
    :root[data-theme="night"] .slider-wrap {
      box-shadow: inset 0 1px 0 rgba(226, 210, 255, 0.08);
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }
    :root[data-theme="night"] .row:hover,
    :root[data-theme="night"] .slider-wrap:hover {
      border-color: rgba(194, 168, 255, 0.42);
      background: rgba(40, 29, 86, 0.82);
    }
    :root[data-theme="night"] .btn {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), var(--btn-shadow);
    }
    :root[data-theme="night"] .btn.is-off {
      background: rgba(20, 14, 46, 0.55);
      box-shadow: none;
    }
    :root[data-theme="night"] .seg-btn.active::before {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 0 12px rgba(194, 168, 255, 0.28), var(--btn-shadow);
    }
    :root[data-theme="night"] input[type="range"] {
      -webkit-appearance: none;
      appearance: none;
      height: 6px;
      border-radius: 999px;
      background: rgba(194, 168, 255, 0.18);
      border: 1px solid rgba(194, 168, 255, 0.24);
      outline: none;
      margin: 4px 0;
    }
    :root[data-theme="night"] input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: linear-gradient(135deg, #E1D4FF 0%, #C2A8FF 65%, #6EE7FF 100%);
      border: 1.5px solid #140D2E;
      box-shadow: 0 0 8px rgba(194, 168, 255, 0.58);
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    :root[data-theme="night"] input[type="range"]::-webkit-slider-thumb:hover {
      transform: scale(1.12);
      box-shadow: 0 0 12px rgba(194, 168, 255, 0.85);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: var(--backdrop);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      color: var(--text-primary);
      user-select: none;
    }
    .panel {
      position: relative;
      width: 472px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 28px);
      display: flex;
      flex-direction: column;
      background-color: var(--panel-bg);
      background-repeat: no-repeat;
      background-position: right bottom;
      background-size: 168px auto;
      border: 1px solid var(--panel-border);
      border-radius: 8px;
      box-shadow: var(--panel-shadow);
      overflow: hidden;
      animation: popIn 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(-8px) scale(0.97); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .header-banner {
      position: relative;
      flex-shrink: 0;
      overflow: hidden;
      background: var(--row-bg);
    }
    .header-banner-img {
      position: absolute;
      inset: 0;
      background-size: cover;
      background-position: center center;
      background-repeat: no-repeat;
      opacity: 0;
      transition: opacity 0.22s ease;
      pointer-events: none;
    }
    .header-banner-scrim {
      position: absolute;
      inset: 0;
      background: var(--header-scrim);
      pointer-events: none;
    }
    .header-banner-bar {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2.5px;
      background: var(--top-bar);
      pointer-events: none;
    }
    .header-inner {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 15px 20px 14px;
    }
    .title-wrap { display: flex; flex-direction: column; gap: 3px; }
    .title-row { display: flex; align-items: center; gap: 8px; }
    .schale-icon {
      width: 18px;
      height: 22px;
      background-color: var(--accent-strong);
      -webkit-mask-size: contain;
      mask-size: contain;
      -webkit-mask-repeat: no-repeat;
      mask-repeat: no-repeat;
      -webkit-mask-position: center;
      mask-position: center;
      flex-shrink: 0;
      display: none;
    }
    .title {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: var(--text-primary);
    }
    .subtitle { font-size: 11px; color: var(--text-secondary); }
    .close-btn {
      background: var(--panel-bg);
      border: 1px solid var(--panel-border);
      color: var(--text-secondary);
      width: 28px;
      height: 28px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;
    }
    .close-btn:hover { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent); }
    .panel-body {
      padding: 14px 20px 13px;
      overflow-y: auto;
    }
    .section { margin-bottom: 13px; }
    .section:last-of-type { margin-bottom: 6px; }
    .section-label {
      position: relative;
      isolation: isolate;
      display: inline-block;
      font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--accent-strong);
      letter-spacing: 0.8px;
      margin-bottom: 8px;
      padding: 2px 10px;
      text-transform: uppercase;
    }
    .section-label::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      background: var(--accent-soft);
      border: 1px solid var(--row-border);
      border-radius: 3px;
      transform: skewX(-12deg);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 7px;
    }
    .row-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .row-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }
    .row-desc { font-size: 11px; color: var(--text-secondary); line-height: 1.35; }
    .btn {
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--text-on-accent);
      padding: 6px 12px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      box-shadow: var(--btn-shadow);
      transition: all 0.14s ease;
    }
    .btn:hover { filter: brightness(1.06); }
    .btn:active { transform: translateY(1px); }
    .btn.is-off {
      border-color: var(--row-border);
      background: transparent;
      color: var(--text-secondary);
      box-shadow: none;
      font-weight: 600;
    }
    .btn.is-off:hover { background: var(--accent-soft); color: var(--text-primary); border-color: var(--panel-border); }
    .seg-group {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 9px;
    }
    .seg-btn {
      position: relative;
      isolation: isolate;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 8px 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: center;
    }
    .seg-btn::before {
      content: "";
      position: absolute;
      inset: 0 2px;
      z-index: -1;
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 4px;
      transform: skewX(-12deg);
      transition: all 0.15s ease;
    }
    .seg-btn:hover { color: var(--text-primary); }
    .seg-btn:hover::before { background: var(--accent-soft); }
    .seg-btn.active {
      color: var(--text-on-accent);
      font-weight: 700;
    }
    .seg-btn.active::before {
      border-color: var(--accent);
      background: linear-gradient(100deg, var(--accent) 0 85%, var(--accent-sub) 85% 100%);
      box-shadow: var(--btn-shadow);
    }
    .seg-btn-unleashed {
      grid-column: 1 / -1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px 10px;
      letter-spacing: 0.6px;
      color: var(--text-primary);
    }
    .seg-btn-unleashed::before {
      border-color: rgba(255, 138, 61, 0.42);
      background: rgba(255, 122, 26, 0.08);
    }
    .seg-btn-unleashed:hover::before {
      border-color: rgba(255, 138, 61, 0.72);
      background: rgba(255, 122, 26, 0.16);
    }
    .seg-btn-unleashed.active {
      color: #ffffff;
    }
    .seg-btn-unleashed.active::before {
      border-color: #ff6b2b;
      background: linear-gradient(100deg, #ff7a1a 0 82%, #ff3d6e 82% 100%);
      box-shadow: 0 3px 12px rgba(255, 92, 58, 0.36);
    }
    .anim-warn-text {
      display: flex;
      align-items: center;
      gap: 5px;
      color: #ff9a3c !important;
      font-weight: 600;
    }
    body:not(.dark) .anim-warn-text {
      color: #d94e00 !important;
    }
    .anim-warn-icon {
      flex-shrink: 0;
      width: 13px;
      height: 13px;
    }
    .qw-title-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .qw-status-badge {
      display: none;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      line-height: 1.5;
      border: 1px solid var(--row-border);
      background: var(--accent-soft);
      color: var(--text-secondary);
      white-space: nowrap;
    }
    .qw-status-badge.is-visible { display: inline-flex; }
    .qw-status-badge.is-running {
      border-color: rgba(56, 217, 169, 0.48);
      background: rgba(56, 217, 169, 0.14);
      color: #38d9a9;
    }
    body:not(.dark) .qw-status-badge.is-running {
      border-color: rgba(12, 156, 108, 0.38);
      background: rgba(12, 156, 108, 0.12);
      color: #0b8a5f;
    }
    .slider-wrap {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 6px;
      padding: 8px 12px 6px;
      margin-bottom: 7px;
    }
    .slider-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 5px;
      color: var(--text-primary);
    }
    input[type="range"] {
      width: 100%;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .ticks {
      display: flex;
      justify-content: space-between;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 9.5px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .update-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--accent-soft);
      border: 1px solid var(--accent);
      border-radius: 6px;
      padding: 9px 12px;
      margin-bottom: 8px;
    }
    .update-banner.visible { display: flex; }
    .update-banner-title {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--accent-strong);
    }
    .update-banner-notes {
      font-size: 11px;
      color: var(--text-secondary);
      margin-top: 2px;
      line-height: 1.35;
      max-height: 44px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mirror-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
      width: 100%;
    }
    .text-input {
      flex: 1;
      min-width: 0;
      height: 29px;
      padding: 0 9px;
      border-radius: 5px;
      border: 1px solid var(--row-border);
      background: var(--panel-bg);
      color: var(--text-primary);
      font-size: 11.5px;
      font-family: ui-monospace, Consolas, monospace;
      outline: none;
      user-select: text;
      -webkit-user-select: text;
    }
    .text-input:focus {
      border-color: var(--accent);
    }
    .dev-badge {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      background: var(--accent-soft);
      color: var(--accent-strong);
      border: 1px solid var(--row-border);
      vertical-align: middle;
    }
    .footer {
      text-align: right;
      font-size: 11px;
      color: var(--text-muted);
      padding-top: 4px;
    }
    .fx-sub-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: opacity 0.18s ease;
    }
    .fx-sub-wrap.is-disabled {
      opacity: 0.45;
      pointer-events: none;
    }
    .fx-color-row {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 10px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--panel-bg-alt, rgba(128, 128, 128, 0.06));
    }
    .fx-color-row.visible {
      display: flex;
    }
    .fx-color-picker {
      width: 34px;
      height: 24px;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: transparent;
      cursor: pointer;
    }
    .fx-color-hex {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      opacity: 0.85;
    }
  </style>
</head>
<body>
  <div class="panel" id="panelCard">
    <div class="header-banner">
      <div class="header-banner-img" id="headerBannerImg"></div>
      <div class="header-banner-scrim"></div>
      <div class="header-banner-bar"></div>
      <div class="header-inner">
        <div class="title-wrap">
          <div class="title-row">
            <div class="schale-icon" id="schaleIcon"></div>
            <div class="title" data-i18n="headerTitle">SHITTIM CHEST OS // 控制面板</div>
          </div>
          <div class="subtitle"><span data-i18n="shortcutPrefix">快捷键：</span><span id="shortcutLabel"></span> · <span id="headerVersionLabel">v1.8.3</span><span id="devModeBadge" class="dev-badge" style="display:none;" data-i18n="devBadge">DEV 热加载</span></div>
        </div>
        <button class="close-btn" id="closeBtn" data-i18n-title="closeTitle" title="关闭 (Esc)">✕</button>
      </div>
    </div>

    <div class="panel-body">
      <div class="section">
        <div class="section-label" data-i18n="secBoot">启动动画</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="bootTitle">自动播放启动动画</div>
            <div class="row-desc" data-i18n="bootDesc">启动或新建窗口时自动显示启动动画</div>
          </div>
          <button class="btn" id="toggleBootBtn"></button>
        </div>
      </div>

      <div class="section">
        <div class="section-label" data-i18n="secTheme">主题与背景</div>
        <div class="seg-group" id="modeGroup">
          <button class="seg-btn" data-mode="auto" data-i18n="modeAuto">跟随主题</button>
          <button class="seg-btn" data-mode="day" data-i18n="modeDay">指定白天</button>
          <button class="seg-btn" data-mode="night" data-i18n="modeNight">指定黑夜</button>
          <button class="seg-btn" data-mode="off" data-i18n="modeOff">关闭背景</button>
        </div>
        <div class="slider-wrap">
          <div class="slider-head">
            <span data-i18n="bgOpacityLabel">阿罗娜背景透明度（实时预览）</span>
            <span id="opacityValue">60%</span>
          </div>
          <input type="range" id="opacityRange" min="5" max="100" step="1" />
          <div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
        </div>
        <div class="slider-wrap">
          <div class="slider-head">
            <span data-i18n="uiOpacityLabel">UI 组件背景透明度（侧边栏 / Overview / 输入框 / 气泡）</span>
            <span id="uiOpacityValue">88%</span>
          </div>
          <input type="range" id="uiOpacityRange" min="0" max="100" step="1" />
          <div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="glassTitle">磨砂质感</div>
            <div class="row-desc" data-i18n="glassDesc">标准为分层磨砂玻璃；轻量关闭模糊以获最高帧率</div>
          </div>
          <button class="btn" id="toggleGlassBtn"></button>
        </div>
      </div>

      <div class="section">
        <div class="section-label" data-i18n="secDecor">对话外观与装饰</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="avatarTitle">显示 Arona/Plana 头像</div>
            <div class="row-desc" data-i18n="avatarDesc">在 AI 回复上方显示光环头像与斜切模型标签</div>
          </div>
          <button class="btn" id="toggleAvatarBtn"></button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="customAvatarTitle">自定义头像</div>
            <div class="row-desc" id="customAvatarDesc">开启本功能会禁用主题自带的头像</div>
          </div>
          <button class="btn is-off" id="toggleCustomAvatarBtn">未安装 · 前往下载</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="doodlesTitle">界面与输入框手绘涂鸦</div>
            <div class="row-desc" data-i18n="doodlesDesc">在底部输入框四周及二级菜单、设置与弹窗界面点缀手绘蜡笔涂鸦</div>
          </div>
          <button class="btn" id="toggleDoodlesBtn"></button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="decorTitle">双翼徽章与几何装饰</div>
            <div class="row-desc" data-i18n="decorDesc">显示顶栏日夜横幅、夏莱/联邦学生会双翼水印与几何角纹</div>
          </div>
          <button class="btn" id="toggleDecorBtn"></button>
        </div>
        <div class="slider-wrap">
          <div class="slider-head" style="margin-bottom:3px;">
            <span data-i18n="animTitle">界面动效与性能</span>
          </div>
          <div class="row-desc" id="sidebarAnimDesc" style="margin-bottom:7px;">前台活跃时完整播放，失焦立即休眠且无操作 5 秒后自动休眠</div>
          <div class="seg-group" id="sidebarAnimGroup" style="margin-bottom:2px;">
            <button class="seg-btn" data-sidebar-anim="off" data-i18n="animOff">静态关闭</button>
            <button class="seg-btn" data-sidebar-anim="lite" data-i18n="animLite">仅悬停</button>
            <button class="seg-btn" data-sidebar-anim="smart" data-i18n="animSmart">智能休眠</button>
            <button class="seg-btn" data-sidebar-anim="full" data-i18n="animFull">仅后台休眠</button>
            <button class="seg-btn seg-btn-unleashed" data-sidebar-anim="unleashed">
              <svg class="anim-warn-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.6L14.8 13.8H1.2L8 1.6Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/><path d="M8 5.6V9.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.7" r="0.85" fill="currentColor"/></svg>
              <span data-i18n="animUnleashed">制约解除</span>
            </button>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-label" data-i18n="secFx">鼠标特效与光标拖尾</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="fxEnableTitle">启用蔚蓝档案鼠标特效</div>
            <div class="row-desc" data-i18n="fxEnableDesc">点击溶解圆环、碎片爆发与光标拖尾（WebGL2 优先，静止零占用）</div>
          </div>
          <button class="btn" id="toggleCursorFxBtn"></button>
        </div>
        <div class="fx-sub-wrap" id="cursorFxSubWrap">
          <div class="row">
            <div class="row-info">
              <div class="row-title" data-i18n="fxClickTitle">点击特效</div>
              <div class="row-desc" data-i18n="fxClickDesc">点击界面时触发圆环扩散、中心光盘与几何碎片</div>
            </div>
            <button class="btn" id="toggleCursorClickBtn"></button>
          </div>
          <div class="row">
            <div class="row-info">
              <div class="row-title" data-i18n="fxTrailTitle">光标拖尾</div>
              <div class="row-desc" data-i18n="fxTrailDesc">沿鼠标滑动轨迹绘制渐隐光带</div>
            </div>
            <button class="btn" id="toggleCursorTrailBtn"></button>
          </div>
          <div class="row">
            <div class="row-info">
              <div class="row-title" data-i18n="fxAlwaysTitle">常驻拖尾</div>
              <div class="row-desc" data-i18n="fxAlwaysDesc">关闭时按住拖动触发（还原游戏）；开启后移动鼠标即显示</div>
            </div>
            <button class="btn" id="toggleCursorTrailAlwaysBtn"></button>
          </div>
          <div class="seg-group" id="cursorColorModeGroup">
            <button class="seg-btn" data-fx-color="auto" data-i18n="fxColorAuto">跟随日夜</button>
            <button class="seg-btn" data-fx-color="arona" data-i18n="fxColorArona">经典蓝</button>
            <button class="seg-btn" data-fx-color="plana" data-i18n="fxColorPlana">普拉娜紫</button>
            <button class="seg-btn" data-fx-color="custom" data-i18n="fxColorCustom">自定义</button>
          </div>
          <div class="fx-color-row" id="cursorCustomColorRow">
            <span class="row-title" style="font-size:12px;" data-i18n="fxCustomColorLabel">自定义特效色</span>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="fx-color-hex" id="cursorCustomColorHex">#4ca7ff</span>
              <input type="color" class="fx-color-picker" id="cursorCustomColorInput" value="#4ca7ff" />
            </div>
          </div>
          <div class="slider-wrap">
            <div class="slider-head">
              <span data-i18n="fxScaleLabel">特效缩放</span>
              <span id="cursorScaleValue">100%</span>
            </div>
            <input type="range" id="cursorScaleRange" min="50" max="180" step="5" />
          </div>
          <div class="slider-wrap">
            <div class="slider-head">
              <span data-i18n="fxOpacityLabel">特效透明度</span>
              <span id="cursorOpacityValue">90%</span>
            </div>
            <input type="range" id="cursorOpacityRange" min="20" max="100" step="1" />
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-label" data-i18n="secQuota">生态应用联动 · 什亭额度挂件</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title qw-title-row">
              <span data-i18n="qwTitle">阿罗娜 / 普拉娜 桌面额度挂件</span>
              <span class="qw-status-badge" id="quotaWidgetBadge"></span>
            </div>
            <div class="row-desc" id="quotaWidgetDesc">独立可选桌面伴生应用（不装不影响本主题）：自动同步日夜主题，实时查看额度与双语互动</div>
          </div>
          <button class="btn is-off" id="toggleQuotaWidgetBtn">下载独立应用</button>
        </div>
        <div class="fx-sub-wrap" id="quotaWidgetSubWrap" style="display:none;">
          <div class="seg-group" id="quotaCharModeGroup" style="grid-template-columns:repeat(3,1fr);">
            <button class="seg-btn" data-qw-char="auto" data-i18n="qwCharAuto">跟随日夜</button>
            <button class="seg-btn" data-qw-char="arona" data-i18n="qwCharArona">始终阿罗娜</button>
            <button class="seg-btn" data-qw-char="plana" data-i18n="qwCharPlana">始终普拉娜</button>
          </div>
          <div class="seg-group" id="quotaDisplayModeGroup" style="grid-template-columns:repeat(2,1fr);margin-bottom:4px;">
            <button class="seg-btn" data-qw-display="host" data-i18n="qwDisplayHost">窗口内嵌显示</button>
            <button class="seg-btn" data-qw-display="desktop" data-i18n="qwDisplayDesktop">桌面常驻置顶</button>
          </div>
          <div class="row-desc" style="padding:2px 4px 0;" data-i18n="qwMoreHint">更多详细设置（尺寸、双语语音、表情包、三端自启与额度监控）请在独立桌面挂件右键菜单或设置面板中调整。</div>
        </div>
      </div>

      <div class="section">
        <div class="section-label" data-i18n="secUpdate">版本与自动更新</div>
        <div class="update-banner" id="updatePendingBanner">
          <div class="row-info">
            <div class="update-banner-title" id="updatePendingTitle">新版本已就绪</div>
            <div class="update-banner-notes" id="updatePendingNotes"></div>
          </div>
          <button class="btn" id="relaunchNowBtn" data-i18n="relaunchNow">立即重启生效</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title"><span data-i18n="currentVerPrefix">当前版本：</span><span id="currentVersionText">v1.8.3</span></div>
            <div class="row-desc" id="updateStatusDesc">上次检查：尚未检查</div>
          </div>
          <button class="btn" id="checkUpdateBtn">检查更新</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title"><span data-i18n="asarPrefix">ASAR 引导层：</span><span id="asarStatusText">已注入</span></div>
            <div class="row-desc" id="asarRepairDesc">客户端更新覆盖 app.asar 后，可一键重新注入引导层（保留现有配置）</div>
          </div>
          <button class="btn" id="repairAsarBtn">修复ASAR引导</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title" data-i18n="autoUpdateTitle">每 12 小时自动检查更新</div>
            <div class="row-desc" data-i18n="autoUpdateDesc">后台静默拉取轻量主题包并弹窗提醒重启生效</div>
          </div>
          <button class="btn" id="toggleAutoUpdateBtn"></button>
        </div>
        <div class="row" style="flex-direction:column;align-items:stretch;gap:4px;">
          <div class="row-info">
            <div class="row-title" data-i18n="mirrorTitle">GitHub 镜像前缀</div>
            <div class="row-desc" data-i18n="mirrorDesc">留空使用系统代理直连；国内可填入加速前缀（如 https://gh-proxy.com/）</div>
          </div>
          <div class="mirror-row">
            <input type="text" class="text-input" id="mirrorPrefixInput" data-i18n-placeholder="mirrorPlaceholder" placeholder="留空直连，如 https://gh-proxy.com/" />
            <button class="btn" id="saveMirrorBtn" data-i18n="saveBtn">保存</button>
          </div>
        </div>
      </div>

      <div class="footer" data-i18n="footerModal">按 Esc 或点击空白区域关闭</div>
    </div>
  </div>

  <script>
    const uiLocale = ${safeUiLocale};
    const I18N = {
      zh: {
        headerTitle: "SHITTIM CHEST OS // 控制面板",
        shortcutPrefix: "快捷键：",
        devBadge: "DEV 热加载",
        closeTitle: "关闭 (Esc)",
        secBoot: "启动动画",
        bootTitle: "自动播放启动动画",
        bootDesc: "启动或新建窗口时自动显示启动动画",
        secTheme: "主题与背景",
        modeAuto: "跟随主题",
        modeDay: "指定白天",
        modeNight: "指定黑夜",
        modeOff: "关闭背景",
        bgOpacityLabel: "阿罗娜背景透明度（实时预览）",
        uiOpacityLabel: "UI 组件背景透明度（侧边栏 / Overview / 输入框 / 气泡）",
        glassTitle: "磨砂质感",
        glassDesc: "标准为分层磨砂玻璃；轻量关闭模糊以获最高帧率",
        glassStandard: "标准磨砂",
        glassLite: "轻量无模糊",
        secDecor: "对话外观与装饰",
        avatarTitle: "显示 Arona/Plana 头像",
        avatarDesc: "在 AI 回复上方显示光环头像与斜切模型标签",
        customAvatarTitle: "自定义头像",
        customAvatarDesc: "开启本功能会禁用主题自带的头像",
        customAvatarDisabledDesc: "开启本功能会禁用主题自带的头像（请先在插件页启用对话头像插件）",
        customAvatarNotInstalled: "未安装 · 前往下载",
        pluginDisabled: "插件已禁用",
        doodlesTitle: "界面与输入框手绘涂鸦",
        doodlesDesc: "在底部输入框四周及二级菜单、设置与弹窗界面点缀手绘蜡笔涂鸦",
        decorTitle: "双翼徽章与几何装饰",
        decorDesc: "显示顶栏日夜横幅、夏莱/联邦学生会双翼水印与几何角纹",
        animTitle: "界面动效与性能",
        animOff: "静态关闭",
        animLite: "仅悬停",
        animSmart: "智能休眠",
        animFull: "仅后台休眠",
        animUnleashed: "制约解除",
        animDescOff: "关闭侧栏漂移与首页徽标呼吸动效，保留静态装饰（常态 0% GPU）",
        animDescLite: "侧栏仅指针悬停时播放漂移，首页徽标静态显示（非悬停 0% GPU）",
        animDescSmart: "前台活跃时完整播放，失焦立即休眠且无操作 5 秒后自动休眠（推荐）",
        animDescFull: "前台全时流畅播放，仅窗口失焦或隐藏时暂停休眠",
        animDescUnleashed: "完全解除所有限制，展示所有效果",
        secFx: "鼠标特效与光标拖尾",
        fxEnableTitle: "启用蔚蓝档案鼠标特效",
        fxEnableDesc: "点击溶解圆环、碎片爆发与光标拖尾（WebGL2 优先，静止零占用）",
        fxClickTitle: "点击特效",
        fxClickDesc: "点击界面时触发圆环扩散、中心光盘与几何碎片",
        fxTrailTitle: "光标拖尾",
        fxTrailDesc: "沿鼠标滑动轨迹绘制渐隐光带",
        fxAlwaysTitle: "常驻拖尾",
        fxAlwaysDesc: "关闭时按住拖动触发（还原游戏）；开启后移动鼠标即显示",
        fxAlwaysOn: "移动常驻",
        fxAlwaysOff: "按住拖动",
        fxColorAuto: "跟随日夜",
        fxColorArona: "经典蓝",
        fxColorPlana: "普拉娜紫",
        fxColorCustom: "自定义",
        fxCustomColorLabel: "自定义特效色",
        fxScaleLabel: "特效缩放",
        fxOpacityLabel: "特效透明度",
        secQuota: "生态应用联动 · 什亭额度挂件",
        qwTitle: "阿罗娜 / 普拉娜 桌面额度挂件",
        qwDownloadBtn: "下载独立应用",
        qwDescNotInstalled: "独立可选桌面伴生应用（不装不影响本主题）：自动同步日夜主题，实时查看额度与双语互动",
        qwDescLegacyDisabled: "检测到旧版挂件插件已禁用，建议启用或升级至独立桌面应用",
        qwBadgeLegacy: "旧版插件",
        qwBtnEnabled: "挂件已启用",
        qwBtnHidden: "挂件已隐藏",
        qwBadgeRunning: "运行中",
        qwBadgeConfigured: "已配置 · 未运行",
        qwBadgeLinked: "已联动",
        qwDescRunning: "独立桌面应用运行中，已与日夜主题自动联动 · 下方快捷调节实时热生效",
        qwDescStandalone: "已检测到本机独立应用配置，下方快捷调节已持久化，启动桌面挂件后自动生效",
        qwDescLinked: "已与挂件配置双向同步 · 快捷键 Ctrl+Alt+S 随时唤回",
        qwCharAuto: "跟随日夜",
        qwCharArona: "始终阿罗娜",
        qwCharPlana: "始终普拉娜",
        qwDisplayHost: "窗口内嵌显示",
        qwDisplayDesktop: "桌面常驻置顶",
        qwMoreHint: "更多详细设置（尺寸、双语语音、表情包、三端自启与额度监控）请在独立桌面挂件右键菜单或设置面板中调整。",
        secUpdate: "版本与自动更新",
        relaunchNow: "立即重启生效",
        currentVerPrefix: "当前版本：",
        asarPrefix: "ASAR 引导层：",
        autoUpdateTitle: "每 12 小时自动检查更新",
        autoUpdateDesc: "后台静默拉取轻量主题包并弹窗提醒重启生效",
        mirrorTitle: "GitHub 镜像前缀",
        mirrorDesc: "留空使用系统代理直连；国内可填入加速前缀（如 https://gh-proxy.com/）",
        mirrorPlaceholder: "留空直连，如 https://gh-proxy.com/",
        saveBtn: "保存",
        footerModal: "按 Esc 或点击空白区域关闭",
        enabled: "已启用",
        disabled: "已禁用",
        timeNever: "尚未检查",
        timeJustNow: "刚刚",
        timeMinsAgo: "{n} 分钟前",
        timeHoursAgo: "{n} 小时前",
        timeDaysAgo: "{n} 天前",
        lastCheckPrefix: "上次检查：",
        updateReadyTitle: "新版本 v{ver} 已准备就绪",
        updateReadyNotes: "主题资源已完成校验，重启 Antigravity 后立即生效。",
        asarReadyTitle: "ASAR 引导修复已就绪",
        asarStagedNotes: "补丁已暂存至插件目录，点击「立即重启生效」将自动释放文件锁并完成替换。",
        asarInjectedNotes: "ASAR 引导层已重新注入，重启 Antigravity 后立即生效。",
        checkUpdateBtn: "检查更新",
        checkingUpdateBtn: "检查中...",
        asarStagedStatus: "待重启完成替换",
        asarPatchedStatus: "已注入",
        asarUnpatchedStatus: "未注入（需修复）",
        asarMissingStatus: "未检测到 app.asar",
        asarDefaultDesc: "客户端更新覆盖 app.asar 后，可一键重新注入引导层（保留现有配置）",
        repairAsarBtn: "修复ASAR引导",
        repairingAsarBtn: "修复中...",
        hintCheckingUpdate: "正在连接 GitHub Release 检查更新...",
        hintRepairing: "正在检测并重注入 Antigravity app.asar 引导层...",
        hintAutoUpdateOn: "已开启每 12 小时自动检查更新",
        hintAutoUpdateOff: "已关闭自动检查更新",
        hintMirrorSaved: "已保存 GitHub 镜像前缀",
        hintMirrorCleared: "已恢复直连（无镜像前缀）"
      },
      ja: {
        headerTitle: "SHITTIM CHEST OS // コントロールパネル",
        shortcutPrefix: "ショートカット：",
        devBadge: "DEV ホットリロード",
        closeTitle: "閉じる (Esc)",
        secBoot: "起動アニメーション",
        bootTitle: "起動アニメーションを自動再生",
        bootDesc: "起動時や新しいウィンドウ作成時に自動で起動演出を再生します",
        secTheme: "テーマと背景",
        modeAuto: "テーマ連動",
        modeDay: "昼（アロナ）",
        modeNight: "夜（プラナ）",
        modeOff: "背景オフ",
        bgOpacityLabel: "アロナ教室の背景不透明度（リアルタイム）",
        uiOpacityLabel: "UI コンポーネント不透明度（サイドバー / Overview / 入力欄 / 吹き出し）",
        glassTitle: "すりガラス質感",
        glassDesc: "標準は多層すりガラス；軽量はぼかしを無効化しフレームレートを優先",
        glassStandard: "標準ガラス",
        glassLite: "軽量（ぼかし無）",
        secDecor: "チャット外観と装飾",
        avatarTitle: "アロナ / プラナのアバターを表示",
        avatarDesc: "AI の返信上部にヘイロー付きアバターと斜めモデルバッジを表示",
        customAvatarTitle: "カスタムアバター",
        customAvatarDesc: "有効にするとテーマ内蔵のアバターは自動的にオフになります",
        customAvatarDisabledDesc: "有効にするとテーマ内蔵アバターはオフになります（先にプラグイン一覧で有効化してください）",
        customAvatarNotInstalled: "未導入 · 入手する",
        pluginDisabled: "プラグイン無効",
        doodlesTitle: "UI・入力欄の手描きクレヨン落書き",
        doodlesDesc: "入力欄の周囲やメニュー、設定・ポップアップに手描きクレヨン装飾を追加",
        decorTitle: "双翼エンブレムと幾何学装飾",
        decorDesc: "トップバーの昼夜バナー、シャーレ／連邦生徒会の透かしと角飾りを表示",
        animTitle: "UI アニメーションと省電力",
        animOff: "静的オフ",
        animLite: "ホバーのみ",
        animSmart: "スマート休止",
        animFull: "背面のみ休止",
        animUnleashed: "制約解除",
        animDescOff: "サイドバー浮遊とホームロゴの呼吸アニメを停止（常時 GPU 負荷 0%）",
        animDescLite: "サイドバーはホバー時のみ再生、ホームロゴは静止表示（非ホバー 0% GPU）",
        animDescSmart: "アクティブ時にフル再生、非アクティブ時や 5 秒無操作で自動休止（推奨）",
        animDescFull: "前面表示中は常時滑らかに再生し、非アクティブ・非表示時のみ一時停止",
        animDescUnleashed: "すべての制限を解除し、全エフェクトを常時フル表示します",
        secFx: "カーソルエフェクトと軌跡",
        fxEnableTitle: "ブルアカ風カーソルエフェクトを有効化",
        fxEnableDesc: "クリック波紋・破片バースト・光の軌跡（WebGL2 優先、静止時負荷ゼロ）",
        fxClickTitle: "クリック演出",
        fxClickDesc: "クリック時に波紋リング・中心ディスク・幾何学破片を再生",
        fxTrailTitle: "カーソル軌跡",
        fxTrailDesc: "ポインターの移動に沿ってフェードする光の帯を描画",
        fxAlwaysTitle: "常時軌跡表示",
        fxAlwaysDesc: "オフ時はドラッグ中のみ表示（ゲーム準拠）；オン時は移動のみで表示",
        fxAlwaysOn: "常時表示",
        fxAlwaysOff: "ドラッグ時のみ",
        fxColorAuto: "昼夜連動",
        fxColorArona: "アロナブルー",
        fxColorPlana: "プラナパープル",
        fxColorCustom: "カスタム",
        fxCustomColorLabel: "カスタム演出カラー",
        fxScaleLabel: "エフェクト倍率",
        fxOpacityLabel: "エフェクト不透明度",
        secQuota: "連携アプリ · シッテムの箱 クォータウィジェット",
        qwTitle: "アロナ / プラナ デスクトップウィジェット",
        qwDownloadBtn: "単体アプリを入手",
        qwDescNotInstalled: "任意のデスクトップ連携アプリ（未導入でも本テーマに影響なし）：昼夜テーマ連動・残量確認・ボイス反応",
        qwDescLegacyDisabled: "旧版プラグインが無効です。有効化するか単体デスクトップ版へ更新してください",
        qwBadgeLegacy: "旧版プラグイン",
        qwBtnEnabled: "ウィジェット表示中",
        qwBtnHidden: "ウィジェット非表示",
        qwBadgeRunning: "起動中",
        qwBadgeConfigured: "設定済 · 停止中",
        qwBadgeLinked: "連携中",
        qwDescRunning: "単体アプリ起動中・昼夜テーマ自動連動中 · 下の設定がリアルタイム反映されます",
        qwDescStandalone: "単体アプリの設定を検出しました。変更は保存され、アプリ起動後に自動反映されます",
        qwDescLinked: "ウィジェット設定と双方向同期中 · Ctrl+Alt+S でいつでも呼び出せます",
        qwCharAuto: "昼夜連動",
        qwCharArona: "常にアロナ",
        qwCharPlana: "常にプラナ",
        qwDisplayHost: "ウィンドウ内埋め込み",
        qwDisplayDesktop: "デスクトップ最前面",
        qwMoreHint: "サイズ・ボイス・スタンプ・自動起動などの詳細設定は単体ウィジェットの右クリックメニューまたは設定画面で行えます。",
        secUpdate: "バージョンと自動更新",
        relaunchNow: "今すぐ再起動",
        currentVerPrefix: "現在のバージョン：",
        asarPrefix: "ASAR ローダー：",
        autoUpdateTitle: "12 時間ごとに自動更新を確認",
        autoUpdateDesc: "バックグラウンドで軽量テーマパックを取得し、再起動を案内します",
        mirrorTitle: "GitHub ミラー接頭辞",
        mirrorDesc: "空欄でシステムプロキシ／直接接続；プロキシ接頭辞も指定可能（例: https://gh-proxy.com/）",
        mirrorPlaceholder: "空欄で直接接続（例: https://gh-proxy.com/）",
        saveBtn: "保存",
        footerModal: "Esc キーまたは余白クリックで閉じる",
        enabled: "有効",
        disabled: "無効",
        timeNever: "未確認",
        timeJustNow: "たった今",
        timeMinsAgo: "{n} 分前",
        timeHoursAgo: "{n} 時間前",
        timeDaysAgo: "{n} 日前",
        lastCheckPrefix: "前回の確認：",
        updateReadyTitle: "新バージョン v{ver} の準備ができました",
        updateReadyNotes: "テーマリソースの検証が完了しました。Antigravity を再起動すると適用されます。",
        asarReadyTitle: "ASAR ローダー修復の準備完了",
        asarStagedNotes: "パッチをプラグインフォルダへ退避しました。「今すぐ再起動」でロック解除と置換を完了します。",
        asarInjectedNotes: "ASAR ローダーを再注入しました。Antigravity を再起動すると適用されます。",
        checkUpdateBtn: "更新を確認",
        checkingUpdateBtn: "確認中...",
        asarStagedStatus: "再起動待ち",
        asarPatchedStatus: "注入済み",
        asarUnpatchedStatus: "未注入（要修復）",
        asarMissingStatus: "app.asar 未検出",
        asarDefaultDesc: "本体更新で app.asar が上書きされた場合、設定を保持したままワンクリックで再注入できます",
        repairAsarBtn: "ASAR を修復",
        repairingAsarBtn: "修復中...",
        hintCheckingUpdate: "GitHub Release へ接続して更新を確認中...",
        hintRepairing: "Antigravity の app.asar を検査してローダーを再注入中...",
        hintAutoUpdateOn: "12 時間ごとの自動更新確認を有効にしました",
        hintAutoUpdateOff: "自動更新確認を無効にしました",
        hintMirrorSaved: "GitHub ミラー接頭辞を保存しました",
        hintMirrorCleared: "直接接続（ミラーなし）に戻しました"
      },
      en: {
        headerTitle: "SHITTIM CHEST OS // Control Panel",
        shortcutPrefix: "Shortcut: ",
        devBadge: "DEV Hot Reload",
        closeTitle: "Close (Esc)",
        secBoot: "Boot Animation",
        bootTitle: "Auto-Play Boot Animation",
        bootDesc: "Automatically play the startup animation when launching or opening a new window",
        secTheme: "Theme & Background",
        modeAuto: "Follow Theme",
        modeDay: "Day (Arona)",
        modeNight: "Night (Plana)",
        modeOff: "Off",
        bgOpacityLabel: "Classroom Background Opacity (Live)",
        uiOpacityLabel: "UI Surface Opacity (Sidebar / Overview / Composer / Bubbles)",
        glassTitle: "Frosted Glass",
        glassDesc: "Standard layered frosted glass; Lite disables blur for maximum FPS",
        glassStandard: "Standard",
        glassLite: "Lite (No Blur)",
        secDecor: "Chat Appearance & Decor",
        avatarTitle: "Show Arona/Plana Avatar",
        avatarDesc: "Display halo avatar and skewed model badge above assistant replies",
        customAvatarTitle: "Custom Avatar",
        customAvatarDesc: "Enabling this disables the built-in theme avatar",
        customAvatarDisabledDesc: "Enabling this disables the built-in avatar (enable the Custom Avatar plugin first)",
        customAvatarNotInstalled: "Not Installed · Get",
        pluginDisabled: "Plugin Disabled",
        doodlesTitle: "UI & Composer Crayon Doodles",
        doodlesDesc: "Add hand-drawn crayon doodles around the composer, menus, settings, and popups",
        decorTitle: "Wing Emblems & Geometric Decor",
        decorDesc: "Show topbar day/night banner, Schale/GSC wing watermark, and corner accents",
        animTitle: "UI Motion & Performance",
        animOff: "Static Off",
        animLite: "Hover Only",
        animSmart: "Smart Sleep",
        animFull: "Bg Sleep",
        animUnleashed: "Limit Break",
        animDescOff: "Disable sidebar drift & home emblem breathing, keeping static decor (0% idle GPU)",
        animDescLite: "Play sidebar drift only on pointer hover; home emblem stays static (0% non-hover GPU)",
        animDescSmart: "Full motion while active; sleeps on blur or after 5s idle (Recommended)",
        animDescFull: "Continuous smooth motion in foreground; pauses when unfocused or hidden",
        animDescUnleashed: "Remove all throttling limits and display every effect continuously",
        secFx: "Cursor FX & Trail",
        fxEnableTitle: "Enable Blue Archive Cursor FX",
        fxEnableDesc: "Click rings, shard bursts & pointer trail (WebGL2 first, zero idle cost)",
        fxClickTitle: "Click Effects",
        fxClickDesc: "Trigger expanding rings, core disc & geometric shards on click",
        fxTrailTitle: "Cursor Trail",
        fxTrailDesc: "Draw a fading ribbon trail along cursor movement",
        fxAlwaysTitle: "Always-On Trail",
        fxAlwaysDesc: "Off: drag-only (game-accurate); On: show trail on any mouse move",
        fxAlwaysOn: "Always On",
        fxAlwaysOff: "Drag Only",
        fxColorAuto: "Auto",
        fxColorArona: "Arona Blue",
        fxColorPlana: "Plana Purple",
        fxColorCustom: "Custom",
        fxCustomColorLabel: "Custom FX Color",
        fxScaleLabel: "FX Scale",
        fxOpacityLabel: "FX Opacity",
        secQuota: "Companion App · Shittim Quota Widget",
        qwTitle: "Arona / Plana Desktop Quota Widget",
        qwDownloadBtn: "Download App",
        qwDescNotInstalled: "Optional standalone desktop companion: auto-syncs day/night theme with live quota & bilingual lines",
        qwDescLegacyDisabled: "Legacy widget plugin is disabled; enable it or upgrade to the standalone desktop app",
        qwBadgeLegacy: "Legacy Plugin",
        qwBtnEnabled: "Widget Shown",
        qwBtnHidden: "Widget Hidden",
        qwBadgeRunning: "Running",
        qwBadgeConfigured: "Configured · Idle",
        qwBadgeLinked: "Linked",
        qwDescRunning: "Standalone app running and synced with day/night theme · Changes apply live",
        qwDescStandalone: "Standalone config detected · Changes are saved and apply when the widget launches",
        qwDescLinked: "Two-way synced with widget config · Press Ctrl+Alt+S anytime to summon",
        qwCharAuto: "Auto",
        qwCharArona: "Always Arona",
        qwCharPlana: "Always Plana",
        qwDisplayHost: "Embed in Window",
        qwDisplayDesktop: "Pin on Desktop",
        qwMoreHint: "For size, voice lines, stickers, auto-start & quota alerts, use the standalone widget's tray/settings menu.",
        secUpdate: "Version & Auto-Update",
        relaunchNow: "Relaunch Now",
        currentVerPrefix: "Current Version: ",
        asarPrefix: "ASAR Loader: ",
        autoUpdateTitle: "Auto-Check Updates Every 12h",
        autoUpdateDesc: "Silently fetch lightweight runtime updates in the background and prompt to relaunch",
        mirrorTitle: "GitHub Mirror Prefix",
        mirrorDesc: "Leave empty for direct/system proxy, or set a mirror prefix (e.g. https://gh-proxy.com/)",
        mirrorPlaceholder: "Direct by default, e.g. https://gh-proxy.com/",
        saveBtn: "Save",
        footerModal: "Press Esc or click outside to close",
        enabled: "Enabled",
        disabled: "Disabled",
        timeNever: "Never",
        timeJustNow: "Just now",
        timeMinsAgo: "{n}m ago",
        timeHoursAgo: "{n}h ago",
        timeDaysAgo: "{n}d ago",
        lastCheckPrefix: "Last checked: ",
        updateReadyTitle: "Version v{ver} is Ready",
        updateReadyNotes: "Theme assets verified. Relaunch Antigravity to apply immediately.",
        asarReadyTitle: "ASAR Loader Repair Ready",
        asarStagedNotes: "Patch staged in plugin folder. Click 'Relaunch Now' to swap safely.",
        asarInjectedNotes: "ASAR loader re-injected. Relaunch Antigravity to apply immediately.",
        checkUpdateBtn: "Check Updates",
        checkingUpdateBtn: "Checking...",
        asarStagedStatus: "Pending Relaunch",
        asarPatchedStatus: "Injected",
        asarUnpatchedStatus: "Not Injected (Needs Repair)",
        asarMissingStatus: "app.asar Not Found",
        asarDefaultDesc: "After an Antigravity update overwrites app.asar, re-inject the loader in one click (keeps settings)",
        repairAsarBtn: "Repair ASAR",
        repairingAsarBtn: "Repairing...",
        hintCheckingUpdate: "Connecting to GitHub Releases to check for updates...",
        hintRepairing: "Inspecting and re-injecting Antigravity app.asar loader...",
        hintAutoUpdateOn: "Enabled auto-update checks every 12 hours",
        hintAutoUpdateOff: "Disabled automatic update checks",
        hintMirrorSaved: "Saved GitHub mirror prefix",
        hintMirrorCleared: "Restored direct connection (no mirror prefix)"
      }
    };
    const t = (key, vars) => {
      const dict = I18N[uiLocale] || I18N.en;
      let text = (dict && dict[key]) || I18N.en[key] || key;
      if (vars && typeof vars === "object") {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replaceAll("{" + k + "}", String(v));
        }
      }
      return text;
    };
    const applyStaticI18n = () => {
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (key) el.textContent = t(key);
      });
      document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
        const key = el.getAttribute("data-i18n-placeholder");
        if (key) el.setAttribute("placeholder", t(key));
      });
      document.querySelectorAll("[data-i18n-title]").forEach((el) => {
        const key = el.getAttribute("data-i18n-title");
        if (key) el.setAttribute("title", t(key));
      });
    };
    const state = ${safeCfg};
    let customAvatar = ${safeCustomAvatar};
    let quotaWidget = ${safeQuotaWidget};
    let updateState = ${safeUpdateState};
    let updateStatusHint = "";
    let isCheckingUpdate = false;
    let asarStatus = { exists: true, patched: true, loaderVersion: null, appVersion: null, pendingStagedRepair: false };
    let asarRepairHint = "";
    let isRepairingAsar = false;
    let asarRepairNeedsRelaunch = false;
    let hostIsDark = ${safeHostIsDark};
    window.__shittimSyncHostTheme = (nextHostIsDark) => {
      if (typeof nextHostIsDark === "boolean" && nextHostIsDark !== hostIsDark) {
        hostIsDark = nextHostIsDark;
        renderState();
      }
    };
    window.__shittimSyncConfig = (nextCfg) => {
      if (nextCfg && typeof nextCfg === "object") {
        Object.assign(state, nextCfg);
        renderState();
      }
    };
    window.__shittimSyncUpdateState = (nextUpdateState, nextHint) => {
      if (nextUpdateState && typeof nextUpdateState === "object") {
        updateState = nextUpdateState;
      }
      if (typeof nextHint === "string") {
        updateStatusHint = nextHint;
      }
      isCheckingUpdate = false;
      renderUpdateSection();
    };
    window.__shittimSyncAsarState = (nextAsarStatus, nextHint, needsRelaunch) => {
      if (nextAsarStatus && typeof nextAsarStatus === "object") {
        asarStatus = Object.assign({}, asarStatus, nextAsarStatus);
      }
      if (typeof nextHint === "string") {
        asarRepairHint = nextHint;
      }
      if (typeof needsRelaunch === "boolean") {
        asarRepairNeedsRelaunch = needsRelaunch;
      }
      isRepairingAsar = false;
      renderUpdateSection();
    };
    const panelAssetBank = {
      bannerDay: "",
      bannerNight: "",
      clueBrDay: "",
      clueBrNight: ""
    };

    const sendCmd = (cmd, payload = {}) => {
      console.log("__SHITTIM_CMD__:" + JSON.stringify({ cmd, ...payload }));
    };

    const resolveIsNight = () => (
      state.backgroundMode === "night" ? true : state.backgroundMode === "day" ? false : hostIsDark
    );

    const syncPanelVisualAssets = () => {
      const isNight = resolveIsNight();
      const showDecor = state.showThemeDecorations !== false;
      const bannerEl = document.getElementById("headerBannerImg");
      const panelEl = document.getElementById("panelCard");

      if (bannerEl) {
        const bannerUrl = showDecor ? (isNight ? panelAssetBank.bannerNight : panelAssetBank.bannerDay) : "";
        bannerEl.style.backgroundImage = bannerUrl ? 'url("' + bannerUrl + '")' : "none";
        bannerEl.style.opacity = bannerUrl ? "0.92" : "0";
      }
      if (panelEl) {
        const clueUrl = showDecor ? (isNight ? panelAssetBank.clueBrNight : panelAssetBank.clueBrDay) : "";
        panelEl.style.backgroundImage = clueUrl ? 'url("' + clueUrl + '")' : "none";
      }
    };

    window.__shittimSetPanelAssets = (assets) => {
      if (!assets) return;
      if (assets.schaleUrl) {
        const iconEl = document.getElementById("schaleIcon");
        iconEl.style.display = "block";
        iconEl.style.webkitMaskImage = 'url("' + assets.schaleUrl + '")';
        iconEl.style.maskImage = 'url("' + assets.schaleUrl + '")';
      }

      const loadImg = (url, cb, onErr) => {
        if (!url) {
          if (onErr) onErr();
          return;
        }
        const img = new Image();
        img.onload = () => cb(img);
        img.onerror = () => { if (onErr) onErr(); };
        img.src = url;
      };

      /* 白天控制面板头部使用 BattlePass_2（与夜间 BattlePass_1 严格对称） */
      loadImg(assets.battlePass2Url, (img) => {
        try {
          const cvs = document.createElement("canvas");
          cvs.width = 524;
          cvs.height = 70;
          const ctx = cvs.getContext("2d");
          if (!ctx) return;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const exact = iw >= 550 && ih >= 90;
          ctx.drawImage(img, exact ? 16 : 0, exact ? 18 : 0, exact ? 524 : iw, exact ? 70 : ih, 0, 0, 524, 70);
          panelAssetBank.bannerDay = cvs.toDataURL("image/png");
          syncPanelVisualAssets();
        } catch (_) {}
      });

      loadImg(assets.battlePassUrl, (img) => {
        try {
          const cvs = document.createElement("canvas");
          cvs.width = 524;
          cvs.height = 78;
          const ctx = cvs.getContext("2d");
          if (!ctx) return;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const exact = iw >= 550 && ih >= 90;
          ctx.drawImage(img, exact ? 16 : 0, exact ? 10 : 0, exact ? 524 : iw, exact ? 78 : ih, 0, 0, 524, 78);
          panelAssetBank.bannerNight = cvs.toDataURL("image/png");
          syncPanelVisualAssets();
        } catch (_) {}
      });

      loadImg(assets.clueDecoUrl, (img) => {
        const makeClue = (fillStyle) => {
          try {
            const cvs = document.createElement("canvas");
            cvs.width = 320;
            cvs.height = 258;
            const ctx = cvs.getContext("2d");
            if (!ctx) return "";
            ctx.translate(320, 258);
            ctx.rotate(Math.PI);
            ctx.drawImage(img, 0, 0, 320, 258);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = "source-in";
            ctx.fillStyle = fillStyle;
            ctx.fillRect(0, 0, 320, 258);
            return cvs.toDataURL("image/png");
          } catch (_) {
            return "";
          }
        };
        panelAssetBank.clueBrDay = makeClue("rgba(18, 138, 250, 0.42)");
        panelAssetBank.clueBrNight = makeClue("rgba(194, 168, 255, 0.40)");
        syncPanelVisualAssets();
      });
    };

    const syncThemeAttr = () => {
      document.documentElement.setAttribute("data-theme", resolveIsNight() ? "night" : "day");
    };

    const syncPanelCursorFx = () => {
      if (!window.__shittimCursorFx) return;
      window.__shittimCursorFx.apply({
        enabled: state.cursorFxEnabled !== false,
        clickEnabled: state.cursorFxClickEnabled !== false,
        trailEnabled: state.cursorFxTrailEnabled !== false,
        trailAlways: Boolean(state.cursorFxTrailAlways),
        colorMode: state.cursorFxColorMode || "auto",
        customColor: state.cursorFxCustomColor || "#4ca7ff",
        scale: Number.isFinite(Number(state.cursorFxScale)) ? Number(state.cursorFxScale) : 1.0,
        opacity: Number.isFinite(Number(state.cursorFxOpacity)) ? Number(state.cursorFxOpacity) : 0.90,
        isNight: resolveIsNight(),
        lazy: true,
      });
    };
    window.__shittimSyncCursorFx = syncPanelCursorFx;

    const renderState = () => {
      syncThemeAttr();
      syncPanelVisualAssets();
      syncPanelCursorFx();
      document.getElementById("shortcutLabel").textContent = state.shortcut || "Ctrl+Shift+A";

      const toggleBtn = document.getElementById("toggleBootBtn");
      toggleBtn.textContent = state.bootEnabled ? t("enabled") : t("disabled");
      toggleBtn.classList.toggle("is-off", !state.bootEnabled);

      const toggleGlassBtn = document.getElementById("toggleGlassBtn");
      const isLite = state.glassLevel === "lite";
      toggleGlassBtn.textContent = isLite ? t("glassLite") : t("glassStandard");
      toggleGlassBtn.classList.toggle("is-off", isLite);

      const toggleAvatarBtn = document.getElementById("toggleAvatarBtn");
      const avatarOn = state.showGeminiAvatar !== false;
      toggleAvatarBtn.textContent = avatarOn ? t("enabled") : t("disabled");
      toggleAvatarBtn.classList.toggle("is-off", !avatarOn);

      const customAvatarBtn = document.getElementById("toggleCustomAvatarBtn");
      const customAvatarDesc = document.getElementById("customAvatarDesc");
      if (customAvatarBtn && customAvatarDesc) {
        if (!customAvatar.installed) {
          customAvatarBtn.textContent = t("customAvatarNotInstalled");
          customAvatarBtn.classList.add("is-off");
          customAvatarBtn.disabled = false;
          customAvatarDesc.textContent = t("customAvatarDesc");
        } else if (!customAvatar.pluginEnabled) {
          customAvatarBtn.textContent = t("pluginDisabled");
          customAvatarBtn.classList.add("is-off");
          customAvatarBtn.disabled = true;
          customAvatarDesc.textContent = t("customAvatarDisabledDesc");
        } else {
          const cOn = Boolean(customAvatar.enabled);
          customAvatarBtn.textContent = cOn ? t("enabled") : t("disabled");
          customAvatarBtn.classList.toggle("is-off", !cOn);
          customAvatarBtn.disabled = false;
          customAvatarDesc.textContent = t("customAvatarDesc");
        }
      }

      const toggleDoodlesBtn = document.getElementById("toggleDoodlesBtn");
      const doodlesOn = state.showComposerDoodles !== false;
      toggleDoodlesBtn.textContent = doodlesOn ? t("enabled") : t("disabled");
      toggleDoodlesBtn.classList.toggle("is-off", !doodlesOn);

      const toggleDecorBtn = document.getElementById("toggleDecorBtn");
      const decorOn = state.showThemeDecorations !== false;
      toggleDecorBtn.textContent = decorOn ? t("enabled") : t("disabled");
      toggleDecorBtn.classList.toggle("is-off", !decorOn);

      const sidebarAnimDescMap = {
        off: t("animDescOff"),
        lite: t("animDescLite"),
        smart: t("animDescSmart"),
        full: t("animDescFull")
      };
      const sidebarAnimMode = ["off", "lite", "smart", "full", "unleashed"].includes(state.sidebarAnimation)
        ? state.sidebarAnimation
        : "smart";
      document.querySelectorAll("#sidebarAnimGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.sidebarAnim === sidebarAnimMode);
      });
      const sidebarAnimDescEl = document.getElementById("sidebarAnimDesc");
      if (sidebarAnimDescEl) {
        if (sidebarAnimMode === "unleashed") {
          sidebarAnimDescEl.classList.add("anim-warn-text");
          sidebarAnimDescEl.innerHTML = '<svg class="anim-warn-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.6L14.8 13.8H1.2L8 1.6Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/><path d="M8 5.6V9.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.7" r="0.85" fill="currentColor"/></svg><span></span>';
          sidebarAnimDescEl.querySelector("span").textContent = t("animDescUnleashed");
        } else {
          sidebarAnimDescEl.classList.remove("anim-warn-text");
          sidebarAnimDescEl.textContent = sidebarAnimDescMap[sidebarAnimMode] || sidebarAnimDescMap.smart;
        }
      }

      document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mode === state.backgroundMode);
      });

      const pct = Math.round((state.backgroundOpacity ?? 0.60) * 100);
      document.getElementById("opacityRange").value = String(pct);
      document.getElementById("opacityValue").textContent = pct + "%";

      const uiPct = Math.round((state.uiPanelOpacity ?? 0.88) * 100);
      document.getElementById("uiOpacityRange").value = String(uiPct);
      document.getElementById("uiOpacityValue").textContent = uiPct + "%";

      const fxEnabled = state.cursorFxEnabled !== false;
      const fxBtn = document.getElementById("toggleCursorFxBtn");
      fxBtn.textContent = fxEnabled ? t("enabled") : t("disabled");
      fxBtn.classList.toggle("is-off", !fxEnabled);
      document.getElementById("cursorFxSubWrap").classList.toggle("is-disabled", !fxEnabled);

      const fxClickOn = state.cursorFxClickEnabled !== false;
      const fxClickBtn = document.getElementById("toggleCursorClickBtn");
      fxClickBtn.textContent = fxClickOn ? t("enabled") : t("disabled");
      fxClickBtn.classList.toggle("is-off", !fxClickOn);

      const fxTrailOn = state.cursorFxTrailEnabled !== false;
      const fxTrailBtn = document.getElementById("toggleCursorTrailBtn");
      fxTrailBtn.textContent = fxTrailOn ? t("enabled") : t("disabled");
      fxTrailBtn.classList.toggle("is-off", !fxTrailOn);

      const fxTrailAlways = Boolean(state.cursorFxTrailAlways);
      const fxTrailAlwaysBtn = document.getElementById("toggleCursorTrailAlwaysBtn");
      fxTrailAlwaysBtn.textContent = fxTrailAlways ? t("fxAlwaysOn") : t("fxAlwaysOff");
      fxTrailAlwaysBtn.classList.toggle("is-off", !fxTrailAlways);

      const fxColorMode = state.cursorFxColorMode || "auto";
      document.querySelectorAll("#cursorColorModeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.fxColor === fxColorMode);
      });
      const fxCustomHex = typeof state.cursorFxCustomColor === "string" && /^#[0-9a-fA-F]{6}$/.test(state.cursorFxCustomColor)
        ? state.cursorFxCustomColor.toLowerCase()
        : "#4ca7ff";
      document.getElementById("cursorCustomColorRow").classList.toggle("visible", fxColorMode === "custom");
      document.getElementById("cursorCustomColorInput").value = fxCustomHex;
      document.getElementById("cursorCustomColorHex").textContent = fxCustomHex;

      const fxScalePct = Math.round((state.cursorFxScale ?? 1.0) * 100);
      document.getElementById("cursorScaleRange").value = String(fxScalePct);
      document.getElementById("cursorScaleValue").textContent = fxScalePct + "%";

      const fxOpacityPct = Math.round((state.cursorFxOpacity ?? 0.90) * 100);
      document.getElementById("cursorOpacityRange").value = String(fxOpacityPct);
      document.getElementById("cursorOpacityValue").textContent = fxOpacityPct + "%";

      const qwBtn = document.getElementById("toggleQuotaWidgetBtn");
      const qwDesc = document.getElementById("quotaWidgetDesc");
      const qwSub = document.getElementById("quotaWidgetSubWrap");
      const qwBadge = document.getElementById("quotaWidgetBadge");
      if (qwBtn && qwDesc && qwSub) {
        const verTag = quotaWidget.appVersion ? (" · v" + quotaWidget.appVersion) : "";
        if (!quotaWidget.installed) {
          qwBtn.textContent = t("qwDownloadBtn");
          qwBtn.classList.add("is-off");
          qwBtn.disabled = false;
          qwDesc.textContent = t("qwDescNotInstalled");
          qwSub.style.display = "none";
          if (qwBadge) {
            qwBadge.className = "qw-status-badge";
            qwBadge.textContent = "";
          }
        } else if (!quotaWidget.standalone && !quotaWidget.pluginEnabled) {
          qwBtn.textContent = t("pluginDisabled");
          qwBtn.classList.add("is-off");
          qwBtn.disabled = true;
          qwDesc.textContent = t("qwDescLegacyDisabled");
          qwSub.style.display = "none";
          if (qwBadge) {
            qwBadge.className = "qw-status-badge is-visible";
            qwBadge.textContent = t("qwBadgeLegacy");
          }
        } else {
          const qOn = Boolean(quotaWidget.enabled);
          const isRunning = Boolean(quotaWidget.running);
          const isStandalone = Boolean(quotaWidget.standalone);
          qwBtn.textContent = qOn ? t("qwBtnEnabled") : t("qwBtnHidden");
          qwBtn.classList.toggle("is-off", !qOn);
          qwBtn.disabled = false;
          if (qwBadge) {
            if (isRunning) {
              qwBadge.className = "qw-status-badge is-visible is-running";
              qwBadge.textContent = t("qwBadgeRunning") + verTag;
            } else if (isStandalone) {
              qwBadge.className = "qw-status-badge is-visible";
              qwBadge.textContent = t("qwBadgeConfigured") + verTag;
            } else {
              qwBadge.className = "qw-status-badge is-visible";
              qwBadge.textContent = t("qwBadgeLinked");
            }
          }
          qwDesc.textContent = isRunning
            ? t("qwDescRunning")
            : (isStandalone ? t("qwDescStandalone") : t("qwDescLinked"));
          qwSub.style.display = "block";
          qwSub.classList.toggle("is-disabled", !qOn);
          document.querySelectorAll("#quotaCharModeGroup .seg-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.qwChar === (quotaWidget.characterMode || "auto"));
          });
          document.querySelectorAll("#quotaDisplayModeGroup .seg-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.qwDisplay === (quotaWidget.displayMode || "host"));
          });
        }
      }
    };

    document.getElementById("closeBtn").addEventListener("click", () => sendCmd("close"));
    document.getElementById("toggleBootBtn").addEventListener("click", () => {
      state.bootEnabled = !state.bootEnabled;
      renderState();
      sendCmd("updateConfig", { bootEnabled: state.bootEnabled });
    });
    document.getElementById("toggleGlassBtn").addEventListener("click", () => {
      state.glassLevel = state.glassLevel === "lite" ? "standard" : "lite";
      renderState();
      sendCmd("updateConfig", { glassLevel: state.glassLevel });
    });
    document.getElementById("toggleAvatarBtn").addEventListener("click", () => {
      state.showGeminiAvatar = state.showGeminiAvatar === false;
      if (state.showGeminiAvatar && customAvatar.installed && customAvatar.pluginEnabled) {
        customAvatar.enabled = false;
      }
      renderState();
      sendCmd("updateConfig", { showGeminiAvatar: state.showGeminiAvatar });
    });
    document.getElementById("toggleCustomAvatarBtn").addEventListener("click", () => {
      if (!customAvatar.installed) {
        sendCmd("openCustomAvatarDownload");
        return;
      }
      if (!customAvatar.pluginEnabled) return;
      const nextEnabled = !customAvatar.enabled;
      customAvatar.enabled = nextEnabled;
      state.showGeminiAvatar = !nextEnabled;
      renderState();
      sendCmd("toggleCustomAvatar", { enabled: nextEnabled });
    });
    document.getElementById("toggleQuotaWidgetBtn").addEventListener("click", () => {
      if (!quotaWidget.installed) {
        sendCmd("openQuotaWidgetDownload");
        return;
      }
      if (!quotaWidget.pluginEnabled) return;
      const nextEnabled = !quotaWidget.enabled;
      quotaWidget.enabled = nextEnabled;
      renderState();
      sendCmd("updateQuotaWidget", { enabled: nextEnabled });
    });
    document.querySelectorAll("#quotaCharModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!quotaWidget.installed || !quotaWidget.pluginEnabled) return;
        quotaWidget.characterMode = btn.dataset.qwChar || "auto";
        renderState();
        sendCmd("updateQuotaWidget", { characterMode: quotaWidget.characterMode });
      });
    });
    document.querySelectorAll("#quotaDisplayModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!quotaWidget.installed || !quotaWidget.pluginEnabled) return;
        quotaWidget.displayMode = btn.dataset.qwDisplay || "host";
        renderState();
        sendCmd("updateQuotaWidget", { displayMode: quotaWidget.displayMode });
      });
    });
    document.getElementById("toggleDoodlesBtn").addEventListener("click", () => {
      state.showComposerDoodles = state.showComposerDoodles === false;
      renderState();
      sendCmd("updateConfig", { showComposerDoodles: state.showComposerDoodles });
    });
    document.getElementById("toggleDecorBtn").addEventListener("click", () => {
      state.showThemeDecorations = state.showThemeDecorations === false;
      renderState();
      sendCmd("updateConfig", { showThemeDecorations: state.showThemeDecorations });
    });
    document.querySelectorAll("#sidebarAnimGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMode = ["off", "lite", "smart", "full", "unleashed"].includes(btn.dataset.sidebarAnim)
          ? btn.dataset.sidebarAnim
          : "smart";
        state.sidebarAnimation = nextMode;
        renderState();
        sendCmd("updateConfig", { sidebarAnimation: state.sidebarAnimation });
      });
    });

    document.getElementById("toggleCursorFxBtn").addEventListener("click", () => {
      state.cursorFxEnabled = state.cursorFxEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxEnabled: state.cursorFxEnabled });
    });
    document.getElementById("toggleCursorClickBtn").addEventListener("click", () => {
      state.cursorFxClickEnabled = state.cursorFxClickEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxClickEnabled: state.cursorFxClickEnabled });
    });
    document.getElementById("toggleCursorTrailBtn").addEventListener("click", () => {
      state.cursorFxTrailEnabled = state.cursorFxTrailEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxTrailEnabled: state.cursorFxTrailEnabled });
    });
    document.getElementById("toggleCursorTrailAlwaysBtn").addEventListener("click", () => {
      state.cursorFxTrailAlways = !state.cursorFxTrailAlways;
      renderState();
      sendCmd("updateConfig", { cursorFxTrailAlways: state.cursorFxTrailAlways });
    });
    document.querySelectorAll("#cursorColorModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cursorFxColorMode = btn.dataset.fxColor || "auto";
        renderState();
        sendCmd("updateConfig", { cursorFxColorMode: state.cursorFxColorMode });
      });
    });
    const cursorCustomColorInput = document.getElementById("cursorCustomColorInput");
    cursorCustomColorInput.addEventListener("input", () => {
      const hex = String(cursorCustomColorInput.value || "#4ca7ff").toLowerCase();
      state.cursorFxCustomColor = hex;
      document.getElementById("cursorCustomColorHex").textContent = hex;
      syncPanelCursorFx();
      sendCmd("updateConfig", { cursorFxCustomColor: hex });
    });
    let pendingSliderCmd = null;
    let sliderCmdTimer = null;
    let lastSliderCmdAt = 0;
    const flushSliderCmd = () => {
      if (sliderCmdTimer) {
        clearTimeout(sliderCmdTimer);
        sliderCmdTimer = null;
      }
      if (!pendingSliderCmd) return;
      const batch = pendingSliderCmd;
      pendingSliderCmd = null;
      lastSliderCmdAt = Date.now();
      sendCmd("updateConfig", batch);
    };
    const scheduleSliderCmd = (partial) => {
      pendingSliderCmd = Object.assign(pendingSliderCmd || {}, partial);
      const waitMs = Math.max(0, 24 - (Date.now() - lastSliderCmdAt));
      if (waitMs === 0) {
        flushSliderCmd();
        return;
      }
      if (!sliderCmdTimer) {
        sliderCmdTimer = setTimeout(flushSliderCmd, waitMs);
      }
    };

    const cursorScaleRange = document.getElementById("cursorScaleRange");
    cursorScaleRange.addEventListener("input", () => {
      const pct = Number(cursorScaleRange.value);
      state.cursorFxScale = Math.round(pct) / 100;
      document.getElementById("cursorScaleValue").textContent = pct + "%";
      syncPanelCursorFx();
      scheduleSliderCmd({ cursorFxScale: state.cursorFxScale });
    });
    cursorScaleRange.addEventListener("change", flushSliderCmd);
    const cursorOpacityRange = document.getElementById("cursorOpacityRange");
    cursorOpacityRange.addEventListener("input", () => {
      const pct = Number(cursorOpacityRange.value);
      state.cursorFxOpacity = Math.round(pct) / 100;
      document.getElementById("cursorOpacityValue").textContent = pct + "%";
      syncPanelCursorFx();
      scheduleSliderCmd({ cursorFxOpacity: state.cursorFxOpacity });
    });
    cursorOpacityRange.addEventListener("change", flushSliderCmd);

    document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.backgroundMode = btn.dataset.mode;
        renderState();
        sendCmd("updateConfig", { backgroundMode: state.backgroundMode });
      });
    });

    const opacityRange = document.getElementById("opacityRange");
    opacityRange.addEventListener("input", () => {
      const pct = Number(opacityRange.value);
      state.backgroundOpacity = Math.round(pct) / 100;
      document.getElementById("opacityValue").textContent = pct + "%";
      scheduleSliderCmd({ backgroundOpacity: state.backgroundOpacity });
    });
    opacityRange.addEventListener("change", flushSliderCmd);

    const formatCheckTime = (ts) => {
      const n = Number(ts || 0);
      if (!n) return t("timeNever");
      const diffMin = Math.max(0, Math.floor((Date.now() - n) / 60000));
      if (diffMin < 1) return t("timeJustNow");
      if (diffMin < 60) return t("timeMinsAgo", { n: diffMin });
      const diffHour = Math.floor(diffMin / 60);
      if (diffHour < 24) return t("timeHoursAgo", { n: diffHour });
      return t("timeDaysAgo", { n: Math.floor(diffHour / 24) });
    };

    const renderUpdateSection = () => {
      const ver = updateState && updateState.version ? String(updateState.version) : "1.8.3";
      const headerVerEl = document.getElementById("headerVersionLabel");
      const currentVerEl = document.getElementById("currentVersionText");
      const devBadgeEl = document.getElementById("devModeBadge");
      if (headerVerEl) headerVerEl.textContent = "v" + ver;
      if (currentVerEl) currentVerEl.textContent = "v" + ver;
      if (devBadgeEl) devBadgeEl.style.display = updateState && updateState.isDevMode ? "inline-block" : "none";

      const bannerEl = document.getElementById("updatePendingBanner");
      const pendingVer = updateState && updateState.pendingUpdateVersion;
      const pendingAsarRestart = asarRepairNeedsRelaunch || Boolean(asarStatus && asarStatus.pendingStagedRepair);
      if (bannerEl) {
        bannerEl.classList.toggle("visible", Boolean(pendingVer || pendingAsarRestart));
        if (pendingVer) {
          document.getElementById("updatePendingTitle").textContent = t("updateReadyTitle", { ver: pendingVer });
          document.getElementById("updatePendingNotes").textContent = updateState.pendingUpdateNotes || t("updateReadyNotes");
        } else if (pendingAsarRestart) {
          document.getElementById("updatePendingTitle").textContent = t("asarReadyTitle");
          document.getElementById("updatePendingNotes").textContent = (asarStatus && asarStatus.pendingStagedRepair)
            ? t("asarStagedNotes")
            : t("asarInjectedNotes");
        }
      }

      const statusDescEl = document.getElementById("updateStatusDesc");
      if (statusDescEl) {
        statusDescEl.textContent = updateStatusHint || (t("lastCheckPrefix") + formatCheckTime(updateState && updateState.lastCheckAt));
      }

      const checkBtn = document.getElementById("checkUpdateBtn");
      if (checkBtn) {
        checkBtn.disabled = isCheckingUpdate;
        checkBtn.textContent = isCheckingUpdate ? t("checkingUpdateBtn") : t("checkUpdateBtn");
      }

      const asarStatusEl = document.getElementById("asarStatusText");
      if (asarStatusEl) {
        const appVerSuffix = asarStatus && asarStatus.appVersion ? " (" + asarStatus.appVersion + ")" : "";
        if (asarStatus && asarStatus.pendingStagedRepair) {
          asarStatusEl.textContent = t("asarStagedStatus") + appVerSuffix;
        } else if (asarStatus && asarStatus.patched) {
          asarStatusEl.textContent = t("asarPatchedStatus") + appVerSuffix;
        } else if (asarStatus && asarStatus.exists) {
          asarStatusEl.textContent = t("asarUnpatchedStatus") + appVerSuffix;
        } else {
          asarStatusEl.textContent = t("asarMissingStatus");
        }
      }
      const asarDescEl = document.getElementById("asarRepairDesc");
      if (asarDescEl) {
        asarDescEl.textContent = asarRepairHint || t("asarDefaultDesc");
      }
      const repairBtn = document.getElementById("repairAsarBtn");
      if (repairBtn) {
        repairBtn.disabled = isRepairingAsar;
        repairBtn.textContent = isRepairingAsar ? t("repairingAsarBtn") : t("repairAsarBtn");
      }

      const autoBtn = document.getElementById("toggleAutoUpdateBtn");
      if (autoBtn) {
        const autoOn = !updateState || updateState.autoUpdate !== false;
        autoBtn.textContent = autoOn ? t("enabled") : t("disabled");
        autoBtn.classList.toggle("is-off", !autoOn);
      }

      const mirrorInput = document.getElementById("mirrorPrefixInput");
      if (mirrorInput && document.activeElement !== mirrorInput) {
        mirrorInput.value = (updateState && typeof updateState.mirrorPrefix === "string") ? updateState.mirrorPrefix : "";
      }
    };

    const uiOpacityRange = document.getElementById("uiOpacityRange");
    uiOpacityRange.addEventListener("input", () => {
      const pct = Number(uiOpacityRange.value);
      state.uiPanelOpacity = Math.round(pct) / 100;
      document.getElementById("uiOpacityValue").textContent = pct + "%";
      scheduleSliderCmd({ uiPanelOpacity: state.uiPanelOpacity });
    });
    uiOpacityRange.addEventListener("change", flushSliderCmd);

    document.getElementById("checkUpdateBtn").addEventListener("click", () => {
      if (isCheckingUpdate) return;
      isCheckingUpdate = true;
      updateStatusHint = t("hintCheckingUpdate");
      renderUpdateSection();
      sendCmd("checkUpdate");
    });

    document.getElementById("repairAsarBtn").addEventListener("click", () => {
      if (isRepairingAsar) return;
      isRepairingAsar = true;
      asarRepairHint = t("hintRepairing");
      renderUpdateSection();
      sendCmd("repairAsar");
    });

    document.getElementById("toggleAutoUpdateBtn").addEventListener("click", () => {
      const nextAuto = !(!updateState || updateState.autoUpdate !== false);
      updateState = Object.assign({}, updateState, { autoUpdate: nextAuto });
      updateStatusHint = nextAuto ? t("hintAutoUpdateOn") : t("hintAutoUpdateOff");
      renderUpdateSection();
      sendCmd("saveUpdateConfig", { autoUpdate: nextAuto });
    });

    document.getElementById("saveMirrorBtn").addEventListener("click", () => {
      const mirrorInput = document.getElementById("mirrorPrefixInput");
      const val = mirrorInput ? mirrorInput.value.trim() : "";
      updateState = Object.assign({}, updateState, { mirrorPrefix: val });
      updateStatusHint = val ? t("hintMirrorSaved") : t("hintMirrorCleared");
      renderUpdateSection();
      sendCmd("saveUpdateConfig", { mirrorPrefix: val });
    });

    document.getElementById("relaunchNowBtn").addEventListener("click", () => {
      sendCmd("relaunch");
    });

    document.body.addEventListener("click", (e) => {
      if (e.target === document.body) {
        sendCmd("close");
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        sendCmd("close");
      }
    });

    applyStaticI18n();
    renderState();
    renderUpdateSection();
  </script>
</body>
</html>`;
}

let cachedShortcutRaw = "";
let cachedShortcutSpec = null;

function getParsedShortcutSpec(shortcutStr) {
    const raw = String(shortcutStr || "Ctrl+Shift+A");
    if (cachedShortcutSpec && cachedShortcutRaw === raw) {
        return cachedShortcutSpec;
    }
    const parts = raw
        .split("+")
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);
    const spec = parts.length === 0
        ? null
        : {
            keyPart: parts[parts.length - 1],
            needCtrl: parts.includes("ctrl") || parts.includes("control") || parts.includes("cmdorctrl"),
            needAlt: parts.includes("alt") || parts.includes("option"),
            needShift: parts.includes("shift"),
        };
    cachedShortcutRaw = raw;
    cachedShortcutSpec = spec;
    return spec;
}

/**
 * 判断 Electron before-input-event 的按键是否匹配配置快捷键（如 "Ctrl+Shift+A"）
 * @param {Electron.Input} input
 * @param {string} shortcutStr
 */
function matchesShortcut(input, shortcutStr) {
    if (!input || input.type !== "keyDown") {
        return false;
    }
    const spec = getParsedShortcutSpec(shortcutStr);
    if (!spec) {
        return false;
    }
    const hasCtrl = process.platform === "darwin" ? Boolean(input.meta || input.control) : Boolean(input.control);
    if (hasCtrl !== spec.needCtrl || Boolean(input.alt) !== spec.needAlt || Boolean(input.shift) !== spec.needShift) {
        return false;
    }
    return String(input.key || "").toLowerCase() === spec.keyPart;
}

/**
 * 为主窗口注册快捷键（默认 Ctrl+Shift+A）与什亭之匣设置面板
 *
 * @param {import('electron').BrowserWindow} win
 */
function setupSettingsPanelController(win) {
    let panelView = null;
    let resizeHandler = null;
    let themeSyncTimer = null;
    let unsubscribeUpdate = null;
    let panelSyncEntry = null;
    let hostThemeSyncEntry = null;
    let panelOpening = false;

    const closePanel = () => {
        panelOpening = false;
        if (themeSyncTimer) {
            clearInterval(themeSyncTimer);
            themeSyncTimer = null;
        }
        if (panelSyncEntry) {
            activePanelSyncers.delete(panelSyncEntry);
            panelSyncEntry = null;
        }
        if (hostThemeSyncEntry) {
            activeHostThemeSyncers.delete(hostThemeSyncEntry);
            hostThemeSyncEntry = null;
        }
        if (typeof unsubscribeUpdate === "function") {
            try {
                unsubscribeUpdate();
            }
            catch (_) {
                // Ignore
            }
            unsubscribeUpdate = null;
        }
        if (!panelView) {
            return;
        }
        const closingView = panelView;
        panelView = null;
        try {
            if (resizeHandler && !win.isDestroyed()) {
                win.off("resize", resizeHandler);
            }
            resizeHandler = null;
            if (!win.isDestroyed()) {
                win.contentView.removeChildView(closingView);
            }
            if (!closingView.webContents.isDestroyed()) {
                closingView.webContents.close();
            }
        }
        catch (_) {
            // Ignore
        }
    };

    const syncPanelUpdateState = (nextState, hintText = "") => {
        if (!panelView || panelView.webContents.isDestroyed()) {
            return;
        }
        void panelView.webContents
            .executeJavaScript(`window.__shittimSyncUpdateState && window.__shittimSyncUpdateState(${JSON.stringify(nextState || null)}, ${JSON.stringify(hintText)});`)
            .catch(() => {});
    };

    const syncPanelAsarState = (nextAsarStatus, hintText = "", needsRelaunch = undefined) => {
        if (!panelView || panelView.webContents.isDestroyed()) {
            return;
        }
        const relaunchArg = typeof needsRelaunch === "boolean" ? JSON.stringify(needsRelaunch) : "undefined";
        void panelView.webContents
            .executeJavaScript(`window.__shittimSyncAsarState && window.__shittimSyncAsarState(${JSON.stringify(nextAsarStatus || null)}, ${JSON.stringify(hintText)}, ${relaunchArg});`)
            .catch(() => {});
    };

    const openPanel = async () => {
        if (win.isDestroyed() || panelView || panelOpening) {
            return;
        }
        panelOpening = true;
        let hostIsDark = true;
        try {
            hostIsDark = await detectWindowHostIsDark(win);
        }
        catch (_) {
            // Fallback handled inside detectWindowHostIsDark
        }
        finally {
            panelOpening = false;
        }
        if (win.isDestroyed() || panelView) {
            return;
        }
        const cfg = loadConfig();
        const bridge = runtimeContext.hostBridge;
        const initialUpdateState = bridge && typeof bridge.getState === "function"
            ? bridge.getState()
            : null;
        const view = new electron_1.WebContentsView({
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
            },
        });
        panelView = view;

        if (typeof view.setBackgroundColor === "function") {
            try {
                view.setBackgroundColor("#00000000");
            }
            catch (_) {
                // Ignore
            }
        }

        const updateBounds = () => {
            if (win.isDestroyed() || panelView !== view) {
                return;
            }
            const [width, height] = win.getContentSize();
            view.setBounds({ x: 0, y: 0, width, height });
        };
        resizeHandler = updateBounds;
        updateBounds();
        win.on("resize", updateBounds);

        view.webContents.on("console-message", async (eventOrLevel, _level, messageArg) => {
            const rawMsg = typeof eventOrLevel === "object" && eventOrLevel !== null
                ? eventOrLevel.message
                : messageArg;
            if (typeof rawMsg !== "string" || !rawMsg.startsWith("__SHITTIM_CMD__:")) {
                return;
            }
            try {
                const payload = JSON.parse(rawMsg.slice("__SHITTIM_CMD__:".length));
                if (payload.cmd === "close") {
                    closePanel();
                }
                else if (payload.cmd === "updateConfig") {
                    const { cmd: _cmd, ...rest } = payload;
                    updateAndBroadcastConfig(rest);
                }
                else if (payload.cmd === "toggleCustomAvatar") {
                    const status = readCustomAvatarStatus();
                    if (status.installed && status.pluginEnabled) {
                        const nextEnabled = Boolean(payload.enabled);
                        writeCustomAvatarEnabled(nextEnabled);
                        updateAndBroadcastConfig({ showGeminiAvatar: !nextEnabled });
                    }
                }
                else if (payload.cmd === "openCustomAvatarDownload") {
                    const url = "https://github.com/LLYSH-HANNARI/antigravity-geminichat-avatar/releases/latest";
                    if (electron_1.shell && typeof electron_1.shell.openExternal === "function") {
                        void electron_1.shell.openExternal(url).catch(() => {});
                    }
                }
                else if (payload.cmd === "updateQuotaWidget") {
                    const status = readQuotaWidgetStatus();
                    if (status.installed && status.pluginEnabled) {
                        writeQuotaWidgetPartial({
                            enabled: typeof payload.enabled === "boolean" ? payload.enabled : undefined,
                            characterMode: payload.characterMode,
                            displayMode: payload.displayMode,
                        });
                        broadcastConfigToAll(loadConfig());
                    }
                }
                else if (payload.cmd === "openQuotaWidgetDownload") {
                    const url = "https://github.com/LLYSH-HANNARI/antigravity-shittim-quota-widget/releases/latest";
                    if (electron_1.shell && typeof electron_1.shell.openExternal === "function") {
                        void electron_1.shell.openExternal(url).catch(() => {});
                    }
                }
                else if (payload.cmd === "checkUpdate") {
                    const loc = detectHostUiLocale();
                    const pick = (zh, ja, en) => (loc === "zh" ? zh : (loc === "ja" ? ja : en));
                    if (!bridge || typeof bridge.checkForUpdate !== "function") {
                        syncPanelUpdateState(null, pick(
                            "当前为独立运行模式，未连接更新引擎",
                            "スタンドアロン実行中のため更新エンジンに未接続です",
                            "Standalone mode: update engine is not connected"
                        ));
                        return;
                    }
                    const res = await bridge.checkForUpdate(true);
                    const nextState = res && res.state ? res.state : (bridge.getState ? bridge.getState() : null);
                    let hint = "";
                    if (!res || res.ok === false) {
                        const errTxt = (res && res.error) || pick(
                            "请检查网络或代理/镜像设置",
                            "ネットワークまたはプロキシ／ミラー設定をご確認ください",
                            "Please check network, proxy, or mirror settings"
                        );
                        hint = pick(`检查失败：${errTxt}`, `確認失敗：${errTxt}`, `Check failed: ${errTxt}`);
                    }
                    else if (res.status === "updated" || res.status === "updated_staged") {
                        hint = pick(
                            `新版本 v${res.version} 已下载并校验完成，请点击「立即重启生效」`,
                            `新バージョン v${res.version} の検証が完了しました。「今すぐ再起動」をクリックしてください`,
                            `Version v${res.version} verified. Click 'Relaunch Now' to apply`
                        );
                    }
                    else {
                        const curV = (nextState && nextState.version) || runtimeContext.version;
                        hint = pick(
                            `当前已是最新版本 (v${curV})`,
                            `最新バージョンです (v${curV})`,
                            `You are on the latest version (v${curV})`
                        );
                    }
                    syncPanelUpdateState(nextState, hint);
                }
                else if (payload.cmd === "repairAsar") {
                    const loc = detectHostUiLocale();
                    const pick = (zh, ja, en) => (loc === "zh" ? zh : (loc === "ja" ? ja : en));
                    if (!bridge || typeof bridge.repairAsar !== "function") {
                        syncPanelAsarState(null, pick(
                            "当前为独立运行模式，未连接原生修复引擎",
                            "スタンドアロン実行中のため修復エンジンに未接続です",
                            "Standalone mode: native repair engine is not connected"
                        ), false);
                        return;
                    }
                    const res = await bridge.repairAsar();
                    const nextAsar = (res && res.asar)
                        ? Object.assign({}, res.asar, { pendingStagedRepair: res.mode === "staged" })
                        : (typeof bridge.getAsarStatus === "function" ? await bridge.getAsarStatus().catch(() => null) : null);
                    if (!res || res.ok === false) {
                        const errTxt = (res && res.error) || pick(
                            "请退出 Antigravity 或以管理员权限重试",
                            "Antigravity を終了するか管理者権限で再試行してください",
                            "Close Antigravity or retry with elevated permissions"
                        );
                        syncPanelAsarState(nextAsar, pick(`修复失败：${errTxt}`, `修復失敗：${errTxt}`, `Repair failed: ${errTxt}`), false);
                    }
                    else if (res.mode === "staged") {
                        syncPanelAsarState(nextAsar, pick(
                            "目标 app.asar 当前被占用，已暂存至插件目录；请点击上方「立即重启生效」完成替换",
                            "app.asar が使用中のため一時退避しました。上の「今すぐ再起動」で置換を完了してください",
                            "app.asar is currently locked; patch staged. Click 'Relaunch Now' above to finish"
                        ), true);
                    }
                    else {
                        const patchedCount = res.report && Array.isArray(res.report.patchedFiles) ? res.report.patchedFiles.length : 1;
                        syncPanelAsarState(nextAsar, pick(
                            `ASAR 引导修复成功（已注入 ${patchedCount} 个模块），请点击上方「立即重启生效」`,
                            `ASAR ローダーを修復しました（${patchedCount} モジュール注入済み）。上の「今すぐ再起動」をクリックしてください`,
                            `ASAR loader repaired (${patchedCount} module(s) patched). Click 'Relaunch Now' above to apply`
                        ), true);
                    }
                }
                else if (payload.cmd === "saveUpdateConfig") {
                    const loc = detectHostUiLocale();
                    const pick = (zh, ja, en) => (loc === "zh" ? zh : (loc === "ja" ? ja : en));
                    if (!bridge || typeof bridge.saveUpdateConfig !== "function") {
                        syncPanelUpdateState(null, pick(
                            "当前未连接更新引擎，无法保存配置",
                            "更新エンジン未接続のため設定を保存できません",
                            "Update engine not connected; unable to save settings"
                        ));
                        return;
                    }
                    const nextState = await bridge.saveUpdateConfig({
                        autoUpdate: payload.autoUpdate,
                        mirrorPrefix: payload.mirrorPrefix,
                    });
                    syncPanelUpdateState(nextState, pick("更新配置已保存", "更新設定を保存しました", "Update settings saved"));
                }
                else if (payload.cmd === "relaunch") {
                    flushPendingConfigWrite();
                    if (bridge && typeof bridge.triggerRelaunch === "function") {
                        bridge.triggerRelaunch();
                    }
                }
            }
            catch (_) {
                // Ignore malformed payload
            }
        });

        if (bridge && typeof bridge.onUpdateEvent === "function") {
            unsubscribeUpdate = bridge.onUpdateEvent((res) => {
                const nextState = (res && res.state) || (bridge.getState ? bridge.getState() : null);
                const loc = detectHostUiLocale();
                const hint = res && res.version
                    ? (loc === "zh"
                        ? `新版本 v${res.version} 已下载就绪，可重启生效`
                        : (loc === "ja"
                            ? `新バージョン v${res.version} の準備が完了しました（再起動で適用）`
                            : `Version v${res.version} downloaded and ready to apply on relaunch`))
                    : "";
                syncPanelUpdateState(nextState, hint);
            });
        }

        const html = buildSettingsPanelHtml(
            cfg,
            resolveEffectiveIsNight(cfg, hostIsDark),
            hostIsDark,
            initialUpdateState,
            readCustomAvatarStatus(),
            readQuotaWidgetStatus(),
            detectHostUiLocale()
        );
        let panelCursorFxInjected = false;
        const injectPanelCursorFxIfNeeded = (activeCfg) => {
            if (panelCursorFxInjected || !activeCfg || activeCfg.cursorFxEnabled === false) {
                return;
            }
            const fxRuntimeCode = getCursorFxRuntimeScript();
            if (!fxRuntimeCode) {
                return;
            }
            panelCursorFxInjected = true;
            void view.webContents
                .executeJavaScript(fxRuntimeCode)
                .then(() => {
                    if (!win.isDestroyed() && !view.webContents.isDestroyed()) {
                        return view.webContents.executeJavaScript(`window.__shittimSyncCursorFx && window.__shittimSyncCursorFx();`);
                    }
                })
                .catch(() => {
                    panelCursorFxInjected = false;
                });
        };

        view.webContents.once("did-finish-load", () => {
            if (win.isDestroyed() || view.webContents.isDestroyed()) {
                return;
            }
            const panelDecor = getDecorDataUrls();
            const panelAssets = JSON.stringify({
                schaleUrl: panelDecor.schale || "",
                battlePassUrl: panelDecor.battlePass || "",
                battlePass2Url: panelDecor.battlePass2 || "",
                clueDecoUrl: panelDecor.clueDeco || "",
            });
            void view.webContents
                .executeJavaScript(`window.__shittimSetPanelAssets && window.__shittimSetPanelAssets(${panelAssets});`)
                .catch(() => {});
            injectPanelCursorFxIfNeeded(loadConfig());
            if (bridge && typeof bridge.getAsarStatus === "function") {
                void bridge.getAsarStatus().then((status) => {
                    syncPanelAsarState(status);
                }).catch(() => {});
            }
        });
        void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        win.contentView.addChildView(view);
        view.webContents.focus();

        panelSyncEntry = (nextCfg) => {
            if (panelView !== view || view.webContents.isDestroyed()) return;
            injectPanelCursorFxIfNeeded(nextCfg);
            const nextCustom = readCustomAvatarStatus();
            const nextQuotaWidget = readQuotaWidgetStatus();
            void view.webContents
                .executeJavaScript(`if (typeof customAvatar !== "undefined") { customAvatar = ${JSON.stringify(nextCustom)}; } if (typeof quotaWidget !== "undefined") { quotaWidget = ${JSON.stringify(nextQuotaWidget)}; } window.__shittimSyncConfig && window.__shittimSyncConfig(${JSON.stringify(nextCfg)});`)
                .catch(() => {});
        };
        activePanelSyncers.add(panelSyncEntry);

        let lastSyncedHostDark = hostIsDark;
        const pushHostDark = (nextHostDark) => {
            if (panelView !== view || view.webContents.isDestroyed()) return;
            if (nextHostDark !== lastSyncedHostDark) {
                lastSyncedHostDark = nextHostDark;
                void view.webContents
                    .executeJavaScript(`window.__shittimSyncHostTheme && window.__shittimSyncHostTheme(${JSON.stringify(nextHostDark)});`)
                    .catch(() => {});
            }
        };
        hostThemeSyncEntry = pushHostDark;
        activeHostThemeSyncers.add(hostThemeSyncEntry);

        // 兜底低频轮询（3000ms），主同步由渲染层 __SHITTIM_HOST_THEME__ 事件即时驱动
        themeSyncTimer = setInterval(async () => {
            if (win.isDestroyed() || panelView !== view || view.webContents.isDestroyed()) {
                activeHostThemeSyncers.delete(pushHostDark);
                if (themeSyncTimer) {
                    clearInterval(themeSyncTimer);
                    themeSyncTimer = null;
                }
                return;
            }
            if (typeof win.isVisible === "function" && !win.isVisible()) {
                return;
            }
            const nextHostDark = await detectWindowHostIsDark(win);
            pushHostDark(nextHostDark);
        }, 3000);
    };

    const togglePanel = () => {
        if (panelView) {
            closePanel();
        }
        else {
            void openPanel();
        }
    };

    let lastShortcutConfigStatAt = 0;
    const onBeforeInput = (event, input) => {
        if (!input || input.type !== "keyDown") {
            return;
        }
        let shortcutStr = DEFAULT_CONFIG.shortcut;
        if (configWatcherHealthy && cachedConfig) {
            shortcutStr = cachedConfig.shortcut;
        }
        else {
            const now = Date.now();
            if (!cachedConfig || now - lastShortcutConfigStatAt >= 1000) {
                lastShortcutConfigStatAt = now;
                shortcutStr = loadConfig().shortcut;
            }
            else {
                shortcutStr = cachedConfig.shortcut;
            }
        }
        if (matchesShortcut(input, shortcutStr)) {
            event.preventDefault();
            togglePanel();
        }
    };

    win.webContents.on("before-input-event", onBeforeInput);

    return {
        dispose() {
            closePanel();
            if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                win.webContents.off("before-input-event", onBeforeInput);
            }
        },
    };
}

/**
 * 入口函数：挂载什亭之匣（Shittim Chest）启动动画、动态主题背景与控制面板。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} foregroundColor 前景色
 * @param {string} backgroundColor 背景色
 */
function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    const cfg = loadConfig();
    lastBroadcastConfigJson = JSON.stringify(cfg);
    ensureExternalConfigWatcher();
    ensureTitleBarHost(win, foregroundColor, backgroundColor);
    applyRandomTaskbarIcon(win);

    const bgController = setupBackgroundController(win);
    const panelController = setupSettingsPanelController(win);

    const windowEntry = {
        applyConfig(nextCfg) {
            bgController.applyConfig(nextCfg);
            syncTitleBarOverlayForConfig(win, nextCfg);
        },
    };
    activeWindowControllers.add(windowEntry);

    win.once("closed", () => {
        activeWindowControllers.delete(windowEntry);
        bgController.dispose();
        try {
            panelController.dispose();
        }
        catch (_) {
            // Ignore already-destroyed webContents
        }
    });

    if (cfg.bootEnabled) {
        playBootOverlay(win, foregroundColor, backgroundColor);
    }
    else {
        syncTitleBarOverlayForConfig(win, cfg);
    }
}

// 注意：早期 AppUserModelID 绑定已统一收口到 initShittimRuntime()，确保仅在插件处于启用态时执行
