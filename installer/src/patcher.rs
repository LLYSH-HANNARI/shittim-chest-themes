use crate::asar::AsarArchive;
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const LOADER_VERSION: u32 = 1;

const LOADER_START_MARKER: &str = "/* __AG_SHITTIM_CHEST_LOADER_START__ */";
const ORIG_B64_START_MARKER: &str = "/* __AG_SHITTIM_ORIG_OVERLAY_B64_START__ */";
const ORIG_B64_END_MARKER: &str = "/* __AG_SHITTIM_ORIG_OVERLAY_B64_END__ */";
const ORIG_B64_PLACEHOLDER: &str = "__SHITTIM_ORIG_OVERLAY_B64_PLACEHOLDER__";

/// 编译期直接内嵌标准引导垫片源码
const LOADER_SHIM_TEMPLATE: &str = include_str!("../../adapters/antigravity/loader-shim.js");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsarInspection {
    pub exists: bool,
    pub patched: bool,
    pub loader_version: Option<u32>,
    pub app_version: Option<String>,
    pub sha256: Option<String>,
    pub has_effort_slider: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchReport {
    pub patched_files: Vec<String>,
    pub skipped_hints: Vec<String>,
    pub write_mode: String,
    pub sha256: String,
}

struct RuleVariant {
    target: &'static str,
    replacement: &'static str,
}

struct TextRule {
    id: &'static str,
    variants: Vec<RuleVariant>,
    miss_hint: &'static str,
}

fn tray_rules() -> Vec<TextRule> {
    vec![
        TextRule {
            id: "TRAY_ICON",
            variants: vec![
                // Antigravity 2.39.0+: iconPath 通过 utils_1.getAppIconPath() 解析
                RuleVariant {
                    target: "const icon = electron_1.nativeImage.createFromPath(iconPath);",
                    replacement: "const icon = (!(0, utils_1.isMacOS)() && (() => { try { return require('./loadingOverlay').getSessionTrayIcon?.(); } catch (_) { return null; } })()) || electron_1.nativeImage.createFromPath(iconPath);",
                },
                // 旧版 Antigravity (< 2.39.0)
                RuleVariant {
                    target: "const icon = electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
                    replacement: "const icon = (!(0, utils_1.isMacOS)() && (() => { try { return require('./loadingOverlay').getSessionTrayIcon?.(); } catch (_) { return null; } })()) || electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
                },
            ],
            miss_hint: "dist/tray.js 图标行结构已变更，跳过托盘图标联动",
        },
        TextRule {
            id: "TRAY_TOOLTIP",
            variants: vec![RuleVariant {
                target: "tray.setToolTip(electron_1.app.getName());",
                replacement: "tray.setToolTip((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })());",
            }],
            miss_hint: "dist/tray.js 托盘提示行结构已变更，跳过托盘悬停名联动",
        },
    ]
}

fn utils_rules() -> Vec<TextRule> {
    vec![
        TextRule {
            id: "UTILS_INACTIVE_SHOW",
            variants: vec![RuleVariant {
                target: "...(options?.inactive ? { show: false } : {}),",
                replacement: "...(options?.inactive || process.platform === 'win32' ? { show: false } : {}),",
            }],
            miss_hint: "dist/utils.js 建窗显示属性结构已变更，跳过 Win10 隐身预置图标联动",
        },
        TextRule {
            id: "UTILS_WINDOW_ICON",
            variants: vec![
                // Antigravity 2.39.0+
                RuleVariant {
                    target: "icon: getAppIconPath(),",
                    replacement: "icon: (() => { try { return require('./loadingOverlay').getSessionWindowIcon?.() || require('./loadingOverlay').getSessionWindowIconPath?.() || getAppIconPath(); } catch (_) { return getAppIconPath(); } })(),",
                },
                // 旧版 Antigravity (< 2.39.0)
                RuleVariant {
                    target: "icon: path_1.default.join(__dirname, '..', 'icon.png'),",
                    replacement: "icon: (() => { try { return require('./loadingOverlay').getSessionWindowIcon?.() || require('./loadingOverlay').getSessionWindowIconPath?.() || path_1.default.join(__dirname, '..', 'icon.png'); } catch (_) { return path_1.default.join(__dirname, '..', 'icon.png'); } })(),",
                },
            ],
            miss_hint: "dist/utils.js 图标行结构已变更，跳过窗口创建期图标联动",
        },
        TextRule {
            id: "UTILS_INITIAL_TITLE",
            variants: vec![RuleVariant {
                target: "title: electron_1.app.getName() + badge,",
                replacement: "title: (() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })() + badge,",
            }],
            miss_hint: "dist/utils.js 建窗标题行结构已变更，跳过初始窗口标题联动",
        },
        TextRule {
            id: "UTILS_FULLSCREEN_ANCHOR",
            variants: vec![RuleVariant {
                target: "    if (initialWindowState.isFullScreen) {",
                replacement: "    if (process.platform === 'win32') {\n        try { require('./loadingOverlay').applyRandomTaskbarIcon?.(win); } catch (_) {}\n    }\n    if (initialWindowState.isFullScreen) {",
            }],
            miss_hint: "dist/utils.js 窗口全屏/最大化前锚点已变更，跳过提前绑定任务栏属性",
        },
        TextRule {
            id: "UTILS_ATTACH_SHOW",
            variants: vec![
                // Antigravity 2.39.0+ (LF)
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        customWindowControls,\n    });",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        customWindowControls,\n    });\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
                },
                // Antigravity 2.39.0+ (CRLF)
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\r\n        customWindowControls,\r\n    });",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\r\n        customWindowControls,\r\n    });\r\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\r\n        win.show?.();\r\n    }",
                },
                // 旧版 Antigravity (< 2.39.0)
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
                },
            ],
            miss_hint: "dist/utils.js 挂载调用行结构已变更，跳过 Win10 延迟显窗联动",
        },
        TextRule {
            id: "UTILS_DYNAMIC_TITLE",
            variants: vec![RuleVariant {
                target: "win.setTitle(truncated + badge);",
                replacement: "win.setTitle((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || truncated; } catch (_) { return truncated; } })() + badge);",
            }],
            miss_hint: "dist/utils.js 标题同步行结构已变更，跳过动态标题锁定联动",
        },
    ]
}

fn updater_rules() -> Vec<TextRule> {
    vec![TextRule {
        id: "UPDATER_WATCH_RELAY",
        variants: vec![RuleVariant {
            target: "const updater = electron_updater_1.autoUpdater;",
            replacement: "try { require('./loadingOverlay').notifyOfficialUpdateStarting?.(); } catch (_) {}\n    const updater = electron_updater_1.autoUpdater;",
        }],
        miss_hint: "dist/updater.js 结构已变更，跳过官方更新接力钩子",
    }]
}

/// 剥离并精确还原由 /* __AG_SHITTIM_PATCH:<ID>:ORIG=<b64>__ */ ... /* __AG_SHITTIM_PATCH:<ID>:END__ */ 包裹的所有片段
pub fn revert_marked_patches(input: &str) -> Result<(String, bool)> {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    let mut reverted_any = false;

    while let Some(rel_start) = input[cursor..].find("/* __AG_SHITTIM_PATCH:") {
        let start = cursor + rel_start;
        out.push_str(&input[cursor..start]);

        let rest = &input[start..];
        let Some(header_close_rel) = rest.find("__ */") else {
            out.push_str(rest);
            cursor = input.len();
            break;
        };
        let header = &rest[..header_close_rel];
        let Some(orig_pos) = header.find(":ORIG=") else {
            out.push_str(&rest[..header_close_rel + 5]);
            cursor = start + header_close_rel + 5;
            continue;
        };
        let id = &header["/* __AG_SHITTIM_PATCH:".len()..orig_pos];
        let b64 = &header[orig_pos + ":ORIG=".len()..];
        let end_marker = format!("/* __AG_SHITTIM_PATCH:{id}:END__ */");
        let after_header = start + header_close_rel + 5;
        let Some(end_rel) = input[after_header..].find(&end_marker) else {
            bail!("损坏的补丁标记块 {id}：缺少结束标记");
        };

        let orig_bytes = B64
            .decode(b64)
            .with_context(|| format!("解码补丁原始文本失败: {id}"))?;
        let orig_text = String::from_utf8(orig_bytes)
            .with_context(|| format!("补丁原始文本不是合法 UTF-8: {id}"))?;
        out.push_str(&orig_text);
        cursor = after_header + end_rel + end_marker.len();
        reverted_any = true;
    }

    if cursor < input.len() {
        out.push_str(&input[cursor..]);
    }
    Ok((out, reverted_any))
}

fn apply_marked_rules(original_text: &str, rules: &[TextRule]) -> Result<(Option<String>, Vec<String>)> {
    let (clean, _) = revert_marked_patches(original_text)?;
    let mut current = clean;
    let mut changed = false;
    let mut skipped = Vec::new();

    for rule in rules {
        let mut matched = false;
        for variant in &rule.variants {
            if let Some(pos) = current.find(variant.target) {
                let orig_b64 = B64.encode(variant.target.as_bytes());
                let wrapped = format!(
                    "/* __AG_SHITTIM_PATCH:{}:ORIG={}__ */{}/* __AG_SHITTIM_PATCH:{}:END__ */",
                    rule.id, orig_b64, variant.replacement, rule.id
                );
                let mut next = String::with_capacity(current.len() + wrapped.len());
                next.push_str(&current[..pos]);
                next.push_str(&wrapped);
                next.push_str(&current[pos + variant.target.len()..]);
                current = next;
                changed = true;
                matched = true;
                break;
            }
        }
        if !matched {
            skipped.push(rule.miss_hint.to_string());
        }
    }

    Ok((if changed { Some(current) } else { None }, skipped))
}

/// 从 dist/loadingOverlay.js 中提取官方原版源码（若已打过新垫片则解出内嵌 ORIG_B64；否则直接取当前全文）
fn extract_original_overlay_bytes(current_overlay: &[u8]) -> Result<Vec<u8>> {
    let text = String::from_utf8_lossy(current_overlay);
    if text.contains(LOADER_START_MARKER) {
        if let Some(s) = text.find(ORIG_B64_START_MARKER) {
            let after_start = s + ORIG_B64_START_MARKER.len();
            if let Some(rel_e) = text[after_start..].find(ORIG_B64_END_MARKER) {
                let section = &text[after_start..after_start + rel_e];
                if let Some(q1) = section.find('"') {
                    if let Some(q2) = section[q1 + 1..].find('"') {
                        let b64 = &section[q1 + 1..q1 + 1 + q2];
                        if !b64.is_empty() && b64 != ORIG_B64_PLACEHOLDER {
                            return B64
                                .decode(b64)
                                .context("解码垫片内嵌的原版 loadingOverlay.js 失败");
                        }
                    }
                }
            }
        }
        bail!("检测到已注入垫片，但无法提取内嵌的原版 loadingOverlay.js");
    }
    Ok(current_overlay.to_vec())
}

fn build_shim_bytes(original_overlay: &[u8]) -> Result<Vec<u8>> {
    if !LOADER_SHIM_TEMPLATE.contains(ORIG_B64_PLACEHOLDER) {
        bail!("loader-shim.js 缺少原版 Base64 占位符");
    }
    let b64 = B64.encode(original_overlay);
    let rendered = LOADER_SHIM_TEMPLATE.replacen(ORIG_B64_PLACEHOLDER, &b64, 1);
    Ok(rendered.into_bytes())
}

pub fn sha256_bytes(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// 检查指定 app.asar 的注入与共存状态
pub fn inspect_asar(asar_path: &Path) -> Result<AsarInspection> {
    if !asar_path.exists() {
        return Ok(AsarInspection {
            exists: false,
            patched: false,
            loader_version: None,
            app_version: None,
            sha256: None,
            has_effort_slider: false,
        });
    }
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let sha256 = Some(sha256_bytes(&raw));
    let archive = AsarArchive::parse(&raw)?;

    let app_version = archive
        .read_file("package.json")?
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("version").and_then(|s| s.as_str()).map(|s| s.to_string()));

    let overlay = archive.read_file("dist/loadingOverlay.js")?.unwrap_or_default();
    let overlay_str = String::from_utf8_lossy(&overlay);
    let patched = overlay_str.contains(LOADER_START_MARKER);
    let loader_version = if patched {
        overlay_str
            .split("__AG_SHITTIM_LOADER_VERSION=")
            .nth(1)
            .and_then(|s| s.split("__").next())
            .and_then(|n| n.parse::<u32>().ok())
    } else {
        None
    };

    let main_js = archive.read_file("dist/main.js")?.unwrap_or_default();
    let has_effort_slider = String::from_utf8_lossy(&main_js).contains("__AG_CODEX_EFFORT_SLIDER_MAIN_START__");

    Ok(AsarInspection {
        exists: true,
        patched,
        loader_version,
        app_version,
        sha256,
        has_effort_slider,
    })
}

/// 对 ASAR 字节流执行就地增量注入（供单元测试与磁盘写入共用）
pub fn build_patched_asar_bytes(raw: &[u8]) -> Result<(Vec<u8>, Vec<String>, Vec<String>)> {
    let archive = AsarArchive::parse(raw)?;
    let orig_overlay = archive
        .read_file("dist/loadingOverlay.js")?
        .context("目标 app.asar 缺少 dist/loadingOverlay.js")?;
    let clean_orig_overlay = extract_original_overlay_bytes(&orig_overlay)?;
    let shim_bytes = build_shim_bytes(&clean_orig_overlay)?;

    let mut replacements = BTreeMap::new();
    let mut patched_files = vec!["dist/loadingOverlay.js".to_string()];
    let mut skipped_hints = Vec::new();
    replacements.insert("dist/loadingOverlay.js".to_string(), shim_bytes);

    let rule_sets: [(&str, Vec<TextRule>); 3] = [
        ("dist/tray.js", tray_rules()),
        ("dist/utils.js", utils_rules()),
        ("dist/updater.js", updater_rules()),
    ];

    for (rel_path, rules) in rule_sets {
        if let Some(buf) = archive.read_file(rel_path)? {
            let text = String::from_utf8(buf)
                .with_context(|| format!("{rel_path} 不是合法 UTF-8"))?;
            let (patched_opt, skipped) = apply_marked_rules(&text, &rules)?;
            skipped_hints.extend(skipped);
            if let Some(patched_text) = patched_opt {
                replacements.insert(rel_path.to_string(), patched_text.into_bytes());
                patched_files.push(rel_path.to_string());
            }
        }
    }

    let new_asar = archive.repack(&replacements)?;
    Ok((new_asar, patched_files, skipped_hints))
}

/// 对 ASAR 字节流执行精确卸载还原（仅剥离什亭自身标记，绝不碰其他插件）
pub fn build_unpatched_asar_bytes(raw: &[u8]) -> Result<(Vec<u8>, Vec<String>)> {
    let archive = AsarArchive::parse(raw)?;
    let mut replacements = BTreeMap::new();
    let mut restored_files = Vec::new();

    if let Some(overlay) = archive.read_file("dist/loadingOverlay.js")? {
        if String::from_utf8_lossy(&overlay).contains(LOADER_START_MARKER) {
            let orig = extract_original_overlay_bytes(&overlay)?;
            replacements.insert("dist/loadingOverlay.js".to_string(), orig);
            restored_files.push("dist/loadingOverlay.js".to_string());
        }
    }

    for rel_path in ["dist/tray.js", "dist/utils.js", "dist/updater.js"] {
        if let Some(buf) = archive.read_file(rel_path)? {
            let text = String::from_utf8(buf)
                .with_context(|| format!("{rel_path} 不是合法 UTF-8"))?;
            let (reverted, changed) = revert_marked_patches(&text)?;
            if changed {
                replacements.insert(rel_path.to_string(), reverted.into_bytes());
                restored_files.push(rel_path.to_string());
            }
        }
    }

    if replacements.is_empty() {
        return Ok((raw.to_vec(), restored_files));
    }
    let new_asar = archive.repack(&replacements)?;
    Ok((new_asar, restored_files))
}

fn clear_readonly_if_needed(path: &Path) {
    if let Ok(meta) = fs::metadata(path) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            perms.set_readonly(false);
            let _ = fs::set_permissions(path, perms);
        }
    }
}

/// 清理同目录遗留的 .shittim.*.new / .locked 临时文件（仍被占用则安静跳过）
fn cleanup_stale_asar_temps(parent: &Path, file_name: &str) {
    let prefix = format!("{file_name}.shittim");
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with(&prefix)
            && (name_str.ends_with(".new") || name_str.ends_with(".locked"))
        {
            clear_readonly_if_needed(&entry.path());
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// 安全写入目标 app.asar（采用 PID+时间戳唯一临时名、短退避重试，并在 Windows 占用时自动 rename 绕过）
pub fn write_asar_safely(target_path: &Path, data: &[u8]) -> Result<String> {
    let parent = target_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = target_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    cleanup_stale_asar_temps(parent, file_name);
    clear_readonly_if_needed(target_path);

    let pid = std::process::id();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let backoffs_ms = [0u64, 120, 260, 480];

    let mut last_write_err: Option<String> = None;
    let mut temp_new_opt: Option<PathBuf> = None;
    for (idx, delay) in backoffs_ms.iter().enumerate() {
        if *delay > 0 {
            thread::sleep(Duration::from_millis(*delay));
        }
        let candidate = parent.join(format!("{file_name}.shittim.{pid}.{ts}.{idx}.new"));
        match fs::write(&candidate, data) {
            Ok(()) => {
                temp_new_opt = Some(candidate);
                break;
            }
            Err(err) => {
                last_write_err = Some(format!("写入临时文件 {} 失败: {err}", candidate.display()));
            }
        }
    }

    let Some(temp_new) = temp_new_opt else {
        bail!(
            "{}（目录可能受权限保护或被杀软/并发进程拦截）",
            last_write_err.unwrap_or_else(|| "写入临时文件失败".to_string())
        );
    };

    let mut last_copy_err: Option<String> = None;
    let mut last_rename_err: Option<String> = None;
    for (idx, delay) in backoffs_ms.iter().enumerate() {
        if *delay > 0 {
            thread::sleep(Duration::from_millis(*delay));
        }
        clear_readonly_if_needed(target_path);
        match fs::copy(&temp_new, target_path) {
            Ok(_) => {
                let _ = fs::remove_file(&temp_new);
                return Ok("direct".to_string());
            }
            Err(err) => {
                last_copy_err = Some(err.to_string());
            }
        }

        let locked_old = parent.join(format!("{file_name}.shittim.{pid}.{ts}.{idx}.locked"));
        match fs::rename(target_path, &locked_old) {
            Ok(()) => match fs::rename(&temp_new, target_path) {
                Ok(()) => return Ok("rename-bypass".to_string()),
                Err(err) => {
                    last_rename_err = Some(format!("替换新文件失败: {err}"));
                    let _ = fs::rename(&locked_old, target_path);
                }
            },
            Err(err) => {
                last_rename_err = Some(format!("重命名旧文件失败: {err}"));
            }
        }
    }

    let _ = fs::remove_file(&temp_new);
    bail!(
        "写入 {} 失败（复制: {}；重命名绕过: {}）。请先退出 Antigravity 或通过重启延迟修复重试。",
        target_path.display(),
        last_copy_err.as_deref().unwrap_or("未知错误"),
        last_rename_err.as_deref().unwrap_or("未知错误"),
    );
}

/// 插件目录内的安全暂存 ASAR 路径（避免受限的 resources/ 目录写入失败）
pub fn staged_asar_path_in_plugin(plugin_root: &Path) -> PathBuf {
    plugin_root.join("staging").join("app.asar.shittim-staged")
}

/// 就地注入目标 app.asar
pub fn patch_asar_in_place(asar_path: &Path) -> Result<PatchReport> {
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let (new_asar, patched_files, skipped_hints) = build_patched_asar_bytes(&raw)?;
    let sha256 = sha256_bytes(&new_asar);
    let write_mode = write_asar_safely(asar_path, &new_asar)?;
    Ok(PatchReport {
        patched_files,
        skipped_hints,
        write_mode,
        sha256,
    })
}

/// 生成待重启切换的 staged ASAR 文件到指定路径
pub fn stage_patched_asar_to(asar_path: &Path, staged_path: &Path) -> Result<PatchReport> {
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let (new_asar, patched_files, skipped_hints) = build_patched_asar_bytes(&raw)?;
    let sha256 = sha256_bytes(&new_asar);
    if let Some(parent) = staged_path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("创建暂存目录 {} 失败", parent.display()))?;
    }
    clear_readonly_if_needed(staged_path);
    fs::write(staged_path, &new_asar)
        .with_context(|| format!("写入 staged 文件 {} 失败", staged_path.display()))?;
    Ok(PatchReport {
        patched_files,
        skipped_hints,
        write_mode: "staged".to_string(),
        sha256,
    })
}

/// 优先就地修复 app.asar；若因进程占用或目录拒绝访问导致写入失败，自动降级暂存到插件目录走重启 deferred-swap
pub fn repair_asar_with_fallback(asar_path: &Path, plugin_root: &Path) -> Result<PatchReport> {
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let (new_asar, patched_files, mut skipped_hints) = build_patched_asar_bytes(&raw)?;
    let sha256 = sha256_bytes(&new_asar);
    let plugin_staged = staged_asar_path_in_plugin(plugin_root);

    match write_asar_safely(asar_path, &new_asar) {
        Ok(write_mode) => {
            let _ = fs::remove_file(&plugin_staged);
            Ok(PatchReport {
                patched_files,
                skipped_hints,
                write_mode,
                sha256,
            })
        }
        Err(write_err) => {
            if let Some(parent) = plugin_staged.parent() {
                fs::create_dir_all(parent)
                    .with_context(|| format!("创建暂存目录 {} 失败", parent.display()))?;
            }
            clear_readonly_if_needed(&plugin_staged);
            fs::write(&plugin_staged, &new_asar).with_context(|| {
                format!(
                    "就地写入失败（{write_err}），且降级暂存至 {} 也失败",
                    plugin_staged.display()
                )
            })?;
            skipped_hints.push(format!(
                "就地写入受阻（{write_err}），已自动暂存至插件目录，点击重启 Antigravity 后将自动完成替换"
            ));
            Ok(PatchReport {
                patched_files,
                skipped_hints,
                write_mode: "staged".to_string(),
                sha256,
            })
        }
    }
}

/// 生成待重启切换的 staged ASAR 文件（app.asar.shittim-staged）
pub fn stage_patched_asar(asar_path: &Path) -> Result<PathBuf> {
    let staged_path = Path::new(&format!("{}.shittim-staged", asar_path.display())).to_path_buf();
    let _ = stage_patched_asar_to(asar_path, &staged_path)?;
    Ok(staged_path)
}

/// 就地还原目标 app.asar
pub fn unpatch_asar_in_place(asar_path: &Path) -> Result<Vec<String>> {
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let (new_asar, restored_files) = build_unpatched_asar_bytes(&raw)?;
    if !restored_files.is_empty() {
        let _ = write_asar_safely(asar_path, &new_asar)?;
    }
    Ok(restored_files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::asar::tests::build_test_asar;

    const SAMPLE_ORIG_OVERLAY: &[u8] = b"exports.attachLoadingOverlay = function() { return 'orig'; };";
    const SAMPLE_MAIN_WITH_SLIDER: &[u8] = b"// antigravity main\n/* __AG_CODEX_EFFORT_SLIDER_MAIN_START__ */\nconsole.log('slider');\n/* __AG_CODEX_EFFORT_SLIDER_MAIN_END__ */\n";
    const SAMPLE_PRELOAD_WITH_SLIDER: &[u8] = b"// antigravity preload\n/* __AG_CODEX_EFFORT_SLIDER_START__ */\nconsole.log('preload');\n/* __AG_CODEX_EFFORT_SLIDER_END__ */\n";
    const SAMPLE_TRAY: &[u8] = b"const icon = electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));\ntray.setToolTip(electron_1.app.getName());\n";
    const SAMPLE_UTILS: &[u8] = b"const opt = {\n  ...(options?.inactive ? { show: false } : {}),\n  icon: path_1.default.join(__dirname, '..', 'icon.png'),\n  title: electron_1.app.getName() + badge,\n};\n    if (initialWindowState.isFullScreen) {}\n(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);\nwin.setTitle(truncated + badge);\n";
    const SAMPLE_UPDATER: &[u8] = b"async function quitAndInstall() {\n    const updater = electron_updater_1.autoUpdater;\n}\n";

    #[test]
    fn idempotent_patch_and_coexistence_with_effort_slider() {
        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.34.0"}"# as &[u8]),
            ("dist/main.js", SAMPLE_MAIN_WITH_SLIDER),
            ("dist/preload.js", SAMPLE_PRELOAD_WITH_SLIDER),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
            ("dist/tray.js", SAMPLE_TRAY),
            ("dist/utils.js", SAMPLE_UTILS),
            ("dist/updater.js", SAMPLE_UPDATER),
        ]);

        // 1. 首次注入
        let (patched1, files1, skipped1) = build_patched_asar_bytes(&raw).unwrap();
        assert_eq!(files1.len(), 4);
        assert!(skipped1.is_empty());

        let p1_arc = AsarArchive::parse(&patched1).unwrap();
        assert_eq!(p1_arc.read_file("dist/main.js").unwrap().unwrap(), SAMPLE_MAIN_WITH_SLIDER);
        assert_eq!(p1_arc.read_file("dist/preload.js").unwrap().unwrap(), SAMPLE_PRELOAD_WITH_SLIDER);

        // 2. 二次幂等修复
        let (patched2, _, _) = build_patched_asar_bytes(&patched1).unwrap();
        let p2_arc = AsarArchive::parse(&patched2).unwrap();
        assert_eq!(
            p2_arc.read_file("dist/loadingOverlay.js").unwrap().unwrap(),
            p1_arc.read_file("dist/loadingOverlay.js").unwrap().unwrap()
        );
        assert_eq!(
            p2_arc.read_file("dist/utils.js").unwrap().unwrap(),
            p1_arc.read_file("dist/utils.js").unwrap().unwrap()
        );
        assert_eq!(p2_arc.read_file("dist/main.js").unwrap().unwrap(), SAMPLE_MAIN_WITH_SLIDER);

        // 3. 精确卸载还原，逐字节恢复且保留 effort-slider
        let (unpatched, restored) = build_unpatched_asar_bytes(&patched2).unwrap();
        assert_eq!(restored.len(), 4);
        let u_arc = AsarArchive::parse(&unpatched).unwrap();
        assert_eq!(u_arc.read_file("dist/loadingOverlay.js").unwrap().unwrap(), SAMPLE_ORIG_OVERLAY);
        assert_eq!(u_arc.read_file("dist/tray.js").unwrap().unwrap(), SAMPLE_TRAY);
        assert_eq!(u_arc.read_file("dist/utils.js").unwrap().unwrap(), SAMPLE_UTILS);
        assert_eq!(u_arc.read_file("dist/updater.js").unwrap().unwrap(), SAMPLE_UPDATER);
        assert_eq!(u_arc.read_file("dist/main.js").unwrap().unwrap(), SAMPLE_MAIN_WITH_SLIDER);
        assert_eq!(u_arc.read_file("dist/preload.js").unwrap().unwrap(), SAMPLE_PRELOAD_WITH_SLIDER);
    }

    #[test]
    fn extract_overlay_handles_end_marker_before_start_without_panic() {
        let malformed = format!(
            "{LOADER_START_MARKER}\n{ORIG_B64_END_MARKER}\n{ORIG_B64_START_MARKER}\n\"abc\"\n"
        );
        assert!(extract_original_overlay_bytes(malformed.as_bytes()).is_err());
    }

    #[test]
    fn build_shim_replaces_only_first_placeholder() {
        let orig = format!("console.log('{ORIG_B64_PLACEHOLDER}');");
        let shim = build_shim_bytes(orig.as_bytes()).unwrap();
        let extracted = extract_original_overlay_bytes(&shim).unwrap();
        assert_eq!(extracted, orig.as_bytes());
    }

    #[test]
    fn antigravity_2_39_rules_patch_and_revert_cleanly() {
        let tray_239 = b"const iconPath = (0, utils_1.isMacOS)() ? path.join(__dirname, '..', 'trayTemplate.png') : (0, utils_1.getAppIconPath)();\nconst icon = electron_1.nativeImage.createFromPath(iconPath);\ntray.setToolTip(electron_1.app.getName());\n";
        let utils_239 = b"const opt = {\n  ...(options?.inactive ? { show: false } : {}),\n  icon: getAppIconPath(),\n  title: electron_1.app.getName() + badge,\n};\n    if (initialWindowState.isFullScreen) {}\n    (0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        customWindowControls,\n    });\nwin.setTitle(truncated + badge);\n";
        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.39.0"}"# as &[u8]),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
            ("dist/tray.js", tray_239),
            ("dist/utils.js", utils_239),
            ("dist/updater.js", SAMPLE_UPDATER),
        ]);

        let (patched, files, skipped) = build_patched_asar_bytes(&raw).unwrap();
        assert_eq!(files.len(), 4);
        assert!(skipped.is_empty(), "unexpected skipped hints: {skipped:?}");

        let (unpatched, restored) = build_unpatched_asar_bytes(&patched).unwrap();
        assert_eq!(restored.len(), 4);
        let u_arc = AsarArchive::parse(&unpatched).unwrap();
        assert_eq!(u_arc.read_file("dist/tray.js").unwrap().unwrap(), tray_239);
        assert_eq!(u_arc.read_file("dist/utils.js").unwrap().unwrap(), utils_239);
    }
}
