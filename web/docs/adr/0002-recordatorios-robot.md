# ADR-0002 — Recordatorios al celular con una cuenta robot

Fecha: 2026-11-29 · Estado: aceptado · Revisado: 2026-11-30 (tres momentos y reporte de oficina)

## Contexto

De lunes a sábado, a las 8:30 a. m., 12:30 p. m. y 5:00 p. m. (hora de Colombia), quien tiene una
obra asignada, activó los recordatorios y no ha enviado el reporte de ese momento (mañana, mediodía
o tarde) recibe una notificación: «Alvaro, falta tu reporte de la mañana en 0054 · Magangué
Occidente. Toca para grabarlo.» Los lunes, miércoles y viernes a las 3:00 p. m., los ingenieros de
proyectos (`admin`) y los líderes regionales que no han enviado el reporte de oficina reciben
«Karol, hoy toca el reporte de oficina. Toca para enviarlo.» Quien es las dos cosas recibe los dos.
Una sola notificación por persona, día y turno, aunque tenga varios teléfonos, y nunca dos veces
aunque la tarea corra dos veces. Solo cuentan las obras activas, que no son de prueba y que siguen
en construcción; un reporte guardado en el servidor cuenta aunque no se haya publicado en Discord.
Nada en un recordatorio habla de ubicación.

Quien envía no es un usuario: a esa hora no hay sesión de nadie. Para saber quién falta hay que leer
reportes y suscripciones de todos, algo que las políticas de RLS no le permiten a ningún residente.
El atajo obvio, la llave `service_role` de Supabase, está prohibido por el estándar de Unergy: se
salta todas las políticas.

## Decisión

1. **Una tarea programada de Vercel llama a una ruta de Nuxt protegida con un secreto.**
   `vercel.json` declara, en UTC (Colombia es UTC−5 todo el año, sin horario de verano):
   `30 13 * * 1-6` → `/cron/reminders/manana` (8:30 a. m.), `30 17 * * 1-6` →
   `/cron/reminders/mediodia` (12:30 p. m.), `0 22 * * 1-6` → `/cron/reminders/tarde` (5:00 p. m.)
   y `0 20 * * 1,3,5` → `/cron/office-reminders` (3:00 p. m.), además de Solarverso. Una prueba
   (`server/routes/cron/reminders.test.ts`) compara `vercel.json` con esas horas y con las que la app
   le dice a la gente (`REMINDER_SCHEDULE`). El momento va en la ruta y no en un parámetro: la
   documentación de Vercel no garantiza que conserve la consulta; otro valor responde 400 (las rutas
   viejas `inicio` y `cierre` dejaron de existir en el mismo despliegue que cambió `vercel.json`).
   La de oficina responde ceros sin enviar nada si en Colombia no es lunes, miércoles ni viernes.
   Las rutas (`server/routes/cron/`) están fuera de `/api` y su prefijo `/cron` es público en el
   middleware de sesión (`AUTH_PUBLIC_ROUTE_PREFIXES`), porque ninguna sesión puede llegarles; cada
   una se autentica sola (`cron.guard.test.ts` lo exige a todas). Vercel envía
   `Authorization: Bearer <CRON_SECRET>` **solo si el proyecto tiene una variable llamada
   exactamente `CRON_SECRET`**; la app lee el mismo valor de `NUXT_CRON_SECRET`
   (`runtimeConfig.cronSecret`). La comparación es en tiempo constante (`timingSafeEqual` sobre los
   SHA-256 de ambos lados). Si no coincide responde 401 sin decir por qué; si el secreto no está
   configurado, no entra nadie.
2. **La ruta inicia sesión como una cuenta robot, nunca con la `service_role`.** Es un usuario
   normal de Supabase Auth con `app_metadata.role = 'robot_recordatorios'` (solo un admin puede
   escribir `app_metadata`). La ruta inicia sesión con su correo y contraseña por la misma API de
   Auth que usa el login (`signIn` en `server/utils/auth-api.ts`, desde
   `server/utils/reminder-bot.ts`), y el token vive solo durante esa request: no se guarda.
3. **Lo que el robot puede hacer** son funciones `security definer` (migración
   `20261130110000_moment_reminders.sql`) que empiezan por exigir `is_reminder_bot()` (si no,
   `42501`):
   - `pending_moment_reminders(fecha, momento)`: por cada teléfono de cada persona pendiente —
     asignación vigente, en un rol que reporta, en una obra activa, real y en construcción, sin
     ningún reporte suyo de ese día y momento y sin reclamo — su primer nombre, el código y el
     nombre de la obra y la suscripción (endpoint y llaves). Nada más: ni correos, ni nombres
     completos, ni contenido de reportes.
   - `pending_office_reminders(fecha)`: lo mismo para las cuentas `admin` y `lider_regional` sin
     ningún reporte de oficina creado ese día de Colombia (un aviso no cuenta), sin obra.
   - `claim_reminder_slots(fecha, turno, personas)`: reclama en `reminder_claims`, antes de enviar,
     el recordatorio de esas personas (turno: `manana`, `mediodia`, `tarde` u `oficina`), y devuelve
     solo las que reclamó de verdad.
   - `release_reminder_slots(fecha, turno, personas)`: devuelve el reclamo de quienes no recibieron
     nada, para que otra corrida lo intente.
   - `forget_push_subscription(endpoint)`: borra una suscripción que el servicio de notificaciones
     declaró muerta (404 o 410).

   Las funciones anteriores (`pending_reminders`, `claim_reminders`, `release_reminders` y la tabla
   `reminders_sent`, que leían `kind` y `project_members`) siguen en la base sin uso hasta la
   limpieza, `20261130130000_drop_legacy`, que las borra días después del lanzamiento: la migración
   nueva solo agrega, y el código anterior sigue funcionando entre la migración y el despliegue.

4. **Lo que el robot no puede hacer.** No es miembro de ningún proyecto ni supervisor, así que RLS
   le niega reportes, proyectos, asignaciones, bloqueos, ubicaciones y las suscripciones leídas
   directamente; `reminder_claims` no tiene ni políticas ni permisos para nadie, y la tabla
   semanal (`weekly_compliance`) no le responde. En la app, `ROLE_PERMISSIONS` no tiene el rol: iniciar sesión con la cuenta robot no abre
   ninguna pantalla ni endpoint. Como cualquier usuario autenticado, solo podría escribir filas
   propias (su propia suscripción, sus propias ubicaciones), sin efecto sobre nadie.
   `supabase/tests/access.sql` (bloques 28, 30, 63–66 y 68) lo comprueba, incluidos los rechazos a
   residentes, coordinadores, administradores y visitantes.
   - Si se filtra su contraseña, quien la tenga ve primeros nombres y suscripciones de quienes faltan,
     y puede silenciar o borrar recordatorios. No puede enviar notificaciones: para eso hace falta
     además la llave privada VAPID, que vive en otra variable. Se rota como se indica abajo.
5. **Las suscripciones son de su dueño.** `push_subscriptions` tiene RLS en la misma migración:
   cada persona ve, guarda y borra solo las suyas (`POST`/`DELETE /api/push-subscriptions`, permiso
   `reports:create`). Una sola suscripción por teléfono y persona lleva todos sus recordatorios: el
   interruptor del menú y el de `/avisos` son el mismo. Si el navegador renueva la suscripción por su
   cuenta (`pushsubscriptionchange`), el service worker manda la nueva con la dirección de la vieja y
   `replace_push_subscription` (con los derechos de quien llama) la pone en su lugar **solo si la
   vieja era de quien tiene la sesión**: la sesión del teléfono puede ser de alguien que nunca
   activó los recordatorios ahí. Si eso no llega (sin señal, sin sesión, o un navegador que no avisa),
   la app, al abrirse, vuelve a enviar la suscripción del teléfono si no es la que esa persona guardó
   ahí y nunca los desactivó; quien los activa en un teléfono borra el registro de los demás en ese
   teléfono, para que a nadie se le reenvíe la de otro. Un endpoint con sus llaves basta para
   llegarle a ese teléfono, así que viaja siempre en el cuerpo de las requests (nunca en una URL, que
   termina en logs) y nunca se registra: ni el endpoint, ni las llaves, ni los errores de la librería
   `web-push`, que los incluyen.
6. **Una sola vez, aunque dos corridas se crucen.** Vercel puede entregar una corrida dos veces, y
   alguien puede llamarla a mano mientras otra está enviando. Por eso cada persona se **reclama
   antes** de enviar: `claim_reminder_slots` inserta en `reminder_claims` con
   `on conflict do nothing returning`, en una sola sentencia, y la corrida envía solo a quienes
   reclamó; otra corrida simultánea los encuentra tomados y no les envía. Después, a quien no le llegó ninguna
   notificación (todas fallaron o el teléfono ya no existe) se le devuelve el reclamo
   (`release_reminder_slots`), y una corrida posterior del mismo día y turno lo vuelve a intentar.
   Como segunda red, todas las notificaciones de un mismo día y turno llevan la misma etiqueta
   (`reminder:<fecha>:<turno>`): si una llegara dos veces, la segunda reemplaza a la primera en el
   teléfono en vez de sumarse. El costo de reclamar primero: si la función se cae entre el reclamo y
   el envío, esas personas se quedan sin ese recordatorio. Se prefiere a avisar dos veces.
   **Un recordatorio que llega tarde es ruido**: cada notificación lleva un TTL que termina cuando
   termina su momento (la mañana a las 11:00, el mediodía a las 3:00 p. m. — las horas de
   `moments.ts` —, la tarde a las 9:00 p. m. y el de oficina a la medianoche) y urgencia alta; una
   corrida que empieza cuando el momento ya terminó no envía nada.
7. **En el teléfono**, el permiso se pide después de un reporte enviado, con «¿Te aviso a la hora
   del reporte?», o en el menú («Recordarme el reporte», con sus tres horas); el de oficina, en
   `/avisos`. En iPhone solo se ofrece con la app instalada en la pantalla de inicio (Safari no
   permite notificaciones de otra forma). Tocar un recordatorio solo trae la app al frente: si ya
   está abierta no se recarga ni cambia de página (perdería una grabación en curso, del reporte o de
   un reporte de oficina); si está cerrada, se abre en `/` o, el de oficina, en `/avisos`. Recibir
   una notificación, además, pide al navegador (Chrome en Android) vaciar la cola de reportes: es
   señal de que hay conexión. Al cerrar sesión, el teléfono deja de recibir los recordatorios de esa
   persona: llevan su nombre.

## La misma cuenta también copia Solarverso

Desde `20261130060000_solarverso_sync.sql` la misma cuenta robot corre una tercera tarea: una vez al
día (`0 9 * * *` UTC, 4:00 a. m. en Colombia) `/cron/solarverso` lee Solarverso y se lo entrega a la
base. Sigue el mismo patrón: la ruta se autentica con `CRON_SECRET`, inicia sesión como el robot, nunca
con la `service_role`, y cierra la sesión al terminar. Lo que el robot puede hacer es una función más,
`apply_solarverso_sync`, `security definer`, que empieza por exigir `is_admin()` o
`is_reminder_bot()`. Solo trae lo que Solarverso dice (enlace, sitio, estado de construcción y un
resumen sin cédulas ni correos); no cambia nombres, códigos, hilos ni `active`, y nunca borra. Si
Solarverso no responde, la ruta contesta 502 y la base queda como estaba.

La función no puede saber si lo que recibe es lo que Solarverso dijo, así que lo que trae el robot
tiene dos límites que no tiene la copia de un admin: una obra nueva entra **sin hilo de Discord**
(lo pone un admin; el que dice Solarverso queda en `solarverso_snapshot.discordThreadId`), y el
**sitio** de una obra solo se llena si estaba vacío (nulo o en 0, 0), nunca se mueve. Si se filtra
la contraseña del robot, quien la tenga puede además crear obras activas sin hilo (aparecen en
«¿Cuál es tu obra?»), llenar sitios vacíos y cambiar el estado de construcción y el resumen de
Solarverso de cualquier obra. Una cuenta propia para Solarverso, con su secreto, separaría ese
riesgo del de los recordatorios; no se ha creado.

## La misma cuenta evalúa las alertas de O&M y barre las visitas (TOyM.7)

Desde `20261202040000_oym_alerts.sql` el robot hace también el trabajo de las alertas de las visitas
de O&M: una alerta es **una pregunta para auditoría (≤ 3 personas), nunca una acusación**, y no la ve
nadie más. Sigue el mismo patrón: funciones `security definer` con `set search_path = ''`, que empiezan
por exigir `is_reminder_bot()` (si no, `42501`, con las mismas palabras para todos):

- `evaluate_visit_alerts(visita)`: evalúa una visita y devuelve sus alertas `alta`/`media` sin publicar.
  La llaman `POST /api/visits` y `POST /api/visits/[id]/publish` **después de responder** (`afterResponse` →
  `event.waitUntil`, que en Vercel es su propio `waitUntil`: ver «Dependencia» abajo; la respuesta, sus errores y
  su tiempo no dependen de las alertas, así que nada en ellos le dice al técnico que existe una), y el barrido. Lee las revisiones de Claude **dentro de la base** (si
  hubo retiro o robo, si fue emergencia): el robot no recibe transcripciones ni textos por esta vía.
- `sweep_om_visits()`: cierra (`automatico`) lo abierto 12 h, a `least(12 h, la siguiente visita)`,
  tomando antes los candados por técnico; `om_visits_to_evaluate(límite)`; `evaluate_farm_alerts()`
  (punto cambiado, punto dudoso).
- `unposted_om_alerts(límite)`, `claim_om_posts(llaves, canal)`, `note_om_post(llave, mensaje)`,
  `release_om_posts(llaves)`, `record_om_alert_post(alerta, mensaje)`: publicar cada alerta una vez,
  reclamada antes, como los recordatorios. El reclamo guarda el mensaje una vez publicado: una corrida que
  muere antes de registrarlo le deja a la siguiente un mensaje que registrar, nunca uno que repetir; solo se
  devuelve un reclamo cuyo envío falló. `claim_om_posts` rechaza un canal que sea el hilo de una granja.
- `visits_to_publish(límite)`: las visitas cerradas que nadie publicó (más de 1 h, menos de 15 días, en
  granja con hilo), con la forma de `visit_for_publish` — aquí sí van el texto y las transcripciones,
  porque el robot publica **solo el texto** (no puede leer el bucket de archivos); la fila de lo
  publicado sigue siendo `record_visit_post`. `record_om_thread_refusal(granja, hilo, estado, código)`:
  un hilo que rechaza al bot queda anotado (`om_thread_refusals`, lo leen los auditores) y las visitas de
  esa granja esperan 1, 2, 4 y luego cada 8 días; un hilo nuevo se intenta de una vez.
- `om_last_published_head()`, `verify_om_ledger_since(seq, hash, límite)`, `om_day_summary(día)` y
  `record_om_daily_post(...)`: comprobar el registro desde la última cabeza publicada y publicar la de
  hoy y el resumen de ayer en el canal privado (`NUXT_DISCORD_SECURITY_CHANNEL_ID`).

Tabla nueva sin políticas ni permisos para nadie, como `reminder_claims`: `om_post_claims`. Las alertas,
sus revisiones y lo publicado los leen solo los auditores; el robot no lee ninguna tabla de alertas: solo
recibe, de `evaluate_visit_alerts` y `unposted_om_alerts`, las `alta` y `media` de la última semana que aún
tiene que publicar.

**Costo:** dos inicios de sesión del robot por visita (al abrir y al publicar) más uno por barrido; cada
uno es una llamada a Supabase Auth. Con decenas de visitas al día no se acerca a sus límites. **Si se
filtra la contraseña del robot**, además de lo de arriba, quien la tenga puede: evaluar visitas (agrega
alertas reales, nunca inventadas: las reglas son de la base), cerrar visitas abiertas más de 12 h (lo
que el barrido haría igual), reclamar o soltar publicaciones del canal privado, y leer las alertas altas
y medias sin publicar de la última semana y el texto de las visitas sin publicar que `visits_to_publish` le
da. Más grave: con `record_om_alert_post(alerta, '1')` **suprime para siempre** la publicación de esa alerta
en el canal (la alerta queda en la base y en Integridad, pero el aviso no sale), y con
`record_om_daily_post` y un eslabón real **adelanta** el punto desde el que el barrido comprueba el
registro (se salta eslabones); también puede anotar hilos como inalcanzables y frenar la publicación de
una granja unos días. Por eso auditoría debe tener el `verify_om_ledger()` completo (TOyM.8) y la cabeza
publicada en Discord es la copia que manda. No puede leer las bajas, las ya publicadas ni las revisiones de
auditoría, ni cambiar ni borrar nada del registro.

**Dependencia: `@vercel/functions` (3.11.3, fijada exacta).** Nitro, en su preset de Vercel para Node, nunca conecta
`event.context.waitUntil`: sin eso, `event.waitUntil` solo guarda la promesa, la respuesta sale y Vercel puede congelar
la función con la evaluación de las alertas a medias. La alternativa sin dependencia es leer el contexto de petición
que Vercel deja en un símbolo global (`@vercel/request-context`), que no está documentado y puede cambiar sin aviso;
la otra, esperar las alertas dentro de la petición (la corrección 1 lo hizo, 1,5 s fijos en cada apertura y cada
publicación), le cobra la espera al teléfono y no garantiza nada. Se usa la función oficial y documentada,
`waitUntil` de `@vercel/functions` (paquete de Vercel, pequeño: trae `@vercel/oidc` y `jose`), desde un plugin de
Nitro de diez líneas (`server/plugins/vercel-wait-until.ts`) que pone `event.context.waitUntil` en cada petición,
sin pisar uno que la plataforma ya haya dado. Según su propio código, fuera de una función de Vercel no encuentra
contexto y no hace nada (el trabajo, ya empezado, sigue sin esperarse); con una promesa extiende la vida de la función
hasta que se resuelve, dentro de su `maxDuration` (300 s, `nuxt.config.ts`). Se eligió la 3.11.3 (13 de noviembre de
2026) y no la última, de días antes de añadirla. La pidió el controlador de la tarea para esta necesidad; queda para
que el dueño la confirme: el plugin es lo único que la usa, y quitarla es borrar el plugin (el barrido sigue de respaldo).

`/cron/oym-sweep`, `30 10 * * *` (5:30 a. m. en Colombia): lejos de Solarverso (9:00 UTC) y de los
recordatorios (13:30, 17:30, 20:00 y 22:00 UTC) aun con la hora de desfase de Hobby.

## Por qué en Nuxt y Vercel, y no en Django

El estándar de Unergy pone los procesos programados en Django. Aquí son unas pocas ejecuciones al
día, de segundos cada una: una consulta, unas decenas de notificaciones y una escritura. Montar un
servicio Django (despliegue, base de datos, secretos, monitoreo) solo para esto sería desproporcionado, y el
resto de la app ya vive en Nuxt con Supabase. La desviación se reevalúa si llegan trabajos que sí lo
justifiquen: el resumen semanal automático, reintentos con un segundo aviso por Discord, o una tarea
que no quepa en el límite de duración de una función de Vercel.

## Programación en Vercel: `crons` y no `schedules`

Vercel tiene ahora _Schedules_, que reemplazará a los Cron Jobs (la documentación los marca como
"legacy", sin fecha). Se usan los `crons` porque:

- _Schedules_ está en beta en la documentación oficial (consultada el 2026-11-29); los `crons`
  funcionan sin banderas beta.
- La ventaja principal de _Schedules_, una función privada que solo el programador puede invocar, no
  aplica: Nitro empaqueta todas las rutas en una sola función, así que el destino sería una ruta
  pública igual, con el mismo secreto.

**Precisión (límite conocido):** en el plan Hobby, cada cron corre como mucho una vez al día y sin
minuto fijo dentro de su hora: Vercel no garantiza el minuto, solo la hora (en su documentación,
`0 1 * * *` llega entre la 1:00 y la 1:59). Un recordatorio programado a las :30 puede salir en
cualquier minuto de esa hora, antes o después de las :30, y nunca en otra hora: el de las 12:30
sale entre las 12:00 y las 12:59 p. m. Los
cuatro recordatorios siguen cayendo dentro de su momento (la mañana empieza a medianoche, el
mediodía a las 11:00, la tarde a las 3:00 p. m.), y el TTL se cuenta desde que la corrida empieza,
así que uno tardío dura menos, nunca más allá del fin de su momento. El plan Pro quita este límite: llega en el minuto
exacto. Migrar a _Schedules_ cuando salga de beta daría zona horaria propia (`America/Bogota`) y una
ventana de 15 minutos también en Hobby.

Los `crons` solo corren en producción. Para probar en otro entorno se llama la ruta a mano con el
secreto.

## Configuración

| Variable                                                | Dónde                        | Qué es                                                 |
| ------------------------------------------------------- | ---------------------------- | ------------------------------------------------------ |
| `CRON_SECRET`                                           | Vercel (producción)          | Lo que Vercel envía a la tarea. Privada.               |
| `NUXT_CRON_SECRET`                                      | Vercel (producción) y `.env` | El mismo valor, como lo lee la app. Privada.           |
| `NUXT_VAPID_PRIVATE_KEY`                                | Vercel y `.env`              | Firma cada notificación. Privada.                      |
| `NUXT_PUBLIC_VAPID_PUBLIC_KEY`                          | Vercel y `.env`              | Con ella se suscribe el navegador. Pública por diseño. |
| `NUXT_REMINDER_BOT_EMAIL`, `NUXT_REMINDER_BOT_PASSWORD` | Vercel y `.env`              | La cuenta robot. Privadas.                             |
| `NUXT_DISCORD_SECURITY_CHANNEL_ID`                      | Vercel y `.env`              | El canal privado de auditoría O&M. Privada.            |

`runtimeConfig.vapidSubject` (`https://klima-onsite.vercel.app`) no es secreto y no cambia por
entorno. Si falta cualquiera de los valores privados, no sale ningún recordatorio y la tarea
responde con error; el resto de la app funciona igual.

## Cómo se rota cada secreto

- **`CRON_SECRET`**: generar un valor nuevo (`openssl rand -hex 32`, solo letras y números),
  cambiar **a la vez** `CRON_SECRET` y `NUXT_CRON_SECRET` en Vercel y volver a desplegar. Cada
  despliegue toma su propia copia de ambas, así que nunca hay un par desigual; después, revisar en
  _Cron Jobs → View Logs_ que la primera corrida responda 200 y no 401.
- **Contraseña del robot**: cambiarla en Supabase (Authentication → Users), actualizar
  `NUXT_REMINDER_BOT_PASSWORD` y volver a desplegar, fuera de las horas de las tareas (de 4:00 a
  4:59 a. m., de 5:00 a 5:59 a. m., de 8:00 a 8:59 a. m., de 12:00 a 12:59 p. m., de 3:00 a 3:59 p. m.
  y de 5:00 a 5:59 p. m., por el desfase de Hobby): entre el cambio y el despliegue la tarea no puede iniciar sesión y esa corrida
  se pierde.
- **Llaves VAPID**: solo si se filtra la privada. Invalida todas las suscripciones, que quedan
  atadas a la llave pública con que se crearon: hay que borrar `push_subscriptions` y cada
  residente debe volver a activar los recordatorios. Hoy la app no detecta sola ese cambio (ver
  pendientes).

## Qué más escribe el robot: O&M (revisión y publicación de visitas)

Desde las visitas de O&M, el robot también escribe lo que el **servidor** deriva de una visita: la transcripción de
un audio, la revisión de Claude (y su fallo) y dónde se publicó cada mensaje (`record_visit_post`,
`record_visit_media_posts`). La base se lo niega al token del técnico: si no, podría sembrar una transcripción o una
revisión limpia que esconda una real. El servidor prueba primero quién es el autor con el token del técnico y solo
entonces inicia la sesión del robot. Consecuencias:

- **Costo:** cada revisión o publicación que deriva filas cuesta un inicio y un cierre de sesión del robot. Hay que
  comprobar el límite de inicios de sesión de Supabase Auth antes de OyM 1.
- **Riesgo:** la contraseña del robot puede ahora falsificar transcripciones, revisiones y publicaciones de O&M.
  Debe estar tan protegida como antes; una cuenta robot propia de O&M (con su rol) reduciría el alcance de una fuga.
- **Configuración:** `NUXT_REMINDER_BOT_EMAIL`, `NUXT_REMINDER_BOT_PASSWORD` y `app_metadata.role` de la cuenta.
  Un robot mal configurado nunca le muestra al técnico un 403: se registra y la respuesta es «no disponible».

## Pendientes

- Festivos de Colombia: hoy se recuerda también en festivo (siguiente fase, según el diseño).
- Una cuenta suspendida en Supabase que conserva su asignación y su suscripción sigue recibiendo
  recordatorios hasta que un admin le quite la obra.
- Un segundo aviso por Discord si la notificación no funcionó (siguiente fase).
- Detectar en el teléfono una suscripción creada con otra llave VAPID, para volver a ofrecer los
  recordatorios tras una rotación.
