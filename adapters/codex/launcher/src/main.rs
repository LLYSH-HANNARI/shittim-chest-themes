#![cfg_attr(all(target_os = "windows", not(test)), windows_subsystem = "windows")]

mod assets;
mod config;
mod engine;
mod platform;
mod transport;

use anyhow::{anyhow, Result};
use clap::Parser;
use config::ConfigStore;
use engine::{ShittimEngine, ADAPTER_VERSION};
use platform::{
    allow_any_foreground_window, attach_parent_console_if_available, install_dir, install_self,
    is_running_from_install_dir, locate_store_chatgpt, show_notice,
    signal_running_instance_to_front, spawn_installed_launcher, uninstall_self, write_log,
    BringToFrontSignal, SingleInstanceGuard, BRING_TO_FRONT_EVENT_NAME, IDRETRY, IDYES,
    MB_ICONINFORMATION, MB_ICONWARNING, MB_OK, MB_RETRYCANCEL, MB_YESNO,
};
use serde_json::{json, Value};
use std::env;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use transport::{CdpPipeClient, DEFAULT_REPLY_SECONDS};

const STARTUP_REPLY_SECONDS: f64 = 30.0;
const PROBE_READY_SECONDS: f64 = 60.0;
const LAUNCH_READY_SECONDS: f64 = 90.0;

#[derive(Parser, Debug)]
#[command(
    name = "codex-shittim-chest",
    version = ADAPTER_VERSION,
    about = "Shittim Chest zero-patch launcher and installer for Microsoft Store ChatGPT / Codex"
)]
struct Cli {
    /// Install to %LOCALAPPDATA%\\ShittimChest\\codex and create Desktop shortcut
    #[arg(long)]
    install: bool,

    /// Launch ChatGPT / Codex with Shittim Chest injected via anonymous CDP pipe
    #[arg(long)]
    launch: bool,

    /// Remove Desktop shortcut, install metadata, and installed executable
    #[arg(long)]
    uninstall: bool,

    /// Also delete saved theme config JSON when used with --uninstall
    #[arg(long)]
    purge_config: bool,

    /// Run isolated blank-profile smoke test (never touches real user profile)
    #[arg(long)]
    check: bool,

    /// Extra seconds to wait after theme ready during --check
    #[arg(long, default_value_t = 1.5)]
    wait_extra: f64,
}

fn run_session(exe_path: &str, probe: bool, probe_wait_extra: f64) -> Result<Value> {
    let mut config_store = ConfigStore::open(None);
    let mut pipe = CdpPipeClient::spawn(Path::new(exe_path), probe, probe)?;
    let mut engine = ShittimEngine::new();
    let mut loaded = false;

    let mut summary = json!({
        "adapterVersion": ADAPTER_VERSION,
        "probe": probe,
        "ready": false,
        "devToolsPortFile": false,
        "statuses": [],
    });

    let startup_timeout = Duration::from_secs_f64(STARTUP_REPLY_SECONDS);
    let version_info = pipe
        .call(
            "Browser.getVersion",
            None,
            None,
            Some(startup_timeout),
            Some("browser handshake"),
        )
        .map_err(|e| anyhow!("主题初始化通信失败：{e}"))?;
    summary["protocolVersion"] = version_info
        .get("protocolVersion")
        .cloned()
        .unwrap_or(Value::Null);
    summary["browserProduct"] = version_info
        .get("product")
        .cloned()
        .unwrap_or(Value::Null);

    let first_targets_res = pipe
        .call(
            "Target.getTargets",
            None,
            None,
            Some(startup_timeout),
            Some("initial target discovery"),
        )
        .map_err(|e| anyhow!("主题初始化通信失败：{e}"))?;
    let mut first_targets = first_targets_res
        .get("targetInfos")
        .and_then(|v| v.as_array())
        .cloned();

    pipe.reply_timeout = startup_timeout;
    pipe.reply_deadline = Some(
        Instant::now()
            + Duration::from_secs_f64(if probe {
                PROBE_READY_SECONDS
            } else {
                LAUNCH_READY_SECONDS
            }),
    );

    let mut last_log_state = "";
    let mut was_panel_open = false;
    let mut cooldown_until = Instant::now();
    let mut idle_interval_secs = 1.0f64;
    let mut initial_front_done = false;

    // Background listener for secondary shortcut clicks: wakes the event loop in <5ms
    // so we bring the existing themed ChatGPT window to front instead of spawning a second un-themed copy.
    let bring_signal = if !probe {
        BringToFrontSignal::create(BRING_TO_FRONT_EVENT_NAME).ok()
    } else {
        None
    };
    let bring_requested = Arc::new(AtomicBool::new(false));
    let bring_shutdown = Arc::new(AtomicBool::new(false));
    let bring_thread = bring_signal.as_ref().map(|sig| {
        let handle = sig.raw_handle();
        let req_flag = Arc::clone(&bring_requested);
        let stop_flag = Arc::clone(&bring_shutdown);
        let waker = pipe.make_waker();
        thread::spawn(move || {
            while !stop_flag.load(Ordering::SeqCst) {
                if BringToFrontSignal::wait_handle(handle, 1000) {
                    if stop_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    req_flag.store(true, Ordering::SeqCst);
                    waker();
                }
            }
        })
    });

    while pipe.poll_exit_code().is_none() && pipe.is_pipe_alive() {
        let targets_arg = first_targets.take();
        let statuses = match engine.tick(&pipe, &mut config_store, targets_arg) {
            Ok(s) => s,
            Err(err) => {
                if probe || !loaded {
                    bring_shutdown.store(true, Ordering::SeqCst);
                    if let Some(ref sig) = bring_signal {
                        sig.trigger_shutdown();
                    }
                    if let Some(t) = bring_thread {
                        let _ = t.join();
                    }
                    if probe {
                        pipe.terminate_isolated();
                    }
                    return Err(anyhow!("主题初始化通信失败：{err}"));
                }
                if pipe.poll_exit_code().is_none() && pipe.is_pipe_alive() {
                    pipe.wait_event(Duration::from_millis(700));
                    continue;
                }
                break;
            }
        };

        let ready_now = statuses.iter().any(|s| {
            s.get("ready").and_then(|v| v.as_bool()) == Some(true)
                && s.get("cssLoaded").and_then(|v| v.as_bool()) == Some(true)
        });
        if ready_now {
            loaded = true;
            pipe.reply_timeout = Duration::from_secs_f64(DEFAULT_REPLY_SECONDS);
            if !probe {
                pipe.reply_deadline = None;
                if !initial_front_done {
                    initial_front_done = true;
                    allow_any_foreground_window();
                    let _ = engine.bring_to_front(&pipe);
                }
            }
        }

        if !probe && bring_requested.swap(false, Ordering::SeqCst) {
            write_log("received bring-to-front signal from secondary shortcut click");
            allow_any_foreground_window();
            let _ = engine.bring_to_front(&pipe);
        }

        let state_tag = if ready_now {
            "ready"
        } else if !engine.saw_theme_page {
            "waiting-page"
        } else {
            "hydrating"
        };
        if state_tag != last_log_state {
            write_log(&format!(
                "{}state={state_tag}",
                if probe { "probe " } else { "" }
            ));
            last_log_state = state_tag;
        }

        if probe && ready_now {
            let mut latest_statuses = statuses;
            if probe_wait_extra > 0.0 {
                let dl = Instant::now() + Duration::from_secs_f64(probe_wait_extra);
                while Instant::now() < dl && pipe.poll_exit_code().is_none() && pipe.is_pipe_alive()
                {
                    let wait_for = dl
                        .saturating_duration_since(Instant::now())
                        .min(Duration::from_millis(350));
                    pipe.wait_event(wait_for);
                    if let Ok(s) = engine.tick(&pipe, &mut config_store, None) {
                        latest_statuses = s;
                    }
                }
            }
            summary["ready"] = Value::Bool(true);
            summary["statuses"] = Value::Array(latest_statuses);
            summary["devToolsPortFile"] = Value::Bool(
                pipe.profile_dir
                    .as_ref()
                    .map(|p| p.join("DevToolsActivePort").exists())
                    .unwrap_or(false),
            );
            pipe.terminate_isolated();
            return Ok(summary);
        }

        if let Some(dl) = pipe.reply_deadline {
            if Instant::now() >= dl {
                let detail = if engine.saw_theme_page {
                    "已发现应用页面但样式未能就绪"
                } else {
                    "超时未发现 app://-/ 页面"
                };
                if probe {
                    pipe.terminate_isolated();
                }
                return Err(anyhow!("等待主题就绪超时：{detail}"));
            }
        }

        let has_panel_open = statuses
            .iter()
            .any(|s| s.get("panelOpen").and_then(|v| v.as_bool()) == Some(true));
        let now = Instant::now();
        if (was_panel_open && !has_panel_open) || engine.last_had_action {
            cooldown_until = now + Duration::from_secs(1);
        }
        was_panel_open = has_panel_open;

        let interval = if has_panel_open {
            idle_interval_secs = 1.0;
            Duration::from_millis(250)
        } else if probe || !loaded {
            idle_interval_secs = 1.0;
            Duration::from_millis(450)
        } else if now < cooldown_until {
            idle_interval_secs = 1.0;
            Duration::from_millis(500)
        } else {
            let cur = Duration::from_secs_f64(idle_interval_secs);
            idle_interval_secs = (idle_interval_secs + 0.5).min(2.5);
            cur
        };

        if pipe.wait_event(interval) {
            idle_interval_secs = 1.0;
        }
    }

    bring_shutdown.store(true, Ordering::SeqCst);
    if let Some(ref sig) = bring_signal {
        sig.trigger_shutdown();
    }
    if let Some(t) = bring_thread {
        let _ = t.join();
    }

    if !loaded {
        let code = pipe.poll_exit_code().unwrap_or(1);
        if probe {
            pipe.terminate_isolated();
        }
        return Err(anyhow!(
            "主题就绪前 ChatGPT 进程已退出（退出码 {code}）。"
        ));
    }

    if loaded && !probe && pipe.poll_exit_code().is_none() {
        pipe.wait_process();
    }
    pipe.close();
    Ok(summary)
}

fn launch_interactive() -> Result<()> {
    let guard = SingleInstanceGuard::acquire()?;
    if guard.already_exists {
        if signal_running_instance_to_front() {
            return Ok(());
        }
        show_notice(
            "什亭之匣 · ChatGPT 已在运行中。\n\n\
请从任务栏或系统托盘打开已有窗口；若窗口未显示，请先从系统托盘完全退出 ChatGPT 后再重新点击快捷方式。",
            MB_OK | MB_ICONINFORMATION,
        );
        return Ok(());
    }

    let mut spec = locate_store_chatgpt()?;
    while spec.running > 0 {
        let choice = show_notice(
            "检测到 ChatGPT / Codex 正在运行。\n\n\
为避免打断当前对话或丢失未保存内容，什亭之匣不会强制关闭现有进程。\n\
请先保存工作并从系统托盘完全退出 ChatGPT，然后点击“重试”。",
            MB_RETRYCANCEL | MB_ICONWARNING,
        );
        if choice != IDRETRY {
            return Ok(());
        }
        spec = locate_store_chatgpt()?;
    }

    write_log(&format!(
        "launching {} ({})",
        spec.package_full_name, spec.version
    ));
    let _ = run_session(&spec.exe, false, 0.0)?;
    Ok(())
}

fn format_actionable_error(prefix: &str, err: &anyhow::Error) -> String {
    let chain = format!("{err:#}");
    let lower = chain.to_ascii_lowercase();
    let is_access_denied = lower.contains("os error 5")
        || lower.contains("access is denied")
        || chain.contains("拒绝访问");
    if is_access_denied {
        format!(
            "{prefix}：{chain}\n\n\
可能原因：\n\
1. 当前 EXE 带有 NTFS 低完整性标签（Low Mandatory Level）导致无法写入 AppData，可在普通 PowerShell 执行：\n\
   icacls \"<此EXE路径>\" /setintegritylevel Medium\n\
2. 或被安全软件拦截了写入权限，请放行后重试。"
        )
    } else {
        format!("{prefix}：{chain}")
    }
}

fn main() {
    let raw_args: Vec<String> = env::args().collect();
    let has_cli_flags = raw_args.len() > 1;
    if has_cli_flags && !raw_args.iter().any(|a| a == "--launch") {
        attach_parent_console_if_available();
    }

    let cli = Cli::parse();

    if cli.check {
        match locate_store_chatgpt().and_then(|spec| {
            let mut summary = run_session(&spec.exe, true, cli.wait_extra.max(0.0))?;
            summary["package"] = serde_json::to_value(&spec)?;
            Ok(summary)
        }) {
            Ok(summary) => {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string())
                );
                let ready = summary
                    .get("ready")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                std::process::exit(if ready { 0 } else { 1 });
            }
            Err(err) => {
                write_log(&format!("check-error: {err:#}"));
                eprintln!("ERROR: {err:#}");
                std::process::exit(1);
            }
        }
    }

    if cli.uninstall {
        match uninstall_self(cli.purge_config) {
            Ok(notes) => {
                for line in &notes {
                    println!("[OK] {line}");
                }
                if !has_cli_flags {
                    show_notice(&notes.join("\n"), MB_OK | MB_ICONINFORMATION);
                }
            }
            Err(err) => {
                eprintln!("ERROR: {err:#}");
                std::process::exit(1);
            }
        }
        return;
    }

    if cli.install {
        match install_self() {
            Ok(meta) => {
                println!("[OK] Installed standalone launcher: {}", meta.exe);
                println!("[OK] Created Desktop shortcut: {}", meta.shortcut);
                println!("[OK] Verified Store package: {}", meta.verified_package);
            }
            Err(err) => {
                eprintln!("ERROR: {err:#}");
                std::process::exit(1);
            }
        }
        return;
    }

    if cli.launch {
        if let Err(err) = launch_interactive() {
            write_log(&format!("launch-error: {err:#}"));
            show_notice(
                &format!(
                    "{}\n\n您仍可直接点击原版 ChatGPT 图标恢复官方界面。",
                    format_actionable_error("启动失败", &err)
                ),
                MB_OK | MB_ICONWARNING,
            );
            std::process::exit(1);
        }
        return;
    }

    // No CLI flags (user double-clicked the EXE):
    // - If running from %LOCALAPPDATA%\ShittimChest\codex (regardless of EXE filename) -> launch directly.
    // - Otherwise (e.g. Downloads folder, even if renamed) -> install to LocalAppData + create shortcut, then ask whether to launch now.
    let from_install_dir = env::current_exe()
        .map(|p| is_running_from_install_dir(&p, &install_dir()))
        .unwrap_or(false);

    if from_install_dir {
        if let Err(err) = launch_interactive() {
            write_log(&format!("launch-error: {err:#}"));
            show_notice(
                &format!(
                    "{}\n\n您仍可直接点击原版 ChatGPT 图标恢复官方界面。",
                    format_actionable_error("启动失败", &err)
                ),
                MB_OK | MB_ICONWARNING,
            );
            std::process::exit(1);
        }
        return;
    }

    match install_self() {
        Ok(meta) => {
            write_log(&format!("installed standalone exe to {}", meta.exe));
            let choice = show_notice(
                &format!(
                    "什亭之匣 · ChatGPT (Codex) 安装完成！\n\n\
已在桌面创建独立快捷方式「什亭之匣 · ChatGPT」（不修改官方安装包，随时可删）。\n\
以后直接双击桌面快捷方式即可启用主题。\n\n\
是否立即启动 ChatGPT？"
                ),
                MB_YESNO | MB_ICONINFORMATION,
            );
            if choice == IDYES {
                // Launch the freshly installed standalone executable in its own detached process
                // and exit the installer immediately so the downloaded EXE is not held open and
                // Windows foreground activation is cleanly handed to ChatGPT.
                if let Err(err) = spawn_installed_launcher(Path::new(&meta.exe)) {
                    write_log(&format!("post-install-spawn-error: {err:#}"));
                    show_notice(
                        &format!(
                            "{}\n\n您可稍后双击桌面「什亭之匣 · ChatGPT」重新启动。",
                            format_actionable_error("启动失败", &err)
                        ),
                        MB_OK | MB_ICONWARNING,
                    );
                    std::process::exit(1);
                }
            }
        }
        Err(err) => {
            write_log(&format!("install-error: {err:#}"));
            show_notice(
                &format_actionable_error("安装失败", &err),
                MB_OK | MB_ICONWARNING,
            );
            std::process::exit(1);
        }
    }
}
