# 🌌 LCO Bot (Yujin) - Discord Community & Economy Platform

Bot integral de Discord para gestión comunitaria avanzada, diseñado con arquitectura modular de alto rendimiento sobre **Discord.js v14**, **Canvas 2D**, **Zod** y **Winston**. Integra sistemas de rachas de actividad con tarjetas visuales en tiempo real, perfiles personalizables, economía virtual, niveles por experiencia, moderación robusta con auditoría y un motor de **Hot Reload en caliente**.

---

## 🚀 Características Principales

### 🔥 1. Sistema de Rachas de Actividad (Activity Streaks)
- **Seguimiento Diario**: Incremento automático de racha por actividad en mensajes con control de huso horario y cálculo preciso de medianoche.
- **6 Niveles de Fuego (Flame Tiers)**:
  - 🕯️ **Chispa Inicial** (1+ días): Inicio del fuego sin beneficios adicionales.
  - ⚡ **Llama Eléctrica** (3+ días): +5% XP pasivo, cash drop de 500 monedas.
  - 🔥 **Fuego Vivo** (7+ días): +10% XP pasivo, 10% descuento en tienda, insignia especial y 1,500 monedas.
  - 💎 **Llama Diamante** (14+ días): +15% XP pasivo, 15% descuento en tienda, insignia y 5,000 monedas.
  - 🌟 **Fuego Cósmico** (30+ días): +25% XP pasivo, 20% descuento en tienda, insignia y 15,000 monedas.
  - 👑 **Fénix Legendario** (60+ días): +35% XP pasivo, 25% descuento en tienda, insignia y 50,000 monedas.
- **Protección con Ítem Congelador (`congelador`)**: Consume automáticamente un congelador del inventario para preservar la racha si el usuario no chatea durante un día.
- **Recordatorios Inteligentes por DM (`/streak alertas`)**: Notificación automática 3 horas antes de la medianoche local para avisar que la racha está en riesgo.
- **Generador de Tarjetas Canvas 2D en Alta Definición**:
  - Avatar circular con borde de color temático dinámico.
  - Renderizado vectorial de iconos de fuego y estado de protección diario.
  - Barra de progreso de racha con porcentaje hacia el siguiente nivel.
  - Pastillas de beneficios activos (+% XP, % Descuento, Congeladores en inventario).
  - Firma dinámica en el pie de página con el nombre del bot.
- **Estudio Global de Personalización (`/streak customizar` o `/racha customizar`)**:
  - **Plantillas y Wallpapers Temáticos**:
    - 🔥 **Fuego Infernal** (`inferno`): Llamas y brasas ardientes en primer plano (`#FF4500`).
    - 👑 **Fénix Dorado** (`phoenix_gold`): Destellos ardientes dorados y aura resplandeciente (`#FFA502`).
    - 🖤 **Obsidiana Minimal** (`dark_obsidian`): Relieve y geometría 3D de obsidiana profunda (`#747D8C`).
    - ⚡ **Cyberpunk Neon** (`cyberpunk`): Resplandor cian futurista (`#00E5FF`).
    - 🌌 **Aurora Boreal** (`aurora`): Auroras boreales nocturnas (`#2ED573`).
    - 🔮 **Galaxia Cósmica** (`cosmic`): Nebulosa cósmica y polvo estelar (`#9B59B6`).
    - 🌸 **Sakura Flame** (`sakura_blaze`): Pétalos de cerezo suaves (`#FF78AE`).
    - ⬛ **Fondo Oscuro por Defecto** (`none`): Gradiente oscuro nativo optimizado.
  - **Wallpapers por URL Propia**: Desbloqueable para Boosters del Servidor, Nivel 5+ o Racha de 7+ días.
  - **Ajuste de Opacidad**: Selector interactivo de opacidad (30%, 50%, 65%, 80%, 100%).
  - **Colores de Acento Personalizados**: Código `#RRGGBB` o automático según el nivel/plantilla.
  - **Persistencia Global**: La configuración de la tarjeta se guarda globalmente y se refleja en todos los servidores donde opere el bot.

---

### 🎨 2. Estudio y Tarjetas de Perfil (`/profile` & `/profileset`)
- **Visualización en Canvas**: Perfil gráfico con avatar, nivel actual, rango, barra de XP, monedas, título personalizado, rol destacado e insignias equipadas.
- **Personalización Interactiva (`/profileset`)**:
  - Títulos y lemas personalizados de hasta 32 caracteres.
  - Paletas de color temáticas y colores hexadecimales personalizados.
  - Galería de wallpapers predefinidos o imágenes externas validadas.
  - Ajuste de opacidad de fondo para garantizar legibilidad.

---

### 🔄 3. Sistema de Hot Reload y Control de Reinicio
- **Recarga en Caliente en Memoria (Hot Reload)**:
  - Watcher en tiempo real que escucha cambios en `src/commands/`, `src/commands_shared/`, `src/prefixCommands/`, `src/services/`, `src/constants/` y `src/utils/`.
  - Purga la caché interna de `require` y recarga los módulos al instante **sin desconectar el bot de Discord ni reiniciar el proceso**.
  - Sincronización inteligente con la API de Discord (`syncSlashCommands`): Compara el hash SHA-256 de las definiciones de comandos y solo realiza llamadas REST si la estructura de comandos cambió, protegiendo contra rate limits.
- **Reinicio Controlado de Proceso (`pnpm dev`)**:
  - Acotado estrictamente a los archivos troncales (`src/index.js`, `.env`, `package.json`, `config/default.json`, `src/events/`).
  - Los archivos de datos JSON (`data/`, `src/data/`), logs y documentación están excluidos de reinicios para evitar bucles.
- **Comandos de Mantenimiento para Administradores**:
  - `/reload` (o `&reload`): Recarga comandos, servicios y utilidades en caliente (con opción `sync_discord` para forzar sincronización con Discord).
  - `/restart` (o `&restart`): Reinicia el proceso del bot de manera segura y controlada con confirmación visual.
- **👑 Panel Exclusivo para Dueño y Desarrollador (`OWNER_ID`, `DEVELOPER_ID` en `.env`)**:
  - `/host` (o `&host`): Monitoreo integral en tiempo real de la máquina anfitriona / VM Ubuntu (CPU cores/load, RAM usada/libre con barras de progreso, almacenamiento en disco, proceso Node.js RSS/Heap, Uptime y ping).
  - `/logs` (o `&logs`): Visor de incidentes que filtra y formatea los **15 errores y advertencias más recientes** (`error.log` / `combined.log`) con opciones de filtro (`all`, `error`, `warn`).
  - `/dev` (o `&dev`): Suite unificada con subcomandos `status`, `host`, `logs`, `eval` (con protección de tokens/secretos), `reload`, `restart`, `eco` y `loan`.

---

### 🛡️ 4. Seguridad, Moderación y Auditoría
- **Comandos Administrativos Seguros**:
  - `/ban` y `/unban`: Baneo y desbaneo seguro con registro de motivos.
  - `/kick`: Expulsión controlada con validación de jerarquías de roles.
  - `/timeout`: Aislamiento temporal con soporte para duraciones legibles (ej. `10m`, `1h`, `1d`).
  - `/warn`: Sistema de advertencias a miembros con persistencia y embeds detallados.
  - `/clear`: Purga masiva de mensajes (hasta 100 mensajes) con filtros de canal.
- **Sistemas de Seguridad Automática**:
  - **Automod** (`messageCreate_automod`): Detección y filtrado de contenido indebido.
  - **Auditoría de Mensajes** (`messageDelete_audit`, `messageUpdate_audit`): Registro de mensajes eliminados o editados en canales de auditoría.
- **Protección de Jerarquía de Roles**: Validación centralizada en `canBotManageRole` para impedir que se asignen roles superiores al del bot o roles administrados por integraciones externas.

---

### 🔗 5. Roles por Estado Personalizado (Presence Status Roles)
- **Detección en Tiempo Real (`presenceStatusRoles`)**: Asigna automáticamente un rol exclusivo cuando un usuario incluye un enlace o texto promocional del servidor (ej. `.gg/lco`) en su estado personalizado de Discord (`ActivityType.Custom`).
- **Protección contra Pérdida por Desconexión (Offline/Invisible Guard)**: Cuando un usuario se desconecta o pasa a modo invisible, el bot preserva sus roles intactos.
- **Tiempo de Gracia de 10 Segundos**: Si el usuario retira el enlace, se activa un temporizador de gracia de 10 segundos antes de revocar el rol, cancelándose de inmediato si el usuario reincorpora el enlace.
- **Resolución Segura de Miembros**: Fallback con `fetch` dinámico para miembros no cacheados tras reinicios.
- **Beneficios Vinculados**: Otorga **+25% de bono de XP pasivo** y computa el tiempo activo para completar misiones diarias (`role_time`).
- **Gestión de Memoria y Apagado Limpio**: Control de cooldown por usuario con auto-limpieza TTL y cancelación de temporizadores en *Graceful Shutdown*.

---

### 💰 6. Economía, Préstamos y Recompensas
- **Monedas y Transacciones**: Consulta de balance (`/balance`, `/bal`), transferencias entre usuarios (`/transfer`), ranking económico (`/ecotop`), compras en tienda (`/buy`, `/shop`) y sistema bancario con depósito y retiro (`/bank deposit`, `/bank withdraw`).
- **🏦 Sistema de Préstamos Bancarios (`/loan` & `&loan`)**:
  - **Solicitud Inmediata (`/loan take <cantidad>`)**: Préstamos de 500 a 100,000 monedas depositados al instante en la billetera.
  - **Amortización Flexible (`/loan repay <cantidad|all>`)**: Pagos parciales o liquidación total (`all`) con recálculo atómico de deuda.
  - **Consulta de Estado (`/loan status`)**: Información de monto principal, saldo pendiente con intereses, tasa diaria actual, días acumulados y advertencias de penalización.
  - **Tasa de Interés Escalonada Diaria**:
    - Días 1 a 3: **5%** diario (inicio accesible).
    - Días 4 a 6: **8%** diario (primer incremento).
    - Días 7 a 10: **12%** diario (urgencia).
    - Día 11+: **18%** diario (tasa máxima de mora).
  - **🛡️ Techo Máximo de Deuda ($2.5\times$)**: La deuda nunca excederá $2.5\times$ el principal solicitado; al alcanzar el techo, los intereses se congelan automáticamente.
  - **Sistema de Penalizaciones Automáticas**:
    - **Nivel 1** (Deuda $\ge 1.5\times$): Advertencia visual en perfil, balance y estado.
    - **Nivel 2** (Deuda $\ge 2.0\times$): Reducción del **50% en ganancias** de `/work` y `/fish`.
    - **Nivel 3** (Deuda $\ge 2.5\times$): Reducción del **75% en ganancias** de `/work` y `/fish` + congelamiento de intereses en el techo máximo.
  - **Scheduler Automático de 24 Horas Idempotente**: Aplica intereses individualmente cada 24 horas por préstamo, evitando duplicaciones por reinicios del bot, con catch-up seguro y *graceful shutdown*.
- **Trabajo y Actividades**:
  - `/work` (`&work`): Trabajo remunerado cada 4 horas (con mensajes aleatorios y penalización por mora).
  - `/fish` (`&fish`): Pesca deportiva cada 1 hora con caña de pescar adquirible en `/buy`.
- **Juegos de Casino y Duelos**:
  - `/reactduel` (`&reactduel`): Duelo interactivo de reflejos 1v1 con botones de confirmación, retardo aleatorio y medición en milisegundos.
  - `/blackjack` (`&blackjack`): Blackjack vs Bot con botones interactivos y soporte híbrido slash/prefijo.
  - `/ruleta` (`&ruleta`): Ruleta europea con animación por color (rojo/negro/verde) o número exacto (x36).
  - `/slots` (`&slots`): Tragamonedas clásico con combinaciones y multiplicadores especiales.
  - `/coinflip` (`&coinflip`): Cara o cruz con animación en tiempo real.
  - `/crash` (`&crash`): Multiplicador ascendente con retiro en tiempo real y selector de objetivo.
- **Recompensas e Incentivos**:
  - `/daily`: Recompensa diaria con tarjeta visual, tracker semanal de racha, vista previa de la próxima recompensa y panel interactivo de misiones.
  - Cofres misteriosos con insignias aleatorias (`/chest buy`, `/chest open`, `/chest balance`). Las insignias repetidas se canjean por monedas (`/chest canjear`) y hay garantía de rareza épica o mejor cada 30 cofres.
  - Tienda de insignias y boosts (`/badgeshop`).
- **🛍️ Tienda por categorías (`/shop`, `/buy`)**: Boosts y packs de XP, objetos de inventario, **roles temporales** que el staff configura (`/shopadmin rol-agregar|rol-quitar|lista`, vencen solos) y renovar misiones. Los roles con permisos de administración o moderación no pueden venderse.
- **📈 Monedas por nivel y por voz**: Subir de nivel paga lo mismo por mensajes, reacciones y voz (`base + perLevel × nivel`, con tope; por defecto 100 + 10 por nivel, máx. 1,000) y la voz ahora también paga monedas (3 por minuto activo, reducidas si estás sordo/solo; el Booster suma su bonus). Ajustable en `config.levelUpCoins` (`base`, `perLevel`, `max`) y `config.voiceCoinsPerMinute`. La curva de XP vive en `src/constants/levelCurve.js`.
- **🎯 Misión "enlace en el estado"**: el tiempo con el rol de estado se acredita cada 10 minutos mientras lo conservas (antes solo al perderlo y el evento no se cargaba, así que la misión no se podía completar). Reconoce los roles de `/statusrole`.
- **🔁 Fondo propio y Boosters**: al dejar de boostear se guarda y retira el fondo con imagen propia (si no tienes Pase ni racha de 360 días); si vuelves, se restaura. Título, colores y galería no se tocan.
- **💎 Beneficios de Booster (`/boostperks`)**: XP +20 %, monedas +50 % (mensajes, `/work`, `/fish`), `/daily` +25 % y 10 % extra de descuento en la tienda. Ajustable en `config.boosterPerks` (`enabled`, `xpBonus`, `coinBonus`, `dailyBonus`, `shopDiscount`). Al dejar de boostear se retira el color exclusivo.
- **🪙 Moneda con icono propio (`/coinicon`)**: `/coinicon subir` crea el emoji del servidor (o usa tu propia imagen) y reemplaza 🪙 en los mensajes del bot; `/coinicon restablecer` vuelve al emoji genérico.
- **🎁 Rol de agradecimiento (`/statusrole`)**: `/statusrole estado @rol [enlace]` otorga un rol a quien lleve el enlace del servidor (o variantes equivalentes) en su estado, y `/statusrole tag @rol` a quien muestre el tag del servidor. Se retira al quitarlo, pero **nunca** por estar invisible.
- **🖼️ Fondo de perfil propio (`/fondo`)**: Boosters y rachas de 360+ días lo usan gratis; el resto puede comprar el **Pase de Fondo** (pago único con Stripe, `/fondo comprar`). Gestión manual del staff con `/fondoadmin`.

---

## 📁 Estructura del Proyecto

```text
LCOBOT/
├── .env.example                # Plantilla de variables de entorno
├── config/
│   └── default.json            # Configuración base del bot y servidor
├── context/                    # Recursos visuales y referencias de contexto
├── data/                       # Almacenamiento persistente local (JSON)
├── docs/                       # Documentación técnica y reportes (ver ARQUITECTURA-HIBRIDA.md)
├── native/                     # Andamiaje híbrido (fase 0): Rust, Go y contratos; no se carga en producción
│   ├── contracts/              # Vectores dorados, ABI y esquema SQLite compartidos por JS, Rust y Go
│   ├── rust/                   # Workspace de Cargo: yujin-core (lógica pura) + yujin-node (N-API)
│   └── go/                     # Biblioteca C compartida (token de pago HMAC)
├── logs/                       # Logs generados por Winston
├── src/
│   ├── index.js                # Punto de entrada principal y Gateway Discord
│   ├── commands/               # Comandos Slash agrupados por categoría
│   │   ├── admin/              # ban, kick, timeout, warn, clear, reload, restart, etc.
│   │   ├── config/             # leveladmin, ecoadmin, serverconfig
│   │   ├── economy/            # balance, pay, shop, leaderboard, daily
│   │   ├── games/              # blackjack, ruleta, slots, coinflip, crash
│   │   ├── profile/            # profile, profileset
│   │   └── utility/            # streak, racha, help, ping
│   ├── commands_shared/        # Comandos híbridos (Slash + Prefix)
│   ├── prefixCommands/         # Comandos legacy ejecutables con prefijo '&'
│   ├── constants/              # Colores, temas de perfil y plantillas de racha
│   ├── database/               # Conectores y gestores de base de datos
│   ├── events/                 # Eventos de Discord (mensajes, miembros, voz, auditoría)
│   ├── loaders/                # Loader de comandos y watcher de Hot Reload
│   ├── middleware/             # Validaciones previas a ejecución
│   ├── services/               # Lógica de negocio desacoplada
│   │   ├── audit/              # Servicios de auditoría
│   │   ├── automod/            # Servicios de moderación automática
│   │   ├── economy/            # Servicio central de economía y transacciones
│   │   ├── giveaways/          # Gestor de sorteos
│   │   ├── level/              # Servicio de niveles, XP y roles
│   │   ├── profile/            # Estudio y personalizador de perfiles
│   │   └── streak/             # Motor de rachas, generador Canvas y personalizador
│   ├── native/                 # Puente tolerante hacia los módulos nativos (YUJIN_NATIVE=off por defecto)
│   ├── tools/                  # Herramientas de mantenimiento y backups automáticos
│   └── utils/                  # Utilidades comunes, seguridad URL, canvas y embeds
│       └── __tests__/          # Suite de pruebas automatizadas colocalizadas
└── package.json                # Dependencias, scripts y configuración de pruebas
```

---

## 🛠️ Instalación y Configuración

### 1. Clonar el repositorio e instalar dependencias
```bash
git clone <URL_DEL_REPOSITORIO>
cd LCOBOT
pnpm install
```

### 2. Configurar variables de entorno
Crea un archivo `.env` en la raíz del proyecto basándote en `.env.example`:
```env
TOKEN=tu_token_de_discord_bot
CLIENT_ID=tu_application_client_id
GUILD_ID=tu_server_guild_id
DISABLE_HOT_RELOAD=false
```

**Pagos con Stripe (opcional).** Sin estas variables los pagos quedan desactivados y `/fondo comprar` avisa que no están disponibles:
```env
STRIPE_SECRET_KEY=sk_live_o_sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_live_o_pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
PAYMENT_LINK_SECRET=cadena_aleatoria_de_32_o_mas_caracteres
PUBLIC_BASE_URL=https://pay.tudominio.com
PAYMENT_TRUST_PROXY_HOPS=1
```
Apunta el webhook de Stripe a `PUBLIC_BASE_URL/webhook/stripe` con los eventos `checkout.session.*`, `charge.refunded` y `charge.dispute.created`. `PAYMENT_TRUST_PROXY_HOPS` es el número de proxies de confianza delante del bot (p. ej. Azure); con `0` el límite de peticiones usa la IP del socket.

### 3. Scripts Disponibles

- **Modo Desarrollo (con Hot Reload y reinicio estricto de troncales)**:
  ```bash
  pnpm dev
  ```
- **Modo Producción**:
  ```bash
  pnpm start
  ```
- **Ejecución de Pruebas Automatizadas**:
  ```bash
  pnpm test
  ```
- **Módulos nativos (opcional, experimental)**: compilar y probar el andamiaje Rust/Go requiere `rustup`, Go y un compilador de C. Sin ellos el bot funciona igual con JavaScript. Ver [`docs/ARQUITECTURA-HIBRIDA.md`](docs/ARQUITECTURA-HIBRIDA.md).
  ```bash
  pnpm native:build
  pnpm native:test
  ```

---

## 🧪 Pruebas Automatizadas

El proyecto utiliza el test runner nativo de Node.js (`node --test`), garantizando validaciones de:
- Compatibilidad con el diario de pagos de préstamos v1: el fixture `src/services/economy/__tests__/fixtures/legacy-loan-payment-v1.json` se genera con `node scripts/generateLegacyLoanFixture.js` (ejecuta el servicio real hasta dejar un pago pendiente; **no** son datos de producción).
- Carga y recarga en caliente de comandos y watchers (`commandLoader`).
- Filtro estricto de archivos para evitar reinicios por JSONs o temporales (`shouldTriggerHotReload`).
- Sincronización hash SHA-256 de comandos con Discord API (`syncSlashCommands`).
- Validación y normalización de URLs externas y seguridad contra SSRF (`urlSafety`).
- Renderizado de tarjetas Canvas en alta definición y manejo de niveles máximos (`streakCard`).
- Jerarquía de roles y asignación segura (`roleValidation`).
- Roles automáticos por estado personalizado de Discord con protección offline y tiempo de gracia (`presenceStatusRoles`).
- Persistencia atómica de JSON y protección contra duplicidad de recompensas (`grantOnce`).
- Validación de esquemas con Zod (`schema.js`) y logging centralizado con Winston (`logger`).
- Middleware de Rate Limiting y Cooldowns con limpieza TTL (`rateLimit.js`).
- Capa de abstracción de base de datos y repositorios (`src/database/`).
- Sistema balanceado de niveles de texto y voz con tops global, semanal y diario (`src/services/level/`).
- Autenticación centralizada de Dueño y Desarrollador desde variables `.env` (`staffAuth.js`).
- Monitoreo en tiempo real de hardware de la VM Ubuntu/Linux (`hostMonitor.js`).
- Extracción, orden y filtrado de incidentes y advertencias (`logReader.js`).
- Compatibilidad dual completa en comandos Slash (`/`) y Prefijo (`&`).
- Contratos entre JavaScript, Rust y Go con vectores dorados generados desde la implementación de producción, y esquema SQLite del libro de pagos (`src/native/__tests__/`).

Ejecución de la suite completa:
```bash
pnpm test
# o directamente:
pnpm exec node --test "src/**/__tests__/*.test.js"
```
*Resultado: 58 pruebas pasando al 100%.*

---

## 📜 Reglas de Arquitectura y Buenas Prácticas

1. **Persistencia Centralizada**: Nunca escribir directamente en archivos JSON dentro de `data/` o `src/data/` desde comandos o eventos sueltos; toda mutación debe canalizarse por sus respectivos servicios (`economyService`, `levelService`, `profileStore`).
2. **Idempotencia de Recompensas**: Toda recompensa o evento repetitivo debe validarse mediante `grantOnce` o claves compuestas `guild:user:event` para evitar duplicaciones.
3. **Seguridad y Validación**: Validar tipos de datos, permisos de usuario y jerarquía del bot antes de guardar cambios o ejecutar acciones administrativas.
4. **Diseño Visual Consistente**: Todos los mensajes del bot deben utilizar las utilidades de `src/utils/embedFactory.js` para mantener coherencia estética.
5. **Doble Compatibilidad Obligatoria**: Todo comando debe implementar tanto `execute(interaction, client)` para Slash como `executePrefix(message, args, client)` para prefijo `&`.
6. **Protección de Credenciales y `.env`**: Jamás acceder directamente al archivo `.env`; utilizar `process.env` en runtime y sanitizar secretos en salidas de diagnóstico.

---

## 👥 Contribución y Mantenimiento

Para realizar cambios en el proyecto:
1. Asegúrate de que los archivos de negocio residan en `src/services/` o `src/utils/`.
2. Verifica que las pruebas sigan pasando con `pnpm test`.
3. Comprueba la sintaxis de JavaScript antes de desplegar con `node --check src/index.js`.

---

## 🔒 Licencia y Términos de Uso

**Propietario y Confidencial (All Rights Reserved)**

Este proyecto es de **uso estrictamente privado y propietario**. Queda terminantemente prohibido su uso, copia, reproducción, modificación, distribución, sublicenciamiento o despliegue para cualquier fin (comercial o no comercial) sin la autorización previa y por escrito del autor.

Para más detalles, consulta el archivo [`LICENSE`](./LICENSE).


