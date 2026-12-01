# Rediseño simple — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar Klima Onsite en una sola pantalla para reportar (obra, AUDIO, FOTO, ENVIAR y cuatro renglones), con tres momentos al día derivados de la hora de Bogotá, una obra por persona con trazabilidad, sello de ubicación solo para la oficina, reporte de oficina lunes/miércoles/viernes, recordatorios por momento y una racha con tabla semanal.

**Architecture:** El servidor pasa a ser la autoridad de lo que hoy adivina el teléfono: el momento (`manana`, `mediodia`, `tarde`), el día y el sello de ubicación se calculan en la base al insertar el reporte, a partir de la hora de la primera captura corregida contra el reloj del servidor. La obra sale de una única asignación activa por persona (`project_assignments`, con historia). Los permisos se componen de capacidades independientes: reportar (permiso + asignación), leer por regional (`region_leaders`), leer todo (`is_supervisor`) y asignar (`is_admin`). Solarverso se copia una vez al día a la base y nadie lo espera para reportar. Discord pasa de «un mensaje al cierre» a un mensaje por obra y día que se edita con cada reporte.

**Tech Stack:** Nuxt 4 + Vue 3 + TypeScript, Tailwind v4 + shadcn-vue, zod, Supabase (Postgres + RLS + Storage, siempre con el token del usuario o de la cuenta robot), Groq Whisper, Claude (revisión), Discord (bot), Web Push + Vercel Cron, PWA con service worker propio, vitest, `./scripts/test-db.sh`.

**Spec:** `docs/superpowers/specs/2026-11-30-rediseno-simple-design.md` (aprobado por Eduardo el 2026-11-30; la decisión 8 se actualizó el mismo día). Manda sobre la maqueta, las tres revisiones y el spec del 29. Léelo antes de cada tarea. Maqueta: `.superpowers/sdd/2026-11-29-reporte-por-voz/redesign/mockup.html`.

## Rulings needed

No frenan la construcción: el plan ya sigue la recomendación de cada punto. Si Eduardo decide otra cosa, la tarea afectada está entre paréntesis.

1. **Quién decide el momento.** El spec dice «sale de la hora de Bogotá» pero no de cuál reloj ni de cuál instante. El código hoy confía en `kind` y `reportDate` que manda el teléfono. _Recomendación (en el plan):_ lo decide la base, con la hora de la **primera captura** del reporte, corregida si el reloj del teléfono difiere más de 5 minutos del servidor; el `kind` que mande una app vieja se ignora. Un reporte grabado a las 10:58 y enviado a las 11:03 es de la mañana. (Task 4)
2. **Reportes existentes.** `inicio → manana`, `cierre → tarde` y los `mediodia` viejos quedan en `mediodia`, por tipo y no por hora (un cierre de las 2:40 p. m. queda en tarde). (Task 4)
3. **«Reportes a tiempo de 18 posibles».** Como el momento sale de la hora, un reporte nunca llega «tarde»: cae en el momento siguiente. _Recomendación:_ 18 = 6 días (lunes a sábado) × 3 momentos, y cuenta cada momento con al menos un reporte. No hay una hora límite más estricta dentro del momento. (Task 10)
4. **Regionales.** El spec las describe por líder y por departamento, pero «sur del Cesar» es de Leidi y el resto del Cesar de Allan: el departamento no alcanza. La app no guarda el departamento de una obra y el parser de Solarverso no lo lee. _Recomendación:_ tres regionales fijas (`cesar_guajira` «Cesar, La Guajira y Magdalena»; `santander` «Santander y sur del Cesar»; `sabana_costa` «Sucre, Córdoba, Atlántico y Bolívar»), asignadas obra por obra en la pantalla de administración, que muestra primero las que no tienen regional. Sin propuesta automática por departamento hasta confirmar qué campo de Solarverso lo trae. Meta y Boyacá quedan sin regional (las ven quienes leen todo). (Task 2)
5. **Ingeniero de calidad y el rol `coordinador`.** El alcance de calidad es «supuesto, por confirmar» y coincide con el del `coordinador` que ya existe. _Recomendación:_ rol nuevo `calidad` con los mismos permisos que `coordinador`; `coordinador` se conserva para las cuentas actuales. Ninguno de los dos está obligado al reporte de oficina ni recibe su recordatorio. (Tasks 2, 8, 9)
6. **Un rol por cuenta, capacidades que se suman.** `app_metadata.role` sigue siendo un solo valor. Breiner es `lider_regional` con una obra asignada: reporta por tener asignación, ve su regional por estar en `region_leaders`. «¿Cuál es tu obra?» solo se le muestra a quien puede reportar y **no** puede ver el tablero (residentes); un líder o un administrador sin obra van al tablero y su obra la pone un administrador. (Task 2)
7. **Los 19 residentes con varias obras.** Al migrar quedan **sin** obra activa y ven «¿Cuál es tu obra?» al entrar; sus obras anteriores se guardan como asignaciones terminadas ese día, de modo que lo que tengan sin enviar sigue entrando 15 días. Quien elige su obra no puede cambiarla después: solo un administrador. (Task 2)
8. **Reasignación y reportes sin enviar.** El spec pide que no se rechacen; la base hoy exige ser miembro al insertar y al leer. _Recomendación:_ 15 días de gracia tras terminar una asignación (la misma ventana de `submit_report` y de la bandeja), para guardar, subir archivos, revisar y publicar. Pasados 15 días el reporte queda en el teléfono como rechazado, con «Reintentar». (Tasks 1, 2)
9. **Sello con GPS impreciso.** La regla actual (`≤ max(500 m, precisión)`) da «en obra» a cualquier lectura con precisión de varios kilómetros. _Recomendación:_ una lectura con precisión peor que 2.000 m se sella «sin ubicación». (Task 4)
10. **Discord: un mensaje, ¿con fotos adentro?** Discord admite 10 archivos por mensaje y 2.000 caracteres. _Recomendación:_ un mensaje de texto por obra y día que se edita con cada reporte, y los archivos de cada reporte en un mensaje aparte justo debajo. Si el día no cabe, se abrevian primero los reportes más viejos. «Lo importante» (resumen de Claude al cierre) se quita: no está en el orden que fija el spec y habría que reescribirlo en cada edición. (Task 7)
11. **Lo que desaparece con inicio/cierre.** El % de plan cumplido, el plan de mañana, el clima, la charla, los incumplimientos de contratistas como dato aparte y las preguntas de responsable y fecha dejan de extraerse y de mostrarse. Las columnas se conservan con lo ya guardado. (Tasks 5, 7)
12. **Tareas programadas en Vercel.** El plan pasa de 2 a 5 (3 recordatorios de residentes, 1 de oficina, 1 de Solarverso). En el plan Hobby cada una corre a lo sumo una vez al día y con hasta una hora de desfase (ver `docs/adr/0002-recordatorios-robot.md`): un aviso de las 12:30 podría llegar a la 1:29. _Recomendación:_ confirmar el plan de Vercel antes del despliegue de la Task 9; si es Hobby, pasar a Pro. (Tasks 3, 9)
13. **Cuenta robot.** La copia diaria de Solarverso no tiene sesión de nadie y la `service_role` está prohibida. _Recomendación:_ la misma cuenta robot de los recordatorios, con una función más que exige su rol; se anota en el ADR 0002. (Task 3)
14. **Reporte de oficina en audio.** _Recomendación:_ el audio se transcribe y el texto es lo que ven los residentes (sirve sin señal); el audio se puede oír con señal y sale adjunto a Discord. El recordatorio de las 3:00 p. m. solo llega a quien activó las notificaciones en su navegador desde `/avisos`. (Tasks 8, 9)
15. **Textos que la maqueta no trae.** La maqueta dice «primer reporte» y no nombra el momento. _Recomendación:_ «Lunes 30 de noviembre · reporte de la mañana» (o «del mediodía», «de la tarde»); en «Reportes de hoy», la hora y el momento («6:52 a. m. · mañana»); la racha en un renglón bajo esa lista, porque el spec la pide «a la vista después de enviar» aunque la auditoría UX la había quitado. (Tasks 6, 10)
16. **Apps viejas en caché.** Un teléfono con la app anterior sigue enviando `kind` y espera la respuesta vieja de la revisión. _Recomendación:_ el servidor acepta ese envío y la revisión conserva las llaves viejas vacías (`prompt`, `summary`, `plan`, `tomorrowPlan`, `unusablePhotoIds`) durante este plan; se quitan en una limpieza posterior al piloto, fuera de este plan. (Tasks 4, 5)

## Global Constraints

### Decisiones del spec (copiadas tal cual; son obligatorias)

1. **Pantalla.** La de la maqueta. Falta en ella, y se agrega: la obra identificada con claridad
   arriba (código y nombre, p. ej. «0054 · Magangué Occidente») y repetida en «Enviado a…».
2. **Tres reportes.** Mañana, mediodía y tarde. Sin selector: el momento sale de la hora de Bogotá
   (antes de las 11:00, mañana; de 11:00 a 14:59, mediodía; desde las 15:00, tarde). Se puede
   enviar más de un reporte por momento; todos se guardan y se suman al mismo momento.
3. **Qué contar** (los mismos cuatro renglones siempre): «Qué van a hacer y qué hicieron»,
   «Problemas y logros», «Quién vino y quién faltó», «Horas extra». La foto no es un renglón. La
   revisión marca cada renglón como dicho o faltante en el mismo sitio; no hay frase aparte, ni
   resumen de «lo que entendimos», ni pregunta por responsable y fecha de un problema.
4. **Sin voz de la app.** Solo el residente envía audio.
5. **Ubicación.** La app no pregunta ni muestra nada. Toma el GPS que el celular permita y sella
   cada reporte: en obra, fuera de obra o sin ubicación. Ese sello lo ve solo la oficina (Discord y
   tablero).
6. **Una obra por residente.** La asigna un administrador una vez. Quien entra sin obra ve una sola
   vez «¿Cuál es tu obra?» con buscador sobre las obras en construcción. No hay «Cambiar» ni
   elección por GPS. Se guarda quién asignó y cuándo; una reasignación no rechaza lo que el
   residente tenga sin enviar de su obra anterior.
7. **Solarverso.** Se lee una vez al día y se guarda en la base (obras, ubicación, hito actual,
   suministros). La app nunca espera a Solarverso para dejar reportar.
8. **Roles.**
   - _Residente_: reporta en su obra.
   - _Líder regional_: ve el tablero y los reportes de las obras de su regional y les envía avisos.
     Allan García: Cesar y La Guajira. Leidi García: Santander y sur del Cesar. Breiner Choles:
     Sucre, Córdoba, Atlántico y Bolívar. Magdalena es de Allan. Cada obra lleva su regional
     (propuesta por departamento, corregible por un administrador). Breiner Choles es a la vez
     líder regional y residente: reporta en su obra y ve su regional. Un líder regional puede,
     entonces, tener una obra asignada y reportar en ella.
   - _Ingeniero de calidad_: Maryam Guapacha y Juan Diego (civil). Ven el tablero y los reportes de
     todas las obras y pueden enviar avisos; no asignan obras ni regionales. (Alcance supuesto,
     por confirmar con Eduardo.)
   - _Ingeniero de proyectos_ (Medellín): usa la app como administrador — asigna obras y
     regionales, ve todo, envía avisos. Alejandro Barrera, Nicolás G, Oswald Rosado, Vanessa Villa,
     Yacob Lozano y Karol Domínguez.
9. **Reporte de oficina.** Ingenieros de proyectos y líderes regionales reportan lunes, miércoles y
   viernes los avances de la semana (pagos, compras, conexión…), por audio o texto, hacia una o
   varias obras. Los residentes de esas obras lo ven en «Avisos de la oficina» y sale al hilo de
   Discord de cada obra. Se construye sobre los avisos que ya existen.
10. **Recordatorios.** Residentes: mañana 8:30, mediodía 12:30 y tarde 17:00 (Bogotá, lunes a
    sábado), solo a quien no ha enviado el reporte de ese momento. Oficina: lunes, miércoles y
    viernes a las 15:00, a quien no ha reportado ese día.
11. **Gamificación.** El ranking actual se quita. Lo reemplaza: una racha de «días completos» (los
    tres reportes del día) a la vista después de enviar, y una tabla semanal por cumplimiento
    (reportes a tiempo de 18 posibles), en el menú.

**Antimetas (del spec):** que la app hable, pregunte por la ubicación o muestre algo de ubicación al residente; que el GPS decida a qué obra va un reporte; perder un reporte grabado, por mala señal o por un cambio de asignación.

**No se toca** lo que protege un reporte sin señal: la bandeja en IndexedDB con pasos reanudables, `inTurn` y `closed` en `useVoiceReport`, las guardas de doble toque, el audio retenido cuando el teléfono no guarda, el bloqueo entre pestaña y service worker (`sync-lock.ts`), el dueño por entrada y los ids creados en el teléfono.

### Reglas de trabajo

- Reglas de `CLAUDE.md`: nada de `any`; `enum` para conjuntos cerrados; sin magic strings; services para llamadas a la API desde el cliente; consultas solo en `server/utils/*-repository.ts` (reportes en `reports-repository.ts`); `event.context.requirePermission(...)` en cada handler de `server/api/` (`endpoints.guard.test.ts` debe seguir en verde); errores por `normalizeError` / `logger.error`; sin barrels; `~/features/...` por ruta; no tocar `app/components/ui/` ni `app/components/gandalf/`; deny by default en `app/config/permissions.ts`; cero exports sin consumidor al cerrar cada tarea.
- Supabase: nunca `service_role`. RLS habilitada en la misma migración que crea la tabla, con políticas por operación. Funciones `security definer` con `set search_path = ''`, `revoke execute ... from public, anon` y `grant execute ... to authenticated`, y que empiezan por comprobar quién llama.
- **Migraciones:** cada una es un archivo nuevo en `supabase/migrations/` con el nombre que da su tarea (todos posteriores a `20261130030000`). Nunca se edita una migración existente. Quien implementa **no** las aplica a producción ni despliega: lo hace el controlador, con la confirmación de Eduardo.
- **Ampliar, nunca romper.** Entre una migración y el despliegue de su código, producción corre el código anterior; y los teléfonos conservan la app anterior hasta la siguiente apertura con señal. Por eso: una migración solo agrega (columnas, tablas, funciones) o reemplaza una función conservando su firma y la forma de su respuesta; una función que cambia de forma recibe **nombre nuevo**; lo viejo se borra en una sola migración al final (`20261130130000_drop_legacy.sql`, Task 10), que el controlador aplica **después** del último despliegue.
- Cada migración trae sus pruebas en `supabase/tests/access.sql` (bloques numerados desde el 40, antes de `\echo 'ALL ACCESS CHECKS PASSED'`), incluida la negativa: alguien que no debería poder. Los bloques existentes que una tarea vuelve falsos se corrigen en esa misma tarea.
- Constantes con estos valores exactos: `MIDDAY_FROM_HOUR = 11`, `AFTERNOON_FROM_HOUR = 15`, `CLOCK_SKEW_TOLERANCE_MS = 300_000`, `OPEN_REPORT_DAYS = 15`, `ON_SITE_MIN_RADIUS_M = 500`, `SITE_MAX_ACCURACY_M = 2000`, `WEEKLY_POSSIBLE = 18`, `SOLARVERSO_TIMEOUT_MS = 20_000`. Se conservan `ABANDONED_AFTER_MINUTES = 30`, `MAX_VOICE_NOTE_SECONDS = 180`, `OUTBOX_RETENTION_DAYS = 14`.
- Pantalla del residente: textos en español, de tú, **exactamente** los que da cada tarea. Texto ≥ 18 px, controles ≥ 56 px, tema claro de alto contraste, Tailwind y primitivas de `ui/` (o `G*` si aplica) sin modificarlas. Android (Chrome) es la plataforma principal; iPhone (Safari, app instalada) debe funcionar.
- Nunca se bloquea un envío, falle lo que falle (sin señal, sin GPS, Groq, Claude, Discord, Solarverso). Claude nunca inventa.
- No leer `.env`, `.env.residentes` ni `BASE DE DATOS.xlsx`. Las llaves nunca se imprimen.
- **Commits:** solo si Eduardo lo autorizó. Si no, el paso «Commit» se salta.
- Antes de dar una tarea por terminada: `bun run lint`, `bun run typecheck` (los 2 errores previos de `lucide-vue-next` en `gandalf/` no se tocan; ningún error nuevo), `bun run test` y, si se tocó `supabase/`, `./scripts/test-db.sh` hasta `ALL ACCESS CHECKS PASSED`. Se corren de verdad y se lee la salida.

## Review Focus

Los cinco fallos que más probablemente le cuestan un reporte a un residente. Cada uno tiene una prueba con nombre en la tarea dueña.

1. **Un teléfono con la app vieja en caché envía `kind: 'inicio'` o `'cierre'`.** El reporte debe guardarse, con el momento de su hora, y la respuesta de la revisión no puede romper la pantalla vieja. Pruebas: Task 4, bloque `44` de `access.sql` y `schemas.test.ts` → `accepts the payload of the cached old app`; Task 5, `review.test.ts` → `keeps the keys the cached old app reads`.
2. **Reporte grabado a las 10:58 y enviado a las 11:03.** Es un solo reporte, de la mañana, y no se parte ni cambia de momento al cruzar las 11:00. Pruebas: Task 4, bloque `43` y `moments.test.ts` → `takes the moment from the first capture, not from when it was sent`; Task 6, `today.test.ts` → `a report started at 10:58 is still the one in progress at 11:03`.
3. **Residente reasignado con reportes sin enviar.** Lo grabado para la obra anterior entra completo (reporte, archivos, revisión, publicación) y lo que quedó a medias no se continúa en la obra nueva. Pruebas: Task 1, `outbox.test.ts` → `a refused access keeps the report queued and lets the rest through`; Task 2, bloque `47` (`a reassigned resident still delivers what was recorded for the previous project`); Task 6, `today.test.ts` → `a report left half-way on the previous project is sent, never continued`.
4. **Reloj del teléfono mal puesto.** Ni se rechaza el reporte ni cae en otro día o momento. Pruebas: Task 4, `moments.test.ts` → `shifts the capture by the phone's clock error` y bloque `45` (`a capture from the future is saved at the server's time, never refused`).
5. **Sin permiso de GPS.** El reporte se graba, se envía y queda sellado «sin ubicación»; nada en pantalla lo menciona ni lo espera. Pruebas: Task 4, bloque `42` (`without a position the report is stamped sin_ubicacion`); Task 6, `report-screen.test.ts` → `sending never waits for a position`.

---

### Task 1: Parche de producción (R1, R2, R3, R6)

Sale solo, antes del rediseño. Incluye R6 porque el ranking sigue en pantalla hasta la Task 10.

**Files:**

- Create: `supabase/migrations/20261130040000_open_report_window.sql`
- Modify: `supabase/tests/access.sql` (bloques 20 y 24 cambian de 1 día a 15; bloque nuevo 40)
- Modify: `app/features/reports/outbox.ts`, `app/features/reports/outbox.test.ts`
- Modify: `app/composables/useOutbox.ts`, `app/features/reports/components/OutboxStatus.vue`
- Modify: `server/api/projects.get.ts`, `server/utils/reports-repository.ts` (`listAssignedProjects`), `server/utils/solarverso.ts`, `app/features/reports/types.ts` (`Project` pierde `schedule`)
- Create: `server/api/projects.test.ts`
- Modify: `app/features/ranking/score.ts`, `app/features/ranking/score.test.ts`, `app/pages/ranking.vue`

**Interfaces:**

- Produces (base):
  - `public.is_open_report_of_author(p_report_id uuid) returns boolean` (`stable`, con los permisos de quien llama): el reporte es de `auth.uid()` y `created_at > public.report_clock() - interval '15 days'`.
  - Política `report_media_insert` recreada con `is_open_report_of_author(report_id)` y la misma comprobación de carpeta. `report_activities_insert` no cambia.
  - `public.lock_recent_report_of_author(uuid)` reemplazada (misma firma) para usar `is_open_report_of_author`; mensaje: `Solo quien escribió el reporte puede cambiarlo, y solo durante 15 días.` (`42501`). Así la revisión de un audio que sube tarde también entra.
- Produces (`outbox.ts`):
  - `OutboxEntry.accessRefused?: boolean`: el servidor respondió `FORBIDDEN`; se limpia al primer paso que funcione.
  - `SyncResult.blocked: number`.
  - `FORBIDDEN` deja de llevar a `REJECTED`: la entrada conserva su `stage`, guarda `lastError`, marca `accessRefused`, suma a `blocked` y la corrida **sigue** con las demás (no es `stoppedBy`).
  - `retryEntry(entry: OutboxEntry): void`: una entrada `REJECTED` vuelve a `PENDING` con `lastError = null` (guardar el reporte es repetible).
- Produces (`useOutbox`): `retry(reportId: string): Promise<void>` y `blocked` (entradas en espera con `accessRefused`).
- Produces (`OutboxStatus.vue`), textos exactos:
  - Rechazado: se conserva el título actual; la descripción pasa a `{{ lastError }} Está guardado en este teléfono.` y gana el botón «Reintentar» (≥ 56 px).
  - Sin acceso: `Tu reporte del {{ día }} aún no se pudo enviar: no tienes acceso a esa obra. Sigue guardado y se intenta de nuevo. Avísale a tu coordinador.`
- Produces (servidor): `GET /api/projects` devuelve `Project[]` sin `schedule` y sin importar `solarverso.ts`. Se borran `loadSchedule`, `loadScheduleOrNothing`, su caché y su esquema si no les queda consumidor (compruébalo con una búsqueda; `ScheduleItem` igual). En `solarverso.ts`, la petición del token y cada `get` llevan `signal: AbortSignal.timeout(SOLARVERSO_TIMEOUT_MS)`.
- Produces (`score.ts`): `POINTS` pierde los puntos del plan de mañana y `breakdownOf` deja de sumarlos; `ranking.vue` deja de anunciarlos.

- [ ] **Step 1: Pruebas de acceso** (`access.sql`)
  - Bloque 20, reescrito: una foto entra en un reporte de hace 2 días y de hace 14; con `created_at` a 16 días falla.
  - Bloque 24, reescrito: un reporte de 2 días se vuelve a extraer; uno de 16 días falla con `42501`.
  - `40. a voice note uploaded days after its report is still accepted, in its own folder only`: Ana inserta un `report_media` de audio en su reporte con `created_at = now() - interval '3 days'` → entra; el mismo en la carpeta de otro reporte → falla; Beto en el reporte de Ana → falla.
- [ ] **Step 2: Corre** `./scripts/test-db.sh`. Esperado: falla en el bloque 20.
- [ ] **Step 3: Escribe la migración.** `./scripts/test-db.sh` → `ALL ACCESS CHECKS PASSED`.
- [ ] **Step 4: Pruebas de la bandeja** (`outbox.test.ts`)
  - `a refused access keeps the report queued and lets the rest through`: dos entradas; `submit` de la primera lanza `FORBIDDEN`. La primera sigue `PENDING` con `accessRefused: true` y `lastError`; la segunda termina `DONE`; `result` = `{ sent: 1, blocked: 1, rejected: 0, stoppedBy: null }`.
  - `a file refused for access does not strand the report`: `uploadMedia` lanza `FORBIDDEN` → la entrada queda `SAVED`, el archivo sigue `uploaded: false` y su blob no se borra.
  - `access granted later clears the mark`: segunda corrida con `submit` bueno → `accessRefused` es `false` y la entrada avanza.
  - `retrying a rejected report queues it again`: `retryEntry` sobre `REJECTED` → `PENDING`, `lastError: null`; sobre `DONE` no cambia nada.
  - Se conservan en verde todas las pruebas de doble envío, abandono y captura durante la sincronización.
- [ ] **Step 5: Prueba del endpoint** (`server/api/projects.test.ts`, con el patrón de `server/api/notices/notices.test.ts`)
  - `answers from the database alone`: con `~~/server/utils/solarverso` simulado para lanzar en cualquier función, la respuesta trae los proyectos y ninguno tiene `schedule`.
- [ ] **Step 6: Pruebas del ranking** (`score.test.ts`): `scores nothing for a plan nobody is asked for`: dos filas iguales salvo `tomorrowPlanDays` puntúan igual.
- [ ] **Step 7: Implementa.** Corre `bun run lint && bun run typecheck && bun run test`.
- [ ] **Step 8: Commit** (si está autorizado): `fix: audios tardíos, reportes sin acceso y /api/projects sin Solarverso`.

---

### Task 2: Roles, regionales y una obra por persona

**Files:**

- Create: `supabase/migrations/20261130050000_roles_assignments.sql`
- Modify: `supabase/tests/access.sql` (la preparación inicial pasa de `project_members` a `project_assignments`; bloque 13; bloques nuevos 46–51)
- Modify: `app/types/user.ts`, `app/config/permissions.ts`, `app/core/permissions.test.ts`, `app/config/navigation.ts`
- Create: `app/features/assignments/types.ts`, `schemas.ts`, `labels.ts`, `home.ts`, `home.test.ts`, `search.ts`, `search.test.ts`, `services/assignments.ts`
- Create: `app/features/assignments/components/ProjectGate.vue`, `PeopleTable.vue`, `ProjectsTable.vue`, `LeadersTable.vue`
- Create: `app/composables/useMyProject.ts`, `app/pages/asignaciones.vue`
- Create: `server/utils/assignments-repository.ts`
- Create: `server/api/my-project/options.get.ts`, `server/api/my-project/index.put.ts`, `server/api/assignments/people.get.ts`, `server/api/assignments/people/[id].put.ts`, `server/api/assignments/projects.get.ts`, `server/api/assignments/projects/[id].put.ts`, `server/api/assignments/leaders/[id].put.ts`, `server/api/assignments/assignments.test.ts`
- Modify: `server/utils/reports-repository.ts` (`listAssignedProjects` lee `project_assignments`), `app/pages/index.vue`
- Delete: `app/features/reports/project-choice.ts` y su prueba, `app/features/reports/components/ProjectPicker.vue`; de `location.ts`: `preferredProjectId`, `NEAREST_PROJECT_MAX_M`, `LAST_PROJECT_STORAGE_PREFIX` y sus pruebas

**Interfaces:**

- Produces (TypeScript):
  - `UserRole` gana `REGIONAL_LEADER = 'lider_regional'` y `QUALITY = 'calidad'`. `ROLE_LABELS`: «Líder regional», «Ingeniero de calidad»; `ADMIN` pasa a «Ingeniero de proyectos».
  - `Permission` gana `'assignments:manage'`. `ROLE_PERMISSIONS`:
    - `ADMIN`: lo actual + `assignments:manage`.
    - `COORDINATOR`: sin cambios.
    - `QUALITY`: igual a `COORDINATOR`.
    - `REGIONAL_LEADER`: `projects:read`, `reports:create`, `board:read`, `ranking:read`, `notices:send`, `notices:read`, `usage:write`.
    - `RESIDENT`: sin cambios.
  - `AUTH_ROUTE_PERMISSIONS['/asignaciones'] = 'assignments:manage'`; entrada «Asignaciones» en `NAVIGATION_ITEMS`.
  - `enum Region { CESAR_GUAJIRA = 'cesar_guajira', SANTANDER = 'santander', SABANA_COSTA = 'sabana_costa' }` y `REGION_LABELS` (textos de la decisión 4 de _Rulings needed_), en `features/assignments/`.
  - `enum HomeView { REPORT = 'report', CHOOSE_PROJECT = 'choose_project', BOARD = 'board', NOTHING = 'nothing' }` y `homeFor(state: { canReport: boolean; canReadBoard: boolean; hasProject: boolean }): HomeView`: con obra y permiso de reportar → `REPORT`; sin obra y con tablero → `BOARD`; sin obra, sin tablero y con permiso de reportar → `CHOOSE_PROJECT`; si no → `NOTHING`.
  - `matchProjects(projects: readonly ProjectOption[], query: string): ProjectOption[]`: por código o nombre, sin tildes ni mayúsculas (usa lo que ya haya en `app/utils/string.ts`); `ProjectOption = { id: string; code: string; name: string }`.
  - `Project` (de `features/reports/types.ts`) gana `region: Region | null`. `GET /api/projects` sigue devolviendo **un arreglo** (de 0 o 1 elementos): la app vieja en caché lo lee así.
- Produces (base):
  - `create type public.region as enum ('cesar_guajira', 'santander', 'sabana_costa')`; `projects.region public.region` (nula) con índice.
  - Tabla `public.project_assignments`: `id uuid pk default gen_random_uuid()`, `user_id uuid not null references auth.users on delete cascade`, `user_name text not null` (≤ 120, como se llamaba al asignar), `project_id uuid not null references public.projects`, `assigned_by uuid references auth.users` (nulo solo en filas migradas), `assigned_at timestamptz not null default now()`, `ended_at timestamptz`, `ended_by uuid references auth.users`. Índice único parcial `(user_id) where ended_at is null`; índices `(project_id) where ended_at is null` y `(user_id, ended_at)`. RLS: `select` con `user_id = auth.uid() or public.is_supervisor() or public.leads_project(project_id)`; sin políticas de escritura y `revoke insert, update, delete ... from authenticated, anon`.
  - Tabla `public.region_leaders`: `user_id uuid references auth.users on delete cascade`, `region public.region`, `assigned_by uuid not null`, `assigned_at timestamptz not null default now()`, `primary key (user_id, region)`. RLS: `select` propio o `is_supervisor()`; escritura solo por función.
  - Migración de datos, en la misma migración: quien tiene **una** fila en `project_members` recibe una asignación activa (`assigned_by` nulo, `assigned_at = created_at`); quien tiene **varias** recibe todas como terminadas (`ended_at = now()`). `project_members` no se borra aquí.
  - Funciones de quién pregunta (todas `stable`, `search_path = ''`):
    - `public.is_supervisor()` reemplazada: `jwt_role() in ('admin', 'coordinador', 'calidad')` — leer todas las obras.
    - `public.is_project_member(uuid)` reemplazada: asignación activa de `auth.uid()` en ese proyecto.
    - `public.can_report_in(p_project_id uuid) returns boolean`: asignación activa, o terminada hace menos de 15 días (`ended_at > public.report_clock() - interval '15 days'`).
    - `public.leads_region(p_region public.region) returns boolean`: `jwt_role() = 'lider_regional'` y fila en `region_leaders`.
    - `public.leads_project(p_project_id uuid) returns boolean`: `security definer` (lee `projects.region` sin pasar por su propia política), con `revoke`/`grant`.
  - Políticas recreadas:
    - `projects_select`: `is_supervisor() or can_report_in(id) or leads_region(region)`.
    - `reports_select`: `is_supervisor() or author_id = auth.uid() or is_project_member(project_id) or leads_project(project_id)`.
    - `reports_insert`: `author_id = auth.uid() and can_report_in(project_id)`.
    - `blockers_select` como `reports_select` (sin autor); `blockers_insert` y `blockers_update` con `can_report_in`.
    - `storage.objects` del bucket `report-media`: `select` con `is_supervisor() or can_report_in(carpeta) or leads_project(carpeta)`; `insert` con `can_report_in(carpeta)`.
  - RPC, todas `security definer`:
    - `public.assign_project(p_user_id uuid, p_project_id uuid) returns void`: solo `is_admin()` (`42501` si no). Termina la asignación activa de esa persona (`ended_at = now()`, `ended_by = auth.uid()`) e inserta la nueva con `assigned_by = auth.uid()` y el nombre de `raw_app_meta_data ->> 'name'`. `p_project_id` nulo: solo termina. Misma obra que la activa: no hace nada. Solo personas con rol `residente`, `lider_regional` o `admin` (`22023` si no).
    - `public.choose_my_project(p_project_id uuid) returns void`: quien llama tiene rol `residente`, **no** tiene asignación activa y el proyecto está `active`; si no, `42501` con `Tu obra ya está asignada. Pide el cambio a un administrador.` Inserta con `assigned_by = auth.uid()`.
    - `public.choosable_projects() returns table (id uuid, code text, name text)`: proyectos `active`, por código; solo para quien podría llamar a `choose_my_project` (a los demás, cero filas). La Task 3 le agrega el filtro de «en construcción».
    - `public.assignable_people(p_limit integer, p_offset integer) returns table (user_id uuid, name text, role text, project_id uuid, project_code text, project_name text, assigned_at timestamptz, assigned_by_name text)`: solo admin; personas con rol `residente` o `lider_regional`, primero quienes no tienen obra; `p_limit` entre 1 y 200.
    - `public.set_region_leader(p_user_id uuid, p_regions public.region[]) returns void`: solo admin; la persona debe tener rol `lider_regional`; reemplaza sus filas.
    - La regional de una obra se cambia con un `update` normal de `projects` (ya lo permite `projects_update` solo a admin).
- Produces (API; cada handler con su permiso):
  - `GET /api/my-project/options` → `ProjectOption[]` (`reports:create`).
  - `PUT /api/my-project` body `{ projectId: guid }` → 204 (`reports:create`).
  - `GET /api/assignments/people?page=` → `{ items: AssignablePerson[]; hasMore: boolean }` (`assignments:manage`).
  - `PUT /api/assignments/people/[id]` body `{ projectId: guid | null }` → 204.
  - `GET /api/assignments/projects?page=` → `{ items: ManagedProject[]; hasMore: boolean }` con `{ id, code, name, region, assignees: string[] }`.
  - `PUT /api/assignments/projects/[id]` body `{ region: Region | null }` → 204.
  - `PUT /api/assignments/leaders/[id]` body `{ regions: Region[] }` → 204.
- Produces (pantallas), textos exactos:
  - `ProjectGate.vue` (pantalla 9 de la maqueta): «¿Cuál es tu obra?», «Solo te lo preguntamos esta vez.», buscador, filas `código · nombre`, botón lleno «ESTA ES MI OBRA» (deshabilitado hasta elegir). Sin señal: «Necesitas señal para elegir tu obra.» Si el servidor la rechaza, su mensaje.
  - `index.vue`: decide con `homeFor`. La obra es `projects[0]`; desaparecen «Cambiar», el GPS como criterio, `lastProjectId`, `chosenProject`, `held.projectId` y el `p` del recordatorio. El selector Inicio ⇆ Cierre sigue hasta la Task 6.
  - `/asignaciones`: tres pestañas, «Residentes» (persona, obra actual, quién y cuándo la asignó, selector de obra y «Guardar»), «Obras» (primero las que no tienen regional; selector de regional) y «Líderes regionales» (regionales por persona). Cambiar una obra ya asignada pide confirmar: «¿Cambiar la obra de {nombre}? Lo que tenga sin enviar de la obra anterior se sigue enviando.»

- [ ] **Step 1: Pruebas de acceso.** Agrega a la preparación dos usuarios: `fabio` (`lider_regional`, lidera `sabana_costa`) y `gina` (`calidad`); pon Magangué en `sabana_costa` y deja Girón sin regional. Cambia la preparación y el bloque 13 a `project_assignments` / `assign_project`. La preparación sigue llenando también `project_members`: las funciones viejas que aún la leen (tablero, ranking, recordatorios, audiencia de avisos) conservan sus bloques en verde hasta que su tarea las reemplace.
  - `46. one person, one project: assigning again ends the previous one and keeps who and when`: Darío asigna a Ana a Girón → una sola fila activa; la de Magangué queda con `ended_at` y `ended_by = darío`; la nueva tiene `assigned_by = darío`. Carla, Gina y Fabio reciben `42501` al asignar. Un `insert` directo de Darío en la tabla falla.
  - `47. a reassigned resident still delivers what was recorded for the previous project`: tras el bloque 46, Ana guarda con `submit_report` un reporte de Magangué, inserta su archivo en la carpeta de Magangué, lo lee y lo marca publicado. Con `klima.test_now` 16 días después, un reporte nuevo de Magangué falla con `42501`.
  - `48. a regional leader reads her region and nothing else`: Fabio ve Magangué, sus reportes y sus bloqueos; ve 0 filas de Girón; no puede insertar un reporte en Magangué sin asignación.
  - `49. a regional leader with a project reports in it`: Darío asigna a Fabio a Girón → `submit_report` de Fabio en Girón entra.
  - `50. quality reads everything and assigns nothing`: Gina ve los dos proyectos y sus reportes; `assign_project`, `set_region_leader` y un `update` de `projects.region` fallan o no cambian filas.
  - `51. a resident chooses a project once`: un residente nuevo sin obra ve `choosable_projects()`, elige, y una segunda elección falla con `42501`; Carla obtiene cero filas de `choosable_projects()`; `anon` no puede ejecutar ninguna.
- [ ] **Step 2: Corre** `./scripts/test-db.sh` (falla), escribe la migración, corre hasta pasar. Los bloques 1–40 deben seguir pasando con la preparación nueva.
- [ ] **Step 3: Pruebas puras**
  - `home.test.ts`: residente con obra → `REPORT`; residente sin obra → `CHOOSE_PROJECT`; líder sin obra → `BOARD`; líder con obra → `REPORT`; calidad → `BOARD`; rol sin permisos → `NOTHING`.
  - `search.test.ts`: `'maga'` encuentra «Magangué Occidente»; `'0054'` lo encuentra por código; `''` devuelve todo.
  - `permissions.test.ts`: `lider_regional` tiene `reports:create` y `board:read` y no `assignments:manage` ni `usage:read`; `calidad` no tiene `reports:create` ni `assignments:manage`; un rol desconocido no tiene nada.
- [ ] **Step 4: Pruebas de endpoints** (`assignments.test.ts`): cada handler valida el cuerpo (`projectId` que no es guid → 400; `region` desconocida → 400) y llama al repositorio con el id de la ruta; `endpoints.guard.test.ts` cubre el 403.
- [ ] **Step 5: Implementa** repositorio, service, composable y pantallas. Borra lo listado en _Delete_ y comprueba con una búsqueda que no queda ninguna referencia.
- [ ] **Step 6: Corre** `bun run lint && bun run typecheck && bun run test && ./scripts/test-db.sh`.
- [ ] **Step 7: Commit** (si está autorizado): `feat: roles, regionales y una obra por persona con historia`.

---

### Task 3: Solarverso una vez al día, en la base

**Files:**

- Create: `supabase/migrations/20261130060000_solarverso_sync.sql`
- Modify: `supabase/tests/access.sql` (bloques 52–53)
- Create: `server/utils/sync-solarverso.ts`, `server/utils/sync-solarverso.test.ts`
- Create: `server/routes/cron/solarverso.get.ts`; Create: `server/utils/cron-auth.ts` (saca `isScheduler` de `reminders/[moment].get.ts`, que pasa a importarlo: segundo consumidor)
- Modify: `server/routes/cron/cron.guard.test.ts`, `server/api/projects/sync.post.ts`, `server/api/schedule.get.ts`, `server/utils/reports-repository.ts`, `server/utils/solarverso.ts` (se quita la caché de proyectos en memoria)
- Modify: `app/features/schedule/types.ts`, `app/pages/cronograma.vue`, `vercel.json`, `docs/adr/0002-recordatorios-robot.md`

**Interfaces:**

- Consumes: `listSolarversoProjects`, `isSolarversoConfigured`, `isSiteWork`, `botSession` / `endBotSession`.
- Produces (base):
  - `projects.solarverso_snapshot jsonb` (nulo, `check (jsonb_typeof(...) = 'object')`): el `SolarversoProject` ya reducido por el parser (hito actual, suministros, estado, avance; nunca cédulas ni correos). `projects.solarverso_synced_at timestamptz`. `projects.under_construction boolean not null default true`.
  - `public.apply_solarverso_sync(p_projects jsonb) returns table (updated integer, added integer)`, `security definer`: solo `is_admin()` o `is_reminder_bot()` (`42501`). Máximo 2.000 elementos (`22023`). Cada elemento: `solarversoId`, `code`, `name`, `discordThreadId`, `site` (`{ latitude, longitude }` o nulo), `underConstruction`, `snapshot`. Empareja en este orden: `solarverso_id`, luego `discord_thread_id`, luego `code`. Al emparejar actualiza `solarverso_id`, sitio, `under_construction`, `solarverso_snapshot` y `solarverso_synced_at`; **no** cambia `name`, `code`, `discord_thread_id` ni `active`. Sin pareja y con `underConstruction` → inserta (`on conflict (code) do nothing`). Nunca borra ni desactiva.
  - `public.choosable_projects()` reemplazada: además `under_construction`.
- Produces (servidor):
  - `syncSolarverso(event: H3Event, token?: string): Promise<{ updated: number; added: number }>`: lee Solarverso, arma el lote y llama a la función; con `token` usa esa sesión (la del robot).
  - `GET /cron/solarverso`: `Authorization: Bearer <CRON_SECRET>` (401 si no), sesión del robot, `syncSolarverso`, cierre de la sesión en `finally`. Si Solarverso falla: `logger.error`, responde 502 y la base queda como estaba.
  - `POST /api/projects/sync` (`projects:manage`) llama a `syncSolarverso` con la sesión del administrador.
  - `GET /api/schedule` arma su comparación desde `solarverso_snapshot`; no llama a Solarverso. `ScheduleOverview` cambia `solarversoAvailable: boolean` por `syncedAt: string | null`.
  - `vercel.json`: `{ "path": "/cron/solarverso", "schedule": "0 9 * * *" }` (4:00 a. m. de Bogotá).
- Produces (`cronograma.vue`): «Datos de Solarverso de {fecha y hora}» o «Aún no se ha leído Solarverso.»

- [ ] **Step 1: Pruebas de acceso**
  - `52. only an admin or the robot brings Solarverso in, and it never removes anything`: el robot aplica un lote con Magangué (por hilo), un proyecto nuevo en construcción y uno nuevo que no lo está → `updated = 1`, `added = 1`; Magangué conserva nombre y `active`; un proyecto que el lote no nombra sigue igual. Ana, Carla y Fabio reciben `42501`.
  - `53. a project that left construction is no longer offered`: tras un lote con `underConstruction: false`, `choosable_projects()` no lo trae, y quien ya lo tiene asignado sigue reportando en él.
- [ ] **Step 2: Pruebas del caso de uso** (`sync-solarverso.test.ts`)
  - `sends what the parser kept and nothing personal`: el lote no contiene llaves fuera de las de _Interfaces_.
  - `leaves the database alone when Solarverso does not answer`: `listSolarversoProjects` lanza → no se llama a la función y el error sube.
  - `cron.guard.test.ts`: `/cron/solarverso` sin secreto → 401.
- [ ] **Step 3: Implementa.** Comprueba con una búsqueda que ningún handler de `server/api/` salvo `projects/sync.post.ts` importa `solarverso.ts`.
- [ ] **Step 4: Corre** las cuatro comprobaciones.
- [ ] **Step 5: Commit** (si está autorizado): `feat: Solarverso se copia una vez al día a la base`.

---

### Task 4: Tres momentos y sello de ubicación (base y servidor)

Se separa de la Task 5 porque es la mitad que se revisa contra SQL: el servidor pasa a decidir día, momento y sello. La pantalla no cambia aquí.

**Files:**

- Create: `supabase/migrations/20261130070000_report_moments.sql`
- Modify: `supabase/tests/access.sql` (bloque 18 cambia; bloques 41–45)
- Create: `app/features/reports/moments.ts`, `app/features/reports/moments.test.ts`
- Modify: `app/features/reports/types.ts`, `app/features/reports/schemas.ts`, `app/features/reports/schemas.test.ts`, `app/features/reports/labels.ts`
- Modify: `server/api/reports/index.post.ts`, `server/utils/reports-repository.ts`, `app/features/reports/services/outbox-gateway.ts` y su prueba

**Interfaces:**

- Produces (TypeScript):
  - `enum ReportMoment { MORNING = 'manana', MIDDAY = 'mediodia', AFTERNOON = 'tarde' }` y `enum SiteStatus { ON_SITE = 'en_obra', OFF_SITE = 'fuera_de_obra', UNKNOWN = 'sin_ubicacion' }` en `types.ts`.
  - `REPORT_MOMENT_LABELS: Record<ReportMoment, string>` = «Mañana», «Mediodía», «Tarde»; `SITE_STATUS_LABELS` = «En obra», «Fuera de obra», «Sin ubicación».
  - `moments.ts`: `MIDDAY_FROM_HOUR`, `AFTERNOON_FROM_HOUR`, `CLOCK_SKEW_TOLERANCE_MS`; `momentOf(capturedAt: string | Date): ReportMoment` (hora de `APP_TIME_ZONE`); `correctedCapturedAt(capturedAt: string, clientNow: string | null, serverNow: Date): string` — con `clientNow` nulo o un desfase menor que la tolerancia devuelve `capturedAt`; si no, lo desplaza por `serverNow − clientNow`.
  - `ReportSubmissionSchema`: `kind` pasa a opcional (la pantalla actual y la app vieja lo siguen mandando; el servidor lo ignora). `ReportSubmissionRequestSchema = ReportSubmissionSchema.extend({ clientNow: z.iso.datetime({ offset: true }).optional() })`.
  - `outbox-gateway.submit` agrega `clientNow` al enviar (no se guarda en la entrada: es la hora del envío).
  - `POST /api/reports`: valida con `ReportSubmissionRequestSchema`, corrige `capturedAt` con `correctedCapturedAt` y guarda. `saveReport(event, submission, clientCapturedAt)`.
- Produces (base):
  - `create type public.report_moment as enum ('manana', 'mediodia', 'tarde')`; `create type public.site_status as enum ('en_obra', 'fuera_de_obra', 'sin_ubicacion')`.
  - `reports.moment public.report_moment not null` (se llena antes de poner `not null`: `inicio → manana`, `mediodia → mediodia`, `cierre → tarde`).
  - `reports.site_status public.site_status not null default 'sin_ubicacion'` y `reports.site_distance_m integer` (≥ 0); los reportes existentes se sellan con `site_status_of` contra el sitio actual de su proyecto.
  - `reports.client_captured_at timestamptz`: la hora que dijo el teléfono, cuando difiere de la guardada.
  - Índice `reports_project_date_moment_idx (project_id, report_date, moment)` y `reports_author_date_idx (author_id, report_date)`.
  - `public.moment_of(p_at timestamptz) returns public.report_moment` (`stable`): hora en `America/Bogota`; `< 11` mañana, `< 15` mediodía, si no tarde.
  - `public.site_status_of(p_lat double precision, p_lon double precision, p_accuracy_m real, p_site_lat double precision, p_site_lon double precision) returns table (status public.site_status, distance_m integer)` (`immutable`): sin punto, sin sitio o con precisión mayor que 2.000 → `sin_ubicacion` y distancia nula; si no, haversine con radio 6.371.000 m y `en_obra` cuando la distancia ≤ `greatest(500, precisión)`.
  - `public.submit_report(payload jsonb)` reemplazada (misma firma). Cambios, y solo estos:
    - Un `capturedAt` posterior a `report_clock() + 10 min` se guarda como `report_clock()` (ya no se rechaza); el original va a `client_captured_at`. Si `payload ->> 'clientCapturedAt'` viene, también se guarda ahí.
    - `report_date` es siempre `(captured_at at time zone 'America/Bogota')::date`; `payload.reportDate` se ignora y deja de existir el error de fecha distinta.
    - `moment = moment_of(captured_at)`; `kind` se sigue llenando con el equivalente viejo del momento (lo leen las funciones que se borran en la Task 10); `payload.kind` se ignora.
    - `site_status` y `site_distance_m` salen de `site_status_of` con la ubicación del reporte y el sitio del proyecto en ese instante.
    - Sigue rechazando lo de más de 15 días y devolviendo el id sin tocar nada si el reporte ya existe.
  - Nadie puede escribir `moment`, `site_status` ni `report_date` de otra forma: `reports` no tiene `update` y el `insert` directo se revoca (`revoke insert on public.reports from authenticated`); `submit_report` pasa a `security definer` y conserva dentro la comprobación de `reports_insert` (`can_report_in(project_id)`, autor de la sesión).

- [ ] **Step 1: Pruebas de acceso**
  - Bloque 18, reescrito: el nombre del autor sigue saliendo de la sesión; una fecha que no coincide ya no falla y se guarda la del servidor; más de 15 días sigue fallando.
  - `41. the database, not the phone, names the moment`: tres reportes de Ana con `capturedAt` a las 10:59, 11:00 y 15:00 de Bogotá → `manana`, `mediodia`, `tarde`; dos más a las 9:00 y 9:30 → cinco filas, tres de ellas `manana` (varios por momento).
  - `42. without a position the report is stamped sin_ubicacion`: sin `location` → `sin_ubicacion`, distancia nula, reporte guardado. A ~400 m con precisión 10 → `en_obra`; a ~800 m con precisión 10 → `fuera_de_obra` y distancia entre 700 y 900; a ~800 m con precisión 900 → `en_obra`; con precisión 5.000 → `sin_ubicacion`; proyecto sin sitio → `sin_ubicacion`.
  - `43. a report recorded at 10:58 and sent at 11:03 is a morning report`: `klima.test_now` a las 11:03 de Bogotá, `capturedAt` a las 10:58 → `moment = 'manana'`.
  - `44. the cached old app still gets its report in`: carga con `kind: 'cierre'`, `reportDate` y sin `clientCapturedAt`, capturada a las 8:00 → guardada con `moment = 'manana'`; lo mismo con `kind: 'inicio'` a las 16:00 → `tarde`.
  - `45. a capture from the future is saved at the server's time, never refused`: `capturedAt` 3 horas adelante → `captured_at = report_clock()`, `client_captured_at` con el original, `report_date` de hoy.
  - En el mismo bloque 45: un `insert into reports` directo de Ana falla; un residente sin asignación recibe `42501` de `submit_report`.
- [ ] **Step 2: Corre** `./scripts/test-db.sh` (falla), escribe la migración, corre hasta pasar.
- [ ] **Step 3: Pruebas puras**
  - `moments.test.ts`:
    - `takes the moment from the first capture, not from when it was sent`: `momentOf('2026-11-30T15:58:00Z')` → `MORNING`; `'…T16:00:00Z'` → `MIDDAY`; `'…T19:59:00Z'` → `MIDDAY`; `'…T20:00:00Z'` → `AFTERNOON`; `'…T07:00:00Z'` (2:00 a. m.) → `MORNING`.
    - `shifts the capture by the phone's clock error`: teléfono 3 h atrás (captura 09:05, `clientNow` 09:10, servidor 12:10) → 12:05; teléfono 2 h adelante → 2 h menos; desfase de 90 s → sin cambio; `clientNow` nulo → sin cambio.
  - `schemas.test.ts`: `accepts the payload of the cached old app` (con `kind` y sin `clientNow`); `accepts a report with no kind`; rechaza `clientNow` que no es fecha.
  - `outbox-gateway.test.ts`: `stamps the phone's clock when it sends`: el cuerpo lleva `clientNow` y la entrada guardada no.
- [ ] **Step 4: Implementa.** Corre las cuatro comprobaciones.
- [ ] **Step 5: Commit** (si está autorizado): `feat(db): momento, día y sello de ubicación los decide el servidor`.

---

### Task 5: Cuatro renglones y una revisión que solo marca

**Files:**

- Create: `supabase/migrations/20261130080000_four_points.sql`
- Modify: `supabase/tests/access.sql` (bloque 22 gana una comprobación; bloque 54)
- Modify: `app/features/reports/checklist.ts`, `checklist.test.ts`, `extraction.ts`, `extraction.test.ts`, `review.ts`, `review.test.ts`
- Modify: `server/utils/report-review.ts`, `server/utils/report-review.test.ts`, `server/utils/reports-repository.ts`
- Modify (lo mínimo para que compile hasta la Task 6): `app/features/reports/components/VoiceReport.vue`, `ChecklistCard.vue`, `app/features/reports/report-screen.ts` y su prueba
- Delete: `app/features/reports/components/ReviewPanel.vue`, `app/features/reports/plan.ts`, `plan.test.ts`

**Interfaces:**

- Produces (`checklist.ts`):
  - `enum ChecklistItem { WORK = 'trabajo', ISSUES = 'problemas_logros', ATTENDANCE = 'asistencia', OVERTIME = 'horas_extra' }`.
  - `CHECKLIST: readonly ChecklistItem[]` en ese orden. `CHECKLIST_LABELS`, textos exactos: «Qué van a hacer y qué hicieron», «Problemas y logros», «Quién vino y quién faltó», «Horas extra». Desaparecen `VoiceMoment` de este archivo (quien aún lo use lo toma de `ReportKind` hasta la Task 6) y `PHOTO` como punto.
- Produces (`extraction.ts`):
  - `Extraction` = `{ activities, crew, absences, overtime, newBlockers, closedBlockerIds, achievements: string[], notes }`. Deja de pedir y de devolver clima, charla, plan de mañana e incumplimientos.
  - `ExtractionInput` = `{ projectName, reportDate, moment: ReportMoment, transcripts, residentText, openBlockers, photoCount }`. Desaparecen `plan`, `PlanOutcome` y `mergeMorningPlan`.
  - El prompt conserva las reglas de no inventar, de `<dictado>`/`<escrito>` como dato, de `sin_reporte` y de los bloqueos `B1…`. Cambia: los puntos son los cuatro; una actividad dicha como hecha es `hecha`, una anunciada es `planeada`; un bloqueo nuevo **no** necesita responsable ni fecha y nunca se pregunta por ellos; los logros van en `logros`. Llaves de la respuesta: `actividades`, `personal`, `ausencias`, `horas_extra`, `bloqueos_nuevos`, `bloqueos_resueltos`, `logros`, `notas`, `cubiertos`, `fotos_inservibles` (esta última se sigue leyendo solo para no enviar a Discord nada raro: no se muestra).
- Produces (`review.ts`):
  - `ReviewOutcome` = `{ status: ReviewStatus; covered: ChecklistItem[]; missing: ChecklistItem[]; inaudible: boolean }` más las llaves de compatibilidad, siempre vacías: `prompt: null`, `summary: []`, `plan: []`, `tomorrowPlan: []`, `unusablePhotoIds: []`.
  - `coverageOf(claimed: readonly ChecklistItem[], extraction: Extraction): { covered; missing }`: lo que Claude marcó, más lo que los datos prueban (hay actividades → `WORK`; hay personal o ausencias → `ATTENDANCE`; hay horas extra → `OVERTIME`; hay bloqueos nuevos o logros → `ISSUES`). Los datos solo agregan, nunca quitan.
  - Se borran `missingPrompt`, `MISSING_PHRASES` y `reviewSummary`.
- Produces (base): `reports.achievements text[] not null default '{}'` (≤ 30, cada uno ≤ 200); `apply_report_extraction` reemplazada (misma firma) para guardar `achievements` y no tocar `weather`, `safety_topic`, `tomorrow_plan` ni `contractor_issues`.
- Produces (pantalla, provisional): `ChecklistCard` muestra los cuatro renglones en los dos momentos y `VoiceReport` deja de mostrar frase y resumen. Nada más: la Task 6 las reemplaza.

- [ ] **Step 1: Pruebas de acceso**
  - `54. an extraction keeps achievements and leaves what it no longer reads alone`: un reporte viejo con `weather` y `tomorrow_plan` conserva los dos tras una extracción nueva; `achievements` queda con 2 elementos; 31 logros violan el `check`.
- [ ] **Step 2: Pruebas puras**
  - `checklist.test.ts`: `the same four points, whatever the hour` (longitud 4, sin foto, etiquetas exactas).
  - `extraction.test.ts`: `a blocker with no owner or date is kept as said`; `"nadie faltó" covers attendance with an empty list`; `"no hubo horas extra" covers overtime`; `an achievement is not a blocker`; respuesta malformada → `null`; `sin_reporte` → no oído; un `cubiertos` con un valor viejo (`'manana'`) se descarta.
  - `review.test.ts`: `marks each point said or missing, and says nothing else` (sin texto en la respuesta); `data proves a point Claude did not claim`; `an inaudible recording misses all four`; `keeps the keys the cached old app reads` (las cinco llaves, vacías); revisión no disponible → `covered` y `missing` vacíos.
  - `report-review.test.ts`: se quitan los casos del plan de la mañana; se conserva todo lo de ruido, fallos de Groq y reintentos.
- [ ] **Step 3: Implementa.** Corre las cuatro comprobaciones.
- [ ] **Step 4: Commit** (si está autorizado): `feat: cuatro renglones fijos y revisión que solo marca`.

---

### Task 6: La pantalla del residente

Aquí va también «la bandeja sin inicio/cierre»: esas suposiciones viven en el estado de la pantalla (`prefill.ts`, `useVoiceReport`, `index.vue`), no en `outbox.ts`, y no se pueden quitar sin reemplazarla.

**Files:**

- Create: `app/features/reports/today.ts`, `today.test.ts`
- Create: `app/features/reports/components/ReportScreen.vue`, `PointsList.vue`, `TodayList.vue`, `FieldMenu.vue`
- Create: `app/layouts/field.vue`, `app/pages/oficina.vue`
- Modify: `app/pages/index.vue`, `app/composables/useVoiceReport.ts`, `app/composables/useOutbox.ts`, `app/features/reports/outbox.ts` y su prueba (`SkippedNotice`), `app/features/reports/report-screen.ts` y su prueba, `app/features/reports/labels.ts`
- Modify: `app/features/reports/components/RecordButton.vue`, `PhotoButton.vue`, `OutboxStatus.vue`, `MicrophoneHelp.vue`
- Modify: `app/features/usage/events.ts` y su prueba (la propiedad `moment` usa `ReportMoment`), `app/config/permissions.ts`, `app/features/reports/schemas.ts` (`kind` sale del todo)
- Delete: `app/features/reports/prefill.ts`, `prefill.test.ts`, `components/VoiceReport.vue`, `ChecklistCard.vue`, `ReportSent.vue`, `CaptureList.vue`, `ReminderOptIn.vue`, `OfflineReadiness.vue` (su aviso pasa al menú solo si aún no está listo), `app/features/notices/components/NoticeBanner.vue` (lo reemplaza `/oficina`)

**Interfaces:**

- Consumes: `momentOf`, `REPORT_MOMENT_LABELS`, `CHECKLIST`, `ReviewOutcome` (Tasks 4–5); `useMyProject` / `homeFor` (Task 2); `isReadyToPublish`, `hasSomethingSaid`, `isWaiting` (`outbox.ts`).
- Produces (`today.ts`, puro):
  - `entryInProgress(entries: readonly OutboxEntry[], projectId: string, now: Date): OutboxEntry | undefined`: la entrada con `capturing === true`, no rechazada, de ese proyecto, que **aún no** está lista para publicar (`!isReadyToPublish`). Sin filtro por momento ni por día.
  - `sentToday(entries, projectId, today: string): TodayReport[]`, con `TodayReport = { id: string; capturedAt: string; moment: ReportMoment; waiting: boolean }`: reportes terminados de hoy, del más viejo al más nuevo.
  - `momentsCovered(reports: readonly TodayReport[]): ReportMoment[]`.
  - `whenLine(now: Date, reports: readonly TodayReport[]): string`.
- Produces (`report-screen.ts`): se conservan `leaveBlockReason`, `allowsLeaving`, `captureFailureOf`, `microphoneHelpOf`, `reportDayFor`. Se reescriben `primaryAction` (`RECORD`, `RECORD_MISSING`, `SEND`; desaparecen `TAKE_PHOTO` y `AWAIT_REVIEW`) y `pointState`. Nueva `audioHint(state): string` y `listTitle(review): string`. Se borran `nextStepLine`, `noticeBelowReport`, `fitsSticky`, `reviewScrollTarget`, `collapsesChecklist`, `doneCardText` y sus constantes.
- Produces (`useVoiceReport(project, ownerId)`): mismas acciones (`addAudio`, `addPhoto`, `saveText`, `send`) y las mismas protecciones (`inTurn`, `closed`, `isSending`). Ya no recibe `moment` ni `day`; `newSubmission` no lleva `kind`.
- Produces (`outbox.ts`): `SkippedNotice` cambia `kind` por `capturedAt`; el texto usa el momento («de la mañana del 30 de noviembre»).
- Produces (rutas): `AUTH_ROUTE_PERMISSIONS['/oficina'] = 'notices:read'`.
- **La pantalla** (`ReportScreen.vue` en `layouts/field.vue`, sin barra lateral; 360 × 800 sin scroll). Nada cambia de sitio entre estados: arriba la obra y ☰; la línea de cuándo; los cuatro renglones; un renglón de estado de alto fijo; AUDIO al centro; debajo «Guardado…»; FOTO y ENVIAR abajo. Textos exactos:
  - Obra: `{código} · {nombre}` («0054 · Magangué Occidente»), en una línea que parte palabras si no cabe.
  - Cuándo: sin reportes hoy, «Lunes 30 de noviembre · reporte de la mañana» / «… del mediodía» / «… de la tarde»; con reportes, «Hoy llevas 2 reportes · último 10:15 a. m.» (singular: «Hoy llevas 1 reporte · …»).
  - Título de la lista: «Cuenta en el audio:»; tras la revisión, «Completo:», «Te faltó una cosa:» o «Te faltaron {n} cosas:». Cada renglón: círculo (pendiente), ✓ atenuado (dicho) o resaltado en ámbar con borde (faltante), en su mismo sitio.
  - Estado: «Revisando el audio…»; «No te escuché bien. Acércate el teléfono y repítelo.»; «No se grabó. Toca AUDIO y habla.»; «El micrófono está bloqueado. Toca el candado de arriba y permítelo.»; vacío en los demás casos.
  - AUDIO: «AUDIO» con «Toca y habla»; grabando, el tiempo y «Toca para terminar»; con algo guardado, «Grabar otro»; con faltantes, «Di lo que falta» (botón lleno); tras enviar, «Nuevo reporte».
  - Bajo AUDIO: «Guardado: 1 audio (0:42)» / «Guardado: 2 audios».
  - «FOTO» (con «✓ 1» al tomarla). «ENVIAR» (lleno solo cuando hay algo dicho y no falta nada); con faltantes, «ENVIAR ASÍ» (sin relleno). ENVIAR nunca se deshabilita por la revisión, la señal ni la ubicación: solo si no se ha dicho ni escrito nada.
  - Sin señal, una sola franja: «Sin señal. Se guarda y se envía solo.» Tras ENVIAR sin señal: «Guardado. Se envía solo cuando haya señal.»
  - Tras ENVIAR (misma pantalla): «Enviado» / «a 0054 · Magangué Occidente»; «Reportes de hoy» con una fila por reporte: «6:52 a. m. · mañana», y «recién enviado» en la última. Al volver a abrir con reportes de hoy se ve esa lista; al tocar AUDIO vuelven los renglones.
  - Menú ☰ (hoja desde abajo, filas ≥ 60 px; punto ámbar en ☰ si hay un aviso sin leer): «Escribir en vez de grabar», «Avisos de la oficina» («1 nuevo»), «Recordarme el reporte», «Ranking de la semana», «Instalar la app» (solo si aplica), «Cerrar sesión» (con el nombre). Con `board:read`: «Tablero»; con `notices:send`: «Enviar avisos».
  - `/oficina`: «Avisos de la oficina», la lista que hoy muestra `NoticeBanner`, con «Entendido» en cada uno, y su copia sin señal.
  - Nada en la pantalla, el menú o los errores menciona ubicación, GPS ni «en obra».

- [ ] **Step 1: Pruebas puras**
  - `today.test.ts`:
    - `a report started at 10:58 is still the one in progress at 11:03`.
    - `a report left half-way on the previous project is sent, never continued`: con otro `projectId` no hay entrada en curso, y esa entrada es `isReadyToPublish` a los 30 minutos.
    - `a report abandoned for half an hour is not picked up again`: la siguiente captura abre uno nuevo.
    - `lists today's finished reports with their moment, oldest first`; `several reports in one moment are all listed`; uno rechazado no aparece; uno en espera aparece con `waiting: true`.
    - `whenLine`: los tres momentos, singular y plural.
  - `report-screen.test.ts`:
    - `sending never waits for a position`: `primaryAction` y la condición de ENVIAR no reciben ubicación; con algo dicho y sin revisión → `SEND` disponible.
    - `the filled button is AUDIO until something is said, then what is missing, then ENVIAR`.
    - `listTitle`: 0, 1 y 3 faltantes; `audioHint` para cada estado.
  - `outbox.test.ts`: `a skipped file is named by its moment and day`.
  - `events.test.ts`: `report_sent` acepta `moment: 'tarde'` y rechaza un valor desconocido.
- [ ] **Step 2: Implementa** la pantalla sobre las primitivas de `ui/` (`Sheet`, `Button`) y `RecordButton` / `PhotoButton` existentes. Conserva tal cual el audio retenido (`keepAudio` y `unsaved` de `VoiceReport.vue` pasan a `ReportScreen.vue`), `useReportGuard` y `reportDayFor`.
- [ ] **Step 3: Borra** lo listado y comprueba con una búsqueda que no quedan `ReportKind.START`, `ReportKind.END` ni `VoiceMoment` en `app/pages/index.vue`, `useVoiceReport.ts` ni `features/reports/components/`.
- [ ] **Step 4: Corre** `bun run lint && bun run typecheck && bun run test`.
- [ ] **Step 5: Prueba a mano** con `scripts/local-stack` en Chrome móvil 360 × 800, comparando con la maqueta: grabar, faltante, completo, enviar, segundo reporte, sin señal (modo avión), micrófono negado, ubicación negada (el reporte sale y nada lo menciona), doble toque en ENVIAR (un solo reporte). Anota el resultado de cada caso en la entrega.
- [ ] **Step 6: Commit** (si está autorizado): `feat: el reporte en una sola pantalla`.

---

### Task 7: Discord por obra y día, y tablero por momentos

**Files:**

- Create: `supabase/migrations/20261130090000_day_message_board.sql`
- Modify: `supabase/tests/access.sql` (bloques 55–57)
- Modify: `app/features/reports/discord-message.ts`, `discord-message.test.ts`, `server/utils/discord.ts`, `discord.test.ts`, `server/utils/publish-report.ts`, `publish-report.test.ts`, `server/utils/reports-repository.ts`
- Create: `app/features/reports/board.ts`, `board.test.ts`
- Modify: `server/api/board.get.ts`, `app/pages/tablero.vue`, `app/features/reports/types.ts` (`BoardRow`), `scripts/local-stack` (el Discord simulado acepta editar un mensaje)
- Delete: `app/features/reports/digest.ts`, `digest.test.ts`, `server/utils/day-digest.ts`; de `location.ts`: `firstOnSite`, `onSiteByProject`, `siteCheck`, `distanceM` y sus pruebas si no les queda consumidor; de `reports-repository.ts`: `loadDayPings`, `listProjectSites`, `listProjectMembers` si no les queda consumidor

**Interfaces:**

- Produces (base):
  - Tabla `public.project_day_messages`: `project_id uuid references public.projects`, `report_date date`, `discord_message_id text not null check (discord_message_id ~ '^[0-9]+$')`, `updated_at timestamptz not null default now()`, `primary key (project_id, report_date)`. RLS: `select` con la misma regla de `reports_select` (sin autor); escritura solo por función.
  - `public.record_day_message(p_report_id uuid, p_message_id text, p_replace boolean) returns text`, `security definer`: quien llama es el autor del reporte; toma proyecto y día **del reporte**; inserta `on conflict do nothing` (o reemplaza si `p_replace`) y devuelve el id que quedó guardado.
  - `public.project_day_board(p_date date) returns table (project_id uuid, code text, name text, region public.region, assignees text[], moment public.report_moment, reports integer, last_at timestamptz, last_by text, last_site_status public.site_status, open_blockers text[])`: con los permisos de quien llama (RLS decide qué obras ve: todas, las de su regional o la suya). Una fila por obra activa y momento que tenga reportes, y una fila con `moment` nulo por obra sin ninguno; `open_blockers` con las descripciones de hasta 3 bloqueos abiertos, los más viejos primero.
- Produces (`discord.ts`): `editMessage(event: H3Event, threadId: string, messageId: string, content: string): Promise<DiscordEdit>` con `enum DiscordEdit { EDITED = 'edited', GONE = 'gone' }` (404 → `GONE`; lo demás, `SERVER_ERROR` como `postToThread`).
- Produces (`discord-message.ts`, puro): `formatDayMessage(day: DayMessage): string` y `fitDayMessage` interno, ≤ `DISCORD_CONTENT_LIMIT`. Formato exacto:

  ```
  **0054 · Magangué Occidente** — lunes 30 de noviembre

  **Mañana** · Alvaro Pérez · 6:52 a. m. · 📍 En obra
  **Qué van a hacer y qué hicieron**
  • ✅ Hincado MG2 — 80 %
  • 🔜 Cajas BT
  **Problemas y logros**
  • ⚠️ Falta cable de 35 mm (materiales)
  • 🏆 Se terminó el cerramiento
  **Gente, faltas y horas extra**
  • Gente: Solé 6 · Eléctricos del Norte 4
  • Faltaron: 2 de Solé (permiso)
  • Horas extra: 3 personas, 2 h (descargue)

  **Mediodía** · sin reporte
  **Tarde** · sin reporte
  ```

  - Sellos: «📍 En obra», «📍 Fuera de obra (a 800 m)» / «(a 4,2 km)», «📍 Sin ubicación».
  - Varios reportes en un momento: cada uno con su encabezado `**Mañana** · nombre · hora · sello`, en orden de hora.
  - Un momento que aún no llega según la hora de Bogotá no se lista como «sin reporte».
  - Un reporte sin extracción muestra su transcripción o texto escrito; sin nada, «(solo audio)».
  - Si no cabe: se reducen a su encabezado, del más viejo al más nuevo, los reportes que haga falta, con «… (completo en el tablero)».
  - Lo escrito o dictado pasa por `plain()`; nunca menciona a nadie.

- Produces (`publishReport`), en este orden y repetible en cada paso: comprueba autor; `ensureExtracted` de ese reporte; lee los reportes del día de la obra; arma el texto; si la obra no tiene mensaje de ese día lo publica con la llave `day:{projectId}:{reportDate}` y lo registra, si lo tiene lo edita (y si Discord responde `GONE`, publica uno nuevo y lo registra con `p_replace`); marca el reporte; publica sus archivos pendientes en mensajes aparte de hasta 10, con «📎 Mañana · 6:52 a. m. · Alvaro Pérez», y marca cada uno. `PublishOutcome` pierde `WAITS_FOR_CLOSING`: todo reporte publica.
- Produces (`board.ts`, puro): `BoardRow` = `{ projectId, code, name, region, assignees, moments: Record<ReportMoment, MomentCell | null>, openBlockers: string[] }` con `MomentCell = { reports: number; lastAt: string; lastBy: string; siteStatus: SiteStatus }`; `toBoardRows(rows)`; `sortBoard(rows, now: Date): BoardRow[]` (primero las que tienen gente asignada y les falta un momento que ya empezó, luego por código); `filterByRegion(rows, region: Region | null)`.
- Produces (`tablero.vue`): columnas «Obra» (código, nombre y residentes), «Mañana», «Mediodía», «Tarde» (hora del último, cuántos si son más de uno, y el sello; «Falta» si ya empezó ese momento y no hay; «—» si aún no o si no hay nadie asignado), «Lo que frena». Filtro «Todas las regionales» visible si las filas abarcan más de una. Vacío: «Ninguna obra de tu regional tiene residente todavía.»

- [ ] **Step 1: Pruebas de acceso**
  - `55. one Discord message per project and day, recorded by a report's author only`: Ana registra el mensaje de su reporte; un segundo registro sin `p_replace` devuelve el primero; Beto sobre el reporte de Ana → `42501`; un `insert` directo falla.
  - `56. the board shows each project's three moments and stamp`: con reportes de mañana (2) y tarde (1) de Ana, Carla ve `reports = 2`, el último sello y los bloqueos abiertos.
  - `57. the board is the caller's own view`: Fabio ve solo Magangué; Gina y Darío las dos; Ana solo la suya; `anon` nada.
- [ ] **Step 2: Pruebas puras y de servidor**
  - `discord-message.test.ts`: `follows the office's order`; `several reports in a moment each keep their hour and stamp`; `a moment that has not started is not called missing`; `the oldest reports give way when the day does not fit` (resultado ≤ 2.000 y conserva todos los encabezados); `text typed by hand cannot mention anyone`; los tres sellos.
  - `discord.test.ts`: `editMessage` usa `PATCH`, lleva `allowed_mentions: { parse: [] }`, 404 → `GONE`, 500 → `SERVER_ERROR`.
  - `publish-report.test.ts`: `the first report of the day posts, the second edits the same message`; `a morning report publishes on its own`; `a retry posts no file twice`; `a deleted message is posted again and recorded`; `two residents of one project share the day's message`; sin hilo o sin bot → `NO_CHANNEL`; Claude caído → publica con la transcripción.
  - `board.test.ts`: `projects missing a moment that already started come first`; `a project with nobody assigned is never missing`; `filterByRegion(null)` devuelve todo.
- [ ] **Step 3: Implementa.** Corre las cuatro comprobaciones.
- [ ] **Step 4: Prueba a mano** con `scripts/local-stack`: tres reportes en un día → un mensaje editado tres veces y tres mensajes de archivos.
- [ ] **Step 5: Commit** (si está autorizado): `feat: un mensaje de Discord por obra y día, y tablero por momentos`.

---

### Task 8: Reporte de oficina

**Files:**

- Create: `supabase/migrations/20261130100000_office_reports.sql`
- Modify: `supabase/tests/access.sql` (bloques 31–36 se ajustan a quién puede enviar; bloques 58–60)
- Modify: `app/features/notices/types.ts`, `schemas.ts`, `notices.ts`, `notices.test.ts`, `services/notices.ts`, `components/NoticeComposer.vue`, `components/NoticeList.vue`, `app/composables/useNotices.ts`, `app/pages/avisos.vue`, `app/pages/oficina.vue`
- Modify: `server/utils/notices-repository.ts`, `server/utils/send-notice.ts`, `server/api/notices/index.post.ts`, `server/api/notices/index.get.ts`, `server/api/notices/notices.test.ts`
- Create: `server/api/notices/[id]/audio.get.ts`, `server/api/notices/[id]/publish.post.ts`, `server/utils/send-notice.test.ts`

**Interfaces:**

- Consumes: `useRecorder`, `transcribe` (`server/utils/transcription.ts`), `postToThread`, `mediaExtension`.
- Produces (base):
  - `create type public.notice_kind as enum ('aviso', 'reporte_oficina')`.
  - `notices`: `kind public.notice_kind not null default 'aviso'`, `audio_path text` (único), y el límite de `body` pasa a 500 para `aviso` y 4.000 para `reporte_oficina`. Índice `(created_by, kind, created_at)`.
  - `notice_projects.discord_message_id text`.
  - Bucket privado `notice-media`; archivos en `<notice_id>.<ext>`. Políticas en `storage.objects`: `insert` para quien `can_send_notices()`; `select` para el autor, quien `is_supervisor()` y quien sea destinatario de ese aviso.
  - `public.can_send_notices() returns boolean`: `jwt_role() in ('admin', 'coordinador', 'calidad', 'lider_regional')`.
  - `public.notice_audience()` reemplazada (misma firma y forma): permitida a quien `can_send_notices()`; solo proyectos que quien llama puede leer (todos, o los de su regional); `resident_ids` son las personas con asignación **activa** en el proyecto, del rol que sean.
  - `public.post_notice(p_id uuid, p_kind public.notice_kind, p_body text, p_project_ids uuid[], p_audio_path text) returns table (notice_id uuid, author_name text, recipients integer)`, `security definer`: quien `can_send_notices()`; `p_project_ids` nulo («Todos») solo para quien `is_supervisor()`; cada proyecto elegido debe estar en su `notice_audience()` (`42501` si no); `reporte_oficina` exige al menos un proyecto; repetir el mismo `p_id` no crea nada y devuelve lo ya guardado; sin destinatarios, **no** falla cuando es `reporte_oficina` (igual sale a Discord). `send_notice` queda como está hasta la Task 10.
  - `public.mark_notice_posted(p_notice_id uuid, p_project_id uuid, p_message_id text) returns void`: solo el autor; una vez.
  - `notice_status`, `notice_unread` y `notice_push_targets` reemplazadas para admitir a quien `can_send_notices()`; un líder ve **solo los avisos que envió**.
- Produces (TypeScript):
  - `enum NoticeKind { NOTICE = 'aviso', OFFICE_REPORT = 'reporte_oficina' }`; `enum NoticeBox { RECEIVED = 'recibidos', SENT = 'enviados' }`.
  - `ResidentNotice` y `SentNotice` ganan `kind` y `hasAudio: boolean`; `SentNotice` gana `unpostedProjects: number`.
  - `OFFICE_REPORT_MAX_LENGTH = 4000`; `OFFICE_REPORT_DAYS = [1, 3, 5] as const` (lunes, miércoles, viernes); `isOfficeReportDay(today: string): boolean`.
  - `NewNoticeSchema` gana `id: z.guid()`, `kind: z.enum(NoticeKind)`; con `reporte_oficina`, `projectIds` no puede ser nulo y `body` puede ir vacío si viene audio.
- Produces (API):
  - `POST /api/notices` (`notices:send`), `multipart/form-data`: `id`, `kind`, `body`, `projectIds` (JSON), `audio` (opcional, mismos tipos y tamaño que una nota de voz). Con audio: lo sube, lo transcribe y usa la transcripción como `body`; si Groq falla o no oye nada, `body` = «Reporte de oficina en audio.» Responde `NoticeDelivery` más `posted: number` y `projects: number`.
  - `GET /api/notices?box=recibidos|enviados` (`notices:read`; `enviados` exige además `notices:send`, 403 si no). Sin `box`, el comportamiento de hoy (app vieja).
  - `GET /api/notices/[id]/audio` (`notices:read`): el archivo, con la sesión de quien pide (RLS decide).
  - `POST /api/notices/[id]/publish` (`notices:send`): publica en los hilos que falten.
- Produces (`sendNotice`): guarda → notifica → publica en el hilo de **cada** obra elegida que tenga hilo, con la llave `notice:{id}:{projectId}` y el audio adjunto, y registra cada uno. Un fallo de Discord o de las notificaciones nunca hace fallar el envío. Texto en Discord:

  ```
  🏢 **Reporte de oficina** — Karol Domínguez · lunes 30 de noviembre
  {texto}
  ```

  y para un aviso: `📣 **Aviso de la oficina** — {autor}` seguido del texto.

- Produces (pantallas), textos exactos:
  - `/avisos`: selector «Aviso» / «Reporte de oficina». En el segundo: «Cuenta los avances de la semana: pagos, compras, conexión…», botón «AUDIO» o cuadro de texto, selector de obras (un líder ve solo las de su regional) y «Enviar a {n} obras». Lunes, miércoles y viernes sin reporte enviado hoy: «Hoy toca el reporte de oficina.» Tras enviar: «Enviado a {n} obras.» y, si faltó Discord, «No salió a Discord en {n} obras.» con «Reintentar».
  - `/oficina`: cada reporte de oficina con la etiqueta «Reporte de oficina», su texto, «Oír el audio» (deshabilitado sin señal) y «Entendido».

- [ ] **Step 1: Pruebas de acceso**
  - `58. a regional leader sends only to her region; quality and admins to any`: Fabio envía a Magangué; a Girón → `42501`; con «Todos» → `42501`; Gina y Darío envían a Girón; Ana → `42501`.
  - `59. an office report reaches whoever is assigned now, and is saved once`: Fabio (asignado a Girón) recibe el que Darío envía a Girón; el mismo `p_id` dos veces deja un aviso; un residente reasignado antes del envío no lo recibe.
  - `60. the audio of a notice is for its recipients, its sender and the supervisors`: Ana (destinataria) lo lee; Beto no; solo el autor marca la publicación, una vez.
- [ ] **Step 2: Pruebas puras y de servidor**
  - `notices.test.ts`: `isOfficeReportDay` para un lunes, un martes y un domingo; el esquema rechaza un reporte de oficina para «Todos» y uno sin texto ni audio.
  - `send-notice.test.ts`: `posts to every chosen project's thread and records each`; `a project without a thread is counted, not an error`; `Discord failing does not fail the notice`; `an audio nobody could transcribe still goes out, as audio`; `publish again posts only where it is missing`.
  - `notices.test.ts` (API): `box=enviados` sin `notices:send` → 403; un líder que también recibe ve las dos cajas.
- [ ] **Step 3: Implementa.** Corre las cuatro comprobaciones.
- [ ] **Step 4: Commit** (si está autorizado): `feat: reporte de oficina por audio o texto, a las obras y a Discord`.

---

### Task 9: Recordatorios por momento y de oficina

**Files:**

- Create: `supabase/migrations/20261130110000_moment_reminders.sql`
- Modify: `supabase/tests/access.sql` (bloques 61–63; los 28–29 siguen pasando: lo viejo se borra en la Task 10)
- Modify: `app/features/reports/reminders.ts`, `reminders.test.ts`, `app/features/reports/types.ts`, `server/utils/send-reminders.ts`, `server/utils/reports-repository.ts`, `server/routes/cron/reminders/[moment].get.ts`, `server/routes/cron/reminders.test.ts`, `server/routes/cron/cron.guard.test.ts`
- Create: `server/routes/cron/office-reminders.get.ts`
- Modify: `vercel.json`, `service-worker/sw.ts`, `app/composables/usePushReminders.ts`, `app/features/reports/components/FieldMenu.vue`, `app/pages/avisos.vue`, `docs/adr/0002-recordatorios-robot.md`

**Interfaces:**

- Produces (base):
  - `create type public.reminder_slot as enum ('manana', 'mediodia', 'tarde', 'oficina')`.
  - Tabla `public.reminder_claims`: `user_id uuid references auth.users on delete cascade`, `reminder_date date`, `slot public.reminder_slot`, `sent_at timestamptz not null default now()`, `primary key (user_id, reminder_date, slot)`. RLS habilitada, sin políticas, `revoke all ... from anon, authenticated`.
  - Solo para el robot (`is_reminder_bot()`, si no `42501`), todas `security definer`:
    - `public.pending_moment_reminders(p_date date, p_moment public.report_moment) returns table (user_id uuid, first_name text, project_code text, project_name text, endpoint text, p256dh text, auth text)`: personas con asignación **activa** en una obra activa que no es de prueba, sin ningún reporte suyo de ese día y momento, y sin reclamo de ese día y turno. Una fila por suscripción.
    - `public.pending_office_reminders(p_date date) returns table (user_id uuid, first_name text, endpoint text, p256dh text, auth text)`: cuentas con rol `admin` o `lider_regional` sin ningún aviso `reporte_oficina` creado ese día de Bogotá y sin reclamo.
    - `public.claim_reminder_slots(p_date date, p_slot public.reminder_slot, p_user_ids uuid[]) returns table (user_id uuid)` y `public.release_reminder_slots(p_date date, p_slot public.reminder_slot, p_user_ids uuid[]) returns void`, con las garantías de las actuales.
- Produces (`reminders.ts`):
  - `enum ReminderSlot { MORNING = 'manana', MIDDAY = 'mediodia', AFTERNOON = 'tarde', OFFICE = 'oficina' }`.
  - `REMINDER_SCHEDULE: Record<ReminderSlot, string>` = «8:30 a. m.», «12:30 p. m.», «5:00 p. m.», «3:00 p. m.».
  - `reminderMessage(firstName: string, moment: ReportMoment, project: { code: string; name: string })`: «Alvaro, falta tu reporte de la mañana en 0054 · Magangué Occidente. Toca para grabarlo.» («del mediodía», «de la tarde»; sin nombre empieza por «Falta tu reporte…»).
  - `officeReminderMessage(firstName: string)`: «Karol, hoy toca el reporte de oficina. Toca para enviarlo.»
  - `reminderTag(date: string, slot: ReminderSlot)`. Destinos: `/` y `/avisos`. Se borran `ReminderQuery`, `reminderUrl`, `reminderTarget` y `REMINDER_OPENED_MESSAGE` (y su uso en `sw.ts`: tocar el aviso solo trae la app al frente).
- Produces (servidor): `sendReminders(event, moment: ReportMoment)` y `sendOfficeReminders(event)`, las dos sobre una misma `deliver` (reclamar antes de enviar, liberar a quien no le llegó, olvidar los teléfonos muertos). `GET /cron/reminders/[moment]` acepta `manana`, `mediodia`, `tarde` (otro valor → 400). `GET /cron/office-reminders`: si hoy no es lunes, miércoles ni viernes en Bogotá (`isOfficeReportDay`), responde ceros sin enviar.
- Produces (`vercel.json`, en UTC; Bogotá es UTC−5 todo el año):

  ```json
  { "path": "/cron/solarverso", "schedule": "0 9 * * *" },
  { "path": "/cron/reminders/manana", "schedule": "30 13 * * 1-6" },
  { "path": "/cron/reminders/mediodia", "schedule": "30 17 * * 1-6" },
  { "path": "/cron/reminders/tarde", "schedule": "0 22 * * 1-6" },
  { "path": "/cron/office-reminders", "schedule": "0 20 * * 1,3,5" }
  ```

- Produces (pantallas): en el menú, «Recordarme el reporte» activa o desactiva y muestra «8:30 a. m., 12:30 p. m. y 5:00 p. m.»; en `/avisos`, para `admin` y `lider_regional`, «Recordarme el reporte de oficina (lunes, miércoles y viernes, 3:00 p. m.)».

- [ ] **Step 1: Pruebas de acceso**
  - `61. a resident is reminded of the moment she has not sent, and only that one`: Ana con reporte de mañana y sin mediodía → ausente en `manana`, presente en `mediodia` con «0054» y «Magangué Occidente»; alguien sin asignación activa, o en una obra de prueba, nunca aparece; un líder con obra sí.
  - `62. the office is reminded only when it has not reported that day`: Darío sin reporte de oficina aparece; tras `post_notice` con `reporte_oficina` ya no; un `aviso` no cuenta; Gina, Carla y Ana nunca aparecen.
  - `63. a slot is claimed once, and only by the robot`: dos reclamos seguidos → el segundo devuelve cero filas; liberar deja reclamar de nuevo; Ana, Carla y Darío reciben `42501` en las cuatro funciones; la tabla no se lee por la API.
- [ ] **Step 2: Pruebas puras y de servidor**
  - `reminders.test.ts`: los tres textos de momento, con y sin nombre; el de oficina; un cuerpo largo se recorta; cada turno tiene su etiqueta.
  - `reminders.test.ts` (cron): `/cron/reminders/inicio` → 400; `mediodia` llama al repositorio con `ReportMoment.MIDDAY`; `nobody is pushed twice when two runs overlap`; `office reminders do nothing on a Tuesday`; sin secreto → 401 en las dos rutas.
  - Una prueba que lee `vercel.json` y comprueba las cinco rutas y sus horarios contra una tabla de constantes (`CRON_SCHEDULE_UTC`) junto a `REMINDER_SCHEDULE`.
- [ ] **Step 3: Implementa.** Corre las cuatro comprobaciones.
- [ ] **Step 4: Commit** (si está autorizado): `feat: recordatorios por momento y de oficina`.

---

### Task 10: Racha, tabla semanal, limpieza y documentación

**Files:**

- Create: `supabase/migrations/20261130120000_weekly_compliance.sql`, `supabase/migrations/20261130130000_drop_legacy.sql`
- Modify: `supabase/tests/access.sql` (bloques 64–65; los bloques que prueban lo que desaparece —10, 12, 15, 16, 28, 29 y 31— se reescriben contra lo nuevo o se borran si otro bloque ya lo cubre; la preparación deja de llenar `project_members`)
- Create: `app/features/ranking/compliance.ts`, `compliance.test.ts`, `server/api/compliance.get.ts`, `app/composables/useCompliance.ts`
- Modify: `app/features/ranking/types.ts`, `app/pages/ranking.vue`, `app/features/reports/components/TodayList.vue`, `app/features/reports/endpoints.ts`, `app/features/reports/services/reports.ts`, `server/utils/reports-repository.ts`, `app/config/permissions.ts` (comentarios)
- Delete: `app/features/ranking/score.ts`, `score.test.ts`, `server/api/ranking.get.ts`; `ReportKind`, `REPORT_KIND_LABELS`, `REPORT_KIND_SHORT_LABELS`, `PendingReminderRow` viejo y todo lo que quede sin consumidor tras las Tasks 6–9 (`loadReportingCounts`, `loadBoard`, `pendingReminders`…)
- Modify: `docs/ARCHITECTURE.md`, `README.md`, `docs/operacion.md`, `docs/adr/0002-recordatorios-robot.md`

**Interfaces:**

- Produces (base, `…_weekly_compliance.sql`):
  - `public.weekly_compliance(p_date date) returns table (user_id uuid, full_name text, project_code text, covered integer, streak integer, today_moments public.report_moment[])`, `security definer`, para cualquier sesión con rol conocido de la app: una fila por persona con asignación activa en una obra que no es de prueba. `covered`: momentos distintos (día, momento) con al menos un reporte suyo entre el lunes de la semana de `p_date` y `p_date`, sin domingos. `streak`: días hábiles (lunes a sábado) seguidos, hacia atrás desde `p_date`, con los tres momentos; el día de `p_date` cuenta si ya está completo y, si no, no rompe la racha. Solo nombre, código y cuentas: ni correos ni contenido.
- Produces (base, `…_drop_legacy.sql` — **el controlador la aplica después del último despliegue**): borra `reporting_ranking`, `project_board`, `pending_reminders`, `claim_reminders`, `release_reminders`, `send_notice`, `is_recent_report_of_author` (y la política de `report_activities_insert`, que pasa a `is_open_report_of_author`), las tablas `reminders_sent` y `project_members`, el índice `reports_project_date_idx`, la columna `reports.kind` y el tipo `report_kind`; `submit_report` se reemplaza una última vez para no escribir `kind`. `test-db.sh` aplica todas las migraciones seguidas, así que debe pasar con esta incluida.
- Produces (`compliance.ts`, puro): `WEEKLY_POSSIBLE = 18`; `ComplianceRow = { userId, fullName, projectCode, covered, streak, todayMoments }`; `sortCompliance(rows): ComplianceRow[]` (más `covered` primero; empate por racha y luego por nombre); `streakLine(row: Pick<ComplianceRow, 'streak' | 'todayMoments'>): string`.
- Produces (API): `GET /api/compliance?date=` (`ranking:read`) → `{ me: ComplianceRow | null; rows: ComplianceRow[] }`.
- Produces (pantallas), textos exactos:
  - Bajo «Reportes de hoy», un renglón: con los tres momentos de hoy, «Día completo. Racha: {n} días completos.» (singular: «1 día completo»); si no, «Hoy llevas {n} de 3. Racha: {n} días completos.»; sin racha, solo la primera frase. Sin señal o si falla, el renglón no aparece.
  - `/ranking`: «Ranking de la semana»; tabla «Residente», «Obra», «Reportes a tiempo» («11 de 18») y «Racha»; la fila propia resaltada. Una línea: «Cuenta cada reporte de la mañana, el mediodía y la tarde, de lunes a sábado.»
- Produces (documentación): `ARCHITECTURE.md` reescrito donde cambia (qué es, cómo viaja un reporte, revisión, ubicación y sello, recordatorios, modelo de datos, roles y RLS con las cuatro capacidades, Solarverso, ranking → cumplimiento, avisos y reporte de oficina, glosario con `ReportMoment`, `SiteStatus`, `project_assignments`, `Region`); `README.md`; `operacion.md` con: cómo dar un rol (`residente`, `lider_regional`, `calidad`, `admin`), asignar obra y regional desde `/asignaciones`, qué hacer con un «Reintentar», el orden «migrar → desplegar → `drop_legacy`», y las cinco tareas programadas con sus horas.

- [ ] **Step 1: Pruebas de acceso**
  - `64. the weekly table counts moments covered and full days in a row`: Ana con 3 momentos el lunes y el martes y 2 el miércoles → `covered = 8`, `streak = 2`, `today_moments` con 2; dos reportes en un mismo momento cuentan uno; un reporte en domingo o en una obra de prueba no cuenta; un hueco el jueves anterior corta la racha.
  - `65. the table shows names and counts, to people of the app only`: Ana ve a Beto con nombre y cuentas y ninguna columna más; `anon` y Eva (rol desconocido) no pueden ejecutarla.
- [ ] **Step 2: Pruebas puras** (`compliance.test.ts`): `orders by moments covered, then streak, then name`; `streakLine` para día completo, día a medias con racha y sin racha, singular y plural.
- [ ] **Step 3: Implementa** y borra. Busca en todo el repo `ReportKind`, `inicio`, `cierre`, `project_members`, `reporting_ranking`, `tomorrowPlan`, `schedule:` y `preferredProjectId`: lo que quede debe ser dato histórico explicado (columnas conservadas) o se borra.
- [ ] **Step 4: Corre** `bun run lint && bun run typecheck && bun run test && ./scripts/test-db.sh`.
- [ ] **Step 5: Actualiza la documentación** contra el código final, no contra este plan.
- [ ] **Step 6: Commit** (si está autorizado): `feat: racha y tabla semanal; se retira el ranking viejo y lo que reemplazó el rediseño`.

---

## Orden de despliegue (lo hace el controlador, con la confirmación de Eduardo)

Por cada tarea: aplicar su migración → desplegar su código. Las migraciones de las Tasks 1–9 son compatibles con el código anterior. Antes de la Task 2: tener los roles puestos en Supabase y avisar a los 19 residentes con varias obras que la app les preguntará cuál es la suya. Antes de la Task 9: confirmar el plan de Vercel (_Rulings needed_, 12). `20261130130000_drop_legacy.sql` va al final, después del despliegue de la Task 10 y cuando ya no queden teléfonos con la app anterior (se actualiza sola al abrirla con señal; cómo comprobarlo queda por definir con el controlador).
