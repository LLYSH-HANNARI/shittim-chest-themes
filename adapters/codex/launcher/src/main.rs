#![cfg_attr(all(target_os = "windows", not(test)), windows_subsystem = "windows")]

mod assets;
mod config;
mod engine;
mod platform;
mod transport;

use anyhow::{anyhow, Result};
use config::ConfigStore;
use engine::{ShittimEngine, ADAPTER_VERSION};
use platform::{
    allow_any_foreground_window, attach_parent_console_if_available, install_dir, install_self,
    is_running_from_install_dir, locate_store_chatgpt_for_launch, show_notice,
    signal_running_instance_to_front, spawn_installed_launcher, uninstall_self, write_log,
    BringToFrontSignal, SingleInstanceGuard, BRING_TO_FRONT_EVENT_NAME, IDRETRY, IDYES,
    MB_ICONINFORMATION, MB_ICONWARNING, MB_OK, MB_RETRYCANCEL, MB_YESNO,
};
use serde_json::{json, Value};
use std::env;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use transport::{CdpPipeClient, DEFAULT_REPLY_SECONDS};

const STARTUP_REPLY_SECONDS: f64 = 30.0;
const PROBE_READY_SECONDS: f64 = 60.0;
const LAUNCH_READY_SECONDS: f64 = 90.0;
const FAST_PROBE_MAX_WINDOW: Duration = Duration::from_secs(5);
const FAST_PROBE_MAX_TICKS: u32 = 40;

#[derive(Debug, PartialEq)]
struct Cli {
    install: bool,
    launch: bool,
    uninstall: bool,
    purge_config: bool,
    check: bool,
    wait_extra: f64,
}

impl Default for Cli {
    fn default() -> Self {
        Self {
            install: false,
            launch: false,
            uninstall: false,
            purge_config: false,
            check: false,
            wait_extra: 1.5,
        }
    }
}

#[derive(Debug, PartialEq)]
enum CliAction {
    Run(Cli),
    PrintHelp,
    PrintVersion,
}

const CLI_HELP_TEXT: &str = "\
Shittim Chest zero-patch launcher and installer for Microsoft Store ChatGPT / Codex

Usage: codex-shittim-chest [OPTIONS]

Options:
      --install                 Install to %LOCALAPPDATA%\\ShittimChest\\codex and create Desktop shortcut
      --launch                  Launch ChatGPT / Codex with Shittim Chest injected via anonymous CDP pipe
      --uninstall               Remove Desktop shortcut, install metadata, and installed executable
      --purge-config            Also delete saved theme config JSON when used with --uninstall
      --check                   Run isolated blank-profile smoke test (never touches real user profile)
      --wait-extra <WAIT_EXTRA> Extra seconds to wait after theme ready during --check [default: 1.5]
  -h, --help                    Print help
  -V, --version                 Print version";

fn parse_wait_extra_value(raw: &str) -> std::result::Result<f64, String> {
    let parsed = raw
        .parse::<f64>()
        .map_err(|_| format!("invalid value '{raw}' for '--wait-extra <WAIT_EXTRA>'"))?;
    if !parsed.is_finite() {
        return Err(format!(
            "invalid value '{raw}' for '--wait-extra <WAIT_EXTRA>'"
        ));
    }
    Ok(parsed)
}

fn parse_cli_args<I, S>(args: I) -> std::result::Result<CliAction, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut cli = Cli::default();
    let mut iter = args.into_iter();
    let _program = iter.next();
    while let Some(arg_raw) = iter.next() {
        let arg = arg_raw.as_ref();
        match arg {
            "-h" | "--help" => return Ok(CliAction::PrintHelp),
            "-V" | "--version" => return Ok(CliAction::PrintVersion),
            "--install" => cli.install = true,
            "--launch" => cli.launch = true,
            "--uninstall" => cli.uninstall = true,
            "--purge-config" => cli.purge_config = true,
            "--check" => cli.check = true,
            "--wait-extra" => {
                let next = iter
                    .next()
                    .ok_or_else(|| "a value is required for '--wait-extra <WAIT_EXTRA>'".to_string())?;
                cli.wait_extra = parse_wait_extra_value(next.as_ref())?;
            }
            _ => {
                if let Some(val) = arg.strip_prefix("--wait-extra=") {
                    cli.wait_extra = parse_wait_extra_value(val)?;
                } else {
                    return Err(format!("unexpected argument '{arg}' found"));
                }
            }
        }
    }
    Ok(CliAction::Run(cli))
}

/// RAII wrapper around the named Win32 bring-to-front event and its blocking waiter thread.
/// Guarantees strict teardown order: set shutdown -> SetEvent -> join thread -> CloseHandle.
struct BringToFrontWatcher {
    signal: BringToFrontSignal,
    shutdown: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl BringToFrontWatcher {
    fn start(
        event_name: &str,
        requested: Arc<AtomicBool>,
        waker: Box<dyn Fn() + Send + Sync>,
    ) -> Option<Self> {
        let signal = BringToFrontSignal::create(event_name).ok()?;
        let handle = signal.raw_handle();
        let shutdown = Arc::new(AtomicBool::new(false));
        let stop_flag = Arc::clone(&shutdown);
        let thread = thread::spawn(move || {
            while !stop_flag.load(Ordering::SeqCst) {
                if !BringToFrontSignal::wait_forever(handle) {
                    // Wait failed or handle became invalid: exit immediately instead of spinning.
                    break;
                }
                if stop_flag.load(Ordering::SeqCst) {
                    break;
                }
                requested.store(true, Ordering::SeqCst);
                waker();
            }
        });
        Some(Self {
            signal,
            shutdown,
            thread: Some(thread),
        })
    }
}

impl Drop for BringToFrontWatcher {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        self.signal.trigger_shutdown();
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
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
    let mut first_saw_theme_page_at: Option<Instant> = None;
    let mut fast_probe_ticks: u32 = 0;

    // Background listener for secondary shortcut clicks: blocks indefinitely on Win32 Event
    // (0 idle wakeups/hour) and wakes the event loop in <5ms when signaled.
    let bring_requested = Arc::new(AtomicBool::new(false));
    let bring_watcher = if !probe {
        BringToFrontWatcher::start(
            BRING_TO_FRONT_EVENT_NAME,
            Arc::clone(&bring_requested),
            pipe.make_waker(),
        )
    } else {
        None
    };

    while pipe.poll_exit_code().is_none() && pipe.is_pipe_alive() {
        let targets_arg = first_targets.take();
        let statuses = match engine.tick(&pipe, &mut config_store, targets_arg) {
            Ok(s) => s,
            Err(err) => {
                if probe || !loaded {
                    drop(bring_watcher);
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

        let woke_by_bring = !probe && bring_requested.swap(false, Ordering::SeqCst);
        if woke_by_bring {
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
            drop(bring_watcher);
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
                drop(bring_watcher);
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
        if engine.saw_theme_page && first_saw_theme_page_at.is_none() {
            first_saw_theme_page_at = Some(now);
        }
        if (was_panel_open && !has_panel_open) || engine.last_had_action {
            cooldown_until = now + Duration::from_secs(1);
        }
        was_panel_open = has_panel_open;

        if engine.last_had_topology_change
            || woke_by_bring
            || has_panel_open
            || engine.last_had_action
        {
            idle_interval_secs = 1.0;
        }

        let interval = if has_panel_open {
            Duration::from_millis(250)
        } else if !loaded {
            let within_fast_window = engine.saw_theme_page
                && fast_probe_ticks < FAST_PROBE_MAX_TICKS
                && first_saw_theme_page_at
                    .map(|t| now.saturating_duration_since(t) < FAST_PROBE_MAX_WINDOW)
                    .unwrap_or(false);
            if within_fast_window {
                fast_probe_ticks += 1;
                Duration::from_millis(60)
            } else {
                Duration::from_millis(450)
            }
        } else if probe {
            Duration::from_millis(450)
        } else if now < cooldown_until {
            Duration::from_millis(500)
        } else {
            let cur = Duration::from_secs_f64(idle_interval_secs);
            idle_interval_secs = (idle_interval_secs + 0.5).min(2.5);
            cur
        };

        let _ = pipe.wait_event(interval);
    }

    drop(bring_watcher);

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

    let mut spec = locate_store_chatgpt_for_launch()?;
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
        spec = locate_store_chatgpt_for_launch()?;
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

    let cli = match parse_cli_args(&raw_args) {
        Ok(CliAction::PrintHelp) => {
            println!("{CLI_HELP_TEXT}");
            return;
        }
        Ok(CliAction::PrintVersion) => {
            println!("codex-shittim-chest {ADAPTER_VERSION}");
            return;
        }
        Ok(CliAction::Run(cli)) => cli,
        Err(msg) => {
            eprintln!("error: {msg}\n\nFor more information, try '--help'.");
            std::process::exit(2);
        }
    };

    if cli.check {
        match locate_store_chatgpt_for_launch().and_then(|spec| {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_parser_supports_all_flags_and_errors() {
        assert_eq!(
            parse_cli_args(["exe"]).unwrap(),
            CliAction::Run(Cli::default())
        );
        assert_eq!(
            parse_cli_args(["exe", "--install"]).unwrap(),
            CliAction::Run(Cli {
                install: true,
                ..Cli::default()
            })
        );
        assert_eq!(
            parse_cli_args(["exe", "--launch"]).unwrap(),
            CliAction::Run(Cli {
                launch: true,
                ..Cli::default()
            })
        );
        assert_eq!(
            parse_cli_args(["exe", "--uninstall", "--purge-config"]).unwrap(),
            CliAction::Run(Cli {
                uninstall: true,
                purge_config: true,
                ..Cli::default()
            })
        );
        assert_eq!(
            parse_cli_args(["exe", "--check", "--wait-extra", "2.75"]).unwrap(),
            CliAction::Run(Cli {
                check: true,
                wait_extra: 2.75,
                ..Cli::default()
            })
        );
        assert_eq!(
            parse_cli_args(["exe", "--check", "--wait-extra=0.5"]).unwrap(),
            CliAction::Run(Cli {
                check: true,
                wait_extra: 0.5,
                ..Cli::default()
            })
        );
        assert_eq!(parse_cli_args(["exe", "-h"]).unwrap(), CliAction::PrintHelp);
        assert_eq!(
            parse_cli_args(["exe", "--help"]).unwrap(),
            CliAction::PrintHelp
        );
        assert_eq!(
            parse_cli_args(["exe", "-V"]).unwrap(),
            CliAction::PrintVersion
        );
        assert_eq!(
            parse_cli_args(["exe", "--version"]).unwrap(),
            CliAction::PrintVersion
        );
        assert!(parse_cli_args(["exe", "--unknown"]).is_err());
        assert!(parse_cli_args(["exe", "--wait-extra"]).is_err());
        assert!(parse_cli_args(["exe", "--wait-extra", "abc"]).is_err());
        assert!(parse_cli_args(["exe", "--wait-extra=NaN"]).is_err());
    }
}
