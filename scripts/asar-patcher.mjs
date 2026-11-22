import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

const DEFAULT_ASAR_PATH = path.join(
  process.env.LOCALAPPDATA || "C:\\Users\\LLYSH\\AppData\\Local",
  "Programs",
  "antigravity",
  "resources",
  "app.asar"
);

const HTML_SOURCE_PATH = path.join(PROJECT_ROOT, "src", "shittim-chest.html");
const PATCH_TEMPLATE_PATH = path.join(PROJECT_ROOT, "src", "loadingOverlay.patch.js");
const BG_DAY_PATH = path.join(PROJECT_ROOT, "assets", "BG_AronaRoom.jpg");
const BG_NIGHT_PATH = path.join(PROJECT_ROOT, "assets", "BG_AronaRoom_Night.jpg");
const AVATAR_ARONA_PATH = path.join(PROJECT_ROOT, "assets", "A.R.O.N.A-Arona-avatar.png");
const AVATAR_PLANA_PATH = path.join(PROJECT_ROOT, "assets", "A.R.O.N.A-Plana-avatar.png");
const SCHALE_MARK_PATH = path.join(PROJECT_ROOT, "assets", "schale-mark.png");
const ARONA_HALO_PATH = path.join(PROJECT_ROOT, "assets", "arona-halo.png");
const COMPOSER_DECOR_PATH = path.join(PROJECT_ROOT, "assets", "Image_Attend_Event20Days_1015.png");
const FIELD_CAMPAIGN_PATH = path.join(PROJECT_ROOT, "assets", "Field_Campaign_Result_Bg.png");
const BATTLE_PASS_PATH = path.join(PROJECT_ROOT, "assets", "Emblem_BG_BattlePass_1.png");
const BATTLE_PASS_2_PATH = path.join(PROJECT_ROOT, "assets", "Emblem_BG_BattlePass_2.png");
const CLUE_DECO_PATH = path.join(PROJECT_ROOT, "assets", "Img_ClueSearch_BgComplete_Deco_857.png");
const SCHALE_LOGIN_PATH = path.join(PROJECT_ROOT, "assets", "Login_Image_SCHALE.png");
const GSC_MARK_PATH = path.join(PROJECT_ROOT, "assets", "联邦学生会.png");
const TASKBAR_ICON_1_PATH = path.join(PROJECT_ROOT, "assets", "WorldRaid_Icon_Siddim_01.png");
const TASKBAR_ICON_2_PATH = path.join(PROJECT_ROOT, "assets", "WorldRaid_Icon_Siddim_02.png");

const ASAR_BLOCK_SIZE = 4 * 1024 * 1024; // 4MB per block (Electron standard)

/**
 * 计算 Buffer 的 SHA256 完整性结构（对齐 Electron ASAR v3+ integrity 规范）
 * @param {Buffer} buf 文件二进制数据
 */
function computeIntegrity(buf) {
  const fullHash = crypto.createHash("sha256").update(buf).digest("hex");
  const blocks = [];
  for (let i = 0; i < buf.length; i += ASAR_BLOCK_SIZE) {
    const slice = buf.subarray(i, Math.min(i + ASAR_BLOCK_SIZE, buf.length));
    blocks.push(crypto.createHash("sha256").update(slice).digest("hex"));
  }
  if (blocks.length === 0) {
    blocks.push(fullHash);
  }
  return {
    algorithm: "SHA256",
    hash: fullHash,
    blockSize: ASAR_BLOCK_SIZE,
    blocks,
  };
}

/**
 * 解析 ASAR 归档文件，返回 Header JSON 树与数据区起始偏移量
 * @param {Buffer} asarBuf 完整 ASAR 文件 Buffer
 */
function parseAsarArchive(asarBuf) {
  const headerPayloadSize = asarBuf.readUInt32LE(4);
  const strLen = asarBuf.readUInt32LE(12);
  const headerJsonStr = asarBuf.subarray(16, 16 + strLen).toString("utf-8");
  const headerTree = JSON.parse(headerJsonStr);
  const dataBaseOffset = 8 + headerPayloadSize;
  return { headerTree, dataBaseOffset };
}

/**
 * 将内存中的文件节点树与替换映射重新序列化为标准 Electron ASAR Buffer
 * @param {object} rootTree 原始 Header JSON 对象
 * @param {Buffer} originalAsarBuf 原始 ASAR 文件 Buffer
 * @param {number} oldDataBaseOffset 原始数据区偏移
 * @param {Map<string, Buffer>} replacements 路径 -> 新文件内容的映射表（如 "dist/loadingOverlay.js"）
 */
function buildPatchedAsarBuffer(rootTree, originalAsarBuf, oldDataBaseOffset, replacements) {
  const dataChunks = [];
  let currentOffset = 0n;

  function cloneAndRepackNode(node, relPath) {
    if (node.files) {
      const newFiles = {};
      for (const [name, child] of Object.entries(node.files)) {
        const childPath = relPath ? `${relPath}/${name}` : name;
        newFiles[name] = cloneAndRepackNode(child, childPath);
      }
      return { files: newFiles };
    }

    // 处理 unpacked 外部文件（不存储在 ASAR 数据流内）
    if (node.unpacked) {
      return { ...node };
    }

    let fileBuf;
    if (replacements.has(relPath)) {
      fileBuf = replacements.get(relPath);
    } else {
      const oldOffset = Number(node.offset);
      const oldSize = Number(node.size);
      fileBuf = originalAsarBuf.subarray(
        oldDataBaseOffset + oldOffset,
        oldDataBaseOffset + oldOffset + oldSize
      );
    }

    const newNode = {
      ...node,
      size: fileBuf.length,
      offset: currentOffset.toString(),
      integrity: computeIntegrity(fileBuf),
    };

    dataChunks.push(fileBuf);
    currentOffset += BigInt(fileBuf.length);
    return newNode;
  }

  const newRootTree = cloneAndRepackNode(rootTree, "");
  const headerJsonBytes = Buffer.from(JSON.stringify(newRootTree), "utf-8");
  const strLen = headerJsonBytes.length;

  // Chromium Pickle 对齐到 4 字节边界
  const paddingBytes = (4 - (strLen % 4)) % 4;
  const alignedStrAreaSize = 4 + strLen + paddingBytes;
  const headerPayloadSize = 4 + alignedStrAreaSize;

  const pickleHeader = Buffer.alloc(16 + strLen + paddingBytes);
  pickleHeader.writeUInt32LE(4, 0);
  pickleHeader.writeUInt32LE(headerPayloadSize, 4);
  pickleHeader.writeUInt32LE(alignedStrAreaSize, 8);
  pickleHeader.writeUInt32LE(strLen, 12);
  headerJsonBytes.copy(pickleHeader, 16);

  return Buffer.concat([pickleHeader, ...dataChunks]);
}

/**
 * 生成已完成热加载路径与 Base64 内联保底注入的 loadingOverlay.js Buffer
 */
function buildPatchedLoadingOverlayBuffer() {
  if (!fs.existsSync(HTML_SOURCE_PATH)) {
    throw new Error(`找不到动画 HTML 源码文件: ${HTML_SOURCE_PATH}`);
  }
  if (!fs.existsSync(PATCH_TEMPLATE_PATH)) {
    throw new Error(`找不到桥接模块模板文件: ${PATCH_TEMPLATE_PATH}`);
  }

  const htmlContent = fs.readFileSync(HTML_SOURCE_PATH, "utf-8");
  const htmlBase64 = Buffer.from(htmlContent, "utf-8").toString("base64");
  const normalizedHtmlPath = HTML_SOURCE_PATH.replace(/\\/g, "\\\\");

  const bgDayBase64 = fs.existsSync(BG_DAY_PATH)
    ? fs.readFileSync(BG_DAY_PATH).toString("base64")
    : "";
  const bgNightBase64 = fs.existsSync(BG_NIGHT_PATH)
    ? fs.readFileSync(BG_NIGHT_PATH).toString("base64")
    : "";
  const avatarAronaBase64 = fs.existsSync(AVATAR_ARONA_PATH)
    ? fs.readFileSync(AVATAR_ARONA_PATH).toString("base64")
    : "";
  const avatarPlanaBase64 = fs.existsSync(AVATAR_PLANA_PATH)
    ? fs.readFileSync(AVATAR_PLANA_PATH).toString("base64")
    : "";
  const schaleBase64 = fs.existsSync(SCHALE_MARK_PATH)
    ? fs.readFileSync(SCHALE_MARK_PATH).toString("base64")
    : "";
  const haloBase64 = fs.existsSync(ARONA_HALO_PATH)
    ? fs.readFileSync(ARONA_HALO_PATH).toString("base64")
    : "";
  const composerDecorBase64 = fs.existsSync(COMPOSER_DECOR_PATH)
    ? fs.readFileSync(COMPOSER_DECOR_PATH).toString("base64")
    : "";
  const fieldCampaignBase64 = fs.existsSync(FIELD_CAMPAIGN_PATH)
    ? fs.readFileSync(FIELD_CAMPAIGN_PATH).toString("base64")
    : "";
  const battlePassBase64 = fs.existsSync(BATTLE_PASS_PATH)
    ? fs.readFileSync(BATTLE_PASS_PATH).toString("base64")
    : "";
  const battlePass2Base64 = fs.existsSync(BATTLE_PASS_2_PATH)
    ? fs.readFileSync(BATTLE_PASS_2_PATH).toString("base64")
    : "";
  const clueDecoBase64 = fs.existsSync(CLUE_DECO_PATH)
    ? fs.readFileSync(CLUE_DECO_PATH).toString("base64")
    : "";
  const schaleLoginBase64 = fs.existsSync(SCHALE_LOGIN_PATH)
    ? fs.readFileSync(SCHALE_LOGIN_PATH).toString("base64")
    : "";
  const gscMarkBase64 = fs.existsSync(GSC_MARK_PATH)
    ? fs.readFileSync(GSC_MARK_PATH).toString("base64")
    : "";
  const taskbarIcon1Base64 = fs.existsSync(TASKBAR_ICON_1_PATH)
    ? fs.readFileSync(TASKBAR_ICON_1_PATH).toString("base64")
    : "";
  const taskbarIcon2Base64 = fs.existsSync(TASKBAR_ICON_2_PATH)
    ? fs.readFileSync(TASKBAR_ICON_2_PATH).toString("base64")
    : "";
  const normalizedBgDayPath = BG_DAY_PATH.replace(/\\/g, "\\\\");
  const normalizedBgNightPath = BG_NIGHT_PATH.replace(/\\/g, "\\\\");
  const normalizedAronaPath = AVATAR_ARONA_PATH.replace(/\\/g, "\\\\");
  const normalizedPlanaPath = AVATAR_PLANA_PATH.replace(/\\/g, "\\\\");
  const normalizedSchalePath = SCHALE_MARK_PATH.replace(/\\/g, "\\\\");
  const normalizedHaloPath = ARONA_HALO_PATH.replace(/\\/g, "\\\\");
  const normalizedComposerDecorPath = COMPOSER_DECOR_PATH.replace(/\\/g, "\\\\");
  const normalizedFieldCampaignPath = FIELD_CAMPAIGN_PATH.replace(/\\/g, "\\\\");
  const normalizedBattlePassPath = BATTLE_PASS_PATH.replace(/\\/g, "\\\\");
  const normalizedBattlePass2Path = BATTLE_PASS_2_PATH.replace(/\\/g, "\\\\");
  const normalizedClueDecoPath = CLUE_DECO_PATH.replace(/\\/g, "\\\\");
  const normalizedSchaleLoginPath = SCHALE_LOGIN_PATH.replace(/\\/g, "\\\\");
  const normalizedGscMarkPath = GSC_MARK_PATH.replace(/\\/g, "\\\\");
  const normalizedTaskbarIcon1Path = TASKBAR_ICON_1_PATH.replace(/\\/g, "\\\\");
  const normalizedTaskbarIcon2Path = TASKBAR_ICON_2_PATH.replace(/\\/g, "\\\\");

  let patchJs = fs.readFileSync(PATCH_TEMPLATE_PATH, "utf-8");
  patchJs = patchJs.replace("__SHITTIM_HOT_RELOAD_HTML_PATH__", () => normalizedHtmlPath);
  patchJs = patchJs.replace("__SHITTIM_FALLBACK_HTML_BASE64__", () => htmlBase64);
  patchJs = patchJs.replace("__SHITTIM_BG_DAY_PATH__", () => normalizedBgDayPath);
  patchJs = patchJs.replace("__SHITTIM_BG_DAY_BASE64__", () => bgDayBase64);
  patchJs = patchJs.replace("__SHITTIM_BG_NIGHT_PATH__", () => normalizedBgNightPath);
  patchJs = patchJs.replace("__SHITTIM_BG_NIGHT_BASE64__", () => bgNightBase64);
  patchJs = patchJs.replace("__SHITTIM_AVATAR_ARONA_PATH__", () => normalizedAronaPath);
  patchJs = patchJs.replace("__SHITTIM_AVATAR_ARONA_BASE64__", () => avatarAronaBase64);
  patchJs = patchJs.replace("__SHITTIM_AVATAR_PLANA_PATH__", () => normalizedPlanaPath);
  patchJs = patchJs.replace("__SHITTIM_AVATAR_PLANA_BASE64__", () => avatarPlanaBase64);
  patchJs = patchJs.replace("__SHITTIM_SCHALE_PATH__", () => normalizedSchalePath);
  patchJs = patchJs.replace("__SHITTIM_SCHALE_BASE64__", () => schaleBase64);
  patchJs = patchJs.replace("__SHITTIM_HALO_PATH__", () => normalizedHaloPath);
  patchJs = patchJs.replace("__SHITTIM_HALO_BASE64__", () => haloBase64);
  patchJs = patchJs.replace("__SHITTIM_COMPOSER_DECOR_PATH__", () => normalizedComposerDecorPath);
  patchJs = patchJs.replace("__SHITTIM_COMPOSER_DECOR_BASE64__", () => composerDecorBase64);
  patchJs = patchJs.replace("__SHITTIM_FIELD_CAMPAIGN_PATH__", () => normalizedFieldCampaignPath);
  patchJs = patchJs.replace("__SHITTIM_FIELD_CAMPAIGN_BASE64__", () => fieldCampaignBase64);
  patchJs = patchJs.replace("__SHITTIM_BATTLE_PASS_PATH__", () => normalizedBattlePassPath);
  patchJs = patchJs.replace("__SHITTIM_BATTLE_PASS_BASE64__", () => battlePassBase64);
  patchJs = patchJs.replace("__SHITTIM_BATTLE_PASS_2_PATH__", () => normalizedBattlePass2Path);
  patchJs = patchJs.replace("__SHITTIM_BATTLE_PASS_2_BASE64__", () => battlePass2Base64);
  patchJs = patchJs.replace("__SHITTIM_CLUE_DECO_PATH__", () => normalizedClueDecoPath);
  patchJs = patchJs.replace("__SHITTIM_CLUE_DECO_BASE64__", () => clueDecoBase64);
  patchJs = patchJs.replace("__SHITTIM_SCHALE_LOGIN_PATH__", () => normalizedSchaleLoginPath);
  patchJs = patchJs.replace("__SHITTIM_SCHALE_LOGIN_BASE64__", () => schaleLoginBase64);
  patchJs = patchJs.replace("__SHITTIM_GSC_MARK_PATH__", () => normalizedGscMarkPath);
  patchJs = patchJs.replace("__SHITTIM_GSC_MARK_BASE64__", () => gscMarkBase64);
  patchJs = patchJs.replace("__SHITTIM_TASKBAR_ICON_1_PATH__", () => normalizedTaskbarIcon1Path);
  patchJs = patchJs.replace("__SHITTIM_TASKBAR_ICON_1_BASE64__", () => taskbarIcon1Base64);
  patchJs = patchJs.replace("__SHITTIM_TASKBAR_ICON_2_PATH__", () => normalizedTaskbarIcon2Path);
  patchJs = patchJs.replace("__SHITTIM_TASKBAR_ICON_2_BASE64__", () => taskbarIcon2Base64);

  return Buffer.from(patchJs, "utf-8");
}

/**
 * 从原始 ASAR Buffer 中读取指定相对路径文件（支持后续安全轻量补丁）
 * @param {object} rootTree
 * @param {Buffer} asarBuf
 * @param {number} dataBaseOffset
 * @param {string} relPath
 * @returns {Buffer | null}
 */
function readFileFromAsarBuffer(rootTree, asarBuf, dataBaseOffset, relPath) {
  const parts = relPath.split("/").filter(Boolean);
  let cur = rootTree;
  for (const part of parts) {
    if (!cur || !cur.files || !cur.files[part]) {
      return null;
    }
    cur = cur.files[part];
  }
  if (!cur || cur.unpacked || cur.offset === undefined || cur.size === undefined) {
    return null;
  }
  const off = Number(cur.offset);
  const sz = Number(cur.size);
  return asarBuf.subarray(dataBaseOffset + off, dataBaseOffset + off + sz);
}

/**
 * 对单份原始源码依次施加可独立降级的文本补丁，未命中任意一条时仅打印提示并跳过该项
 * @param {Buffer | null} originalBuf 原始文件 Buffer
 * @param {Array<{ target: string, replacement: string, missHint: string }>} rules 补丁规则列表
 * @returns {Buffer | null}
 */
function applyDegradableTextPatches(originalBuf, rules) {
  if (!originalBuf) return null;
  let patched = originalBuf.toString("utf-8");
  let changed = false;
  for (const rule of rules) {
    if (!patched.includes(rule.target)) {
      console.log(rule.missHint);
      continue;
    }
    patched = patched.replace(rule.target, () => rule.replacement);
    changed = true;
  }
  return changed ? Buffer.from(patched, "utf-8") : null;
}

/**
 * 为 dist/tray.js 施加可降级轻补丁：非 macOS 系统托盘优先读取当次启动随机什亭图标与本地化悬停名
 * @param {Buffer | null} originalBuf
 * @returns {Buffer | null}
 */
function buildPatchedTrayBuffer(originalBuf) {
  return applyDegradableTextPatches(originalBuf, [
    {
      target: "const icon = electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
      replacement:
        "const icon = (!(0, utils_1.isMacOS)() && (() => { try { return require('./loadingOverlay').getSessionTrayIcon?.(); } catch (_) { return null; } })()) || electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
      missHint: "[提示] dist/tray.js 图标行结构已变更，跳过托盘图标联动",
    },
    {
      target: "tray.setToolTip(electron_1.app.getName());",
      replacement:
        "tray.setToolTip((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })());",
      missHint: "[提示] dist/tray.js 托盘提示行结构已变更，跳过托盘悬停名联动",
    },
  ]);
}

/**
 * 为 dist/utils.js 施加可降级轻补丁：在建窗期注入多分辨率随机 .ico 路径并锁定本地化窗口标题
 * @param {Buffer | null} originalBuf
 * @returns {Buffer | null}
 */
function buildPatchedUtilsBuffer(originalBuf) {
  return applyDegradableTextPatches(originalBuf, [
    {
      target: "...(options?.inactive ? { show: false } : {}),",
      replacement: "...(options?.inactive || process.platform === 'win32' ? { show: false } : {}),",
      missHint: "[提示] dist/utils.js 建窗显示属性结构已变更，跳过 Win10 隐身预置图标联动",
    },
    {
      target: "icon: path_1.default.join(__dirname, '..', 'icon.png'),",
      replacement:
        "icon: (() => { try { return require('./loadingOverlay').getSessionWindowIcon?.() || require('./loadingOverlay').getSessionWindowIconPath?.() || path_1.default.join(__dirname, '..', 'icon.png'); } catch (_) { return path_1.default.join(__dirname, '..', 'icon.png'); } })(),",
      missHint: "[提示] dist/utils.js 图标行结构已变更，跳过窗口创建期图标联动",
    },
    {
      target: "title: electron_1.app.getName() + badge,",
      replacement:
        "title: (() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })() + badge,",
      missHint: "[提示] dist/utils.js 建窗标题行结构已变更，跳过初始窗口标题联动",
    },
    {
      target: "    if (initialWindowState.isFullScreen) {",
      replacement:
        "    if (process.platform === 'win32') {\n        try { require('./loadingOverlay').applyRandomTaskbarIcon?.(win); } catch (_) {}\n    }\n    if (initialWindowState.isFullScreen) {",
      missHint: "[提示] dist/utils.js 窗口全屏/最大化前锚点已变更，跳过提前绑定任务栏属性",
    },
    {
      target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);",
      replacement:
        "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
      missHint: "[提示] dist/utils.js 挂载调用行结构已变更，跳过 Win10 延迟显窗联动",
    },
    {
      target: "win.setTitle(truncated + badge);",
      replacement:
        "win.setTitle((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || truncated; } catch (_) { return truncated; } })() + badge);",
      missHint: "[提示] dist/utils.js 标题同步行结构已变更，跳过动态标题锁定联动",
    },
  ]);
}

/**
 * 尝试将文件写入目标 ASAR 路径；若因 Antigravity 正在运行导致文件句柄锁定，
 * 则先通过 Rename 绕过 Windows 运行中锁定（Windows 允许重命名已打开的文件，然后写入新文件）。
 * @param {string} targetPath 目标文件路径
 * @param {Buffer} dataBuf 新文件内容
 */
function writeAsarSafely(targetPath, dataBuf) {
  const tempNewPath = `${targetPath}.shittim.new`;
  const lockedOldPath = `${targetPath}.shittim.locked`;

  fs.writeFileSync(tempNewPath, dataBuf);

  try {
    // 尝试直接原子替换
    fs.copyFileSync(tempNewPath, targetPath);
    fs.unlinkSync(tempNewPath);
    return { mode: "direct" };
  } catch (directErr) {
    // 若直接写入报 EBUSY / EPERM，尝试通过重命名活动文件再放置新文件
    try {
      if (fs.existsSync(lockedOldPath)) {
        try {
          fs.unlinkSync(lockedOldPath);
        } catch (_) {
          // ignore
        }
      }
      fs.renameSync(targetPath, lockedOldPath);
      fs.renameSync(tempNewPath, targetPath);
      return { mode: "rename-bypass" };
    } catch (renameErr) {
      if (fs.existsSync(tempNewPath)) {
        fs.unlinkSync(tempNewPath);
      }
      throw new Error(
        `写入 ${targetPath} 失败（文件被进程占用且无法重命名绕过: ${directErr.code || directErr.message}）。请先完全退出 Antigravity 后重试。`
      );
    }
  }
}

/**
 * 主入口：支持 install / restore / dry-run 三种命令
 */
function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "install";
  const customAsarIdx = args.indexOf("--asar");
  const asarPath = customAsarIdx !== -1 && args[customAsarIdx + 1]
    ? path.resolve(args[customAsarIdx + 1])
    : DEFAULT_ASAR_PATH;

  const backupPath = `${asarPath}.shittim.bak`;

  console.log("============================================================");
  console.log("  SHITTIM CHEST OS // ANTIGRAVITY 2.0 STARTUP PATCHER v1.0  ");
  console.log("============================================================");
  console.log(`目标 ASAR 路径: ${asarPath}`);

  if (!fs.existsSync(asarPath)) {
    console.error(`[错误] 未找到目标文件: ${asarPath}`);
    process.exit(1);
  }

  if (command === "restore") {
    if (!fs.existsSync(backupPath)) {
      console.error(`[错误] 未找到备份文件: ${backupPath}`);
      process.exit(1);
    }
    const bakBuf = fs.readFileSync(backupPath);
    const res = writeAsarSafely(asarPath, bakBuf);
    console.log(`[成功] 已从备份还原官方原版 app.asar (写入模式: ${res.mode})`);
    return;
  }

  // 读取当前或备份的原始 ASAR
  const sourceAsarPath = fs.existsSync(backupPath) ? backupPath : asarPath;
  const originalAsarBuf = fs.readFileSync(sourceAsarPath);

  if (command === "install" && !fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, originalAsarBuf);
    console.log(`[备份] 已创建原始 app.asar 安全备份 -> ${backupPath}`);
  }

  const { headerTree, dataBaseOffset } = parseAsarArchive(originalAsarBuf);
  const patchedOverlayBuf = buildPatchedLoadingOverlayBuffer();
  const patchedTrayBuf = buildPatchedTrayBuffer(
    readFileFromAsarBuffer(headerTree, originalAsarBuf, dataBaseOffset, "dist/tray.js")
  );
  const patchedUtilsBuf = buildPatchedUtilsBuffer(
    readFileFromAsarBuffer(headerTree, originalAsarBuf, dataBaseOffset, "dist/utils.js")
  );

  const replacements = new Map([
    ["dist/loadingOverlay.js", patchedOverlayBuf],
  ]);
  if (patchedTrayBuf) {
    replacements.set("dist/tray.js", patchedTrayBuf);
  }
  if (patchedUtilsBuf) {
    replacements.set("dist/utils.js", patchedUtilsBuf);
  }

  const newAsarBuf = buildPatchedAsarBuffer(
    headerTree,
    originalAsarBuf,
    dataBaseOffset,
    replacements
  );

  // 校验重打包后的 ASAR 结构合法性（核对所有被替换文件节点大小）
  const verifyParsed = parseAsarArchive(newAsarBuf);
  const distFiles = verifyParsed.headerTree?.files?.dist?.files || {};
  for (const [relPath, expectedBuf] of replacements.entries()) {
    const fileName = relPath.replace(/^dist\//, "");
    const verifyNode = distFiles[fileName];
    if (!verifyNode || verifyNode.size !== expectedBuf.length) {
      throw new Error(`重打包自检未通过：${relPath} 节点大小不匹配！`);
    }
  }

  const replacedList = Array.from(replacements.keys()).join(", ");

  if (command === "dry-run") {
    const dryOutPath = path.join(PROJECT_ROOT, "scripts", ".test-patched.asar");
    fs.writeFileSync(dryOutPath, newAsarBuf);
    console.log(`[验证通过] Dry-run 封包自检成功！`);
    console.log(`  -> 注入模块列表: ${replacedList}`);
    console.log(`  -> 主注入大小: ${patchedOverlayBuf.length} bytes`);
    console.log(`  -> 新 ASAR 总大小: ${newAsarBuf.length} bytes`);
    console.log(`  -> 热加载绑定路径: ${HTML_SOURCE_PATH}`);
    fs.unlinkSync(dryOutPath);
    return;
  }

  const writeRes = writeAsarSafely(asarPath, newAsarBuf);
  console.log(`[成功] 什亭之匣 (Shittim Chest) 启动动画与主题已注入！(写入模式: ${writeRes.mode})`);
  console.log(`[注入模块] ${replacedList}`);
  console.log(`[新 ASAR 大小] ${newAsarBuf.length} bytes`);
  console.log(`[热加载已激活] 您随时可直接编辑: ${HTML_SOURCE_PATH}`);
  console.log(`               修改保存后无需重新运行本脚本，重启 Antigravity 2.0 即可生效！`);
}

try {
  main();
} catch (err) {
  console.error(`\n[执行异常] ${err.message}`);
  process.exit(1);
}
