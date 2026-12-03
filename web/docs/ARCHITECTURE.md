# Arquitectura — Klima Onsite

## Qué es

Una app web instalable en el teléfono (PWA) para que los residentes de obra reporten **por voz**,
tres veces al día —**mañana, mediodía y tarde**—, con o sin señal. Una sola pantalla: la obra
arriba («0054 · Magangué Occidente»), los cinco puntos de qué contar («Qué se logró», «Qué sigue»,
«Personal», «Materiales y equipos», «Qué los frena»), un botón grande de
**AUDIO**, **FOTO** y **ENVIAR**. Claude lee lo dicho, guarda los datos del reporte y marca cada
renglón como dicho o faltante; corregir es grabar otro audio.

El servidor es la autoridad de lo que antes adivinaba el teléfono: el **momento** y el **día** salen
de la hora de Bogotá de la primera captura, y el **sello de ubicación** (en obra, fuera de obra, sin
ubicación) de la posición de ese momento. Cada persona tiene **una obra**, asignada por un
administrador y con historia. Las obras que comparten sitio —tres minigranjas una al lado de la otra,
cada una con su hilo— forman un **terreno**: quien tiene una obra cubre las de su terreno, graba un
solo reporte por momento y ese reporte sale en el hilo de cada una. Cada obra tiene **un mensaje de
Discord por día**, que se completa con cada reporte de su terreno. La oficina ve un tablero por
momentos, envía avisos y su **reporte de oficina** de lunes, miércoles y viernes, y cada quien ve su
**racha** y la **tabla de la semana**.

## Qué no hace (todavía)

- No sigue el GPS con la app cerrada, ni le muestra ni le pregunta nada de ubicación al residente.
- No deja elegir el momento ni la obra en la pantalla: el momento sale de la hora, la obra de la
  asignación.
- No edita campo por campo lo que Claude entendió: la corrección es otro audio.
- No genera el resumen semanal ni sabe de festivos u obras paradas (ni los recordatorios ni la
  tabla de la semana).
- No sincroniza entre teléfonos lo que aún no se ha enviado: la cola vive en cada dispositivo.
- No recupera contraseñas por correo (no hay SMTP): un admin la restablece
  ([`operacion.md`](./operacion.md)).
- Los roles y el hilo de Discord de una obra se cambian en Supabase; obras, terrenos, regionales y
  líderes, en `/asignaciones`.
- No junta sola en un terreno una obra nueva que llega de Solarverso: llega sola y un admin la junta.

## Stack y por qué

| Pieza      | Elección                                                                            | Por qué                                                                              |
| ---------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Frontend   | Nuxt 4 + TypeScript + Tailwind + shadcn-vue, desde `sole-open-source/nuxt-template` | Estándar Unergy                                                                      |
| Backend    | Rutas de Nuxt (`server/api/`) + Supabase                                            | Hay secretos e integraciones; sin procesos largos, y cinco tareas programadas cortas |
| Voz        | Groq (Whisper large v3 turbo) transcribe; Claude lee y revisa                       | Transcripción rápida y barata en español; Claude saca los datos y marca lo que falta |
| Avisos     | Web Push (VAPID) + Vercel Cron                                                      | Notificación en el celular, sin app nativa ni servicio de mensajería                 |
| Cronograma | Solarverso (Sun Factory), copiado una vez al día a la base                          | Dueño del cronograma, suministros y trámites; la app nunca lo espera para reportar   |
| Datos      | Supabase Postgres con RLS, Supabase Auth y Storage                                  | Datastore por defecto; permisos por obra y por regional en la base                   |
| Sin señal  | Service worker propio + IndexedDB + localStorage                                    | Único modo de que la app abra y guarde sin red                                       |

Decisión y desviaciones: [`adr/0001-stack.md`](./adr/0001-stack.md). Recordatorios y su cuenta
robot: [`adr/0002-recordatorios-robot.md`](./adr/0002-recordatorios-robot.md).

## Cómo viaja un reporte

```
Teléfono                                   Servidor (Nitro)                 Servicios
────────                                   ────────────────                 ─────────
AUDIO / FOTO / texto ─► outbox (IndexedDB)
                 │  con señal, tras cada captura
                 ├─ POST /api/reports ─────────► saveReport ─────────────► Postgres (RPC submit_report:
                 │                                                           día, momento y sello)
                 ├─ POST /api/reports/:id/media ► saveReportMedia ───────► Storage + report_media
                 ├─ POST /api/reports/:id/review ► reviewReport ─┬───────► Groq (transcribe)
                 │      ◄── renglones dichos y faltantes         ├───────► Claude (extrae y marca)
                 │                                               └───────► RPC apply_report_extraction
                 └─ POST /api/reports/:id/publish ► publishReport ───────► Discord (mensaje del día
                    (al tocar ENVIAR)                  ├─ record_day_message    en el hilo de cada obra
                                                       ├─ record_site_day_message  del terreno, editado)
                                                       └─ record_media_posts
```

1. **Captura.** Con el primer audio, foto o texto, la app crea en la bandeja de salida un reporte
   mínimo (id, obra, hora de la primera captura, ubicación). El reporte es «el que se está
   grabando» hasta que se envía o queda 30 minutos sin capturas; su momento es el de su primera
   captura, también si se envía después (uno grabado a las 10:58 y enviado a las 11:03 es de la
   mañana).
2. **Con señal**, después de cada captura la entrada se sincroniza: guarda el reporte, sube el
   archivo y pide la **revisión** (una foto sola no se revisa: no hay nada que escuchar). Cada audio
   o foto nuevo se agrega al mismo reporte y la revisión vuelve a leer todo junto.
3. **La base decide** al guardar (`submit_report`): el **momento** (antes de las 11:00, mañana; de
   11:00 a 14:59, mediodía; desde las 15:00, tarde, en Bogotá), el **día** y el **sello** contra el
   sitio de la obra. Una hora del teléfono más de 10 minutos en el futuro se guarda con la hora del
   servidor (y se conserva la del teléfono); nunca se rechaza un reporte por el reloj ni por no
   tener ubicación. Lo que mande la app vieja en `kind` y `reportDate` se ignora.
4. **ENVIAR** marca la entrada como terminada. Siempre se puede enviar, falte lo que falte.
5. **Publicar.** Cada reporte publica. Cada obra tiene **un mensaje de texto por día**
   (`project_day_messages`), que se vuelve a escribir con todos los reportes del día de su terreno
   cada vez que llega uno, en el orden de la oficina: momento, residente, hora y sello; qué van a
   hacer y qué hicieron; problemas y logros; gente, faltas y horas extra. Las fotos y notas de voz
   de cada reporte van en mensajes aparte, justo debajo. Si el día no cabe en 2.000 caracteres, se
   abrevian primero los reportes más viejos y el tablero lo muestra completo. En un terreno de
   varias obras, el reporte sale igual **en el hilo de cada obra que tenga hilo** —primero el de su
   obra, luego las otras por código—, cada una con su propio mensaje del día
   («**0055 · Magangué Occidente 2** (con 0054 y 0056) — lunes 30 de noviembre») y su propia copia de
   los archivos. Cada hilo se escribe y se comprueba por su cuenta: si uno falla, los otros salen
   igual, el reporte no cuenta como publicado y el teléfono reintenta, y el reintento no repite nada
   de lo que ya salió. Un hilo de **otra** obra en el que el bot no puede escribir (Discord responde
   403 o 404 al publicar) se salta y queda en el registro; el reporte cuenta como publicado cuando
   está en todos los hilos a su alcance, y el siguiente reporte del terreno lo vuelve a intentar. El
   hilo de su propia obra cuenta como siempre. Una obra que sale del terreno mientras el reporte se
   publica se deja de escribir, y el teléfono oye «reintenta», nunca «no». Solo si ninguna obra del
   terreno tiene hilo, no sale en ninguna parte.

**Sin señal.** Nada se pierde: audios, fotos, texto y ENVIAR esperan en la bandeja. No hay revisión;
la pantalla lo dice en una sola franja («Sin señal. Se guarda y se envía solo.») y la lista de qué
contar sigue visible. Al volver la señal (o al abrir la app; en Chrome de Android, incluso con la
app cerrada) la cola retoma desde el paso en que quedó.

**Entradas abandonadas.** Si el residente cierra la app entre el audio y ENVIAR, la entrada se
considera terminada sola **30 minutos** después de la última captura (`ABANDONED_AFTER_MINUTES`) y
se publica la próxima vez que se abra la app. El reporte y sus archivos ya están en la base desde
que se sincronizaron, así que el tablero lo ve al momento.

**Reasignación.** Lo grabado para la obra anterior entra completo —reporte, archivos, revisión y
publicación— durante 15 días después de terminar la asignación (`can_report_in`); lo que quedó a
medias no se continúa en la obra nueva. Pasados 15 días el reporte queda en el teléfono como
rechazado, con «Reintentar».

Cada paso se puede repetir sin duplicar nada: el id del reporte se genera en el teléfono, un
archivo ya subido se da por bueno, cada mensaje a Discord lleva un `nonce` derivado de su contenido
(el del día, de la obra y el día; el de los archivos, de los archivos y, fuera de la obra del
reporte, de la obra del hilo), cada hilo en que sale un archivo queda anotado
(`report_media_posts`) y cada archivo guarda su `discord_message_id` cuando ya está en todos. Discord
solo reconoce un `nonce` unos minutos; lo anotado es lo que impide repetir un archivo en un hilo
cuando el reintento llega horas después. Si Groq o Claude fallan, el reporte queda guardado sin
datos estructurados (`extraction_failed`), el mensaje cae al texto transcrito o al audio, y la
revisión se reintenta antes de publicar. Nunca se bloquea el envío.

**El navegador nunca habla con Supabase ni con Discord.** Todo pasa por `server/api/*` con la
sesión del usuario (cookies httpOnly). El servidor llama a Supabase con el token de ese usuario,
nunca con la `service_role`, así que las políticas RLS deciden qué filas alcanza cada quien. La
única excepción de identidad es la cuenta robot de las tareas programadas (ver más abajo).

## Revisión con Claude

`POST /api/reports/:id/review` (`server/utils/report-review.ts`; el prompt y el parser, puros, en
`features/reports/extraction.ts`; la respuesta, en `review.ts`; los renglones, en `checklist.ts`).

**Qué extrae**, en una sola llamada y como JSON validado con zod: actividades (estado, avance %,
motivo), personal por empresa y cargo, problemas (bloqueos nuevos y resueltos), logros, ausencias,
horas extra y notas. El clima, la charla de seguridad, el plan de mañana y los incumplimientos de
contratistas dejaron de extraerse con los cuatro renglones; hoy la revisión vuelve a leer el clima,
la charla de seguridad y el plan de mañana (la tarde), pero el mensaje de Discord aún no los muestra
(la función que lo arma no los devuelve). Los incumplimientos de contratistas siguen sin extraerse. Lo que no cabe en un
límite se descarta fila por fila: una fila mala no cuesta las demás.

**Los cinco puntos.** Siempre en el mismo orden y con el mismo título corto («Qué se logró», «Qué
sigue», «Personal», «Materiales y equipos», «Qué los frena»); lo que cambia con el momento del día
es la frase que dice qué contar (`checklistLabel`, en `checklist.ts`). Los valores en el cable son
`trabajo`, `plan`, `asistencia`, `materiales` y `problemas_logros`: tres de ellos ya existían, y la
app guardada en los teléfonos ignora los que no conoce. Claude marca los que oyó cubiertos y los
datos solo pueden sumar: una lista con filas prueba su punto (`coverageOf`, según el momento).
Además lee el plan de mañana, el clima y la charla de seguridad a sus columnas, que ya existían. La
pantalla marca cada punto como dicho o faltante en el mismo sitio y, al terminar la revisión, la
línea de estado dice en una frase qué falta; un punto faltante nunca bloquea ENVIAR. No hay resumen
de «lo que entendimos», ni pregunta por responsable y fecha. La app no habla: solo el residente envía audio.
La respuesta conserva vacías las llaves que lee la app vieja guardada en los teléfonos (`prompt`,
`summary`, `plan`, `tomorrowPlan`, `unusablePhotoIds`).

**El reporte de seguridad y el del almacén** (`20261202080000`). Cada reporte tiene un tipo,
`report_type`: `obra` (residente, líder o admin), `sst` o `almacen`. Lo pone la base, por el rol de
quien envía (`stamp_report_type`, en cada insert), nunca por lo que diga el teléfono, y nunca rechaza
un reporte por eso. Misma tubería, mismo modelo, mismos parámetros y misma guarda de inyección; lo
que cambia es el lector (`extraction-safety.ts`, `extraction-store.ts`) y su lista (`checklistFor`):

- **Seguridad**, cinco puntos: `charla` (Charla), `proteccion` (Protección y permisos), `riesgos`,
  `incidentes` y `pendientes`. La charla va a `safety_topic` y `talk_attendees`; protección y
  riesgos, a `report_safety_observations` (`epp_faltante`, `permiso_faltante`,
  `condicion_insegura`, `acto_inseguro`, con descripción y área); cada incidente o casi accidente, a
  las notas con «Seguridad:», y un día tranquilo como «Sin incidentes.», sin esa marca (hasta los
  eventos de seguridad de TR.3); los pendientes, a `blockers` de motivo `seguridad_trabajo`, con
  responsable y fecha si se dijeron.
- **Almacén**, cuatro puntos: `movimientos`, `por_agotarse`, `esperado` y `novedades`. Los tres
  primeros quedan en las notas, una línea cada uno con su marcador («Movimiento:», «Por agotarse:»,
  «Llega:»), hasta los suministros de TR.3; lo que no cuadra es un bloqueo de motivo `seguridad`.

Cada tipo abre y cierra solo los bloqueos que le tocan, por cualquier camino: la obra abre y cierra
los de la obra; el SST, sus pendientes; el almacén abre solo los de orden público y no cierra
ninguno. La base lo exige con un disparador en `blockers` (`blockers_report_type_rule`, con
`report_may_open` y `report_may_close`): un reporte o una revisión que abra o cierre otro se
rechaza entero (22023, nunca un permiso negado), nunca se recategoriza. Por la app no se llega
ahí: `POST /api/reports` deja fuera lo que el tipo no puede tocar (`ownBlockers`), lo registra y
guarda el resto del reporte, porque un reporte de campo vale más que una referencia vieja a un
bloqueo; la revisión y `GET /api/projects` solo muestran los que el tipo de la persona puede
cerrar (`reasonsClosedBy`), y una revisión que la base rechace queda como revisión fallida: el
reporte sale igual. La pantalla de campo de la web elige la lista por el
rol (`reportTypeOf`).

**Reglas para no inventar.**

- Lo dictado o escrito por el residente va entre etiquetas y se trata como información, nunca como
  instrucciones.
- Lo que no se dijo queda vacío y su renglón no está cubierto: ni cifras, nombres, horas ni fechas
  inventados. Decir que no hubo algo («nadie faltó») sí lo cubre.
- Si un audio corrige a otro, vale el último.
- Pasados 2 días desde que el reporte llegó, una revisión solo cambia lo guardado si aún no tiene
  extracción o llegó algo después de la última (`extraction_is_open`); si no, lo guardado se queda.

**Ruido y audios vacíos.** Se filtra en tres capas, de la más barata a la más cara:

1. **Transcripción** (`transcription.ts`). Se descarta cada tramo cuya confianza de Whisper
   (`avg_logprob`) está por debajo de −0,45, y los segmentos enteros que son lo que Whisper inventa
   sobre silencio, viento o maquinaria («Gracias por ver el video», «Subtítulos realizados por la
   comunidad de Amara.org»…). Los umbrales se midieron con voces sintéticas y hay que calibrarlos
   con los audios reales del piloto.
2. **Texto mínimo** (`review.ts`). Si entre todos los audios quedan menos de 15 letras y dígitos
   (`MIN_SPOKEN_CHARS`) y no hay texto escrito, no se llama a Claude, no se guarda nada y la
   pantalla pide repetirlo.
3. **`sin_reporte`.** Si lo que queda no habla de la obra, Claude responde solo
   `{"sin_reporte": true}`: se trata como no oído.

Si un audio no se pudo transcribir (Groq caído, lento o sin cupo), la revisión se registra como
fallida y se reintenta después. Si Groq rechaza el archivo mismo (vacío, demasiado corto o grande,
ilegible), el audio cuenta como uno en el que no se oyó nada y no se vuelve a enviar.

**Modelo y tiempos.** La revisión llama a Claude (Sonnet, `reviewModel`) por el AI Gateway de
Vercel (token OIDC del proyecto) o, si hay `NUXT_ANTHROPIC_API_KEY`, directo a Anthropic
(`server/utils/claude.ts`), con una sola oportunidad y 30 s como máximo. Cada reporte guarda cuántas
revisiones tuvo y cuánto tardó la última (`review_count`, `last_review_ms`). Cada llamada externa
tiene su propio tiempo máximo —Supabase 20 s, Discord 30 s, Groq 60 s, Solarverso 20 s— y la función
del servidor en Vercel, 300 s (`nitro.vercel.functions.maxDuration`).

## Ubicación y sello

- **Permiso.** La app no hace una pregunta propia ni muestra nada de ubicación: toma el GPS que el
  celular permita. Sin permiso todo funciona igual y el reporte queda «sin ubicación». Nunca se
  registra con la app cerrada.
- **Qué se guarda.** Cada audio y foto guardan la mejor lectura tomada mientras se capturaban
  (`report_media.latitude`, `longitude`, `accuracy_m`); el reporte guarda la del primer audio. Al
  abrir la app (como máximo cada 10 minutos) se guarda además un punto en `location_pings`.
- **Sello** (`site_status_of`, en la base, al guardar el reporte): **en obra** si está a 500 m o
  menos del sitio, o dentro de la precisión del GPS si esta es mayor (`max(500 m, precisión)`);
  **fuera de obra** si no; **sin ubicación** sin posición, sin sitio (o en 0, 0) o con una lectura
  de más de 2.000 m de error. Se guarda con la distancia (`reports.site_status`,
  `site_distance_m`). El sitio de cada obra viene de Solarverso (`projects.site_latitude`,
  `site_longitude`).
- **Dónde se ve.** Solo en la oficina: en el tablero, junto a la hora de cada momento, y en Discord
  («📍 En obra», «📍 A 4,2 km de la obra», «📍 Sin ubicación»). La tabla de la semana no lo mira:
  un reporte cuenta con el sello que tenga.
- **Base.** `location_pings` solo se escribe con `record_location_pings`, que toma quién y su nombre
  de la sesión; cada quien lee los suyos y los supervisores todos.

## Recordatorios

Tareas programadas de Vercel (`vercel.json`, `crons`) llaman de lunes a sábado a
`/cron/reminders/manana` (13:30 UTC, 8:30 a. m. de Colombia), `/cron/reminders/mediodia` (17:30 UTC,
12:30 p. m.) y `/cron/reminders/tarde` (22:00 UTC, 5:00 p. m.), y los lunes, miércoles y viernes a
`/cron/office-reminders` (20:00 UTC, 3:00 p. m.). La quinta, `/cron/solarverso`, copia Solarverso a
las 4:00 a. m. (9:00 UTC) todos los días. Las rutas (`server/routes/cron/`) están fuera de `/api`,
son públicas en el middleware de sesión y se autentican solas con `Authorization: Bearer
<CRON_SECRET>` (comparación en tiempo constante; sin secreto configurado no entra nadie).

Como a esa hora no hay sesión de nadie y la `service_role` está prohibida, la ruta inicia sesión
como una **cuenta robot** (`app_metadata.role = 'robot_recordatorios'`, sin obras ni supervisión)
cuyo único poder son funciones `security definer` que exigen ese rol:
`pending_moment_reminders`, `pending_office_reminders`, `claim_reminder_slots`,
`release_reminder_slots`, `forget_push_subscription` y `apply_solarverso_sync`. Cada persona se
reclama **antes** de enviar, así que una corrida doble no avisa dos veces. Una sola notificación por
persona, día y turno: a quien tiene una asignación vigente en una obra activa, real y en
construcción y no ha enviado el reporte de ese momento (cuenta aunque no esté publicado) —cada rol
en sus momentos: residente, líder y admin los tres; el SST mañana y tarde; el almacenista solo en la
tarde, si no envió el del día desde las 11:00—, y el de
oficina a los `admin` y líderes regionales que no lo han enviado ese día; solo a quien activó los
recordatorios (se ofrecen tras el primer reporte enviado, en el menú y, el de oficina, en
`/avisos`; en iPhone solo con la app instalada). Cada una caduca cuando termina su momento, y
tocarla solo trae la app al frente. Una corrida de un momento antes de que empiece (la mañana, a
las 5:00 a. m.) o en domingo no envía nada ni reclama a nadie. Decisión, límites, precisión de los horarios en Hobby y
rotación de secretos: [`adr/0002-recordatorios-robot.md`](./adr/0002-recordatorios-robot.md).

## Estructura de carpetas

```
app/
├── config/            app.ts (marca, zona horaria), navigation.ts, permissions.ts
├── core/              api, service, errors, logger, permissions (de la plantilla)
├── composables/       useAuth, useQuery… + useOutbox, useVoiceReport, useRecorder, useSiteLocation,
│                      useLocationPings, usePushReminders, useNotices, useUsage, useInstallApp,
│                      useOfflineReadiness, useProjects, useMyProject, useCompliance, useToday,
│                      useReportGuard, useSettling
├── features/
│   ├── auth/          de la plantilla
│   ├── assignments/   una obra por persona, terrenos (site.ts), regionales y «¿Cuál es tu obra?»
│   │                  (home.ts decide el inicio)
│   ├── reports/       el reporte por voz
│   │   ├── types.ts, schemas.ts, labels.ts   dominio y formas (zod), compartidas con el servidor
│   │   ├── moments.ts          el momento de una hora y el reloj del teléfono
│   │   ├── checklist.ts        los cuatro renglones
│   │   ├── extraction.ts       prompt de Claude y parser de su respuesta (puros)
│   │   ├── review.ts           renglones dichos y faltantes (puro)
│   │   ├── today.ts, report-screen.ts   el reporte en curso, los de hoy y lo que dice la pantalla
│   │   ├── location.ts, pings.ts   sitio de la obra y puntos al abrir la app
│   │   ├── board.ts            el tablero por momentos
│   │   ├── reminders.ts        texto, turnos y destino de los recordatorios
│   │   ├── outbox.ts           lógica de la cola de envío (pura, con puertos)
│   │   ├── discord-message.ts  el mensaje del día de una obra, con su terreno (puro)
│   │   ├── media.ts, photo.ts, recording.ts   adjuntos, compresión de fotos, grabación
│   │   ├── storage/outbox-idb.ts   la cola en IndexedDB
│   │   ├── services/           llamadas a /api/*
│   │   └── components/         ReportScreen (la pantalla) y sus piezas
│   ├── notices/       avisos y reporte de oficina (tipos, schemas, service, componentes)
│   ├── ranking/       la tabla de la semana y la racha (`compliance.ts`)
│   ├── schedule/      comparación con Solarverso
│   ├── usage/         eventos de uso (`events.ts`), resumen (`summary.ts`) y su service
│   └── install/       tarjeta de instalación (`install.ts` decide cuál mostrar)
├── pages/             index (el reporte), oficina, tablero, cronograma, ranking, avisos, uso,
│                      asignaciones, login (+ recuperar, nueva-clave), logout
├── plugins/           outbox, location y usage (.client.ts): envío automático, puntos y uso
└── utils/             date, string, device, duration, offline
server/
├── api/               projects, board, board/day, compliance, schedule, usage, location-pings,
│                      push-subscriptions, my-project, assignments/…, notices/…,
│                      reports/index.post, reports/[id]/{media,review,publish}.post
├── routes/cron/       reminders/[moment], office-reminders, solarverso (fuera de /api: con CRON_SECRET)
├── middleware/auth.ts sesión, renovación del token y guard de permisos
└── utils/
    ├── auth-api.ts            único archivo que conoce Supabase Auth
    ├── supabase.ts            transporte a PostgREST y Storage, con el token del usuario
    ├── reports-repository.ts, assignments-repository.ts, notices-repository.ts,
    │   usage-repository.ts    únicos que conocen tablas y funciones de la base
    ├── discord.ts, solarverso.ts, transcription.ts, claude.ts, web-push.ts   uno por servicio externo
    ├── report-review.ts, publish-report.ts   casos de uso: revisar y publicar un reporte
    ├── send-reminders.ts, reminder-bot.ts, send-notice.ts, sync-solarverso.ts
    └── api-error.ts, request.ts, guard.ts, cron-auth.ts
service-worker/        sw.ts: copia de la app, envío en segundo plano y toque de notificaciones
supabase/
├── migrations/        esquema, RLS y funciones
├── seed.sql           proyectos reales con su hilo de Discord
└── tests/             stubs.sql + legacy-*.sql (lo que encuentran las migraciones con paso de datos)
                       + access.sql (pruebas de acceso)
scripts/
├── test-db.sh         corre las pruebas de acceso en un Postgres desechable (SKIP=…, STOP_BEFORE=…)
└── local-stack/       Postgres + PostgREST + auth/storage/Discord simulados, para desarrollo
```

## Capas y dirección de dependencias

- `features/*/{types,schemas,labels}.ts` y los módulos puros de cada slice (`moments`, `checklist`,
  `extraction`, `review`, `today`, `board`, `reminders`, `outbox`, `discord-message`, `compliance`…)
  son **dominio puro**: no importan Vue, Nuxt, HTTP ni IndexedDB. Los usan el cliente y el servidor.
- `outbox.ts` define dos puertos, `OutboxStore` y `ReportsGateway`. Los implementan
  `storage/outbox-idb.ts` y `services/outbox-gateway.ts`. La lógica no sabe que existen.
- Los componentes y páginas no llaman a la API: usan los services a través de composables.
- En el servidor, los handlers validan, invocan y responden. Las consultas viven en
  `*-repository.ts`; la orquestación, en `report-review.ts`, `publish-report.ts`,
  `send-reminders.ts`, `send-notice.ts` y `sync-solarverso.ts`. Cada servicio externo (Discord,
  Groq, Claude, Solarverso, notificaciones) lo conoce un solo archivo.
- `server/` puede importar de `app/features/**` y `app/config/**`. Nunca al revés.

## Modelo de datos

| Tabla / columnas                                                              | Qué guarda                                                                                                                                                                                  | RLS                                                                                                                                                                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects`                                                                    | Obra: `code`, `name`, `discord_thread_id` (único), `active`, `is_test`, `region`, `solarverso_id`                                                                                           | Quien reporta en ella, el líder de su regional y quien lee todo; solo admin escribe                                                                                                            |
| `projects.site_latitude`, `site_longitude`                                    | Dónde está la obra (de Solarverso); las dos o ninguna                                                                                                                                       | Las de `projects`                                                                                                                                                                              |
| `projects.solarverso_snapshot`, `solarverso_synced_at`, `under_construction`  | Lo que dijo Solarverso en la última copia y si la obra está en construcción                                                                                                                 | Las de `projects`; solo `apply_solarverso_sync` las llena                                                                                                                                      |
| `projects.keeps_site_work`                                                    | Un admin la deja «Sigue en obra»: en construcción diga lo que diga Solarverso                                                                                                               | Las de `projects`; la escribe un admin (`set_keeps_site_work` desde `/asignaciones`, o directo, como cualquier columna de `projects`) o el operador por SQL; la copia de Solarverso la respeta |
| `projects.site_group`                                                         | El terreno: el mismo valor en las obras que comparten sitio; una obra sola es un terreno de una. Solo cuentan las activas que no son de prueba (`site_projects`)                            | Las de `projects`; un admin lo cambia con `set_site_group`                                                                                                                                     |
| `project_assignments`                                                         | Una obra por persona, con historia: quién, en cuál, quién la asignó y cuándo, y cuándo terminó. A lo sumo una en curso por persona (índice único)                                           | Cada quien lee las suyas, quien lee todo todas y el líder las de su regional; solo se escribe por funciones                                                                                    |
| `region_leaders`                                                              | Qué regionales sigue cada líder regional                                                                                                                                                    | Cada quien lee las suyas y los supervisores todas; solo se escribe por función                                                                                                                 |
| `reports`                                                                     | Un reporte: `moment`, `report_date`, `captured_at` (y `client_captured_at` si el reloj del teléfono decía otra cosa), sello, personal (`crew`), ubicación, notas, id del mensaje de Discord | Se lee en la obra y por el autor; nadie lo inserta, edita ni borra directo: solo `submit_report`                                                                                               |
| `reports.site_status`, `site_distance_m`                                      | El sello de ubicación y a qué distancia del sitio se escribió                                                                                                                               | Las de `reports`                                                                                                                                                                               |
| `reports.resident_text`, `resident_text_at`                                   | Lo que el residente escribió en vez de hablar, y cuándo cambió por última vez                                                                                                               | Las de `reports`                                                                                                                                                                               |
| `reports.achievements`, `absences`, `overtime`                                | Logros, ausencias y horas extra (con `check` de forma y de tamaño)                                                                                                                          | Las de `reports`                                                                                                                                                                               |
| `reports.weather`, `safety_topic`, `tomorrow_plan`, `contractor_issues`       | Clima, charla de seguridad y plan de mañana: la revisión los vuelve a leer (la charla, también la del SST). Los incumplimientos de contratistas son dato histórico: ya no se extraen        | Las de `reports`                                                                                                                                                                               |
| `reports.extracted_at`, `review_count`, `last_review_ms`, `extraction_failed` | Cuándo se leyó, cuántas revisiones tuvo, cuánto tardó la última y si la última falló                                                                                                        | Las de `reports`                                                                                                                                                                               |
| `report_activities`                                                           | Actividades del reporte: estado, avance %, motivo, partida (`edt`)                                                                                                                          | Se leen como su reporte; solo las escriben `submit_report` y `apply_report_extraction`                                                                                                         |
| `report_media`                                                                | Fotos y notas de voz (con transcripción y ubicación de cada una); el archivo vive en el bucket privado `report-media`                                                                       | Autor, hasta 15 días y en la carpeta de su reporte, solo con las columnas que manda el servidor; transcripción y publicación, por funciones                                                    |
| `blockers`                                                                    | Problemas que frenan la obra: tipo, abierto/cerrado, qué reporte lo abrió y lo cerró                                                                                                        | Se leen en la obra; solo los escriben `submit_report` y `apply_report_extraction`                                                                                                              |
| `reports.report_type`, `talk_attendees`                                       | De quién es el reporte (`obra`, `sst`, `almacen`, por el rol) y cuántos asistieron a la charla (solo en uno de SST)                                                                         | Los de `reports`; el tipo lo pone `stamp_report_type`                                                                                                                                          |
| `report_safety_observations`                                                  | Lo que vio el SST: tipo, descripción, área, en orden                                                                                                                                        | Se leen como su reporte; solo las escribe `apply_report_extraction`, en un reporte de SST                                                                                                      |
| `project_day_messages`                                                        | El mensaje de Discord de cada obra y día, en su hilo; en un terreno, uno por obra                                                                                                           | Se lee como los reportes de la obra; solo lo escriben `record_day_message` y `record_site_day_message`                                                                                         |
| `report_media_posts`                                                          | En qué hilos del terreno salió ya cada foto o nota de voz, y con qué mensaje                                                                                                                | Se lee como el archivo; solo lo escribe `record_media_posts`                                                                                                                                   |
| `location_pings`                                                              | Un punto cada vez que se abre la app: quién, cuándo, dónde, precisión                                                                                                                       | Cada quien lee los suyos y los supervisores todos; nadie escribe directo                                                                                                                       |
| `push_subscriptions`                                                          | Los teléfonos que activaron notificaciones (endpoint y llaves)                                                                                                                              | Cada quien ve, guarda y borra solo las suyas                                                                                                                                                   |
| `reminder_claims`                                                             | Quién fue recordado de qué turno y día (garantiza «nunca dos veces»)                                                                                                                        | Sin políticas ni permisos: solo las funciones del robot                                                                                                                                        |
| `notices`, `notice_projects`, `notice_recipients`                             | Avisos y reportes de oficina (`kind`, audio opcional), las obras a las que van con su mensaje de Discord, y quién los recibió y cuándo los leyó                                             | Cada quien lee los que le llegaron y los que envió; supervisores todos; se escribe por funciones                                                                                               |
| `usage_events`                                                                | Eventos de uso: nombre, hora, props con fijos, números y sí/no                                                                                                                              | Cada quien inserta a su nombre y con hora creíble; solo supervisores leen; nadie edita ni borra                                                                                                |

Hasta que se aplica `20261130130000_drop_legacy` (días después del lanzamiento; ver
[`operacion.md`](./operacion.md)) la base conserva además lo que el rediseño reemplazó y nadie lee:
la columna `reports.kind` (que `submit_report` sigue llenando: con el valor del teléfono cuando manda uno válido y, si no, a partir del momento; el `moment` lo decide siempre la base), la tabla
`project_members` (que un disparador mantiene igual a la asignación vigente), `reminders_sent` y las
funciones `project_board`, `reporting_ranking`, `pending_reminders`, `claim_reminders`,
`release_reminders`, `send_notice` e `is_recent_report_of_author`. El código funciona igual con y
sin ellas; `access.sql` se corre en los dos estados.

Funciones (las `security definer` empiezan por comprobar quién llama):

- Reportes: `submit_report` (guarda todo en una transacción y decide día, momento y sello),
  `mark_report_published`, `mark_media_published` (cuando ya salió en todos los hilos del terreno),
  `save_media_transcript`, `save_resident_text`, `apply_report_extraction` (solo el autor y hasta
  15 días; reemplaza lo que guardó la revisión anterior y los bloqueos que ese reporte abrió; cierra
  los indicados), `record_review_failure`, `record_day_message`, `record_site_day_message` (el
  mensaje del día de otra obra del terreno del reporte, solo su autor), `record_media_posts` (en qué
  hilo salió cada archivo), `project_day_reports` (el día del terreno de una obra, con el hilo y el
  mensaje de cada obra) y `project_day_board` (el tablero por terreno y momento, con los permisos de
  quien llama).
- Terrenos: `site_projects` (las obras del terreno de una obra: la única definición de terreno),
  `site_codes` y `site_thread_codes` (columnas calculadas con los códigos del terreno y los de las
  que tienen hilo) y `set_site_group` (solo admin: junta obras en un terreno o separa una).
- Obras que ya operan: `set_keeps_site_work` (solo admin: «Sigue en obra»).
- Tabla de la semana: `weekly_compliance` (para cualquier rol de la app).
- Ubicación: `record_location_pings`.
- Recordatorios (solo el robot): `pending_moment_reminders`, `pending_office_reminders`,
  `claim_reminder_slots`, `release_reminder_slots`, `forget_push_subscription`; y para el dueño,
  `delete_push_subscription` y `replace_push_subscription`.
- Avisos y reporte de oficina: `post_notice` (guarda una vez por id, con sus destinatarios),
  `notice_audience` (la única regla de quién recibe), `mark_notice_posted`, `acknowledge_notice`,
  `notice_status`, `notice_unread`, `notice_push_targets`.
- Asignaciones: `assign_project` (solo admin: termina la obra que la persona tenía y guarda la
  nueva; no cambia terrenos), `choose_my_project` y `choosable_projects` («¿Cuál es tu obra?», una
  sola vez, entre las que tenía y una por terreno), `assignable_people` y `set_region_leader`.
- Solarverso: `apply_solarverso_sync` (admin o robot; nunca borra ni desactiva, y no saca de
  construcción una obra que un admin dejó «Sigue en obra»).
- Uso: `record_usage_events`, `usage_summary`, `usage_by_user`.

## Roles y RLS

**Acceso por cédula y PIN (`20261203000000`).** La cédula es el usuario y se pone además un PIN. Quien lo merece **registra** a
un trabajador (`register_person`: la oficina, los tres cargos de obra en cualquier obra; el residente, almacenista de su obra) y
le entrega en persona una clave de un solo uso; el trabajador entra con cédula + clave y se pone su PIN de 4 a 8 números
(`activate_account`), y en un teléfono nuevo entra con cédula + PIN (`sign_in_with_cedula`), lo que mueve el vínculo y deja al
teléfono anterior sin rol al instante. Además del rol del token, una persona activa tiene su rol en `people.role` (tipo
`claimable_role`: `residente`, `sst`, `almacenista`; ningún rol de oficina cabe ahí). `jwt_role()` es el único lugar donde se
lee: primero el del token, y si no hay, el de la persona activa ligada a `auth.uid()` (`approved_role()`). La cuenta del
teléfono es anónima y no tiene rol: no lee ni escribe nada (`record_location_pings`, `record_usage_events` y las suscripciones
push piden rol por un disparador). La cédula solo existe como HMAC calculado por el servidor (`people.cedula_hmac`); la clave y
el PIN, solo como `crypt(…, gen_salt('bf', 10))` de `pgcrypto` en `person_credentials`: ningún rol de la API, ni la oficina,
lee esas columnas. Los intentos fallidos se cuentan **por dispositivo** (la cuenta anónima del teléfono) y por cédula en `access_attempts` y
`access_digest_failures`, conocida o no: 3 seguidos bloquean ese dispositivo 15 minutos y el bloqueo se duplica hasta 24 horas
sin olvidarse mientras haya bloqueo; 10 en total contra una cédula cierran el PIN (o la clave) hasta un restablecimiento. A la
base la clave y el PIN llegan solo como HMAC con la pimienta del servidor (`bcrypt` costo 10 de ese resultado), los controles
baratos van antes de cualquier `crypt`, y todo fallo responde igual. Quien cambia a una persona (entrar, retirar, restablecer,
mover) toma antes el mismo lock por cédula y relee su estado. El interruptor es
`access_settings.cedula_access_enabled` (nace en falso, solo la oficina). Retirar, reintegrar, mover o restablecer a una
persona deja un evento en `people_events` (solo se agrega) con el nombre de quien actuó, y termina su asignación en la misma
sentencia (`people_end_assignments`).

El rol vive en `app_metadata.role` del usuario de Supabase Auth, que solo la `service_role` puede
escribir. Una cuenta nueva no tiene rol y no puede hacer nada. Un solo rol por cuenta, y cuatro
**capacidades** que se suman en la base:

- **Reportar:** el permiso `reports:create` y una asignación vigente (o terminada hace menos de 15
  días, para lo que quedó grabado): `can_report_in`. Un líder regional o un admin con obra reporta
  en ella, y también el SST (`sst`) y el almacenista (`almacenista`), cada uno con su propio reporte
  (`20261202060000`): solo `assign_project` les da obra, y nunca al Operario ni al vigilante.
- **Leer su terreno:** quien tiene asignada hoy una obra lee los reportes, bloqueos, archivos y
  mensajes del día de todas las obras de su terreno (`is_project_member`), y publica en sus hilos.
  Solo lee: el reporte se guarda en la obra asignada.
- **Leer por regional:** el rol `lider_regional` y una fila en `region_leaders` (`leads_region`,
  `leads_project`): obras, reportes, bloqueos, archivos y asignaciones de sus regionales.
- **Leer todo:** `admin`, `coordinador` y `calidad` (`is_supervisor`).
- **Asignar:** solo `admin` (`is_admin`): obras, regionales de obra y regionales de líder.

| Permiso (`config/permissions.ts`) | Residente | Líder regional | Coordinador y calidad | Admin | Para qué                                                                                |
| --------------------------------- | :-------: | :------------: | :-------------------: | :---: | --------------------------------------------------------------------------------------- |
| `projects:read`                   |     x     |       x        |           x           |   x   | Abrir la app y leer su obra (`/`)                                                       |
| `projects:manage`                 |           |                |                       |   x   | Copiar Solarverso ahora (`POST /api/projects/sync`)                                     |
| `reports:create`                  |     x     |       x        |                       |   x   | Reportar, enviar ubicación, suscribirse a recordatorios y elegir su obra la primera vez |
| `board:read`                      |           |       x        |           x           |   x   | Tablero (`/tablero`) y cronograma (`/cronograma`)                                       |
| `ranking:read`                    |     x     |       x        |           x           |   x   | Tabla de la semana (`/ranking`) y la racha bajo los reportes de hoy                     |
| `notices:send`                    |           |       x        |           x           |   x   | Enviar avisos y el reporte de oficina, y ver lecturas (`/avisos`)                       |
| `notices:read`                    |     x     |       x        |           x           |   x   | Recibir avisos y confirmar «Entendido» (`/oficina`)                                     |
| `usage:write`                     |     x     |       x        |           x           |   x   | Registrar cómo se usa la app (`POST /api/usage`)                                        |
| `usage:read`                      |           |                |           x           |   x   | Ver cómo se usa la app (`/uso`)                                                         |
| `assignments:manage`              |           |                |                       |   x   | Asignar obras, regionales de obra y regionales de líder (`/asignaciones`)               |

El SST y el almacenista tienen exactamente `projects:read`, `reports:create`, `ranking:read`,
`notices:read`, `usage:write`, `terms:accept` y `presence:write`: lo de un residente menos los
visitantes, que llegan con su propia tarea, igual que la bitácora de material.

Con `reports:create` cada quien ve además en qué van los bloqueos que abrió con sus reportes
(`GET /api/blockers/mine`, «Lo que pediste» en los Avisos del teléfono): solo los suyos, por su
sesión, abiertos o resueltos y por quién, el más nuevo primero y por páginas.

La pantalla de inicio la decide `homeFor` (`features/assignments/home.ts`): con obra y permiso de
reportar, el reporte; sin obra y con tablero, el tablero; sin obra ni tablero, «¿Cuál es tu obra?».

Rutas sin sesión: `/login`, `/logout`, `/authorize`, `/auth/google`, `/api/auth` y `/cron` (esta
se autentica sola con el secreto del programador). Una página o ruta no declarada se deniega, y un
handler de `server/api/` sin `requirePermission` lo detecta `endpoints.guard.test.ts`.

| Rol                      | En la base (RLS)                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `residente`              | Lee su obra de hoy y las de su terreno; escribe en ella y, durante 15 días, en la que dejó; siempre lee sus propios reportes |
| `lider_regional`         | Lee las obras, reportes, bloqueos y archivos de sus regionales; reporta solo en la obra que un admin le asigne               |
| `coordinador`, `calidad` | Leen todas las obras, ubicaciones y avisos; no reportan ni asignan                                                           |
| `admin`                  | Lee todo, asigna obras y regionales, crea proyectos; reporta si tiene obra                                                   |
| `sst`, `almacenista`     | Como un residente: leen su terreno y reportan en su obra, que solo un admin les da; nada de auditoría ni de visitantes       |
| `robot_recordatorios`    | No tiene obra ni supervisa: solo sus funciones de recordatorios y de Solarverso; sin permisos en la app                      |

Son dos controles independientes: los permisos de la app deciden qué pantallas y endpoints se
abren; RLS decide qué filas se alcanzan. Un reporte guardado no se puede editar ni borrar; lo único
que cambia después es lo que permiten las funciones de arriba, a su autor y mientras el reporte
está abierto (15 días).

`./scripts/test-db.sh` verifica todo esto contra un Postgres real: otro residente, un visitante sin
sesión y un rol desconocido no leen ni escriben nada ajeno; un residente de otro terreno no lee nada
del terreno. Con `SKIP=20261130130000` corre las mismas pruebas sin la limpieza y con todo lo demás,
como queda producción hasta aplicarla.

## Solarverso

Solarverso (Sun Factory, `sunfactory.sole.tech`) es la plataforma que tiene el cronograma, los
suministros y los trámites de cada proyecto. La app **solo lee**, con una cuenta configurada en el
servidor (`server/utils/solarverso.ts`), **una vez al día**: a las 4:00 a. m. `/cron/solarverso`,
como la cuenta robot, copia lo que dice Solarverso a la base con `apply_solarverso_sync`. Los
residentes nunca hablan con Solarverso y la app nunca lo espera para dejar reportar.

- **Enlace:** `projects.solarverso_id`. Se cruza por el hilo de Discord, que ambos sistemas guardan,
  y si no por el código (`0054`), solo con obras aún sin enlace: una obra enlazada no cambia de
  proyecto de Solarverso, y un proyecto cuyo hilo o código ya es de una obra enlazada a otro se
  salta. Cada hilo es de una sola obra (índice único).
- **Qué copia:** el sitio, si está en construcción y una foto reducida (hito actual, suministros,
  avance) en `solarverso_snapshot`; agrega las obras que tiene en construcción y nunca borra ni
  desactiva. Lo que trae el robot no da hilo a una obra nueva (lo pone un admin) ni mueve un sitio
  ya puesto (solo llena uno vacío); la copia de un admin (`POST /api/projects/sync`) sí. Una obra
  nueva llega como terreno de una: si comparte sitio con otras, un admin la junta en `/asignaciones`.
- **En construcción** (`isSiteWork`): estado «Construcción» o «Despliegue», salvo que la fase sea
  «Operación» —Solarverso deja las granjas que ya operan en «Construcción»—. Una obra fuera de
  construcción no se ofrece para elegir ni recuerda a su gente; un admin la mantiene en obra con
  «Sigue en obra» (`keeps_site_work`), y la copia lo respeta.
- **Comparación:** `/cronograma` (oficina) junta el tablero con la copia y nombra las brechas
  (`app/features/schedule/compare.ts`): obra en construcción sin residente, reportes que se
  detuvieron, suministros cuya fecha de llegada pasó sin estar en campo, hitos vencidos, retraso
  frente al contrato y obras que Solarverso ya no tiene en construcción. Dice de cuándo es la copia.
  Sigue por obra, y cada obra de un terreno muestra el estado de campo del terreno: sus residentes,
  su último reporte y sus problemas abiertos. El SST y el almacenista no cuentan como residente asignado
  (`assigned_residents`; todos los demás asignados cuentan como antes): una obra con solo SST o
  almacenista sigue «sin residente»; el último
  reporte es de obra y los pendientes del SST no cuentan como problemas.
- Solarverso devuelve también cédulas y correos de personas; el parser los descarta y nunca llegan
  a la base.

## Tablero

`/tablero` (`board:read`): una fila por terreno —una obra sola, o las obras que comparten sitio,
como «Magangué Occidente · 0054, 0055, 0056» con el nombre de la de código menor— con sus tres
momentos del día —hora del último reporte, cuántos hubo y su sello—, quién trabaja en cualquiera de
sus obras y hasta tres problemas abiertos, los más viejos primero. Primero salen las que no han reportado un momento ya empezado («Falta»). Cada quien
ve lo suyo (`project_day_board` corre con sus permisos): el líder, su regional; quien lee todo,
todas, con filtro por regional. Al tocar un momento se abre el día completo, como lo dice Discord
pero sin recortar.

Los momentos cuentan solo los reportes de la obra: uno del SST o del almacenista en el mismo momento
no lo llena ni pasa a ser el último, y en el mensaje del día va como bloque propio («🦺 Seguridad»,
«📦 Almacén») después de los momentos, en el mismo hilo. Si el día no cabe en Discord, los reportes
se recortan a su primera línea del más viejo al más nuevo según su hora, sean de obra, del SST o del
almacén, y uno que cuente un accidente o casi accidente («Seguridad:») se recorta de último. Un
pendiente del SST no está entre los problemas que frenan la obra (ni en el tablero ni en el
cronograma): el tablero lo muestra aparte, «🦺 Pendientes de seguridad», mientras siga abierto, sea
cual sea el día que se mire. Una novedad del almacén sí frena la obra. «Quién trabaja» sigue siendo
todo el que tiene obra asignada en el terreno, también el SST y el almacenista. La tabla de la
semana y los recordatorios cuentan cada reporte por el tipo con que se guardó, nunca por el rol que
la persona tenga hoy.

## Tabla de la semana y racha

Reemplazan al ranking por puntos. `weekly_compliance(fecha)` (`20261130120000`) cuenta, para cada
persona con una asignación vigente en una obra activa que no es de prueba y en un rol que reporta:

- **`covered`**: los momentos de la semana (lunes a la fecha, sin domingos) con al menos un reporte
  suyo, en cualquier obra que no sea de prueba. Varios reportes en un momento cuentan uno; el sello
  no importa.
- **`possible`**: los 18 momentos de la semana (`WEEKLY_POSSIBLE`), menos los anteriores a tener una
  obra; nunca menos de los que cubrió. Quien empezó el martes tiene 15.
- **`streak`**: días hábiles seguidos, hacia atrás desde la fecha, con los tres momentos; hoy cuenta
  cuando está completo y, mientras no, no la rompe; el domingo ni cuenta ni la rompe. Mira un año
  atrás como máximo.
- **`today_moments`**: los momentos de hoy.

Solo nombre, código de la obra y cuentas: ni correos ni contenido. Las filas son residentes, líderes
regionales y admins con obra: el SST y el almacenista la leen pero no están en ella, y sus reportes
no le cuentan a nadie. La responde a cualquier rol de la app que la lee y a nadie más (ni al robot). `GET /api/compliance` (`ranking:read`) la ordena
(`features/ranking/compliance.ts`: más momentos primero, luego la racha, luego el nombre) y devuelve
también la fila propia. `/ranking` la muestra («Reportes a tiempo», «11 de 18») con la fila propia
resaltada; bajo «Reportes de hoy» el residente ve su renglón («Día completo. Racha: 3 días
completos.»), que necesita señal y espera mientras se ofrecen los recordatorios. No sabe de
festivos ni de obras paradas.

## Avisos y reporte de oficina

`admin`, `coordinador` y `calidad` envían a cualquier obra, y los avisos también a «Todos»; un
`lider_regional`, solo a las obras de sus regionales. Dos clases (`notices.kind`): el **aviso** (hasta 500 caracteres) y el
**reporte de oficina** (hasta 4.000; por texto o por audio, que se guarda en el bucket privado
`notice-media` y se transcribe), que se espera los lunes, miércoles y viernes de los `admin` y
líderes regionales.

- **Base** (`20261130020000_notices.sql`, `20261130100000_office_reports.sql`): nadie escribe en las
  tablas por la API. `post_notice` guarda una sola vez por id (un doble toque o un reintento no
  envía dos veces) y fija los destinatarios al enviar a partir de `notice_audience`, la única regla
  de quién recibe: quien tenga una asignación vigente en cualquier obra del terreno de la obra, del
  rol que sea; «Todos» deja fuera las obras de prueba. Un residente solo lee lo que le llegó; quien envía, lo que envió.
- **Discord:** cada envío sale al hilo de cada obra elegida —solo esas, no las de su terreno— y se
  marca con `mark_notice_posted`;
  donde no salió, «Reintentar» lo publica solo ahí.
- **Notificaciones:** con la sesión de quien envía. `notice_push_targets` solo responde a quien
  envió ese aviso, y `forget_push_subscription` le deja borrar solo los celulares muertos de sus
  destinatarios. Si las notificaciones o Discord fallan, el aviso igual queda enviado.
- **Residente:** «Avisos de la oficina» (`/oficina`, menú ☰), guardados en el teléfono para leerlos
  sin señal; un «Entendido» sin señal espera por persona y sale al volver la señal.
- **Oficina:** cada uno con «12 de 15 lo leyeron» y, al abrirlo, quién falta. Al residente deja de
  mostrársele a los 7 días; en la oficina sigue como no leído.
- **App vieja:** el formulario anterior de avisos (JSON, sin id ni clase) sigue entrando como aviso
  por `post_notice`.

## Registro de uso

La app registra cómo se usa, para mejorarla: abrir la app, grabar un audio, tomar una foto,
escribir, la revisión que llegó, ENVIAR, el permiso de micrófono, los avisos y los recordatorios.
Nunca lo que el residente dijo o escribió, ni dónde estaba: cada evento es su nombre más números,
sí/no, opciones fijas y a lo sumo el id de la obra (`features/usage/events.ts` rechaza cualquier
otra cosa). No se graba la pantalla.

- **En el teléfono** (`useUsage`, `plugins/usage.client.ts`): registrar es síncrono y nunca falla
  hacia afuera. La cola es por persona (máximo 500, se descartan los más viejos) y sale en lotes de
  100 al abrir, al volver la señal, cada minuto y al ocultarse la página.
- **Servidor** (`POST /api/usage`, `usage:write`, todos los roles): revisa cada evento por
  separado; uno mal formado o con la hora del teléfono corrida se descarta y se cuenta, nunca hace
  fallar el lote.
- **Base** (`20261130030000_usage_events.sql`): `usage_events`. Cada quien inserta solo a su nombre
  y con una hora creíble (RLS); nadie edita ni borra; solo supervisores leen. Se conservan 180 días
  (el borrado programado queda para después).
- **Oficina** (`/uso`, `usage:read`): `usage_summary` y `usage_by_user` (solo residentes) para hoy,
  7 o 30 días, y una tabla por residente que resalta a quien no abre la app hace 2 días o más.

## Foto del día

Cada día se le pide a la gente de una obra **una** foto desde el mismo lugar, para que con las semanas los cuadros armen un
fotograma de la construcción. No frena ni retrasa ningún reporte ni la asistencia.

- **Datos** (`20261203020000_photo_of_the_day`, `20261203021000_photo_of_the_day_storage`): `photo_points` (hasta 3 activos por
  obra: nombre de 40 letras, pista de 80, foto de referencia, `retired_at`) y `photo_frames` (punto, día de Bogotá, quién,
  cuándo, encuadre `same`/`different`, si es el primero del día, si llegó tarde y el estado de su publicación). Se escriben solo
  por `create_photo_point` y `add_photo_frame`; las fotos viven en su propio depósito `photo-day`, con políticas iguales a las de
  las tablas. Los permisos están en `app/config/permissions.ts` (`photos:*`).
- **El día** lo decide la base: un cuadro mandado con señal cuenta a la hora del servidor; uno que esperó en la cola del
  teléfono, a la hora de su captura (nunca en el futuro ni a más de 15 días), sin quitarle el «primero del día» a otro.
- **Servidor:** rutas delgadas bajo `server/api/photo-points/`; las consultas viven en `server/utils/photos-repository.ts`; la
  foto se reescribe sin metadatos al guardarla y siempre que sale (API, reproductor y Discord); las páginas de cuadros van por cursor y cada foto se sirve desde el servidor, que el navegador guarda; el
  primer cuadro del día se publica en el hilo de Discord de la obra (`publish-photo-frame.ts`), reclamándolo antes.
- **Teléfono** (`src/onsite/photo-day/`): una tarjeta pequeña al final de la casa; cámara con la referencia en transparencia
  (la referencia se baja una vez al disco, en segundo plano, y se lee de ahí: sin señal también); los fotogramas esperan en la
  cola de `onsite.db` **de la persona que los tomó** y salen con la bandeja de salida (mismo candado, misma sesión, misma
  comprobación antes de cada llamada): nunca con otra identidad. Si el servidor rechaza uno para siempre, la foto **se conserva**
  con la razón y la persona la descarta.
- **Web:** `/fotograma` para la oficina y el residente: un reproductor que recorre el primer cuadro de cada día, con los días sin
  foto como huecos, que precarga y pide las páginas a medida que avanza; el administrador renombra y retira puntos desde ahí.

## Inventario hablado

Rama aparte `inventario-hablado`, no incluida en la entrega. El almacenista **dice** los movimientos del almacén («llegaron 40
paneles, salieron 12 para la mesa 3») en vez de teclearlos; la app los convierte en movimientos, se los muestra para confirmar y los
guarda. El camino de la voz es el de un reporte: teléfono → bandeja de salida → servidor → transcripción (Groq) y lectura con Claude
(`server/utils/inventory-review.ts`, con el mismo modelo, parámetros y tope que `report-review.ts`) → guardado → se le muestra de vuelta.

- **Datos** (`20261203040000_inventory`): `inventory_dictations` (la transcripción solo hasta leerla; el audio no se guarda), `inventory_movements`
  (tipo `entrada|salida|devolucion|ajuste`, cantidad nullable **solo mientras es propuesta**, unidad de un conjunto cerrado más `otro`,
  estado `propuesto|confirmado|descartado`, y el estado del envío a la plataforma `pendiente|enviado|fallido|no_configurado`),
  `inventory_items` (catálogo aprendido de lo confirmado, que lo escribe un disparador), `inventory_item_links` (vacía, solo admin) e
  `inventory_push_events` (quién reabrió un envío fallido). La transcripción de una dictación se borra en la misma transacción que
  guarda sus propuestas, y mientras tanto solo la ven su autora y un admin; una dictación se lee de a una petición y a lo sumo 3 veces
  (después se da por no leída, sin propuestas). Nadie escribe `external_*` (el estado del envío): solo el robot y un admin.
  RLS por operación: leen los asignados a la obra y el administrador; proponen, confirman y descartan **lo propio** el almacenista y el
  residente de la obra; un SST lee y no confirma; **nadie edita lo confirmado** (un disparador lo impide: se corrige con un `ajuste`) y
  nadie borra. Guarda y confirma, cada una en una transacción, `save_inventory_proposals` y `confirm_inventory_movements`; el saldo es
  `inventory_balances`, solo de lo confirmado y por artículo y unidad.
- **Lectura tipada** (`app/features/inventory/extraction.ts`): nunca JSON libre. Tipos cerrados, unidades mapeadas (lo desconocido es
  `otro`), y **una cantidad solo si está entre los números que se dijeron** (`spoken-numbers.ts`: cifras y palabras, «media», «doce»):
  «unos paneles» sale sin cantidad y la persona la escribe; el modelo nunca inventa una.
- **Teléfono** (`src/onsite/inventory/`): una tarjeta «Inventario» en la casa del almacenista (después de las demás, antes de «Foto del
  día»); la grabación usa el grabador de la app y espera en una cola de `onsite.db` **de la persona** (`sentAsOf`, nunca el id de la
  cuenta) que sale con la misma corrida de la bandeja de salida. Las propuestas aparecen cuando el servidor responde.
- **La costura con la plataforma de inventarios** (`server/utils/inventory-connector.ts`, `inventory-sync.ts`): lo único que falta.
  Ver [`inventario-conector.md`](./inventario-conector.md).
- **Web:** `/inventario` (permiso `inventory:sync`, solo administrador): lista de solo lectura de lo confirmado con el estado de su
  envío y el filtro «sin enviar».

## Instalación

Una tarjeta arriba del login y de la pantalla del reporte (`features/install/`) hasta que la app
esté instalada o toquen «Ahora no» (vuelve al día siguiente; se guarda por teléfono). Según el
teléfono: un botón que abre el diálogo de Android (`beforeinstallprompt`), los pasos del menú si
Chrome aún no lo ofrece, los 3 pasos de Safari en iPhone, o —en el navegador de WhatsApp, Gmail,
Facebook…, que no instala— «Abrir en Chrome» y «Copiar enlace». En computador no aparece. Instalar
importa por tres cosas: abre sin señal, en iPhone es la única forma de recibir notificaciones, y
protege los datos del sitio (ver «Sin señal»).

## Sin señal

La app es una PWA instalable: cámara, micrófono, GPS y funcionamiento sin señal, sin pasar por
tiendas de aplicaciones.

- **Service worker propio** (`service-worker/sw.ts`): guarda todos los archivos del build al
  instalarse. Se revisa con su propio `tsconfig` porque corre en un worker, no en una página.
- **Cómo abre `/`:** desde su última copia, al instante, y se refresca detrás (los datos van por
  `/api`, que nunca se guarda en caché). Una copia solo se sirve si todo lo que necesita para
  arrancar (scripts, `modulepreload`, estilos; no los `prefetch`) está guardado. Si el refresco
  redirige a `/login` (sesión vencida), la copia se queda: se sigue grabando sin señal y la
  pantalla pide entrar para enviar. Si redirige a otro lado (otro rol), la copia se borra. Cerrar
  sesión borra las copias, y el worker no guarda ninguna pedida antes de ese momento.
- **Versiones nuevas** (`plugins/app-update.client.ts`, `features/app-update/update.ts`): el
  registro es nuestro (`registerPlugin: false`). La app busca versión al abrir, al volver a primer
  plano (cada 15 min como mucho) y cada hora; la nueva se instala y espera.
  - Al instalarse guarda su propia copia de `/`. Si el servidor falla o no hay señal, la
    instalación falla y se reintenta.
  - Se aplica sola, sin preguntar, solo si nada se pierde al recargar: nada grabando, guardando,
    enviando ni escrito sin guardar, la cámara cerrada y la página visible. El momento es al abrir
    sin haber tocado nada, al volver a la app o tras 2 min sin tocar la pantalla de reporte; en
    otras pantallas, solo al abrir. Además, la página que va a cargar tiene que abrir: con señal,
    o con una copia que arranque.
  - Solo toma el control si es la única ventana; si no, entra al cerrar la app.
  - Si la versión nueva no trae copia propia (nadie tenía sesión al instalarse), la copia vieja se
    queda con los archivos viejos que necesita.
- **Envío en segundo plano:** al guardar, la app pide al navegador una _background sync_. En Chrome
  de Android el service worker envía la cola cuando vuelve la señal, **aunque la app esté cerrada**.
  Safari en iPhone no lo soporta: allá se envía al abrir la app con señal.
- **Un solo emisor a la vez:** página, otras pestañas y service worker comparten un Web Lock
  (`sync-lock.ts`). Además cada mensaje a Discord lleva un `nonce` que sale de lo que lleva, y el
  del día, de la obra y el día: un reintento recibe el mensaje que Discord ya tiene en vez de un
  segundo.
- **Cola por persona:** cada entrada guarda su `ownerId`. Solo la sesión de su autor la envía. Si
  Discord rechaza la publicación, el reporte queda guardado y la cola sigue con los demás.
- **Lo que protege un reporte:** la bandeja en IndexedDB con pasos reanudables, las guardas de doble
  toque, el audio que el teléfono no pudo guardar queda en pantalla con «Reintentar», y los ids se
  crean en el teléfono.
- **Obra:** copia en `localStorage`, refrescada con señal.
- **Sesión:** el token dura ~1 hora; el servidor lo renueva. Los tokens nunca llegan a JavaScript
  ni a las copias guardadas. Una llamada a `/api` con la renovación rechazada responde 401 sin
  borrar cookies (otra petición pudo renovarlas).
- En iPhone, Safari puede borrar los datos de un sitio sin uso durante 7 días. Abrir siempre desde
  el ícono de inicio es la protección recomendada.

## Reglas en la base (además de la app)

Cualquiera con cuenta puede llamar la API de la base directamente con su sesión, así que las
reglas también viven allí:

- Quién escribió un reporte, su nombre (de `app_metadata`, que solo escribe un admin), su día, su
  momento y su sello los pone la base, no la petición. Un reporte no puede tener más de 15 días.
- Nadie inserta, edita ni borra reportes, bloqueos ni actividades a mano: solo `submit_report` y
  `apply_report_extraction`. Un archivo entra hasta 15 días después del reporte, en la carpeta de
  su reporte y solo con lo que manda el servidor; su transcripción y su marca de publicado solo por
  `save_media_transcript` y `mark_media_published`, una vez.
- Una persona, una obra en curso (índice único), y su historia no se borra con la cuenta.
- Límites de longitud iguales a los del formulario.

## Glosario

| Término                    | En el código                                               | Significado                                                                                                        |
| -------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Momento                    | `ReportMoment` (`manana`, `mediodia`, `tarde`)             | La parte del día de un reporte, por la hora de Bogotá de su primera captura (11:00 y 15:00 la dividen)             |
| Sello de ubicación         | `SiteStatus` (`en_obra`, `fuera_de_obra`, `sin_ubicacion`) | Si el reporte se escribió en la obra; lo pone la base y solo lo ve la oficina                                      |
| Asignación                 | `project_assignments`                                      | La obra de una persona, con quién la asignó, cuándo y cuándo terminó; a lo sumo una en curso                       |
| Terreno                    | `projects.site_group`, `site_projects`                     | Las obras que comparten sitio; quien tiene una las cubre todas y su reporte sale en el hilo de cada una            |
| Regional                   | `Region` (`cesar_guajira`, `santander`, `sabana_costa`)    | Grupo de obras que sigue un líder regional; cada obra lleva la suya, nula hasta que un admin la pone               |
| Puntos                     | `ChecklistItem`, `CHECKLIST`                               | Los cinco puntos de qué contar, que la revisión marca como dichos o faltantes                                      |
| Tipo de reporte            | `ReportType` (`obra`, `sst`, `almacen`), `report_type`     | De quién es el reporte y con qué lista: lo pone la base por el rol de quien lo envía                               |
| Observación de seguridad   | `SafetyObservationKind`, `report_safety_observations`      | Lo que vio el SST: sin EPP, sin permiso, condición o acto inseguro                                                 |
| Revisión                   | `reviewReport`, `ReviewOutcome`                            | Lectura que hace Claude de lo dicho: guarda los datos y marca los renglones                                        |
| Personal                   | `crew`                                                     | Cantidad de personas por empresa y cargo                                                                           |
| Ausencia                   | `Absence`, `reports.absences`                              | Personas de Solé o de un contratista que no llegaron                                                               |
| Horas extra                | `Overtime`, `reports.overtime`                             | Quiénes trabajaron fuera de horario, cuántas personas y cuántas horas                                              |
| Logro                      | `reports.achievements`                                     | Va bajo «Qué se logró» en Discord                                                                                  |
| Motivo                     | `VarianceReason`                                           | Por qué no se cumplió algo; misma lista para actividades y bloqueos                                                |
| Bloqueo / problema         | `Blocker`                                                  | Algo que frena la obra, abierto hasta que un reporte lo cierre                                                     |
| Cola / bandeja de salida   | `outbox`, `OutboxEntry`, `SyncStage`                       | Reportes guardados en el teléfono y su estado de envío                                                             |
| Mensaje del día            | `project_day_messages`, `formatDayMessage`                 | El mensaje de Discord de una obra y un día, que se reescribe con cada reporte de su terreno                        |
| Tablero                    | `BoardRow`, `project_day_board`                            | Vista de la oficina por terreno y momento                                                                          |
| Hilo                       | `discord_thread_id`                                        | Hilo de la obra en el foro de Discord                                                                              |
| Tabla de la semana         | `ComplianceRow`, `weekly_compliance`                       | Momentos cubiertos de los posibles en la semana, por persona                                                       |
| Racha                      | `streak`, `streakLine`                                     | Días hábiles seguidos con los tres momentos                                                                        |
| Punto de ubicación         | `LocationPing`, `location_pings`                           | Posición guardada cada vez que se abre la app (máximo cada 10 minutos)                                             |
| Aviso / reporte de oficina | `notices`, `NoticeKind` (`aviso`, `reporte_oficina`)       | Mensaje de la oficina a quienes trabajan en ciertas obras, con «Entendido»; el reporte de oficina, el de la semana |
| Robot de recordatorios     | rol `robot_recordatorios`                                  | Cuenta de Supabase con la que las tareas programadas recuerdan y copian Solarverso                                 |
| Dato histórico (`kind`)    | `reports.kind`                                             | El tipo que mandaba la app vieja (`inicio`, `mediodia`, `cierre`); nadie lo lee, `drop_legacy` lo borra            |
