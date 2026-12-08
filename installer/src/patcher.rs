use crate::asar::AsarArchive;
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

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

struct TextRule {
    id: &'static str,
    target: &'static str,
    replacement: &'static str,
    miss_hint: &'static str,
}

fn tray_rules() -> Vec<TextRule> {
    vec![
        TextRule {
            id: "TRAY_ICON",
            target: "const icon = electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
            replacement: "const icon = (!(0, utils_1.isMacOS)() && (() => { try { return require('./loadingOverlay').getSessionTrayIcon?.(); } catch (_) { return null; } })()) || electron_1.nativeImage.createFromPath(path.join(__dirname, '..', iconFile));",
            miss_hint: "dist/tray.js 图标行结构已变更，跳过托盘图标联动",
        },
        TextRule {
            id: "TRAY_TOOLTIP",
            target: "tray.setToolTip(electron_1.app.getName());",
            replacement: "tray.setToolTip((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })());",
            miss_hint: "dist/tray.js 托盘提示行结构已变更，跳过托盘悬停名联动",
        },
    ]
}

fn utils_rules() -> Vec<TextRule> {
    vec![
        TextRule {
            id: "UTILS_INACTIVE_SHOW",
            target: "...(options?.inactive ? { show: false } : {}),",
            replacement: "...(options?.inactive || process.platform === 'win32' ? { show: false } : {}),",
            miss_hint: "dist/utils.js 建窗显示属性结构已变更，跳过 Win10 隐身预置图标联动",
        },
        TextRule {
            id: "UTILS_WINDOW_ICON",
            target: "icon: path_1.default.join(__dirname, '..', 'icon.png'),",
            replacement: "icon: (() => { try { return require('./loadingOverlay').getSessionWindowIcon?.() || require('./loadingOverlay').getSessionWindowIconPath?.() || path_1.default.join(__dirname, '..', 'icon.png'); } catch (_) { return path_1.default.join(__dirname, '..', 'icon.png'); } })(),",
            miss_hint: "dist/utils.js 图标行结构已变更，跳过窗口创建期图标联动",
        },
        TextRule {
            id: "UTILS_INITIAL_TITLE",
            target: "title: electron_1.app.getName() + badge,",
            replacement: "title: (() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || electron_1.app.getName(); } catch (_) { return electron_1.app.getName(); } })() + badge,",
            miss_hint: "dist/utils.js 建窗标题行结构已变更，跳过初始窗口标题联动",
        },
        TextRule {
            id: "UTILS_FULLSCREEN_ANCHOR",
            target: "    if (initialWindowState.isFullScreen) {",
            replacement: "    if (process.platform === 'win32') {\n        try { require('./loadingOverlay').applyRandomTaskbarIcon?.(win); } catch (_) {}\n    }\n    if (initialWindowState.isFullScreen) {",
            miss_hint: "dist/utils.js 窗口全屏/最大化前锚点已变更，跳过提前绑定任务栏属性",
        },
        TextRule {
            id: "UTILS_ATTACH_SHOW",
            target: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);",
            replacement: "(0, loadingOverlay_1.attachLoadingOverlay)(win, foregroundColor, backgroundColor);\n    if (process.platform === 'win32' && !options?.inactive && !win.isDestroyed?.() && !win.isVisible?.()) {\n        win.show?.();\n    }",
            miss_hint: "dist/utils.js 挂载调用行结构已变更，跳过 Win10 延迟显窗联动",
        },
        TextRule {
            id: "UTILS_DYNAMIC_TITLE",
            target: "win.setTitle(truncated + badge);",
            replacement: "win.setTitle((() => { try { return require('./loadingOverlay').getLocalizedAppDisplayName?.() || truncated; } catch (_) { return truncated; } })() + badge);",
            miss_hint: "dist/utils.js 标题同步行结构已变更，跳过动态标题锁定联动",
        },
    ]
}

fn updater_rules() -> Vec<TextRule> {
    vec![TextRule {
        id: "UPDATER_WATCH_RELAY",
        target: "const updater = electron_updater_1.autoUpdater;",
        replacement: "try { require('./loadingOverlay').notifyOfficialUpdateStarting?.(); } catch (_) {}\n    const updater = electron_updater_1.autoUpdater;",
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
        if let Some(pos) = current.find(rule.target) {
            let orig_b64 = B64.encode(rule.target.as_bytes());
            let wrapped = format!(
                "/* __AG_SHITTIM_PATCH:{}:ORIG={}__ */{}/* __AG_SHITTIM_PATCH:{}:END__ */",
                rule.id, orig_b64, rule.replacement, rule.id
            );
            let mut next = String::with_capacity(current.len() + wrapped.len());
            next.push_str(&current[..pos]);
            next.push_str(&wrapped);
            next.push_str(&current[pos + rule.target.len()..]);
            current = next;
            changed = true;
        } else {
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

/// 安全写入目标 app.asar（Windows 占用时自动通过 rename 绕过）
pub fn write_asar_safely(target_path: &Path, data: &[u8]) -> Result<String> {
    let parent = target_path.parent().context("目标 ASAR 路径无效")?;
    let file_name = target_path
        .file_name()
        .and_then(|s| s.to_str())
        .context("目标 ASAR 文件名无效")?;
    let temp_new = parent.join(format!("{file_name}.shittim.new"));
    let locked_old = parent.join(format!("{file_name}.shittim.locked"));

    fs::write(&temp_new, data)
        .with_context(|| format!("写入临时文件 {} 失败", temp_new.display()))?;

    if fs::copy(&temp_new, target_path).is_ok() {
        let _ = fs::remove_file(&temp_new);
        return Ok("direct".to_string());
    }

    if locked_old.exists() {
        let _ = fs::remove_file(&locked_old);
    }
    if fs::rename(target_path, &locked_old).is_ok() {
        if fs::rename(&temp_new, target_path).is_ok() {
            return Ok("rename-bypass".to_string());
        }
        let _ = fs::rename(&locked_old, target_path);
    }

    let _ = fs::remove_file(&temp_new);
    bail!(
        "写入 {} 失败（文件被进程占用且无法重命名绕过）。请先退出 Antigravity 后重试。",
        target_path.display()
    );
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

/// 生成待重启切换的 staged ASAR 文件（app.asar.shittim-staged）
pub fn stage_patched_asar(asar_path: &Path) -> Result<std::path::PathBuf> {
    let raw = fs::read(asar_path).with_context(|| format!("读取 {} 失败", asar_path.display()))?;
    let (new_asar, _, _) = build_patched_asar_bytes(&raw)?;
    let staged_path = Path::new(&format!("{}.shittim-staged", asar_path.display())).to_path_buf();
    fs::write(&staged_path, &new_asar)
        .with_context(|| format!("写入 staged 文件 {} 失败", staged_path.display()))?;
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
}
