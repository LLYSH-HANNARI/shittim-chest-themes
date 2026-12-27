use crate::config::{default_config_path, state_root_dir};
use crate::engine::ADAPTER_VERSION;
use anyhow::{anyhow, Context, Result};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::env;
use std::ffi::c_void;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const STORE_PACKAGE_NAME: &str = "OpenAI.Codex";
pub const STORE_PACKAGE_FAMILY: &str = "OpenAI.Codex_2p2nqsd0c76g0";
pub const MUTEX_NAME: &str = r"Local\ShittimChestCodexV1";
pub const BRING_TO_FRONT_EVENT_NAME: &str = r"Local\ShittimChestCodexBringToFrontV1";
pub const SHORTCUT_FILENAME: &str = "什亭之匣 · ChatGPT.lnk";
pub const INSTALLED_EXE_NAME: &str = "codex-shittim-chest.exe";
pub const DIALOG_TITLE: &str = "什亭之匣 · ChatGPT (Codex)";

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DETACHED_PROCESS: u32 = 0x0000_0008;
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
const EVENT_MODIFY_STATE: u32 = 0x0002;
const WAIT_OBJECT_0: u32 = 0x0000_0000;
const ASFW_ANY: u32 = 0xFFFF_FFFF;

pub const MB_OK: u32 = 0x0000_0000;
pub const MB_YESNO: u32 = 0x0000_0004;
pub const MB_RETRYCANCEL: u32 = 0x0000_0005;
pub const MB_ICONWARNING: u32 = 0x0000_0030;
pub const MB_ICONINFORMATION: u32 = 0x0000_0040;
pub const MB_SETFOREGROUND: u32 = 0x0001_0000;
pub const IDRETRY: i32 = 4;
pub const IDYES: i32 = 6;

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, u_type: u32) -> i32;
    fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(attrs: *mut c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
    fn CreateEventW(
        attrs: *mut c_void,
        manual_reset: i32,
        initial_state: i32,
        name: *const u16,
    ) -> *mut c_void;
    fn OpenEventW(desired_access: u32, inherit_handle: i32, name: *const u16) -> *mut c_void;
    fn SetEvent(h_event: *mut c_void) -> i32;
    fn WaitForSingleObject(h_handle: *mut c_void, dw_milliseconds: u32) -> u32;
    fn GetLastError() -> u32;
    fn CloseHandle(h: *mut c_void) -> i32;
    fn AttachConsole(dw_process_id: u32) -> i32;
}

fn to_wide_nul(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

pub fn attach_parent_console_if_available() {
    const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

pub fn show_notice(message: &str, flags: u32) -> i32 {
    let text_w = to_wide_nul(message);
    let title_w = to_wide_nul(DIALOG_TITLE);
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text_w.as_ptr(),
            title_w.as_ptr(),
            flags | MB_SETFOREGROUND,
        )
    }
}

pub fn allow_any_foreground_window() {
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

/// Signal the already-running Shittim Chest Codex launcher to bring its themed ChatGPT window to front.
/// Never invokes `shell:AppsFolder` so Windows cannot accidentally spawn a second un-themed instance.
pub fn signal_running_instance_to_front() -> bool {
    allow_any_foreground_window();
    let name_w = to_wide_nul(BRING_TO_FRONT_EVENT_NAME);
    unsafe {
        let h = OpenEventW(EVENT_MODIFY_STATE, 0, name_w.as_ptr());
        if h.is_null() {
            return false;
        }
        let ok = SetEvent(h) != 0;
        CloseHandle(h);
        ok
    }
}

/// Named Win32 auto-reset event owned by the active launcher instance to receive bring-to-front signals.
pub struct BringToFrontSignal {
    handle: usize,
}

impl BringToFrontSignal {
    pub fn create(name: &str) -> Result<Self> {
        let name_w = to_wide_nul(name);
        let h = unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, name_w.as_ptr()) };
        if h.is_null() {
            return Err(anyhow!("CreateEventW failed: win32={}", unsafe {
                GetLastError()
            }));
        }
        Ok(Self { handle: h as usize })
    }

    pub fn raw_handle(&self) -> usize {
        self.handle
    }

    /// Wait up to `timeout_ms` for the event to be signaled (auto-resets on return).
    pub fn wait_handle(handle_usize: usize, timeout_ms: u32) -> bool {
        if handle_usize == 0 {
            return false;
        }
        unsafe { WaitForSingleObject(handle_usize as *mut c_void, timeout_ms) == WAIT_OBJECT_0 }
    }

    /// Signal ourselves to unblock a background waiter thread during shutdown.
    pub fn trigger_shutdown(&self) {
        if self.handle != 0 {
            unsafe {
                let _ = SetEvent(self.handle as *mut c_void);
            }
        }
    }
}

impl Drop for BringToFrontSignal {
    fn drop(&mut self) {
        if self.handle != 0 {
            unsafe {
                CloseHandle(self.handle as *mut c_void);
            }
            self.handle = 0;
        }
    }
}

/// Spawn the installed standalone launcher (`%LOCALAPPDATA%\ShittimChest\codex\codex-shittim-chest.exe --launch`)
/// as a detached process so the installer EXE can exit immediately and release its file lock.
pub fn spawn_installed_launcher(exe_path: &Path) -> Result<()> {
    allow_any_foreground_window();
    let mut cmd = Command::new(exe_path);
    cmd.arg("--launch")
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn()
        .with_context(|| format!("启动已安装的启动器失败：{}", exe_path.display()))?;
    Ok(())
}

pub struct SingleInstanceGuard {
    handle: *mut c_void,
    pub already_exists: bool,
}

impl SingleInstanceGuard {
    pub fn acquire() -> Result<Self> {
        let name_w = to_wide_nul(MUTEX_NAME);
        let handle = unsafe { CreateMutexW(std::ptr::null_mut(), 0, name_w.as_ptr()) };
        if handle.is_null() {
            return Err(anyhow!("CreateMutexW failed"));
        }
        let already_exists = unsafe { GetLastError() } == 183;
        Ok(Self {
            handle,
            already_exists,
        })
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

pub fn write_log(message: &str) {
    let root = state_root_dir();
    let _ = fs::create_dir_all(&root);
    let log_path = root.join("codex-launcher.log");
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path) {
        let _ = writeln!(f, "[{secs}] {message}");
    }
}

pub fn install_dir() -> PathBuf {
    state_root_dir().join("codex")
}

pub fn installed_exe_path() -> PathBuf {
    install_dir().join(INSTALLED_EXE_NAME)
}

pub fn install_meta_path() -> PathBuf {
    state_root_dir().join("codex-install.json")
}

pub fn normalize_win_path_key(path: &Path) -> String {
    let resolved = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let s = resolved.to_string_lossy();
    let stripped = s.strip_prefix(r"\\?\").unwrap_or(&s);
    stripped
        .trim_end_matches(['\\', '/'])
        .replace('/', "\\")
        .to_ascii_lowercase()
}

/// Returns true iff `exe_path` resides directly inside `target_install_dir`
/// (independent of the EXE filename so user renames never confuse install vs launch mode).
pub fn is_running_from_install_dir(exe_path: &Path, target_install_dir: &Path) -> bool {
    let Some(parent) = exe_path.parent() else {
        return false;
    };
    normalize_win_path_key(parent) == normalize_win_path_key(target_install_dir)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreChatGptSpec {
    pub exe: String,
    pub install_exe: String,
    pub version: String,
    pub package_full_name: String,
    pub running: i64,
}

fn powershell_exe() -> PathBuf {
    let sys_root = env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    PathBuf::from(sys_root)
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe")
}

fn encode_ps_utf16le(script: &str) -> String {
    let bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|u| u.to_le_bytes())
        .collect();
    STANDARD.encode(bytes)
}

pub fn locate_store_chatgpt() -> Result<StoreChatGptSpec> {
    let suffix = STORE_PACKAGE_FAMILY.split('_').next_back().unwrap_or("");
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:PSModulePath = "$PSHOME\Modules;" + $env:PSModulePath
$alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\{STORE_PACKAGE_FAMILY}\chatgpt-desktop.exe'
$pkgFullName = $null
$pkgVersion = $null
$installExe = $null

try {{
    $pkg = Get-AppxPackage -Name '{STORE_PACKAGE_NAME}' | Select-Object -First 1
    if ($pkg) {{
        if ($pkg.SignatureKind -ne 'Store' -or $pkg.PackageFamilyName -ne '{STORE_PACKAGE_FAMILY}') {{
            throw 'unverified_package'
        }}
        $candidateExe = Join-Path $pkg.InstallLocation 'app\ChatGPT.exe'
        if (-not (Test-Path -LiteralPath $candidateExe)) {{ throw 'missing_executable' }}
        $pkgFullName = [string]$pkg.PackageFullName
        $pkgVersion = [string]$pkg.Version
        $installExe = $candidateExe
    }}
}} catch {{
    if ($_.Exception.Message -eq 'unverified_package' -or $_.Exception.Message -eq 'missing_executable') {{
        throw
    }}
    # Fallback when Get-AppxPackage throws UnauthorizedAccessException under restricted tokens:
    # verify the official Store execution alias & AppModel package metadata for exact PackageFamilyName.
    $regRoots = @(
        'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Appx\AppxAllUserStore\Applications'
    )
    foreach ($root in $regRoots) {{
        if (-not (Test-Path -LiteralPath $root)) {{ continue }}
        $match = Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue |
            Where-Object {{ $_.PSChildName -like '{STORE_PACKAGE_NAME}_*__{suffix}' }} |
            Sort-Object PSChildName -Descending |
            Select-Object -First 1
        if ($match) {{
            $pkgFullName = [string]$match.PSChildName
            if ($pkgFullName -match '^{STORE_PACKAGE_NAME}_([^_]+)_') {{ $pkgVersion = $Matches[1] }}
            $pkgRoot = (Get-ItemProperty -LiteralPath $match.PSPath -ErrorAction SilentlyContinue).PackageRootFolder
            if ($pkgRoot) {{
                $cand = Join-Path $pkgRoot 'app\ChatGPT.exe'
                if (Test-Path -LiteralPath $cand) {{ $installExe = $cand }}
            }}
            break
        }}
    }}
}}

if (-not $installExe -and -not (Test-Path -LiteralPath $alias)) {{
    throw 'not_installed'
}}
$launchExe = if (Test-Path -LiteralPath $alias) {{ $alias }} else {{ $installExe }}
if (-not $pkgFullName) {{ $pkgFullName = '{STORE_PACKAGE_FAMILY}' }}
if (-not $pkgVersion) {{ $pkgVersion = 'store' }}
if (-not $installExe) {{ $installExe = $launchExe }}
$running = @(
    Get-Process -Name ChatGPT -ErrorAction SilentlyContinue |
    Where-Object {{ $_.Path -like '*\WindowsApps\{STORE_PACKAGE_NAME}_*__{suffix}\app\ChatGPT.exe' }}
).Count
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[pscustomobject]@{{
    exe = $launchExe
    installExe = $installExe
    version = [string]$pkgVersion
    packageFullName = [string]$pkgFullName
    running = [int]$running
}} | ConvertTo-Json -Compress
"#
    );

    let encoded = encode_ps_utf16le(&script);
    let output = Command::new(powershell_exe())
        .args([
            "-NonInteractive",
            "-NoProfile",
            "-EncodedCommand",
            &encoded,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .context("invoke PowerShell to locate Microsoft Store ChatGPT")?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        write_log(&format!("locate_store_chatgpt failed: {}", stderr.trim()));
        return Err(anyhow!(
            "未检测到有效的微软商店版 ChatGPT / Codex 安装包。"
        ));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    serde_json::from_str::<StoreChatGptSpec>(trimmed)
        .with_context(|| format!("parse Store spec JSON: {trimmed}"))
}

pub fn desktop_dir() -> Result<PathBuf> {
    let encoded = encode_ps_utf16le(
        "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false);[Environment]::GetFolderPath('Desktop')",
    );
    let output = Command::new(powershell_exe())
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .context("resolve Windows Desktop folder")?;
    if !output.status.success() {
        return Err(anyhow!("无法获取 Windows 桌面目录。"));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(anyhow!("桌面目录为空。"));
    }
    Ok(PathBuf::from(trimmed))
}

pub fn create_desktop_shortcut(shortcut_path: &Path, target_exe: &Path) -> Result<()> {
    let ps = r#"
$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($env:SC_LNK)
$s.TargetPath = $env:SC_EXE
$s.Arguments = '--launch'
$s.WorkingDirectory = $env:SC_CWD
$s.IconLocation = $env:SC_EXE + ',0'
$s.Description = 'Shittim Chest Theme Launcher for ChatGPT / Codex Desktop (Zero-Patch)'
$s.Save()
"#;
    let encoded = encode_ps_utf16le(ps);
    let cwd = target_exe
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_string_lossy()
        .into_owned();
    let status = Command::new(powershell_exe())
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .env("SC_LNK", shortcut_path)
        .env("SC_EXE", target_exe)
        .env("SC_CWD", cwd)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .context("create Desktop shortcut")?;
    if !status.success() {
        return Err(anyhow!("创建桌面快捷方式失败。"));
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallMeta {
    pub version: String,
    pub mode: String,
    pub shortcut: String,
    pub exe: String,
    pub verified_package: String,
}

pub fn install_self() -> Result<InstallMeta> {
    let spec = locate_store_chatgpt()?;
    let current = env::current_exe().context("resolve current executable path")?;
    let target_dir = install_dir();
    fs::create_dir_all(&target_dir)
        .with_context(|| format!("create install dir {}", target_dir.display()))?;
    let target_exe = installed_exe_path();

    if normalize_win_path_key(&current) != normalize_win_path_key(&target_exe) {
        if let Err(err) = fs::copy(&current, &target_exe) {
            // If an older copy is running or locked, surface a clear actionable message.
            return Err(anyhow!(
                "无法更新已安装的启动器文件（{}）：{}\n请先退出正在运行的什亭之匣 / ChatGPT 后重试。",
                target_exe.display(),
                err
            ));
        }
    }

    let desktop = desktop_dir()?;
    let shortcut_path = desktop.join(SHORTCUT_FILENAME);
    create_desktop_shortcut(&shortcut_path, &target_exe)?;

    let meta = InstallMeta {
        version: ADAPTER_VERSION.to_string(),
        mode: "standalone-rust".to_string(),
        shortcut: shortcut_path.to_string_lossy().into_owned(),
        exe: target_exe.to_string_lossy().into_owned(),
        verified_package: spec.package_full_name,
    };
    let meta_path = install_meta_path();
    let mut encoded = serde_json::to_string_pretty(&meta)?;
    encoded.push('\n');
    fs::write(&meta_path, encoded.as_bytes())
        .with_context(|| format!("write install metadata {}", meta_path.display()))?;

    Ok(meta)
}

pub fn uninstall_self(purge_config: bool) -> Result<Vec<String>> {
    let mut notes = Vec::new();
    let meta_path = install_meta_path();
    let mut candidates = Vec::new();
    if let Ok(raw) = fs::read_to_string(&meta_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(sc) = val.get("shortcut").and_then(|v| v.as_str()) {
                candidates.push(PathBuf::from(sc));
            }
        }
    }
    if let Ok(desk) = desktop_dir() {
        candidates.push(desk.join(SHORTCUT_FILENAME));
    }

    let mut seen = std::collections::HashSet::new();
    for path in candidates {
        let key = normalize_win_path_key(&path);
        if !seen.insert(key) {
            continue;
        }
        if path.is_file() {
            if fs::remove_file(&path).is_ok() {
                notes.push(format!("已删除快捷方式：{}", path.display()));
            }
        }
    }

    if meta_path.is_file() {
        let _ = fs::remove_file(&meta_path);
        notes.push(format!("已删除安装元数据：{}", meta_path.display()));
    }

    let current = env::current_exe().ok();
    let installed_exe = installed_exe_path();
    let is_self_installed = current
        .as_ref()
        .map(|c| normalize_win_path_key(c) == normalize_win_path_key(&installed_exe))
        .unwrap_or(false);
    if installed_exe.is_file() && !is_self_installed {
        if fs::remove_file(&installed_exe).is_ok() {
            notes.push(format!("已删除安装程序：{}", installed_exe.display()));
        }
        let _ = fs::remove_dir(install_dir());
    } else if is_self_installed {
        notes.push(format!(
            "当前正从安装目录运行，如需彻底删除可执行文件请关闭后手动删除：{}",
            installed_exe.display()
        ));
    }

    let cfg_path = default_config_path();
    if purge_config {
        if cfg_path.is_file() {
            let _ = fs::remove_file(&cfg_path);
            notes.push(format!("已清除用户配置：{}", cfg_path.display()));
        }
    } else {
        notes.push(format!("已保留用户配置：{}", cfg_path.display()));
    }

    Ok(notes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_dir_detection_is_filename_agnostic() {
        let target = PathBuf::from(r"C:\Users\Demo\AppData\Local\ShittimChest\codex");
        // Renamed EXE inside download folder -> install mode (false)
        assert!(!is_running_from_install_dir(
            Path::new(r"C:\Users\Demo\Downloads\我的什亭之匣.exe"),
            &target
        ));
        // Renamed EXE inside install directory -> launch mode (true)
        assert!(is_running_from_install_dir(
            Path::new(r"C:\Users\Demo\AppData\Local\ShittimChest\codex\custom-name.exe"),
            &target
        ));
        // Case-insensitive match on Windows
        assert!(is_running_from_install_dir(
            Path::new(r"c:\users\demo\appdata\local\shittimchest\codex\CODEX-SHITTIM-CHEST.EXE"),
            &target
        ));
    }

    #[test]
    fn bring_to_front_named_event_roundtrip() {
        let name = format!(r"Local\ShittimChestCodexTestEvt{}", std::process::id());
        let sig = BringToFrontSignal::create(&name).unwrap();
        assert!(!BringToFrontSignal::wait_handle(sig.raw_handle(), 0));
        sig.trigger_shutdown();
        assert!(BringToFrontSignal::wait_handle(sig.raw_handle(), 100));
        // Auto-reset clears state immediately after wait succeeds
        assert!(!BringToFrontSignal::wait_handle(sig.raw_handle(), 0));
    }
}
