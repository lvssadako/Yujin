//! Matemáticas de economía. Portadas de `src/constants/levelCurve.js` y
//! `src/services/economy/levelEconomy.js`; ver `native/contracts/README.md` para el dominio exacto.

/// Valor por defecto de monedas de voz por minuto (`DEFAULT_VOICE_COINS_PER_MINUTE`).
pub const DEFAULT_VOICE_COINS_PER_MINUTE: f64 = 3.0;
/// Tope de monedas de voz por minuto (`MAX_VOICE_COINS_PER_MINUTE`).
pub const MAX_VOICE_COINS_PER_MINUTE: f64 = 20.0;

/// XP necesaria para pasar del nivel `level` al siguiente: `Math.round(200 * Math.pow(level + 1, 1.4))`.
///
/// `f64::round` redondea las mitades alejándose de cero y `Math.round` hacia +infinito; para los
/// valores positivos de esta curva ambos coinciden. Devuelve `f64` porque el resultado siempre es
/// un entero exactamente representable (el contrato limita el nivel a 1_000_000).
pub fn xp_to_next(level: u32) -> f64 {
    (200.0 * (f64::from(level) + 1.0).powf(1.4)).round()
}

/// Configuración ya resuelta de monedas por subir de nivel (`resolveLevelUpConfig` en JS).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LevelUpConfig {
    pub base: i64,
    pub per_level: i64,
    pub max: i64,
}

/// Monedas por UN nivel alcanzado: `min(max, base + perLevel * max(0, level))`.
pub fn coins_for_level(level: i64, cfg: LevelUpConfig) -> i64 {
    let level = level.max(0);
    let raw = cfg.base.saturating_add(cfg.per_level.saturating_mul(level));
    raw.min(cfg.max)
}

/// Total por subir `levels_gained` niveles de golpe; `new_level` es el nivel final.
pub fn level_up_coin_reward(new_level: i64, levels_gained: u32, cfg: LevelUpConfig) -> i64 {
    let mut total: i64 = 0;
    for i in 0..i64::from(levels_gained) {
        total = total.saturating_add(coins_for_level(new_level.saturating_sub(i), cfg));
    }
    total
}

/// Réplica de `clampNumber` de JS: un valor no finito (NaN o ±infinito) usa `fallback`.
fn clamp_number(value: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value.max(min).min(max)
    } else {
        fallback
    }
}

/// Monedas por tiempo en voz: `floor(minutos * porMinuto * multiplicador)`.
///
/// Los productos se evalúan de izquierda a derecha igual que en JS (`minutes * perMinute * mult`),
/// sin multiplicación-suma fusionada, para que el resultado sea idéntico bit a bit.
pub fn voice_coin_reward(elapsed_sec: f64, activity_mult: f64, voice_coins_per_minute: f64) -> i64 {
    let per_minute = clamp_number(
        voice_coins_per_minute,
        0.0,
        MAX_VOICE_COINS_PER_MINUTE,
        DEFAULT_VOICE_COINS_PER_MINUTE,
    );
    // JS: Math.max(0, Number(elapsedSec) || 0) / 60. NaN || 0 es 0; el contrato excluye infinitos.
    let elapsed = if elapsed_sec.is_nan() {
        0.0
    } else {
        elapsed_sec.max(0.0)
    };
    let minutes = elapsed / 60.0;
    let mult = clamp_number(activity_mult, 0.0, 1.0, 1.0);
    let coins = (minutes * per_minute * mult).floor();
    if coins.is_nan() || coins < 0.0 {
        return 0;
    }
    coins as i64
}
