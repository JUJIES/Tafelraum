// The same label is shown in About and used by the native feedback command.
// Only include the product version, never a hostname or device identifier.
pub fn operating_system() -> &'static str {
    static LABEL: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    LABEL.get_or_init(platform_label)
}

#[cfg(target_os = "macos")]
fn platform_label() -> String {
    let v = objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersion();
    let mut label = format!("macOS {}.{}", v.majorVersion, v.minorVersion);
    if v.patchVersion != 0 {
        label.push_str(&format!(".{}", v.patchVersion));
    }
    label
}

#[cfg(windows)]
fn platform_label() -> String {
    use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
    let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
    else {
        return "Windows".into();
    };
    let build = key
        .get_value::<String, _>("CurrentBuildNumber")
        .ok()
        .and_then(|v| v.parse().ok());
    windows_label(build, key.get_value("UBR").ok())
}

#[cfg(any(windows, test))]
fn windows_label(build: Option<u32>, revision: Option<u32>) -> String {
    let Some(build) = build else {
        return "Windows".into();
    };
    let mut label = format!("Windows Build {build}");
    if let Some(revision) = revision {
        label.push_str(&format!(".{revision}"));
    }
    label
}

#[cfg(target_os = "linux")]
fn platform_label() -> String {
    let release = std::fs::read_to_string("/etc/os-release")
        .or_else(|_| std::fs::read_to_string("/usr/lib/os-release"))
        .unwrap_or_default();
    release
        .lines()
        .find_map(|line| line.strip_prefix("PRETTY_NAME="))
        .map(|name| name.trim_matches('"'))
        .filter(|name| !name.is_empty() && name.len() <= 80 && !name.contains(char::is_control))
        .unwrap_or("Linux")
        .to_owned()
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn platform_label() -> String {
    std::env::consts::OS.to_owned()
}

#[cfg(test)]
mod tests {
    #[test]
    fn windows_version_retains_the_update_revision() {
        assert_eq!(
            super::windows_label(Some(26100), Some(1234)),
            "Windows Build 26100.1234"
        );
        assert_eq!(super::windows_label(None, None), "Windows");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn matches_system_product_version() {
        let version = std::process::Command::new("/usr/bin/sw_vers")
            .arg("-productVersion")
            .output()
            .unwrap();
        assert_eq!(
            super::operating_system(),
            format!(
                "macOS {}",
                String::from_utf8(version.stdout).unwrap().trim()
            )
        );
    }
}
