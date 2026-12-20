//! Pruebas de contrato: la implementación en Rust debe reproducir exactamente los vectores dorados
//! generados desde la implementación JS de referencia (`node scripts/generateContractVectors.js`).

use serde_json::Value;
use std::path::PathBuf;
use yujin_core::economy::{level_up_coin_reward, voice_coin_reward, xp_to_next, LevelUpConfig};
use yujin_core::ABI_VERSION;

fn contracts_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../contracts")
}

fn read(relative: &str) -> Value {
    let path = contracts_dir().join(relative);
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("no se pudo leer {}: {e}", path.display()));
    serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("JSON inválido en {}: {e}", path.display()))
}

/// `null` en los vectores significa NaN (valor no finito).
fn number_or_nan(value: &Value) -> f64 {
    if value.is_null() {
        f64::NAN
    } else {
        value.as_f64().expect("número esperado")
    }
}

#[test]
fn abi_coincide_con_el_contrato() {
    let abi = read("abi.json");
    assert_eq!(abi["abi"].as_u64(), Some(u64::from(ABI_VERSION)));
}

#[test]
fn curva_de_xp_tabla_completa() {
    let vectors = read("vectors/xp-curve.json");
    let from = vectors["table"]["fromLevel"].as_u64().unwrap();
    let values = vectors["table"]["values"].as_array().unwrap();
    assert!(
        values.len() >= 2001,
        "la tabla debe cubrir los niveles 0..2000"
    );
    for (i, expected) in values.iter().enumerate() {
        let level = (from + i as u64) as u32;
        assert_eq!(
            xp_to_next(level),
            expected.as_f64().unwrap(),
            "nivel {level}"
        );
    }
}

#[test]
fn curva_de_xp_muestras_grandes() {
    let vectors = read("vectors/xp-curve.json");
    for sample in vectors["samples"].as_array().unwrap() {
        let level = sample["level"].as_u64().unwrap() as u32;
        assert_eq!(
            xp_to_next(level),
            sample["expected"].as_f64().unwrap(),
            "nivel {level}"
        );
    }
}

#[test]
fn monedas_por_subir_de_nivel() {
    let vectors = read("vectors/level-up-coins.json");
    let cases = vectors["cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        let cfg = LevelUpConfig {
            base: case["config"]["base"].as_i64().unwrap(),
            per_level: case["config"]["perLevel"].as_i64().unwrap(),
            max: case["config"]["max"].as_i64().unwrap(),
        };
        let new_level = case["newLevel"].as_i64().unwrap();
        let gained = case["levelsGained"].as_u64().unwrap() as u32;
        assert_eq!(
            level_up_coin_reward(new_level, gained, cfg),
            case["expected"].as_i64().unwrap(),
            "caso {case}"
        );
    }
}

#[test]
fn monedas_por_voz() {
    let vectors = read("vectors/voice-coins.json");
    let cases = vectors["cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        let got = voice_coin_reward(
            case["elapsedSec"].as_f64().unwrap(),
            number_or_nan(&case["activityMult"]),
            number_or_nan(&case["voiceCoinsPerMinute"]),
        );
        assert_eq!(got, case["expected"].as_i64().unwrap(), "caso {case}");
    }
}

#[test]
fn voz_ignora_entradas_no_finitas_como_js() {
    // JS: Number(NaN) || 0 → 0 minutos, así que nunca se pagan monedas.
    assert_eq!(voice_coin_reward(f64::NAN, 1.0, 3.0), 0);
    // Multiplicador no finito → valor por defecto (1); por minuto no finito → 3.
    assert_eq!(voice_coin_reward(600.0, f64::NAN, f64::NAN), 30);
}
