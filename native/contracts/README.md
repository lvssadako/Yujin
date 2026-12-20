# Contratos nativos

Fuente de verdad **neutral al lenguaje** para las funciones que tienen (o tendrán) una versión en Rust o en Go además de la de JavaScript. Ningún binario se carga en producción todavía (fase 0 de [`docs/ARQUITECTURA-HIBRIDA.md`](../../docs/ARQUITECTURA-HIBRIDA.md)).

## Cómo funciona

1. La implementación **de referencia es la de JavaScript** que hoy corre en producción.
2. `node scripts/generateContractVectors.js` la ejecuta con muchas entradas y guarda entradas → salidas en `vectors/*.json`.
3. Rust (`cargo test`), Go (`go test`) y Node (`src/native/__tests__/contract.test.js`) leen **los mismos** vectores y deben reproducirlos exactamente.
4. Si alguien cambia la fórmula en JS, la prueba de contrato falla hasta que los vectores se regeneren a propósito (`pnpm native:vectors`), y entonces fallan Rust y Go hasta que se actualicen. Ninguna implementación se desvía en silencio.

```text
native/contracts/
├── abi.json                  # versión del ABI y dominio garantizado
├── vectors/
│   ├── xp-curve.json         # xpToNext: niveles 0..2000 + muestras hasta 1.000.000
│   ├── level-up-coins.json   # levelUpCoinReward
│   ├── voice-coins.json      # voiceCoinReward
│   └── payment-token.json    # createPaymentToken / verifyPaymentToken
└── schema/
    └── payments.sql          # esquema SQLite del futuro libro de pagos (solo contrato)
```

## Funciones del contrato (ABI 1)

| Función | Implementación de referencia (JS) | Rust (N-API) | Go (C ABI) |
| --- | --- | --- | --- |
| `xpToNext(level)` | `src/constants/levelCurve.js` | `xpToNext` | — |
| `levelUpCoinReward(newLevel, levelsGained, cfg)` | `src/services/economy/levelEconomy.js` | `levelUpCoinReward` | — |
| `voiceCoinReward(elapsedSec, activityMult, cfg)` | `src/services/economy/levelEconomy.js` | `voiceCoinReward` | — |
| `createPaymentToken` / `verifyPaymentToken` | `src/services/payments/paymentToken.js` | — | `yujin_payment_token_create` / `yujin_payment_token_verify` |

## Reglas

### Dominio
Cada función garantiza paridad **solo dentro de su dominio** (ver `abi.json` y el campo `domain` de cada vector). Fuera de él el binario no se llama: los adaptadores de `src/native/index.js` (`createEconomy()`, `createPaymentTokens()`) devuelven el resultado de la implementación JS. Así las entradas raras (`NaN`, cadenas, números enormes) se comportan exactamente como hoy.

### Números y redondeo
- Todo número que cruza la frontera es un `f64` de JS o un entero que cabe en un entero seguro de JS (≤ 2^53).
- `xpToNext` usa `Math.round(200 * Math.pow(level + 1, 1.4))`. `Math.round` redondea las mitades hacia +∞ y `f64::round` de Rust las aleja de cero; para valores positivos coinciden. La paridad de `pow` entre V8 y la biblioteca matemática de Rust se comprueba para **todos** los niveles del dominio (0..1.000.000) en cada ejecución de las pruebas.
- `voiceCoinReward` multiplica en el mismo orden que JS (`minutos * porMinuto * multiplicador`). Rust no fusiona multiplicaciones, así que el resultado es idéntico bit a bit.
- `null` en un vector significa `NaN` ("valor no finito"): el binario aplica el valor por defecto igual que `clampNumber()` en JS.

### Cadenas
- UTF-8, terminadas en NUL en la frontera C; **no pueden contener NUL ni sustitutos sin pareja** (el adaptador usa JS si los hay).
- La longitud mínima del secreto de pagos (32) se mide en **unidades UTF-16**, igual que `String.length` de JS. Go las cuenta explícitamente.

### Errores en la frontera C (Go)
- Los resultados `>= 0` son éxito o veredicto (`verify`: 0 válido, 1 formato, 2 firma, 3 caducado).
- Los resultados `< 0` son errores: `-1` argumento inválido, `-2` secreto demasiado corto, `-3` búfer pequeño, `-9` error interno.
- **Nunca** se devuelve memoria reservada por Go: quien llama pasa un búfer y su capacidad. Un pánico de Go se captura y se convierte en `-9`; jamás cruza la frontera.

### Versionado
- `abi.json#abi` se sube solo cuando cambia la firma o el significado de una función exportada.
- Rust (`yujin_core::ABI_VERSION`), Go (`abiVersion`) y el puente (`ABI_VERSION`) deben coincidir con él; hay pruebas que lo exigen. El puente descarta cualquier binario cuyo ABI no coincida y usa JS.

### Datos nuevos: SQLite
`schema/payments.sql` fija el esquema del futuro libro de pagos y sus reglas de integridad (una orden pendiente por usuario y producto, una sesión de Stripe por orden, eventos de Stripe deduplicados por id). Hoy solo se carga en memoria dentro de `src/native/__tests__/payments-schema.test.js`, que además importa un libro real generado por `orderStore` para comprobar que el esquema representa los datos de producción.

## Comandos

```bash
pnpm native:vectors          # regenerar vectores desde la implementación JS
pnpm native:build            # compilar Rust y Go en native/dist/
pnpm native:test             # vectores al día + cargo test + go test + pruebas de contrato en Node
```

En CI (`.github/workflows/native.yml`) las pruebas se ejecutan con `--strict`: un binario ausente es un fallo, no una omisión.
