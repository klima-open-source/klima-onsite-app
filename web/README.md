# Klima Onsite

App instalable (PWA) para los reportes de obra de los residentes, **por voz**: una sola pantalla con
la obra, un botón grande de AUDIO, FOTO, ENVIAR y los cuatro renglones de qué contar. Tres reportes
al día —mañana, mediodía y tarde—, que el servidor ubica por la hora de Bogotá, con o sin señal.

- **Claude marca qué renglones se dijeron** y cuáles faltan; corregir es grabar otro audio. Groq
  transcribe. Nunca se bloquea un envío.
- **Un mensaje por obra y día** en el hilo de Discord, que se completa con cada reporte, con fotos,
  notas de voz y el **sello de ubicación** (en obra, fuera de obra, sin ubicación) que solo ve la
  oficina.
- **Una obra por persona**, asignada en `/asignaciones` y con historia; regionales para los líderes.
- **Tablero** por momentos para la oficina, comparación con Solarverso (copiado una vez al día) y
  **reporte de oficina** lunes, miércoles y viernes hacia las obras (`/avisos`).
- **Recordatorios al celular** por momento y de oficina, una **racha** de días completos bajo los
  reportes de hoy y la **tabla de la semana** (`/ranking`), y registro de uso (`/uso`).
- Se instala desde el navegador (tarjeta «Instalar» al abrirla) y guarda todo en el teléfono hasta
  que vuelve la señal.

Arquitectura, modelo de datos y glosario: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).
Operación diaria de la oficina: [`docs/operacion.md`](./docs/operacion.md).
Reglas para trabajar en el repo: [`AGENTS.md`](./AGENTS.md).

## Arrancar en local

Sin proyecto de Supabase ni servidor de Discord, con todo simulado en tu máquina
(`brew install postgresql postgrest`). El _local stack_ (`scripts/local-stack/`) levanta un Postgres
desechable con las migraciones reales, PostgREST delante y un gateway que simula auth, archivos y
Discord:

```sh
bun install
./scripts/local-stack/start.sh          # terminal 1: base de datos real + auth/archivos/Discord simulados
cp .env.example .env                    # terminal 2, y pon en .env:
#   NUXT_SUPABASE_URL=http://127.0.0.1:54321
#   NUXT_SUPABASE_KEY=local
#   NUXT_DISCORD_API_URL=http://127.0.0.1:54321/discord/api
#   NUXT_DISCORD_BOT_TOKEN=local-bot-token
bun run dev
```

Usuarios de prueba (contraseña `demo1234`): `residente@demo.test`, `otro@demo.test`,
`nuevo@demo.test` (sin obra), `coordinador@demo.test`, `calidad@demo.test`, `lider@demo.test` y
`admin@demo.test`. Lo que se "publicó" en Discord se ve en
`http://127.0.0.1:54321/discord/messages`.

Groq y Claude no se simulan: sin `NUXT_GROQ_API_KEY` y sin acceso a Claude los reportes se guardan
igual, solo que sin revisión. Para probar la revisión localmente pon `NUXT_GROQ_API_KEY` y
`NUXT_ANTHROPIC_API_KEY` en `.env`. El funcionamiento sin señal, las notificaciones y la tarjeta de
instalación solo existen en el build de producción: `bun run build && bun run preview`.

## Variables de entorno

Cada una se lee en un solo punto (`runtimeConfig` en `nuxt.config.ts`); `.env.example` las lista sin
valores. **Privada** = solo el servidor; **pública** = llega al navegador por diseño. Ninguna se
commitea.

| Variable                                                                                                                           | Tipo    | Para qué sirve                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `NUXT_SUPABASE_URL`                                                                                                                | Privada | URL del proyecto de Supabase                                                                               |
| `NUXT_SUPABASE_KEY`                                                                                                                | Privada | Clave publicable (anon). Nunca la `service_role`                                                           |
| `NUXT_DISCORD_BOT_TOKEN`                                                                                                           | Privada | Token del bot de la empresa (Edubot); sin él los reportes se guardan pero no se publican                   |
| `NUXT_DISCORD_SECURITY_CHANNEL_ID`                                                                                                 | Privada | Canal privado de auditoría O&M (`#oym-seguridad`, ≤ 3 personas): alertas, resumen diario y cabeza del registro. Vacío: las alertas se guardan y no se publican. Nunca un hilo de granja |
| `NUXT_SOLARVERSO_USERNAME`, `NUXT_SOLARVERSO_PASSWORD`                                                                             | Privada | Cuenta de solo lectura de Solarverso (cronograma y coordenadas de las obras); opcionales                   |
| `NUXT_GROQ_API_KEY`                                                                                                                | Privada | Transcribe las notas de voz; sin ella no hay revisión y el audio va a Discord tal cual                     |
| `NUXT_AI_GATEWAY_API_KEY`                                                                                                          | Privada | Claude por el AI Gateway de Vercel; en Vercel se deja vacía (usa el token OIDC del proyecto)               |
| `NUXT_ANTHROPIC_API_KEY`                                                                                                           | Privada | Alternativa: llave de Anthropic directa (tiene prioridad sobre el gateway)                                 |
| `CRON_SECRET`                                                                                                                      | Privada | Lo que Vercel envía a la tarea programada. **Debe ser igual a `NUXT_CRON_SECRET`**                         |
| `NUXT_CRON_SECRET`                                                                                                                 | Privada | El mismo valor, como lo lee la app para aceptar la tarea de recordatorios                                  |
| `NUXT_VAPID_PRIVATE_KEY`                                                                                                           | Privada | Firma cada notificación                                                                                    |
| `NUXT_PUBLIC_VAPID_PUBLIC_KEY`                                                                                                     | Pública | Con ella se suscribe el navegador a las notificaciones                                                     |
| `NUXT_REMINDER_BOT_EMAIL`, `NUXT_REMINDER_BOT_PASSWORD`                                                                            | Privada | Cuenta robot con la que la tarea consulta quién falta ([ADR 0002](./docs/adr/0002-recordatorios-robot.md)) |
| `NUXT_NATIVE_REPORT_ENABLED`, `NUXT_NATIVE_MIN_VERSION`                                                                            | Privada | App nativa: interruptor global del reporte nativo (por defecto activo; además cada persona necesita `native_report` en su `app_metadata`) y versión mínima `x.y.z` desde la que no se le pide actualizar |
| `NUXT_CEDULA_PEPPER` | Privada | Acceso por cédula: pimienta de la huella de la cédula, al menos 32 caracteres, con respaldo. Sin ella `/claim` responde 500 (`docs/operacion.md`, «Acceso por cédula: encendido») |
| `NUXT_DEVICE_ACCOUNTS_ENABLED`, `NUXT_DEVICE_CAPTCHA_REQUIRED` | Privada | Acceso por cédula: la cuenta anónima del teléfono, apagada salvo el valor literal `true`; y si exige el token del CAPTCHA (por defecto sí; solo `false` lo deja de exigir) |
| `NUXT_PUBLIC_AUTH_ENABLED`, `NUXT_PUBLIC_AUTH_PASSWORD_ENABLED`, `NUXT_PUBLIC_AUTH_GOOGLE_ENABLED`, `NUXT_PUBLIC_GOOGLE_CLIENT_ID` | Pública | Métodos de inicio de sesión disponibles                                                                    |
| `NUXT_AUTH_COOKIE_DOMAIN`, `NUXT_AUTH_COOKIE_SECURE`, `NUXT_AUTH_COOKIE_MAX_AGE`, `NUXT_AUTH_COOKIE_SAMESITE`                      | Privada | Cookies de sesión (`SECURE=true` en producción; duran 30 días por defecto)                                 |

Valores como la URL de la API de Discord o de Solarverso, el modelo de Claude o el asunto VAPID
tienen un valor por defecto en `nuxt.config.ts` y solo se cambian para pruebas. Sin las variables de
recordatorios no sale ningún recordatorio y el resto de la app funciona igual.

Las llaves VAPID se generan una sola vez con `bunx web-push generate-vapid-keys`; el secreto del
cron, con `openssl rand -hex 32`.

## Verificación

```sh
bun run lint         # sin errores
bun run typecheck    # cero errores
bun run test         # Vitest
./scripts/test-db.sh # si tocaste supabase/: reglas de acceso (RLS) contra un Postgres desechable
SKIP=20261130130000 ./scripts/test-db.sh   # las mismas, sin la limpieza (producción hasta aplicarla)
```

## Scripts

```sh
bun run dev          # servidor de desarrollo (puerto 3000)
bun run build        # build de producción
bun run typecheck    # nuxt typecheck + service worker
bun run lint         # ESLint
bun run format       # Prettier
bun run test         # Vitest
```

## Despliegue (Vercel + Supabase)

Requiere HTTPS: sin él el teléfono no da cámara, micrófono, GPS, notificaciones ni modo sin señal.

1. **Primero la base, después el código.** Aplica las migraciones nuevas de `supabase/migrations/`
   en Supabase **antes** de desplegar: el código nuevo llama funciones y columnas que el código
   viejo no necesita, y un despliegue sin ellas falla. Solo la primera vez, aplica también
   `supabase/seed.sql`. Las de este lanzamiento (`040000`–`120000`) tienen orden, respaldo y
   comprobaciones propias, y el código se despliega solo después de la última. La limpieza,
   `20261130130000_drop_legacy`, **no** va en el lanzamiento: se aplica días después, cuando ningún
   teléfono use la app anterior; el código funciona con y sin ella. Todo en
   [`docs/operacion.md`](./docs/operacion.md#desplegar-el-rediseño-migrar--desplegar--drop_legacy).
2. **Usuarios.** Crea cada persona en Authentication, ponle el rol en `app_metadata`
   (`residente`, `lider_regional`, `calidad` o `admin`; `coordinador` sigue valiendo) y asígnale su
   obra en `/asignaciones`. Para los
   recordatorios, crea además la cuenta robot con `{"role": "robot_recordatorios"}`. Paso a paso en
   [`docs/operacion.md`](./docs/operacion.md).
3. **Variables en Vercel** (nunca en el repo), según la tabla de arriba. Con el bot de Discord y
   Supabase la app ya reporta; Groq y Claude activan la revisión; el resto activa recordatorios.
   **`CRON_SECRET` y `NUXT_CRON_SECRET` llevan el mismo valor**: Vercel solo manda el secreto a la
   tarea si existe una variable llamada exactamente `CRON_SECRET`, y la app lo compara con
   `NUXT_CRON_SECRET`.
4. **AI Gateway.** Para usar Claude sin guardar llave, habilita AI Gateway en el equipo de Vercel y
   deja `NUXT_AI_GATEWAY_API_KEY` y `NUXT_ANTHROPIC_API_KEY` vacías.
5. **Despliega** (`bun run build` lo hace Vercel). La función del servidor pide 300 s
   (`nitro.vercel.functions.maxDuration` en `nuxt.config.ts`), el máximo de Hobby con _Fluid
   compute_ (activo por defecto en proyectos nuevos; _Settings → Functions_). Si el despliegue
   rechaza ese `maxDuration`, activa Fluid compute.
6. **Revisa las tareas programadas** en el panel de Vercel, _Cron Jobs_: deben aparecer
   `/cron/reminders/manana` (13:30 UTC, 8:30 a. m. Colombia), `/cron/reminders/mediodia` (17:30 UTC,
   12:30 p. m.) y `/cron/reminders/tarde` (22:00 UTC, 5:00 p. m.), de lunes a sábado;
   `/cron/office-reminders` (20:00 UTC, 3:00 p. m.) los lunes, miércoles y viernes;
   `/cron/solarverso` (9:00 UTC, 4:00 a. m.) y `/cron/oym-sweep` (10:30 UTC, 5:30 a. m.: el barrido de
   visitas de O&M), todos los días. En _View Logs_ la primera corrida
   debe responder 200; un 401 es un secreto desigual. Los crons solo corren en producción y, en el
   plan Hobby, con hasta una hora de desfase.
