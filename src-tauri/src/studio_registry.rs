//! Lists the server definitions InterSystems Studio keeps in the Windows registry. Only runs
//! `reg query <key> /s` and returns the raw stdout; parsing happens in `src/utils/studioServers.ts`.

use serde::Serialize;

#[derive(Serialize)]
pub struct RegistryDump {
    pub key: String,
    pub output: String,
}

const KEYS: [&str; 3] = [
    r"HKLM\SOFTWARE\Intersystems\Cache\Servers",
    r"HKLM\SOFTWARE\WOW6432Node\Intersystems\Cache\Servers",
    r"HKCU\SOFTWARE\Intersystems\Cache\Servers",
];

#[cfg(windows)]
fn query(key: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(["query", key, "/s"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    // A missing key makes `reg` exit non-zero: that just means "nothing there".
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(not(windows))]
fn query(_key: &str) -> Option<String> {
    None
}

#[tauri::command]
pub async fn studio_list_registry_servers() -> Result<Vec<RegistryDump>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        KEYS.iter()
            .filter_map(|key| {
                query(key).map(|output| RegistryDump {
                    key: (*key).to_string(),
                    output,
                })
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}
