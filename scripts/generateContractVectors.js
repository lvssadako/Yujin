#!/usr/bin/env node
// Genera los vectores dorados del contrato nativo (native/contracts/vectors/*.json).
//
// La FUENTE DE VERDAD es la implementación JavaScript que hoy corre en producción:
// los vectores se calculan llamándola, y Rust y Go deben reproducirlos bit a bit.
// Si alguien cambia la fórmula en JS, `--check` (y la prueba de contrato) fallan hasta que
// se regeneren los vectores a propósito, de modo que ninguna implementación se desvía en silencio.
//
// Uso:
//   node scripts/generateContractVectors.js          # escribe los archivos
//   node scripts/generateContractVectors.js --check  # falla si los archivos en disco no coinciden
const fs = require('node:fs');
const path = require('node:path');
const { xpToNext } = require('../src/constants/levelCurve');
const { levelUpCoinReward, voiceCoinReward } = require('../src/services/economy/levelEconomy');
const { createPaymentToken, verifyPaymentToken } = require('../src/services/payments/paymentToken');

const ROOT = path.resolve(__dirname, '..');
const ABI_FILE = path.join(ROOT, 'native', 'contracts', 'abi.json');

// Versión del ABI. Sube solo cuando cambie la firma o el significado de una función exportada.
const ABI_VERSION = 1;

// Dominio dentro del cual el contrato garantiza paridad exacta con JS. Fuera de él el puente
// de Node usa siempre la implementación JS (ver native/contracts/README.md).
const DOMAIN = Object.freeze({
  xpLevelMax: 1_000_000,
  levelsGainedMax: 1_000_000,
  elapsedSecMax: 31_536_000
});

function buildXpCurve() {
  const values = [];
  for (let level = 0; level <= 2000; level++) values.push(xpToNext(level));
  const samples = [3000, 5000, 10000, 99999, 100000, 500000, DOMAIN.xpLevelMax]
    .map(level => ({ level, expected: xpToNext(level) }));
  return {
    contract: 'xpToNext',
    abi: ABI_VERSION,
    domain: `level: entero 0..${DOMAIN.xpLevelMax}`,
    formula: 'round(200 * (level + 1) ** 1.4); redondeo de JS (mitades hacia +infinito)',
    table: { fromLevel: 0, values },
    samples
  };
}

function buildLevelUpCoins() {
  const configs = [
    { base: 100, perLevel: 10, max: 1000 },
    { base: 0, perLevel: 0, max: 0 },
    { base: 50, perLevel: 5, max: 60 },
    { base: 100000, perLevel: 10000, max: 1000000 }
  ];
  const newLevels = [-3, 0, 1, 5, 10, 99, 100, 1000];
  const gained = [0, 1, 2, 5, 50];
  const cases = [];
  for (const config of configs) {
    for (const newLevel of newLevels) {
      for (const levelsGained of gained) {
        cases.push({
          newLevel,
          levelsGained,
          config,
          expected: levelUpCoinReward(newLevel, levelsGained, { levelUpCoins: config })
        });
      }
    }
  }
  return {
    contract: 'levelUpCoinReward',
    abi: ABI_VERSION,
    domain: `newLevel: entero seguro; levelsGained: entero 0..${DOMAIN.levelsGainedMax}; config ya resuelta (enteros dentro de los topes de resolveLevelUpConfig)`,
    cases
  };
}

function buildVoiceCoins() {
  // `null` significa "no finito tras Number(valor)": el contrato exige que el puente envíe NaN
  // y la implementación nativa aplique el valor por defecto, igual que clampNumber() en JS.
  const elapsed = [0, 30, 59, 60, 61, 90, 600, 3600, 86400, DOMAIN.elapsedSecMax, -5];
  const mults = [0, 0.25, 0.5, 1, 1.5, -1, null];
  const perMinute = [null, 0, 1, 2.5, 3, 20, 25, -2];
  const cases = [];
  for (const elapsedSec of elapsed) {
    for (const activityMult of mults) {
      for (const voiceCoinsPerMinute of perMinute) {
        const cfg = voiceCoinsPerMinute === null ? {} : { voiceCoinsPerMinute };
        cases.push({
          elapsedSec,
          activityMult,
          voiceCoinsPerMinute,
          expected: voiceCoinReward(elapsedSec, activityMult === null ? NaN : activityMult, cfg)
        });
      }
    }
  }
  return {
    contract: 'voiceCoinReward',
    abi: ABI_VERSION,
    domain: `elapsedSec: número finito (el puente lo limita a 0..${DOMAIN.elapsedSecMax}); activityMult y voiceCoinsPerMinute: número o NaN`,
    nullMeans: 'NaN (valor no finito: se usa el valor por defecto)',
    cases
  };
}

// Valores ficticios y reconocibles: NO son credenciales reales.
const FAKE_SECRET = 'contract-test-secret-contract-test-secret';
const NON_ASCII_SECRET = 'ñ'.repeat(32);
const ORDER_A = '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const ORDER_B = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

function buildPaymentToken() {
  const create = [];
  const secrets = [
    ['ascii', FAKE_SECRET],
    ['ascii-32-exacto', 'x'.repeat(32)],
    ['no-ascii-utf8', NON_ASCII_SECRET],
    ['demasiado-corto', 'x'.repeat(31)]
  ];
  const orders = [ORDER_A, ORDER_B];
  const exps = [1_700_000_000, 1_900_000_000_000, 9_999_999_999_999, 0];
  for (const [label, secret] of secrets) {
    for (const orderId of orders) {
      for (const expiresAtMs of exps) {
        let expected = null;
        let error = null;
        try { expected = createPaymentToken(secret, orderId, expiresAtMs); } catch { error = 'secret_too_short'; }
        create.push({ label, secret, orderId, expiresAtMs, expected, error });
      }
    }
  }

  const exp = 1_900_000_000_000;
  const good = createPaymentToken(FAKE_SECRET, ORDER_A, exp);
  const [, , goodSig] = good.split('.');
  const flip = value => value.slice(0, -1) + (value.endsWith('A') ? 'B' : 'A');
  const verify = [];
  const add = (label, secret, token, now) => verify.push({ label, secret, token, now, expected: verifyPaymentToken(secret, token, now) });

  add('valido', FAKE_SECRET, good, exp - 1);
  add('expira-en-el-instante', FAKE_SECRET, good, exp);
  add('ya-expirado', FAKE_SECRET, good, exp + 1);
  add('firma-alterada', FAKE_SECRET, `${ORDER_A}.${exp}.${flip(goodSig)}`, exp - 1);
  add('orden-alterada', FAKE_SECRET, `${ORDER_B}.${exp}.${goodSig}`, exp - 1);
  add('exp-alterado', FAKE_SECRET, `${ORDER_A}.${exp + 1}.${goodSig}`, exp - 1);
  add('otro-secreto', 'otro-secreto-otro-secreto-otro-secreto', good, exp - 1);
  add('secreto-corto', 'x'.repeat(31), good, exp - 1);
  add('no-ascii', NON_ASCII_SECRET, createPaymentToken(NON_ASCII_SECRET, ORDER_B, exp), exp - 1);
  add('exp-de-10-digitos', FAKE_SECRET, createPaymentToken(FAKE_SECRET, ORDER_A, 1_700_000_000), 1_699_999_999);
  // exp con ceros a la izquierda: la firma se calcula sobre el número normalizado.
  const normalized = createPaymentToken(FAKE_SECRET, ORDER_A, 1_234_567_890);
  add('exp-con-ceros-a-la-izquierda', FAKE_SECRET, `${ORDER_A}.0001234567890.${normalized.split('.')[2]}`, 1_000);
  add('vacio', FAKE_SECRET, '', 0);
  add('sin-firma', FAKE_SECRET, `${ORDER_A}.${exp}`, 0);
  add('orden-en-mayusculas', FAKE_SECRET, `${ORDER_A.toUpperCase()}.${exp}.${goodSig}`, 0);
  add('orden-corta', FAKE_SECRET, `${ORDER_A.slice(1)}.${exp}.${goodSig}`, 0);
  add('exp-de-9-digitos', FAKE_SECRET, `${ORDER_A}.123456789.${goodSig}`, 0);
  add('exp-de-14-digitos', FAKE_SECRET, `${ORDER_A}.12345678901234.${goodSig}`, 0);
  add('firma-de-42', FAKE_SECRET, `${ORDER_A}.${exp}.${goodSig.slice(1)}`, 0);
  add('firma-de-44', FAKE_SECRET, `${ORDER_A}.${exp}.${goodSig}A`, 0);
  add('firma-con-relleno', FAKE_SECRET, `${ORDER_A}.${exp}.${goodSig.slice(0, 42)}=`, 0);
  add('espacio-final', FAKE_SECRET, `${good} `, exp - 1);

  return {
    contract: 'paymentToken',
    abi: ABI_VERSION,
    domain: 'secret: texto sin NUL; expiresAtMs: entero 0..9_999_999_999_999; now: entero >= 0; los valores de los vectores son ficticios',
    format: '<orderId>.<expMs>.<base64url(HMAC-SHA256(secret, "pay:" + orderId + "." + expMs))>',
    create,
    verify
  };
}

function buildVectors() {
  return {
    'abi.json': { abi: ABI_VERSION, domain: DOMAIN },
    'vectors/xp-curve.json': buildXpCurve(),
    'vectors/level-up-coins.json': buildLevelUpCoins(),
    'vectors/voice-coins.json': buildVoiceCoins(),
    'vectors/payment-token.json': buildPaymentToken()
  };
}

// JSON legible: las listas de números se dejan en pocas líneas en lugar de una por valor.
function serialize(data) {
  const pretty = JSON.stringify(data, null, 2);
  const collapsed = pretty.replace(/\[\n((?:\s+-?\d+(?:\.\d+)?,?\n)+)\s*\]/g, (_, body) => {
    const numbers = body.split(',').map(s => s.trim()).filter(Boolean);
    const lines = [];
    let line = '';
    for (const n of numbers) {
      const next = line ? `${line}, ${n}` : n;
      if (next.length > 96) { lines.push(line); line = n; } else line = next;
    }
    if (line) lines.push(line);
    return `[\n      ${lines.join(',\n      ')}\n    ]`;
  });
  return `${collapsed}\n`;
}

function targetPath(name) {
  return name === 'abi.json' ? ABI_FILE : path.join(ROOT, 'native', 'contracts', name);
}

function main(argv) {
  const check = argv.includes('--check');
  let stale = 0;
  for (const [name, data] of Object.entries(buildVectors())) {
    const file = targetPath(name);
    const next = serialize(data);
    if (check) {
      // En Windows Git puede entregar los archivos con CRLF; el contenido es el mismo.
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
      if (current !== next) { stale += 1; console.error(`Desactualizado: ${path.relative(ROOT, file)}`); }
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, next);
      console.log(`Escrito ${path.relative(ROOT, file)}`);
    }
  }
  if (check && stale) {
    console.error('Los vectores no coinciden con la implementación JS. Ejecuta: node scripts/generateContractVectors.js');
    return 1;
  }
  if (check) console.log('Vectores de contrato al día.');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { buildVectors, serialize, targetPath, ABI_VERSION, DOMAIN };
