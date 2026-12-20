const test = require('node:test');
const assert = require('node:assert/strict');
const { ConfigSchema } = require('../schema');

const ROLE = '900000000000000001';
const ok = cfg => ConfigSchema.safeParse(cfg).success;

test('el esquema acepta todas las claves de configuración nuevas', () => {
  assert.equal(ok({
    coinEmoji: '<:yujin_coin:123456789012345678>',
    boosterColorSweep: false,
    boosterPerks: { enabled: true, xpBonus: 0.2, coinBonus: 0.5, dailyBonus: 0.25, shopDiscount: 10 },
    levelUpCoins: { base: 100, perLevel: 10, max: 1000 },
    voiceCoinsPerMinute: 3,
    statusRoleTriggers: [{ field: 'status', includes: 'discord.gg/lco', roleId: ROLE }, { field: 'tag', roleId: ROLE }],
    shopRoles: [{ id: 'color_vip', name: 'Color VIP', price: 2500, roleId: ROLE, days: 7, description: 'Un color' }]
  }), true);
});

test('el esquema rechaza valores fuera de rango o mal formados', () => {
  assert.equal(ok({ boosterPerks: { xpBonus: 5 } }), false);
  assert.equal(ok({ boosterPerks: { shopDiscount: 60 } }), false);
  assert.equal(ok({ levelUpCoins: { base: -1 } }), false);
  assert.equal(ok({ voiceCoinsPerMinute: 999 }), false);
  assert.equal(ok({ boosterColorSweep: 'si' }), false);
  assert.equal(ok({ statusRoleTriggers: [{ field: 'status', roleId: ROLE }] }), false); // falta el texto
  assert.equal(ok({ statusRoleTriggers: [{ field: 'otro', includes: 'x', roleId: ROLE }] }), false);
  assert.equal(ok({ shopRoles: [{ id: 'Con Espacios', name: 'x', price: 1, roleId: ROLE, days: 1 }] }), false);
  assert.equal(ok({ shopRoles: [{ id: 'ok_id', name: 'x', price: 0, roleId: ROLE, days: 1 }] }), false);
  assert.equal(ok({ shopRoles: [{ id: 'ok_id', name: 'x', price: 10, roleId: ROLE, days: 999 }] }), false);
  assert.equal(ok({ shopRoles: Array.from({ length: 16 }, (_, i) => ({ id: `rol_${i}a`, name: 'x', price: 1, roleId: ROLE, days: 1 })) }), false);
});

test('una configuración vacía o solo con claves antiguas sigue siendo válida', () => {
  assert.equal(ok({}), true);
  assert.equal(ok({ roleXpBonuses: {}, statusRoleId: ROLE }), true);
});
