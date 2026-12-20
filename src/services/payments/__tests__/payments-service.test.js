const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const payments = require('../paymentsService');
const { createOrderStore } = require('../orderStore');
const { PROFILE_BG_PRODUCT_ID, getProduct } = require('../../../constants/paymentCatalog');

const G = '111111111'; const U = '222222222';
const GOOD_ENV = {
  STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x',
  PAYMENT_LINK_SECRET: 's'.repeat(32), PUBLIC_BASE_URL: 'https://pay.example.com/'
};

test('readConfig: con todas las variables válidas los pagos se activan y la URL se normaliza', () => {
  const c = payments.readConfig(GOOD_ENV);
  assert.equal(c.enabled, true);
  assert.equal(c.baseUrl, 'https://pay.example.com');
  assert.equal(c.brand, 'Yujin');
  assert.equal(c.trustProxyHops, 0);
});

test('readConfig: falta cualquier requisito y quedan desactivados', () => {
  for (const key of Object.keys(GOOD_ENV)) assert.equal(payments.readConfig({ ...GOOD_ENV, [key]: '' }).enabled, false, key);
  assert.equal(payments.readConfig({ ...GOOD_ENV, PAYMENT_LINK_SECRET: 'corto' }).enabled, false);
  assert.equal(payments.readConfig({ ...GOOD_ENV, STRIPE_PUBLISHABLE_KEY: 'sk_test_x' }).enabled, false); // no es clave pública
  assert.equal(payments.readConfig({ ...GOOD_ENV, PUBLIC_BASE_URL: 'http://pay.example.com' }).enabled, false); // sin HTTPS
  assert.equal(payments.readConfig({}).enabled, false);
});

test('readConfig: localhost sin HTTPS se permite para pruebas locales', () => {
  assert.equal(payments.readConfig({ ...GOOD_ENV, PUBLIC_BASE_URL: 'http://localhost:3000' }).enabled, true);
  assert.equal(payments.readConfig({ ...GOOD_ENV, PUBLIC_BASE_URL: 'http://localhost.evil.com' }).enabled, false);
});

test('readConfig: los saltos de proxy se recortan a 0-5 y lo inválido cuenta como 0', () => {
  const hops = v => payments.readConfig({ ...GOOD_ENV, PAYMENT_TRUST_PROXY_HOPS: v }).trustProxyHops;
  assert.deepEqual(['abc', '', '-3', '2', '99', '1.9'].map(hops), [0, 0, 0, 2, 5, 1]);
});

test('sin iniciar (o desactivado) nada responde y no se crean órdenes', () => {
  assert.equal(payments.init({}, { config: { enabled: false } }), null);
  assert.equal(payments.isEnabled(), false);
  assert.equal(payments.handleHttp({ url: '/pay/x' }, {}), false);
  assert.deepEqual(payments.createPurchaseLink({ guildId: G, userId: U }), { status: 'disabled' });
});

function boot(t, clientOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pay-svc-'));
  const store = createOrderStore({ dir });
  const dms = []; const enforced = [];
  const client = {
    users: { fetch: async id => ({ id, send: async payload => dms.push([id, payload]) }) },
    guilds: { cache: new Map([[G, { id: G, members: { fetch: async () => null } }]]) }, ...clientOverrides
  };
  const runtime = payments.init(client, { config: payments.readConfig(GOOD_ENV), store, gateway: {}, reconcile: false });
  t.after(() => { runtime?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { runtime, store, dms, enforced, client };
}

test('iniciado: crea el enlace firmado, reutiliza la orden pendiente y reconoce a quien ya tiene el pase', t => {
  const { runtime, store } = boot(t);
  assert.ok(runtime);
  assert.equal(payments.isEnabled(), true);
  assert.equal(payments.getStore(), store); // el libro activo es el inyectado
  const first = payments.createPurchaseLink({ guildId: G, userId: U });
  assert.equal(first.status, 'ok');
  assert.match(first.url, /^https:\/\/pay\.example\.com\/pay\/[0-9a-f-]{36}\.\d+\.[A-Za-z0-9_-]{43}$/);
  assert.equal(first.product.id, PROFILE_BG_PRODUCT_ID);
  const second = payments.createPurchaseLink({ guildId: G, userId: U });
  assert.equal(second.order.id, first.order.id);
  assert.equal(payments.createPurchaseLink({ guildId: G, userId: U, productId: 'no_existe' }).status, 'unknown_product');
  store.grantManual({ guildId: G, userId: U, productId: PROFILE_BG_PRODUCT_ID, staffId: '1' });
  assert.deepEqual(payments.createPurchaseLink({ guildId: G, userId: U }), { status: 'owned' });
});

test('iniciado: handleHttp atiende /pay y /webhook/stripe y deja pasar el resto', t => {
  boot(t);
  const res = () => { const r = { headers: null, body: '', writeHead(s, h) { r.status = s; r.headers = h; }, end(b) { r.body = b; r.writableEnded = true; } }; return r; };
  const other = res();
  assert.equal(payments.handleHttp({ url: '/health', method: 'GET', headers: {}, on() {} }, other), false);
  const stripe = res();
  assert.equal(payments.handleHttp({ url: '/webhook/stripe', method: 'GET', headers: {}, on() {} }, stripe), true);
  assert.equal(stripe.status, 405);
});

test('cobro confirmado: concede el pase y avisa por DM al usuario; un reembolso lo revoca', async t => {
  const { runtime, store, dms } = boot(t);
  const link = payments.createPurchaseLink({ guildId: G, userId: U });
  store.attachSession(link.order.id, 'cs_test_abcdefghijklmnop');
  const product = getProduct(PROFILE_BG_PRODUCT_ID);
  const paid = await runtime.fulfillment.handleEvent({
    id: 'evt_1', type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_abcdefghijklmnop', client_reference_id: link.order.id, metadata: { orderId: link.order.id },
      payment_status: 'paid', amount_total: product.amountCents, currency: 'usd', payment_intent: 'pi_1' } }
  });
  assert.equal(paid.status, 'granted');
  assert.equal(store.hasEntitlement(G, U, PROFILE_BG_PRODUCT_ID), true);
  assert.equal(dms.length, 1);
  assert.equal(dms[0][0], U);
  assert.match(JSON.stringify(dms[0][1].embeds[0].toJSON()), /Compra confirmada/);

  const refunded = await runtime.fulfillment.handleEvent({ id: 'evt_2', type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi_1' } } });
  assert.equal(refunded.status, 'revoked');
  assert.equal(store.hasEntitlement(G, U, PROFILE_BG_PRODUCT_ID), false);
});

test('un usuario con DMs cerrados no rompe la entrega', async t => {
  const { runtime, store } = boot(t, { users: { fetch: async () => ({ send: async () => { throw new Error('Cannot send messages to this user'); } }) } });
  const link = payments.createPurchaseLink({ guildId: G, userId: U });
  store.attachSession(link.order.id, 'cs_test_zzzzzzzzzzzz');
  const product = getProduct(PROFILE_BG_PRODUCT_ID);
  const r = await runtime.fulfillment.handleEvent({ id: 'evt_dm', type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_zzzzzzzzzzzz', client_reference_id: link.order.id, metadata: { orderId: link.order.id }, payment_status: 'paid', amount_total: product.amountCents, currency: 'usd', payment_intent: 'pi_dm' } } });
  assert.equal(r.status, 'granted');
  assert.equal(store.hasEntitlement(G, U, PROFILE_BG_PRODUCT_ID), true);
});

test('stop deja el servicio apagado y permite volver a iniciarlo', t => {
  const { runtime } = boot(t);
  runtime.stop();
  assert.equal(payments.isEnabled(), false);
  assert.deepEqual(payments.createPurchaseLink({ guildId: G, userId: U }), { status: 'disabled' });
});

test('el reconciliador espera a que el cliente esté listo y se cancela si el servicio se detiene antes', t => {
  const { EventEmitter } = require('node:events');
  const { Events } = require('discord.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pay-svc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const client = Object.assign(new EventEmitter(), { isReady: () => false, off(...a) { return EventEmitter.prototype.removeListener.apply(this, a); } });
  const runtime = payments.init(client, { config: payments.readConfig(GOOD_ENV), store: createOrderStore({ dir }), gateway: { retrieveSession: async () => ({}) } });
  assert.equal(client.listenerCount(Events.ClientReady), 1, 'espera al cliente');
  client.emit(Events.ClientReady); // arranca el reconciliador (sin órdenes pendientes: no consulta nada)
  runtime.stop();
  const again = payments.init(Object.assign(new EventEmitter(), { isReady: () => false }), { config: payments.readConfig(GOOD_ENV), store: createOrderStore({ dir }), gateway: {} });
  again.stop();
  const early = Object.assign(new EventEmitter(), { isReady: () => false, off(...a) { return EventEmitter.prototype.removeListener.apply(this, a); } });
  const r3 = payments.init(early, { config: payments.readConfig(GOOD_ENV), store: createOrderStore({ dir }), gateway: {} });
  r3.stop();
  assert.equal(early.listenerCount(Events.ClientReady), 0, 'stop() cancela la espera');
});
