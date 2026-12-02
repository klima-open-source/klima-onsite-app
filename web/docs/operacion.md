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

**Desplegar, en este orden exacto** (cada migración en su propia transacción: `begin; <archivo>; commit;` o
`psql --single-transaction`, nunca dos juntas, nunca `apply_migration` sin su `lock_timeout`):

1. Las migraciones de O&M `20261202000000` … `20261202050000`, cada una según sus propias instrucciones. Van antes
   porque `20261202060000` reemplaza `has_app_role`, que crea `20261202000000`: al revés, la de O&M fallaría después
   (la función ya existiría) y el historial quedaría fuera de orden.
2. `20261202060000_reporting_roles` (solo funciones: lista de roles, asignar, la lista del admin y quién cuenta como
   residente asignado en el cronograma).
3. `20261202070000_safety_work_reason`, sola y **confirmada** (`commit`): agrega el motivo `seguridad_trabajo`, y un
   valor nuevo de un enum no se puede usar en la transacción que lo agrega.
4. `20261202080000_safety_store_reports`, **fuera de hora pico**: el tipo de reporte, la charla, las observaciones, la
   regla de bloqueos por tipo, el tablero, la tabla de la semana y los recordatorios. Bloqueos que toma, hasta el
   `commit`: `reports` en ACCESS EXCLUSIVE solo en el catálogo (las dos columnas no se escriben en ninguna fila y el
   rango de asistentes entra NOT VALID, sin recorrer la tabla), y luego SHARE ROW EXCLUSIVE para su disparador y la
   llave foránea de la tabla nueva; `blockers` en SHARE ROW EXCLUSIVE para su disparador. Mientras tanto los reportes
   esperan; se leen.
5. `20261202090000_validate_talk_attendees`: valida el rango de asistentes sobre las filas que había (todas vacías).
   Toma SHARE UPDATE EXCLUSIVE sobre `reports`: recorre la tabla, pero los reportes se siguen leyendo y escribiendo.
   Va aparte porque, dentro de la transacción de la 080000, recorrería la tabla con el bloqueo exclusivo puesto.

Cada una pone `lock_timeout = '3s'`; si responde `canceling statement due to lock timeout`, no se aplicó nada: vuelve a
enviarla.

6. **Comprobar** (da `true`):

   ```sql
   select to_regprocedure('public.stamp_report_type()') is not null
      and to_regprocedure('public.check_blocker_report_type()') is not null
      and to_regprocedure('public.assigned_residents(public.projects)') is not null
      and (select relrowsecurity from pg_class where oid = 'public.report_safety_observations'::regclass)
      and (select convalidated from pg_constraint where conname = 'reports_talk_attendees_range')
      and 'seguridad_trabajo' = any (enum_range(null::public.variance_reason)::text[]);
   ```

7. **Desplegar el código.** Si Vercel despliega `main` al fusionar, fusionar **es** desplegar: los pasos 1–6 van antes.
   (Si el código llegara antes que las migraciones, `/cronograma` no se cae: lee el campo como antes de estos roles y lo
   deja en el registro con el ámbito `cronograma`. Esa tolerancia es temporal y se quita cuando las migraciones estén en
   producción.)
8. **Solo entonces** se le da a alguien el rol `sst` o `almacenista` en `app_metadata` y su obra en `/asignaciones`.

**Dos trampas que el código no puede evitar:**

- **Nunca dar los roles nuevos mientras siga en línea una versión anterior del código.** Con la 060000 aplicada, la
  lista de `/asignaciones` del código viejo se cae para **todos** los admins en cuanto exista una persona con rol `sst` o
  `almacenista` (el código viejo no conoce esos roles), y esa persona no puede entrar a nada.
- **Nunca devolver la web a una versión anterior a esta una vez exista un pendiente del SST** (un bloqueo
  `seguridad_trabajo`). El código viejo no conoce ese motivo: a los residentes de esa obra les deja de cargar la obra
  (`GET /api/projects`) y la publicación en Discord del terreno falla. Desde aquí, solo se corrige hacia adelante.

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

Cinco, en `vercel.json`, que Vercel corre solo en producción:

| Tarea                      | Hora en Colombia                       | UTC              | Qué hace                                                         |
| -------------------------- | -------------------------------------- | ---------------- | ---------------------------------------------------------------- |
| `/cron/solarverso`         | Todos los días, 4:00 a. m.             | `0 9 * * *`      | Copia Solarverso a la base (obras, ubicación, hito, suministros) |
| `/cron/reminders/manana`   | Lunes a sábado, 8:30 a. m.             | `30 13 * * 1-6`  | Recuerda el reporte de la mañana a quien no lo ha enviado        |
| `/cron/reminders/mediodia` | Lunes a sábado, 12:30 p. m.            | `30 17 * * 1-6`  | Lo mismo, el del mediodía                                        |
| `/cron/reminders/tarde`    | Lunes a sábado, 5:00 p. m.             | `0 22 * * 1-6`   | Lo mismo, el de la tarde                                         |
| `/cron/office-reminders`   | Lunes, miércoles y viernes, 3:00 p. m. | `0 20 * * 1,3,5` | Recuerda el reporte de oficina a `admin` y `lider_regional`      |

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

## Desplegar el rediseño: migrar → desplegar → `drop_legacy`

Producción tiene aplicadas las migraciones hasta `20261130030000_usage_events`. Este lanzamiento
lleva de `20261130040000` a `20261130120000`; `20261130130000_drop_legacy` **no es parte del
lanzamiento**: va días después, en otro paso (sección siguiente). El código nuevo **no funciona sin
`040000`–`120000`**: el `submit_report` anterior a `070000` mete el `kind` del teléfono en una
columna obligatoria, y el servidor nuevo no lo manda, así que rechazaría todos los reportes; además
lee columnas y funciones que solo existen después. El código que corre hoy, en cambio, sigue
funcionando con cada una de ellas, y el código nuevo funciona con y sin `drop_legacy`. Por eso el
orden es este, sin saltos. Quien lo sigue de noche lo sigue al pie de la letra: si algo no sale como
dice, para y revisa «Si algo falla».

### Ventana

- **No desplegar entre las 8:00 y las 8:59 ni entre las 17:00 y las 17:59 (Bogotá):** los
  recordatorios viejos y los nuevos podrían dispararse ambos una vez. Tampoco llames ninguna ruta
  `/cron` a mano el día del despliegue. De madrugada está bien.
- La copia diaria de Solarverso corre entre las 4:00 y las 4:59. No estorba, pero si el despliegue
  es antes de esa hora puede correr la misma madrugada: revisa lo de «Después de la primera copia
  de Solarverso».

### 0. Comprobar, antes de tocar nada (solo lectura)

1. Un admin con sesión en `/asignaciones` en producción: sin él no hay paso 7. Su cuenta necesita
   contraseña **antes** de empezar (ver «Si un residente pierde la contraseña»).
2. En el SQL de producción:

   ```sql
   -- Debe salir vacío: quién se quedaría sin obra por no tener un rol que reporta
   -- (ids, roles y nombres; no imprime correos). Quien deba seguir reportando necesita
   -- `residente` antes de seguir; pon `admin` a quien vaya a asignar obras.
   select u.id, u.raw_app_meta_data ->> 'role' as rol, u.raw_app_meta_data ->> 'name' as nombre,
          count(*) as obras
   from public.project_members m join auth.users u on u.id = m.user_id
   where coalesce(u.raw_app_meta_data ->> 'role', '') not in ('residente', 'lider_regional', 'admin')
   group by 1, 2, 3;
   -- Debe dar 0: una membresía con fecha futura haría fallar 050000.
   select count(*) from public.project_members where created_at > now();
   -- Debe salir vacío: 060000 crea un índice único sobre el hilo.
   select discord_thread_id, count(*) from public.projects
   where discord_thread_id is not null group by 1 having count(*) > 1;
   -- Debe salir solo `report-media`: 100000 crea el bucket `notice-media`.
   select id, public from storage.buckets;
   -- Debe dar 0: que nadie esté reportando ahora.
   select count(*) from public.reports where created_at > now() - interval '30 minutes';
   ```

3. **Anota el despliegue de producción actual**, para poder volver: `vercel inspect
klima-onsite.vercel.app` (o `vercel ls`) y copia su id `dpl_…`.
4. En Supabase, _Database → Backups_: anota la fecha del último respaldo automático.
5. Si quieres ensayar los rellenos de `070000` (momento y sello de los reportes que ya existen),
   hazlo en una rama de Supabase o en una copia de producción: en una sola transacción, aplica en
   orden las migraciones desde la primera que falte hasta `070000`, corre esto y termina con
   `rollback;`:

   ```sql
   select kind, moment, count(*) from public.reports group by 1, 2;  -- 1 a 1, sin sorpresas
   select site_status, count(*) from public.reports group by 1;
   select count(*) from public.reports r join public.projects p on p.id = r.project_id
   where r.latitude is not null
     and (p.site_latitude is null or (p.site_latitude = 0 and p.site_longitude = 0));
   ```

### 1. Preparar el código, sin desplegar

**Nunca despliegues desde la carpeta de trabajo.** La CLI de Vercel sube el directorio entero, y
`.vercelignore` no cubre todo lo que puede haber ahí (carpetas locales de herramientas, informes
con datos de personas). Despliega desde un worktree limpio en el commit del lanzamiento, con
`.vercel/` copiado:

```sh
cd /Users/edospinas/Claude/klimaonsite
git worktree add ../klimaonsite-release <commit-del-lanzamiento>
cp -R .vercel ../klimaonsite-release/
```

### 2. Respaldo, justo antes de `050000`, en una sola ejecución

Queda en un esquema fuera del alcance de la API. `kind` se copia **como texto** (`kind::text`): si
la copia conservara el tipo `report_kind`, `drop_legacy` fallaría días después con «cannot drop
type report_kind because other objects depend on it».

```sql
create schema backup_20261201;
revoke all on schema backup_20261201 from public, anon, authenticated;
create table backup_20261201.project_members as select * from public.project_members;
create table backup_20261201.reports_kind as
  select id, kind::text as kind, report_date from public.reports;
create table backup_20261201.user_roles as select id, raw_app_meta_data from auth.users;
revoke all on all tables in schema backup_20261201 from public, anon, authenticated;
select (select count(*) from backup_20261201.project_members) as membresias,
       (select count(*) from backup_20261201.reports_kind) as reportes,
       (select count(*) from backup_20261201.user_roles) as cuentas;
```

El respaldo se borra **después** de aplicar `drop_legacy` y comprobarlo (ver el paso final), nunca
antes:

```sql
drop schema backup_20261201 cascade;
```

### 3. Migraciones

1. **`20261130040000_open_report_window`** se puede aplicar sola, en cualquier momento, antes del
   resto: audios y fotos entran hasta 15 días después del reporte, y una revisión cambia lo guardado
   libremente los 2 primeros días y después solo si llegó algo nuevo.
2. **`050000` → `060000` → `070000` → `080000` → `090000` → `100000` → `110000` → `120000`**,
   seguidas, en ese orden, y cada archivo en **una sola transacción**: en el editor SQL, el archivo
   entero entre `begin;` y `commit;`; con `psql`, `--single-transaction -v ON_ERROR_STOP=1 -f
<archivo>`; con la API `apply_migration`, el archivo tal cual (ya corre en una transacción: sin
   `begin`/`commit` propios). **No apliques `130000`.**

   Qué hacen, para que se sepa qué esperar: `050000` crea las asignaciones y las regionales, vuelve
   a escribir las funciones `is_supervisor` e `is_project_member`, **altera las políticas** de
   `projects`, `reports`, `blockers`, `project_members` y de `storage` de `report-media`, quita las
   políticas de escritura de `project_members` y deja esa tabla como copia de la asignación vigente.
   `060000` reemplaza `choosable_projects`. `070000` reemplaza `submit_report` y quita políticas de
   escritura de `blockers` y `report_activities`. `080000` reemplaza `apply_report_extraction`.
   `090000`, `110000` y `120000` solo agregan. `100000` **reemplaza** `notice_audience`,
   `notice_push_targets`, `forget_push_subscription`, `notice_status` y `notice_unread` (misma firma y
   forma, para que el código de hoy siga funcionando), **altera la política** `notices_select` y crea
   el bucket `notice-media` con sus políticas de `storage`. El código de hoy funciona con todas.

3. **Cómo comprobar que cada archivo quedó aplicado.** Después de cada uno, esta consulta tiene una
   columna por migración y cada una pasa a `true` cuando su archivo se aplicó (las demás siguen
   en `false` hasta su turno):

   ```sql
   select
     to_regprocedure('public.extraction_is_open(uuid)') is not null           as a040,
     to_regclass('public.project_assignments') is not null                    as a050,
     exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'projects'
               and column_name = 'under_construction')                        as a060,
     to_regprocedure('public.moment_of(timestamptz)') is not null             as a070,
     to_regprocedure('public.texts_fit(text[], integer)') is not null         as a080,
     to_regclass('public.project_day_messages') is not null                   as a090,
     exists (select 1 from storage.buckets where id = 'notice-media')         as a100,
     to_regclass('public.reminder_claims') is not null                        as a110,
     to_regprocedure('public.weekly_compliance(date)') is not null            as a120;
   ```

   - **Después de `070000`:** `select kind, moment, count(*) from public.reports group by 1, 2;`
     debe dar inicio/mañana, mediodía/mediodía y cierre/tarde, uno a uno (en el ensayo: 3, 4 y 1,
     más lo que haya llegado desde entonces).
   - **Después de `100000`:** `select id, public from storage.buckets;` debe mostrar `notice-media`
     con `false`.
   - **El registro de migraciones depende de la herramienta.** La API `apply_migration` anota cada
     migración con una versión por la hora en que se aplicó (algo como `20261201071437`), no con el
     nombre del archivo; el editor SQL y `psql` no anotan nada. Mira cuál es el caso con
     `select version, name from supabase_migrations.schema_migrations order by version desc limit 12;`
     y anota en el registro del lanzamiento qué herramienta usaste. La consulta de arriba es la
     verdad sobre lo aplicado, no el registro.

4. **Si un archivo falla a la mitad.** En una sola transacción no queda nada aplicado. Si el editor
   deja la sesión en estado de error («current transaction is aborted…»), ejecuta `rollback;`.
   Corre la consulta de arriba: la columna de ese archivo debe seguir en `false`. **Para ahí:** no
   sigas con el siguiente, no despliegues, y avisa. Con `apply_migration` basta con corregir y
   reintentar el mismo archivo.

5. **Al terminar `120000`**, antes de desplegar, estas consultas:

   ```sql
   select count(*) filter (where ended_at is null) as activas,
          count(*) filter (where ended_at is not null) as terminadas
   from public.project_assignments;
   -- Quién queda sin obra vigente, por rol. Lo normal:
   --   residente: los que tenían varias obras (eligen al entrar) y los que no tenían ninguna
   --     real (necesitan que un admin se la asigne);
   --   admin, lider_regional: sin obra van al tablero, y su obra la pone un admin si reportan;
   --   cuentas de prueba.
   select u.raw_app_meta_data ->> 'role' as rol, count(*) as personas,
          string_agg(coalesce(u.raw_app_meta_data ->> 'name', u.email), ', ') as quienes
   from auth.users u
   where u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'admin')
     and not exists (select 1 from public.project_assignments a
                     where a.user_id = u.id and a.ended_at is null)
   group by 1 order by 1;
   -- De esos residentes, los que podrán elegir su obra al entrar: tenían alguna que se ofrece.
   select distinct coalesce(u.raw_app_meta_data ->> 'name', u.email) as puede_elegir
   from public.project_assignments a
   join public.projects p on p.id = a.project_id
   join auth.users u on u.id = a.user_id
   where u.raw_app_meta_data ->> 'role' = 'residente'
     and a.assigned_by is null and a.ended_by is null and a.ended_at is not null
     and p.active and not p.is_test and p.under_construction and p.discord_thread_id is not null
     and not exists (select 1 from public.project_assignments x
                     where x.user_id = a.user_id
                       and (x.ended_at is null or x.assigned_by is not null or x.ended_by is not null))
   order by 1;
   ```

   Los residentes de la segunda consulta que no salgan en la tercera necesitan que un admin les
   asigne la obra en `/asignaciones` (o que su obra reciba hilo de Discord). En el ensayo con los
   datos de producción del 2026-12-01 dieron 14 activas, 63 terminadas, 22 residentes y 7 admins
   sin obra, y 13 que pueden elegir; los números de esa noche pueden diferir si hubo cambios desde
   entonces.

### 4. Desplegar

**Justo después de la última migración (`120000`), nunca antes.** Desde `050000` hasta el
despliegue, quien tenía varias obras pierde sus membresías y la app de hoy no le muestra ninguna
obra: no puede empezar un reporte. Lo que ya tenía en el teléfono sigue entrando, porque sus obras
quedaron como terminadas en ese momento y valen 15 días. Quien tenía una sola obra real no nota
nada. Después del despliegue, quien tenía varias ve «¿Cuál es tu obra?» con las que ya tenía
(activas, no de prueba, en construcción y con hilo) y elige una vez; si ninguna cumple, ve «Pide tu
obra a un administrador».

```sh
cd ../klimaonsite-release
vercel deploy --prod --build-env VERCEL_GIT_COMMIT_SHA=$(git rev-parse HEAD)   # si rechaza --build-env, sin él
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/login                 # 200
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/cron/reminders/manana  # 401
curl -s -o /dev/null -w '%{http_code}\n' https://klima-onsite.vercel.app/api/projects          # 401
curl -s https://klima-onsite.vercel.app/login | grep -o 'appVersion[^,}]*'                     # idealmente el sha
```

Sin el `--build-env`, `appVersion` sale `dev` en producción (los despliegues por CLI no traen
`VERCEL_GIT_COMMIT_SHA`), y `/uso` no distingue la app vieja de la nueva. En Vercel → _Cron Jobs_
deben aparecer los cinco de la tabla de arriba y ya no `inicio`/`cierre`.

### 5. Volver atrás, según dónde vayas

- **Antes de cualquier migración:** no hay nada que deshacer.
- **Después de `040000` solo:** nada que deshacer; el código de hoy funciona con ella.
- **Después de `050000` y antes de desplegar, si tienes que parar** (que no pase la mañana con la
  app de hoy dejando sin obra a quien tenía varias): las membresías se restauran del respaldo. La
  tabla `project_members` es desde `050000` una copia de las asignaciones vigentes, que un
  disparador reescribe solo cuando cambia la asignación de esa persona; como nadie asigna nada
  mientras el código nuevo no está desplegado, el disparador no corre y las filas restauradas se
  quedan:

  ```sql
  insert into public.project_members select * from backup_20261201.project_members on conflict do nothing;
  ```

  `submit_report` sigue aceptando los reportes de la app de hoy (deriva `kind` del momento) y lo
  que ya tenían en el teléfono vale 15 días (`can_report_in`). Si alguien llegara a cambiar una
  asignación antes de restaurar, el disparador vuelve a dejar a esa persona con su asignación
  vigente: comprueba con `select count(*) from public.project_members;` contra el respaldo. Aun
  así, **lo recomendado es seguir hacia delante hasta el despliegue** si las migraciones ya
  pasaron: el código de hoy funciona con todas las migraciones, y el nuevo es el que deja a los 13
  elegir su obra.

- **Roles cambiados por SQL** (paso 7): el respaldo `backup_20261201.user_roles` los devuelve.

  ```sql
  update auth.users u set raw_app_meta_data = b.raw_app_meta_data
  from backup_20261201.user_roles b
  where b.id = u.id and u.raw_app_meta_data is distinct from b.raw_app_meta_data;
  ```

- **Después de desplegar:** `vercel rollback <dpl_… anotado>` solo es seguro **los primeros
  minutos**, mientras casi nadie haya abierto la app nueva (de madrugada). El servidor de antes
  exige `kind` en el envío y la app nueva no lo manda: con un rollback después de que los teléfonos
  se actualizaron, cada reporte nuevo sería rechazado y se quedaría en el teléfono esperando
  «Reintentar». **Después de esos minutos se corrige hacia delante** (un despliegue nuevo con el
  arreglo). Si aun así se volvió atrás, al redesplegar hay que pedir «Ver → Reintentar» a quien
  tenga reportes rechazados. La base queda como está: el código de hoy funciona con las nueve
  migraciones.

### 6. Después del despliegue, en este orden

Como admin en `/asignaciones`, salvo lo que diga SQL:

1. **Cuentas de prueba → obra `PRUEBA`:** las de los ingenieros que prueban (por ejemplo Angie,
   Camilo M., Camilo R., José, Nicolás, Paola) y «Residente de Prueba». Las cuentas con varias
   obras perdieron las suyas, y sin esto la prueba de humo encuentra «Pide tu obra a un
   administrador».
2. **Prueba de humo**, con una de esas cuentas en un Android con Chrome:
   - abre con señal, graba unos 10 s, toma una foto y toca ENVIAR: debe decir «Enviado»;
   - en el hilo de Discord de la obra sale **un** mensaje del día y, aparte, el de los archivos;
   - un segundo reporte del mismo día **edita** ese mismo mensaje, no crea otro;
   - en modo avión, abre la app: debe abrir; graba; al volver la señal, sale;
   - comprueba en SQL:

     ```sql
     select moment, site_status, discord_message_id is not null as en_discord
     from public.reports order by created_at desc limit 3;
     ```

   - `/tablero`, `/ranking` y `/avisos` cargan como admin y los registros de Vercel no muestran
     errores.
3. **Hilos de Discord, antes de asignar a nadie a esas obras.** Una obra sin hilo acepta la
   asignación, el teléfono dice «Enviado» y el reporte nunca llega a Discord (solo sale en el
   tablero). Pide al dueño los ids y dáselos (sentencia en «Darle a una obra su hilo de Discord»);
   solo **después** asigna. Sin el id, avísale al dueño de que esos reportes no llegarán a Discord.
4. **Roles por SQL** (el panel no siempre deja editar `app_metadata`):

   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role": "calidad"}'
   where email in ('<correo>', '<correo>');
   ```

   La base lee el rol del token de la sesión (`jwt_role()`), que tarda hasta una hora en
   renovarse; la app, en cambio, lo lee fresco en cada petición. Durante esa hora la persona ve
   pantallas de un rol y filas de otro: **pídele que cierre sesión y vuelva a entrar.**
   `lider_regional` va solo **después** del paso siguiente: un líder regional sin regionales
   asignadas ve el tablero vacío. Hasta entonces déjalo como `coordinador`.

5. **Regionales, antes de pasar a nadie a `lider_regional`:** en `/asignaciones`, pestaña _Obras_,
   la regional de cada obra; y en la de líderes, las regionales de cada líder (`Cesar, La Guajira y
Magdalena`, `Santander y sur del Cesar`, `Sucre, Córdoba, Atlántico y Bolívar`). Ninguna obra
   la tiene todavía.
6. **Admins y líderes sin obra:** quien reporte se asigna su obra (un admin se la pone en
   `/asignaciones`).
7. **Primera corrida de cada tarea programada:** 200 en _Cron Jobs → View Logs_.

**Después de la primera copia de Solarverso** (4:00–4:59 a. m.), mira qué obras marcó como fuera
de construcción y tienen gente asignada. Una obra fuera de construcción deja de ofrecerse para
elegir y sus residentes dejan de recibir recordatorios (estado «Operación y Mantenimiento», o fase
«Operación»: ver «Obras que ya operan»):

```sql
select p.code, p.name, p.solarverso_snapshot ->> 'state' as estado, p.solarverso_synced_at
from public.projects p
where p.active and not p.is_test and not p.under_construction
  and exists (select 1 from public.project_assignments a where a.project_id = p.id
              and (a.ended_at is null or (a.assigned_by is null and a.ended_by is null)));
```

Si sale alguna, un admin asigna la obra a mano a quien deba tenerla (asignar no exige que esté en
construcción) y se avisa al dueño de que esas personas no recibirán recordatorios.

### 7. Días después: `20261130130000_drop_legacy`

Borra lo que el rediseño reemplazó (`kind` y su tipo, `project_members`, `reminders_sent`,
`project_board`, `reporting_ranking`, los recordatorios por `kind`, `send_notice`) y deja
`submit_report` sin `kind`. Los teléfonos con la app anterior guardada siguen enviando, también
después de aplicarla: el servidor y la base ignoran el `kind` y la fecha que mandan.

**Cuándo:** solo si ningún teléfono sigue en la app vieja **y** no hay intención de volver al
código viejo con un rollback (el código de antes necesita lo que esta migración borra). Para saber
qué versión usa cada quien, `app_version` en `usage_events` sirve solo si el despliegue se hizo con
`--build-env VERCEL_GIT_COMMIT_SHA` (si no, todo sale `dev`):

```sql
select app_version, count(distinct user_id) as personas, max(occurred_at) as ultimo
from public.usage_events
where occurred_at > now() - interval '14 days'
group by 1 order by 3 desc;
```

**Antes de aplicarla:**

1. Comprueba qué depende del tipo `report_kind`; solo deben salir objetos que la propia migración
   borra (la columna `reports.kind`, la de `reminders_sent`, y las funciones
   `pending_reminders`, `claim_reminders` y `release_reminders`). Si sale algo más, para:

   ```sql
   select pg_describe_object(classid, objid, objsubid) as depende, deptype
   from pg_depend
   where refobjid = 'public.report_kind'::regtype and deptype = 'n';
   ```

2. En una sola transacción, con un tiempo de espera para no quedarse colgada tras un bloqueo:

   ```sql
   begin;
   set local lock_timeout = '5s';
   -- … el archivo entero …
   commit;
   ```

   (con `psql`, `--single-transaction`, y el `set local lock_timeout` al principio del archivo.)

3. `./scripts/test-db.sh` la prueba con todas las migraciones, y `SKIP=20261130130000
./scripts/test-db.sh` prueba la base sin ella, como queda entre el lanzamiento y este paso. Nada de
   `20261201000000_site_groups` depende de lo que borra, así que se aplica igual después de ella.

**Después:** comprueba que funcionó y, solo entonces, borra el respaldo
(`drop schema backup_20261201 cascade;`).

## Desplegar los terrenos: migrar `20261201000000_site_groups` → desplegar

**El orden: migración → SQL del operador (paso 4) → despliegue, todo antes de la copia de
Solarverso de las 4:00 a. m.** La razón:

- Si el despliegue se atrasa a después de las 4:00 a. m., la copia del código de hoy vuelve a poner
  «en obra» las granjas que ya operan y agrega como nueva una obra que ya está en operación.
- Si se salta el SQL del paso 4, la copia del código nuevo saca de obra las que apenas entran en
  operación y todavía se reportan.

Entre la migración y el despliegue, el código de hoy funciona con ella: publica en el hilo de la
obra del reporte como siempre (el mensaje del día ya trae los reportes de todo el terreno), el
tablero muestra una fila por terreno y los avisos llegan a la gente del terreno. Desde el
despliegue, cada reporte sale en todos los hilos de su terreno. `drop_legacy` se puede aplicar antes
o después de esta.

1. **Antes, solo lectura: qué obras se van a juntar.** La migración junta las obras activas, que no
   son de prueba, cuyos sitios coinciden a dos decimales **y** que cubren las mismas personas (las
   de la asignación vigente y las que se trajeron del sistema anterior). Una obra que no cubre nadie
   se une solo si las demás de ese sitio las cubren las mismas personas; si en el sitio hay dos
   grupos de personas distintos, cada grupo forma su terreno y la obra sin nadie queda sola. Esta
   consulta muestra el resultado antes de aplicarla, para revisarlo con el dueño: por obra, quién la
   cubre (nombre, inicial y rol; nunca correos), quién está «en gracia» (un admin la sacó hace menos
   de 15 días y aún puede enviar reportes atrasados ahí), si está en construcción, si tiene hilo y en
   qué terreno queda:

   ```sql
   with person as (
     -- Nombre e inicial, y el rol: nunca el correo.
     select u.id,
       coalesce(nullif(split_part(trim(u.raw_app_meta_data ->> 'name'), ' ', 1), ''), 'sin nombre')
         || coalesce(' ' || nullif(left(split_part(trim(u.raw_app_meta_data ->> 'name'), ' ', 2), 1), '') || '.', '')
         || ' (' || coalesce(nullif(u.raw_app_meta_data ->> 'role', ''), 'sin rol') || ')' as label
     from auth.users u
   ),
   placed as (
     select p.id, p.code, p.name, p.under_construction, p.discord_thread_id,
       round(p.site_latitude::numeric, 2) as latitude,
       round(p.site_longitude::numeric, 2) as longitude,
       coalesce((
         select array_agg(distinct a.user_id order by a.user_id)
         from public.project_assignments a
         where a.project_id = p.id
           and (a.ended_at is null or (a.assigned_by is null and a.ended_by is null))
       ), '{}') as people
     from public.projects p
     where p.active and not p.is_test
       and p.site_latitude is not null
       and not (p.site_latitude = 0 and p.site_longitude = 0)
   ),
   land as (
     select latitude, longitude, count(*) as projects,
       count(distinct people) filter (where cardinality(people) > 0) as sets
     from placed group by latitude, longitude
   ),
   keyed as (
     select pl.*, case
         when l.sets <= 1 then '{}'::uuid[]
         when cardinality(pl.people) > 0 then pl.people
         else array[pl.id]
       end as key
     from placed pl join land l using (latitude, longitude)
     where l.projects > 1
   )
   select
     k.latitude || ', ' || k.longitude as tierra,
     k.code || ' · ' || k.name as obra,
     coalesce((
       select string_agg(pe.label, ', ' order by pe.label) from person pe where pe.id = any (k.people)
     ), '(nadie)') as quien_la_cubre,
     -- Quien un admin sacó de la obra hace menos de 15 días: aún puede enviar reportes atrasados ahí.
     (
       select 'en gracia: ' || string_agg(distinct pe.label, ', ' order by pe.label)
       from public.project_assignments a join person pe on pe.id = a.user_id
       where a.project_id = k.id and a.ended_by is not null and a.ended_at > now() - interval '15 days'
     ) as en_gracia,
     case when k.under_construction then 'sí' else 'no' end as en_obra,
     case when k.discord_thread_id is not null then 'sí' else 'no' end as hilo,
     case
       when count(*) over terreno > 1
         then 'terreno: ' || array_to_string(array_agg(k.code) over terreno, ', ')
       else 'sola'
     end as queda
   from keyed k
   window terreno as (
     partition by k.latitude, k.longitude, k.key order by k.code
     rows between unbounded preceding and unbounded following
   )
   order by k.latitude, k.longitude, k.code;
   ```

   **Obras que comparten sitio pero quedan aparte** (salen `sola`, o en terrenos distintos en el
   mismo sitio): la regla solo junta lo que cubren las mismas personas. Si el dueño confirma que son
   del mismo terreno, júntalas después en `/asignaciones` («Juntar en un terreno»).

2. **Aplicar, en UNA sola llamada.** Con `execute_sql` (o el editor SQL), envía todo junto:

   ```sql
   begin;
   set local lock_timeout = '5s';
   -- aquí, el archivo 20261201000000_site_groups.sql tal cual, completo
   commit;
   ```

   `apply_migration` recibe solo el archivo y **no** lleva el `lock_timeout`: sin él, si algo tiene
   tomada la tabla `projects`, la migración espera sin límite. Con `psql`: `--single-transaction`
   y el `set local lock_timeout = '5s';` al principio del archivo.

   Si responde `canceling statement due to lock timeout`, **no se aplicó nada** (todo va en una
   transacción): espera un momento y vuelve a enviar la misma llamada.

3. **Comprobar:** `select to_regprocedure('public.site_projects(uuid)') is not null;` da `true`, y
   esta consulta muestra los terrenos de varias obras, los mismos del paso 1:

   ```sql
   select string_agg(code || ' ' || name, ', ' order by code) as terreno
   from public.projects
   where active and not is_test
   group by site_group having count(*) > 1
   order by 1;
   ```

   Si algo quedó junto que no debía, sepáralo en `/asignaciones` («Separar del terreno»), o en el
   editor SQL con `update public.projects set site_group = gen_random_uuid() where code = '<código>';`.

4. **Obras que siguen en obra: justo después de la migración y ANTES del despliegue.** En el editor
   SQL, marca las que el dueño quiere seguir reportando aunque Solarverso diga que ya operan (ver
   «Obras que ya operan»): Mompox Norte 1 y 2, y San Luis de Sincé Occidente 1 (entrando en
   operación) y 2 (en construcción):

   ```sql
   update public.projects set keeps_site_work = true, under_construction = true
   where code in ('0044', '0045', '0091', '0092');
   ```

   Si una ya estaba fuera de obra, esto la vuelve a poner en obra, que es lo esperado. Va con la
   sesión del editor, que es la dueña de la base; `set_keeps_site_work` es para la pantalla, que va
   con la sesión de un admin.

5. **Desplegar** como siempre.

6. **Volver atrás.**
   - **El agrupamiento, al instante y solo con datos:**
     `update public.projects set site_group = gen_random_uuid();` deja cada obra sola otra vez (como
     antes de la migración). Se puede volver a juntar en `/asignaciones`.
   - **El código:** el despliegue anterior funciona con esta migración (comprobado con el código de
     hoy), así que basta volver a él; la migración se queda.

## Desplegar las granjas en operación (visitas de O&M, `20261202010000_oym_farms`)

Las granjas que Solarverso ya tiene en operación entran a `projects` en la primera copia después del
despliegue (`in_operation = true`, `under_construction = false`; con el robot, sin hilo de Discord:
cuando un admin las trae de nuevo con `POST /api/projects/sync` desde la consola del navegador, como se describe en «El sello de ubicación», reciben el hilo si no tienen y nadie más lo usa; las obras nunca: su hilo lo pone una persona).
Los residentes no las ven: no se ofrecen en «¿Cuál es tu obra?», no reciben recordatorios y no salen
en el tablero ni en los avisos si no tienen gente.

**Antes de desplegar este código** (solo lectura):

1. Cuenta las granjas de Solarverso en estado «Operación y Mantenimiento» o fase «Operación» que
   todavía no están en `projects` (N), y las que hay hoy: `select count(*) from public.projects;`
   (77 en producción hoy). Varias lecturas topan en 500 filas (estado de campo, copias de
   Solarverso, tablero, destinos de avisos, granjas en operación). **Si 77 + N se acerca a 450, no
   despliegues:** sube primero esos topes. Si algún tope se alcanza, el servidor lo dice en el
   registro con el ámbito `capacity`.

**Orden:** migración primero, código después (el código nuevo lee `projects.in_operation`).
Esta migración y la de TOyM.3 (visitas) van **juntas** a producción: no se corrige ningún punto
(`set_farm_point`) antes de que exista TOyM.3, porque TOyM.3 es quien engancha `om_farm_points` a la
cadena del registro, y debe encadenar las filas que ya existan.

**Cómo se aplican las tres migraciones de O&M** (`20261202000000_oym_role_terms`, `20261202010000_oym_farms`,
`20261202020000_oym_visits`): en este orden, **cada una en su propia transacción** (tres llamadas), cada una con
`set local lock_timeout = '5s';` al principio, y mientras `terms_acceptances` y `om_farm_points` siguen vacías
(nadie ha aceptado términos ni corregido un punto). Nada de `set_farm_point` antes de que la tercera esté dentro.

**El registro encadenado:** las columnas de `terms_acceptances`, `om_farm_points`, `om_visits`,
`om_visit_closings` y `om_visit_fixes` **no pueden cambiar nunca después del primer despliegue** (un campo nuevo
cambia el hash de todas las filas viejas y la cadena deja de verificar); una prueba fija la lista exacta. Si hace
falta más, va en una tabla nueva. Un hueco en `om_ledger.seq` es una transacción deshecha, no un borrado: lo que se
borra o se cambia aparece como un eslabón roto (`verify_om_ledger`). Ninguna coordenada de una persona se guarda en
estas tablas: el teléfono manda solo si está dentro del radio de una granja.

**La excepción a «nunca se bloquea una visita»:** una visita cuya hora de apertura corregida tenga más de 15 días
se rechaza (ya no podría reportarse). Las negativas son exactamente: no ser técnico, términos sin aceptar, esa regla de 15 días, no ser el autor, ids obligatorios mal formados, una granja desconocida o de la otra clase (prueba/real) y más de 50 lecturas. Una granja desactivada después de que el teléfono bajó su catálogo sí recibe la visita. Un identificador del teléfono (`deviceId`) o una versión de la app ilegibles se guardan vacíos y la visita abre.

## Desplegar el reporte de la visita (TOyM.5: `20261202029000_oym_visit_storage` y `20261202030000_oym_visit_report`)

**Orden de todas las migraciones de O&M**, cada una en su propia llamada, una a la vez y de menor a mayor número:
`20261202000000_oym_role_terms`, `20261202010000_oym_farms`, `20261202020000_oym_visits`,
`20261202025000_oym_catalog_fetches`, **`20261202029000_oym_visit_storage`**, **`20261202030000_oym_visit_report`**,
**`20261202034000_oym_visitor_storage`**, **`20261202035000_oym_visitors`** (reutilizan `public.om_try_uuid`, que crea la
029000; no la vuelven a crear), `20261202040000_oym_alerts`. Cada migración nueva se aplica **sola**: nunca dos en una
misma llamada, y las de visitantes nunca junto con las del reporte.

**Cómo se aplica cada una** (nunca con `apply_migration`, que no deja poner el tiempo de espera): una llamada
`begin; set local lock_timeout = '3s'; <el archivo completo>; commit;`.

**Por qué la 029000 va aparte y con cuidado.** `create policy` sobre `storage.objects` toma ACCESS EXCLUSIVE sobre
esa tabla: espera a lo que esté leyendo o escribiendo archivos y detiene detrás de sí toda lectura y escritura de
Storage, **también las fotos y audios de los residentes**, hasta que la transacción termina. Por eso esa migración es
mínima (el bucket, `om_try_uuid` y dos políticas) y el bloqueo dura milisegundos. La 030000 no toca `storage.objects`
(solo `om_visits` y `projects`, con SHARE ROW EXCLUSIVE por las llaves foráneas).

1. **Fuera de hora pico** (no a las horas de los reportes de inicio, mediodía y cierre).
2. **Antes de la 029000,** mira quién tiene o espera un candado sobre `storage.objects` (solo lectura). Es la consulta
   que cuenta, porque `create policy` espera a todo el que toque esa tabla, aunque su consulta no la nombre:

   ```sql
   select l.pid, l.mode, l.granted, now() - a.xact_start as dura, a.state, left(a.query, 80) as consulta
   from pg_locks l
   join pg_stat_activity a on a.pid = l.pid
   where l.relation = 'storage.objects'::regclass
     and l.pid <> pg_backend_pid()
   order by a.xact_start;
   ```

   Si hay alguna fila con `granted` en `t` y una `dura` de más de unos segundos, espera a que termine; las de `granted`
   en `f` ya están esperando detrás de otra. Con `lock_timeout = '3s'` la migración falla sin dejar nada y se reintenta.
3. Aplica la 029000; luego, en otra llamada, la 030000.
4. **Después, comprueba que un residente sigue subiendo y viendo su foto:** con una cuenta de residente, envía un
   reporte con una foto y ábrelo en la oficina (o desde el hilo de Discord). Si falla, no sigas: el bucket
   `report-media` y sus políticas no se tocan en estas migraciones, así que mira primero
   `select polname from pg_policy where polrelid = 'storage.objects'::regclass;`.

## Desplegar los visitantes (TOyM.V1: `20261202034000_oym_visitor_storage` y `20261202035000_oym_visitors`)

Dos migraciones, **cada una sola, en su propia transacción** (`begin; set local lock_timeout = '3s'; <el archivo>; commit;`),
**la 034000 y la 035000 una justo después de la otra**, fuera de hora pico.

1. **Antes de la 034000** (igual que la 029000: `create policy` sobre `storage.objects` toma ACCESS EXCLUSIVE):
   - Mira quién tiene o espera un candado sobre `storage.objects` con la misma consulta de `pg_locks` de arriba; si hay
     una `dura` de más de unos segundos, espera.
   - Comprueba que el bucket no tiene archivos: `select count(*) from storage.objects where bucket_id = 'visitor-media';`
     debe dar **0** (si no es 0, no sigas: alguien lo creó y lo usó a mano).
2. **Aplica la 034000.** Entre ella y la 035000 las dos funciones de rutas (`can_read_visitor_report`,
   `can_write_visitor_report`) responden `false` mientras la tabla no exista: subir a ese bucket se **niega**, no falla.
   Aun así, aplica la 035000 enseguida.
3. **Aplica la 035000** (toma SHARE ROW EXCLUSIVE sobre `projects`, `auth.users` y `om_visits` solo mientras crea las
   llaves foráneas; no toca `storage.objects`).
4. **Después, comprueba que un residente sigue subiendo y viendo su foto** (reporte con foto, ábrelo en la oficina o en el
   hilo de Discord). Si falla, no sigas: mira `select polname from pg_policy where polrelid = 'storage.objects'::regclass;`.
5. **Las columnas de las seis tablas encadenadas de visitantes no cambian nunca después del primer despliegue**
   (`om_visitor_reports`, `om_visitor_departures`, `om_visitor_media`, `om_visitor_transcripts`, `om_visitor_texts`,
   `om_visitor_reviews`); una prueba fija la lista exacta. El aviso de privacidad de la entrada de cada granja va
   **antes** de encender el reporte de visitantes ahí.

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

**Después de la primera copia:** entra como admin a `/asignaciones` → Obras y ponle **región** a cada
granja nueva. Mientras no la tenga, cuenta como «en mis zonas» para todos los técnicos.

**Al desplegar, anota el instante** (`select now();`, en UTC): lo necesita la reversión de abajo, que solo debe tocar las granjas que creó este despliegue.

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

## Desplegar el registro de ingreso a las minigranjas (`20261202050000_site_presence`)

El teléfono de cada cuenta avisa «entré / salí de la granja X a la hora T» (`POST /api/presence/events`) y baja el
catálogo de granjas que vigila (`GET /api/presence/farms`). **Ninguna coordenada de una persona llega al servidor**: el
teléfono decide adentro si está en el área de una granja y manda solo el hecho.

**Va con las migraciones de O&M, no antes.** Usa objetos de `20261202000000_oym_role_terms` (`has_app_role`,
`is_auditor`, `is_demo_account`, `is_om_technician`, `has_accepted_terms`, `terms_versions.covers_site_presence`),
`20261202010000_oym_farms` (`projects.in_operation`, `om_effective_point`, `om_regions`) y `20261202020000_oym_visits`
(`om_forbid_change`, `om_try_timestamptz`). Ninguna está en producción todavía; cuándo salen lo decide el dueño. No usa
ni toca nada de 025000–040000.

**Orden:** las de O&M como dice arriba (de menor a mayor, cada una sola), y esta **después de la 040000**, también
sola. Aplicarla antes de 025000–040000 funciona, pero deja el historial de migraciones fuera de orden (la CLI pedirá
`--include-all` para las saltadas).

1. **Fuera de hora pico.** Una llamada `begin; <el archivo completo>; commit;` (o `psql --single-transaction`), nunca
   `apply_migration`. La primera sentencia del archivo pone `lock_timeout = '3s'` para esa transacción. Toma SHARE ROW
   EXCLUSIVE sobre `projects` y `auth.users` solo mientras crea las llaves foráneas (las lecturas siguen; las escrituras
   esperan ese momento). Si responde `canceling statement due to lock timeout`, **no se aplicó nada**: espera un momento
   y vuelve a enviar la misma llamada.
2. **Comprobar** (las dos dan `true`):

   ```sql
   select to_regprocedure('public.record_presence_events(jsonb)') is not null
      and to_regprocedure('public.presence_farms()') is not null;
   select relrowsecurity from pg_class where oid = 'public.site_presence_events'::regclass;
   ```

3. **Después, desplegar el código.** Antes de la migración las rutas responden 404 y el teléfono guarda los ingresos
   para reenviarlos, así que el orden contrario no pierde nada; aun así, este es el orden.
4. **El «Max rows» de la API de Supabase** (Settings → API) debe ser al menos 1000: el catálogo sirve hasta 1000
   granjas, y con un tope menor saldría cortado sin aviso. Si alguna vez llega a 1000, el servidor lo deja en el
   registro con el ámbito `presence`.

**Antes de encender el registro en el teléfono para cualquier rol que no sea técnico de O&M:** la base guarda los
ingresos de esas cuentas **solo** si la persona aceptó un texto de términos marcado como que cubre el registro de
ingreso de todas las cuentas (`terms_versions.covers_site_presence = true`); si no, cada ingreso responde
`sin_terminos` y no se guarda nada. El texto vigente (`2026-12-01`) cubre solo al técnico (su cláusula de la sección 2),
así que sus ingresos se guardan con lo que ya aceptó. Cuando jurídica apruebe el texto con la cláusula de registro de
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
