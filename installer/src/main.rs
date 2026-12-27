mod asar;
mod lifecycle;
mod patcher;
mod paths;
mod plugin;
mod sidecar;
mod updater;

use anyhow::Result;
use clap::{Parser, Subcommand};
use lifecycle::{handle_deferred_swap, handle_hook_session_start, handle_watch_update};
use patcher::{
    inspect_asar, inspect_asar_with_options, repair_asar_with_fallback, unpatch_asar_in_place,
    LOADER_VERSION,
};
use paths::{
    detect_asar_path, detect_system_ui_lang, is_safe_plugin_dir_to_delete, plugin_binary_path,
    plugin_root, relaunch_antigravity, UiLang,
};
use plugin::{
    extract_runtime_zip_atomic, install_self_binary, read_state, write_plugin_manifests,
    write_state, DEFAULT_VERSION, EMBEDDED_RUNTIME_ZIP,
};
use serde::Serialize;
use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use updater::check_and_apply_update;

#[cfg(target_os = "windows")]
use paths::CREATE_NO_WINDOW;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[derive(Parser)]
#[command(
    name = "ag-shittim-chest",
    version = DEFAULT_VERSION,
    about = "Antigravity 2.0 什亭之匣插件安装、更新与自愈引擎"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    /// 部署插件到 ~/.gemini/config/plugins/ 并就地注入 app.asar
    Install {
        #[arg(long)]
        asar: Option<PathBuf>,
        /// 开发者模式：绑定本地仓库目录实现 core/ 与 adapters/ 热加载
        #[arg(long)]
        dev: Option<PathBuf>,
        /// 安装完成后不自动重启 Antigravity
        #[arg(long)]
        no_relaunch: bool,
        #[arg(long)]
        json: bool,
    },
    /// 精确剥离 app.asar 中的什亭之匣补丁并可选卸载插件目录
    Uninstall {
        #[arg(long)]
        asar: Option<PathBuf>,
        #[arg(long)]
        keep_config: bool,
        #[arg(long)]
        json: bool,
    },
    /// 官方更新覆盖 app.asar 后，就地重注入（保留已热更的 runtime/ 与配置）
    Repair {
        #[arg(long)]
        asar: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
    /// 检查并拉取 GitHub Release 轻量更新包
    Update {
        #[arg(long)]
        background: bool,
        #[arg(long)]
        force: bool,
        #[arg(long)]
        asar: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
    /// 修改自动更新与镜像配置
    Config {
        #[arg(long)]
        auto_update: Option<bool>,
        #[arg(long)]
        check_interval_hours: Option<u64>,
        #[arg(long)]
        mirror: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// 查看当前插件、ASAR 与共存状态
    Status {
        #[arg(long)]
        asar: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
    /// 供 Antigravity hooks.json 调用的生命周期钩子
    Hook {
        #[arg(value_name = "EVENT")]
        event: String,
        #[arg(long)]
        asar: Option<PathBuf>,
    },
    /// 官方 quitAndInstall 更新接力监听守护
    WatchUpdate {
        #[arg(long)]
        asar: PathBuf,
        #[arg(long)]
        old_hash: String,
        #[arg(long)]
        pid: Option<u32>,
        #[arg(long, default_value_t = 180)]
        timeout: u64,
    },
    /// 重启时原子切换 staged app.asar 与新引擎二进制
    DeferredSwap {
        #[arg(long)]
        target: PathBuf,
        #[arg(long)]
        staged: Option<PathBuf>,
        #[arg(long)]
        new_bin: Option<PathBuf>,
        #[arg(long)]
        bin_target: Option<PathBuf>,
        #[arg(long)]
        repair_after_bin_swap: bool,
        #[arg(long)]
        relaunch: PathBuf,
        #[arg(long)]
        pid: Option<u32>,
    },
    /// 启动右侧 Overview -> Plugins Sidecar 控制面板本地 HTTP 服务
    Sidecar {
        #[arg(long)]
        port: Option<u16>,
        #[arg(long)]
        token: Option<String>,
    },
    /// 输出引擎与内嵌运行时版本
    Version,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusOutput {
    ok: bool,
    installed: bool,
    plugin_root: String,
    asar_path: String,
    state: plugin::PluginState,
    asar: patcher::AsarInspection,
}

#[cfg(windows)]
fn init_utf8_console() {
    extern "system" {
        fn SetConsoleOutputCP(code_page_id: u32) -> i32;
        fn SetConsoleCP(code_page_id: u32) -> i32;
    }
    unsafe {
        SetConsoleOutputCP(65001);
        SetConsoleCP(65001);
    }
}

#[cfg(not(windows))]
fn init_utf8_console() {}

fn run_install<F: Fn(&str)>(
    explicit_asar: Option<&PathBuf>,
    dev_repo: Option<&PathBuf>,
    no_relaunch: bool,
    log: F,
) -> Result<serde_json::Value> {
    let lang = detect_system_ui_lang();
    let root = plugin_root()?;
    let asar_path = detect_asar_path(explicit_asar.map(|p| p.as_path()))?;
    if !asar_path.exists() {
        anyhow::bail!(
            "{} {}",
            lang.pick(
                "未找到 Antigravity app.asar:",
                "Antigravity の app.asar が見つかりません:",
                "Antigravity app.asar not found:",
            ),
            asar_path.display()
        );
    }

    log(&format!(
        "{} {}",
        lang.pick(
            "[1/5] 定位插件目录:",
            "[1/5] プラグインディレクトリを確認:",
            "[1/5] Locating plugin directory:",
        ),
        root.display()
    ));
    log(&match lang {
        UiLang::Zh => format!("[2/5] 解压内置离线运行时 (v{DEFAULT_VERSION})..."),
        UiLang::Ja => format!("[2/5] 内蔵オフラインランタイムを展開中 (v{DEFAULT_VERSION})..."),
        UiLang::En => format!("[2/5] Extracting embedded offline runtime (v{DEFAULT_VERSION})..."),
    });
    extract_runtime_zip_atomic(EMBEDDED_RUNTIME_ZIP, &root)?;

    log(lang.pick(
        "[3/5] 部署原生引擎与插件清单 (plugin.json / hooks.json)...",
        "[3/5] ネイティブエンジンとマニフェスト (plugin.json / hooks.json) を配置中...",
        "[3/5] Deploying native engine and manifests (plugin.json / hooks.json)...",
    ));
    let bin_dest = install_self_binary(&root)?;
    write_plugin_manifests(&root, DEFAULT_VERSION)?;

    let mut state = read_state(&root);
    state.version = DEFAULT_VERSION.to_string();
    state.loader_version = LOADER_VERSION;
    state.pending_update_version = None;
    state.pending_update_notes = None;
    state.pending_loader_upgrade = false;
    state.dev_repo_root = dev_repo.map(|p| {
        let s = fs::canonicalize(p)
            .unwrap_or_else(|_| p.clone())
            .to_string_lossy()
            .to_string();
        s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
    });

    log(&format!(
        "{} {}",
        lang.pick(
            "[4/5] 就地增量注入 Antigravity:",
            "[4/5] Antigravity へパッチをインプレース適用中:",
            "[4/5] Patching Antigravity in place:",
        ),
        asar_path.display()
    ));
    let report = repair_asar_with_fallback(&asar_path, &root)?;
    if report.write_mode != "staged" {
        state.last_repaired_fingerprint = Some(report.sha256.clone());
    }
    write_state(&root, &state)?;

    for hint in &report.skipped_hints {
        log(&format!("{} {hint}", lang.pick("[提示]", "[情報]", "[Info]")));
    }
    log(&match lang {
        UiLang::Zh => format!(
            "[完成] 已注入模块: {} (写入模式: {})",
            report.patched_files.join(", "),
            report.write_mode
        ),
        UiLang::Ja => format!(
            "[完了] 適用済みモジュール: {} (書き込みモード: {})",
            report.patched_files.join(", "),
            report.write_mode
        ),
        UiLang::En => format!(
            "[Done] Patched modules: {} (write mode: {})",
            report.patched_files.join(", "),
            report.write_mode
        ),
    });

    let mut relaunched = false;
    if !no_relaunch {
        log(lang.pick(
            "[5/5] 正在重启 Antigravity 以应用什亭之匣...",
            "[5/5] シッテムの箱を反映するため Antigravity を再起動しています...",
            "[5/5] Restarting Antigravity to apply Shittim Chest...",
        ));
        relaunched = relaunch_antigravity(&asar_path, &log)?;
    } else {
        log(lang.pick(
            "[5/5] 已按参数跳过自动重启 (--no-relaunch)。",
            "[5/5] オプション指定により自動再起動をスキップしました (--no-relaunch)。",
            "[5/5] Skipped automatic restart (--no-relaunch).",
        ));
    }

    Ok(serde_json::json!({
        "ok": true,
        "version": DEFAULT_VERSION,
        "pluginRoot": root,
        "binaryPath": bin_dest,
        "asarPath": asar_path,
        "patchedFiles": report.patched_files,
        "skippedHints": report.skipped_hints,
        "writeMode": report.write_mode,
        "relaunched": relaunched,
        "devRepoRoot": state.dev_repo_root,
    }))
}

fn run_uninstall<F: Fn(&str)>(
    explicit_asar: Option<&PathBuf>,
    keep_config: bool,
    log: F,
) -> Result<serde_json::Value> {
    let lang = detect_system_ui_lang();
    let root = plugin_root()?;
    let asar_path = detect_asar_path(explicit_asar.map(|p| p.as_path()))?;

    let mut restored_files = Vec::new();
    if asar_path.exists() {
        log(&match lang {
            UiLang::Zh => format!("[1/2] 正在从 {} 剥离什亭之匣补丁...", asar_path.display()),
            UiLang::Ja => format!(
                "[1/2] {} からシッテムの箱パッチを除去しています...",
                asar_path.display()
            ),
            UiLang::En => format!(
                "[1/2] Removing Shittim Chest patches from {}...",
                asar_path.display()
            ),
        });
        restored_files = unpatch_asar_in_place(&asar_path)?;
        if restored_files.is_empty() {
            log(lang.pick(
                "[提示] 目标 app.asar 未检测到什亭之匣补丁，跳过还原。",
                "[情報] 対象の app.asar にシッテムの箱パッチは検出されませんでした。復元をスキップします。",
                "[Info] No Shittim Chest patch detected in target app.asar; skipping restore.",
            ));
        } else {
            log(&format!(
                "{} {}",
                lang.pick(
                    "[完成] 已精确还原:",
                    "[完了] 元の状態へ正確に復元しました:",
                    "[Done] Cleanly restored:",
                ),
                restored_files.join(", ")
            ));
        }
    }

    let mut self_inside_plugin_dir = false;
    if !keep_config && root.exists() {
        if !is_safe_plugin_dir_to_delete(&root) {
            anyhow::bail!(
                "{} {}",
                lang.pick(
                    "安全拦截：拒绝删除非本插件专属目录",
                    "安全保護: このプラグイン専用ではないディレクトリの削除を拒否しました:",
                    "Safety guard: refused to delete non-plugin directory",
                ),
                root.display()
            );
        }
        log(&format!(
            "{} {}",
            lang.pick(
                "[2/2] 清理插件目录:",
                "[2/2] プラグインディレクトリをクリーンアップ中:",
                "[2/2] Cleaning plugin directory:",
            ),
            root.display()
        ));
        // 最优先删除 sidecars、清单与钩子，确保 Antigravity 停止托管且残留会话不会触发重装
        for f in ["hooks.json", "plugin.json", "state.json"] {
            let p = root.join(f);
            if p.exists() {
                let _ = fs::remove_file(&p);
            }
        }
        for sub in ["sidecars", "runtime", "backup", "staging", "assets"] {
            let p = root.join(sub);
            if p.exists() {
                let _ = fs::remove_dir_all(&p);
            }
        }
        if let Ok(cur_exe) = env::current_exe() {
            if cur_exe.starts_with(&root) {
                self_inside_plugin_dir = true;
            }
        }
        if !self_inside_plugin_dir {
            let _ = fs::remove_dir_all(&root);
        }
    }

    Ok(serde_json::json!({
        "ok": true,
        "restoredFiles": restored_files,
        "pluginRoot": root,
        "selfInsidePluginDir": self_inside_plugin_dir,
    }))
}

fn schedule_self_cleanup_on_exit(dir: &Path) {
    if !is_safe_plugin_dir_to_delete(dir) {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        let dir_str = dir.to_string_lossy().replace('"', "");
        let cmd_str = format!("ping -n 2 127.0.0.1 >nul & rmdir /S /Q \"{dir_str}\"");
        let _ = Command::new("cmd")
            .args(["/C", &cmd_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    #[cfg(unix)]
    {
        let dir_str = dir.to_string_lossy().replace('\'', "'\\''");
        let cmd_str = format!("sleep 1; rm -rf '{dir_str}'");
        let _ = Command::new("sh")
            .args(["-c", &cmd_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
}

fn read_line_trimmed() -> Result<String> {
    let mut buf = String::new();
    let bytes = io::stdin().read_line(&mut buf)?;
    if bytes == 0 {
        // stdin EOF 时返回退出信号，防止在无交互管道下死循环
        return Ok("__EOF__".to_string());
    }
    Ok(buf.trim().to_string())
}

fn pause_for_menu(prompt: &str) {
    println!();
    print!("{prompt}");
    let _ = io::stdout().flush();
    let _ = read_line_trimmed();
}

/// 操作完成后统一提示用户：按 Enter 脱离控制台重启 Antigravity 并返回主菜单，或输入 n 跳过重启直接返回
fn prompt_relaunch_and_return_to_menu(lang: UiLang, action_label: &str, asar_path: &Path) {
    println!();
    println!("================================================================");
    match lang {
        UiLang::Zh => {
            println!("  [完成] {action_label}已完成！");
            println!("  按 Enter 立即重启 Antigravity 并返回主菜单");
            println!("  （输入 n 回车可暂不重启，直接返回主菜单）");
        }
        UiLang::Ja => {
            println!("  [完了] {action_label}が完了しました！");
            println!("  Enter キーで今すぐ Antigravity を再起動してメインメニューへ戻ります");
            println!("  （n を入力して Enter を押すと再起動をスキップしてメインメニューへ戻ります）");
        }
        UiLang::En => {
            println!("  [Done] {action_label} completed!");
            println!("  Press Enter to restart Antigravity now and return to the main menu");
            println!("  (Type n and press Enter to skip restarting and return to the main menu)");
        }
    }
    println!("================================================================");
    print!(
        "{}",
        lang.pick(
            "请选择 [Enter 重启 / n 暂不重启]: ",
            "選択してください [Enter 再起動 / n スキップ]: ",
            "Choice [Enter to restart / n to skip]: ",
        )
    );
    let _ = io::stdout().flush();

    let Ok(ans) = read_line_trimmed() else {
        return;
    };
    if ans == "__EOF__" {
        return;
    }

    let lower = ans.to_ascii_lowercase();
    if lower.is_empty() || lower == "y" || lower == "yes" {
        match relaunch_antigravity(asar_path, |msg| println!("{msg}")) {
            Ok(true) => println!(
                "{}",
                lang.pick(
                    "[完成] Antigravity 已在后台独立重启，正在返回主菜单...",
                    "[完了] Antigravity をバックグラウンドで再起動しました。メインメニューへ戻ります...",
                    "[Done] Antigravity has been restarted in the background. Returning to the main menu...",
                )
            ),
            Ok(false) => println!(
                "{}",
                lang.pick(
                    "[提示] 请手动启动 Antigravity 生效，正在返回主菜单...",
                    "[情報] 変更を反映するため手動で Antigravity を起動してください。メインメニューへ戻ります...",
                    "[Info] Please launch Antigravity manually to apply changes. Returning to the main menu...",
                )
            ),
            Err(err) => match lang {
                UiLang::Zh => eprintln!("[警告] 重启 Antigravity 失败: {err:#}，请手动重启。"),
                UiLang::Ja => eprintln!("[警告] Antigravity の再起動に失敗しました: {err:#}。手動で再起動してください。"),
                UiLang::En => eprintln!("[Warning] Failed to restart Antigravity: {err:#}. Please restart manually."),
            },
        }
    } else {
        println!(
            "{}",
            lang.pick(
                "[提示] 已跳过重启，稍后手动重启 Antigravity 即可生效。正在返回主菜单...",
                "[情報] 再起動をスキップしました。後ほど Antigravity を手動で再起動すると反映されます。メインメニューへ戻ります...",
                "[Info] Restart skipped. Restart Antigravity manually later to apply changes. Returning to the main menu...",
            )
        );
    }
}

fn run_interactive_wizard() -> Result<()> {
    let lang = detect_system_ui_lang();
    let root = plugin_root()?;
    let asar_path = detect_asar_path(None)?;
    let mut pending_self_cleanup_dir: Option<PathBuf> = None;
    let menu_pause_prompt = lang.pick(
        "按 Enter 返回主菜单...",
        "Enter キーでメインメニューへ戻ります...",
        "Press Enter to return to the main menu...",
    );

    loop {
        let info = inspect_asar_with_options(&asar_path, false)?;
        let plugin_manifest_exists = root.join("plugin.json").exists();
        let runtime_exists = root.join("runtime").join("loadingOverlay.js").exists();
        let is_installed = plugin_manifest_exists && runtime_exists && info.patched;
        let state = read_state(&root);
        let unknown_ver = lang.pick("未知", "不明", "Unknown");
        let app_ver = info.app_version.as_deref().unwrap_or(unknown_ver);

        println!();
        println!("================================================================");
        match lang {
            UiLang::Zh => {
                println!("   SHITTIM CHEST OS // Antigravity 2.0 什亭之匣安装与管理工具");
                println!("   内嵌版本: v{DEFAULT_VERSION} | 架构: 原生插件 + 12h 自动更新 + 双保险自愈");
            }
            UiLang::Ja => {
                println!("   SHITTIM CHEST OS // Antigravity 2.0 シッテムの箱 インストール＆管理ツール");
                println!("   内蔵バージョン: v{DEFAULT_VERSION} | 構成: ネイティブプラグイン + 12h 自動更新 + 二重自動修復");
            }
            UiLang::En => {
                println!("   SHITTIM CHEST OS // Antigravity 2.0 Shittim Chest Installer & Manager");
                println!("   Embedded Version: v{DEFAULT_VERSION} | Arch: Native Plugin + 12h Auto-Update + Dual Self-Heal");
            }
        }
        println!("================================================================");
        if is_installed {
            match lang {
                UiLang::Zh => {
                    println!("[当前状态] 已安装 v{} (Antigravity: {app_ver})", state.version);
                    println!("  插件目录: {}", root.display());
                    println!(
                        "  自动更新: {} (每 {} 小时)",
                        if state.auto_update { "已启用" } else { "已关闭" },
                        state.check_interval_hours
                    );
                }
                UiLang::Ja => {
                    println!("[現在の状態] インストール済み v{} (Antigravity: {app_ver})", state.version);
                    println!("  プラグインディレクトリ: {}", root.display());
                    println!(
                        "  自動更新: {} ({} 時間ごと)",
                        if state.auto_update { "有効" } else { "無効" },
                        state.check_interval_hours
                    );
                }
                UiLang::En => {
                    println!("[Status] Installed v{} (Antigravity: {app_ver})", state.version);
                    println!("  Plugin Dir: {}", root.display());
                    println!(
                        "  Auto-Update: {} (every {}h)",
                        if state.auto_update { "Enabled" } else { "Disabled" },
                        state.check_interval_hours
                    );
                }
            }
        } else {
            match lang {
                UiLang::Zh => {
                    println!("[当前状态] 未安装 / 未注入 (Antigravity: {app_ver})");
                    println!("  插件目录: {}", root.display());
                }
                UiLang::Ja => {
                    println!("[現在の状態] 未インストール / 未適用 (Antigravity: {app_ver})");
                    println!("  プラグインディレクトリ: {}", root.display());
                }
                UiLang::En => {
                    println!("[Status] Not installed / Not patched (Antigravity: {app_ver})");
                    println!("  Plugin Dir: {}", root.display());
                }
            }
        }
        if info.has_effort_slider {
            println!(
                "{}",
                lang.pick(
                    "  共存检测: 检测到 antigravity-effort-slider，已自动兼容共存",
                    "  共存チェック: antigravity-effort-slider を検出しました（自動共存対応済み）",
                    "  Coexistence: antigravity-effort-slider detected (auto-compatible)",
                )
            );
        }
        println!();
        println!(
            "{}",
            lang.pick("请选择操作:", "操作を選択してください:", "Select an action:")
        );
        if is_installed {
            println!(
                "{}",
                match lang {
                    UiLang::Zh => format!("  [1] 重新安装 / 覆盖为 v{DEFAULT_VERSION}"),
                    UiLang::Ja => format!("  [1] 再インストール / v{DEFAULT_VERSION} で上書き"),
                    UiLang::En => format!("  [1] Reinstall / overwrite with v{DEFAULT_VERSION}"),
                }
            );
        } else {
            println!(
                "{}",
                match lang {
                    UiLang::Zh => format!("  [1] 安装什亭之匣 (v{DEFAULT_VERSION})"),
                    UiLang::Ja => format!("  [1] シッテムの箱をインストール (v{DEFAULT_VERSION})"),
                    UiLang::En => format!("  [1] Install Shittim Chest (v{DEFAULT_VERSION})"),
                }
            );
        }
        println!(
            "{}",
            lang.pick(
                "  [2] 仅修复 ASAR 引导层（保留现有外置主题与配置）",
                "  [2] ASAR ブート層のみ修復（既存の外部テーマと設定を保持）",
                "  [2] Repair ASAR loader only (keep external theme & config)",
            )
        );
        println!(
            "{}",
            lang.pick(
                "  [3] 立即检查 GitHub Release 更新",
                "  [3] 今すぐ GitHub Release の更新を確認",
                "  [3] Check GitHub Release for updates now",
            )
        );
        if is_installed || info.patched || plugin_manifest_exists {
            println!(
                "{}",
                lang.pick(
                    "  [4] 卸载什亭之匣并精确还原官方原版",
                    "  [4] シッテムの箱をアンインストールして公式オリジナルへ復元",
                    "  [4] Uninstall Shittim Chest and restore original files",
                )
            );
        } else {
            println!(
                "{}",
                lang.pick(
                    "  [4] 清理残留并还原 Antigravity 原版",
                    "  [4] 残留ファイルをクリーンアップして Antigravity を元に戻す",
                    "  [4] Clean leftovers and restore original Antigravity",
                )
            );
        }
        println!("{}", lang.pick("  [0] 退出", "  [0] 終了", "  [0] Exit"));
        println!();
        print!(
            "{}",
            lang.pick(
                "请输入数字编号 (0-4) 后按 Enter: ",
                "番号 (0-4) を入力して Enter キーを押してください: ",
                "Enter a number (0-4) and press Enter: ",
            )
        );
        io::stdout().flush()?;

        let input = read_line_trimmed()?;
        if input == "__EOF__" {
            break;
        }
        if input.is_empty() {
            println!(
                "{}",
                lang.pick(
                    "[提示] 请输入数字编号 (0-4)，空回车不会触发安装或卸载。",
                    "[情報] 番号 (0-4) を入力してください。空の Enter ではインストールやアンインストールは実行されません。",
                    "[Info] Please enter a number (0-4); pressing Enter alone will not install or uninstall.",
                )
            );
            continue;
        }

        println!();
        match input.as_str() {
            "1" => {
                match run_install(None, None, true, |msg| println!("{msg}")) {
                    Ok(_) => {
                        pending_self_cleanup_dir = None;
                        prompt_relaunch_and_return_to_menu(
                            lang,
                            lang.pick("安装", "インストール", "Installation"),
                            &asar_path,
                        );
                    }
                    Err(err) => {
                        eprintln!(
                            "{} {err:#}",
                            lang.pick("[错误] 安装失败:", "[エラー] インストールに失敗しました:", "[Error] Installation failed:")
                        );
                        pause_for_menu(menu_pause_prompt);
                    }
                }
            }
            "2" => {
                if !runtime_exists {
                    println!(
                        "{}",
                        lang.pick(
                            "[提示] 尚未部署外置主题运行时，请先选择 [1] 安装什亭之匣。",
                            "[情報] 外部テーマランタイムが未配置です。先に [1] でシッテムの箱をインストールしてください。",
                            "[Info] External theme runtime is not deployed yet. Please select [1] to install Shittim Chest first.",
                        )
                    );
                    pause_for_menu(menu_pause_prompt);
                    continue;
                }
                println!(
                    "{}",
                    match lang {
                        UiLang::Zh => format!("[修复] 正在就地重注入 {} ...", asar_path.display()),
                        UiLang::Ja => format!("[修復] {} へインプレース再適用しています ...", asar_path.display()),
                        UiLang::En => format!("[Repair] Re-patching {} in place...", asar_path.display()),
                    }
                );
                match repair_asar_with_fallback(&asar_path, &root) {
                    Ok(report) => {
                        if report.write_mode != "staged" {
                            let mut next_state = read_state(&root);
                            next_state.last_repaired_fingerprint = Some(report.sha256.clone());
                            let _ = write_state(&root, &next_state);
                        }
                        for hint in &report.skipped_hints {
                            println!("{} {hint}", lang.pick("[提示]", "[情報]", "[Info]"));
                        }
                        if report.write_mode == "staged" {
                            println!(
                                "{}",
                                match lang {
                                    UiLang::Zh => format!(
                                        "[完成] 已生成暂存 ASAR 补丁（将在重启 Antigravity 释放文件锁后自动替换）。注入模块: {}",
                                        report.patched_files.join(", ")
                                    ),
                                    UiLang::Ja => format!(
                                        "[完了] ステージング済みの ASAR パッチを作成しました（Antigravity 再起動後に自動置換されます）。適用モジュール: {}",
                                        report.patched_files.join(", ")
                                    ),
                                    UiLang::En => format!(
                                        "[Done] Staged ASAR patch created (will swap automatically after Antigravity restarts). Patched modules: {}",
                                        report.patched_files.join(", ")
                                    ),
                                }
                            );
                        } else {
                            println!(
                                "{}",
                                match lang {
                                    UiLang::Zh => format!(
                                        "[完成] 修复成功！注入模块: {} (写入模式: {})",
                                        report.patched_files.join(", "),
                                        report.write_mode
                                    ),
                                    UiLang::Ja => format!(
                                        "[完了] 修復が完了しました！適用モジュール: {} (書き込みモード: {})",
                                        report.patched_files.join(", "),
                                        report.write_mode
                                    ),
                                    UiLang::En => format!(
                                        "[Done] Repair succeeded! Patched modules: {} (write mode: {})",
                                        report.patched_files.join(", "),
                                        report.write_mode
                                    ),
                                }
                            );
                        }
                        prompt_relaunch_and_return_to_menu(
                            lang,
                            lang.pick("ASAR 修复", "ASAR 修復", "ASAR repair"),
                            &asar_path,
                        );
                    }
                    Err(err) => {
                        eprintln!(
                            "{} {err:#}",
                            lang.pick("[错误] 修复失败:", "[エラー] 修復に失敗しました:", "[Error] Repair failed:")
                        );
                        pause_for_menu(menu_pause_prompt);
                    }
                }
            }
            "3" => {
                if !plugin_manifest_exists {
                    println!(
                        "{}",
                        lang.pick(
                            "[提示] 请先选择 [1] 安装什亭之匣后，再检查更新。",
                            "[情報] 更新を確認する前に、先に [1] でシッテムの箱をインストールしてください。",
                            "[Info] Please select [1] to install Shittim Chest before checking for updates.",
                        )
                    );
                    pause_for_menu(menu_pause_prompt);
                    continue;
                }
                println!(
                    "{}",
                    lang.pick(
                        "[更新] 正在连接 GitHub Release 检查更新...",
                        "[更新] GitHub Release に接続してアップデートを確認しています...",
                        "[Update] Checking GitHub Release for updates...",
                    )
                );
                match check_and_apply_update(false, true, None) {
                    Ok(res) => match res.status.as_str() {
                        "updated" | "updated_staged" => {
                            let ver = res.version.unwrap_or_default();
                            println!(
                                "{}",
                                match lang {
                                    UiLang::Zh => format!("[完成] 已下载并校验新版本 v{ver}！"),
                                    UiLang::Ja => format!("[完了] 新バージョン v{ver} のダウンロードと検証が完了しました！"),
                                    UiLang::En => format!("[Done] Downloaded and verified new version v{ver}!"),
                                }
                            );
                            prompt_relaunch_and_return_to_menu(
                                lang,
                                lang.pick("版本更新", "アップデート", "Update"),
                                &asar_path,
                            );
                        }
                        _ => {
                            let ver = res.version.unwrap_or(state.version);
                            println!(
                                "{}",
                                match lang {
                                    UiLang::Zh => format!("[提示] 当前已是最新版本 (v{ver})。"),
                                    UiLang::Ja => format!("[情報] すでに最新バージョンです (v{ver})。"),
                                    UiLang::En => format!("[Info] Already up to date (v{ver})."),
                                }
                            );
                            pause_for_menu(menu_pause_prompt);
                        }
                    },
                    Err(err) => {
                        eprintln!(
                            "{} {err:#}",
                            lang.pick(
                                "[错误] 检查更新失败:",
                                "[エラー] アップデートの確認に失敗しました:",
                                "[Error] Failed to check for updates:",
                            )
                        );
                        pause_for_menu(menu_pause_prompt);
                    }
                }
            }
            "4" => {
                match run_uninstall(None, false, |msg| println!("{msg}")) {
                    Ok(val) => {
                        if val.get("selfInsidePluginDir").and_then(|v| v.as_bool()) == Some(true) {
                            pending_self_cleanup_dir = Some(root.clone());
                        }
                        prompt_relaunch_and_return_to_menu(
                            lang,
                            lang.pick("卸载与还原", "アンインストールと復元", "Uninstall & restore"),
                            &asar_path,
                        );
                    }
                    Err(err) => {
                        eprintln!(
                            "{} {err:#}",
                            lang.pick("[错误] 卸载失败:", "[エラー] アンインストールに失敗しました:", "[Error] Uninstall failed:")
                        );
                        pause_for_menu(menu_pause_prompt);
                    }
                }
            }
            "0" | "q" | "Q" => {
                if let Some(dir) = pending_self_cleanup_dir.take() {
                    schedule_self_cleanup_on_exit(&dir);
                }
                println!("{}", lang.pick("已退出。", "終了しました。", "Exited."));
                break;
            }
            _ => {
                println!(
                    "{}",
                    match lang {
                        UiLang::Zh => format!("[提示] 无效输入 \"{input}\"，请输入 0 到 4 之间的数字。"),
                        UiLang::Ja => format!("[情報] 無効な入力 \"{input}\" です。0 から 4 の数字を入力してください。"),
                        UiLang::En => format!("[Info] Invalid input \"{input}\". Please enter a number between 0 and 4."),
                    }
                );
            }
        }
    }

    Ok(())
}

fn main() {
    init_utf8_console();
    let lang = detect_system_ui_lang();
    let cli = Cli::parse();

    let exit_code = match cli.command {
        None => match run_interactive_wizard() {
            Ok(_) => 0,
            Err(err) => {
                eprintln!("\n{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
                pause_for_menu(lang.pick(
                    "按 Enter 键退出...",
                    "Enter キーを押して終了...",
                    "Press Enter to exit...",
                ));
                1
            }
        },
        Some(Commands::Install {
            asar,
            dev,
            no_relaunch,
            json,
        }) => match run_install(asar.as_ref(), dev.as_ref(), no_relaunch, |msg| {
            if !json {
                println!("{msg}");
            }
        }) {
            Ok(val) => {
                if val.get("selfInsidePluginDir").and_then(|v| v.as_bool()) == Some(true) {
                    if let Some(p) = val.get("pluginRoot").and_then(|v| v.as_str()) {
                        schedule_self_cleanup_on_exit(Path::new(p));
                    }
                }
                if json {
                    println!("{val}");
                }
                0
            }
            Err(err) => {
                if json {
                    println!("{}", serde_json::json!({ "ok": false, "error": format!("{err:#}") }));
                } else {
                    eprintln!("{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
                }
                1
            }
        },
        Some(Commands::Uninstall {
            asar,
            keep_config,
            json,
        }) => match run_uninstall(asar.as_ref(), keep_config, |msg| {
            if !json {
                println!("{msg}");
            }
        }) {
            Ok(val) => {
                if val.get("selfInsidePluginDir").and_then(|v| v.as_bool()) == Some(true) {
                    if let Some(p) = val.get("pluginRoot").and_then(|v| v.as_str()) {
                        schedule_self_cleanup_on_exit(Path::new(p));
                    }
                }
                if json {
                    println!("{val}");
                }
                0
            }
            Err(err) => {
                if json {
                    println!("{}", serde_json::json!({ "ok": false, "error": format!("{err:#}") }));
                } else {
                    eprintln!("{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
                }
                1
            }
        },
        Some(Commands::Repair { asar, json }) => (|| -> Result<i32> {
            let root = plugin_root()?;
            let asar_path = detect_asar_path(asar.as_deref())?;
            let report = repair_asar_with_fallback(&asar_path, &root)?;
            if root.exists() && report.write_mode != "staged" {
                let mut state = read_state(&root);
                state.last_repaired_fingerprint = Some(report.sha256.clone());
                let _ = write_state(&root, &state);
            }
            if json {
                let asar_info = inspect_asar(&asar_path).ok();
                println!(
                    "{}",
                    serde_json::json!({
                        "ok": true,
                        "asarPath": asar_path,
                        "mode": if report.write_mode == "staged" { "staged" } else { "in-place" },
                        "report": report,
                        "asar": asar_info,
                    })
                );
            } else if report.write_mode == "staged" {
                println!(
                    "{} {}",
                    lang.pick(
                        "[完成] 已暂存 ASAR 修复包（重启 Antigravity 自动生效）:",
                        "[完了] ASAR 修復パッチをステージングしました（Antigravity 再起動後に自動反映）:",
                        "[Done] Staged ASAR repair package (applies automatically on Antigravity restart):",
                    ),
                    report.patched_files.join(", ")
                );
            } else {
                println!(
                    "{} {}",
                    lang.pick("[完成] 修复成功:", "[完了] 修復が完了しました:", "[Done] Repair succeeded:"),
                    report.patched_files.join(", ")
                );
            }
            Ok(0)
        })()
        .unwrap_or_else(|err| {
            if json {
                println!("{}", serde_json::json!({ "ok": false, "error": format!("{err:#}") }));
            } else {
                eprintln!("{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
            }
            1
        }),
        Some(Commands::Update {
            background,
            force,
            asar,
            json,
        }) => match check_and_apply_update(background, force, asar.as_deref()) {
            Ok(res) => {
                if json {
                    println!("{}", serde_json::to_string(&res).unwrap_or_default());
                } else {
                    println!(
                        "{} {} ({:?})",
                        lang.pick("[更新状态]", "[更新ステータス]", "[Update Status]"),
                        res.status,
                        res.version
                    );
                }
                0
            }
            Err(err) => {
                if json {
                    println!(
                        "{}",
                        serde_json::json!({ "ok": false, "status": "error", "error": format!("{err:#}") })
                    );
                } else {
                    eprintln!("{} {err:#}", lang.pick("[更新失败]", "[更新失敗]", "[Update Failed]"));
                }
                1
            }
        },
        Some(Commands::Config {
            auto_update,
            check_interval_hours,
            mirror,
            json,
        }) => (|| -> Result<i32> {
            let root = plugin_root()?;
            let mut state = read_state(&root);
            if let Some(v) = auto_update {
                state.auto_update = v;
            }
            if let Some(h) = check_interval_hours {
                state.check_interval_hours = h.max(1);
            }
            if let Some(m) = mirror {
                state.mirror_prefix = m.trim().to_string();
            }
            write_state(&root, &state)?;
            if json {
                println!("{}", serde_json::json!({ "ok": true, "state": state }));
            } else {
                println!(
                    "{}",
                    lang.pick("[完成] 已更新配置", "[完了] 設定を更新しました", "[Done] Configuration updated")
                );
            }
            Ok(0)
        })()
        .unwrap_or_else(|err| {
            if json {
                println!("{}", serde_json::json!({ "ok": false, "error": format!("{err:#}") }));
            } else {
                eprintln!("{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
            }
            1
        }),
        Some(Commands::Status { asar, json }) => (|| -> Result<i32> {
            let root = plugin_root()?;
            let asar_path = detect_asar_path(asar.as_deref())?;
            let state = read_state(&root);
            let asar_info = inspect_asar(&asar_path)?;
            let installed = root.join("plugin.json").exists() && plugin_binary_path(&root).exists();
            let out = StatusOutput {
                ok: true,
                installed,
                plugin_root: root.to_string_lossy().to_string(),
                asar_path: asar_path.to_string_lossy().to_string(),
                state,
                asar: asar_info,
            };
            if json {
                println!("{}", serde_json::to_string(&out)?);
            } else {
                match lang {
                    UiLang::Zh => println!(
                        "插件已部署: {} | ASAR 已注入: {} | 当前版本: v{} | effort-slider 共存: {}",
                        out.installed, out.asar.patched, out.state.version, out.asar.has_effort_slider
                    ),
                    UiLang::Ja => println!(
                        "プラグイン配置済み: {} | ASAR 適用済み: {} | 現在のバージョン: v{} | effort-slider 共存: {}",
                        out.installed, out.asar.patched, out.state.version, out.asar.has_effort_slider
                    ),
                    UiLang::En => println!(
                        "Plugin Deployed: {} | ASAR Patched: {} | Version: v{} | effort-slider Coexistence: {}",
                        out.installed, out.asar.patched, out.state.version, out.asar.has_effort_slider
                    ),
                }
            }
            Ok(0)
        })()
        .unwrap_or_else(|err| {
            if json {
                println!("{}", serde_json::json!({ "ok": false, "error": format!("{err:#}") }));
            } else {
                eprintln!("{} {err:#}", lang.pick("[错误]", "[エラー]", "[Error]"));
            }
            1
        }),
        Some(Commands::Hook { event, asar }) => {
            if event == "session-start" {
                let _ = handle_hook_session_start(asar.as_deref());
            } else {
                println!("{{}}");
            }
            0
        }
        Some(Commands::WatchUpdate {
            asar,
            old_hash,
            pid,
            timeout,
        }) => {
            let _ = handle_watch_update(&asar, &old_hash, pid, timeout);
            0
        }
        Some(Commands::DeferredSwap {
            target,
            staged,
            new_bin,
            bin_target,
            repair_after_bin_swap,
            relaunch,
            pid,
        }) => {
            let _ = handle_deferred_swap(
                &target,
                staged.as_deref(),
                new_bin.as_deref(),
                bin_target.as_deref(),
                repair_after_bin_swap,
                &relaunch,
                pid,
            );
            0
        }
        Some(Commands::Sidecar { port, token }) => {
            if let Err(err) = sidecar::run_sidecar_server(port, token) {
                eprintln!("[sidecar error] {err:#}");
                1
            } else {
                0
            }
        }
        Some(Commands::Version) => {
            println!("ag-shittim-chest v{DEFAULT_VERSION} (loaderVersion={LOADER_VERSION})");
            0
        }
    };

    std::process::exit(exit_code);
}
