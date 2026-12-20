-- Esquema SQLite del futuro libro de pagos (fase 3 de docs/ARQUITECTURA-HIBRIDA.md).
--
-- ESTADO: solo contrato. Hoy los pagos siguen en data/payments/orders.json (src/services/payments/orderStore.js)
-- y NADA lee ni escribe este esquema en producción; la prueba de contrato lo carga en memoria para garantizar
-- que es válido y que las reglas de integridad que hoy impone el bloqueo de archivos las impone la base de datos.
--
-- Equivalencias con orderStore.js:
--   orders.json → orders          entitlements → entitlements        events (eventId → ts) → processed_events
--
-- Cómo debe abrirse (por quien lo use, no es parte del esquema porque son ajustes de conexión):
--   PRAGMA journal_mode = WAL;       -- se guarda en el archivo; lectores no bloquean al escritor
--   PRAGMA synchronous = FULL;       -- es dinero: un corte de luz no puede perder un pago confirmado
--   PRAGMA foreign_keys = ON;        -- es por conexión
--   PRAGMA busy_timeout = 5000;
-- Un solo proceso escritor (el bot). Las lecturas desde otros procesos son seguras gracias a WAL.
--
-- Convenciones: tiempos en milisegundos desde la época (igual que Date.now() en JS); identificadores de
-- Discord como TEXT (no caben con seguridad en un entero de JS); dinero siempre en centavos enteros.

CREATE TABLE schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT, WITHOUT ROWID;

INSERT INTO schema_meta (key, value) VALUES ('schema_version', '1');

CREATE TABLE orders (
  id                TEXT    PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  guild_id          TEXT    NOT NULL CHECK (length(guild_id) BETWEEN 5 AND 25 AND guild_id NOT GLOB '*[^0-9]*'),
  user_id           TEXT    NOT NULL CHECK (length(user_id)  BETWEEN 5 AND 25 AND user_id  NOT GLOB '*[^0-9]*'),
  product_id        TEXT    NOT NULL CHECK (length(product_id) BETWEEN 3 AND 40 AND product_id NOT GLOB '*[^a-z0-9_]*'),
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  currency          TEXT    NOT NULL CHECK (length(currency) = 3 AND currency = lower(currency)),
  status            TEXT    NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'flagged', 'refunded', 'disputed')),
  flag_reason       TEXT,
  session_id        TEXT,
  payment_intent_id TEXT,
  created_at        INTEGER NOT NULL,
  expires_at        INTEGER NOT NULL CHECK (expires_at > created_at),
  paid_at           INTEGER,
  reversed_at       INTEGER,
  -- Un pago confirmado siempre deja constancia de cuándo se pagó.
  CHECK (status <> 'paid' OR paid_at IS NOT NULL),
  CHECK (status NOT IN ('refunded', 'disputed') OR reversed_at IS NOT NULL)
) STRICT, WITHOUT ROWID;

-- Como mucho una orden pendiente por usuario y producto (hoy lo garantiza ensurePendingOrder bajo bloqueo).
CREATE UNIQUE INDEX orders_one_pending_per_product
  ON orders (guild_id, user_id, product_id) WHERE status = 'pending';

-- Una sesión de Stripe pertenece a una sola orden.
CREATE UNIQUE INDEX orders_session ON orders (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX orders_payment_intent ON orders (payment_intent_id) WHERE payment_intent_id IS NOT NULL;
CREATE INDEX orders_user ON orders (guild_id, user_id, created_at DESC);
CREATE INDEX orders_pending_scan ON orders (created_at) WHERE status = 'pending';

CREATE TABLE entitlements (
  guild_id   TEXT    NOT NULL,
  user_id    TEXT    NOT NULL,
  product_id TEXT    NOT NULL,
  -- NULL cuando la concede el staff a mano (source = 'staff:<id>').
  order_id   TEXT    REFERENCES orders (id),
  source     TEXT    NOT NULL CHECK (source = 'stripe' OR source GLOB 'staff:[0-9]*'),
  granted_at INTEGER NOT NULL,
  revoked_at INTEGER,
  PRIMARY KEY (guild_id, user_id, product_id),
  CHECK ((source = 'stripe') = (order_id IS NOT NULL))
) STRICT, WITHOUT ROWID;

-- Deduplicación de eventos de Stripe: insertar el id es el "ya lo procesé". Si el INSERT choca,
-- el evento es un duplicado y no debe volver a acreditar nada (regla de idempotencia de AGENTS.md).
CREATE TABLE processed_events (
  event_id     TEXT    PRIMARY KEY,
  processed_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX processed_events_age ON processed_events (processed_at);
