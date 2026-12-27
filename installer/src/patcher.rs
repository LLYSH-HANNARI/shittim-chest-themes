use crate::asar::{AsarArchive, AsarFileReader};
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const STREAM_COPY_BUF_SIZE: usize = 64 * 1024;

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
    /// 若指定依赖规则 ID，则仅当被依赖规则在当前文件中可命中时才允许应用本规则（防止如 show:false 缺配对 show() 导致隐身窗口）。
    requires_rule: Option<&'static str>,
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
            requires_rule: None,
        },
        TextRule {
            id: "TRAY_TOOLTIP",
            variants: vec![
                // Antigravity 2.43.1+: 带 pendingTitle 动态格式化分支
                RuleVariant {
                    target: "tray.setToolTip(!(0, utils_1.isMacOS)() && pendingTitle ? formatTrayToolTip(pendingTitle) : electron_1.app.getName());",
                    replacement: "tray.setToolTip(!(0, utils_1.isMacOS)() && pendingTitle ? formatTrayToolTip(pendingTitle) : (() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })());",
                },
                // 旧版 Antigravity (< 2.43.1)
                RuleVariant {
                    target: "tray.setToolTip(electron_1.app.getName());",
                    replacement: "tray.setToolTip((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })());",
                },
            ],
            miss_hint: "dist/tray.js 托盘提示行结构已变更，跳过托盘悬停名联动",
            requires_rule: None,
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
            // 原子配对不变量：绝不允许在 UTILS_ATTACH_SHOW 未命中时单独注入 show: false，避免主窗口永久隐身
            requires_rule: Some("UTILS_ATTACH_SHOW"),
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
            requires_rule: None,
        },
        TextRule {
            id: "UTILS_INITIAL_TITLE",
            variants: vec![RuleVariant {
                target: "title: electron_1.app.getName() + badge,",
                replacement: "title: (() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })() + badge,",
            }],
            miss_hint: "dist/utils.js 建窗标题行结构已变更，跳过初始窗口标题联动",
            requires_rule: None,
        },
        TextRule {
            id: "UTILS_FULLSCREEN_ANCHOR",
            variants: vec![RuleVariant {
                target: "    if (initialWindowState.isFullScreen) {",
                replacement: "    if (process.platform === 'win32') {\n        try { require('./loadingOverlay').applyRandomTaskbarIcon?.(win); } catch (_) {}\n    }\n    if (initialWindowState.isFullScreen) {",
            }],
            miss_hint: "dist/utils.js 窗口全屏/最大化前锚点已变更，跳过提前绑定任务栏属性",
            requires_rule: None,
        },
        TextRule {
            id: "UTILS_ATTACH_SHOW",
            variants: vec![
                // Antigravity 2.43.1+ (LF): 参数名由 customWindowControls 变更为 drawWindowControls
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        drawWindowControls,\n    });",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        drawWindowControls,\n    });\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
                },
                // Antigravity 2.43.1+ (CRLF)
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\r\n        drawWindowControls,\r\n    });",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\r\n        drawWindowControls,\r\n    });\r\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\r\n        win.show?.();\r\n    }",
                },
                // Antigravity 2.39.0 - 2.42.x (LF)
                RuleVariant {
                    target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        customWindowControls,\n    });",
                    replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        customWindowControls,\n    });\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
                },
                // Antigravity 2.39.0 - 2.42.x (CRLF)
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
            requires_rule: None,
        },
        TextRule {
            id: "UTILS_DYNAMIC_TITLE",
            variants: vec![RuleVariant {
                target: "win.setTitle(truncated + badge);",
                replacement: "win.setTitle((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || truncated; } catch (_) { return truncated; } })() + badge);",
            }],
            miss_hint: "dist/utils.js 标题同步行结构已变更，跳过动态标题锁定联动",
            requires_rule: None,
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
        requires_rule: None,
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
    // 预检每条规则在干净源码中是否具备可命中变体，用于强制执行跨规则原子配对守卫
    let matchable: std::collections::HashSet<&'static str> = rules
        .iter()
        .filter(|r| r.variants.iter().any(|v| clean.contains(v.target)))
        .map(|r| r.id)
        .collect();

    let mut current = clean;
    let mut changed = false;
    let mut skipped = Vec::new();

    for rule in rules {
        if let Some(dep_id) = rule.requires_rule {
            if !matchable.contains(dep_id) {
                skipped.push(format!(
                    "{}（依赖配对规则 {} 未命中，安全跳过以防窗口不可见）",
                    rule.miss_hint, dep_id
                ));
                continue;
            }
        }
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

/// 判定 dist/loadingOverlay.js 字节流是否已注入什亭之匣引导垫片
pub fn is_overlay_patched(overlay_bytes: &[u8]) -> bool {
    String::from_utf8_lossy(overlay_bytes).contains(LOADER_START_MARKER)
}

/// 按需 Seek 巡检指定 app.asar 的注入与共存状态（仅 include_sha256=true 时在同一句柄流式算 SHA256）
pub fn inspect_asar_with_options(asar_path: &Path, include_sha256: bool) -> Result<AsarInspection> {
    let file = match File::open(asar_path) {
        Ok(f) => f,
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            return Ok(AsarInspection {
                exists: false,
                patched: false,
                loader_version: None,
                app_version: None,
                sha256: None,
                has_effort_slider: false,
            });
        }
        Err(err) => {
            return Err(err).with_context(|| format!("读取 {} 失败", asar_path.display()));
        }
    };

    let mut reader = AsarFileReader::from_file(file)?;

    let app_version = reader
        .read_file("package.json")?
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("version").and_then(|s| s.as_str()).map(|s| s.to_string()));

    let overlay = reader.read_file("dist/loadingOverlay.js")?.unwrap_or_default();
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

    let main_js = reader.read_file("dist/main.js")?.unwrap_or_default();
    let has_effort_slider =
        String::from_utf8_lossy(&main_js).contains("__AG_CODEX_EFFORT_SLIDER_MAIN_START__");

    let sha256 = if include_sha256 {
        Some(reader.sha256_all()?.0)
    } else {
        None
    };

    Ok(AsarInspection {
        exists: true,
        patched,
        loader_version,
        app_version,
        sha256,
        has_effort_slider,
    })
}

/// 检查指定 app.asar 的注入与共存状态（默认含完整 SHA256，保持公有签名与契约不变）
pub fn inspect_asar(asar_path: &Path) -> Result<AsarInspection> {
    inspect_asar_with_options(asar_path, true)
}

/// 统一计算注入所需的替换文件集合，供内存版与流式磁盘版共享规则逻辑
fn collect_patch_replacements<F>(
    mut read_entry: F,
) -> Result<(BTreeMap<String, Vec<u8>>, Vec<String>, Vec<String>)>
where
    F: FnMut(&str) -> Result<Option<Vec<u8>>>,
{
    let orig_overlay = read_entry("dist/loadingOverlay.js")?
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
        if let Some(buf) = read_entry(rel_path)? {
            let text =
                String::from_utf8(buf).with_context(|| format!("{rel_path} 不是合法 UTF-8"))?;
            let (patched_opt, skipped) = apply_marked_rules(&text, &rules)?;
            skipped_hints.extend(skipped);
            if let Some(patched_text) = patched_opt {
                replacements.insert(rel_path.to_string(), patched_text.into_bytes());
                patched_files.push(rel_path.to_string());
            }
        }
    }

    Ok((replacements, patched_files, skipped_hints))
}

/// 统一计算精确卸载还原所需的替换文件集合，供内存版与流式磁盘版共享还原逻辑
fn collect_unpatch_replacements<F>(
    mut read_entry: F,
) -> Result<(BTreeMap<String, Vec<u8>>, Vec<String>)>
where
    F: FnMut(&str) -> Result<Option<Vec<u8>>>,
{
    let mut replacements = BTreeMap::new();
    let mut restored_files = Vec::new();

    if let Some(overlay) = read_entry("dist/loadingOverlay.js")? {
        if is_overlay_patched(&overlay) {
            let orig = extract_original_overlay_bytes(&overlay)?;
            replacements.insert("dist/loadingOverlay.js".to_string(), orig);
            restored_files.push("dist/loadingOverlay.js".to_string());
        }
    }

    for rel_path in ["dist/tray.js", "dist/utils.js", "dist/updater.js"] {
        if let Some(buf) = read_entry(rel_path)? {
            let text =
                String::from_utf8(buf).with_context(|| format!("{rel_path} 不是合法 UTF-8"))?;
            let (reverted, changed) = revert_marked_patches(&text)?;
            if changed {
                replacements.insert(rel_path.to_string(), reverted.into_bytes());
                restored_files.push(rel_path.to_string());
            }
        }
    }

    Ok((replacements, restored_files))
}

/// 对 ASAR 字节流执行就地增量注入（供单元测试与内存验证使用）
#[allow(dead_code)]
pub fn build_patched_asar_bytes(raw: &[u8]) -> Result<(Vec<u8>, Vec<String>, Vec<String>)> {
    let archive = AsarArchive::parse(raw)?;
    let (replacements, patched_files, skipped_hints) =
        collect_patch_replacements(|p| archive.read_file(p))?;
    let new_asar = archive.repack(&replacements)?;
    Ok((new_asar, patched_files, skipped_hints))
}

/// 对 ASAR 字节流执行精确卸载还原（仅剥离什亭自身标记，绝不碰其他插件）
#[allow(dead_code)]
pub fn build_unpatched_asar_bytes(raw: &[u8]) -> Result<(Vec<u8>, Vec<String>)> {
    let archive = AsarArchive::parse(raw)?;
    let (replacements, restored_files) =
        collect_unpatch_replacements(|p| archive.read_file(p))?;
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

/// 清理同目录遗留的 .shittim.*.new / .locked / .tmp 临时文件（仍被占用则安静跳过）
fn cleanup_stale_asar_temps(parent: &Path, file_name: &str) {
    let prefix = format!("{file_name}.shittim");
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with(&prefix)
            && (name_str.ends_with(".new")
                || name_str.ends_with(".locked")
                || name_str.ends_with(".tmp"))
        {
            clear_readonly_if_needed(&entry.path());
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// 64 KiB 流式复制文件并在同一趟计算 SHA256，失败时自动清理半成品目标文件
fn stream_copy_with_sha256(src: &Path, dst: &Path) -> Result<String> {
    let copy_res = (|| -> Result<String> {
        let mut reader =
            File::open(src).with_context(|| format!("打开源文件 {} 失败", src.display()))?;
        let out_file =
            File::create(dst).with_context(|| format!("创建目标文件 {} 失败", dst.display()))?;
        let mut writer = BufWriter::with_capacity(STREAM_COPY_BUF_SIZE, out_file);
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; STREAM_COPY_BUF_SIZE];
        loop {
            let n = reader
                .read(&mut buf)
                .with_context(|| format!("流式读取 {} 失败", src.display()))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            writer
                .write_all(&buf[..n])
                .with_context(|| format!("流式写入 {} 失败", dst.display()))?;
        }
        writer
            .flush()
            .with_context(|| format!("刷新 {} 写入缓冲失败", dst.display()))?;
        drop(writer);
        Ok(hex::encode(hasher.finalize()))
    })();

    if copy_res.is_err() {
        let _ = fs::remove_file(dst);
    }
    copy_res
}

/// 将已校验完成的临时文件原子迁移至 staged 路径（同卷 rename；跨卷走同目录 .tmp + rename）
fn move_or_copy_to_staged_atomic(src_temp: &Path, staged_path: &Path) -> Result<()> {
    let staged_parent = staged_path
        .parent()
        .context("staged ASAR 路径缺少父目录")?;
    let staged_name = staged_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("staged ASAR 文件名无效")?;
    fs::create_dir_all(staged_parent)
        .with_context(|| format!("创建暂存目录 {} 失败", staged_parent.display()))?;
    clear_readonly_if_needed(staged_path);
    clear_readonly_if_needed(src_temp);

    if fs::rename(src_temp, staged_path).is_ok() {
        return Ok(());
    }

    let pid = std::process::id();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let staged_tmp = staged_parent.join(format!("{staged_name}.shittim.{pid}.{ts}.tmp"));
    stream_copy_with_sha256(src_temp, &staged_tmp)?;
    clear_readonly_if_needed(staged_path);
    let commit_res = match fs::rename(&staged_tmp, staged_path) {
        Ok(()) => Ok(()),
        Err(rename_err) => match fs::copy(&staged_tmp, staged_path) {
            Ok(_) => {
                let _ = fs::remove_file(&staged_tmp);
                Ok(())
            }
            Err(copy_err) => {
                let _ = fs::remove_file(&staged_tmp);
                Err(anyhow::anyhow!(
                    "原子提交 staged 文件 {} 失败（重命名: {rename_err}；复制: {copy_err}）",
                    staged_path.display()
                ))
            }
        },
    };
    if commit_res.is_ok() {
        let _ = fs::remove_file(src_temp);
    }
    commit_res
}

/// 将已完整写盘并校验的同卷 temp_new 通过三段式替换就位到 target_path（失败不删 temp_new，由调用方决定回落或清理）
fn replace_asar_from_temp_with_backoffs(
    target_path: &Path,
    temp_new: &Path,
    backoffs_ms: &[u64],
) -> Result<String> {
    if target_path.is_dir() {
        bail!("目标 ASAR 路径不能是目录: {}", target_path.display());
    }
    let parent = target_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = target_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;

    let pid = std::process::id();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let mut last_direct_rename_err: Option<String> = None;
    let mut last_bypass_err: Option<String> = None;
    let mut last_copy_err: Option<String> = None;

    for (idx, delay) in backoffs_ms.iter().enumerate() {
        if *delay > 0 {
            thread::sleep(Duration::from_millis(*delay));
        }
        clear_readonly_if_needed(target_path);
        clear_readonly_if_needed(temp_new);

        // 1. 优先直接原子重命名（零拷贝、无整包写放大）
        match fs::rename(temp_new, target_path) {
            Ok(()) => return Ok("direct".to_string()),
            Err(err) => {
                last_direct_rename_err = Some(err.to_string());
            }
        }

        // 2. rename-bypass：移走被占用旧文件 -> 就位新文件；第二步失败立即回滚旧文件保完好
        let locked_old = parent.join(format!("{file_name}.shittim.{pid}.{ts}.{idx}.locked"));
        match fs::rename(target_path, &locked_old) {
            Ok(()) => match fs::rename(temp_new, target_path) {
                Ok(()) => return Ok("rename-bypass".to_string()),
                Err(err) => {
                    last_bypass_err = Some(format!("替换新文件失败: {err}"));
                    let _ = fs::rename(&locked_old, target_path);
                }
            },
            Err(err) => {
                last_bypass_err = Some(format!("重命名旧文件失败: {err}"));
            }
        }

        // 3. 兜底流式覆盖复制（成功后清理 temp_new）
        match fs::copy(temp_new, target_path) {
            Ok(_) => {
                let _ = fs::remove_file(temp_new);
                return Ok("direct".to_string());
            }
            Err(err) => {
                last_copy_err = Some(err.to_string());
            }
        }
    }

    bail!(
        "写入 {} 失败（直接重命名: {}；重命名绕过: {}；复制: {}）。请先退出 Antigravity 或通过重启延迟修复重试。",
        target_path.display(),
        last_direct_rename_err.as_deref().unwrap_or("未知错误"),
        last_bypass_err.as_deref().unwrap_or("未知错误"),
        last_copy_err.as_deref().unwrap_or("未知错误"),
    );
}

fn replace_asar_from_temp(target_path: &Path, temp_new: &Path) -> Result<String> {
    replace_asar_from_temp_with_backoffs(target_path, temp_new, &[0u64, 120, 260, 480])
}

/// 在指定目录流式重打包写入唯一临时文件，返回 (temp_new_path, sha256)
fn write_repacked_temp_in_dir(
    reader: &mut AsarFileReader,
    dest_dir: &Path,
    file_name: &str,
    suffix: &str,
    replacements: &BTreeMap<String, Vec<u8>>,
) -> Result<(PathBuf, String)> {
    let pid = std::process::id();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let backoffs_ms = [0u64, 120, 260, 480];

    let mut last_err: Option<anyhow::Error> = None;
    for (idx, delay) in backoffs_ms.iter().enumerate() {
        if *delay > 0 {
            thread::sleep(Duration::from_millis(*delay));
        }
        let candidate = dest_dir.join(format!("{file_name}.shittim.{pid}.{ts}.{idx}.{suffix}"));
        match reader.repack_to_path(replacements, &candidate) {
            Ok(sha256) => return Ok((candidate, sha256)),
            Err(err) => {
                let _ = fs::remove_file(&candidate);
                last_err = Some(err);
            }
        }
    }

    Err(last_err
        .unwrap_or_else(|| anyhow::anyhow!("写入临时 ASAR 文件失败"))
        .context("写入临时 ASAR 文件失败（目录可能受权限保护或被杀软/并发进程拦截）"))
}

/// 安全写入目标 app.asar（保留公有签名：先写同目录 temp_new，再走三段式替换，全败清理 temp_new）
#[allow(dead_code)]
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

    let res = replace_asar_from_temp(target_path, &temp_new);
    if res.is_err() {
        let _ = fs::remove_file(&temp_new);
    }
    res
}

/// 将已生成的 staged ASAR 流式拷贝至 target_asar 同目录 temp_new（免疫跨卷 ERROR_NOT_SAME_DEVICE），三段式替换成功后再删除 staged
pub fn apply_staged_asar_file(
    target_asar: &Path,
    staged_path: &Path,
    max_attempts: usize,
    retry_delay: Duration,
) -> Result<String> {
    if target_asar.is_dir() {
        bail!("目标 ASAR 路径不能是目录: {}", target_asar.display());
    }
    let parent = target_asar.parent().context("目标 ASAR 路径无效")?;
    let file_name = target_asar
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    cleanup_stale_asar_temps(parent, file_name);

    let pid = std::process::id();
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temp_new = parent.join(format!("{file_name}.shittim.{pid}.{ts}.staged.new"));
    let sha256 = stream_copy_with_sha256(staged_path, &temp_new)?;

    let attempts = max_attempts.max(1);
    let mut last_err: Option<anyhow::Error> = None;
    for attempt in 0..attempts {
        match replace_asar_from_temp(target_asar, &temp_new) {
            Ok(_) => {
                // 仅在目标 ASAR 完全替换成功后才删除 staged，绝不提前销毁暂存包
                let _ = fs::remove_file(staged_path);
                return Ok(sha256);
            }
            Err(err) => {
                last_err = Some(err);
                if attempt + 1 < attempts && !retry_delay.is_zero() {
                    thread::sleep(retry_delay);
                }
            }
        }
    }

    let _ = fs::remove_file(&temp_new);
    Err(last_err.unwrap_or_else(|| anyhow::anyhow!("应用 staged ASAR 失败")))
}

/// 插件目录内的安全暂存 ASAR 路径（避免受限的 resources/ 目录写入失败）
pub fn staged_asar_path_in_plugin(plugin_root: &Path) -> PathBuf {
    plugin_root.join("staging").join("app.asar.shittim-staged")
}

/// 就地流式注入目标 app.asar
pub fn patch_asar_in_place(asar_path: &Path) -> Result<PatchReport> {
    let parent = asar_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = asar_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    cleanup_stale_asar_temps(parent, file_name);

    let mut reader = AsarFileReader::open(asar_path)?;
    let (replacements, patched_files, skipped_hints) =
        collect_patch_replacements(|p| reader.read_file(p))?;
    let (temp_new, sha256) =
        write_repacked_temp_in_dir(&mut reader, parent, file_name, "new", &replacements)?;
    // 显式关闭输入读句柄后再覆盖目标文件，防止 Windows 同进程自锁
    drop(reader);

    let write_mode = match replace_asar_from_temp(asar_path, &temp_new) {
        Ok(mode) => mode,
        Err(err) => {
            let _ = fs::remove_file(&temp_new);
            return Err(err);
        }
    };
    Ok(PatchReport {
        patched_files,
        skipped_hints,
        write_mode,
        sha256,
    })
}

/// 流式生成待重启切换的 staged ASAR 文件到指定路径（同目录 .tmp + rename 原子落盘）
pub fn stage_patched_asar_to(asar_path: &Path, staged_path: &Path) -> Result<PatchReport> {
    let staged_parent = staged_path
        .parent()
        .context("staged ASAR 路径缺少父目录")?;
    let staged_name = staged_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("staged ASAR 文件名无效")?;
    fs::create_dir_all(staged_parent)
        .with_context(|| format!("创建暂存目录 {} 失败", staged_parent.display()))?;
    cleanup_stale_asar_temps(staged_parent, staged_name);

    let mut reader = AsarFileReader::open(asar_path)?;
    let (replacements, patched_files, skipped_hints) =
        collect_patch_replacements(|p| reader.read_file(p))?;
    let (tmp_staged, sha256) =
        write_repacked_temp_in_dir(&mut reader, staged_parent, staged_name, "tmp", &replacements)?;
    drop(reader);

    if let Err(err) = move_or_copy_to_staged_atomic(&tmp_staged, staged_path) {
        let _ = fs::remove_file(&tmp_staged);
        return Err(err);
    }

    Ok(PatchReport {
        patched_files,
        skipped_hints,
        write_mode: "staged".to_string(),
        sha256,
    })
}

/// 优先就地流式修复 app.asar；若覆盖受阻则直接搬移/复制已写完的 temp_new 至插件暂存目录，避免二次重打包
pub fn repair_asar_with_fallback(asar_path: &Path, plugin_root: &Path) -> Result<PatchReport> {
    let parent = asar_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = asar_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    let plugin_staged = staged_asar_path_in_plugin(plugin_root);
    cleanup_stale_asar_temps(parent, file_name);

    let mut reader = AsarFileReader::open(asar_path)?;
    let (replacements, patched_files, mut skipped_hints) =
        collect_patch_replacements(|p| reader.read_file(p))?;

    match write_repacked_temp_in_dir(&mut reader, parent, file_name, "new", &replacements) {
        Ok((temp_new, sha256)) => {
            // 释放源 ASAR 读句柄后再尝试就地替换
            drop(reader);
            match replace_asar_from_temp(asar_path, &temp_new) {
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
                    // temp_new 已完整落盘并校验，直接搬移/流式拷贝到 plugin_staged，避免二次重打包
                    if let Err(stage_err) =
                        move_or_copy_to_staged_atomic(&temp_new, &plugin_staged)
                    {
                        let _ = fs::remove_file(&temp_new);
                        return Err(stage_err).with_context(|| {
                            format!(
                                "就地写入失败（{write_err}），且降级暂存至 {} 也失败",
                                plugin_staged.display()
                            )
                        });
                    }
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
        Err(temp_err) => {
            // resources/ 目录不可写（如权限保护），直接流式写到 plugin_staged（同目录 .tmp + rename）
            let staged_parent = plugin_staged
                .parent()
                .context("plugin staged ASAR 路径缺少父目录")?;
            let staged_name = plugin_staged
                .file_name()
                .and_then(|s| s.to_str())
                .context("plugin staged ASAR 文件名无效")?;
            fs::create_dir_all(staged_parent)
                .with_context(|| format!("创建暂存目录 {} 失败", staged_parent.display()))?;
            let (tmp_staged, sha256) = write_repacked_temp_in_dir(
                &mut reader,
                staged_parent,
                staged_name,
                "tmp",
                &replacements,
            )
            .with_context(|| {
                format!(
                    "就地创建临时文件失败（{temp_err}），且降级暂存至 {} 也失败",
                    plugin_staged.display()
                )
            })?;
            drop(reader);

            if let Err(stage_err) = move_or_copy_to_staged_atomic(&tmp_staged, &plugin_staged) {
                let _ = fs::remove_file(&tmp_staged);
                return Err(stage_err).with_context(|| {
                    format!(
                        "就地创建临时文件失败（{temp_err}），且降级提交至 {} 也失败",
                        plugin_staged.display()
                    )
                });
            }
            skipped_hints.push(format!(
                "就地写入受阻（{temp_err}），已自动暂存至插件目录，点击重启 Antigravity 后将自动完成替换"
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

/// 就地流式还原目标 app.asar（未检测到补丁时保持零写入）
pub fn unpatch_asar_in_place(asar_path: &Path) -> Result<Vec<String>> {
    let mut reader = AsarFileReader::open(asar_path)?;
    let (replacements, restored_files) =
        collect_unpatch_replacements(|p| reader.read_file(p))?;
    if replacements.is_empty() {
        return Ok(restored_files);
    }

    let parent = asar_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = asar_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    cleanup_stale_asar_temps(parent, file_name);

    let (temp_new, _sha256) =
        write_repacked_temp_in_dir(&mut reader, parent, file_name, "new", &replacements)?;
    drop(reader);

    if let Err(err) = replace_asar_from_temp(asar_path, &temp_new) {
        let _ = fs::remove_file(&temp_new);
        return Err(err);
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

    #[test]
    fn antigravity_2_43_1_rules_patch_and_revert_cleanly() {
        let tray_243 = b"const icon = electron_1.nativeImage.createFromPath(iconPath);\ntray.setToolTip(!(0, utils_1.isMacOS)() && pendingTitle ? formatTrayToolTip(pendingTitle) : electron_1.app.getName());\n";
        let utils_243 = b"const opt = {\n  ...(options?.inactive ? { show: false } : {}),\n  icon: getAppIconPath(),\n  title: electron_1.app.getName() + badge,\n};\n    if (initialWindowState.isFullScreen) {}\n    (0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor, {\n        drawWindowControls,\n    });\nwin.setTitle(truncated + badge);\n";
        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.43.1"}"# as &[u8]),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
            ("dist/tray.js", tray_243),
            ("dist/utils.js", utils_243),
            ("dist/updater.js", SAMPLE_UPDATER),
        ]);

        let (patched, files, skipped) = build_patched_asar_bytes(&raw).unwrap();
        assert_eq!(files.len(), 4);
        assert!(skipped.is_empty(), "unexpected skipped hints: {skipped:?}");

        let p_arc = AsarArchive::parse(&patched).unwrap();
        let patched_utils = String::from_utf8(p_arc.read_file("dist/utils.js").unwrap().unwrap()).unwrap();
        assert!(patched_utils.contains("UTILS_INACTIVE_SHOW"));
        assert!(patched_utils.contains("UTILS_ATTACH_SHOW"));
        assert!(patched_utils.contains("win.show?.();"));

        let (unpatched, restored) = build_unpatched_asar_bytes(&patched).unwrap();
        assert_eq!(restored.len(), 4);
        let u_arc = AsarArchive::parse(&unpatched).unwrap();
        assert_eq!(u_arc.read_file("dist/tray.js").unwrap().unwrap(), tray_243);
        assert_eq!(u_arc.read_file("dist/utils.js").unwrap().unwrap(), utils_243);
    }

    #[test]
    fn paired_show_guard_never_hides_window_when_attach_misses() {
        // 模拟未来 Antigravity 变更 attachLoadingOverlay 参数导致 UTILS_ATTACH_SHOW 失配：
        // 必须自动跳过 UTILS_INACTIVE_SHOW，严禁将主窗口设为 show: false 锁死隐身。
        let utils_future = b"const opt = {\n  ...(options?.inactive ? { show: false } : {}),\n  icon: getAppIconPath(),\n  title: electron_1.app.getName() + badge,\n};\n    if (initialWindowState.isFullScreen) {}\n    (0, loadingOverlay_1.attachLoadingOverlay)(win, futureBrandNewArg);\nwin.setTitle(truncated + badge);\n";
        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.99.0"}"# as &[u8]),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
            ("dist/utils.js", utils_future),
        ]);

        let (patched, _, skipped) = build_patched_asar_bytes(&raw).unwrap();
        let p_arc = AsarArchive::parse(&patched).unwrap();
        let patched_utils = String::from_utf8(p_arc.read_file("dist/utils.js").unwrap().unwrap()).unwrap();
        assert!(
            !patched_utils.contains("UTILS_INACTIVE_SHOW"),
            "must NOT apply UTILS_INACTIVE_SHOW when UTILS_ATTACH_SHOW is skipped"
        );
        assert!(
            !patched_utils.contains("process.platform === 'win32' ? { show: false }"),
            "must NOT force show: false without paired win.show()"
        );
        assert!(
            skipped.iter().any(|s| s.contains("UTILS_ATTACH_SHOW")),
            "skipped hints should record paired guard reason: {skipped:?}"
        );
    }

    #[test]
    fn inspect_asar_with_options_toggles_sha256_and_handles_missing() {
        let base = std::env::temp_dir().join(format!(
            "shittim_inspect_opts_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let missing = base.join("missing.asar");
        let m_info = inspect_asar_with_options(&missing, false).unwrap();
        assert!(!m_info.exists);
        assert!(m_info.sha256.is_none());

        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.39.1"}"# as &[u8]),
            ("dist/main.js", SAMPLE_MAIN_WITH_SLIDER),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
        ]);
        let asar_path = base.join("app.asar");
        fs::write(&asar_path, &raw).unwrap();

        let fast = inspect_asar_with_options(&asar_path, false).unwrap();
        assert!(fast.exists);
        assert!(!fast.patched);
        assert_eq!(fast.app_version.as_deref(), Some("2.39.1"));
        assert!(fast.has_effort_slider);
        assert!(fast.sha256.is_none());

        let full = inspect_asar(&asar_path).unwrap();
        assert_eq!(full.sha256.as_deref(), Some(sha256_bytes(&raw).as_str()));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn replace_asar_from_temp_rolls_back_when_second_rename_fails() {
        let base = std::env::temp_dir().join(format!(
            "shittim_rollback_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let target = base.join("app.asar");
        let original = b"ORIGINAL_ASAR_PAYLOAD_DO_NOT_LOSE";
        fs::write(&target, original).unwrap();

        // 指向不存在的 temp_new：步骤1 rename 失败 -> 步骤2 rename(target, locked_old) 成功 ->
        // rename(temp_new, target) 失败 -> 必须回滚 locked_old -> target
        let missing_temp = base.join("nonexistent.new");
        let err = replace_asar_from_temp_with_backoffs(&target, &missing_temp, &[0]);
        assert!(err.is_err());
        assert!(target.exists(), "原目标文件必须通过回滚保持完好");
        assert_eq!(fs::read(&target).unwrap(), original);
        let leftover_locked = fs::read_dir(&base)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().ends_with(".locked"));
        assert!(!leftover_locked, "回滚后不应残留 .locked 文件");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn streaming_patch_unpatch_stage_and_apply_staged_across_dirs() {
        let base = std::env::temp_dir().join(format!(
            "shittim_stream_patch_stage_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        let app_dir = base.join("resources");
        let plugin_dir = base.join("plugin");
        fs::create_dir_all(&app_dir).unwrap();
        fs::create_dir_all(&plugin_dir).unwrap();

        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.39.0"}"# as &[u8]),
            ("dist/main.js", SAMPLE_MAIN_WITH_SLIDER),
            ("dist/loadingOverlay.js", SAMPLE_ORIG_OVERLAY),
            ("dist/tray.js", SAMPLE_TRAY),
            ("dist/utils.js", SAMPLE_UTILS),
            ("dist/updater.js", SAMPLE_UPDATER),
        ]);
        let asar_path = app_dir.join("app.asar");
        fs::write(&asar_path, &raw).unwrap();

        // 1. 原子生成 staged 到独立插件目录，并验证无 .tmp 残留
        let staged_path = staged_asar_path_in_plugin(&plugin_dir);
        let stage_report = stage_patched_asar_to(&asar_path, &staged_path).unwrap();
        assert_eq!(stage_report.write_mode, "staged");
        assert!(staged_path.exists());
        assert_eq!(
            sha256_bytes(&fs::read(&staged_path).unwrap()),
            stage_report.sha256
        );
        let has_tmp = fs::read_dir(staged_path.parent().unwrap())
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().ends_with(".tmp"));
        assert!(!has_tmp);

        // 2. 失败时（例如目标路径指向目录）绝不删除 staged 文件
        let bad_target = base.join("cannot_be_dir");
        fs::create_dir_all(&bad_target).unwrap();
        assert!(apply_staged_asar_file(&bad_target, &staged_path, 1, Duration::ZERO).is_err());
        assert!(staged_path.exists(), "替换失败时必须保留 staged 文件完好");

        // 3. 跨目录 apply_staged_asar_file 替换目标 app.asar 并自动清理 staged
        let applied_sha =
            apply_staged_asar_file(&asar_path, &staged_path, 3, Duration::from_millis(10)).unwrap();
        assert_eq!(applied_sha, stage_report.sha256);
        assert!(!staged_path.exists(), "替换完全成功后应删除 staged");
        let info_after = inspect_asar(&asar_path).unwrap();
        assert!(info_after.patched);
        assert_eq!(info_after.sha256.as_deref(), Some(applied_sha.as_str()));

        // 4. 流式就地还原 + 二次还原零写入
        let restored = unpatch_asar_in_place(&asar_path).unwrap();
        assert_eq!(restored.len(), 4);
        assert!(!inspect_asar_with_options(&asar_path, false).unwrap().patched);
        let restored_again = unpatch_asar_in_place(&asar_path).unwrap();
        assert!(restored_again.is_empty());

        // 5. repair_asar_with_fallback 就地修复成功后清理残留 plugin_staged
        fs::create_dir_all(staged_path.parent().unwrap()).unwrap();
        fs::write(&staged_path, b"stale-staged").unwrap();
        let repair_report = repair_asar_with_fallback(&asar_path, &plugin_dir).unwrap();
        assert_eq!(repair_report.write_mode, "direct");
        assert!(!staged_path.exists(), "就地修复成功后应清理旧 plugin_staged");
        assert!(inspect_asar_with_options(&asar_path, false).unwrap().patched);

        let _ = fs::remove_dir_all(&base);
    }
}
