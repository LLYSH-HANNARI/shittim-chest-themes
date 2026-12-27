use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::ser::{Serialize, SerializeMap, Serializer};
#[cfg(test)]
use std::collections::BTreeMap;

pub const THEME_CSS: &str = include_str!("../../client/theme.css");
pub const BOOT_OVERLAY_JS: &str = include_str!("../../client/boot-overlay.js");
pub const THEME_RUNTIME_JS: &str = include_str!("../../client/theme-runtime.js");
pub const CURSOR_FX_RUNTIME_JS: &str = include_str!("../../../../core/fx/cursor-fx.runtime.js");

const ASSET_ENTRIES: &[(&str, &str, &[u8])] = &[
    (
        "bgDay",
        "image/jpeg",
        include_bytes!("../../../../core/assets/BG_AronaRoom.jpg"),
    ),
    (
        "bgNight",
        "image/jpeg",
        include_bytes!("../../../../core/assets/BG_AronaRoom_Night.jpg"),
    ),
    (
        "schaleMark",
        "image/png",
        include_bytes!("../../../../core/assets/schale-mark.png"),
    ),
    (
        "avatarArona",
        "image/png",
        include_bytes!("../../../../core/assets/A.R.O.N.A-Arona-avatar.png"),
    ),
    (
        "avatarPlana",
        "image/png",
        include_bytes!("../../../../core/assets/A.R.O.N.A-Plana-avatar.png"),
    ),
    (
        "bootHalo",
        "image/png",
        include_bytes!("../../../../core/assets/arona-halo.png"),
    ),
    (
        "bootHeart",
        "image/png",
        include_bytes!("../../../../core/assets/arona-heart.png"),
    ),
    (
        "newSessionDay",
        "image/png",
        include_bytes!("../../../../core/assets/Emblem_BG_BattlePass_2.png"),
    ),
    (
        "newSessionNight",
        "image/png",
        include_bytes!("../../../../core/assets/Emblem_BG_BattlePass_1.png"),
    ),
    (
        "composerDoodles",
        "image/png",
        include_bytes!("../../../../core/assets/Image_Attend_Event20Days_1015.png"),
    ),
    (
        "catWink",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cat-wink.png"),
    ),
    (
        "catSmile",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cat-smile.png"),
    ),
    (
        "catHappy",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cat-happy.png"),
    ),
    (
        "catLove",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cat-love.png"),
    ),
    (
        "catSleep",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cat-sleep.png"),
    ),
    (
        "chickNotes",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-chick-notes.png"),
    ),
    (
        "cherryCone",
        "image/png",
        include_bytes!("../../../../core/assets/crayon-deco-cherry-cone.png"),
    ),
    (
        "small01",
        "image/png",
        include_bytes!("../../../../core/assets/Event_CgCollection_836_Deco_Small_01.png"),
    ),
    (
        "small02",
        "image/png",
        include_bytes!("../../../../core/assets/Event_CgCollection_836_Deco_Small_02.png"),
    ),
    (
        "small03",
        "image/png",
        include_bytes!("../../../../core/assets/Event_CgCollection_836_Deco_Small_03.png"),
    ),
    (
        "small04",
        "image/png",
        include_bytes!("../../../../core/assets/Event_CgCollection_836_Deco_Small_04.png"),
    ),
];

/// Streams all 21 embedded assets directly into a JSON object map (`key -> data:<mime>;base64,...`)
/// using a single reusable scratch buffer so we never retain a 2 MB `BTreeMap<String, String>` on the heap.
pub struct EmbeddedAssetsSerialize;

impl Serialize for EmbeddedAssetsSerialize {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        let mut map = serializer.serialize_map(Some(ASSET_ENTRIES.len()))?;
        let max_len = ASSET_ENTRIES
            .iter()
            .map(|(_, mime, bytes)| 13 + mime.len() + ((bytes.len() + 2) / 3) * 4)
            .max()
            .unwrap_or(0);
        let mut uri_buf = String::with_capacity(max_len);
        for (key, mime, bytes) in ASSET_ENTRIES {
            uri_buf.clear();
            uri_buf.push_str("data:");
            uri_buf.push_str(mime);
            uri_buf.push_str(";base64,");
            STANDARD.encode_string(bytes, &mut uri_buf);
            map.serialize_entry(*key, &uri_buf)?;
        }
        map.end()
    }
}

#[cfg(test)]
pub fn build_asset_data_uris() -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for (key, mime, bytes) in ASSET_ENTRIES {
        let mut uri = String::with_capacity(13 + mime.len() + ((bytes.len() + 2) / 3) * 4);
        uri.push_str("data:");
        uri.push_str(mime);
        uri.push_str(";base64,");
        STANDARD.encode_string(bytes, &mut uri);
        map.insert((*key).to_string(), uri);
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_assets_and_client_sources_are_complete() {
        let uris = build_asset_data_uris();
        assert_eq!(uris.len(), 21);
        assert!(uris.get("bgDay").unwrap().starts_with("data:image/jpeg;base64,"));
        assert!(uris.get("bootHalo").unwrap().starts_with("data:image/png;base64,"));
        assert!(THEME_CSS.contains("data-shittim-codex"));
        assert!(BOOT_OVERLAY_JS.contains("WE THIRST FOR IMAGININGS"));
        assert!(THEME_RUNTIME_JS.contains("syncOpacityVarsFast"));
        assert!(CURSOR_FX_RUNTIME_JS.contains("__shittimCursorFx"));

        let streamed = serde_json::to_value(EmbeddedAssetsSerialize).unwrap();
        let expected = serde_json::to_value(&uris).unwrap();
        assert_eq!(streamed, expected);
    }
}
