const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadCommandRegistry } = require('../../loaders/commandLoader');

// Contrato del registro real de comandos (AGENTS.md regla 7: paridad slash y prefijo) + límites de Discord.
const registry = loadCommandRegistry({
  commandsDir: path.resolve(__dirname, '../../commands'),
  prefixDir: path.resolve(__dirname, '../../prefixCommands')
});

test('no hay comandos slash duplicados y se respetan los límites de Discord', () => {
  const names = registry.commandData.map(c => c.name);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  assert.ok(names.length <= 100, 'Discord admite 100 comandos por servidor');
  for (const c of registry.commandData) {
    assert.match(c.name, /^[\p{Ll}\p{Lo}\p{N}_-]{1,32}$/u, c.name);
    assert.ok(c.description.length >= 1 && c.description.length <= 100, `${c.name}: descripción`);
    assert.ok((c.options || []).length <= 25, `${c.name}: opciones`);
    for (const o of c.options || []) assert.ok(o.description.length >= 1 && o.description.length <= 100, `${c.name}.${o.name}`);
  }
});

test('todo comando slash tiene su versión con prefijo (&comando)', () => {
  const missing = [...registry.commands.keys()].filter(name => !registry.prefixCommands.has(name));
  assert.deepEqual(missing, []);
});

test('los comandos de esta entrega existen en ambas modalidades', () => {
  for (const name of ['fondo', 'fondoadmin', 'statusrole', 'coinicon', 'shopadmin', 'boostperks', 'shop', 'buy', 'daily', 'balance',
    'bank', 'ecotop', 'work', 'fish', 'rob', 'transfer', 'pay', 'chest']) {
    assert.ok(registry.commands.has(name), `slash ${name}`);
    assert.ok(registry.prefixCommands.has(name), `prefijo ${name}`);
  }
});

test('los comandos de staff exclusivos de desarrollo no son visibles por defecto (solo Administrador)', () => {
  const dev = registry.commandData.find(c => c.name === 'fondoadmin');
  assert.ok(dev);
  assert.ok(dev.default_member_permissions && BigInt(dev.default_member_permissions) & 8n, 'requiere Administrator');
});
