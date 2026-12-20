//! Enlace N-API de `yujin-core`. Capa delgada: no contiene lógica de negocio, solo convierte tipos.
//! Se carga desde Node (`src/native/index.js`) como un `.node`, igual que `@napi-rs/canvas`.

use napi_derive::napi;
use yujin_core::economy::{self, LevelUpConfig};

/// Versión del ABI nativo; el puente de Node la compara con la suya antes de usar el módulo.
#[napi]
pub fn abi_version() -> u32 {
    yujin_core::ABI_VERSION
}

/// Versión del crate, solo para diagnóstico.
#[napi]
pub fn core_version() -> String {
    yujin_core::CORE_VERSION.to_string()
}

/// XP para pasar del nivel `level` al siguiente (dominio: entero 0..1_000_000).
#[napi]
pub fn xp_to_next(level: u32) -> f64 {
    economy::xp_to_next(level)
}

/// Monedas por subir `levels_gained` niveles terminando en `new_level`, con la configuración ya resuelta.
#[napi]
pub fn level_up_coin_reward(
    new_level: i64,
    levels_gained: u32,
    base: i64,
    per_level: i64,
    max: i64,
) -> i64 {
    economy::level_up_coin_reward(
        new_level,
        levels_gained,
        LevelUpConfig {
            base,
            per_level,
            max,
        },
    )
}

/// Monedas por tiempo en voz. Un valor no finito (NaN) usa el valor por defecto, como en JS.
#[napi]
pub fn voice_coin_reward(elapsed_sec: f64, activity_mult: f64, voice_coins_per_minute: f64) -> i64 {
    economy::voice_coin_reward(elapsed_sec, activity_mult, voice_coins_per_minute)
}
