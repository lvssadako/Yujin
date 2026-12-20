// Puente entre Node y los módulos nativos del bot (Rust vía N-API y Go vía biblioteca C compartida).
//
// FASE 0 (andamiaje): ningún código de producción llama a este módulo todavía. Solo lo usan las
// pruebas de contrato y, más adelante, cada servicio migrado elegirá entre la versión nativa y la de JS
// mediante `createEconomy()` / `createPaymentTokens()`.
//
// Principios:
//   * Cargar es siempre opcional y NUNCA lanza: si falta el binario, la versión no coincide o
//     una dependencia no está instalada, la parte afectada queda en `null` y se usa la implementación JS.
//   * Los binarios solo se buscan en `native/dist` (salida de `pnpm native:build`); no hay variable de
//     entorno para apuntar a otra ruta, de modo que nadie puede hacer que el bot cargue código arbitrario.
//   * Los adaptadores `createEconomy()` / `createPaymentTokens()` tienen la MISMA firma que las
//     funciones de JS y solo llaman al binario con entradas dentro del dominio del contrato
//     (native/contracts/README.md); cualquier otra entrada va a la implementación JS de referencia.
//
// Estado global: `cached` guarda únicamente los manejadores ya cargados (una biblioteca nativa no puede
// descargarse en caliente, así que no tiene TTL). `resetNativeForTests()` lo reinicia para las pruebas.
const fs = require('node:fs');
const path = require('node:path');
const levelCurve = require('../constants/levelCurve');
const levelEconomy = require('../services/economy/levelEconomy');
const paymentToken = require('../services/payments/paymentToken');

/** Debe coincidir con native/contracts/abi.json y con las constantes de Rust y Go (hay pruebas que lo exigen). */
const ABI_VERSION = 1;
const MODES = Object.freeze(['off', 'auto', 'on']);
const DEFAULT_DIST_DIR = path.resolve(__dirname, '..', '..', 'native', 'dist');

// Dominio garantizado por el contrato. Fuera de él se usa siempre JS.
const DOMAIN = Object.freeze({
  xpLevelMax: 1_000_000,
  levelsGainedMax: 1_000_000,
  elapsedSecMax: 31_536_000,
  expiresAtMsMax: 9_999_999_999_999
});

// Códigos de error del ABI de Go (ver native/go/token.go).
const GO_ERR = Object.freeze({ invalidArgument: -1, secretTooShort: -2, bufferTooSmall: -3, internal: -9 });
const VERIFY_REASONS = Object.freeze(['ok', 'format', 'signature', 'expired']);
const SECRET_TOO_SHORT_MESSAGE = 'PAYMENT_LINK_SECRET must have at least 32 characters';
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function resolveMode(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === '') return { mode: 'off', problem: null };
  if (MODES.includes(value)) return { mode: value, problem: null };
  return { mode: 'off', problem: `YUJIN_NATIVE="${value}" no es válido (usa off, auto u on); se usa "off".` };
}

function rustFileName() {
  return 'yujin_node.node';
}

function goFileName(platform = process.platform) {
  if (platform === 'win32') return 'yujin_go.dll';
  if (platform === 'darwin') return 'libyujin_go.dylib';
  return 'libyujin_go.so';
}

function describeError(error) {
  return String(error?.message || error).split('\n')[0].slice(0, 300);
}

function loadRust({ distDir, load, problems }) {
  const file = path.join(distDir, rustFileName());
  if (!fs.existsSync(file)) {
    problems.push(`Módulo Rust no compilado (falta ${path.relative(process.cwd(), file) || file}); ejecuta "pnpm native:build".`);
    return null;
  }
  try {
    const mod = load(file);
    if (typeof mod?.abiVersion !== 'function' || mod.abiVersion() !== ABI_VERSION) {
      problems.push(`El módulo Rust tiene un ABI incompatible (esperado ${ABI_VERSION}); vuelve a compilar con "pnpm native:build".`);
      return null;
    }
    return mod;
  } catch (error) {
    problems.push(`No se pudo cargar el módulo Rust: ${describeError(error)}`);
    return null;
  }
}

function loadGo({ distDir, loadKoffi, problems }) {
  const file = path.join(distDir, goFileName());
  if (!fs.existsSync(file)) {
    problems.push(`Biblioteca Go no compilada (falta ${path.relative(process.cwd(), file) || file}); ejecuta "pnpm native:build".`);
    return null;
  }
  let koffi;
  try {
    koffi = loadKoffi();
  } catch (error) {
    problems.push(`koffi no está disponible, así que no se puede cargar la biblioteca Go: ${describeError(error)}`);
    return null;
  }
  try {
    const lib = koffi.load(file);
    const abiVersion = lib.func('int yujin_abi_version()');
    if (abiVersion() !== ABI_VERSION) {
      problems.push(`La biblioteca Go tiene un ABI incompatible (esperado ${ABI_VERSION}); vuelve a compilar con "pnpm native:build".`);
      return null;
    }
    const versionFn = lib.func('int yujin_core_version(_Out_ uint8_t *out, int capacity)');
    const createFn = lib.func('int yujin_payment_token_create(const char *secret, const char *orderId, int64_t expiresAtMs, _Out_ uint8_t *out, int capacity)');
    const verifyFn = lib.func('int yujin_payment_token_verify(const char *secret, const char *token, int64_t nowMs, _Out_ uint8_t *orderOut, int capacity)');
    return {
      abiVersion: () => abiVersion(),
      coreVersion() {
        const out = Buffer.alloc(64);
        const n = versionFn(out, out.length);
        return n >= 0 ? out.toString('utf8', 0, n) : 'desconocida';
      },
      /** Lanza el mismo Error que JS si el secreto es corto; `null` si el binario no puede resolverlo (usa JS). */
      createPaymentToken(secret, orderId, expiresAtMs) {
        const out = Buffer.alloc(Buffer.byteLength(orderId, 'utf8') + 64);
        const n = createFn(secret, orderId, expiresAtMs, out, out.length);
        if (n === GO_ERR.secretTooShort) throw new Error(SECRET_TOO_SHORT_MESSAGE);
        if (n < 0) return null;
        return out.toString('utf8', 0, n);
      },
      /** `null` si el binario no puede resolverlo (el llamador usa JS). */
      verifyPaymentToken(secret, token, now) {
        const out = Buffer.alloc(64);
        const code = verifyFn(secret, token, now, out, out.length);
        if (code === 0) return { ok: true, orderId: out.toString('utf8', 0, out.indexOf(0)) };
        if (code > 0 && code < VERIFY_REASONS.length) return { ok: false, reason: VERIFY_REASONS[code] };
        return null;
      }
    };
  } catch (error) {
    problems.push(`No se pudo cargar la biblioteca Go: ${describeError(error)}`);
    return null;
  }
}

function defaultLogger() {
  try {
    return require('../utils/logger');
  } catch {
    return console;
  }
}

let cached = null;

/**
 * Carga (una sola vez por proceso) los módulos nativos según `YUJIN_NATIVE`.
 * Nunca lanza. Devuelve `{ mode, rust, go, problems }`; `rust` y `go` son `null` si no están disponibles.
 *
 * Opciones (para pruebas): `mode`, `distDir`, `logger`, `load`, `loadKoffi`, `force` (ignora la caché).
 */
function loadNative(options = {}) {
  if (cached && !options.force) return cached;
  const problems = [];
  const resolved = options.mode !== undefined
    ? resolveMode(options.mode)
    : resolveMode(process.env.YUJIN_NATIVE);
  if (resolved.problem) problems.push(resolved.problem);
  const { mode } = resolved;

  let rust = null;
  let go = null;
  if (mode !== 'off') {
    const distDir = options.distDir || DEFAULT_DIST_DIR;
    rust = loadRust({ distDir, load: options.load || (file => require(file)), problems });
    go = loadGo({ distDir, loadKoffi: options.loadKoffi || (() => require('koffi')), problems });
  }

  const result = Object.freeze({ mode, rust, go, problems: Object.freeze([...problems]) });
  if (problems.length) {
    const logger = options.logger || defaultLogger();
    const level = mode === 'on' ? 'error' : 'warn';
    for (const problem of problems) logger[level](`[native] ${problem}`);
  }
  if (!options.force) cached = result;
  return result;
}

/** Con YUJIN_NATIVE=on exige que todo esté cargado; con otro modo devuelve lo que haya. */
function requireNative(options = {}) {
  const native = loadNative(options);
  if (native.mode === 'on' && (!native.rust || !native.go)) {
    throw new Error(`YUJIN_NATIVE=on pero faltan módulos nativos: ${native.problems.join(' | ')}`);
  }
  return native;
}

function resetNativeForTests() {
  cached = null;
}

const isCleanString = value => typeof value === 'string' && !value.includes('\0') && !UNPAIRED_SURROGATE.test(value);
const isNonNegativeInt = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;

/**
 * Funciones de economía con la firma de las de JS. Con Rust disponible usa el binario dentro del
 * dominio del contrato; en cualquier otro caso usa la implementación JS.
 */
function createEconomy(native = loadNative()) {
  const js = {
    xpToNext: levelCurve.xpToNext,
    levelUpCoinReward: levelEconomy.levelUpCoinReward,
    voiceCoinReward: levelEconomy.voiceCoinReward
  };
  const rust = native?.rust;
  if (!rust) return { backend: 'js', ...js };
  return {
    backend: 'rust',
    xpToNext(level) {
      return isNonNegativeInt(level, DOMAIN.xpLevelMax) ? rust.xpToNext(level) : js.xpToNext(level);
    },
    levelUpCoinReward(newLevel, levelsGained, cfg) {
      // La configuración se resuelve con la misma función de JS; el binario solo recibe enteros ya acotados.
      const { base, perLevel, max } = levelEconomy.resolveLevelUpConfig(cfg);
      const gained = Math.max(0, Math.floor(Number(levelsGained) || 0));
      if (!Number.isSafeInteger(newLevel) || !isNonNegativeInt(gained, DOMAIN.levelsGainedMax)) {
        return js.levelUpCoinReward(newLevel, levelsGained, cfg);
      }
      return rust.levelUpCoinReward(newLevel, gained, base, perLevel, max);
    },
    voiceCoinReward(elapsedSec, activityMult, cfg = {}) {
      const elapsed = Number(elapsedSec);
      if (!Number.isFinite(elapsed) || elapsed > DOMAIN.elapsedSecMax) return js.voiceCoinReward(elapsedSec, activityMult, cfg);
      // Un valor no finito viaja como NaN: Rust aplica el valor por defecto igual que clampNumber() en JS.
      const mult = Number(activityMult);
      const perMinute = Number(cfg?.voiceCoinsPerMinute);
      return rust.voiceCoinReward(elapsed, Number.isFinite(mult) ? mult : NaN, Number.isFinite(perMinute) ? perMinute : NaN);
    }
  };
}

/** Token de pago con la firma de paymentToken.js; usa Go si está cargado y la entrada está en dominio. */
function createPaymentTokens(native = loadNative()) {
  const js = {
    createPaymentToken: paymentToken.createPaymentToken,
    verifyPaymentToken: paymentToken.verifyPaymentToken
  };
  const go = native?.go;
  if (!go) return { backend: 'js', ...js };
  return {
    backend: 'go',
    createPaymentToken(secret, orderId, expiresAtMs) {
      const exp = Math.floor(expiresAtMs);
      if (!isCleanString(secret) || !isCleanString(orderId) || !isNonNegativeInt(exp, DOMAIN.expiresAtMsMax)) {
        return js.createPaymentToken(secret, orderId, expiresAtMs);
      }
      return go.createPaymentToken(secret, orderId, exp) ?? js.createPaymentToken(secret, orderId, expiresAtMs);
    },
    verifyPaymentToken(secret, token, now = Date.now()) {
      if (!isCleanString(secret) || !isCleanString(token) || !Number.isSafeInteger(now) || now < 0) {
        return js.verifyPaymentToken(secret, token, now);
      }
      return go.verifyPaymentToken(secret, token, now) ?? js.verifyPaymentToken(secret, token, now);
    }
  };
}

module.exports = {
  ABI_VERSION,
  DOMAIN,
  MODES,
  DEFAULT_DIST_DIR,
  goFileName,
  rustFileName,
  resolveMode,
  loadNative,
  requireNative,
  resetNativeForTests,
  createEconomy,
  createPaymentTokens
};
