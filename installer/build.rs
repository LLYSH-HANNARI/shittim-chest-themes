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

fn embed_windows_icon(manifest_dir: &Path) {
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os != "windows" {
        return;
    }
    let ico_path = manifest_dir
        .join("..")
        .join("adapters")
        .join("codex")
        .join("assets")
        .join("shittim-codex.ico");
    println!("cargo:rerun-if-changed={}", ico_path.display());
    if !ico_path.is_file() {
        return;
    }
    let Some(rc_exe) = find_rc_exe() else {
        println!("cargo:warning=rc.exe not found; building ag-shittim-chest without embedded icon");
        return;
    };
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR missing"));
    let rc_path = out_dir.join("ag-shittim-chest.rc");
    let res_path = out_dir.join("ag-shittim-chest.res");
    let escaped_ico = ico_path
        .canonicalize()
        .unwrap_or(ico_path)
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .replace('\\', r"\\");
    let rc_content = format!(
        "1 ICON \"{}\"\n\
1 VERSIONINFO\n\
FILEVERSION 1,8,3,0\n\
PRODUCTVERSION 1,8,3,0\n\
BEGIN\n\
  BLOCK \"StringFileInfo\"\n\
  BEGIN\n\
    BLOCK \"040904B0\"\n\
    BEGIN\n\
      VALUE \"FileDescription\", \"Shittim Chest Installer & Updater for Antigravity\"\n\
      VALUE \"ProductName\", \"Shittim Chest for Antigravity\"\n\
      VALUE \"OriginalFilename\", \"ag-shittim-chest.exe\"\n\
      VALUE \"FileVersion\", \"1.8.3\"\n\
      VALUE \"ProductVersion\", \"1.8.3\"\n\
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
    if let Ok(s) = status {
        if s.success() && res_path.is_file() {
            println!(
                "cargo:rustc-link-arg-bin=ag-shittim-chest={}",
                res_path.display()
            );
        }
    }
}

fn main() {
    println!("cargo:rerun-if-changed=../adapters/antigravity/loader-shim.js");
    println!("cargo:rerun-if-changed=embedded/shittim-runtime.zip");

    let manifest_dir =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR missing"));
    let zip_path = env::var("SHITTIM_RUNTIME_ZIP")
        .map(PathBuf::from)
        .unwrap_or_else(|_| manifest_dir.join("embedded").join("shittim-runtime.zip"));

    if !zip_path.exists() {
        panic!(
            "Missing embedded runtime zip at {}. Please run `node scripts/package-runtime.mjs` first.",
            zip_path.display()
        );
    }

    println!(
        "cargo:rustc-env=SHITTIM_RUNTIME_ZIP_PATH={}",
        zip_path.display()
    );

    embed_windows_icon(&manifest_dir);
}
