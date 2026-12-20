const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildVectors, serialize, targetPath } = require('../../../scripts/generateContractVectors');
const { xpToNext } = require('../../constants/levelCurve');
const { levelUpCoinReward, voiceCoinReward } = require('../../services/economy/levelEconomy');
const { createPaymentToken, verifyPaymentToken } = require('../../services/payments/paymentToken');
const native = require('..');

const CONTRACTS = path.resolve(__dirname, '..', '..', '..', 'native', 'contracts');
const readVectors = name => JSON.parse(fs.readFileSync(path.join(CONTRACTS, 'vectors', name), 'utf8'));
const silentLogger = () => {
  const calls = { warn: [], error: [], info: [] };
  return { calls, warn: m => calls.warn.push(m), error: m => calls.error.push(m), info: m => calls.info.push(m) };
};

// En CI (YUJIN_NATIVE_TESTS=required) un binario ausente es un fallo; en local se omite con motivo explícito.
const REQUIRED = process.env.YUJIN_NATIVE_TESTS === 'required';
function loadReal() {
  native.resetNativeForTests();
  return native.loadNative({ mode: 'on', force: true, logger: silentLogger() });
}
function needs(t, loaded, part) {
  if (loaded[part]) return true;
  const relevant = loaded.problems.filter(p => (part === 'rust' ? /Rust/ : /Go|koffi/).test(p));
  const reason = `binario ${part} no disponible: ${relevant.join(' | ') || 'sin detalle'}`;
  if (REQUIRED) assert.fail(reason);
  t.skip(reason);
  return false;
}

// ── Vectores y referencia JS ─────────────────────────────────────────────────────────────────────

test('los vectores del contrato coinciden con la implementación JS de producción', () => {
  for (const [name, data] of Object.entries(buildVectors())) {
    const file = targetPath(name);
    assert.ok(fs.existsSync(file), `falta ${file}; ejecuta: node scripts/generateContractVectors.js`);
    // En Windows Git puede entregar los archivos con CRLF; el contenido es el mismo.
    assert.equal(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), serialize(data), `${name} está desactualizado; ejecuta: node scripts/generateContractVectors.js`);
  }
});

test('el ABI del puente coincide con native/contracts/abi.json', () => {
  const abi = JSON.parse(fs.readFileSync(path.join(CONTRACTS, 'abi.json'), 'utf8'));
  assert.equal(native.ABI_VERSION, abi.abi);
  assert.deepEqual({ ...native.DOMAIN }, {
    xpLevelMax: abi.domain.xpLevelMax,
    levelsGainedMax: abi.domain.levelsGainedMax,
    elapsedSecMax: abi.domain.elapsedSecMax,
    expiresAtMsMax: 9_999_999_999_999
  });
});

test('Rust y Go declaran en su código la misma versión de ABI que el contrato', () => {
  const abi = JSON.parse(fs.readFileSync(path.join(CONTRACTS, 'abi.json'), 'utf8')).abi;
  const rust = fs.readFileSync(path.join(CONTRACTS, '..', 'rust', 'yujin-core', 'src', 'lib.rs'), 'utf8');
  const go = fs.readFileSync(path.join(CONTRACTS, '..', 'go', 'token.go'), 'utf8');
  assert.equal(Number(/ABI_VERSION: u32 = (\d+);/.exec(rust)?.[1]), abi);
  assert.equal(Number(/abiVersion\s+= (\d+)/.exec(go)?.[1]), abi);
});

// ── Carga tolerante ──────────────────────────────────────────────────────────────────────────────

test('YUJIN_NATIVE=off (por defecto) no toca el disco ni carga nada', () => {
  const logger = silentLogger();
  const result = native.loadNative({ mode: undefined, force: true, logger, load: () => assert.fail('no debe cargar'), loadKoffi: () => assert.fail('no debe cargar') });
  assert.deepEqual({ mode: result.mode, rust: result.rust, go: result.go, problems: [...result.problems] }, { mode: 'off', rust: null, go: null, problems: [] });
  assert.equal(logger.calls.warn.length + logger.calls.error.length, 0);
});

test('un valor inválido de YUJIN_NATIVE se trata como off y se avisa', () => {
  assert.deepEqual(native.resolveMode('  AUTO '), { mode: 'auto', problem: null });
  assert.deepEqual(native.resolveMode(''), { mode: 'off', problem: null });
  assert.deepEqual(native.resolveMode(undefined), { mode: 'off', problem: null });
  const bad = native.resolveMode('si');
  assert.equal(bad.mode, 'off');
  assert.match(bad.problem, /no es válido/);
});

test('sin binarios compilados auto avisa, on registra error y ninguno lanza al cargar', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'yujin-native-'));
  try {
    const autoLogger = silentLogger();
    const auto = native.loadNative({ mode: 'auto', distDir: empty, force: true, logger: autoLogger });
    assert.equal(auto.rust, null);
    assert.equal(auto.go, null);
    assert.equal(auto.problems.length, 2);
    assert.equal(autoLogger.calls.warn.length, 2);
    assert.equal(autoLogger.calls.error.length, 0);
    assert.doesNotThrow(() => native.requireNative({ mode: 'auto', distDir: empty, force: true, logger: silentLogger() }));

    const onLogger = silentLogger();
    const on = native.loadNative({ mode: 'on', distDir: empty, force: true, logger: onLogger });
    assert.equal(onLogger.calls.error.length, 2);
    assert.equal(on.rust, null);
    assert.throws(() => native.requireNative({ mode: 'on', distDir: empty, force: true, logger: silentLogger() }), /YUJIN_NATIVE=on/);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

test('un binario con ABI distinto o que falla al cargar se descarta con un aviso claro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yujin-native-'));
  try {
    fs.writeFileSync(path.join(dir, native.rustFileName()), 'x');
    fs.writeFileSync(path.join(dir, native.goFileName()), 'x');

    const stale = native.loadNative({
      mode: 'auto', distDir: dir, force: true, logger: silentLogger(),
      load: () => ({ abiVersion: () => native.ABI_VERSION + 1 }),
      loadKoffi: () => ({ load: () => ({ func: () => () => native.ABI_VERSION + 1 }) })
    });
    assert.equal(stale.rust, null);
    assert.equal(stale.go, null);
    assert.equal(stale.problems.filter(p => /ABI incompatible/.test(p)).length, 2);

    const broken = native.loadNative({
      mode: 'auto', distDir: dir, force: true, logger: silentLogger(),
      load: () => { throw new Error('invalid ELF header\nstack...'); },
      loadKoffi: () => { throw new Error("Cannot find module 'koffi'"); }
    });
    assert.equal(broken.rust, null);
    assert.equal(broken.go, null);
    assert.match(broken.problems[0], /invalid ELF header/);
    assert.doesNotMatch(broken.problems[0], /stack\.\.\./);
    assert.match(broken.problems[1], /koffi/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sin módulos nativos los adaptadores usan JS y devuelven lo mismo que la referencia', () => {
  const missing = { rust: null, go: null };
  const economy = native.createEconomy(missing);
  const tokens = native.createPaymentTokens(missing);
  assert.equal(economy.backend, 'js');
  assert.equal(tokens.backend, 'js');
  assert.equal(economy.xpToNext(10), xpToNext(10));
  assert.equal(economy.levelUpCoinReward(10, 3, {}), levelUpCoinReward(10, 3, {}));
  assert.equal(economy.voiceCoinReward(600, 1, {}), voiceCoinReward(600, 1, {}));
  const secret = 'x'.repeat(32);
  const order = '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
  assert.equal(tokens.createPaymentToken(secret, order, 2_000_000_000_000), createPaymentToken(secret, order, 2_000_000_000_000));
});

// ── Rust ─────────────────────────────────────────────────────────────────────────────────────────

test('Rust: curva de XP idéntica a JS en la tabla del contrato y en las muestras grandes', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'rust')) return;
  const vectors = readVectors('xp-curve.json');
  vectors.table.values.forEach((expected, i) => assert.equal(loaded.rust.xpToNext(vectors.table.fromLevel + i), expected, `nivel ${i}`));
  for (const { level, expected } of vectors.samples) assert.equal(loaded.rust.xpToNext(level), expected, `nivel ${level}`);
});

test('Rust: la curva de XP coincide con JS en TODO el dominio (0..1.000.000)', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'rust')) return;
  const mismatches = [];
  for (let level = 0; level <= native.DOMAIN.xpLevelMax; level++) {
    if (loaded.rust.xpToNext(level) !== xpToNext(level)) mismatches.push(level);
  }
  assert.deepEqual(mismatches.slice(0, 10), [], `${mismatches.length} niveles distintos (redondeo de pow entre V8 y Rust)`);
});

test('Rust: monedas por nivel y por voz idénticas a los vectores', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'rust')) return;
  for (const c of readVectors('level-up-coins.json').cases) {
    assert.equal(loaded.rust.levelUpCoinReward(c.newLevel, c.levelsGained, c.config.base, c.config.perLevel, c.config.max), c.expected, JSON.stringify(c));
  }
  for (const c of readVectors('voice-coins.json').cases) {
    const got = loaded.rust.voiceCoinReward(c.elapsedSec, c.activityMult ?? NaN, c.voiceCoinsPerMinute ?? NaN);
    assert.equal(got, c.expected, JSON.stringify(c));
  }
});

test('Rust: el adaptador de economía coincide con JS también con entradas raras y fuera de dominio', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'rust')) return;
  const economy = native.createEconomy(loaded);
  assert.equal(economy.backend, 'rust');
  const odd = [undefined, null, NaN, Infinity, -Infinity, '12', '', true, -1, 0, 0.5, 2.7, -3.2, 1e21, 2 ** 53, Number.MAX_SAFE_INTEGER];
  for (const level of odd) assert.ok(Object.is(economy.xpToNext(level), xpToNext(level)), `xpToNext(${String(level)})`);
  const configs = [undefined, null, {}, { levelUpCoins: { base: 7, perLevel: 3, max: 50 } }, { levelUpCoins: { base: 'x', perLevel: -4, max: 1e9 } }, { levelUpCoins: 'no' }];
  for (const cfg of configs) {
    for (const newLevel of odd) {
      for (const gained of [undefined, 0, 1, 3, 2.9, -2, '4', NaN]) {
        assert.ok(Object.is(economy.levelUpCoinReward(newLevel, gained, cfg), levelUpCoinReward(newLevel, gained, cfg)), `levelUp(${String(newLevel)}, ${String(gained)}, ${JSON.stringify(cfg)})`);
      }
    }
  }
  // Más allá del tope del contrato se usa JS (el bucle de JS ya tarda ~0,1 s con un millón de niveles).
  assert.equal(economy.levelUpCoinReward(0, 1_000_001, {}), levelUpCoinReward(0, 1_000_001, {}));
  for (const elapsed of [...odd, 59.9, 1234.5678, 31_536_001]) {
    for (const mult of odd) {
      for (const cfg of [undefined, {}, { voiceCoinsPerMinute: 2.5 }, { voiceCoinsPerMinute: '7' }, { voiceCoinsPerMinute: null }, { voiceCoinsPerMinute: 99 }]) {
        assert.ok(Object.is(economy.voiceCoinReward(elapsed, mult, cfg), voiceCoinReward(elapsed, mult, cfg)), `voice(${String(elapsed)}, ${String(mult)}, ${JSON.stringify(cfg)})`);
      }
    }
  }
});

// ── Go ───────────────────────────────────────────────────────────────────────────────────────────

test('Go: crear token produce exactamente lo mismo que JS (vectores del contrato)', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'go')) return;
  for (const c of readVectors('payment-token.json').create) {
    if (c.expected === null) {
      assert.throws(() => loaded.go.createPaymentToken(c.secret, c.orderId, c.expiresAtMs), /at least 32 characters/, c.label);
    } else {
      assert.equal(loaded.go.createPaymentToken(c.secret, c.orderId, c.expiresAtMs), c.expected, c.label);
    }
  }
});

test('Go: verificar token produce exactamente lo mismo que JS (vectores del contrato)', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'go')) return;
  for (const c of readVectors('payment-token.json').verify) {
    assert.deepEqual(loaded.go.verifyPaymentToken(c.secret, c.token, c.now), c.expected, c.label);
  }
});

test('Go: el adaptador coincide con JS con tokens aleatorios, alterados y fuera de dominio', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'go')) return;
  const tokens = native.createPaymentTokens(loaded);
  assert.equal(tokens.backend, 'go');

  let seed = 0x2545f491; // PRNG determinista para que un fallo sea reproducible
  const rand = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 0x100000000; };
  const hex = n => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(rand() * 16)]).join('');
  const secrets = ['s'.repeat(32), `clave-${hex(40)}`, 'ñ'.repeat(40), '😀'.repeat(16), 'corto'];
  const now = 1_800_000_000_000;

  for (let i = 0; i < 1500; i++) {
    const secret = secrets[i % secrets.length];
    const orderId = `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
    const exp = now + Math.floor((rand() - 0.5) * 1e9);
    let made;
    try { made = createPaymentToken(secret, orderId, exp); } catch (e) { made = e.message; }
    let got;
    try { got = tokens.createPaymentToken(secret, orderId, exp); } catch (e) { got = e.message; }
    assert.equal(got, made, `crear ${i}`);
    if (made.includes('.')) {
      const mutated = [made, made.slice(0, -1) + (made.endsWith('A') ? 'B' : 'A'), made.replace(/\.\d/, m => `${m}0`), made.toUpperCase(), `${made}\n`, made.slice(1), `${made}\0`];
      for (const token of mutated) {
        assert.deepEqual(tokens.verifyPaymentToken(secret, token, now), verifyPaymentToken(secret, token, now), `verificar ${i}: ${token}`);
      }
    }
  }

  // Fuera de dominio: el adaptador debe comportarse exactamente como JS (incluidos los casos raros).
  const secret = 's'.repeat(32);
  const order = '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
  const good = createPaymentToken(secret, order, now);
  const same = (a, b) => assert.deepEqual(a(), b());
  for (const odd of [NaN, Infinity, -1, 1.9, 1e21, '1800000000000', undefined]) {
    const run = fn => () => { try { return fn(odd); } catch (e) { return `error:${e.message}`; } };
    same(run(v => tokens.createPaymentToken(secret, order, v)), run(v => createPaymentToken(secret, order, v)));
    same(run(v => tokens.verifyPaymentToken(secret, good, v)), run(v => verifyPaymentToken(secret, good, v)));
  }
  for (const badSecret of [undefined, null, 123, 's'.repeat(31), `${'s'.repeat(40)}\0x`, `${'s'.repeat(40)}\uD800`]) {
    const run = fn => () => { try { return fn(); } catch (e) { return `error:${e.message}`; } };
    same(run(() => tokens.createPaymentToken(badSecret, order, now)), run(() => createPaymentToken(badSecret, order, now)));
    same(run(() => tokens.verifyPaymentToken(badSecret, good, now)), run(() => verifyPaymentToken(badSecret, good, now)));
  }
  for (const badToken of [undefined, null, 42, '', `${good}\0`, `${good.slice(0, 40)}\uDC00${good.slice(41)}`]) {
    same(() => tokens.verifyPaymentToken(secret, badToken, now), () => verifyPaymentToken(secret, badToken, now));
  }
  // Sin `now` explícito usa Date.now() y un token recién creado y vigente es válido.
  const fresh = tokens.createPaymentToken(secret, order, Date.now() + 60_000);
  assert.deepEqual(tokens.verifyPaymentToken(secret, fresh), { ok: true, orderId: order });
});

test('Rust informa su versión de ABI y de núcleo', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'rust')) return;
  assert.equal(loaded.rust.abiVersion(), native.ABI_VERSION);
  assert.match(loaded.rust.coreVersion(), /^\d+\.\d+\.\d+/);
});

test('Go informa su versión de ABI y de núcleo', t => {
  const loaded = loadReal();
  if (!needs(t, loaded, 'go')) return;
  assert.equal(loaded.go.abiVersion(), native.ABI_VERSION);
  assert.match(loaded.go.coreVersion(), /^\d+\.\d+\.\d+/);
});
