# Arquitectura híbrida Node + Rust + Go

Estado: **fase 0 (andamiaje y contratos)**. Nada de lo descrito aquí corre en producción todavía: el bot sigue siendo 100 % Node y los módulos nativos solo se cargan en las pruebas. Este documento fija hacia dónde va el proyecto, cómo se conectan las piezas y qué reglas evitan que la migración rompa la economía.

> Las prioridades de [`AGENTS.md`](../AGENTS.md) siguen mandando: estabilidad, seguridad, experiencia de usuario, mantenibilidad y, al final, estética. Una pieza nativa solo entra si mejora alguna de las cuatro primeras sin empeorar las demás.

## 1. Punto de partida

| Capa | Hoy | Tamaño aproximado (líneas, sin pruebas) |
| --- | --- | --- |
| Comandos (`src/commands`, `prefixCommands`, `commands_shared`) | slash `execute` + prefijo `executePrefix` | 11 400 |
| Eventos de Discord (`src/events`) | mensajes, voz, miembros, presencia, auditoría | 2 100 |
| Servicios (`src/services`) | economía, préstamos, pagos, perfiles, rachas, tienda, imágenes | 7 300 |
| Utilidades (`src/utils`) | JSON seguro, embeds, canvas, seguridad de URLs | 3 800 |
| Adaptadores (`src/database`) | existen, **no se usan en producción** | 200 |

Persistencia: archivos JSON en `data/`, escritos con `jsonStore.writeJsonAtomic` y protegidos por `economyLock` (algoritmo de la panadería, solo síncrono, publicado por renombrado de archivos). Pagos: libro propio (`orders.json`), servidor HTTP del webhook de GitHub reutilizado para Stripe (`PORT`, 3000 por defecto), tarjetas con `@napi-rs/canvas` (que ya es un módulo nativo escrito en Rust).

## 2. Reparto objetivo

| Lenguaje | Responsabilidad | Ejemplos de candidatos |
| --- | --- | --- |
| **Node** | Puerta de entrada de Discord (`discord.js`), comandos, eventos, permisos, mensajes y embeds. **No se mueve.** | todo `src/commands`, `src/events`, `src/loaders` |
| **Rust** | Cómputo puro y render: sin E/S de red, con entradas y salidas bien definidas. | curva de XP y monedas (fase 0, prueba de concepto), tarjetas (`dailyCard`, `streakCard`, perfil), validación y descarga segura de imágenes (`imageService`, protección SSRF) |
| **Go** | Bordes de red y orquestación: servidores HTTP, webhooks, planificadores, reconciliación. | borde de pagos (`paymentHttp`, verificación de firma), token de pago HMAC (fase 0, prueba de concepto), reconciliador de Stripe |
| **SQLite (WAL)** | Datos nuevos que necesiten integridad transaccional. | libro de pagos (esquema en `native/contracts/schema/payments.sql`), después economía y préstamos |

Lo que **no** se migra por migrar: la lógica de comandos, los textos y el formato visual. Esa es la parte donde más cambia el producto y donde Node rinde mejor.

## 3. Cómo se conectan

```text
Node (discord.js, comandos, eventos)
 │
 ├── src/native/index.js ── carga tolerante + adaptadores con la firma de las funciones JS
 │        ├─ Rust  → native/dist/yujin_node.node      (N-API, napi-rs: se carga con require)
 │        └─ Go    → native/dist/libyujin_go.so/.dll  (biblioteca C compartida, vía koffi)
 │
 └── implementación JS de referencia (siempre presente)
```

- **Rust** se compila como `cdylib` con `napi-rs` y se carga con `require()` igual que `@napi-rs/canvas`. La lógica vive en `yujin-core` (sin Node, se prueba con `cargo test`) y `yujin-node` es solo la capa de conversión de tipos.
- **Go** se compila con `-buildmode=c-shared` y se carga con [`koffi`](https://koffi.dev) (dependencia opcional). La frontera es un ABI C mínimo: cadenas UTF-8 terminadas en NUL, búferes de salida reservados por Node, resultados negativos para errores. Go nunca devuelve memoria propia y un pánico nunca cruza la frontera.
- **Carga tolerante.** `loadNative()` nunca lanza: si falta el binario, el ABI no coincide o no está `koffi`, esa parte queda en `null`, se registra un aviso y el bot usa la implementación JS.
- **Interruptor** `YUJIN_NATIVE`: `off` (por defecto, no carga nada), `auto` (carga lo que haya y avisa de lo que falte) y `on` (igual, pero registra errores y `requireNative()` lanza si falta algo, pensado para arranques que exijan los binarios).
- **Dominio garantizado.** Los adaptadores `createEconomy()` y `createPaymentTokens()` llaman al binario solo con entradas dentro del dominio del contrato; cualquier otra entrada (`NaN`, cadenas, números gigantes) va a JS. Así el comportamiento en los bordes no cambia.
- **Sin rutas configurables.** Los binarios se buscan únicamente en `native/dist/`; no existe una variable de entorno para cargar bibliotecas de otro sitio.

### Medición de la fase 0 (indicativa, una sola máquina Linux x64, Node 22)

| Operación | JS | Nativo |
| --- | --- | --- |
| `xpToNext` (2 millones de llamadas) | ~140 ms | ~134 ms (Rust vía N-API) |
| `createPaymentToken` (100 000 llamadas) | ~132 ms | ~6 600 ms (Go vía koffi, ≈ 66 µs por llamada) |

Conclusiones que condicionan las fases siguientes:

1. Las funciones de la fase 0 son **prueba de que la cañería funciona**, no una mejora de rendimiento: son demasiado pequeñas para compensar el cruce de frontera.
2. Llamar a una función exportada de Go desde el hilo de Node (un hilo que Go no creó) es caro por llamada. Go en proceso solo tiene sentido con trabajo **grueso** (una llamada que haga mucho), nunca con funciones diminutas llamadas en bucle.
3. Si el papel de Go es el borde de red (servidor HTTP, webhooks, planificadores), el diseño natural es un **proceso aparte** (sidecar) que haga su propia E/S y hable con Node por un socket local: no cruza la frontera en cada operación. Los contratos de `native/contracts` no dependen del transporte, de modo que pasar de biblioteca a proceso aparte no obliga a reescribir las pruebas. Esta decisión se revisa antes de la fase 2.

## 4. Datos

- **Lo heredado no se toca:** `economy.json`, `loans.json`, `levels.json`, `profile.json`, `config.json`, `loan-payments.json`, `role_time.json`, `orders.json`… siguen siendo propiedad exclusiva de Node mientras no se migren uno por uno.
- **Lo nuevo va a SQLite en modo WAL** (`journal_mode=WAL`, `synchronous=FULL` para dinero, `foreign_keys=ON`): integridad por restricciones de la base (una orden pendiente por usuario y producto, una sesión de Stripe por orden, eventos deduplicados por id) en lugar de por convención.
- **Un solo escritor por conjunto de datos.** `economyLock` es un protocolo de bloqueo de archivos escrito para Node; **no es compatible con otro lenguaje** y no debe reimplementarse en Rust o Go. Por eso la economía y los préstamos (fase 4) solo se mueven *después* de pasar a SQLite, nunca compartiendo los JSON entre dos runtimes.
- **Migración de un conjunto de datos:** exportar JSON → SQLite con comprobación de recuentos y sumas, periodo de lectura en paralelo, corte, y el JSON se conserva como respaldo. El esquema de pagos ya se prueba contra un libro real generado por `orderStore` (`src/native/__tests__/payments-schema.test.js`).

## 5. Contratos

Resumen; el detalle está en [`native/contracts/README.md`](../native/contracts/README.md).

- La referencia es la implementación JS de producción; los vectores (`native/contracts/vectors`) se **generan** desde ella con `pnpm native:vectors`.
- Rust, Go y Node leen los mismos vectores. Si JS cambia sin regenerarlos, falla la prueba de contrato; si se regeneran, fallan Rust y Go hasta actualizarlos.
- Paridad solo dentro del dominio declarado en `abi.json`; versión de ABI comprobada en tiempo de carga.
- Redondeo y orden de operaciones de coma flotante documentados (por ejemplo, `Math.round` frente a `f64::round`). La curva de XP se compara con JS para **todos** los niveles de 0 a 1 000 000 en cada ejecución.

## 6. Hoja de ruta

| Fase | Contenido | Criterio para pasar a la siguiente |
| --- | --- | --- |
| **0 — Andamiaje y contratos** (esta) | Estructura `native/`, vectores, puente tolerante, esquema SQLite, CI Linux + Windows, documentación. Producción intacta. | CI en verde en Linux y Windows; `pnpm test` y `pnpm audit` limpios |
| **1 — Rust: render y descarga segura de imágenes** | `dailyCard`, `streakCard`, perfil y `imageService` (SSRF) detrás del adaptador, con JS como respaldo y comparación de imágenes de referencia | misma salida visual aprobada; benchmark que muestre ganancia real; despliegue de binarios resuelto |
| **2 — Go: borde de pagos y webhooks** | Decidir biblioteca o proceso aparte (ver la medición); mover la verificación de firma y el servidor HTTP; Node conserva la lógica de cumplimiento | pruebas de firma y reintentos de Stripe en modo de prueba, fuera de este entorno |
| **3 — Libro de pagos en SQLite** | `orders.json` → SQLite (escritor único), con migración verificable | recuentos y sumas idénticos; lectura en paralelo sin diferencias |
| **4 — Economía y préstamos** | Núcleo de economía y préstamos sobre SQLite; los comandos siguen en Node | sin pérdidas ni duplicados en pruebas con el fixture v1 de préstamos y datos reales de la VM |

Cada fase conserva la implementación JS y el interruptor `YUJIN_NATIVE` hasta que la siguiente haya pasado una ejecución en paralelo ("sombra") sin diferencias.

## 7. Compilar y probar

Requisitos comunes: Node 22, `pnpm@11.24.0`, `rustup` (cadena estable) y Go ≥ 1.21 **con un compilador de C** para cgo.

| | Linux / macOS | Windows |
| --- | --- | --- |
| Rust | `rustup` | `rustup` con el destino MSVC (Visual Studio Build Tools con "Desarrollo para el escritorio con C++") |
| Go + cgo | `gcc` o `clang` | MinGW-w64 (`gcc`) en el `PATH`, o la variable `CC` |

```bash
pnpm install
pnpm native:build     # compila Rust y Go en native/dist/ (omite lo que falte y lo explica)
pnpm native:test      # vectores al día, cargo test, go vet + go test, pruebas de contrato en Node
pnpm test             # suite completa; las pruebas nativas se omiten con motivo si no hay binarios
```

Sin `--strict` un compilador ausente se avisa y se omite (el bot sigue con JS). El CI usa `--strict` y la variable `YUJIN_NATIVE_TESTS=required`: allí un binario ausente es un fallo.

`go test` no detecta cambios en los vectores (viven fuera del módulo); `pnpm native:test` usa `-count=1` por eso.

Las compilaciones de Windows **no se pueden comprobar desde el entorno de desarrollo en la nube** (Linux): se verifican en el CI (`.github/workflows/native.yml`, `windows-latest`). En la última ejecución ese flujo compiló Rust (MSVC) y Go (cgo con MinGW-w64 GCC 15.2), pasó `cargo test`, `go test`, las 17 pruebas de contrato sin omitir ninguna y la suite completa (554 pruebas). Eso demuestra que el andamiaje funciona en Windows con las herramientas del runner; en cada equipo de desarrollo sigue haciendo falta tener instaladas las herramientas de la tabla anterior.

Nota de Windows: Git puede entregar los archivos con saltos de línea CRLF. Las comprobaciones de los vectores los normalizan antes de comparar.

## 8. Despliegue (pendiente de decidir en la fase 1)

Hoy producción no necesita nada de esto: `buildRelease` no copia `native/` y ningún código de producción llama al puente. Antes de activar cualquier pieza nativa hay que decidir **dónde se compilan los binarios**: en CI y se distribuyen con el release (lo recomendado, no exige herramientas en la VM) o en la propia VM (exigiría Rust, Go y un compilador de C instalados allí). Esa decisión y el cambio correspondiente en `scripts/buildRelease.js` forman parte de la fase 1.

## 9. Plan de reversa

- Fase 0: basta con no definir `YUJIN_NATIVE` (valor por defecto `off`); no cambió ningún formato de datos.
- Fases siguientes: poner `YUJIN_NATIVE=off` devuelve el bot a las implementaciones JS, que se conservan. Un conjunto de datos migrado a SQLite se restaura desde su respaldo JSON, por eso el JSON no se borra hasta cerrar la fase.

## 10. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| cgo y el compilador de C en Windows (MinGW) | CI en Windows obligatorio (verde en la fase 0); carga tolerante; alternativa de proceso aparte para Go |
| Coste por llamada de Go en proceso (≈ 66 µs medido) | solo trabajo grueso en proceso; borde de red como proceso aparte |
| Diferencias de redondeo entre V8 y Rust/Go | vectores + barrido completo del dominio; dominio acotado; JS fuera de él |
| Binarios distintos por plataforma y dependencia de `koffi` | `koffi` opcional con binarios precompilados; ABI versionado; JS como respaldo |
| Dos runtimes escribiendo el mismo JSON | prohibido: un escritor por conjunto de datos; SQLite para lo nuevo |
| Más superficie de ataque (dependencias de Cargo y Go) | `Cargo.lock` versionado, `cargo build --locked`, Go solo con biblioteca estándar, revisión en cada actualización |
| Complejidad prematura | cada fase exige un beneficio medido; sin él, la pieza se queda en JS |

## 11. Qué no está verificado todavía

- Compilación y carga en la **VM de Azure** y en el equipo de desarrollo concreto con Windows (el CI de `windows-latest` sí está en verde).
- Rendimiento real de las piezas grandes (render, imágenes): la fase 0 solo midió funciones pequeñas.
- Despliegue de binarios en producción (sección 8).
