const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, GatewayIntentBits } = require('discord.js');
const { hasServerTag } = require('../statusMatcher');
const { isBooster, getBackgroundAccess } = require('../../profile/backgroundAccess');
const { createPresenceRoleSync } = require('../presenceRoleSync');
const { createBoosterColorCleanup } = require('../../boost/boosterColorCleanup');

// Objetos REALES de discord.js construidos con cargas con la forma de la API de Discord (snake_case),
// para comprobar que el código lee las propiedades correctas y no solo dobles de prueba.
const GUILD_ID = '111111111111111111';

// En discord.js `member.roles` es un getter que crea un gestor nuevo en cada acceso: para observar add/remove
// se sustituye la propiedad entera, conservando la caché REAL de roles del miembro.
function stubRoleCalls(member, calls) {
  const cache = member.roles.cache;
  Object.defineProperty(member, 'roles', {
    configurable: true,
    value: { cache, add: async id => { calls.push(['add', member.id, id]); }, remove: async ids => { calls.push(['remove', member.id, ids]); } }
  });
}
const BOOSTER_ROLE = '222222222222222222';
const COLOR_ROLE = '333333333333333333';
const STATUS_ROLE = '444444444444444444';

function world() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildPresences] });
  const role = (id, name, extra = {}) => ({ id, name, color: 0, hoist: false, position: 1, permissions: '0', managed: false, mentionable: false, ...extra });
  const guild = client.guilds._add({
    id: GUILD_ID, name: 'Servidor', unavailable: false, member_count: 3, premium_subscription_count: 1, large: false,
    roles: [role(GUILD_ID, '@everyone'), role(BOOSTER_ROLE, 'Server Booster', { tags: { premium_subscriber: null }, managed: true }),
      role(COLOR_ROLE, 'Rosa'), role(STATUS_ROLE, 'Diplomacia')],
    emojis: [], channels: [], threads: [], stickers: [], presences: [], voice_states: [], members: []
  });
  const rawMember = (id, over = {}, userOver = {}) => ({
    user: { id, username: `u${id.slice(-3)}`, discriminator: '0', avatar: null, bot: false, ...userOver },
    roles: [], joined_at: '2024-01-01T00:00:00.000Z', deaf: false, mute: false, flags: 0, ...over
  });
  const add = (id, over, userOver) => guild.members._add(rawMember(id, over, userOver));
  return { client, guild, add };
}

test('Booster real: premium_since y el rol de Server Booster se leen bien', () => {
  const { guild, add } = world();
  const byBoost = add('500000000000000001', { premium_since: '2024-06-01T00:00:00.000Z' });
  const byRole = add('500000000000000002', { roles: [BOOSTER_ROLE] });
  const plain = add('500000000000000003');
  assert.equal(isBooster(byBoost), true);
  assert.equal(isBooster(byRole), true);   // premiumSubscriberRole detectado por la etiqueta del rol
  assert.equal(isBooster(plain), false);
  assert.equal(guild.roles.premiumSubscriberRole?.id, BOOSTER_ROLE);
  assert.equal(getBackgroundAccess({ member: byBoost }).reason, 'booster');
  assert.equal(getBackgroundAccess({ member: plain }).allowed, false);
});

test('Server Tag real: user.primary_guild de la API llega como user.primaryGuild', () => {
  const { guild, add } = world();
  const tagged = add('500000000000000004', {}, { primary_guild: { identity_guild_id: GUILD_ID, identity_enabled: true, tag: 'LCO', badge: 'abc' } });
  const otherServer = add('500000000000000005', {}, { primary_guild: { identity_guild_id: '999999999999999999', identity_enabled: true, tag: 'XYZ', badge: 'abc' } });
  const disabled = add('500000000000000006', {}, { primary_guild: { identity_guild_id: GUILD_ID, identity_enabled: false, tag: 'LCO', badge: 'abc' } });
  const none = add('500000000000000007', {}, { primary_guild: null });
  assert.equal(tagged.user.primaryGuild?.tag, 'LCO');
  assert.equal(hasServerTag(tagged.user, guild.id), true);
  assert.equal(hasServerTag(otherServer.user, guild.id), false);
  assert.equal(hasServerTag(disabled.user, guild.id), false);
  assert.equal(hasServerTag(none.user, guild.id), false);
});

test('sincronización del rol por tag con un GuildMember real (solo se simula la llamada REST de añadir/quitar)', async () => {
  const { guild, add } = world();
  const calls = [];
  const member = add('500000000000000008', {}, { primary_guild: { identity_guild_id: GUILD_ID, identity_enabled: true, tag: 'LCO', badge: 'x' } });
  stubRoleCalls(member, calls);
  const sync = createPresenceRoleSync({
    readConfig: () => ({}), resolveTriggers: () => [{ field: 'tag', roleId: STATUS_ROLE }], validateRole: () => ({ valid: true })
  });
  assert.equal(await sync.syncMemberTag(member), 1);
  assert.deepEqual(calls, [['add', member.id, STATUS_ROLE]]);
});

test('limpieza de colores con roles reales de discord.js: quita el color solo a quien ya no es Booster', async () => {
  const { guild, add } = world();
  const removed = [];
  const exBooster = add('500000000000000009', { roles: [COLOR_ROLE] });
  const booster = add('500000000000000010', { roles: [COLOR_ROLE], premium_since: '2024-06-01T00:00:00.000Z' });
  for (const m of [exBooster, booster]) stubRoleCalls(m, removed);
  const me = { permissions: { has: () => true }, roles: { highest: { position: 99 } } };
  Object.defineProperty(guild.members, 'me', { value: me, configurable: true });
  const cleanup = createBoosterColorCleanup({ getConfig: () => ({ colors: [{ roleId: COLOR_ROLE }] }), isMemberBooster: isBooster });
  assert.deepEqual(await cleanup.revokeIfNotBooster(exBooster), [COLOR_ROLE]);
  assert.deepEqual(await cleanup.revokeIfNotBooster(booster), []);
  assert.deepEqual(removed, [['remove', exBooster.id, [COLOR_ROLE]]]);
});
