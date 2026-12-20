const fs = require('fs');
const path = require('path');

/**
 * Contadores de "tiempo con el rol del estado" por servidor, usuario y rol.
 * Es una fábrica para poder probarla con un archivo temporal; abajo se exporta la instancia real.
 */
function createRoleTimeStore(filePath) {
  function readStore() {
    try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { return { guilds: {} }; }
  }
  function writeStore(obj) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
  }

  function ensureTimer(gid, uid, rid) {
    const store = readStore();
    store.guilds[gid] = store.guilds[gid] || {};
    store.guilds[gid][uid] = store.guilds[gid][uid] || {};
    store.guilds[gid][uid][rid] = store.guilds[gid][uid][rid] || { startAt: 0, lastTick: 0 };
    writeStore(store);
    return store.guilds[gid][uid][rid];
  }

  function setStart(gid, uid, rid, whenMs) {
    const store = readStore();
    store.guilds[gid] = store.guilds[gid] || {};
    store.guilds[gid][uid] = store.guilds[gid][uid] || {};
    store.guilds[gid][uid][rid] = { startAt: whenMs, lastTick: whenMs };
    writeStore(store);
  }

  /**
   * Minutos completos transcurridos desde el último corte. El corte avanza SOLO por los minutos
   * devueltos: los segundos sobrantes se acumulan para el siguiente cobro en lugar de perderse.
   */
  function popElapsedMinutes(gid, uid, rid, nowMs) {
    const store = readStore();
    const t = store.guilds[gid]?.[uid]?.[rid];
    if (!t || !t.startAt) return 0;
    const last = t.lastTick || t.startAt;
    const mins = Math.max(0, Math.floor((nowMs - last) / 60000));
    if (mins > 0) {
      t.lastTick = last + mins * 60000;
      writeStore(store);
    }
    return mins;
  }

  function clearTimer(gid, uid, rid) {
    const store = readStore();
    if (store.guilds[gid]?.[uid]?.[rid]) {
      delete store.guilds[gid][uid][rid];
      writeStore(store);
    }
  }

  return { ensureTimer, setStart, popElapsedMinutes, clearTimer };
}

const defaultStore = createRoleTimeStore(path.join(__dirname, '..', '..', 'data', 'role_time.json'));

module.exports = { ...defaultStore, createRoleTimeStore };
