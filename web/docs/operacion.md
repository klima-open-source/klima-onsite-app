# Operación — guía corta para la oficina

Qué hacer en el día a día con Klima Onsite. Para cómo está construida, ver
[`ARCHITECTURE.md`](./ARCHITECTURE.md); para desplegar, el [`README`](../README.md).

## Dar de alta a una persona

1. **Cuenta.** En Supabase, _Authentication → Users_, crea el usuario con su correo y una
   contraseña inicial.
2. **Rol.** En el mismo usuario, `app_metadata` = `{"role": "<rol>", "name": "<nombre completo>"}`.
   Un solo rol por cuenta:

   | Rol              | Para quién                                    | Qué hace en la app                                                                      |
   | ---------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
   | `residente`      | Residentes de obra                            | Reporta en su obra; ve sus avisos, su racha y la tabla de la semana                     |
   | `lider_regional` | Líderes regionales                            | Ve el tablero y los reportes de sus regionales, les envía avisos; reporta si tiene obra |
   | `calidad`        | Ingenieros de calidad                         | Ve el tablero y los reportes de todas las obras y envía avisos; no asigna               |
   | `admin`          | Ingenieros de proyectos (Medellín)            | Todo lo anterior, y asigna obras y regionales en `/asignaciones`; reporta si tiene obra |
   | `coordinador`    | Se conserva para las cuentas que ya lo tienen | Igual que `calidad`                                                                     |
   | `sst`            | Seguridad y salud en el trabajo de una obra   | Envía el reporte de seguridad por voz en su obra (mañana y tarde); ve su terreno        |
   | `almacenista`    | Almacenista de una obra                       | Envía el reporte del almacén por voz en su obra (uno al día, desde las 11:00)           |

   Sin rol la cuenta entra pero no puede hacer nada. Solo un admin de Supabase puede escribir
   `app_metadata`; la app no lo permite desde ningún lado. Si el panel no deja editarlo, se hace por
   SQL (ver «Después del despliegue», paso de roles). El nombre es el que sale en Discord, en
   el tablero y en la tabla de la semana; sin él se usa la parte del correo antes de la @.

3. **Obra** (residentes, SST, almacenistas, y líderes o admins que reporten): ver abajo.
4. **Líder regional:** además, sus regionales (ver abajo). Sin regional no ve ninguna obra.
5. **Primer ingreso.** Entrega el correo y la contraseña. Que abra la app con **señal** la primera
   vez: ahí descarga su obra y la copia para trabajar sin señal. El celular le pedirá permiso de
   ubicación al abrirla y de micrófono al grabar.
6. **Instalar.** Lo primero que ve es la tarjeta «Instalar»: en Android, un botón; en iPhone, tres
   pasos en Safari; si abrió el enlace desde WhatsApp o Gmail, «Abrir en Chrome». Pídele que
   siempre abra la app desde el **ícono** de la pantalla de inicio. Después de su primer reporte se
   le ofrecerá activar los recordatorios («¿Te aviso a la hora del reporte?»): conviene que diga
   que sí.

Para saber si ya la instaló, mira `/uso`.

## Asignar obras y regionales (`/asignaciones`, solo `admin`)

- **Residentes:** la obra de cada persona. Una sola obra por persona; asignar otra termina la
  anterior y guarda quién y cuándo. Lo que la persona grabó para la anterior sigue entrando 15
  días. Quien no tiene obra sale primero. Quien tenía varias obras antes del lanzamiento la elige
  él mismo la primera vez que entra («¿Cuál es tu obra?»), una sola vez y solo entre las que ya
  tenía (activas, no de prueba, en construcción y con hilo de Discord); quien no tenía ninguna ve
  «Pide tu obra a un administrador». Después, solo un admin la cambia.
- **Obras:** la regional de cada obra (`Cesar, La Guajira y Magdalena`, `Santander y sur del Cesar`
  o `Sucre, Córdoba, Atlántico y Bolívar`). Primero salen las que no tienen. Una obra sin regional
  solo la ven quienes leen todo (`admin`, `calidad`, `coordinador`). Ahí también se juntan obras en
  un terreno y se separan (ver «Terrenos»).
- **Líderes regionales:** qué regionales sigue cada líder. La cuenta necesita además el rol
  `lider_regional`: sin el rol, las regionales no le dan nada.

## SST y almacenistas (roles `sst` y `almacenista`)

Reportan por voz como un residente, cada uno con su propia lista (seguridad: charla, protección y permisos, riesgos,
incidentes y pendientes; almacén: movimientos, por agotarse, lo que llega y novedades), desde la misma pantalla de campo
de la web. Su obra la da un admin en `/asignaciones`, como la de un residente (salen en la misma lista con su rol);
**nunca** se le da obra a un operario ni a un vigilante: la asignación abre la lectura de los reportes del terreno. Sus
reportes salen en el hilo de la obra como bloque propio («🦺 Seguridad», «📦 Almacén»), no cuentan en el tablero ni en
la tabla de la semana de nadie, y el robot les recuerda: al SST en la mañana y en la tarde, al almacenista en la tarde si
no envió el del día desde las 11:00. Un pendiente del SST queda en el tablero («🦺 Pendientes de seguridad») hasta
que ella misma lo cierre en un reporte. Cada reporte cuenta por el tipo con que se guardó: si alguien cambia de rol, lo
que mandó antes sigue contando como lo que era. Antes de cambiarle el rol a alguien que ya tenía obra, mira la nota de
abajo: la asignación se mira aparte del rol.

**Cómo se despliega:** «Despliegue de diciembre de 2026» (las migraciones `060000`–`090000` en el paso 2, los roles en
el paso 6, y las dos trampas que el código no puede evitar en los pasos 6 y 8).

## Técnicos de O&M (rol `tecnico_oym`)

Antes de cambiarle a una persona el rol a `tecnico_oym`, termina su asignación: entra como admin a
`/asignaciones` y quítale la obra (o, en SQL, `assign_project(<persona>, null)`). Las funciones de la
base que dicen quién pertenece a una obra (`is_project_member` y las demás) miran la asignación
vigente y **no el rol**: un técnico que conserva su obra seguiría leyendo y reportando en ella. El
rol se cambia después, en `app_metadata`. Un técnico no ve obras, reportes ni tablero.

## Terrenos: obras que comparten sitio

Un **terreno** es un grupo de obras en el mismo sitio —las minigranjas de Magangué Occidente 1, 2 y
3, cada una con su hilo de Discord—. La persona asignada a **una** obra del terreno lo cubre entero:

- **Su pantalla** dice su obra y, debajo, las otras del terreno («0054 · Magangué Occidente» /
  «y 0055, 0056»). Graba **un solo reporte por momento**, que se guarda en su obra y sale en el hilo
  de **cada** obra del terreno que tenga hilo, con sus fotos y audios; al enviar ve «Enviado» /
  «a 0054 · Magangué Occidente y 2 más» (cuenta solo las obras con hilo). En cada hilo el mensaje
  del día dice su obra y las otras: «**0055 · Magangué Occidente 2** (con 0054 y 0056) — lunes 30
  de noviembre».
- **Si el bot no puede escribir en el hilo de otra obra del terreno** (Discord le niega el acceso,
  o el hilo ya no existe), ese hilo se salta: el reporte sale en los demás y cuenta como enviado, y
  el registro del servidor dice qué obra y qué hilo se saltaron (`Se salta el hilo de la obra …`).
  El siguiente reporte del terreno lo vuelve a intentar. Si el que falla es el hilo de su propia
  obra, el reporte no cuenta como enviado y el teléfono lo reintenta, como siempre.
- **Lee** los reportes del terreno entero: si dos residentes cubren obras distintas del mismo
  terreno, comparten el mensaje del día de cada hilo.
- **«¿Cuál es tu obra?»** muestra el terreno una sola vez, con sus códigos; elegirlo lo cubre todo.
- **El tablero** muestra el terreno como una fila («Magangué Occidente · 0054, 0055, 0056»), con la
  gente de todas sus obras. `/cronograma` sigue por obra, y cada obra muestra el estado del terreno.
- **Avisos:** se eligen obras como siempre y salen en el hilo de las obras elegidas; los recibe la
  gente de todo el terreno de cada una.
- **Recordatorios y tabla de la semana:** por persona, como siempre: cada residente debe su reporte.

**Juntar y separar** (`/asignaciones`, pestaña **Obras**, solo `admin`). Cada obra de un terreno
dice «Terreno: 0054, 0055, 0056». Para juntar, marca las obras que forman el terreno —todas, también
las que ya estaban juntas— y toca **Juntar en un terreno**; para sacar una, **Separar del terreno**.
Las dos piden confirmar y dicen qué cambia; si juntas solo una parte de un terreno, el aviso dice
qué obras quedan aparte («0056 queda en su terreno aparte.»). Solo se juntan obras activas que no
son de prueba. Nada se reagrupa solo: ni asignar a alguien ni una obra nueva de Solarverso cambian
terrenos.

**Antes de asignar a alguien en un terreno**, mira la línea bajo la obra elegida en la pestaña
**Residentes**: «Cubre también 0055 y 0056: su reporte saldrá en esos hilos.» (las obras con hilo; una
sin hilo se nombra aparte: «(0056 no tiene hilo de Discord)»). Si esas obras son de otro
inversionista o tienen otro residente, **separa primero** la obra del terreno: el reporte de una
obra no debe salir en el hilo de otra que no es suya.

Para ver los terrenos de varias obras en el editor SQL:

```sql
select string_agg(code || ' ' || name, ', ' order by code) as terreno
from public.projects
where active and not is_test
group by site_group having count(*) > 1
order by 1;
```

## Obras que ya operan

Una obra **sale de obra** cuando Solarverso la tiene en estado «Operación y Mantenimiento» o en la
fase «Operación», aunque su estado siga diciendo «Construcción»: la copia de las 4:00 a. m. la marca
fuera de construcción, ya no se ofrece en «¿Cuál es tu obra?» y su gente deja de recibir
recordatorios. No pierde nada: conserva su historia, y quien ya la tiene asignada sigue pudiendo
reportar en ella. Algunas apenas entran en operación y todavía tienen trabajo en sitio (CCTV, por
ejemplo): en `/asignaciones`, pestaña **Obras**, el interruptor **Sigue en obra** («Aunque
Solarverso diga que ya opera, se sigue reportando.») la deja en construcción al momento, y la copia
diaria la respeta hasta que lo apagues; apagado, la siguiente copia decide. Ahí mismo, una obra
fuera de construcción dice «Fuera de obra: no se ofrece para elegir ni recibe recordatorios.»

## Darle a una obra su hilo de Discord

Ninguna pantalla lo pone. Las obras nuevas que trae Solarverso llegan sin hilo, y una obra sin hilo
no publica en Discord ni se puede elegir en «¿Cuál es tu obra?». En el editor SQL de Supabase:

```sql
-- Obras activas sin hilo, con el que dice Solarverso:
select code, name, solarverso_snapshot ->> 'discordThreadId' as hilo_en_solarverso
from public.projects where active and discord_thread_id is null order by code;
-- Darle su hilo (un hilo es de una sola obra; la base rechaza uno repetido):
update public.projects set discord_thread_id = '<id del hilo>' where code = '<código>';
```

La regional de la obra se pone en `/asignaciones`, pestaña **Obras**.

## Si un residente pierde la contraseña

Hoy **no hay correo de recuperación**: el proyecto no tiene SMTP configurado, así que el enlace
«¿Primera vez o se te olvidó la contraseña?» no le llega. Un admin la restablece en Supabase
(_Authentication → Users_, el usuario) y se la entrega por otro medio.

## Si alguien deja de trabajar con la app

Las cuentas se **suspenden, no se borran**: con reportes u obras en su historia, Supabase no deja
borrarla, y esa historia (quién estuvo en qué obra, quién lo asignó, qué reportó) se conserva. Para
suspenderla: quítale la obra en **Asignaciones**, quita el rol de `app_metadata` (sin rol la cuenta
entra pero no puede hacer nada) y cámbiale la contraseña.

## Qué hace «Reintentar»

Aparece en tres sitios, y en ninguno se pierde ni se duplica nada:

- **En la pantalla del residente, cuando el teléfono no pudo guardar un audio** («No se pudo
  guardar en el teléfono…», a veces por falta de espacio): el audio sigue en la pantalla y
  «Reintentar» lo vuelve a guardar. «Descartar audio» lo borra, y pide confirmarlo. Mientras el
  audio no se guarde, la pantalla no deja salir de ella.
- **En «Ver» → «Reportes de este teléfono»**, en «No se pudo enviar tu reporte de…»: el servidor
  no lo aceptó (lo que traía no era válido, o ya pasaron los 15 días en que un reporte recibe sus
  archivos y su publicación). «Reintentar» lo vuelve a poner en la cola y lo envía ya; si la causa
  sigue, vuelve a salir rechazado y sigue guardado en el teléfono. Un reporte que aún no entró
  porque **no tiene acceso** a la obra no tiene botón: se reintenta solo y pide avisar al
  coordinador. Uno que espera señal tampoco: sale solo.
- **En `/avisos`**, en un aviso o reporte de oficina con «No salió a Discord en N obras» (la obra
  no tenía hilo, o Discord falló): «Reintentar» lo publica solo en los hilos que aún no lo tienen.
  No lo vuelve a enviar a los teléfonos ni lo repite donde ya salió.

## Enviar un aviso o el reporte de oficina

1. Entra a **Avisos** (`/avisos`): `admin`, `calidad`, `coordinador` y `lider_regional` (este solo
   a las obras de sus regionales).
2. Elige **aviso** (hasta 500 caracteres) o **reporte de oficina** (lo que avanzó en la semana:
   pagos, compras, conexión…; hasta 4.000 caracteres, por texto o por audio, que se transcribe).
   Va firmado con tu nombre. Un aviso puede ir a **Todos** (sin las obras de prueba) o a ciertas
   obras; un reporte de oficina, siempre a obras elegidas.
3. Envía. Le llega a quien tenga asignada cada obra en ese momento, del rol que sea; quien entre a
   la obra después no lo recibe. Además sale en el hilo de Discord de cada obra.
4. El residente lo ve en «Avisos de la oficina» (menú ☰), con el texto completo y **Entendido**; si
   activó las notificaciones, le llega al celular. Sin señal, su «Entendido» sale cuando vuelva.
5. En la misma página ves cada uno con «12 de 15 lo leyeron»; al abrirlo, **quién falta**. Al
   residente deja de mostrársele a los 7 días; en la oficina sigue como no leído.

Los lunes, miércoles y viernes, a las 3:00 p. m., a quien es `admin` o `lider_regional` y no ha
enviado ese día un reporte de oficina le llega un recordatorio (si lo activó en `/avisos`). Un aviso
no cuenta como reporte de oficina.

## La tabla de la semana y la racha

`/ranking` («Ranking de la semana», menú ☰) muestra a cada persona con obra asignada:

- **Reportes a tiempo**, «11 de 18»: de los 18 momentos de la semana (mañana, mediodía y tarde, de
  lunes a sábado), en cuántos envió al menos un reporte, hasta hoy. Varios reportes en un mismo
  momento cuentan uno; el sello de ubicación no importa; los domingos y las obras de prueba no
  cuentan. Quien recibió su obra a mitad de semana solo responde desde entonces: «11 de 15».
- **Racha:** días hábiles seguidos con los tres momentos. Hoy cuenta cuando está completo y, mientras
  no, no la rompe; el domingo ni cuenta ni la rompe.

Al residente, bajo «Reportes de hoy», un renglón: «Día completo. Racha: 3 días completos.» o «Hoy
llevas 2 de 3. Racha: 2 días completos.». Necesita señal; sin ella no aparece.

## Leer «Uso»

`/uso` (`admin`, `calidad` y `coordinador`) muestra cómo se usa la app, para hoy, 7 o 30 días.
Registra eventos (abrir, grabar, enviar, permisos…) y **nunca** lo que el residente dijo o escribió
ni dónde estaba. Las cifras traen debajo una frase de qué significan. Lo que conviene mirar:

| Cifra                        | Qué te dice                                                             |
| ---------------------------- | ----------------------------------------------------------------------- |
| La tienen instalada          | Cuántos de los que la usan funcionan sin señal y reciben notificaciones |
| Tiempo para enviar           | Del primer audio o foto hasta ENVIAR; la meta es de menos de 2 minutos  |
| Enviados con algo faltante   | Reportes que salieron sin los cuatro renglones                          |
| Audios que no se entendieron | Ruido o teléfono lejos: «No te escuché bien»                            |
| Micrófono bloqueado          | Residentes a quienes hay que ayudar a dar el permiso                    |
| Recordatorios activados      | Cuántos aceptaron que la app les avise                                  |

La tabla **Por residente** resalta a quien **no abre la app hace 2 días o más**: vale la pena
llamarle. Se conservan 180 días de eventos.

## El sello de ubicación

Cada reporte lleva un sello que pone la base al guardarlo, con la ubicación que el teléfono tenía al
empezar el reporte: **en obra** (a 500 m o menos de la obra, o dentro de la precisión del GPS si
esta es mayor), **fuera de obra**, o **sin ubicación** (sin permiso de GPS, una lectura con más de
2.000 m de error, o una obra sin coordenadas). El residente nunca lo ve; la oficina lo ve en el
tablero, junto a la hora de cada momento («📍 En obra»), y en Discord («📍 A 4,2 km de la obra»). Las
coordenadas de la obra vienen de Solarverso, que la app copia sola una vez al día (`/cron/solarverso`,
4:00 a. m.; ver «Las tareas programadas»). No hay botón para copiarlo antes: si hace falta, un admin
con sesión abierta puede llamar `POST /api/projects/sync` desde la consola del navegador
(`fetch('/api/projects/sync', { method: 'POST' })`).

## Las tareas programadas

Seis, en `vercel.json`, que Vercel corre solo en producción:

| Tarea                      | Hora en Colombia                       | UTC              | Qué hace                                                         |
| -------------------------- | -------------------------------------- | ---------------- | ---------------------------------------------------------------- |
| `/cron/solarverso`         | Todos los días, 4:00 a. m.             | `0 9 * * *`      | Copia Solarverso a la base (obras, ubicación, hito, suministros) |
| `/cron/reminders/manana`   | Lunes a sábado, 8:30 a. m.             | `30 13 * * 1-6`  | Recuerda el reporte de la mañana a quien no lo ha enviado        |
| `/cron/reminders/mediodia` | Lunes a sábado, 12:30 p. m.            | `30 17 * * 1-6`  | Lo mismo, el del mediodía                                        |
| `/cron/reminders/tarde`    | Lunes a sábado, 5:00 p. m.             | `0 22 * * 1-6`   | Lo mismo, el de la tarde                                         |
| `/cron/office-reminders`   | Lunes, miércoles y viernes, 3:00 p. m. | `0 20 * * 1,3,5` | Recuerda el reporte de oficina a `admin` y `lider_regional`      |
| `/cron/oym-sweep`          | Todos los días, 5:30 a. m.             | `30 10 * * *`    | Barrido de O&M: cierra visitas, alertas por tiempo, lo no publicado |

Se ven en Vercel, _Cron Jobs → View Logs_: cada corrida debe responder 200; un 401 es el secreto
del cron desigual (ver abajo). En el plan Hobby cada una puede salir en cualquier minuto de su hora (ver
«Límites conocidos»).

## Rotar secretos

Detalle y razones en [`adr/0002-recordatorios-robot.md`](./adr/0002-recordatorios-robot.md).

- **Secreto del cron.** Genera uno nuevo (`openssl rand -hex 32`) y cámbialo **a la vez** en
  `CRON_SECRET` y `NUXT_CRON_SECRET` en Vercel; vuelve a desplegar. Revisa en _Cron Jobs → View
  Logs_ que la siguiente corrida responda 200. Consecuencia si quedan distintos: la tarea recibe 401
  y **nadie recibe recordatorios** hasta corregirlo (la app sigue funcionando).
- **Contraseña del robot.** Cámbiala en Supabase, actualiza `NUXT_REMINDER_BOT_PASSWORD` y vuelve a
  desplegar, **fuera de las horas de las tareas** (4:00–4:59 a. m., 8:00–8:59 a. m., 12:00–12:59 p. m.,
  3:00–3:59 p. m. y 5:00–5:59 p. m.): entre el cambio y el despliegue esa corrida se pierde.
- **Llaves VAPID.** Solo si se filtra la privada. **Consecuencia:** invalida todas las
  suscripciones: hay que borrar `push_subscriptions` y cada residente debe volver a activar los
  recordatorios; la app todavía no lo detecta sola, así que avísales.

## Despliegue de diciembre de 2026

**El único instructivo** para llevar a producción la rama unificada, de principio a fin. Reemplaza los pasos de
despliegue que antes estaban repartidos en esta guía (SST y almacenistas, granjas en operación, reporte de la visita,
visitantes, registro de ingreso): esas secciones quedan solo para explicar qué hace cada pieza. Las de «el rediseño» y
«los terrenos» son historia (ya están en producción).

Producción tiene aplicadas las migraciones hasta `20261201000000_site_groups`. Este despliegue lleva **14 migraciones**,
de `20261202000000` a `20261202090000`, y el código del servidor de esta rama, que trae a la vez:

- la sesión de la app nativa (T1.10);
- los cinco puntos del audio (TR.1), **también para los residentes de la web**;
- el SST y el almacenista (TS.1–TS.2);
- «Lo que pediste» (`GET /api/blockers/mine`);
- el registro de ingreso a las minigranjas;
- el servidor de O&M (TOyM.0–7 y V1).

Quien lo sigue lo sigue al pie de la letra y en este orden, en **una sola ventana fuera de hora pico**, sin nada en
medio. Si algo no sale como dice, para y avisa.

### Las reglas, para todas las migraciones

- **Cada migración sola, en su propia transacción.** En el editor SQL de Supabase, una llamada así:

  ```sql
  begin;
  set local lock_timeout = '3s';
  -- aquí, el archivo completo, tal cual
  commit;
  ```

  Con `psql`: `psql --single-transaction -v ON_ERROR_STOP=1 -f <archivo>`. Cada archivo ya trae
  `set local lock_timeout = '3s';` como primera sentencia. Nunca dos migraciones en una misma llamada.
- **Nunca `supabase db push`, nunca `apply_migration`.** Ninguna de las dos pone el tiempo de espera. Una migración que
  espera sin límite detrás de una transacción larga detiene detrás de sí, hasta que termina:
  - toda lectura de `projects` (`010000`);
  - o toda subida de fotos y audios, también las de los residentes (`029000`, `034000`).
- **Un solo tiempo de espera: 3 s.**
  - Si responde `canceling statement due to lock timeout`, **no se aplicó nada**: espera un momento y vuelve a enviar
    el mismo archivo.
  - Si falla por otra cosa, tampoco queda nada aplicado. Si el editor quedó en «current transaction is aborted»,
    ejecuta `rollback;`. Para: no sigas con la siguiente ni despliegues, y avisa.
- **Ventana:**
  - no entre las 4:00 y las 4:59 (la copia de Solarverso), ni entre las 8:00–8:59, 12:00–12:59 y 17:00–17:59 (los
    recordatorios y los reportes; hora de Bogotá);
  - mejor de noche, con la vuelta atrás anotada;
  - no llames ninguna ruta `/cron` a mano ese día.
- **Para ver qué quedó aplicado,** esta consulta tiene una columna por migración. Cada una pasa a `true` cuando su
  archivo entró; las siguientes siguen en `false` hasta su turno. Es la verdad sobre lo aplicado: el registro de
  migraciones depende de la herramienta, y el editor no anota nada.

  ```sql
  select
    to_regclass('public.terms_versions') is not null                              as m000000,
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'projects'
              and column_name = 'in_operation')                                   as m010000,
    to_regclass('public.om_visits') is not null                                   as m020000,
    to_regclass('public.om_catalog_fetches') is not null                          as m025000,
    to_regprocedure('public.om_try_uuid(text)') is not null                       as m029000,
    to_regclass('public.om_visit_media') is not null                              as m030000,
    to_regprocedure('public.can_read_visitor_report(uuid)') is not null           as m034000,
    to_regclass('public.om_visitor_reports') is not null                          as m035000,
    to_regclass('public.om_alerts') is not null                                   as m040000,
    to_regclass('public.site_presence_events') is not null                        as m050000,
    position('almacenista' in coalesce(pg_get_functiondef(to_regprocedure('public.has_app_role()')), '')) > 0
                                                                                  as m060000,
    exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
            where t.typname = 'variance_reason' and e.enumlabel = 'seguridad_trabajo') as m070000,
    to_regclass('public.report_safety_observations') is not null                  as m080000,
    coalesce((select convalidated from pg_constraint
              where conname = 'reports_talk_attendees_range'), false)              as m090000;
  ```

### 1. Antes, sin tocar nada (solo lectura; con el dueño)

1. **Las condiciones de los cinco puntos (TR.1).** Este despliegue los cambia también para los residentes de la web.
   Antes:
   - la línea base de TR.2, tomada (las medidas de antes del cambio);
   - un ensayo con 10 audios reales en una obra de prueba;
   - la pantalla del reporte mirada en 360×640 y en 320×568 (el punto 5 queda bajo el corte en teléfonos chicos);
   - un aviso a los residentes y a la oficina de que cambian los puntos del audio.
2. **El estado de producción.** Las tres deben dar `true`:

   ```sql
   select to_regprocedure('public.site_projects(uuid)') is not null as hasta_20261201000000,
          to_regclass('public.terms_versions') is null              as sin_om,
          to_regclass('public.site_presence_events') is null        as sin_registro_de_ingreso;
   ```

   Si alguna da `false`, para: producción no está donde este instructivo supone. Mira también
   `select version, name from supabase_migrations.schema_migrations order by version desc limit 5;`; con el editor puede
   no haber anotado nada.
3. **`20261130130000_drop_legacy`.** `select to_regtype('public.report_kind') is null as drop_legacy_aplicada;`.
   - Es independiente de este despliegue: si da `false`, **no** se aplica en esta ventana.
   - Va aparte, días después, con su propio paso: «`drop_legacy`, aparte», más abajo.
4. **Las cinco funciones que reemplaza `080000`.** `080000` las vuelve a escribir con el cuerpo del repositorio:
   `apply_report_extraction`, `project_day_reports`, `project_day_board`, `weekly_compliance` y
   `pending_moment_reminders`. Si producción tiene otro cuerpo en alguna, eso se perdería. Compara:

   ```sql
   select p.proname, md5(p.prosrc) as huella
   from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('apply_report_extraction', 'project_day_reports', 'project_day_board',
                       'weekly_compliance', 'pending_moment_reminders')
   order by 1;
   ```

   - Lo que da el repositorio, con todas sus migraciones hasta `070000`:

     | Función | Huella | Su última definición antes de `080000` |
     | --- | --- | --- |
     | `apply_report_extraction` | `64e50802375d7c581d7c1b801a31c633` | `20261130080000_four_points` |
     | `pending_moment_reminders` | `0471fe2320418d7dbaa510f0a89a19f1` | `20261130110000_moment_reminders` |
     | `project_day_board` | `7a47a62d6de1b966eec4c1ec7650ad34` | `20261201000000_site_groups` |
     | `project_day_reports` | `209484f1f2db5ec8ae4cc940480af0cb` | `20261201000000_site_groups` |
     | `weekly_compliance` | `36800baf69e9856ef244c3f982bcaac6` | `20261130120000_weekly_compliance` |

   - Si una huella no coincide, compara su texto (`pg_get_functiondef`) con esa migración:
     - diferencias de solo espacios: sigue;
     - cualquier otra: para. Primero se lleva ese cambio al repositorio, como migración o dentro de `080000`, que aún
       no está aplicada.
5. **Los topes.**
   - `select count(*) from public.projects;` (77 a la fecha) más N, las granjas de Solarverso en «Operación y
     Mantenimiento» o fase «Operación» que todavía no están en `projects`, debe quedar **por debajo de 450**. Varias
     lecturas topan en 500 filas. Si se acerca, no despliegues: primero se suben esos topes.
   - En Supabase, Settings → API, **«Max rows» de al menos 1000**: el catálogo de granjas sirve hasta 1000.
6. **El robot.**
   - En Vercel (producción) deben estar `NUXT_REMINDER_BOT_EMAIL` y `NUXT_REMINDER_BOT_PASSWORD`. Sin ellos, las
     revisiones de O&M responden «no disponible».
   - Su cuenta debe tener el rol del robot. Esto debe dar `robot_recordatorios`:
     `select raw_app_meta_data ->> 'role' from auth.users where email = '<el de NUXT_REMINDER_BOT_EMAIL>';`.
   - `NUXT_DISCORD_SECURITY_CHANNEL_ID` (el canal privado de auditoría) es opcional. Sin él, las alertas de O&M se
     guardan y quedan en el registro, sin publicarse.
   - `NUXT_NATIVE_REPORT_ENABLED` no debe estar en `false`: es el interruptor general del piloto de la app.
7. **Para volver:**
   - anota el despliegue actual de producción (`vercel inspect klima-onsite.vercel.app`, su id `dpl_…`);
   - anota la fecha del último respaldo automático (Supabase, _Database → Backups_);
   - prepara un worktree limpio en el commit del despliegue: nunca despliegues desde la carpeta de trabajo.

### 2. Las migraciones, en cuatro grupos

Cada una sola, con las reglas de arriba, y después de cada una la consulta de columnas.

1. **`000000` → `010000` → `020000` → `025000`.**
   - `010000` toma un momento ACCESS EXCLUSIVE sobre `projects` (la columna nueva) y luego SHARE (su índice).
   - Van mientras `terms_acceptances` y `om_farm_points` siguen vacías: nadie acepta términos ni corrige un punto
     (`set_farm_point`) antes de que `020000` esté dentro.
2. **El almacenamiento de las visitas: revisión de candados → `029000` → `030000` → prueba de foto.**
   - `create policy` sobre `storage.objects` toma ACCESS EXCLUSIVE: espera a quien esté subiendo o leyendo archivos y
     detiene detrás de sí todo Storage hasta que termina. Por eso `029000` es mínima y el candado dura milisegundos.
   - Antes de `029000`, mira quién tiene o espera un candado sobre `storage.objects`:

     ```sql
     select l.pid, l.mode, l.granted, now() - a.xact_start as dura, a.state, left(a.query, 80) as consulta
     from pg_locks l
     join pg_stat_activity a on a.pid = l.pid
     where l.relation = 'storage.objects'::regclass
       and l.pid <> pg_backend_pid()
     order by a.xact_start;
     ```

     Si hay una fila con `granted` en `t` y `dura` de más de unos segundos, espera a que termine. Las de `granted` en
     `f` ya están esperando detrás de otra.
   - Aplica `029000`; luego, en otra llamada, `030000` (solo toca `om_visits` y `projects`, con SHARE ROW EXCLUSIVE
     por las llaves).
   - **Prueba de foto:** con una cuenta de residente, envía un reporte con una foto y ábrelo en la oficina o en el hilo
     de Discord. Si falla, para: `report-media` no se toca en estas migraciones, así que mira primero
     `select polname from pg_policy where polrelid = 'storage.objects'::regclass;`.
3. **El almacenamiento de los visitantes: revisión de candados → `034000` → `035000` enseguida → prueba de foto.**
   - La misma consulta de `pg_locks`.
   - `select count(*) from storage.objects where bucket_id = 'visitor-media';` debe dar **0**. Si no, para: alguien
     creó ese bucket a mano y lo usó.
   - Aplica `034000` y, enseguida, `035000`. Entre las dos, subir a ese bucket se niega; no falla.
   - La prueba de foto otra vez.
4. **`040000` → `050000` → `060000` → `070000` → `080000` → `090000`.**
   - `050000` toma SHARE ROW EXCLUSIVE sobre `projects` y `auth.users` mientras crea sus llaves.
   - `060000` va después de `000000` siempre: reemplaza `has_app_role`, que crea `000000`.
   - `070000`, sola y **confirmada**: agrega el motivo `seguridad_trabajo`, y un valor nuevo de un enum no se puede usar
     en la transacción que lo agrega.
   - `080000` sobre todo fuera de hora pico. Toma `reports` en ACCESS EXCLUSIVE solo en el catálogo, luego SHARE ROW
     EXCLUSIVE para su disparador y su llave, y `blockers` en SHARE ROW EXCLUSIVE. Mientras tanto los reportes
     esperan; se leen.
   - `090000` recorre `reports` con SHARE UPDATE EXCLUSIVE: los reportes se siguen leyendo y escribiendo.

### 3. Comprobar, antes de desplegar

```sql
-- El SST y el almacenista (true):
select to_regprocedure('public.stamp_report_type()') is not null
   and to_regprocedure('public.check_blocker_report_type()') is not null
   and to_regprocedure('public.assigned_residents(public.projects)') is not null
   and (select relrowsecurity from pg_class where oid = 'public.report_safety_observations'::regclass)
   and (select convalidated from pg_constraint where conname = 'reports_talk_attendees_range')
   and 'seguridad_trabajo' = any (enum_range(null::public.variance_reason)::text[]);
-- El registro de ingreso (true, true):
select to_regprocedure('public.record_presence_events(jsonb)') is not null
   and to_regprocedure('public.presence_farms()') is not null;
select relrowsecurity from pg_class where oid = 'public.site_presence_events'::regclass;
-- El registro de O&M empieza vacío (0, 0):
select (select count(*) from public.om_ledger) as eslabones,
       (select count(*) from public.terms_acceptances) as decisiones;
-- La llave de servicio no escribe en ninguna tabla del registro (vacío):
select c.relname, p.privilege
from pg_class c
cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p (privilege)
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and (c.relname like 'om\_%' or c.relname in ('terms_acceptances', 'terms_versions', 'site_presence_events'))
  and has_table_privilege('service_role', c.oid, p.privilege)
order by 1, 2;
```

### 4. Desplegar el servidor

**Justo después de las migraciones, nunca antes.**
- Si Vercel despliega `main` al fusionar, fusionar **es** desplegar: los pasos 1–3 van antes.
- Desde un worktree limpio:

```sh
vercel deploy --prod --build-env VERCEL_GIT_COMMIT_SHA=$(git rev-parse HEAD)   # si rechaza --build-env, sin él
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/login              # 200
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/api/blockers/mine  # 401: existe y pide sesión
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/api/presence/farms # 401
```

- Anota el instante en UTC (`select now();`): lo necesita «Volver atrás» de «Granjas en operación».
- Desde aquí `/cron/oym-sweep` corre cada día a las 10:30 UTC (5:30 a. m.). Sin uso de O&M no hace nada; sin canal de
  seguridad, lo que tenga lo guarda y lo deja en el registro.
- **Volver atrás:**
  - el código se puede devolver al despliegue anotado solo mientras nadie tenga el rol `sst` o `almacenista` y no
    exista un pendiente del SST;
  - las migraciones se quedan: son aditivas, y el código de antes funciona con ellas.

### 5. Después del despliegue

1. **Antes de las 9:00 UTC (4:00 a. m., la copia de Solarverso),** un admin con sesión abierta trae las granjas en
   operación desde la consola del navegador: `fetch('/api/projects/sync', { method: 'POST' })`. Reciben su hilo de
   Discord si no tienen y nadie más lo usa.
2. En `/asignaciones` → Obras, a cada granja nueva su **región**. Mientras no la tenga, cuenta como «en mis zonas»
   para todos los técnicos.
3. **En los registros de Vercel:**
   - el trabajo después de la respuesta (`waitUntil`) corre, sin errores con el ámbito `after-response`;
   - los ámbitos `capacity`, `cronograma`, `presence`, `visits` y `report-review`.
   - La prueba completa de `waitUntil`, una visita de prueba con una cuenta de demostración en una vista previa, es
     condición antes de encender O&M (abajo).
4. **Prueba de humo:**
   - un residente en la web envía un reporte con audio y foto: sale en el hilo, con los cinco puntos;
   - el tablero y `/asignaciones` cargan como admin.

### 6. Solo entonces: los roles y la marca del piloto

1. **El rol `sst` o `almacenista`** en `app_metadata`, y su obra en `/asignaciones`. Nunca mientras siga en línea una
   versión anterior del código: con ella, la lista de `/asignaciones` se cae para todos los admins en cuanto exista una
   persona con uno de esos roles. **Nunca** se le da obra a un operario ni a un vigilante.
2. **La marca del piloto, por persona.** Sin ella, la app del teléfono le muestra «Usa la web»:

   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"native_report": true}'
   where email in ('<correo>', '<correo>');
   ```

3. La base lee el rol del token, que tarda hasta una hora en renovarse. Pídele a cada persona que **cierre sesión y
   vuelva a entrar**.
4. A un técnico de O&M, todavía no (abajo).

### 7. Solo entonces: la app en los teléfonos del piloto

- La compilación release habla con `klima-onsite.vercel.app`. Antes del paso 4 ahí no existen la sesión nativa, el
  registro de ingreso ni «Lo que pediste». **Primero el servidor, después la app; nunca al revés.**
- Va con el registro de ingreso con la app cerrada **apagado**, que es lo que la compilación release hace sin
  `-PklimaPresenceBackground`.
- Va en la 1.4.0 o después: el lanzador dice «Klima Onsite» y quien ya marcaba con la app ve una vez el aviso del
  nombre nuevo (TI.5). Una compilación anterior todavía dice «Solé Face ID»: esa no se entrega a gente de campo.
- **Lo hace el dueño, en la misma entrega de la 1.4.0:**
  - **Las fichas de las tiendas también dicen «Klima Onsite».** En App Store Connect hay que cambiar el nombre de la
    app; en Play, el título de la ficha. Apple espera que el nombre bajo el ícono y el de la tienda se parezcan (pauta
    2.3.8), y las dos tiendas muestran el título junto al ícono.
  - **La primera compilación de iOS en Xcode confirma la pantalla de arranque.** Esta rama no se compiló para iOS (no
    había Xcode). Hay que comprobar que el logo `SoleLogo` aparece y repetir B116 en un iPhone, también la caché de la
    pantalla de arranque después de actualizar.
  - **Ya se sabe y se deja así: el aviso del nombre espera sobre el Login de la asistencia.** Una residente con
    perfil facial que entra directo a Klima lo ve la próxima vez que abra la asistencia, aunque sea meses después.
- No se le entrega a técnicos de O&M: aún no tienen en la app cómo aceptar los términos ni hacer una visita.

### 8. Días después

- **Quitar la tolerancia temporal de `/cronograma`** (`LegacyFieldStatusRowSchema` y `tolerate: isMissingColumn` en
  `server/utils/reports-repository.ts`), en un despliegue normal, una vez confirmadas las migraciones en producción.
- **Nunca devolver la web a una versión anterior a esta una vez exista un pendiente del SST** (un bloqueo
  `seguridad_trabajo`). El código viejo no conoce ese motivo: a los residentes de esa obra les deja de cargar la obra
  (`GET /api/projects`) y la publicación en Discord del terreno falla. Desde ahí, solo se corrige hacia adelante.
- **Nunca aplicar `20261202000000` desde una rama más vieja**: su versión anterior no trae `has_app_role()` ni la marca
  `covers_site_presence`.

#### `drop_legacy`, aparte

Solo si el paso 1.3 dijo que falta, y solo si ningún teléfono sigue en la app vieja y no hay intención de volver al
código de antes del rediseño, que necesita lo que borra.

1. Lo que depende del tipo `report_kind`:

   ```sql
   select pg_describe_object(classid, objid, objsubid) as depende, deptype
   from pg_depend
   where refobjid = 'public.report_kind'::regtype and deptype = 'n';
   ```

   Solo deben salir objetos que la propia migración borra: la columna `reports.kind`, la de `reminders_sent`, y las
   funciones `pending_reminders`, `claim_reminders` y `release_reminders`. Si sale algo más, para.
2. Aplícala con las mismas reglas: sola, `begin; set local lock_timeout = '3s'; <archivo>; commit;`.
3. Comprueba (`select to_regtype('public.report_kind') is null;` da `true`). Solo entonces borra el respaldo del
   rediseño, si sigue ahí: `drop schema if exists backup_20261201 cascade;`.

### 9. Para encender después (no en este despliegue)

- **O&M:**
  1. jurídica confirma el texto (**versión 2, `2026-12-03`**, en `app/features/terms/text.ts`): es más corto y neutral que el
     primero (que nunca se publicó), dice que la app registra las visitas a los proyectos —quién, a qué proyecto, cuándo, con qué
     fotos y notas— y no trae `{NIT}`, correo de datos ni dirección de la política: si jurídica los quiere en el texto, es una
     versión 3 (texto nuevo, migración nueva), nunca una edición de esta. **No se enciende O&M sin esa confirmación**;
  2. la fila de la versión 2 **ya la publica su migración** (`20261203010000_terms_v2`, que va después de
     `20261202000000_oym_role_terms`; sola, como las demás). Su huella es el sha256 en hexadecimal del `TERMS_TEXT` desplegado, en
     UTF-8, y una prueba mantiene la huella de la migración igual a la del texto. Si el texto desplegado no coincide con la fila,
     `GET /api/terms` responde «no publicado» y deja en el registro `TERMS_TEXT differs from the published hash`. Si esa
     migración se aplicó **antes** de que existiera `terms_versions`, no hizo nada y lo dijo (un `NOTICE`): se corre su `insert`
     a mano, que es el mismo y no repite la fila:

     ```sql
     insert into public.terms_versions (version, text_sha256) values ('2026-12-03', 'a8961dbd09771b4c221174b153424b63edaab48213b14edb95e7329aaed88bee')
     on conflict (version) do nothing;
     ```

     Quien aceptó otra versión (o ninguna) la ve **una vez** y se le pide aceptar esta (el control de cambio de versión que ya
     existe); sus aceptaciones anteriores quedan como historia.
     Sin esta fila ningún técnico puede aceptar los términos: toda visita se rechaza y todo ingreso responde
     `sin_terminos`;
  3. la prueba de `waitUntil` en una vista previa, el límite de inicios de sesión del robot (Supabase,
     Authentication → Rate Limits) y el flujo de visitas en la app nativa;
  4. solo entonces, los técnicos: primero se les termina la asignación de obra («Técnicos de O&M») y después se les
     cambia el rol.
- **El registro de ingreso para todos:**
  - un texto de términos con `covers_site_presence = true` (ver «El registro de ingreso a las minigranjas»);
  - `TERMS_REQUIRED_ROLES` para todos en la app nativa;
  - lo pendiente para esa etapa (`docs/klima-onsite/2026-12-01-plan.md`, «Pendientes por etapa»).
  - Hasta entonces, el catálogo de granjas no se le da a nadie que no registre.
- **El registro con la app cerrada:**
  - las pruebas B92–B110 en teléfonos (Apéndice B del plan);
  - la decisión del dueño sobre el tope de 12 h;
  - una compilación con `-PklimaPresenceBackground=true`.

### 10. Acceso por cédula y PIN (`20261203000000_cedula_accounts`)

**El modelo (decisión del dueño, 3 de diciembre):** la cédula es el usuario y se pone además un PIN. Una persona de
confianza **registra** al trabajador (la oficina, a cualquiera de los tres cargos de obra en cualquier obra; el residente,
solo almacenistas de su obra) y le **entrega en persona una clave de un solo uso**. El trabajador entra la primera vez con
cédula + clave y se pone su propio **PIN de 4 a 8 números**; después abre con la cara cada día, y el PIN solo hace falta en un
teléfono nuevo o tras reinstalar. No hay cola de aprobación: lo que existía (solicitudes, ventana del aprobador, códigos de
obra, topes por obra) **ya no existe**.

Justo después va **`20261203010000_terms_v2`** (sola, como las demás): publica la fila de los términos versión 2 (`2026-12-03`) si
`terms_versions` existe, y no hace nada —lo dice— si no. Ver el paso 9 («Para encender después», O&M).

Después de las dos van **`20261203020000_photo_of_the_day`** y **`20261203021000_photo_of_the_day_storage`** (la foto del día, ver
el paso 11), **cada una sola, en su propia transacción**, en ese orden. Necesitan `my_accounts()` de esta migración (una persona
que entra en otro teléfono sigue siendo dueña de sus fotos), así que no se aplican antes.

Va **después** del paso 5 y **antes** del paso 7 (depende de `has_app_role`, `terms_versions` y `project_assignments` de esa
tanda), sola, en su propia transacción, como las demás y **fuera de hora pico** (sus llaves toman un bloqueo
`SHARE ROW EXCLUSIVE` sobre `auth.users` y `projects` hasta el commit). Solo agrega; reemplaza `jwt_role`,
`author_display_name`, `can_report_in` y los listados que leían el rol de `auth.users` (`assign_project`,
`assignable_people`, `set_region_leader`, `assigned_residents`, los recordatorios, `notice_unread`, `usage_*`,
`weekly_compliance`), conservando su firma y su respuesta para quien tiene rol en el token.

1. **Necesita `pgcrypto` en el esquema `extensions`** (Supabase lo instala ahí; `crypt` y `gen_salt` son las únicas
   funciones de hash que usa, nunca una casera). La migración **se detiene al principio con un mensaje claro** si no están.
   Comprobar antes: `select to_regprocedure('extensions.crypt(text, text)');` no debe dar nulo.
2. **Nada se guarda en claro, y la base nunca ve la clave ni el PIN tal como se escriben:** la ruta calcula
   `HMAC-SHA256(pimienta, …)` de cada uno y la base guarda solo `crypt(…, gen_salt('bf', 10))` de ese resultado; la cédula
   también es solo su HMAC. **Una copia de la base por sí sola no se puede adivinar** (hace falta la pimienta, que vive en
   Vercel y no en la base), y quien llame a la base saltándose el servidor ni siquiera puede probar un PIN: no puede calcular una
   entrada válida. La tabla de credenciales y las de intentos **no tienen permiso para ningún rol de la API, ni siquiera `admin`**;
   ninguna función que un usuario pueda llamar compara un PIN o una clave sin contar el intento y sin haber pasado antes los
   controles baratos. **Honestidad sobre el PIN:** cuatro números son 10.000 combinaciones; la protección es la pimienta, el
   bloqueo (abajo) y que nadie pueda leer la columna. `cedula_last4` (los últimos cuatro números) sí se guarda en claro: la
   página lo pide para distinguir a dos personas del mismo nombre.
3. **El interruptor vive en la base** (`access_settings.cedula_access_enabled`, nace en **falso**, solo la oficina lo cambia
   con `select public.set_cedula_access(true)`, cada cambio queda en `access_settings_log`). Mientras esté en falso, activar y
   entrar responden «todavía no está disponible». Registrar personas no lo necesita.
4. **El rol de la persona vive en `people.role`**, no en `auth.users`: `jwt_role()` lee primero el del token y, si no hay, el de
   la persona activa ligada a la cuenta. Esta migración no escribe `auth.users`.
5. **Sin texto de consentimiento publicado no se puede activar** (falla cerrado): hace falta una fila en
   `account_consent_versions` (`insert into public.account_consent_versions (version, text_sha256) values ('<versión>', '<sha256>');`).
   Quien ya activó y entra en un teléfono nuevo solo ve el texto otra vez si cambió la versión publicada.
6. **Los números del bloqueo** (todo cuenta por **dispositivo** — la cuenta anónima del teléfono — y por **cédula**, conocida o
   no, y por separado para la clave y para el PIN): **3 fallos seguidos desde un dispositivo contra una cédula lo bloquean 15 minutos**
   (a ese dispositivo y esa cédula), y cada bloqueo nuevo dobla la espera hasta **24 horas**; **la escalera no se olvida sola
   mientras haya un bloqueo vigente o reciente** (solo tras un día entero de calma contado desde el FIN del último bloqueo, un
   acierto o un restablecimiento), así que el tope de 24 horas no se reinicia. **Tope total por dispositivo, sea cual sea la
   cédula y la credencial:** 6 fallos en 24 horas lo ponen en la escalera (15 min, doblando) y **20 fallos en total sin un acierto
   lo cierran para siempre** (403 `device_closed`: el teléfono tiene que descartar esa cuenta y pedir una nueva; un acierto borra
   la cuenta del dispositivo); se comprueba antes de cualquier `crypt` y de cualquier escritura; en `activate` y `cedula-login` el candado de la huella de esa cédula se toma antes (un dispositivo cerrado que martilla una misma cédula hace cola en ese candado, sin gastar un `crypt`). Además, contra una misma
   cédula, desde cualquier dispositivo y sin un acierto en medio: **10 fallos de PIN o 30 de clave (la clave son 8 números)
   cierran esa credencial**: el PIN hasta que el residente o la oficina restablezca a la persona, y la clave se invalida hasta que
   se emita una nueva (403 «Acceso bloqueado. Pide que te lo restablezcan.»). **Ese contador de una persona conocida NO se olvida
   por tiempo**: solo lo borra un acierto de ella o un restablecimiento (activar también limpia el del PIN); el de una cédula que
   nadie registró se olvida al mes. Por eso un desconocido que sabe una cédula **se bloquea a sí mismo**, no a la persona, y un
   atacante dirigido tiene **10 intentos de PIN en total**, no por día.
   **Lo que queda:** quien conozca una cédula puede forzar un restablecimiento gastando esos 10 intentos desde varios dispositivos
   (cuentas anónimas, cada una con sus 3, y hasta 6 por cuenta); la oficina lo ve como el estado «bloqueada» y el evento «bloqueada por intentos fallidos» en la lista,
   y lo arregla con un toque (restablecer: sale una clave nueva y todo se limpia). Clave de **8 números** (se escribe en dos grupos de 4), de un
   solo uso, vence a los **7 días**; cada persona que registra o restablece puede pedir **100 claves al día**. El PIN (4 a 8
   números) no puede ser fácil —todo igual, secuencias, pares o bloques repetidos, años 1940–2030, los más comunes—: lo valida la **ruta** (el módulo compartido con el teléfono) antes de calcular su HMAC, porque la
   base ya no lo ve. **Los primeros o últimos cuatro números de su propia cédula los rechaza solo la activación** (ahí la ruta sí conoce la cédula); «Cambiar mi PIN» no los revisa. No se prohíben cumpleaños (el servidor no los conoce). La base guarda `bcrypt(cédula-HMAC : secreto-HMAC)`: la huella de la cédula va dentro del hash, así que dos personas con el mismo PIN no comparten hash ni se pueden copiar de una fila a otra.
7. **Registrar, restablecer, retirar, mover, reintegrar:** `register_person` (devuelve la clave **una sola vez**),
   `reset_access` (invalida el PIN y la clave, el teléfono ligado pierde el rol **al instante**, y trae una clave nueva),
   `retire_person` (la oficina a cualquiera; el residente a un almacenista de su obra), `reinstate_person` y `move_person`
   (solo la oficina), `erase_person` (solo la oficina, para quien nunca activó; Ley 1581). Todo deja un evento con el nombre de
   quien lo hizo en `people_events` (solo se agrega). **Autoridad delegada:** quien puede restablecer a un almacenista (el
   residente de su obra) podría, con una clave nueva, activar su cuenta desde otro teléfono; queda en `people_events` con su nombre.
8. **Entrar en otro teléfono mueve el vínculo:** el teléfono anterior pierde el rol y su asignación en la misma sentencia y su
   `my_account_status()` dice `desactivada`. Cada entrada así y cada bloqueo dejan un evento que la lista de personas del
   residente muestra («entró en otro teléfono el …», «bloqueada por intentos fallidos»), con el botón de restablecer.
9. **Una cuenta que aprobó o registró gente no se puede borrar del panel** (llaves anteriores sin `on delete set null`): se
   **retira**, no se borra. Los eventos guardan el nombre de quien actuó aunque su cuenta desaparezca.
10. **Prueba de la tarea (en el proyecto de pruebas, no en producción):** que una persona activada tenga rol sin token nuevo y
    que quien entró en otro teléfono deje al anterior sin rol y sin obra al instante.

### 11. La foto del día (`20261203020000_photo_of_the_day` y `20261203021000_photo_of_the_day_storage`)

Una foto al día de cada punto de la obra, desde el mismo lugar, para armar el avance como un fotograma. Van **después** del
paso 10 (usan `jwt_role`, `author_display_name`, `report_clock`, `is_admin` e `is_supervisor`), cada una **sola, en su propia
transacción** (`begin; <archivo>; commit;`; la primera sentencia de cada una pone `lock_timeout`), la primera y luego la
segunda. **Solo agregan**: dos tablas, un tipo, funciones y un depósito nuevos. La primera solo bloquea `projects` y `auth.users`
(`SHARE ROW EXCLUSIVE`, mientras se crean las llaves). La segunda es mínima a propósito, como la de las visitas: `create policy`
sobre `storage.objects` toma `ACCESS EXCLUSIVE` hasta el commit, así que va sola y dura milisegundos; no cambia ninguna política
existente (el depósito de los reportes queda como estaba).

1. **Quién:** crea puntos el residente de la obra (y un administrador); renombra y retira un administrador; manda fotogramas
   quien tiene rol de residente, SST o almacenista asignado a la obra; lee la oficina y las personas asignadas a esa obra.
   **Ni el terreno, ni la gracia de 15 días de una asignación terminada, ni el líder regional** leen ni mandan nada de esto
   (en las tablas y en el depósito). Nadie borra. Máximo **3 puntos activos por obra**, en la base.
2. **Las únicas puertas:** nadie inserta directo en las tablas (sin permiso ni política de inserción); entran por
   `create_photo_point` y `add_photo_frame`, que comprueban a quien llama, la obra, la carpeta y que el archivo existe y lo subió
   ella. El mismo id de la misma persona es un reintento y no hace nada; el de otra persona se contesta igual que un punto que
   no puede usar (no se puede averiguar si un id existe).
3. **El depósito `photo-day`** (privado, 4 MB, solo JPEG): `<obra>/<punto>/frame-<id>.jpg` o `ref-<id>.jpg`. Sus políticas
   copian las de las tablas; solo se borra el archivo propio que ninguna fila nombra (limpieza tras un rechazo).
4. **El día lo pone la base:** un cuadro que llega dentro de 30 minutos de su captura se mandó con señal: cuenta con la hora y el
   día **del servidor**. Uno que esperó más (la cola del teléfono) es `late`: su hora se acepta solo si no está más de 10 minutos
   en el futuro ni a más de 15 días, y cuenta para su día. El primero de cada punto y día (`first_of_day`) es el que lo cubre
   (índice único parcial); un cuadro tardío **nunca** se lo quita a uno que ya está, y uno de un día sin cuadro pasa a ser el de
   ese día, pero **no se publica en Discord si su día tiene más de 2 días**.
5. **Sin posición:** ni la tabla ni los cuadros la guardan. El teléfono no la pide ni la deja en la foto, y **todo lo que sale
   del servidor —la API, el reproductor web y Discord— sale reescrito sin metadatos** (además se reescribe al guardar). Límite
   honesto: la base no puede leer bytes; quien tenga sesión y se salte el servidor puede dejar un archivo propio crudo en la
   carpeta de su obra, que solo su obra ve en el depósito y que nunca sale crudo del servidor.
6. **Discord, a lo sumo una vez:** el primer cuadro del día se publica después de responder (`afterResponse`). Antes se
   **reclama** (`claim_photo_frame_publication`: un solo llamador lo gana); se publica y se marca. Una reclamación de más de
   5 minutos (quien la tenía murió) puede tomarse de nuevo: **ese es el único hueco** (el `messageNonce` de Discord solo cubre unos
   minutos). Tras 5 reclamaciones el cuadro se aparta (`publish_gave_up_at`) y ya no se reintenta; un administrador lo reabre con «Publicar de nuevo» (`reopen_photo_frame_publication`; queda quién y cuándo). El reintento es el cuadro
   siguiente de la obra, que prueba hasta 3 pendientes, los menos intentados primero. **No hay ruta programada:** los reportes
   tampoco la tienen para reintentarse (los reintenta el teléfono). Sin hilo en la obra no se publica.
7. **Dueña de sus fotos:** «mía» es la persona, con cualquier cuenta que haya tenido (`my_accounts()`, de la migración de cédula):
   quien entra en otro teléfono reintenta con la cuenta nueva un cuadro que mandó la vieja y se le contesta «ya está guardado»;
   otra persona no. `taken_by` sigue siendo la cuenta que actuó.
8. **Prueba de humo tras desplegar (obligatoria):** subir un archivo al depósito `photo-day` con el token de un usuario y leer
   `storage.objects.owner_id`: debe ser el uid de la sesión. Todo el diseño (`owns_photo_object` y el borrado) depende de eso;
   si viniera nulo, crear un punto y mandar un cuadro responderían «la foto no está subida».
9. **Prueba:** `./scripts/test-db.sh` (bloques 172 y 172b) y, en el proyecto de pruebas, que una persona de otra obra no lea ni mande, y
   que un administrador sin obra pueda crear un punto.

### Acceso por cédula y PIN: encendido

**Esto NO es parte del despliegue de diciembre.** Hasta el último paso de esta lista el teléfono sigue entrando como hoy
(correo y contraseña) y nada de lo de abajo cambia para quien ya usa la app: el interruptor de la base nace en falso y la
migración del paso 10 solo agrega. Se enciende **en este orden**; cada punto es condición del siguiente.

00. **Escribir el canario de la pimienta, antes de abrir el interruptor:** un administrador registra a una persona de prueba (o se corre el cargador): eso escribe el canario. **Comprobar que existe:** `select count(*) from public.access_pepper_canary;` debe dar 1. Mientras no exista, los registros y restablecimientos hechos por un residente y las activaciones y entradas desde un teléfono **fallan cerrados** con el error de configuración (un residente o un teléfono nunca lo escriben).
0. **Antes de empezar (ya hechos):** la migración del paso 10 aplicada (con `pgcrypto` en `extensions`); el servidor desplegado
   con estas rutas (`/api/auth/native/activate`, `/cedula-login`, `/pin` y `/api/people/*`); y **`drop_legacy` aplicado
   primero** (o el `REVOKE` de `reporting_ranking` confirmado): el registro anónimo da una sesión a cualquiera, y el ranking viejo
   de residentes era legible por toda sesión.
1. **Variables en Vercel** (nombres en `web/.env.example`; ninguna con valor en el repositorio):
   - `NUXT_CEDULA_PEPPER`: al menos 32 caracteres al azar, **con respaldo en el gestor de secretos y guardada aparte de la base**.
     Si falta o es más corta, registrar y entrar responden 500 y lo dejan en el registro (`[cedula] NUXT_CEDULA_PEPPER is missing
     or shorter than 32 characters.`, sin su valor). Perderla obliga a registrar a todos de nuevo; cambiarla deja de reconocer a
     quien ya está activo. **La regla con que se normaliza la cédula tampoco se cambia después** (ver «Para el dueño»).
   - `NUXT_DEVICE_CAPTCHA_REQUIRED`: se deja **vacía** (no se exige; el teléfono no manda ningún token de CAPTCHA). El CAPTCHA protege `POST /api/auth/native/device`, que es lo único
     que crea cuentas anónimas por este servidor: se puede encender (`true`) si hay abuso, y solo entonces el teléfono necesita la
     vista web que lo resuelve. Si el teléfono manda un token se pasa a Supabase.
2. **Texto de autorización de datos publicado por jurídica** (paso 10, punto 5). Sin él, activar responde «todavía no está disponible».
3. **«Allow anonymous sign-ins»** en Supabase (Authentication › Sign In / Providers): **hay que encenderlo**, porque cada
   teléfono tiene una cuenta anónima sin rol que no puede nada y **la crea ANTES de intentar entrar** (`POST /api/auth/native/device`),
   para que cada intento fallido se cuente contra ese dispositivo. **Lo que acota la creación de cuentas es el límite de Supabase
   para usuarios anónimos («Rate limit for anonymous users», por IP de quien llama) y el CAPTCHA de Supabase si se enciende; lo
   tiene que fijar el dueño** (no subirlo a 300 por hora sin pensarlo): sin ese límite, cada cuenta nueva da 3 intentos más contra
   una cédula antes de bloquearse (los 10 en total siguen valiendo). **La cuota de GoTrue se cuenta por la IP de quien llama a
   Supabase, y quien llama es este servidor** (las IP de Vercel): es una sola cuota para todos los teléfonos y se aplica antes de
   verificar el CAPTCHA; el servidor **no reenvía ninguna cabecera de IP del cliente** (se podría falsear). Evaluar con Supabase,
   **antes de salir en vivo**, si el límite anónimo alcanza para el uso esperado. Si se agota, `/device` responde 429 con
   `Retry-After` (esa cabecera sale **solo** por el límite de GoTrue; el 429 de `activate`/`cedula-login` es el bloqueo de ESE teléfono y trae `payload.retryAfterSeconds`); si el registro anónimo está apagado, 503 con la línea «Supabase refused an anonymous sign-up because anonymous
   sign-ins are off» en el registro. **Nada de lo del camino de entrada es llamable sin sesión:** `activate_account`,
   `sign_in_with_cedula` y `change_pin` exigen una cuenta de dispositivo, y los controles baratos (interruptor, bloqueo del
   dispositivo, credencial cerrada) responden **sin gastar un `crypt`** (cost 10, ≈ 60 ms); el punto de registro anónimo de GoTrue
   se puede llamar directo con la llave pública y solo da cuentas sin rol, que no leen ni escriben nada.

   **El requisito del despliegue: el límite de inicios de sesión anónimos de Supabase (y su CAPTCHA).** La llave pública de Supabase
   está dentro de la app, así que **cualquiera puede llamar directo al registro anónimo de GoTrue** (`POST /auth/v1/signup`) mientras
   «Allow anonymous sign-ins» esté activo, con el interruptor de cédula apagado o encendido: nada de este servidor lo cubre. **Lo único
   que acota cuántas cuentas anónimas se crean es la configuración de Supabase** («Rate limit for anonymous users», por IP de quien
   llama, y el CAPTCHA si se enciende): fijarla es el requisito, y es del dueño. Además, `POST /api/auth/native/device` (la ruta de este
   servidor que crea la cuenta del teléfono) **no tiene límite propio** —un contador en memoria no sirve en Vercel: cada instancia
   tiene el suyo y se reinicia— y sí se **niega (503) a crear cuentas mientras el interruptor `cedula_access_enabled` esté apagado**,
   lo que solo cierra esa ruta, no el registro directo. Como la cuota de GoTrue se cuenta por la IP de quien llama y por esta ruta
   quien llama es el servidor, **una sola cuota sirve a todos los teléfonos y un tercero puede agotarla** (429) y dejar sin cuenta
   nueva a los teléfonos legítimos: no abre nada, niega el servicio. Para repartirla, una de dos:
   - **Opción A, la más barata:** una **regla de límite de tasa del WAF de Vercel** (ver `vercel firewall`) sobre las tres rutas de
     entrada, con el número del punto 4 de abajo. Es la única que ve la IP real del teléfono por esta ruta.
   - **Opción B:** que **el teléfono cree su cuenta anónima directamente contra Supabase** (`signInAnonymously` con la llave pública):
     GoTrue ve la IP del teléfono y la cuota es por teléfono, no global. **Costos:** es un cambio en la app, no en el servidor; y
     entonces `/device`, el interruptor y el CAPTCHA por este servidor **dejan de proteger la creación de cuentas** (el 503 con el
     interruptor apagado ya no frena nada): queda solo el CAPTCHA de Supabase, si se enciende, y el límite por IP de GoTrue.
   **Si no se hace ninguna cosa de esas** (ni el límite de Supabase fijado a propósito): la entrada sigue siendo segura (una cuenta
   anónima no puede nada y cada cédula tiene su tope total), pero se pueden crear cuentas sin freno, o agotar la cuota y **ningún
   teléfono nuevo podrá activarse ni entrar mientras dure**; el proyecto acumulará cuentas anónimas (limpieza manual, abajo).
   **Limpieza (las cuentas anónimas sin dueño se acumulan en `auth.users`; también las de teléfonos reemplazados):** no hay
   limpieza automática; manual, como operador, en el editor SQL, fuera de hora pico y cada cierto tiempo (primero contar, luego
   borrar). Una cuenta con historial de obra (`project_assignments`) no se puede borrar y se deja:

   ```sql
   select count(*) from auth.users u
   where u.is_anonymous and u.created_at < now() - interval '14 days'
     and coalesce(u.raw_app_meta_data ->> 'role', '') = ''
     and not exists (select 1 from public.people p where p.user_id = u.id)
     and not exists (select 1 from public.project_assignments a where a.user_id = u.id)
     and not exists (select 1 from public.person_accounts b where b.account_id = u.id);
   -- el mismo `where` en un `delete from auth.users u where …` cuando el conteo sea el esperado.
   ```
4. **Regla del WAF de Vercel (el único número):** 20 llamadas por 10 minutos por IP a `/api/auth/native/device`, `/activate` y `/cedula-login` (una
   cuadrilla en la misma antena comparte IP; si estorba, se sube sin publicar versión). El servidor **no tiene limitador propio**
   (la aplicación no tiene ninguno que reutilizar): lo acotan el WAF, los límites de Supabase y, en la base, el bloqueo por
   dispositivo y por cédula.
5. **Pruebas con `curl` antes de abrir** (cada una con la sesión de una cuenta de dispositivo recién creada con `/device`):
   - con el interruptor cerrado, `POST /api/auth/native/cedula-login` responde 503 «Todavía no está disponible»;
   - una cédula o clave falsa responde siempre el mismo 403 `invalid_credentials` (nunca 401: el 401 es «sin sesión»), sea cual sea el motivo; **tras 3 intentos desde el mismo dispositivo
     responde 429 con `payload.retryAfterSeconds` (bloquea ese teléfono, no a la persona), y desde otro dispositivo sigue respondiendo 403 `invalid_credentials`**; tras 10
     en total contra una misma cédula responde 403 `reset_required` «Acceso bloqueado. Pide que te lo restablezcan.»;
   - **con un token de CAPTCHA falso** `/device` debe fallar solo si el CAPTCHA de Supabase está encendido (si lo crea, no se aplica);
   - con una persona de prueba registrada: activar con su clave, y luego `GET <URL de Supabase>/auth/v1/user` con ese token
     (cabeceras `Authorization: Bearer <token>` **y `apikey: <llave pública>`**) dice `is_anonymous: true`, `GET /api/projects` da
     200 con su rol y, **sin activar**, una cuenta de dispositivo nueva da 403.
6. **Registrar a las personas:** el residente de cada obra registra a sus almacenistas (nombre, cédula, empresa) con
   la pantalla «Personas» (`/personas`), o `POST /api/people`; la
   **clave aparece una sola vez**: se **entrega en persona** (ni por mensaje ni por chat) y no se guarda. La oficina registra
   residentes y SST. La **empresa es texto libre** que escribe quien registra: no está verificada contra nada.
7. **El dueño confirma el fin de la gracia de 15 días** de `can_report_in` para cuentas sin ningún rol.
8. **Antes de abrir, `NUXT_NATIVE_REPORT_ENABLED=true`** en Vercel (sin él, quien entra no ve la pantalla de reporte) **y la versión de la autorización publicada igual a la del teléfono** (`src/onsite/account/consent.ts`; el `sha256` se obtiene con `shasum -a 256` del texto exacto; si el servidor pide otra versión, el teléfono dice «Actualiza la app»).
9. **Abrir el acceso:** `select public.set_cedula_access(true);` (o `PUT /api/people/access-switch` con `{"enabled": true}`). Para
   apagarlo de golpe: `select public.set_cedula_access(false);` (lo ya activado sigue valiendo; nadie nuevo entra).
10. **Prueba de punta a punta con una persona de verdad:** registrar a un almacenista, que active con su clave, que reporte, y
   al cierre de esa semana comprobar que le llegan los recordatorios y aparece en la tabla. Que entre en otro teléfono con su
   PIN y compruebe que el primero queda sin rol.
11. **Restablecer, retirar y mover:** el residente ve a los almacenistas de su obra con `GET /api/people`, y si ve «entró en otro
    teléfono» o «bloqueada» que no reconoce, **restablece** con un toque (`POST /api/people/<id>/reset-access`: el PIN y la clave
    dejan de valer, el teléfono ligado pierde el rol al instante y sale una clave nueva para entregar). Para quitarle el rol a
    alguien: `retire_person` (`POST /api/people/<id>/retire`); `reinstate_person` y `move_person` solo la oficina. **Quien
    registra se retira, no se borra.**

**Para el dueño:**
- **La cédula se normaliza así, y no se podrá cambiar después:** se quitan espacios, puntos, comas, guiones y los ceros de la
  izquierda, y deben quedar de 5 a 12 dígitos; cambiar esa regla después equivale a perder la pimienta (nadie se reconoce).
  **Un pasaporte con letras no puede entrar en esta versión.**
- **El PIN de 4 números es débil por naturaleza** (10.000 combinaciones): lo que protege es que 3 intentos fallidos bloquean a la
  persona 15 minutos (y el bloqueo se duplica hasta un día), y que nadie, ni la oficina, puede leer el PIN guardado. Si el PIN es
  fácil de adivinar el sistema no lo acepta.
- Con todo apagado nada cambia hoy. Antes de abrir hacen falta: la pimienta en Vercel (con respaldo), el texto de autorización de
  jurídica y «Allow anonymous sign-ins» en Supabase, y confirmar con Supabase que la cuota de cuentas anónimas alcanza.
- Un residente registra a sus almacenistas y entrega la clave en persona; si ve algo raro, restablece con un toque. **Un residente que solo tiene cédula (sin correo) no puede usar «Personas»**: esa pantalla pide una sesión de correo.

### Quien pide eliminar su cuenta, corregir un cargo, y las claves del día

- **Eliminar la cuenta.** Desde la app, la persona pide eliminar su cuenta (`POST /api/auth/native/delete-request`): no se borra nada; en «Personas» su fila dice «Pidió eliminar su cuenta el …» y, solo a la oficina, ofrece «Borrar a esta persona». Retirarla o reintegrarla **no** borra la solicitud; borrarla la termina. **Qué hace «borrar»** (`erase_person`), con exactitud: primero **todo lo que hace retirar** (el teléfono pierde el rol y la obra, las obras de su cuenta de correo unida terminan y queda en el evento, la clave pendiente deja de servir); luego **se borra** su nombre, su empresa, su cédula (la huella y los cuatro últimos números), su PIN y su clave, el nombre en las copias de sus propios eventos, los eventos de **otras** fichas donde ella era quien actuó (si registró, restableció o unió a alguien) y las asignaciones de sus teléfonos (queda «Persona eliminada»; solo `erase_person` puede reescribir eso, y ninguna otra cosa puede modificar un evento) y sus enlaces a cuentas de correo (así esa cuenta se puede unir después a la persona correcta). **Se conserva, a propósito:** `reports.author_name`, el nombre de quien tomó cada foto y lo que ya se publicó en Discord, que son el registro del trabajo («quién reportó») — **Discord no se toca**, ni los mensajes ya publicados ni las hojas o copias que alguien haya hecho —; el registro de lo que se hizo con su ficha (con el nombre de quien lo hizo, no el de ella); y la cuenta anónima de su teléfono, sin rol, que ya no sirve a nadie. Una persona nueva con la misma cédula es otra persona y no hereda nada. **El área legal debe confirmar que conservar el nombre en los reportes ya enviados es correcto frente a una solicitud de eliminación.** Desde ahora los eventos que una persona genera sobre sí misma guardan una referencia (su cuenta), no una copia de su nombre. Una persona retirada ya no puede pedir su eliminación desde la app (su cuenta ya no está ligada): lo pide a la oficina. **En cuánto tiempo se responde una solicitud: lo define el área legal** (hoy no hay un plazo escrito).
- **Corregir un cargo** se puede mientras la persona no haya activado («Cambiar cargo», solo la oficina, con registro); después ya no. Un nombre mal escrito en el listado se corrige volviendo a importarlo o a cargarlo con el nombre bien: si la persona aún no activó, el nombre se actualiza (el resultado dice «actualizada»); a quien ya activó nunca se le cambia nada por una carga.
- **Claves al día.** Cada persona que registra o restablece puede entregar **100 claves temporales al día**; «Personas» avisa a partir de 80. Entregar 300 claves exige tres días o varias personas, y cada clave vence a los 7 días: conviene repartir las entregas.
- **Canario de la pimienta.** La primera vez que **un administrador** (o el cargador del dueño) usa la pimienta, la base guarda una huella (un residente o un teléfono nunca la escriben: no podrían sino fijar un valor equivocado) (HMAC de un texto público con la pimienta). Desde entonces el servidor y el cargador la comprueban: si la pimienta no es la de esa base, el cargador se detiene («la clave secreta no es la del servidor») y el servidor responde con un error de configuración, sin escribir ni mostrar la pimienta. Si de verdad se cambió la pimienta a propósito, nadie podrá entrar: no se hace (ver «Lo que no se puede cambiar»). **Cuándo restablecerlo:** solo si el primer valor que se escribió fue una pimienta equivocada (una carga o un primer registro con la clave mala) y todavía no hay personas que importen, o si se registró de nuevo a todo el mundo con otra pimienta. Lo hace **el dueño de la base**, desde su conexión: `select public.reset_pepper_canary();` (ningún rol de la API puede llamarla); queda una línea en `people_maintenance_loads` con quién y cuándo, sin secreto, y el siguiente uso de confianza escribe el nuevo.

### Si el primer canario se escribió con una pimienta equivocada

Se nota porque el servidor correcto responde con el error de configuración («su clave secreta no es la de esta base») o porque el cargador se detiene con «no es la del servidor». Paso a paso:

1. **Dejar de registrar y de importar** (no cargar más con la pimienta mala) y confirmar cuál es la pimienta que tiene el servidor.
2. **Si todavía no hay personas registradas** (o solo las de prueba): el dueño de la base corre `select public.reset_pepper_canary();` desde su conexión. El siguiente uso de un administrador o del cargador escribe el canario bueno.
3. **Si ya hay personas registradas con la pimienta equivocada:** esas personas **no pueden entrar** (sus huellas no coinciden con ninguna cédula escrita con la pimienta buena) y repetir la carga con la pimienta buena no las arregla, las duplica. En este orden: (a) el dueño corre `reset_pepper_canary()`; (b) la oficina **borra a cada una de esas personas** en «Personas» («Borrar a esta persona», una por una; el cargador no borra) o, si son muchas, el dueño pide a quien mantiene la base borrarlas con `erase_person` desde el editor SQL, como administrador; (c) se **corre de nuevo el cargador** con la pimienta buena (el primer uso escribe el canario bueno) y se les entregan sus claves temporales otra vez. Quien ya activó con la pimienta mala tendrá que activarse de nuevo. No se cambia la pimienta del servidor para que coincida con la mala si ya hay gente entrando con la buena.
4. Comprobar: `select count(*) from public.access_pepper_canary;` da 1 y el servidor deja de responder el error de configuración.

### La cuenta de correo unida a una persona (qué pasa con ella)

La oficina puede unir a una persona la cuenta de correo que ya tiene («Unir con cuenta de correo»). Reglas, todas **vueltas a comprobar cada vez que cuentan** (al leer lo «mío» y al heredar obras, no solo al unir): correo confirmado, no anónima y el mismo cargo que la persona. Si el rol de esa cuenta cambia después (p. ej. a administrador) o se desconfirma, se ignora y la lista de «Personas» lo marca. **Retirar** a la persona termina también las obras de su cuenta de correo unida (en el mismo paso, con una nota en el evento); **reintegrarla no las devuelve** (se asignan de nuevo); quitarle su rol en Supabase sigue siendo del dueño. **Restablecer el acceso** no toca la cuenta de correo (es un asunto del teléfono). **Quitar la cuenta** termina las obras que la persona heredó de ella y dice cuántas; las que la oficina le dio directamente se quedan.

### Cargar el listado de personal (lo corre el dueño de la base)

Para tener a toda la gente registrada **antes** de que nadie abra la app. Es un script que **corre el dueño desde su terminal**, con
su propia conexión a la base; no pasa por la API y ninguna función suya está a disposición de ningún rol de la API (ni siquiera
`service_role`). Registra a cada persona como `registrada`, **sin clave** (las claves se entregan una por una con «Restablecer
acceso»), con las mismas reglas que «Importar listado» de «Personas».

El script **no pone la cadena de conexión en ningún argumento de proceso** (la separa y se la pasa a `psql` por el entorno, junto con nada más: ni la pimienta) y, si la base responde con un error, imprime **solo su clase** (`SQLSTATE …`) y el lote y la fila donde pasó, nunca las líneas de detalle (que pueden traer una fila). Si un lote falla, imprime antes lo que ya se confirmó; volver a correrlo no repite nada.

Antes de escribir, el script imprime **a qué base va** (servidor, puerto y nombre de la base; nunca el usuario ni la clave) y **cuántas filas escribiría**, y pide **escribir el nombre de la base** (o `--yes` en un script); sin eso no escribe. Lee el archivo en UTF-8 o, si no lo es, en Windows-1252 (el «CSV» de una hoja en Windows), con coma, punto y coma o tabulador; **se niega** a cargar un archivo con caracteres dañados. Los números de fila son **las líneas del archivo** (el encabezado es la 1) y termina con código distinto de cero si la base rechazó alguna fila. Una cédula con decimales (`…,00`) o en notación científica **no es una cédula**: sale como «cédula inválida», nunca recortada.

Antes: la migración `20261203000000_cedula_accounts` aplicada (si falta, el script lo dice y no hace nada) y las dos variables en
**tu terminal**, nunca en el chat ni en un archivo (el script no las imprime ni las escribe):

```sh
export NUXT_CEDULA_PEPPER='…'            # la misma pimienta que tiene Vercel (al menos 32 caracteres)
export KLIMA_DB_URL='postgresql://…'     # Supabase → Project Settings → Database → Connection string (la del dueño)
cd web
bun run load-people listado.csv --dry-run   # lee y cuenta; no se conecta y no necesita ninguna de las dos
bun run load-people listado.csv             # carga
```

El CSV (de la hoja guardada como CSV, con coma o con punto y coma) trae las columnas **Nombre, Empresa, Cédula, Cargo** y, si las
tiene, **Ubicación** (se lee, no se guarda), **Código de obra** y **Correo** (la cuenta de correo que la persona ya tiene, para unirla).
Los títulos se reconocen sin importar mayúsculas ni tildes («Cédula», «CEDULA», «cédula de ciudadanía»). Un cargo que es solo de
asistencia (no es residente, SST ni almacenista) **se deja fuera y se cuenta**; un código de obra que no existe carga a la persona
sin obra. La cédula se normaliza y se convierte en su huella con los **mismos módulos** que las rutas, y el cargo se convierte en rol
con **la misma función** que usa el listado de la web: lo que cargó una cosa lo encuentra la otra.

**Lo que imprime** son solo cuentas y números de fila (desde 1, después del encabezado): cuántas `creada`, `ya_registrada`…, qué
filas eran solo asistencia, tenían una cédula inválida, datos incompletos, una obra desconocida o un correo que no se pudo unir. **Nunca**
un nombre, una cédula, un correo ni una de las dos variables. Correrlo dos veces con el mismo archivo no crea nada nuevo. Va en lotes
de 300, cada uno en su propia transacción. **Auditoría:** cada persona queda con el evento «registrada» cuyo actor no es ninguna
cuenta y cuyo nombre dice `carga de mantenimiento`, y cada lote deja **una línea** en `people_maintenance_loads` (fecha, quién
lo corrió, cuántas filas, cuántas creadas, ya estaban y no pasaron): ni un nombre ni un número.

### Lo que no se puede cambiar después de aplicar por primera vez

- **Las tablas encadenadas.** Cada fila entra a `om_ledger` con el hash de `to_jsonb(fila)`. Agregar, quitar,
  renombrar o cambiar el tipo de **cualquier** columna rompe la verificación de todas las filas viejas: lo que haga
  falta va en una tabla nueva. Son:
  - `terms_acceptances` y `om_farm_points`;
  - las de las visitas: `om_visits`, `om_visit_closings`, `om_visit_fixes`, `om_visit_media`, `om_media_transcripts`,
    `om_visit_texts` y `om_visit_reviews`;
  - las de los visitantes: `om_visitor_reports`, `om_visitor_departures`, `om_visitor_media`,
    `om_visitor_transcripts`, `om_visitor_texts` y `om_visitor_reviews`;
  - las de las alertas: `om_alerts` y `om_alert_reviews`;
  - el propio `om_ledger`, y las fórmulas `om_chain_hash` y `om_row_hash` (zona horaria UTC,
    `extra_float_digits = 1`).
- **Las etiquetas de los enums que guardan esas filas.** Se pueden agregar valores, nunca renombrarlos ni quitarlos:
  `client_platform`, `om_close_reason`, `om_fix_kind`, `om_fix_status`, `om_place_status`, `om_visit_point`,
  `om_visitor_point`, `om_alert_rule`, `om_alert_severity`, `om_alert_verdict` y el de antes, `media_kind`.
  Una actualización mayor de Postgres que cambie cómo `to_jsonb` escribe el texto también rompería la verificación:
  pruébala antes.
- **Las de solo agregar, sin cadena:** `site_presence_events`, `om_catalog_fetches`, las tablas `*_posts` y
  `om_thread_refusals`.
  - Se pueden agregar columnas.
  - Ninguna fila se cambia ni se borra sin una migración que levante su disparador; la retención necesitará una.
  - La etiqueta `presence_kind` queda congelada, también en los teléfonos.
- **En los teléfonos (`onsite.db`, solo se agrega, para siempre):**
  - de la v1, el CHECK de `outbox_entries.stage`;
  - de la v2, las columnas y los CHECK de `presence_events` (`kind`, `radius_m` de 100 a 2000, `boot_count ≥ 0`) y
    `presence_farms`.
- **En la práctica, por los datos:**
  - los valores de `report_type` (`obra`, `sst`, `almacen`) y el motivo `seguridad_trabajo`;
  - en cuanto exista un pendiente del SST, la web solo va hacia adelante.


## Historia: el rediseño y los terrenos (ya en producción)

Las migraciones del rediseño (`20261130040000` a `20261130120000`) y la de los terrenos (`20261201000000_site_groups`)
ya están en producción, con su código. Sus instructivos se retiraron de esta guía: permitían `apply_migration` y otro
tiempo de espera, y no deben seguirse para nada nuevo. Siguen en el historial de git
(`git log -p -- web/docs/operacion.md`). Lo que de ellos queda pendiente, `20261130130000_drop_legacy`, está en
«Despliegue de diciembre de 2026» («`drop_legacy`, aparte»). Un terreno mal juntado se separa en `/asignaciones`
(«Terrenos: obras que comparten sitio»).

## Granjas en operación (visitas de O&M)

Las granjas que Solarverso ya tiene en operación entran a `projects` en la primera copia después del
despliegue (`in_operation = true`, `under_construction = false`; con el robot, sin hilo de Discord:
cuando un admin las trae de nuevo con `POST /api/projects/sync` desde la consola del navegador, como se describe en «El sello de ubicación», reciben el hilo si no tienen y nadie más lo usa; las obras nunca: su hilo lo pone una persona).
Los residentes no las ven: no se ofrecen en «¿Cuál es tu obra?», no reciben recordatorios y no salen
en el tablero ni en los avisos si no tienen gente.

Cómo y cuándo se despliegan: «Despliegue de diciembre de 2026» (el tope de filas en el paso 1, las migraciones en el
paso 2 y la copia con su región en el paso 5).

**El registro encadenado:** las columnas de `terms_acceptances`, `om_farm_points`, `om_visits`,
`om_visit_closings` y `om_visit_fixes` **no pueden cambiar nunca después del primer despliegue** (un campo nuevo
cambia el hash de todas las filas viejas y la cadena deja de verificar); una prueba fija la lista exacta. Si hace
falta más, va en una tabla nueva. Un hueco en `om_ledger.seq` es una transacción deshecha, no un borrado: lo que se
borra o se cambia aparece como un eslabón roto (`verify_om_ledger`). Ninguna coordenada de una persona se guarda en
estas tablas: el teléfono manda solo si está dentro del radio de una granja.

**La excepción a «nunca se bloquea una visita»:** una visita cuya hora de apertura corregida tenga más de 15 días
se rechaza (ya no podría reportarse). Las negativas son exactamente: no ser técnico, términos sin aceptar, esa regla de 15 días, no ser el autor, ids obligatorios mal formados, una granja desconocida o de la otra clase (prueba/real) y más de 50 lecturas. Una granja desactivada después de que el teléfono bajó su catálogo sí recibe la visita. Un identificador del teléfono (`deviceId`) o una versión de la app ilegibles se guardan vacíos y la visita abre.

**Después de la primera copia:** entra como admin a `/asignaciones` → Obras y ponle **región** a cada
granja nueva. Mientras no la tenga, cuenta como «en mis zonas» para todos los técnicos.

**El instante del despliegue** (`select now();`, en UTC, anotado en el paso 4 de «Despliegue de diciembre de 2026»):
lo necesita la reversión de abajo, que solo debe tocar las granjas que creó ese despliegue.

**Volver atrás.** Si se revierte el código después de la primera copia, el tablero viejo, «Asignaciones»
y los avisos muestran las granjas sin filtrar. Si hay que quitarlas (solo con autorización del dueño,
nunca como rutina), desactívalas, sin borrar nada; son las que ya operan, no están en obra y no tienen
reportes, personas, correcciones de punto ni visitas:

```sql
update public.projects p set active = false
where p.in_operation and not p.under_construction
  and p.created_at >= '<instante del despliegue>'
  and not exists (select 1 from public.reports r where r.project_id = p.id)
  and not exists (select 1 from public.project_assignments a where a.project_id = p.id)
  and not exists (select 1 from public.om_farm_points f where f.project_id = p.id)
  and not exists (select 1 from public.om_visits v where v.project_id = p.id);
```

## El reporte de la visita (O&M)

Lo escriben `20261202029000_oym_visit_storage` (el bucket de los archivos de las visitas) y
`20261202030000_oym_visit_report`. Cómo se aplican, con la revisión de candados sobre `storage.objects` y la prueba
de foto de un residente: «Despliegue de diciembre de 2026», paso 2.

**Quién escribe qué.** La transcripción, la revisión (y su fallo) y el registro de lo publicado los escribe solo el
robot de recordatorios (`NUXT_REMINDER_BOT_EMAIL` / `NUXT_REMINDER_BOT_PASSWORD` deben estar puestos en el
entorno del despliegue; sin ellos la revisión responde «no disponible» y queda en el registro con el ámbito
`visit-review`, y el reporte se guarda igual). El token del técnico recibe `42501` en esas cinco funciones. Cada archivo
guarda `content_sha256` y `byte_size`, calculados por el servidor; **las columnas de `om_visit_media`,
`om_media_transcripts`, `om_visit_texts` y `om_visit_reviews` no cambian nunca después del primer despliegue.**

**El robot de recordatorios, en el reporte y en la publicación de la visita.** Cada revisión o publicación que deriva
filas (transcripciones, revisión, registro de lo publicado) abre **una sesión del robot y la cierra al terminar**
(un inicio y un cierre de sesión por petición; las revisiones que no derivan nada no la abren). Antes de OyM 1,
comprueba en Supabase (Authentication → Rate Limits) que el límite de inicios de sesión alcance para el uso esperado
de los técnicos. Las variables de Vercel que hacen falta son `NUXT_REMINDER_BOT_EMAIL` y `NUXT_REMINDER_BOT_PASSWORD`, y la
cuenta debe tener `app_metadata.role = 'robot_recordatorios'`: si el rol falta o es otro, la base responde que
solo el servidor puede escribir esas filas; el servidor lo registra con el ámbito `visits` y le contesta al técnico
«no disponible» (reintentable), nunca un mensaje que lo culpe. **La contraseña del robot ahora también puede falsificar
transcripciones, revisiones y publicaciones de O&M:** protégela igual que antes (solo Vercel, rotación como en el ADR 0002) y,
más adelante, considera una cuenta robot propia para O&M, con su propio rol.

**Publicar la visita en el hilo de la granja** (`POST /api/visits/[id]/publish`, lo dispara el teléfono al cerrar y
revisar). Un mensaje por visita y sus archivos debajo, de a 10, con
llaves propias (`visit:<id>`, `visit-media:<ids>`); lo publicado queda registrado por el robot, y un reintento solo
publica lo que falta. Cada foto se vuelve a limpiar y se verifica contra su huella antes de publicarse: una que no
coincide o que ya no se limpia **no se publica** y queda en el registro (ámbito `visits`, solo id y tamaño); el resto sale.
Una granja sin hilo (o un hilo donde el bot no puede escribir, códigos de Discord 50001, 50013 y 10003) responde
`no_channel`: no se publica nada y la visita queda guardada; la oficina la ve «no publicada». **Quién reintenta cuando
se le pone hilo a la granja:** el barrido diario del robot (TOyM.7, «Publicar lo no publicado», solo el texto) y el teléfono
(una vez al día durante 7 días, TOyM.9). **Hasta que TOyM.7 exista, nadie:** un admin la vuelve a disparar pidiéndole al técnico
que abra la visita en la app. Una granja desactivada después de la visita publica en su hilo si lo tiene. El mensaje no
nombra a terceros (solo rol y empresa). El mensaje nunca lleva lugar, lecturas, reloj ni alertas.

## Los visitantes (O&M)

Los escriben `20261202034000_oym_visitor_storage` y `20261202035000_oym_visitors`; cómo se aplican, en
«Despliegue de diciembre de 2026», paso 2. Las columnas de sus seis tablas encadenadas no cambian nunca después del
primer despliegue («Lo que no se puede cambiar después de aplicar por primera vez»). El aviso de privacidad de la
entrada de cada granja va **antes** de encender el reporte de visitantes ahí.

## El registro de ingreso a las minigranjas

El teléfono de cada cuenta avisa «entré / salí de la granja X a la hora T» (`POST /api/presence/events`) y baja el
catálogo de granjas que vigila (`GET /api/presence/farms`). **Ninguna coordenada de una persona llega al servidor**: el
teléfono decide adentro si está en el área de una granja y manda solo el hecho. Lo escribe
`20261202050000_site_presence`; cómo se aplica, en «Despliegue de diciembre de 2026».

**El catálogo es solo para quien registra.** A quien el registro no le aplica todavía (sin términos que lo cubran) la
base le responde una lista vacía, nunca el punto de una granja: hoy, a todos menos a los técnicos de O&M que aceptaron
sus términos. Si algún día llega a 1000 granjas, el servidor lo deja en el registro con el ámbito `presence`.

**Antes de encender el registro en el teléfono para cualquier rol que no sea técnico de O&M:** la base guarda los
ingresos de esas cuentas **solo** si la persona aceptó un texto de términos marcado como que cubre el registro de
ingreso de todas las cuentas (`terms_versions.covers_site_presence = true`); si no, cada ingreso responde
`sin_terminos` y no se guarda nada. El texto de O&M (`2026-12-03`, versión 2, que publica su migración `20261203010000_terms_v2`; jurídica la confirma antes de encender O&M: paso 9 de «Despliegue de diciembre de 2026») cubre
solo al técnico (su cláusula de la sección 2), así que sus ingresos se guardan con lo que ya aceptó. Cuando jurídica apruebe el texto con la cláusula de registro de
ingreso (§R.6.4 del diseño), su migración lo publica con la marca, en el mismo despliegue que lo pone en
`app/features/terms/text.ts` (`TERMS_VERSION`, `TERMS_TEXT`) y con `TERMS_REQUIRED_ROLES` para todos en la app nativa:

```sql
insert into public.terms_versions (version, text_sha256, covers_site_presence)
values ('<AAAA-MM-DD>', '<sha256 del texto, en hex>', true);
```

**Granjas sin punto:** las que Solarverso no ubica (sitio vacío o en (0, 0)) y nadie corrigió **no entran al
catálogo**: ningún teléfono las vigila. Para verlas, solo lectura:

```sql
select p.code, p.name from public.projects p
where p.active and not p.is_test and (p.under_construction or p.in_operation)
  and not exists (select 1 from public.om_effective_point(p.id))
order by p.code;
```

Hoy un punto se corrige solo desde la base (`select public.set_farm_point(<id>, <lat>, <lon>, <radio>, '<motivo>')`,
con la sesión de un admin); no hay pantalla.

**Quién lee los ingresos:** cada persona los suyos y auditoría (`app_metadata.auditor = true`) todos; nadie más, ni la
oficina sin la bandera. Nadie los cambia ni los borra (la retención llegará en su propia migración).

**Cómo leer una salida** (para quien consulte `site_presence_events`). Una `llegada` lleva la hora en que el teléfono
entró al área. Una `salida` es de dos clases, y `exit_observed` las separa:

- `exit_observed = true`: el teléfono vio la salida (el sistema avisó que salió mientras la vigilaba sin cortes, o una
  lectura precisa afuera llegó poco después). `occurred_at` es la hora en que salió.
- `exit_observed = false`: «visto en la granja por última vez a esa hora». No se sabe cuándo salió de verdad; **nunca
  prueba que la persona salió a esa hora**. Un teléfono viejo que no lo dice queda en `false`: nunca se supone que la
  salida se vio.

En una `llegada` el valor es vacío (`null`), y la base no deja escribirlo de otra forma. Una revisión, una alerta o
un cálculo de horas que use la hora de salida debe decir cuál de las dos clases usó.

## El día del lanzamiento: qué decirle a la gente

Dos mensajes listos para reenviar, antes de las 6:00 a. m.

**A los residentes (WhatsApp):**

> Hola. Hoy se actualiza la app de reportes de obra. Antes de ir a la obra, ábrela una vez con
> señal (con el wifi de la casa) y espera unos segundos a que se recargue.
>
> Si te dice «Aún no tienes proyectos asignados», ciérrala del todo (deslízala fuera de las apps
> recientes) y ábrela otra vez.
>
> Si te pregunta «¿Cuál es tu obra?», elige la tuya con cuidado: solo la eliges una vez.
>
> Ahora son tres reportes al día: mañana, mediodía y tarde.

**A la oficina:**

> Hola. Hoy sale la versión nueva de Klima Onsite. Recarguen (F5) las pestañas que tengan
> abiertas. Las obras de cada persona, las regionales de las obras y de los líderes y los avisos
> están en el menú: «Asignaciones» (solo admin) y «Avisos».
>
> Ojo con la tabla semanal: esta semana cuenta desde el lanzamiento, así que los mediodías del
> lunes y del martes salen como no enviados para todos, y lo máximo que alguien puede sacar es 16
> de 18. Las rachas empiezan de cero.

## Límites conocidos

- **Un pendiente del SST solo lo cierra un SST** (por la regla de bloqueos por tipo). Si la obra se queda sin SST, el
  pendiente sigue en el tablero («🦺 Pendientes de seguridad») sin que nadie de la app lo pueda cerrar: ni el
  residente, ni el almacenista, ni la oficina. Hasta TR.5, dos remedios: (1) un admin le asigna la obra a un SST en
  `/asignaciones` y ese SST dice en su reporte que ya se corrigió; (2) el operador lo cierra a mano en el editor SQL de
  Supabase (no hay pantalla, y la app no puede: nadie tiene permiso de escribir bloqueos), dejando sin reporte de
  cierre, que es justo el caso que la regla no mira:

  ```sql
  update public.blockers set status = 'cerrado', closed_at = now()
  where id = '<id del pendiente>' and category = 'seguridad_trabajo' and status = 'abierto';
  ```

- **iPhone:** las notificaciones (recordatorios y avisos) solo funcionan con la app **instalada**
  en la pantalla de inicio; en Safari sin instalar no se ofrecen. Además, el envío en segundo plano
  al volver la señal es solo de Chrome en Android: en iPhone el reporte sale al abrir la app con
  señal, y Safari puede borrar los datos de un sitio sin uso durante 7 días.
- **Hora de los recordatorios:** salen a las 8:30 a. m., 12:30 p. m. y 5:00 p. m. (y el de oficina
  a las 3:00 p. m. los lunes, miércoles y viernes), pero en el plan Hobby de Vercel cada tarea corre
  una vez al día y Vercel solo garantiza la hora, no el minuto: el de las 12:30 puede salir en
  cualquier minuto entre las 12:00 y las 12:59 p. m. (antes o después de las 12:30, nunca en otra
  hora). En el plan Pro llega en el minuto exacto. Un recordatorio que no alcanza a llegar antes de que
  termine su momento se descarta.
- **Sin calendario de festivos:** los recordatorios salen de lunes a sábado, también en festivo.
- **La tabla de la semana no sabe de festivos ni de obras paradas:** cuenta siempre 18 momentos
  (o los que quedan desde que la persona recibió su obra). Una semana con festivo o con la obra
  detenida baja a todos por igual; léela con eso en mente. La racha mira hacia atrás un año como
  máximo.
- **Sin ubicación con la app cerrada:** el sello solo sabe lo que el teléfono sabía al reportar.
- **Sin recuperación de contraseña por correo** (ver arriba).
- **Asignaciones con pantalla, el resto no:** la obra de cada persona, los terrenos, las regionales
  de las obras y las de los líderes se manejan en `/asignaciones` (solo `admin`). Los roles de las cuentas y el
  hilo de Discord de una obra se siguen cambiando en Supabase.
- **Revisión con Claude:** necesita señal. Sin ella el reporte se guarda y se envía igual, y se
  revisa después; nunca se bloquea.

## «Cómo va la obra» (rama aparte `cronograma-avance`, no incluida en la entrega)

Solo si esta rama se publica. Lleva **una migración**, `20261203030000_solarverso_report` (dos columnas en `projects` y
dos funciones), con las reglas de siempre: **sola, en su propia llamada y su propia transacción**, con
`set local lock_timeout = '3s';` primero. Va después de `20261203021000` (no depende de las de cédula; sí de
`is_admin` e `is_reminder_bot`, ya aplicadas).

- **Orden.** Lo preferible es aplicarla **antes** de publicar el código. No es obligatorio: sin ella, la ruta
  `GET /api/projects/:id/schedule` responde solo con el hito (sin actividades ni suministros) y deja una línea en el log
  (`cronograma`: «20261203030000_solarverso_report is not applied»); la tarea diaria no puede pedir los reportes, lo
  registra y la copia de proyectos sigue igual. Nada falla con un 500.
- **Comprobar que quedó:** `select to_regclass('public.projects') is not null and exists (select 1 from information_schema.columns where table_name = 'projects' and column_name = 'solarverso_report');`
- **Permiso de la cuenta de servicio de Solarverso.** El reporte se lee con la misma cuenta que lee la lista
  (`solarversoUsername`), y hay que confirmar que puede leer `/project/:id/activities/report_project/`. Cómo saberlo en el
  log de la tarea de las 4:00 (ámbito `cronograma`):
  - **Una sola línea** con un error 401/403 (o `403`/`401` en la respuesta) y ninguna otra de reportes: la cuenta está
    rechazada. La tarea para al primer rechazo y no vuelve a iniciar sesión; ninguna obra tendrá actividades ni
    suministros hasta que Solarverso le dé el permiso.
  - Varias líneas `404`, una por obra: esas obras no existen allí; las otras sí se leen.
  - «Out of time for the reports: N obras wait for tomorrow»: Solarverso estuvo lenta; se agota a los 120 s y mañana
    empiezan las obras con el reporte más viejo.
  - «Solarverso sent no usable report» o «kept the previous»: el reporte llegó vacío o con la forma cambiada; la obra
    conserva el anterior con su fecha.
  - Ninguna línea `cronograma`: todo se leyó.

