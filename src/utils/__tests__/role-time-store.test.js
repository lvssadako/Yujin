const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRoleTimeStore } = require('../roleTimeStore');

const T0 = 1_700_000_000_000; // inicio real: 0 significaría "sin contador"

function make(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-time-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return createRoleTimeStore(path.join(dir, 'sub', 'role_time.json'));
}

test('los segundos sobrantes no se pierden: el corte avanza solo por los minutos cobrados', t => {
  const s = make(t);
  s.setStart('g', 'u', 'r', T0);
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', T0 + 10 * 60000 + 50000), 10);   // 10 min 50 s → 10
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', T0 + 11 * 60000 + 20000), 1);    // los 50 s sobrantes se suman a los siguientes
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', T0 + 11 * 60000 + 30000), 0);
});

test('seis ticks que llegan 50 s tarde acreditan los 65 minutos reales (antes se perdían 5)', t => {
  const s = make(t);
  s.setStart('g', 'u', 'r', T0);
  let total = 0;
  for (let i = 1; i <= 6; i++) total += s.popElapsedMinutes('g', 'u', 'r', T0 + i * (10 * 60000 + 50000));
  assert.equal(total, 65); // 6 × 10 min 50 s = 65 min exactos
});

test('sin contador o sin inicio no hay minutos; clearTimer lo elimina; ensureTimer crea la ruta', t => {
  const s = make(t);
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', 1e12), 0);
  assert.deepEqual(s.ensureTimer('g', 'u', 'r'), { startAt: 0, lastTick: 0 });
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', 1e12), 0);
  s.setStart('g', 'u', 'r', 1000);
  s.clearTimer('g', 'u', 'r');
  assert.equal(s.popElapsedMinutes('g', 'u', 'r', 1e12), 0);
});
