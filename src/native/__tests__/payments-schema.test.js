const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOrderStore } = require('../../services/payments/orderStore');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch { /* Node sin node:sqlite: las pruebas se omiten */ }

const SCHEMA = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'native', 'contracts', 'schema', 'payments.sql'), 'utf8');
const GUILD = '111111111111111111';
const USER = '222222222222222222';
const ORDER = '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';

function openDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

function insertOrder(db, overrides = {}) {
  const row = {
    id: ORDER, guild_id: GUILD, user_id: USER, product_id: 'fondo_pase', amount_cents: 499, currency: 'usd',
    status: 'pending', flag_reason: null, session_id: null, payment_intent_id: null,
    created_at: 1_000, expires_at: 2_000, paid_at: null, reversed_at: null, ...overrides
  };
  db.prepare(`INSERT INTO orders (id, guild_id, user_id, product_id, amount_cents, currency, status, flag_reason, session_id, payment_intent_id, created_at, expires_at, paid_at, reversed_at)
    VALUES (:id, :guild_id, :user_id, :product_id, :amount_cents, :currency, :status, :flag_reason, :session_id, :payment_intent_id, :created_at, :expires_at, :paid_at, :reversed_at)`).run(row);
}

const rejects = (fn, pattern, message) => assert.throws(fn, pattern, message);

test('el esquema de pagos es válido y el modo WAL está disponible', t => {
  if (!DatabaseSync) return t.skip('node:sqlite no está disponible en esta versión de Node');
  const db = openDb();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(r => r.name);
  assert.deepEqual(tables, ['entitlements', 'orders', 'processed_events', 'schema_meta']);
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get().value, '1');
  db.close();

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yujin-sqlite-'));
  try {
    const file = new DatabaseSync(path.join(dir, 'payments.db'));
    assert.equal(file.prepare('PRAGMA journal_mode = WAL').get().journal_mode, 'wal');
    file.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('la base impone las reglas que hoy impone el bloqueo de archivos', t => {
  if (!DatabaseSync) return t.skip('node:sqlite no está disponible en esta versión de Node');
  const db = openDb();
  insertOrder(db);

  rejects(() => insertOrder(db, { id: '1b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' }), /UNIQUE/, 'solo una orden pendiente por usuario y producto');
  insertOrder(db, { id: '2b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', product_id: 'otro_producto' });
  db.prepare("UPDATE orders SET status = 'expired' WHERE id = ?").run(ORDER);
  insertOrder(db, { id: '3b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' });

  insertOrder(db, { id: '4b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', status: 'expired', session_id: 'cs_test_1' });
  rejects(() => insertOrder(db, { id: '5b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', status: 'expired', session_id: 'cs_test_1' }), /UNIQUE/, 'una sesión de Stripe, una orden');

  const bad = [
    [{ id: 'no-es-un-uuid' }, 'id mal formado'],
    [{ id: '6B1C2D3E-4F50-4A6B-8C7D-9E0F1A2B3C4D' }, 'id en mayúsculas'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', guild_id: '12ab' }, 'guild no numérico'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', user_id: '1'.repeat(26) }, 'user demasiado largo'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', product_id: 'Mayus' }, 'producto con mayúsculas'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', product_id: 'ab' }, 'producto demasiado corto'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', amount_cents: 0 }, 'importe cero'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', amount_cents: 'gratis' }, 'importe no numérico (STRICT)'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', currency: 'USD' }, 'moneda en mayúsculas'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', status: 'regalado' }, 'estado desconocido'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', expires_at: 1_000 }, 'caduca antes de crearse'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', status: 'paid' }, 'pagada sin fecha de pago'],
    [{ id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', status: 'refunded' }, 'reembolsada sin fecha']
  ];
  for (const [overrides, label] of bad) rejects(() => insertOrder(db, { product_id: 'solo_para_pruebas', ...overrides }), /CHECK|constraint|datatype|cannot store/i, label);
  insertOrder(db, { id: '6b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', product_id: 'solo_para_pruebas', status: 'paid', paid_at: 1_500 });
  db.close();
});

test('los eventos de Stripe se deduplican por id y los entitlements exigen origen coherente', t => {
  if (!DatabaseSync) return t.skip('node:sqlite no está disponible en esta versión de Node');
  const db = openDb();
  insertOrder(db, { status: 'paid', paid_at: 1_500 });
  const addEvent = db.prepare('INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?)');
  addEvent.run('evt_1', 1_500);
  rejects(() => addEvent.run('evt_1', 1_600), /UNIQUE|PRIMARY/, 'evento duplicado');

  const grant = (order_id, source) => db.prepare(
    'INSERT INTO entitlements (guild_id, user_id, product_id, order_id, source, granted_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(GUILD, USER, 'fondo_pase', order_id, source, 1_500);
  rejects(() => grant(null, 'stripe'), /CHECK|constraint/i, 'un pago de Stripe exige orden');
  rejects(() => grant(ORDER, 'staff:123456'), /CHECK|constraint/i, 'una concesión manual no lleva orden');
  rejects(() => grant(ORDER, 'regalo'), /CHECK|constraint/i, 'origen desconocido');
  rejects(() => grant('9b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d', 'stripe'), /FOREIGN KEY|constraint/i, 'la orden debe existir');
  grant(ORDER, 'stripe');
  rejects(() => grant(ORDER, 'stripe'), /UNIQUE|PRIMARY/, 'un entitlement por usuario y producto');
  db.close();
});

test('el esquema representa los datos reales del libro JSON de orderStore', t => {
  if (!DatabaseSync) return t.skip('node:sqlite no está disponible en esta versión de Node');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yujin-ledger-'));
  try {
    let clock = 1_800_000_000_000;
    const store = createOrderStore({ dir, now: () => clock });
    const product = { id: 'fondo_pase', amountCents: 499, currency: 'usd' };
    const paid = store.ensurePendingOrder({ guildId: GUILD, userId: USER, product }).order;
    store.attachSession(paid.id, 'cs_test_paid');
    clock += 1000;
    assert.equal(store.applyPayment({ eventId: 'evt_paid', orderId: paid.id, sessionId: 'cs_test_paid', amountTotal: 499, currency: 'USD', paymentIntentId: 'pi_1' }).status, 'granted');
    clock += 1000;
    assert.equal(store.applyReversal({ eventId: 'evt_refund', paymentIntentId: 'pi_1', newStatus: 'refunded' }).status, 'revoked');

    const otherUser = '333333333333333333';
    const flagged = store.ensurePendingOrder({ guildId: GUILD, userId: otherUser, product }).order;
    store.attachSession(flagged.id, 'cs_test_flagged');
    assert.equal(store.applyPayment({ eventId: 'evt_bad', orderId: flagged.id, sessionId: 'cs_test_flagged', amountTotal: 1, currency: 'usd', paymentIntentId: 'pi_2' }).status, 'mismatch');

    assert.equal(store.grantManual({ guildId: GUILD, userId: '444444444444444444', productId: 'fondo_pase', staffId: '555555555555555555' }).status, 'granted');
    store.ensurePendingOrder({ guildId: GUILD, userId: '666666666666666666', product });

    const ledger = JSON.parse(fs.readFileSync(store.filePath, 'utf8'));
    const db = openDb();
    for (const o of Object.values(ledger.orders)) {
      insertOrder(db, {
        id: o.id, guild_id: o.guildId, user_id: o.userId, product_id: o.productId, amount_cents: o.amountCents,
        currency: o.currency, status: o.status, flag_reason: o.flagReason ?? null, session_id: o.sessionId,
        payment_intent_id: o.paymentIntentId ?? null, created_at: o.createdAt, expires_at: o.expiresAt,
        paid_at: o.paidAt ?? null, reversed_at: o.reversedAt ?? null
      });
    }
    for (const [key, e] of Object.entries(ledger.entitlements)) {
      const [guildId, userId, productId] = key.split(':');
      db.prepare('INSERT INTO entitlements (guild_id, user_id, product_id, order_id, source, granted_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(guildId, userId, productId, e.orderId, e.source, e.grantedAt, e.revokedAt);
    }
    for (const [eventId, ts] of Object.entries(ledger.events)) db.prepare('INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?)').run(eventId, ts);

    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, Object.keys(ledger.orders).length);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entitlements').get().n, Object.keys(ledger.entitlements).length);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM processed_events').get().n, Object.keys(ledger.events).length);
    assert.deepEqual(db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status ORDER BY status').all().map(r => ({ ...r })),
      [{ status: 'flagged', n: 1 }, { status: 'pending', n: 1 }, { status: 'refunded', n: 1 }]);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
