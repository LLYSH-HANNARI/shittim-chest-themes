/* __AG_SHITTIM_CHEST_LOADER_START__ */
/* __AG_SHITTIM_LOADER_VERSION=1__ */
"use strict";

/**
 * Antigravity 2.0 什亭之匣（Shittim Chest）极简 ASAR 引导垫片
 *
 * 职责：
 * 1. 内嵌原版 dist/loadingOverlay.js Base64，保证插件被禁用、卸载删目录或运行时异常时毫秒级安全回退官方原版；
 * 2. 联动 ~/.gemini/config/config.json 插件开关与 ~/.gemini/config/plugins/antigravity-shittim-chest 目录状态；
 * 3. 加载外置 runtime/loadingOverlay.js（或 --dev 仓库源码），支持 Crash Guard 自动回退 backup/；
 * 4. 维护 12 小时自动检查更新调度、Electron 原生更新通知（点击立即重启）、deferred-swap 延迟替换与官方更新接力触发。
 */

/* __AG_SHITTIM_ORIG_OVERLAY_B64_START__ */
const __SHITTIM_ORIG_OVERLAY_B64__ = "__SHITTIM_ORIG_OVERLAY_B64_PLACEHOLDER__";
/* __AG_SHITTIM_ORIG_OVERLAY_B64_END__ */

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile, spawn } = require("child_process");
const electronMod = require("electron");
const { app, Notification } = electronMod;

const PLUGIN_ID = "antigravity-shittim-chest";
const LOADER_VERSION = 1;
const ONE_HOUR_MS = 60 * 60 * 1000;
const INITIAL_UPDATE_CHECK_DELAY_MS = 8000;

const updateListeners = new Set();
let cachedOrigOverlayExports = null;
let cachedRuntimeMod = null;
let checkInFlight = null;
let cachedPluginEnabled = null;
let cachedPluginEnabledAt = 0;
let cachedPluginConfigMtime = -1;

/**
 * 获取配置根目录（~/.gemini/config 或 AG_SHITTIM_CONFIG_DIR 测试覆盖）
 */
function getGeminiConfigDir() {
    const envCfg = process.env.AG_SHITTIM_CONFIG_DIR;
    if (envCfg && envCfg.trim()) {
        return envCfg.trim();
    }
    return path.join(os.homedir(), ".gemini", "config");
}

/**
 * 获取插件安装根目录
 */
function getPluginRoot() {
    const envRoot = process.env.AG_SHITTIM_PLUGIN_ROOT;
    if (envRoot && envRoot.trim()) {
        return envRoot.trim();
    }
    return path.join(getGeminiConfigDir(), "plugins", PLUGIN_ID);
}

/**
 * 获取原生引擎二进制路径
 */
function getBinaryPath() {
    const binName = process.platform === "win32" ? "ag-shittim-chest.exe" : "ag-shittim-chest";
    return path.join(getPluginRoot(), "bin", binName);
}

function getStatePath() {
    return path.join(getPluginRoot(), "state.json");
}

/**
 * 安全读取插件状态 state.json
 */
function readStateSafe() {
    const fallback = {
        version: "1.8.3",
        loaderVersion: LOADER_VERSION,
        autoUpdate: true,
        checkIntervalHours: 12,
        mirrorPrefix: "",
        lastCheckAt: 0,
        pendingUpdateVersion: null,
        pendingUpdateNotes: null,
        pendingLoaderUpgrade: false,
        devRepoRoot: null,
        isDevMode: false,
    };
    try {
        const statePath = getStatePath();
        if (!fs.existsSync(statePath)) {
            return fallback;
        }
        const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
        const devRepoRoot = typeof parsed.devRepoRoot === "string" && parsed.devRepoRoot.trim()
            ? parsed.devRepoRoot.trim()
            : null;
        return {
            version: typeof parsed.version === "string" && parsed.version ? parsed.version : "1.8.3",
            loaderVersion: Number(parsed.loaderVersion || LOADER_VERSION),
            autoUpdate: parsed.autoUpdate !== false,
            checkIntervalHours: Number(parsed.checkIntervalHours || 12),
            mirrorPrefix: typeof parsed.mirrorPrefix === "string" ? parsed.mirrorPrefix : "",
            lastCheckAt: Number(parsed.lastCheckAt || 0),
            pendingUpdateVersion: parsed.pendingUpdateVersion || null,
            pendingUpdateNotes: parsed.pendingUpdateNotes || null,
            pendingLoaderUpgrade: Boolean(parsed.pendingLoaderUpgrade),
            devRepoRoot,
            isDevMode: Boolean(devRepoRoot),
        };
    }
    catch (_) {
        return fallback;
    }
}

/**
 * 检查插件目录是否存在且未在 Antigravity config.json 中被禁用（带 2s TTL + mtimeMs 缓存）
 */
function isPluginEnabledAndInstalled() {
    const now = Date.now();
    if (cachedPluginEnabled !== null && now - cachedPluginEnabledAt < 2000) {
        return cachedPluginEnabled;
    }
    try {
        const pluginRoot = getPluginRoot();
        if (!fs.existsSync(pluginRoot)) {
            cachedPluginEnabled = false;
            cachedPluginEnabledAt = now;
            return false;
        }
        const configPath = path.join(getGeminiConfigDir(), "config.json");
        if (fs.existsSync(configPath)) {
            const st = fs.statSync(configPath);
            if (cachedPluginEnabled !== null && st.mtimeMs === cachedPluginConfigMtime) {
                cachedPluginEnabledAt = now;
                return cachedPluginEnabled;
            }
            const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
            cachedPluginConfigMtime = st.mtimeMs;
            if (parsed && parsed.plugins && parsed.plugins[PLUGIN_ID] && parsed.plugins[PLUGIN_ID].enabled === false) {
                cachedPluginEnabled = false;
                cachedPluginEnabledAt = now;
                return false;
            }
        }
        cachedPluginEnabled = true;
        cachedPluginEnabledAt = now;
        return true;
    }
    catch (_) {
        cachedPluginEnabled = true;
        cachedPluginEnabledAt = now;
        return true;
    }
}

/**
 * 加载内嵌的官方原版 dist/loadingOverlay.js（当插件禁用/缺失/异常时零风险回退）
 */
function loadOriginalOverlayModule() {
    if (cachedOrigOverlayExports) {
        return cachedOrigOverlayExports;
    }
    const fallbackExports = {
        attachLoadingOverlay() {},
    };
    try {
        if (!__SHITTIM_ORIG_OVERLAY_B64__ || __SHITTIM_ORIG_OVERLAY_B64__.startsWith("__SHITTIM_ORIG_")) {
            cachedOrigOverlayExports = fallbackExports;
            return cachedOrigOverlayExports;
        }
        const origCode = Buffer.from(__SHITTIM_ORIG_OVERLAY_B64__, "base64").toString("utf8");
        const mod = { exports: {} };
        const fn = new Function("exports", "require", "module", "__filename", "__dirname", origCode);
        fn(mod.exports, require, mod, __filename, __dirname);
        cachedOrigOverlayExports = mod.exports;
        return cachedOrigOverlayExports;
    }
    catch (err) {
        console.error("[ShittimLoader] Failed to execute original loadingOverlay fallback:", err);
        cachedOrigOverlayExports = fallbackExports;
        return cachedOrigOverlayExports;
    }
}

/**
 * 调用本地 Rust 原生引擎子命令并解析 JSON 返回
 * @param {string[]} args
 */
function runEngine(args) {
    return new Promise((resolve) => {
        const bin = getBinaryPath();
        if (!fs.existsSync(bin)) {
            resolve({ ok: false, error: "未找到本地更新引擎: " + bin });
            return;
        }
        execFile(bin, args, { windowsHide: true, timeout: 120000 }, (err, stdout, stderr) => {
            const text = String(stdout || "").trim();
            if (text) {
                try {
                    resolve(JSON.parse(text));
                    return;
                }
                catch (_) {
                    // Fall through to error return
                }
            }
            const errText = String(stderr || "").trim();
            resolve({ ok: false, error: errText || (err ? err.message : "更新引擎无返回") });
        });
    });
}

function emitUpdateEvent(payload) {
    for (const listener of updateListeners) {
        try {
            listener(payload);
        }
        catch (_) {
            // Ignore listener errors
        }
    }
}

/**
 * 弹出 Antigravity 原生系统通知，点击后立即重启生效
 * @param {string} version
 */
function showNativeUpdateNotification(version) {
    try {
        if (typeof Notification !== "function" || (Notification.isSupported && !Notification.isSupported())) {
            return;
        }
        let icon = undefined;
        try {
            if (cachedRuntimeMod && typeof cachedRuntimeMod.getSessionTrayIcon === "function") {
                icon = cachedRuntimeMod.getSessionTrayIcon() || undefined;
            }
        }
        catch (_) {
            icon = undefined;
        }
        const notif = new Notification({
            title: `什亭之匣已更新至 v${version}`,
            body: "新版本已下载校验就绪，点击立即重启 Antigravity 生效。",
            icon,
        });
        notif.on("click", () => {
            triggerRelaunch();
        });
        notif.show();
    }
    catch (err) {
        console.warn("[ShittimLoader] Failed to show native update notification:", err);
    }
}

/**
 * 重启 Antigravity 生效（如存在 staged ASAR 或新版二进制则通过 deferred-swap 完成原子替换后拉起）
 */
function triggerRelaunch() {
    try {
        const resourcesDir = process.resourcesPath || "";
        const asarPath = resourcesDir ? path.join(resourcesDir, "app.asar") : "";
        const pluginStagedAsar = path.join(getPluginRoot(), "staging", "app.asar.shittim-staged");
        const legacyStagedAsar = asarPath ? `${asarPath}.shittim-staged` : "";
        const stagedAsar = fs.existsSync(pluginStagedAsar)
            ? pluginStagedAsar
            : (legacyStagedAsar && fs.existsSync(legacyStagedAsar) ? legacyStagedAsar : "");
        const binPath = getBinaryPath();
        const newBinPath = `${binPath}.new`;

        const hasStagedAsar = Boolean(stagedAsar);
        const hasNewBin = Boolean(newBinPath && fs.existsSync(newBinPath));

        if ((hasStagedAsar || hasNewBin) && fs.existsSync(binPath)) {
            const args = [
                "deferred-swap",
                "--target", asarPath,
                "--relaunch", process.execPath,
                "--pid", String(process.pid),
            ];
            if (hasStagedAsar) {
                args.push("--staged", stagedAsar);
            }
            if (hasNewBin) {
                args.push("--new-bin", newBinPath, "--bin-target", binPath);
                if (!hasStagedAsar) {
                    args.push("--repair-after-bin-swap");
                }
            }
            const child = spawn(binPath, args, {
                detached: true,
                stdio: "ignore",
                windowsHide: true,
            });
            child.unref();
            app.exit(0);
            return;
        }

        app.relaunch();
        app.exit(0);
    }
    catch (err) {
        console.error("[ShittimLoader] triggerRelaunch failed:", err);
    }
}

/**
 * 供 dist/updater.js 钩子在 Antigravity 官方调用 quitAndInstall 时触发，拉起 watch-update 接力监听
 */
function notifyOfficialUpdateStarting() {
    try {
        if (global.__agShittimWatchSpawned) {
            return;
        }
        if (!isPluginEnabledAndInstalled()) {
            return;
        }
        const bin = getBinaryPath();
        const resourcesDir = process.resourcesPath || "";
        const asarPath = resourcesDir ? path.join(resourcesDir, "app.asar") : "";
        if (!fs.existsSync(bin) || !asarPath || !fs.existsSync(asarPath)) {
            return;
        }
        const buf = fs.readFileSync(asarPath);
        const oldHash = crypto.createHash("sha256").update(buf).digest("hex");
        global.__agShittimWatchSpawned = true;
        const child = spawn(
            bin,
            [
                "watch-update",
                "--asar", asarPath,
                "--old-hash", oldHash,
                "--pid", String(process.pid),
                "--timeout", "180",
            ],
            {
                detached: true,
                stdio: "ignore",
                windowsHide: true,
            }
        );
        child.unref();
    }
    catch (err) {
        console.warn("[ShittimLoader] notifyOfficialUpdateStarting failed:", err);
    }
}

async function checkForUpdate(force = false) {
    if (checkInFlight) {
        return checkInFlight;
    }
    checkInFlight = (async () => {
        const args = ["update", force ? "--force" : "--background", "--json"];
        const res = await runEngine(args);
        const nextState = readStateSafe();
        const enriched = Object.assign({}, res || {}, { state: nextState });
        if (res && (res.status === "updated" || res.status === "updated_staged") && res.version) {
            showNativeUpdateNotification(res.version);
            emitUpdateEvent(enriched);
        }
        return enriched;
    })();
    try {
        return await checkInFlight;
    }
    finally {
        checkInFlight = null;
    }
}

async function saveUpdateConfig(cfg) {
    const args = ["config", "--json"];
    if (cfg && typeof cfg.autoUpdate === "boolean") {
        args.push("--auto-update", cfg.autoUpdate ? "true" : "false");
    }
    if (cfg && typeof cfg.mirrorPrefix === "string") {
        args.push("--mirror", cfg.mirrorPrefix);
    }
    await runEngine(args);
    return readStateSafe();
}

async function repairAsar() {
    const res = await runEngine(["repair", "--json"]);
    return Object.assign({ ok: false }, res || {});
}

async function getAsarStatus() {
    const res = await runEngine(["status", "--json"]);
    const pluginStaged = fs.existsSync(path.join(getPluginRoot(), "staging", "app.asar.shittim-staged"));
    const asar = (res && res.asar) || {};
    return {
        exists: Boolean(asar.exists),
        patched: Boolean(asar.patched),
        loaderVersion: asar.loaderVersion ?? null,
        appVersion: asar.appVersion ?? null,
        pendingStagedRepair: pluginStaged,
    };
}

const hostBridge = {
    getState: readStateSafe,
    getAsarStatus,
    repairAsar,
    checkForUpdate,
    saveUpdateConfig,
    triggerRelaunch,
    onUpdateEvent(listener) {
        if (typeof listener === "function") {
            updateListeners.add(listener);
        }
        return () => updateListeners.delete(listener);
    },
};

/**
 * 解析并加载外置运行时模块（支持 --dev 仓库热加载 + 生产 runtime/ + backup/ Crash Guard）
 */
function resolveActiveRuntime() {
    if (!isPluginEnabledAndInstalled()) {
        cachedRuntimeMod = null;
        return null;
    }
    if (cachedRuntimeMod) {
        return cachedRuntimeMod;
    }

    const pluginRoot = getPluginRoot();
    const state = readStateSafe();
    const candidates = [];

    if (state.devRepoRoot) {
        const devJs = path.join(state.devRepoRoot, "adapters", "antigravity", "loadingOverlay.patch.js");
        if (fs.existsSync(devJs)) {
            candidates.push({
                entryPath: devJs,
                runtimeDir: path.join(state.devRepoRoot, "adapters", "antigravity"),
                htmlPath: path.join(state.devRepoRoot, "core", "startup", "shittim-chest.html"),
                assetsDir: path.join(state.devRepoRoot, "core", "assets"),
                isDevMode: true,
                devRepoRoot: state.devRepoRoot,
            });
        }
    }

    const prodRuntimeDir = path.join(pluginRoot, "runtime");
    const prodJs = path.join(prodRuntimeDir, "loadingOverlay.js");
    if (fs.existsSync(prodJs)) {
        candidates.push({
            entryPath: prodJs,
            runtimeDir: prodRuntimeDir,
            htmlPath: path.join(prodRuntimeDir, "shittim-chest.html"),
            assetsDir: path.join(prodRuntimeDir, "assets"),
            isDevMode: false,
            devRepoRoot: "",
        });
    }

    const backupDir = path.join(pluginRoot, "backup");
    const backupJs = path.join(backupDir, "loadingOverlay.js");
    if (fs.existsSync(backupJs)) {
        candidates.push({
            entryPath: backupJs,
            runtimeDir: backupDir,
            htmlPath: path.join(backupDir, "shittim-chest.html"),
            assetsDir: path.join(backupDir, "assets"),
            isDevMode: false,
            devRepoRoot: "",
        });
    }

    for (const candidate of candidates) {
        try {
            const loaded = require(candidate.entryPath);
            if (loaded && typeof loaded.attachLoadingOverlay === "function") {
                if (typeof loaded.initShittimRuntime === "function") {
                    loaded.initShittimRuntime({
                        pluginRoot,
                        runtimeDir: candidate.runtimeDir,
                        htmlPath: candidate.htmlPath,
                        assetsDir: candidate.assetsDir,
                        isDevMode: candidate.isDevMode,
                        devRepoRoot: candidate.devRepoRoot,
                        loaderVersion: LOADER_VERSION,
                        version: state.version,
                        hostBridge,
                    });
                }
                cachedRuntimeMod = loaded;
                return loaded;
            }
        }
        catch (err) {
            console.error("[ShittimLoader] Runtime load failed for", candidate.entryPath, err);
        }
    }

    cachedRuntimeMod = null;
    return null;
}

/**
 * 启动后台 12 小时自动更新调度器（仅主进程执行一次）
 */
function ensureAutoUpdateScheduler() {
    if (global.__agShittimUpdaterBootstrapped) {
        return;
    }
    global.__agShittimUpdaterBootstrapped = true;

    if (!app || typeof app.whenReady !== "function") {
        return;
    }

    const runIfDue = async () => {
        try {
            if (!isPluginEnabledAndInstalled()) return;
            const st = readStateSafe();
            if (!st.autoUpdate || st.isDevMode) return;
            const intervalMs = Math.max(1, Number(st.checkIntervalHours || 12)) * ONE_HOUR_MS;
            if (st.lastCheckAt > 0 && (Date.now() - st.lastCheckAt) < intervalMs) {
                return;
            }
            await checkForUpdate(false);
        }
        catch (_) {
            // Ignore background check error
        }
    };

    app.whenReady().then(() => {
        // 监听 Sidecar 发起的优雅重启请求（<pluginRoot>/.relaunch-request）
        try {
            const rootDir = getPluginRoot();
            if (fs.existsSync(rootDir)) {
                let relaunchDebounce = null;
                const watcher = fs.watch(rootDir, (_ev, filename) => {
                    if (filename && String(filename) !== ".relaunch-request") return;
                    if (relaunchDebounce) clearTimeout(relaunchDebounce);
                    relaunchDebounce = setTimeout(() => {
                        const reqPath = path.join(rootDir, ".relaunch-request");
                        if (!fs.existsSync(reqPath)) return;
                        try {
                            const rawTs = Number(fs.readFileSync(reqPath, "utf8").trim());
                            fs.unlinkSync(reqPath);
                            const now = Date.now();
                            if (Number.isFinite(rawTs) && rawTs > 0 && rawTs <= now + 5000 && now - rawTs < 15000) {
                                triggerRelaunch();
                            }
                        }
                        catch (_) {
                            // Ignore concurrent removal
                        }
                    }, 80);
                });
                if (typeof watcher.on === "function") {
                    watcher.on("error", () => {});
                }
                if (typeof watcher.unref === "function") {
                    watcher.unref();
                }
            }
        }
        catch (_) {
            // Ignore fs.watch setup error
        }

        setTimeout(() => {
            void runIfDue();
        }, INITIAL_UPDATE_CHECK_DELAY_MS);
        const timer = setInterval(() => {
            void runIfDue();
        }, ONE_HOUR_MS);
        if (typeof timer.unref === "function") {
            timer.unref();
        }
    }).catch(() => {});
}

// 在模块加载早期尝试激活外置运行时并初始化调度器
resolveActiveRuntime();
ensureAutoUpdateScheduler();

exports.attachLoadingOverlay = function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    const rt = resolveActiveRuntime();
    if (rt && typeof rt.attachLoadingOverlay === "function") {
        return rt.attachLoadingOverlay(win, foregroundColor, backgroundColor);
    }
    const orig = loadOriginalOverlayModule();
    return orig.attachLoadingOverlay(win, foregroundColor, backgroundColor);
};

exports.getSessionWindowIcon = function getSessionWindowIcon() {
    const rt = resolveActiveRuntime();
    return rt && typeof rt.getSessionWindowIcon === "function" ? rt.getSessionWindowIcon() : "";
};

exports.getSessionWindowIconPath = function getSessionWindowIconPath() {
    const rt = resolveActiveRuntime();
    return rt && typeof rt.getSessionWindowIconPath === "function" ? rt.getSessionWindowIconPath() : "";
};

exports.getSessionTrayIcon = function getSessionTrayIcon() {
    const rt = resolveActiveRuntime();
    return rt && typeof rt.getSessionTrayIcon === "function" ? rt.getSessionTrayIcon() : null;
};

exports.getLocalizedAppDisplayName = function getLocalizedAppDisplayName() {
    const rt = resolveActiveRuntime();
    return rt && typeof rt.getLocalizedAppDisplayName === "function" ? rt.getLocalizedAppDisplayName() : "";
};

exports.applyRandomTaskbarIcon = function applyRandomTaskbarIcon(win) {
    const rt = resolveActiveRuntime();
    if (rt && typeof rt.applyRandomTaskbarIcon === "function") {
        return rt.applyRandomTaskbarIcon(win);
    }
};

exports.notifyOfficialUpdateStarting = notifyOfficialUpdateStarting;
/* __AG_SHITTIM_CHEST_LOADER_END__ */
