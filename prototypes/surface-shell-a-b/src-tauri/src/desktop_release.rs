// Build configuration selects delivery; lesson/profile preferences cannot change it.
use serde_json::Value;

pub const LESSON_CHAT_LIVE_PORT: u16 = 49325;

#[derive(Clone, Debug)]
pub struct DesktopRelease {
    pub channel: &'static str,
    pub port: u16,
    pub(super) updates_enabled: bool,
}

impl DesktopRelease {
    pub fn official_public_mac(&self) -> bool {
        cfg!(all(target_os = "macos", target_arch = "aarch64"))
            && self.channel == "public" && self.port == 49318 && self.updates_enabled
    }

    pub fn development_mac(&self) -> bool {
        cfg!(all(target_os = "macos", target_arch = "aarch64"))
            && self.channel == "development" && self.port == 49326 && !self.updates_enabled
    }

    pub fn supports_teacher_chat(&self) -> bool {
        (self.channel == "colleagues" && self.port == 49317)
            || self.official_public_mac() || self.development_mac()
    }

    pub fn from_config(config: &tauri::Config) -> Result<Self, String> {
        let distribution: Value = serde_json::from_str(include_str!("../../distribution.json")).unwrap();
        Self::validate(distribution["profile"].as_str().unwrap_or(""), &serde_json::to_value(config).map_err(|e| e.to_string())?)
    }

    pub fn lesson_chat_start_mode(&mut self, chatgpt: bool) {
        if self.channel == "qa-lesson-chat" && chatgpt {
            self.port = LESSON_CHAT_LIVE_PORT;
        }
    }

    fn validate(profile: &str, config: &Value) -> Result<Self, String> {
        let release = Self::select_delivery(profile, config)?;
        let capabilities = &config["app"]["security"]["capabilities"];
        let default: Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        if default["permissions"].as_array().unwrap().iter().any(|entry| entry == "allow-open-feedback-email") {
            return Err("Room cannot open feedback".into());
        }
        let ai_override = matches!(release.channel, "colleagues" | "development");
        let requires_override = release.channel.starts_with("qa")
            || (profile == "public" && (ai_override || cfg!(windows)));
        if !requires_override && (capabilities.is_null() || capabilities == &serde_json::json!([])) {
            let ai: Value = serde_json::from_str(include_str!("../capabilities/teacher-ai.json")).unwrap();
            Self::validate_ai_capability(&ai, 49318)?;
            let feedback: Value = serde_json::from_str(include_str!("../capabilities/teacher-feedback.json")).unwrap();
            Self::validate_feedback(&feedback, &serde_json::json!(["http://127.0.0.1:49318/*", "http://127.0.0.1:5173/*"]))?;
            return Ok(release);
        }
        let origin = format!("http://127.0.0.1:{}/*", release.port);
        let mut origins = vec![origin];
        if release.channel == "qa-lesson-chat" {
            origins.push(format!("http://127.0.0.1:{LESSON_CHAT_LIVE_PORT}/*"));
        }
        if capabilities.as_array().map(Vec::len) != Some(if ai_override { 3 } else { 2 })
            || capabilities[0]["remote"]["urls"] != serde_json::json!(origins)
        {
            return Err("Desktop capability does not match its channel origin".into());
        }
        Self::validate_capability(&capabilities[0], &default)?;
        Self::validate_feedback(&capabilities[if ai_override { 2 } else { 1 }], &capabilities[0]["remote"]["urls"])?;
        if ai_override { Self::validate_ai_capability(&capabilities[1], release.port)?; }
        Ok(release)
    }

    fn validate_feedback(cap: &Value, urls: &Value) -> Result<(), String> {
        if cap["windows"] != serde_json::json!(["main"]) || cap["local"] != false
            || cap["remote"]["urls"] != *urls || !cap["platforms"].is_null()
            || cap["permissions"] != serde_json::json!(["allow-open-feedback-email"])
            || cap.get("webviews").is_some_and(|v| v != &serde_json::json!([])) {
            return Err("Invalid teacher feedback capability or origin".into());
        }
        Ok(())
    }

    fn validate_ai_capability(cap: &Value, port: u16) -> Result<(), String> {
        let permissions = serde_json::json!(["allow-manage-ai-connection", "allow-save-chat-audio", "allow-capture-teacher-canvas"]);
        if cap["windows"] != serde_json::json!(["main"]) || cap["local"] != false
            || cap["remote"]["urls"] != serde_json::json!([format!("http://127.0.0.1:{port}/*")])
            || cap["platforms"] != serde_json::json!(["macOS"])
            || cap["permissions"] != permissions
            || cap.get("webviews").is_some_and(|v| v != &serde_json::json!([])) {
            return Err("Invalid teacher Mac capability".into());
        }
        Ok(())
    }

    fn validate_capability(capability: &Value, default: &Value) -> Result<(), String> {
        fn exact_entries(actual: &Value, expected: &[Value]) -> bool {
            actual.as_array().is_some_and(|entries| {
                entries.len() == expected.len() && expected.iter().all(|entry| entries.contains(entry))
            })
        }

        if !exact_entries(&capability["windows"], default["windows"].as_array().unwrap()) {
            return Err("Desktop capability does not match the main and Room Canvas windows".into());
        }
        if capability.get("webviews").is_some_and(|labels| labels != &serde_json::json!([])) {
            return Err("Desktop capability must not grant access by webview label".into());
        }
        if capability.get("local").is_some_and(|local| local != true) {
            return Err("Desktop capability must allow the local app".into());
        }
        if !capability["platforms"].is_null() {
            return Err("Desktop capability must apply on its target platform".into());
        }

        // Windows omits display selection and transition in both regular and QA builds.
        let mut permissions = default["permissions"].as_array().unwrap().clone();
        if cfg!(windows) {
            permissions.retain(|entry| {
                !matches!(entry.as_str(), Some("allow-restore-pan-cursor" | "allow-room-display-inventory" | "allow-room-display-transition" | "allow-share-lesson-package" | "allow-archive-backup" | "allow-manage-archives"))
            });
        }
        if !exact_entries(&capability["permissions"], &permissions) {
            return Err("Desktop capability permissions do not match its channel".into());
        }
        Ok(())
    }

    fn select_delivery(profile: &str, config: &Value) -> Result<Self, String> {
        let catalog: Value = serde_json::from_str(include_str!("../../distribution/desktop-channels.json")).unwrap();
        let colleagues = profile == "public" && config["identifier"] == catalog["personal"]["identifier"];
        let personal = &config["plugins"]["tafelraum-personal"];
        let updater = &config["plugins"]["updater"];
        if !personal.is_null() && (!colleagues || !cfg!(target_os = "macos")
            || personal != &serde_json::json!({"updates":false}) || !updater.is_null())
        {
            return Err("Invalid personal desktop configuration".into());
        }
        if config["identifier"] == "app.jujies.tafelraum.public.development" {
            if !cfg!(all(target_os = "macos", target_arch = "aarch64")) || profile != "public"
                || config["plugins"] != serde_json::json!({"tafelraum-development":{"platform":"macos","port":49326}})
                || config["productName"] != "Tafelraum Development"
                || config["mainBinaryName"] != "Tafelraum-Development"
                || config["bundle"]["active"] != true || config["bundle"]["createUpdaterArtifacts"] != false {
                return Err("Invalid isolated Mac development configuration".into());
            }
            return Ok(Self {channel:"development",port:49326,updates_enabled:false});
        }
        if !config["plugins"]["tafelraum-development"].is_null() {
            return Err("Development metadata requires development identity".into());
        }
        if config["identifier"] == "app.jujies.tafelraum.public.qa.windows.update" {
            let disposable_key = updater["pubkey"].as_str().map(|key| key.len() > 100
                && catalog.as_object().unwrap().values().all(|lane| lane["publicKey"] != key)).unwrap_or(false);
            if !cfg!(windows) || profile != "public"
                || config["plugins"]["tafelraum-qa"] != serde_json::json!({"platform":"windows","port":49321,"package":"nsis","update":"loopback"})
                || updater["endpoints"] != serde_json::json!(["http://127.0.0.1:49322/latest.json"])
                || updater["dangerousInsecureTransportProtocol"] != true
                || updater["windows"]["installMode"] != "passive" || !disposable_key
                || config["bundle"]["active"] != true
                || config["mainBinaryName"] != "Tafelraum-Update-QA" {
                return Err("Invalid isolated Windows update QA configuration".into());
            }
            return Ok(Self {channel:"qa-update",port:49321,updates_enabled:true});
        }
        if config["identifier"] == "app.jujies.tafelraum.qa.lessonchat" {
            if !cfg!(target_os = "macos") || profile != "public"
                || config["plugins"]["tafelraum-qa"] != serde_json::json!({"platform":"macos","port":49324,"chatgptPort":LESSON_CHAT_LIVE_PORT,"experiment":"lesson-chat"})
                || !config["plugins"]["updater"].is_null()
                || config["bundle"]["active"] != true
                || config["mainBinaryName"] != "Tafelraum-Stundenchat-Test" {
                return Err("Invalid isolated lesson chat configuration".into());
            }
            return Ok(Self {channel:"qa-lesson-chat",port:49324,updates_enabled:false});
        }
        if config["identifier"] == "app.jujies.tafelraum.public.qa.macos" {
            if !cfg!(target_os = "macos") || profile != "public"
                || config["plugins"]["tafelraum-qa"] != serde_json::json!({"platform":"macos","port":49321})
                || !config["plugins"]["updater"].is_null() {
                return Err("Invalid isolated Mac QA configuration".into());
            }
            return Ok(Self {channel:"qa-macos",port:49321,updates_enabled:false});
        }
        if config["identifier"] == "app.jujies.tafelraum.public.qa.windows.installer" {
            // Tauri omits NSIS/targets from its generated context. Enforce those
            // bundler-only fields in desktop-release-config.mjs before staging.
            if !cfg!(target_os = "windows") || profile != "public"
                || config["plugins"]["tafelraum-qa"] != serde_json::json!({"platform":"windows","port":49320,"package":"nsis"})
                || !config["plugins"]["updater"].is_null()
                || config["bundle"]["createUpdaterArtifacts"] != false
                || config["bundle"]["active"] != true
                || config["mainBinaryName"] != "Tafelraum-Installer-QA" {
                return Err("Invalid isolated Windows installer QA configuration".into());
            }
            return Ok(Self {channel:"qa-installer", port:49320, updates_enabled:false});
        }
        if config["identifier"] == "app.jujies.tafelraum.public.qa.windows" {
            if !cfg!(target_os = "windows") || profile != "public"
                || config["plugins"]["tafelraum-qa"] != serde_json::json!({"platform":"windows","port":49319})
                || !config["plugins"]["updater"].is_null()
                || config["bundle"]["createUpdaterArtifacts"] != false
                || config["bundle"]["active"] != false {
                return Err("Invalid isolated Windows QA configuration".into());
            }
            return Ok(Self {channel:"qa", port:49319, updates_enabled:false});
        }
        if !config["plugins"]["tafelraum-qa"].is_null() { return Err("QA metadata requires QA identity".into()); }
        // Packaging fields such as updater artifacts are validated before staging.
        if colleagues && (!cfg!(target_os = "macos") || config["productName"] != "Tafelraum"
            || config["bundle"]["active"] != true || (personal.is_null() && updater.is_null()))
        {
            return Err("Invalid colleagues desktop configuration".into());
        }
        let lane = if colleagues { &catalog["personal"] } else { &catalog[profile] };
        if lane.is_null() || config["identifier"] != lane["identifier"] {
            return Err("App identity does not match its source edition".into());
        }
        let channel = if !personal.is_null() {
            "colleagues"
        } else if updater.is_null() {
            "manual"
        } else {
            if updater["endpoints"] != serde_json::json!([lane["endpoint"]]) || updater["pubkey"] != lane["publicKey"] {
                return Err("Updater address or signing key belongs to another channel".into());
            }
            match lane["channel"].as_str() {
                Some("public") => "public",
                Some("colleagues") => "colleagues",
                _ => return Err("Unknown desktop update channel".into()),
            }
        };
        Ok(Self {
            channel,
            port: lane["port"].as_u64().ok_or("Missing desktop port")? as u16,
            updates_enabled: !updater.is_null(),
        })
    }

    pub fn updates_enabled(&self) -> bool { self.updates_enabled }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "macos")]
    #[test]
    fn mac_qa_runtime_is_separate_and_cannot_enable_updates() {
        let config: tauri::Config = serde_json::from_str(include_str!("../tauri.macos-qa.conf.json")).unwrap();
        let runtime = serde_json::to_value(config).unwrap();
        let release=DesktopRelease::validate("public",&runtime).unwrap();
        assert_eq!(release.port,49321);
        assert!(!release.updates_enabled());
        assert!(DesktopRelease::validate("personal",&runtime).is_err());
        let mut bad=runtime.clone();bad["plugins"]["updater"]=serde_json::json!({});
        assert!(DesktopRelease::validate("public",&bad).is_err());
        let mut bad=runtime.clone();bad["plugins"]["tafelraum-qa"]["port"]=serde_json::json!(49318);
        assert!(DesktopRelease::validate("public",&bad).is_err());
    }
    #[test]
    fn colleagues_override_preserves_the_existing_mac_lane_only() {
        let config: tauri::Config = serde_json::from_str(include_str!("../tauri.colleagues-release.conf.json")).unwrap();
        let runtime = serde_json::to_value(config).unwrap();
        let result = DesktopRelease::validate("public", &runtime);
        if !cfg!(target_os = "macos") {
            assert!(result.is_err());
            return;
        }
        let release = result.unwrap();
        assert_eq!((release.channel, release.port), ("colleagues", 49317));
        assert!(release.updates_enabled());
        let lanes: Value = serde_json::from_str(include_str!("../../distribution/desktop-channels.json")).unwrap();
        for (field, value) in [
            ("/identifier", lanes["public"]["identifier"].clone()),
            ("/productName", serde_json::json!("Tafelraum Public")),
            ("/plugins/updater", Value::Null),
            ("/plugins/updater/pubkey", lanes["public"]["publicKey"].clone()),
            ("/plugins/updater/endpoints", serde_json::json!([lanes["public"]["endpoint"]])),
            ("/app/security/capabilities", serde_json::json!([])),
            ("/app/security/capabilities/1/windows", serde_json::json!(["room-canvas"])),
            ("/app/security/capabilities/1/remote/urls", serde_json::json!(["http://127.0.0.1:49318/*"])),
            ("/app/security/capabilities/1/permissions", serde_json::json!(["core:default"])),
            ("/app/security/capabilities/0/remote/urls", serde_json::json!(["http://127.0.0.1:49318/*"])),
            ("/app/security/capabilities/0/remote/urls", serde_json::json!(["http://127.0.0.1:49321/*"])),
        ] {
            let mut bad = runtime.clone();
            *bad.pointer_mut(field).unwrap() = value;
            assert!(DesktopRelease::validate("public", &bad).is_err(), "{field}");
        }
        let mut bad = runtime.clone();
        bad["plugins"]["tafelraum-qa"] = serde_json::json!({"platform":"macos","port":49321});
        assert!(DesktopRelease::validate("public", &bad).is_err());
    }

    #[test]
    fn personal_override_disables_the_updater_without_switching_identity() {
        use serde_json::json;
        let official: tauri::Config = serde_json::from_str(include_str!("../tauri.colleagues-release.conf.json")).unwrap();
        let official = serde_json::to_value(official).unwrap();
        let mut personal = official.clone();
        personal["plugins"]["updater"] = Value::Null;
        personal["plugins"]["tafelraum-personal"] = json!({"updates":false});
        let result = DesktopRelease::validate("public", &personal);
        if cfg!(target_os = "macos") {
            let release = result.unwrap();
            assert_eq!((release.channel, release.port), ("colleagues", 49317));
            assert!(!release.updates_enabled());
        } else {
            assert!(result.is_err());
        }
        assert!(DesktopRelease::validate("personal", &personal).is_err());
        for (field, value) in [
            ("/plugins/updater", official["plugins"]["updater"].clone()),
            ("/plugins/tafelraum-personal", Value::Null),
            ("/plugins/tafelraum-personal", json!({"updates":true})),
            ("/app/security/capabilities/1/windows", json!(["room-canvas"])),
            ("/identifier", json!("app.jujies.tafelraum.public")),
        ] {
            let mut mixed = personal.clone();
            *mixed.pointer_mut(field).unwrap() = value;
            assert!(DesktopRelease::validate("public", &mixed).is_err(), "{field}");
        }
    }

    #[test]
    fn native_channels_enforce_window_and_permission_contracts() {
        let cases = [
            ("development", include_str!("../tauri.macos-development.conf.json")),
            ("colleagues", include_str!("../tauri.colleagues-release.conf.json")),
            ("qa-macos", include_str!("../tauri.macos-qa.conf.json")),
            ("qa", include_str!("../tauri.windows-qa.conf.json")),
            ("qa-installer", include_str!("../tauri.windows-installer-qa.conf.json")),
            ("qa-update", include_str!("../tauri.windows-update-qa.conf.json")),
        ];
        for (channel, config) in cases {
            // The Windows QA patches contain null resource entries for Tauri to remove during merging.
            let config: Value = serde_json::from_str(config).unwrap();
            if channel.starts_with("qa") {
                let mut mixed = config.clone();
                mixed["plugins"]["tafelraum-personal"] = serde_json::json!({"updates":false});
                assert!(DesktopRelease::validate("public", &mixed).is_err(), "{channel}");
            }
            let supported = match channel {
                "development" => cfg!(all(target_os = "macos", target_arch = "aarch64")),
                "colleagues" | "qa-macos" => cfg!(target_os = "macos"),
                _ => cfg!(windows),
            };
            if !supported {
                assert!(DesktopRelease::validate("public", &config).is_err());
                continue;
            }
            assert_capability_contract(channel, &config);
        }

        let mut public: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let windows: Value = serde_json::from_str(include_str!("../tauri.windows.conf.json")).unwrap();
        if cfg!(windows) {
            assert!(DesktopRelease::validate("public", &public).is_err());
            public["app"]["security"]["capabilities"] = windows["app"]["security"]["capabilities"].clone();
        } else {
            assert_eq!(DesktopRelease::validate("public", &public).unwrap().channel, "manual");
            let mut capability: Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
            capability["remote"]["urls"] = serde_json::json!(["http://127.0.0.1:49318/*"]);
            let mut feedback: Value = serde_json::from_str(include_str!("../capabilities/teacher-feedback.json")).unwrap();
            feedback["remote"] = capability["remote"].clone();
            public["app"]["security"]["capabilities"] = serde_json::json!([capability, feedback]);
        }
        assert_capability_contract("manual", &public);
        let official: Value = serde_json::from_str(include_str!("../tauri.public-release.conf.json")).unwrap();
        public["plugins"] = official["plugins"].clone();
        assert_capability_contract("public", &public);
    }

    fn assert_capability_contract(channel: &str, config: &Value) {
        use serde_json::json;

        assert_eq!(DesktopRelease::validate("public", config).unwrap().channel, channel);
        let mut room_feedback = config.clone();
        let feedback = room_feedback["app"]["security"]["capabilities"].as_array_mut().unwrap().last_mut().unwrap();
        feedback["windows"] = json!(["main", "room-canvas"]);
        assert!(DesktopRelease::validate("public", &room_feedback).unwrap_err().contains("feedback"));
        let capability = "/app/security/capabilities/0";
        for (field, value, error) in [
            ("windows", json!(["elsewhere"]), "windows"),
            ("windows", json!(["main"]), "windows"),
            ("windows", json!(["main", "room-canvas", "*"]), "windows"),
            ("webviews", json!(["*"]), "webview"),
            ("local", json!(false), "local app"),
            ("platforms", json!([]), "target platform"),
            ("permissions", json!([]), "permissions"),
        ] {
            let mut bad = config.clone();
            bad.pointer_mut(capability).unwrap()[field] = value;
            let result = DesktopRelease::validate("public", &bad).unwrap_err();
            assert!(result.contains(error), "{channel}: {result}");
        }
        for extra in [false, true] {
            let mut bad = config.clone();
            let permissions = bad.pointer_mut(capability).unwrap()["permissions"].as_array_mut().unwrap();
            if extra {
                permissions.push(json!("core:window:allow-close"));
            } else {
                permissions.pop();
            }
            let result = DesktopRelease::validate("public", &bad).unwrap_err();
            assert!(result.contains("permissions"), "{channel}: {result}");
        }
    }

    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn generated_context_keeps_its_delivery_identity() {
        // generate_context deliberately drops bundler-only fields (NSIS, targets,
        // resources). Those are enforced by desktop-release-config.mjs before
        // staging. Exercise the real compiled context, not just JSON roundtrips.
        let context: tauri::Context<tauri::Wry> = tauri::generate_context!(test = true);
        let release = DesktopRelease::from_config(context.config()).unwrap();
        let selected: Value = serde_json::from_str(option_env!("TAURI_CONFIG").unwrap_or("{}")).unwrap();
        if let Some(identifier) = selected["identifier"].as_str() {
            assert_eq!(context.config().identifier, identifier);
        }
        if context.config().identifier == "app.jujies.tafelraum" {
            assert_eq!((release.channel, release.port), ("colleagues", 49317));
            assert_eq!(release.updates_enabled(), selected["plugins"]["tafelraum-personal"].is_null());
        }
        if context.config().identifier == "app.jujies.tafelraum.public.development" {
            assert!(release.development_mac());
            assert!(release.supports_teacher_chat());
            assert!(!release.official_public_mac());
            assert!(!release.updates_enabled());
        }
        if context.config().identifier == "app.jujies.tafelraum.qa.lessonchat" {
            assert_eq!((release.channel, release.port), ("qa-lesson-chat", 49324));
            assert!(!release.updates_enabled());
        }
        if context.config().identifier == "app.jujies.tafelraum.public.qa.macos" {
            assert_eq!((release.channel, release.port), ("qa-macos", 49321));
        }
        if context.config().identifier == "app.jujies.tafelraum.public.qa.windows.installer" {
            assert_eq!(release.port, 49320);
            assert_eq!(release.channel, "qa-installer");
            assert!(!release.updates_enabled());
        }
        if context.config().identifier == "app.jujies.tafelraum.public.qa.windows.update" {
            assert_eq!(release.port, 49321);
            assert_eq!(release.channel, "qa-update");
            assert!(release.updates_enabled());
        }
    }
    #[cfg(windows)]
    #[test]
    fn local_update_qa_refuses_remote_transport_and_production_keys() {
        let config: Value = serde_json::from_str(include_str!("../tauri.windows-update-qa.conf.json")).unwrap();
        assert_eq!(DesktopRelease::validate("public", &config).unwrap().channel, "qa-update");
        assert!(DesktopRelease::validate("personal", &config).is_err());
        for endpoint in ["http://localhost:49322/latest.json", "https://example.com/latest.json"] {
            let mut bad = config.clone();
            bad["plugins"]["updater"]["endpoints"] = serde_json::json!([endpoint]);
            assert!(DesktopRelease::validate("public", &bad).is_err());
        }
        let lanes: Value = serde_json::from_str(include_str!("../../distribution/desktop-channels.json")).unwrap();
        for lane in lanes.as_object().unwrap().values() {
            let mut bad = config.clone();
            bad["plugins"]["updater"]["pubkey"] = lane["publicKey"].clone();
            assert!(DesktopRelease::validate("public", &bad).is_err());
        }
    }
    #[cfg(windows)]
    #[test]
    fn installer_qa_has_its_own_identity_and_cannot_enable_updates() {
        let config: Value = serde_json::from_str(include_str!("../tauri.windows-installer-qa.conf.json")).unwrap();
        let release = DesktopRelease::validate("public", &config).unwrap();
        assert_eq!(release.port, 49320);
        assert!(!release.updates_enabled());
        assert!(DesktopRelease::validate("personal", &config).is_err());
        for field in ["active", "createUpdaterArtifacts"] {
            let mut bad = config.clone();
            bad["bundle"][field] = serde_json::json!(field != "active");
            assert!(DesktopRelease::validate("public", &bad).is_err());
        }
        let mut bad = config.clone();
        bad["plugins"]["updater"] = serde_json::json!({});
        assert!(DesktopRelease::validate("public", &bad).is_err());
        let mut bad = config.clone();
        bad["plugins"]["tafelraum-qa"]["port"] = serde_json::json!(49319);
        assert!(DesktopRelease::validate("public", &bad).is_err());
    }
    #[cfg(target_os = "windows")]
    #[test]
    fn windows_qa_refuses_updates_and_official_identity() {
        let qa: Value = serde_json::from_str(include_str!("../tauri.windows-qa.conf.json")).unwrap();
        let release=DesktopRelease::validate("public", &qa).unwrap();
        assert_eq!(release.port,49319);
        assert!(!release.updates_enabled());
        assert!(DesktopRelease::validate("personal", &qa).is_err());
        let mut bad=qa.clone();bad["plugins"]["updater"]=serde_json::json!({});
        assert!(DesktopRelease::validate("public", &bad).is_err());
        let mut bad=qa.clone();bad["identifier"]=serde_json::json!("app.jujies.tafelraum.public");
        assert!(DesktopRelease::validate("public", &bad).is_err());
        let mut bad=qa.clone();bad["plugins"]["tafelraum-qa"]["port"]=serde_json::json!(49318);
        assert!(DesktopRelease::validate("public", &bad).is_err());
    }
    #[test]
    fn official_channels_are_bound_to_profile_identity_address_and_key() {
        let lanes: Value = serde_json::from_str(include_str!("../../distribution/desktop-channels.json")).unwrap();
        for profile in ["personal", "public"] {
            let lane = &lanes[profile];
            let mut config = serde_json::json!({"identifier":lane["identifier"]});
            if cfg!(windows) && profile == "public" {
                let windows: Value = serde_json::from_str(include_str!("../tauri.windows.conf.json")).unwrap();
                config["app"] = windows["app"].clone();
            }
            assert_eq!(DesktopRelease::validate(profile, &config).unwrap().channel, "manual");
            config["plugins"] = serde_json::json!({"updater":{"endpoints":[lane["endpoint"]],"pubkey":lane["publicKey"]}});
            assert_eq!(DesktopRelease::validate(profile, &config).unwrap().channel, lane["channel"].as_str().unwrap());
            let other = if profile == "public" { "personal" } else { "public" };
            assert!(DesktopRelease::validate(other, &config).is_err());
            config["plugins"]["updater"]["pubkey"] = serde_json::json!(lanes[other]["publicKey"]);
            assert!(DesktopRelease::validate(profile, &config).is_err());
            config["plugins"]["updater"]["pubkey"] = lane["publicKey"].clone();
            config["plugins"]["updater"]["endpoints"] = serde_json::json!([lanes[other]["endpoint"]]);
            assert!(DesktopRelease::validate(profile, &config).is_err());
        }
        assert_ne!(lanes["personal"]["port"], lanes["public"]["port"]);
        assert_ne!(lanes["personal"]["publicKey"], lanes["public"]["publicKey"]);
    }
}
