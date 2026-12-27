use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn find_rc_exe() -> Option<PathBuf> {
    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            let candidate = dir.join("rc.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    let kits_bin = Path::new(r"C:\Program Files (x86)\Windows Kits\10\bin");
    if let Ok(entries) = fs::read_dir(kits_bin) {
        let mut versions: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.is_dir())
            .collect();
        versions.sort();
        for dir in versions.into_iter().rev() {
            for arch in ["x64", "arm64", "x86"] {
                let candidate = dir.join(arch).join("rc.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn main() {
    println!("cargo:rerun-if-changed=../assets/shittim-codex.ico");
    println!("cargo:rerun-if-changed=../client/theme.css");
    println!("cargo:rerun-if-changed=../client/boot-overlay.js");
    println!("cargo:rerun-if-changed=../client/theme-runtime.js");
    println!("cargo:rerun-if-changed=../../../core/fx/cursor-fx.runtime.js");

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os != "windows" {
        return;
    }

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let ico_path = manifest_dir.join("..").join("assets").join("shittim-codex.ico");
    if !ico_path.is_file() {
        println!("cargo:warning=shittim-codex.ico not found; building without embedded icon");
        return;
    }

    let Some(rc_exe) = find_rc_exe() else {
        println!("cargo:warning=rc.exe not found; building without embedded icon");
        return;
    };

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let rc_path = out_dir.join("shittim-codex.rc");
    let res_path = out_dir.join("shittim-codex.res");
    let escaped_ico = ico_path
        .canonicalize()
        .unwrap_or(ico_path)
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .replace('\\', r"\\");

    let rc_content = format!(
        "1 ICON \"{}\"\n\
1 VERSIONINFO\n\
FILEVERSION 0,1,0,0\n\
PRODUCTVERSION 0,1,0,0\n\
BEGIN\n\
  BLOCK \"StringFileInfo\"\n\
  BEGIN\n\
    BLOCK \"040904B0\"\n\
    BEGIN\n\
      VALUE \"FileDescription\", \"Shittim Chest Launcher for ChatGPT / Codex Desktop\"\n\
      VALUE \"ProductName\", \"Shittim Chest for Codex\"\n\
      VALUE \"OriginalFilename\", \"codex-shittim-chest.exe\"\n\
      VALUE \"FileVersion\", \"0.1.0\"\n\
      VALUE \"ProductVersion\", \"0.1.0\"\n\
    END\n\
  END\n\
  BLOCK \"VarFileInfo\"\n\
  BEGIN\n\
    VALUE \"Translation\", 0x0409, 1200\n\
  END\n\
END\n",
        escaped_ico
    );

    if fs::write(&rc_path, rc_content).is_err() {
        return;
    }

    let status = Command::new(rc_exe)
        .arg("/nologo")
        .arg("/fo")
        .arg(&res_path)
        .arg(&rc_path)
        .status();

    match status {
        Ok(s) if s.success() && res_path.is_file() => {
            println!("cargo:rustc-link-arg-bin=codex-shittim-chest={}", res_path.display());
        }
        other => {
            println!("cargo:warning=rc.exe failed ({other:?}); building without embedded icon");
        }
    }
}
