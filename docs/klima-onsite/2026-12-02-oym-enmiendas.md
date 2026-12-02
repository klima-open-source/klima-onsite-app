# Visitas de O&M — enmiendas: presencia sin coordenadas y visitantes

Fecha: 2026-12-02 · Estado: **decidido** (la decisión A es del dueño; todo lo demás, en su nombre: sección
«Decisiones») · Enmienda a [`2026-12-01-visitas-oym-design.md`](./2026-12-01-visitas-oym-design.md) («diseño §n») y
[`2026-12-01-visitas-oym-plan.md`](./2026-12-01-visitas-oym-plan.md) («plan»; las copias que mandan son las del worktree
`/Users/edospinas/Claude/fingerprint-oym`, rama `oym`), sobre [`2026-12-01-ux.md`](./2026-12-01-ux.md) («UX §n»),
[`2026-12-01-ux-plan-amendments.md`](./2026-12-01-ux-plan-amendments.md) («enmiendas») y
[`2026-12-01-plan.md`](./2026-12-01-plan.md) («plan nativo»).

**Lo que dijo el dueño:**

- **A.** «No es necesario que guardes la ubicación de las personas; es más que sepas cuándo la persona está cerca a
  cada una de las minigranjas que tenemos; solo envía que las personas están en un radio de cualquiera de las
  minigranjas.»
- **B.** «Agreguemos una función para reportar visitantes a las minigranjas.» (Contexto: robos en las granjas.)

Lo que esta enmienda no repite lo sigue diciendo el diseño. Donde contradice al diseño o al plan, manda esta.

---

> ## ⚠ ANTES DE APLICAR `20261202020000_oym_visits.sql` (TOyM.3)
>
> El tipo y la tabla de lecturas se congelan al primer `apply` (el tipo por su significado; la tabla porque la
> cadena hashea `to_jsonb(row)`). La reescritura en curso tiene
> `om_place_status = ('en_granja','otra_granja','fuera','sin_ubicacion','granja_sin_punto')`. **Le falta un valor y
> un cambio de `check`:**
>
> 1. **Enum:** `create type public.om_place_status as enum ('en_granja', 'cerca', 'otra_granja', 'fuera',
>    'sin_ubicacion', 'granja_sin_punto');` — **`cerca` es nuevo** (A.1: la franja dudosa entre «adentro» y
>    «fuera»; nunca alerta sola).
> 2. **`check` de `om_visit_fixes`:** `check (other_project_id is null or place in ('otra_granja', 'cerca'))` (hoy
>    dice `place = 'otra_granja'`): `cerca` puede nombrar la granja de al lado.
> 3. **Cuerpo de `record_visit_fixes`** (no es columna, pero va en la misma migración): acepta `cerca` y su
>    `otherProjectId` (la propia granja → `null`); guarda `radius_m` para `en_granja`, `cerca`, `otra_granja` **y
>    `fuera`** (el radio con que juzgó el teléfono; nulo solo en `sin_ubicacion` y `granja_sin_punto`).
>
> **Ninguna columna nueva** en `om_visits`, `om_visit_closings` ni `om_visit_fixes`: las reglas de A.3 y los
> visitantes de B se apoyan en lo que ya está. Los visitantes van en su propia migración (B.3).

---

# A. Presencia, nunca coordenadas

**Qué cambia en una frase.** El teléfono compara su posición con los puntos y radios de las granjas (que no son
datos personales), **dentro del teléfono**, y envía solo el hecho: en la granja de la visita, cerca de ella, en otra
granja, fuera de toda granja o sin ubicación usable. La posición se descarta en ese instante: no se guarda en el
servidor, **ni en `onsite.db`**, ni viaja en ninguna petición. Ya está decidido e implementándose en TOyM.3 (tablas
y escritor); esta sección es todo lo que cae aguas abajo.

**Límite honesto (lo dice el dueño y lo dice el diseño):** el hecho lo calcula el teléfono, así que un teléfono
alterado puede mentir. `mocked` y las señales de reloj (`elapsed_ms`, `boot_count`, `auto_time`) son las únicas
pistas. Lo compensan: la presencia por geocercas (A.2), la cara del día (diseño §6), el reporte de la visita y los
reportes de visitantes (B), y que un `en_granja` simulado no cuenta como presencia (A.3).

## A.1 La función del teléfono: `placeOf`

**Dónde vive.** `web/app/features/visits/place.ts`, dominio puro compartido (sin Vue, Nuxt, HTTP ni RN), importado por
la app con `~/features/visits/place`. Lo consumen `src/onsite/visits/visit-fixes.ts` (TOyM.15), la presencia
(TOyM.18) y `orderFarms` de `farms.ts` (TOyM.9), que usa la misma `distanceM`: dos consumidores desde el primer día.

**Interfaces**

```ts
// web/app/features/visits/rules.ts (constantes del teléfono; las de alertas viven solo en el SQL)
export const OM_MAX_ACCURACY_M = 500
export const OM_DEFAULT_RADIUS_M = 300
export const OM_MIN_RADIUS_M = 100
export const OM_MAX_RADIUS_M = 2000
export const OM_FAR_MARGIN_M = 250

// web/app/features/visits/types.ts
export enum PlaceStatus {
  ON_FARM = 'en_granja',            // adentro del radio de la granja de la visita
  NEAR = 'cerca',                   // adentro de ninguna, pero a menos del margen de una (la propia primero)
  OTHER_FARM = 'otra_granja',       // adentro del radio de otra granja
  AWAY = 'fuera',                   // a más del margen de TODA granja
  UNKNOWN = 'sin_ubicacion',        // sin lectura, o lectura inservible (precisión > 500 m, (0, 0), NaN)
  FARM_WITHOUT_POINT = 'granja_sin_punto', // la granja de la visita no tiene punto con qué juzgar
}

// web/app/features/visits/place.ts
export interface PositionFix { latitude: number; longitude: number; accuracyM: number }
/** Lo único que sale del teléfono. Nunca lleva una coordenada, una precisión ni una distancia. */
export interface PlaceFact { place: PlaceStatus; otherProjectId: string | null; radiusM: number | null }
/** Círculo máximo, radio 6.371.000 m, con el `least(1, …)` de `site_status_of` para no dar NaN. */
export function distanceM(a: LatLng, b: LatLng): number
export function placeOf(fix: PositionFix | null, farms: readonly VisitableFarm[], visitFarmId: string): PlaceFact
```

**La regla, en este orden** (`r(f)` = radio de la granja `f` acotado a 100–2.000, 300 si no trae; `a` = precisión de
la lectura; `d(f)` = `distanceM(fix, f.site)`; «adentro de `f`» = `d(f) ≤ r(f) + a`; «en el margen de `f`» =
`d(f) ≤ r(f) + a + OM_FAR_MARGIN_M`):

| # | Si… | El teléfono envía |
| --- | --- | --- |
| 1 | No hay lectura; o latitud/longitud no finitas; o (0, 0); o `a < 0`, no finita o `a > 500` | `sin_ubicacion` · otra nula · radio nulo |
| 2 | La granja de la visita no está en el catálogo del teléfono o no tiene punto | `granja_sin_punto` · nula · nulo (se juzga antes que «otra granja»: sin punto propio, nada puede decir que está en otra) |
| 3 | Adentro de la granja de la visita | `en_granja` · nula · `r(propia)` (la propia se mira primero: en un punto compartido, gana la de la visita) |
| 4 | Adentro de una o más granjas distintas | `otra_granja` · la más cercana por `d` (empate: código menor, luego id menor) · su `r` |
| 5 | En el margen de la granja de la visita | `cerca` · nula · `r(propia)` |
| 6 | En el margen de una o más granjas distintas | `cerca` · la más cercana (mismo desempate) · su `r` |
| 7 | Todo lo demás | `fuera` · nula · `r(propia)` |

«Granjas» = las del catálogo guardado (`visitable_farms`: activas, de prueba si y solo si la cuenta es de
demostración, hasta 500), con punto. Las granjas sin punto no son «otra granja» para nadie.

**La franja dudosa (la vieja «cerca»): se decide un valor propio, `cerca`, y no se dobla en `en_granja`.** El
criterio es «nunca acusar sin razón» **y** «que el registro diga la verdad»:

- Doblarla en `fuera` acusaría: una lectura a 400 m con precisión 30 en una granja de radio 300 es casi siempre la
  portería o el carro en la vía. Descartado.
- Doblarla en `en_granja` no acusaría, pero escribiría en un registro que sirve de prueba «estaba en la granja» para
  un teléfono que, por su propia medida, estaba afuera del radio. Una defensa que encuentre un solo `en_granja` falso
  desacredita todos los demás; y un `cerca` contado como `en_granja` «confirmaría» un punto mal puesto (A.3, regla
  de punto confirmado). Descartado.
- Doblarla en `sin_ubicacion` borraría lo que sí se sabe (estaba en la zona). Descartado.
- **`cerca`:** honesto, nunca alerta solo, bloquea cualquier alerta alta de lugar y no confirma puntos. Cuesta un valor
  más en el tipo, que todavía no se ha aplicado (banner de arriba).

**Qué se guarda en el teléfono.** `takeVisitFix` (TOyM.15) toma la mejor lectura en 20 s, llama a `placeOf` con el
catálogo guardado y la granja de la visita **en ese momento**, y encola solo `{ id, kind, status, capturedAt, place,
otherProjectId, radiusM, mocked, elapsedMs, bootCount, autoTime }`. La lectura cruda vive en memoria hasta que
`placeOf` responde. El orden callado de `FarmSheet` (diseño §4.3 O2) sigue usando una lectura en memoria de los
últimos 2 min; tampoco se guarda.

**Lo que hace el servidor con el hecho** (`record_visit_fixes`, ya reescrito; con los tres cambios del banner): lee
solo las llaves de arriba, ignora cualquier otra (una coordenada enviada por error no deja rastro), `status ≠ ok` →
`sin_ubicacion`, un `place` desconocido → `sin_ubicacion`, `otra_granja` o `cerca` con el id de la propia granja →
`en_granja` o `cerca` sin otra, una otra granja que no es activa del mismo tipo → se guarda sin ella y cuenta en
`unknown_farms`. **No recalcula nada**: no tiene con qué.

**Pruebas**

- `web/app/features/visits/place.test.ts` (los bordes del viejo bloque 106, ahora en el teléfono; radio 300 y
  precisión 20 salvo que se diga):
  - `a reading at radius plus accuracy is on the farm` (320 m → `en_granja`, radio 300);
  - `a millimetre past is cerca, never fuera` (320,001 m → `cerca`);
  - `fuera starts 250 m past radius plus accuracy of every farm` (570 m → `cerca`; 570,001 m → `fuera`);
  - `a reading vaguer than 500 m is sin_ubicacion, never fuera` (precisión 501 a 5 km);
  - `an accuracy of exactly 500 m is still a reading` (a 5 km → `fuera`);
  - `(0, 0), NaN or a negative accuracy is sin_ubicacion`;
  - `on a shared point the visit's own farm wins`;
  - `inside another farm is otra_granja with the nearest one, ties by the lower code`;
  - `inside another farm is told before near one's own`;
  - `between two farms and inside none, near one's own is cerca without another`;
  - `near only another farm is cerca with that farm's id`;
  - `a farm without a point is granja_sin_punto, even inside another farm`;
  - `a radius outside 100–2000 is clamped, and a missing one is 300`;
  - `the fact carries the radius it used and never a coordinate` (`Object.keys` exactas de `PlaceFact`).
- `__tests__/onsite/visits/visit-fixes.test.ts` (TOyM.15): `no coordinate is ever written to onsite.db` (recorre las
  filas de la bandeja y del registro de la app después de abrir, durante y cerrar); `the fact is judged with the
  catalog the phone had at the time`.
- `access.sql`, bloque 106 (reescrito por TOyM.3), con estos nombres: `the writer stores only the fact` (una llave
  `latitude`, `accuracyM` o `distanceM` en la entrada no aparece en `to_jsonb` de la fila);
  `cerca may name the farm next door`; `the own farm named as another is en_granja or cerca`; `radius is kept for
  en_granja, cerca, otra_granja and fuera, and only for them`.

## A.2 Presencia por geocercas (OyM 2), sin coordenadas

«Cuándo la persona está cerca a cada una de las minigranjas»: con el permiso «todo el tiempo», el teléfono sabe
cuándo entra y sale del radio de cada granja, aunque la app esté cerrada, y envía solo el hecho. Reemplaza diseño
§5.4 (en lo que va al servidor) y la parte de base de TOyM.18.

**En el teléfono** (`KlimaGeofence`, TOyM.17; `src/onsite/visits/presence-queue.ts`, TOyM.18):

- Geocercas sobre los puntos del catálogo (radio = el de la granja, mínimo 200 m), con la región de refresco que
  **nunca sale del teléfono** (diseño §5.4, sin cambios).
- **Llegada:** solo cuando el teléfono lleva `OM_ARRIVAL_DWELL_MINUTES` (2) adentro (Android `DWELL`; iOS, calculado
  en el teléfono). La hora que se envía es la de **entrada**. Pasar por la vía junto a la granja sin quedarse no se
  envía: no es presencia y no tiene por qué salir del teléfono.
- **Salida:** al `EXIT` de una granja cuya llegada se envió. Los saltos del GPS (salir y volver en minutos) se envían
  tal cual y el **servidor** los une (A.3, `OM_PRESENCE_MERGE_MINUTES`); el teléfono no necesita despertar JS para
  eso.
- `mocked` lo calcula el módulo nativo con la ubicación que disparó la transición y la descarta. **`GeofenceEvent`
  (TOyM.17) pierde `latitude`, `longitude` y `accuracyM`**; queda `{ regionId, transition, at, elapsedMs, mocked }`.
- Estado del permiso (`siempre`, `al_usar`, `negado`, `gps_apagado`) al abrir la app y al registrar geocercas, solo
  cuando cambia.
- Todo a `onsite.db` (tablas `presence_events`, `permission_events`; nunca se borra lo no enviado) y sale con la
  corrida de la F2 (T2.5) o el segundo plano (T2.13).

**En la base** — `web/supabase/migrations/20261202050000_oym_presence.sql` (TOyM.18; reemplaza lo que el plan dice
de esa migración):

```sql
create type public.om_presence_kind as enum ('llegada', 'salida');
create type public.om_permission_state as enum ('siempre', 'al_usar', 'negado', 'gps_apagado');

-- Que el teléfono de un técnico entró o salió del radio de una granja. Nunca una posición.
create table public.om_presence_events (
  id uuid primary key,                                       -- del teléfono: un reintento no duplica
  technician_id uuid not null references auth.users (id) on delete restrict,
  project_id uuid not null references public.projects (id),
  kind public.om_presence_kind not null,
  occurred_at timestamptz not null,                          -- reloj corregido con clientNow
  client_occurred_at timestamptz,                            -- lo que dijo el teléfono, si difiere
  received_at timestamptz not null default now(),
  radius_m integer check (radius_m between 100 and 2000),    -- radio de la geocerca
  mocked boolean,
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  device_id uuid not null
);
create index om_presence_events_technician_occurred_idx on public.om_presence_events (technician_id, occurred_at);
create index om_presence_events_project_occurred_idx on public.om_presence_events (project_id, occurred_at);
create index om_presence_events_device_idx on public.om_presence_events (device_id);

-- El permiso de ubicación del teléfono de un técnico, cuando cambia.
create table public.om_permission_events (
  id uuid primary key,
  technician_id uuid not null references auth.users (id) on delete restrict,
  state public.om_permission_state not null,
  observed_at timestamptz not null,
  client_observed_at timestamptz,
  received_at timestamptz not null default now(),
  device_id uuid not null
);
create index om_permission_events_technician_observed_idx on public.om_permission_events (technician_id, observed_at);
```

Dos tablas y no una con `kind = 'permiso'` (como decía el diseño): cada una tiene columnas que siempre se llenan, sin
`check` cruzados, y su lista de columnas se congela limpia. Las dos: RLS en la misma migración, inmutabilidad
(`om_forbid_change`) y cadena (`om_ledger_append()`); `revoke insert, update, delete, truncate … from authenticated,
anon`; `alter type public.om_alert_rule add value` de las reglas de presencia de A.3 (en esta migración, porque es
la que trae su consumidor; las funciones que las usan, en `plpgsql`, que no valida el valor al crearse).

| Tabla | `select` |
| --- | --- |
| `om_presence_events` | `technician_id = auth.uid() or public.is_auditor()` (el técnico, por su derecho de acceso; ni la oficina, ni líderes, ni residentes, ni el robot directo) |
| `om_permission_events` | igual |

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `record_presence_events(p_events jsonb) returns table (stored integer, dropped integer, unknown_farms integer)` | `is_om_technician()`; si no, `42501` | ≤ 50 (`22023`). Llaves `id`, `projectId`, `kind`, `occurredAt`, `clientOccurredAt?`, `radiusM?`, `mocked?`, `elapsedMs?`, `bootCount?`, `autoTime?`, `deviceId`; **cualquier otra se ignora**. Descarta (no rechaza): sin id, sin `kind` válido, sin hora, sin `deviceId`, de hace más de 15 días, o de un momento sin términos aceptados (`has_accepted_terms(occurred_at)`). Una granja que no es activa del mismo tipo (`is_test = is_demo_account()`) se descarta y cuenta en `unknown_farms`. Hora > ahora + 10 min → ahora, con el original en `client_occurred_at`. `on conflict (id) do nothing`; un id ajeno no dice de quién es |
| `record_permission_events(p_events jsonb) returns integer` | técnico | ≤ 10; `id`, `state`, `observedAt`, `deviceId`; mismas reglas de hora y términos |
| `presence_audit(p_visit_id uuid) returns jsonb` | `is_auditor()` | Presencia del técnico de la visita ± 2 h, unida en intervalos (A.3), y sus cambios de permiso; `visit_audit` no se reemplaza |
| `farm_timeline(p_project_id uuid, p_from timestamptz, p_to timestamptz, p_limit integer, p_offset integer) returns table (at timestamptz, what text, person_name text, ref_id uuid, detail jsonb)` | `is_auditor()`; rango ≤ 31 días | **La pregunta de una investigación:** «¿quién estuvo en la granja 0054 entre el viernes 6 p. m. y el lunes 6 a. m.?». Une visitas (apertura, cierre), presencias (llegada, salida), reportes de visitantes (B) y alertas de esa granja, en orden. Límite 1–200 |
| `evaluate_presence_alerts(p_from timestamptz, p_to timestamptz) returns table (alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, technician_name text, project_code text, project_name text, at timestamptz, detail jsonb)` | `is_reminder_bot()` | Reglas de presencia de A.3 sobre los intervalos que terminaron en el rango; devuelve las `alta` y `media` sin publicar |
| `evaluate_visitor_presence_alerts(p_from timestamptz, p_to timestamptz) returns table (alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, reporter_name text, project_code text, project_name text, reported_at timestamptz, detail jsonb)` | `is_reminder_bot()` | `visitantes_sin_presencia` (A.3) sobre los reportes de visitantes del rango. Función **nueva**: `evaluate_visitor_alerts` (TOyM.V4) no se reemplaza. La llama el barrido |

**API:** `POST /api/presence-events` (`visits:create`), cuerpo
`PresenceBatchSchema = z.object({ presence: z.array(PresenceEventSchema).max(50), permission: z.array(PermissionEventSchema).max(10), clientNow: IsoDateTime })`
con `.refine` (al menos un elemento); `PresenceEventSchema = z.object({ id: Guid, projectId: Guid, kind: z.enum(PresenceKind), occurredAt: IsoDateTime, radiusM: z.number().int().min(100).max(2000).nullable(), mocked: z.boolean().nullable(), elapsedMs: z.number().int().min(0).nullable(), bootCount: z.number().int().nullable(), autoTime: z.boolean().nullable(), deviceId: Guid })`;
`PermissionEventSchema = z.object({ id: Guid, state: z.enum(PermissionState), observedAt: IsoDateTime, deviceId: Guid })`.
`z.object` por defecto **quita** las llaves desconocidas: una coordenada mandada por error no llega a la base y no
rechaza el lote (rechazarlo lo dejaría atascado en la bandeja). Respuesta `{ stored: number; dropped: number }`.

**Quién lee:** el técnico lo suyo (tabla); auditoría todo (`presence_audit`, `farm_timeline`, tabla); la oficina, los
líderes, los residentes y el robot, nada directo (el robot evalúa con funciones `security definer`).

**Retención:** 24 meses, como las lecturas (`OM_FIX_RETENTION_MONTHS`; diseño §12.1, con la purga que allí se
diseña). Son datos personales derivados de la ubicación (qué granja y a qué hora), aunque no lleven coordenadas.

**Pruebas** (`access.sql`, bloques 118–119 reescritos; nombres nuevos):

- `118. presence is a fact the technician sends, once, and nobody else reads`: Olivo guarda llegada y salida; el
  mismo id dos veces → una fila; una llave `latitude` en la entrada no aparece en la fila; un evento de antes de
  aceptar los términos se descarta; una granja de prueba con cuenta normal → `unknown_farms`; Otto no lee los de
  Olivo; Inés sí; Gina (oficina sin bandera), Fabio (líder), Ana (residente) y `anon`: 0 filas; `update`/`delete`
  fallan; la cadena verifica.
- `119. presence rules fire at their thresholds and a crew mate or a justification lowers them` (A.3): 10 min
  adentro sin visita → `presencia_sin_visita` media, 9 min → nada; con visita propia que se cruza (± 30 min) → nada;
  con visita abierta de Otto ahí → baja; salida y llegada a 4 min se unen en un intervalo; de noche → alta; con una
  revisión «justificada» de esa granja hace 80 días → baja, hace 100 → alta; `permiso` de `siempre` a `negado` →
  `permiso_retirado` baja, y la segunda vez en 30 días → media.
- `web/server/api/presence-events.test.ts`: `a coordinate sent by mistake is stripped before the database`; `an
  empty batch is refused`.
- `__tests__/onsite/visits/presence.test.ts`: `a pass-by under two minutes is never sent`; `the arrival carries the
  time of entry`; `no coordinate is ever written to onsite.db`; `the refresh region never leaves the phone`.

## A.3 Reglas de alerta (reemplaza diseño §10 y la tabla de TOyM.7)

Las reglas de distancia (`lejos_de_la_granja`, «a 3,4 km», «precisión 12 m») desaparecen: no hay distancias. Las
nuevas usan solo filas de visita, cierres, el `place`/`status`/`mocked`/reloj de las lecturas, presencias, horas,
zonas, revisiones de la visita y reportes de visitantes. Una alerta sigue siendo **una pregunta para auditoría, no
una prueba**. Las reglas viven en la base (`evaluate_visit_alerts`, `sweep_om_visits`, `evaluate_presence_alerts`,
`evaluate_visitor_alerts`), con sus constantes nombradas en comentarios del SQL y fijadas en sus bordes por
`access.sql`.

**Constantes**

| Constante | Valor | Para qué |
| --- | --- | --- |
| `OM_REPORT_GRACE_HOURS` | 2 h | `sin_reporte`, contadas desde que el cierre **llegó al servidor** |
| `OM_REPEAT_COUNT` · `OM_REPEAT_DAYS` | 2 · 14 días | Escalar por repetición (`sin_reporte`, `sin_cerrar`) |
| `OM_AUTO_CLOSE_HOURS` · `OM_LONG_VISIT_HOURS` | 12 h · 8 h | Sin cambios |
| `OM_HIGH_MIN_AWAY_READINGS` · `OM_INDEPENDENT_FIX_MINUTES` | 2 · 2 min | Alta por lugar: dos lecturas `fuera` independientes |
| `OM_POINT_CONFIRM_DAYS` | 180 días | Punto de Solarverso «confirmado» si hubo un `en_granja` en ese plazo |
| `OM_DOUBTFUL_POINT_VISITS` · `OM_DOUBTFUL_POINT_TECHNICIANS` · `OM_DOUBTFUL_POINT_DAYS` | 3 · 2 · 30 días | `punto_dudoso` |
| `OM_NIGHT_FROM_HOUR` · `OM_NIGHT_UNTIL_HOUR` · `OM_NIGHT_MIN_MINUTES` | 20 · 5 · 30 min | Noche (Bogotá) y cuánto de la visita debe caer en ella para ser alta |
| `OM_WORK_FROM_HOUR` · `OM_WORK_UNTIL_HOUR` | 6 · 18, lunes a sábado | Bordes de jornada (baja) |
| `OM_CLOCK_ALERT_MINUTES` | 10 min | Desfase y salto de reloj |
| `OM_LATE_FLAG_HOURS` · `OM_LATE_ALERT_HOURS` | 1 h · 24 h | Sin cambios |
| `OM_PRESENCE_MIN_MINUTES` · `OM_PRESENCE_MERGE_MINUTES` · `OM_PRESENCE_VISIT_GRACE_MINUTES` | 10 · 5 · 30 min | Presencia: mínimo, unión de saltos, holgura alrededor de una visita |
| `OM_JUSTIFIED_DAYS` | 90 días | Una justificación de auditoría baja la presencia repetida |
| `OM_PERMISSION_REPEAT_DAYS` | 30 días | `permiso_retirado` repetido |
| `OM_VISITOR_NEARBY_HOURS` · `OM_PLATE_REPEAT_DAYS` · `OM_GEOFENCE_ALIVE_DAYS` | 2 h · 30 días · 7 días | Reglas de visitantes (B) |

**Definiciones que usan las reglas**

- **Lectura usable:** `status = 'ok'`, `mocked is not true` y `place in ('en_granja', 'cerca', 'otra_granja', 'fuera')`.
  **Una lectura simulada nunca cuenta como presencia ni confirma un punto.**
- **Presencia probada en la visita:** una lectura usable `en_granja`, o (OyM 2) un intervalo de presencia del técnico
  en esa granja que se cruza con `[opened_at − 30 min, closed_at + 30 min]`. Con presencia probada, **ninguna** regla
  de lugar se evalúa para esa visita.
- **Punto confirmado:** existe una lectura usable `en_granja` de **cualquier** visita a esa granja tomada después del
  `set_at` de su punto efectivo (`om_farm_points`); si el punto es el de Solarverso, en los últimos 180 días. Un punto
  que nadie ha confirmado no puede dar una alerta alta de lugar.
- **Intervalo de presencia:** una `llegada` y la `salida` siguiente del mismo técnico en la misma granja; una salida y
  una llegada a menos de 5 min se unen; una llegada sin salida termina en la siguiente llegada a otra granja o a las
  12 h.
- **Justificada:** la última revisión de una alerta de la misma regla de presencia, del mismo técnico y la misma
  granja, en los últimos 90 días, es `justificada`.
- **Hora de algo:** siempre la corregida (`opened_at`, `captured_at`, `occurred_at`, `reported_at`), nunca
  `received_at`.

**Las reglas**

| Regla (`AlertRule`) | Etiqueta | Sujeto · entradas | Condición exacta | Severidad | ¿Puede acusar a un inocente? |
| --- | --- | --- | --- | --- | --- |
| `sin_reporte` | «Visita sin reporte» | Visita · cierre, archivos, texto | Cierre `tecnico` o `siguiente_visita`; `closing.received_at + 2 h < now`; la visita no tiene archivos ni texto | **media**; **alta** si el técnico tiene ≥ 2 `sin_reporte` más en los 14 días anteriores | Un olvido sí; por eso una sola es media. El cierre sale de la bandeja **después** de los archivos (TOyM.9) y la gracia cuenta desde su llegada al servidor: una visita sin señal no sale «sin reporte». El cierre `automatico` no entra aquí (el teléfono puede tener audios sin enviar): lo cubre `sin_cerrar` |
| `sin_cerrar` | «Visita sin cerrar (se cerró sola)» | Visita · cierre | Cierre `automatico` | **baja**; **media** si hay ≥ 2 más en 14 días | Olvidar cerrar es común; solo el patrón sube (antes era media siempre) |
| `fuera_de_la_granja` | «Ninguna lectura en la granja» | Visita · lecturas, presencia, puntos | Visita cerrada y publicada (o 26 h después del cierre); ≥ 1 lectura usable `fuera`; sin presencia probada | **baja** con una `fuera`; **media** con ≥ 2; **alta** solo si, además: ≥ 2 `fuera` tomadas con ≥ 2 min de diferencia, **al menos una `durante`**, ninguna lectura usable `cerca` ni `otra_granja`, punto confirmado y sin `punto_dudoso` abierto en la granja | Abrir en la vía antes de llegar y cerrar después de salir da dos `fuera` sin estar mal: es media, no alta. La alta exige una lectura **durante** la visita, con la app en pantalla, fuera de toda granja, y un punto que alguien ya confirmó. **Una sola lectura nunca da alta** |
| `en_otra_granja` | «En otra granja» | Visita · lecturas, `projects.site_group` | ≥ 1 lectura usable `otra_granja`; sin presencia probada | **media**; **baja** si la otra granja comparte `site_group` con la de la visita. **Nunca alta** | Elegir la vecina en la lista. En el mismo terreno es casi seguro eso |
| `sin_ubicacion` | «Sin ubicación» | Visita · lecturas | Visita cerrada; la granja tiene punto; ninguna lectura usable y sin presencia probada. Detalle: cuántas `sin_permiso`, `gps_apagado`, `sin_lectura`, imprecisas (`ok` + `sin_ubicacion`) y simuladas | **media, nunca más** | Batería, GPS apagado, cielo tapado, teléfono viejo: es una pregunta |
| `granja_sin_punto` | «Granja sin punto» | Granja | Visita a una granja cuyas lecturas son todas `granja_sin_punto` | baja | No mira a nadie |
| `ubicacion_simulada` | «Ubicación simulada» | Visita (o llegada, en OyM 2) · `mocked` | Lecturas de la visita, o eventos de presencia, con `mocked = true` | **media** con una; **alta** con ≥ 2 en la misma visita (o el mismo intervalo) | Algunos receptores GNSS externos y apps de «mejorar el GPS» usan el proveedor simulado; una sola no alcanza para alta |
| `reloj_corrido` | «Reloj del teléfono corrido» | Visita · `client_*`, `elapsed_ms`, `boot_count`, `auto_time` | (a) algún `client_*` de la visita, su cierre o sus lecturas a > 10 min de la hora corregida; (b) **salto**: dos lecturas con el mismo `boot_count` cuya diferencia en hora del teléfono (`coalesce(client_captured_at, captured_at)`) y en `elapsed_ms` se separa > 10 min (la hora se movió a mano entre las dos); (c) `auto_time = false` | **media** por (a) o (b); **baja** por (c) sola. Detalle: `reason` ∈ `desfase`, `salto`, `hora_manual` | Batería muerta (atrasa), hora puesta a mano en teléfonos baratos: por eso (c) sola es baja |
| `fuera_de_horario` | «Fuera de horario» | Visita · horas, revisión | Abrió entre las 20 y las 5, o ≥ 30 min de la visita cayeron en ese rango → **alta**; igual pero con `motivo.tipo = emergencia` en la última revisión → **media**; menos de 30 min de noche, o domingo, o 5–6 / 18–20 → **baja** | alta / media / baja | Una visita que se alarga pasadas las 8 p. m. no es sospechosa (baja). Una emergencia de noche es trabajo (media, sigue llegando). 18–20 es jornada normal de O&M (era media) |
| `enviada_tarde` | «Llegó tarde al servidor» | Visita | `received_at − opened_at > 24 h` | baja | Sin señal en zona rural |
| `visita_larga` | «Visita muy larga» | Visita | `closed_at − opened_at > 8 h`, cierre no `automatico` | baja | — |
| `material_retirado` | «Material retirado» | Visita · revisión | Última revisión con `removed_items > 0` | media | Cambiar un módulo es trabajo: es para cruzarlo con lo que falta |
| `robo_reportado` | «Robo o faltante reportado» | Visita · revisión | Última revisión con `reported_theft` | alta | No acusa a quien lo reporta (`technician_id` —hoy `person_id`— va nulo: es un hecho de la granja) |
| `fuera_de_su_zona` | «Fuera de su zona» | Visita | `in_my_regions = false` | baja | Reemplazos |
| `punto_cambiado` | «Punto de granja cambiado» | Punto | Cada fila nueva de `om_farm_points` | media | Mira al admin que lo cambió, con su motivo escrito |
| `punto_dudoso` | «¿Punto de la granja equivocado?» | Punto efectivo (o la granja, si es el de Solarverso) | En 30 días, ≥ 3 visitas de ≥ 2 técnicos a esa granja, cada una con ≥ 1 lectura usable `fuera` o `cerca` y ninguna `en_granja` | media | No mira personas. Mientras esté abierta, las alertas de lugar de esa granja son media como máximo y llevan «Ojo: el punto de esta granja puede estar mal.» |
| `presencia_sin_visita` (OyM 2) | «En la granja sin visita» | Intervalo (sujeto: id de la llegada) | Intervalo ≥ 10 min, de día, sin visita propia en esa granja que se cruce con `[llegada − 30 min, salida + 30 min]` | **media**; **baja** si otro técnico tenía visita abierta ahí en ese tiempo (cuadrilla), o si está justificada | Vive o almuerza junto a la granja; carro compartido. Una pasada por la vía no llega al servidor (< 2 min) |
| `presencia_nocturna` (OyM 2) | «En la granja de noche» | Intervalo | ≥ 10 min del intervalo entre las 20 y las 5, sin visita propia que se cruce | **alta**; **media** con cuadrilla; **baja** si está justificada | Quien vive al lado: la primera es alta y la revisa auditoría; si la justifica, las de los 90 días siguientes en esa granja son bajas |
| `permiso_retirado` (OyM 2) | «Permiso de ubicación retirado» | Evento de permiso | De `siempre` a otro estado | **baja**; **media** si es el segundo en 30 días | iOS pregunta solo «¿seguir permitiendo?» y Android reinicia permisos de apps poco usadas (era media) |
| `desconocidos` (B) | «Personas desconocidas en la granja» | Reporte de visitantes | `flagged_unknown` (tocó «HAY DESCONOCIDOS») o la última revisión con `unknown_people` | **alta**, al instante | No mira a quien reporta. Sobre los terceros: una falsa alarma se cierra como «falsa alarma» |
| `visitantes_de_noche` (B) | «Visitantes de noche» | Reporte | `reported_at` entre las 20 y las 5 | **alta** si `not_expected` o `unknown_people`; **media** si no | Policía de ronda, emergencia del operador de red: media |
| `material_sale` (B) | «Visitantes sacaron material» | Reporte · revisión | Última revisión con `materials_out` | **alta** si `not_expected` o `unknown_people`; **media** si no | El operador de red retira un medidor viejo: una pregunta, media |
| `visitantes_sin_tecnico` (B) | «Visitantes en una granja en operación sin O&M» | Reporte · visitas | Granja `in_operation`; ninguna visita de O&M abierta ahí entre `reported_at − 2 h` y `+ 2 h`; no lo reporta un técnico desde una visita | **media** si `not_expected`; **baja** si no | Pregunta por el acceso a la granja, no por una persona |
| `placa_repetida` (B) | «La misma placa en otra granja» | Reporte · placas | Una placa de un reporte `not_expected` o `unknown_people` aparece en un reporte de **otra** granja en los 30 días anteriores | media | Contratistas que rotan: si eran esperados, no cuenta |
| `visitantes_sin_presencia` (B + OyM 2) | «Reportó visitantes sin estar en la granja» | Reporte · visita, presencia | Lo reporta un técnico; sin presencia probada suya en esa granja ± 2 h (visita con `en_granja` o intervalo); su teléfono envió presencias en los 7 días anteriores; la revisión no dice `fuente = me_contaron` | **baja** (solo resumen) | Le avisaron por teléfono (`me_contaron`) o las geocercas fallan (por eso exige presencias recientes). Inventar visitantes para tapar un faltante es lo que busca, y por eso solo pregunta |
| `cara_no_coincide`, `sin_cara` (TOyM.21) | Sin cambios | | | | |

**El tipo, completo y por migración** (TOyM.7 crea el tipo; las demás agregan con `alter type … add value` en la
migración que trae su consumidor):

```sql
-- 20261202040000_oym_alerts (TOyM.7)
create type public.om_alert_rule as enum (
  'sin_reporte', 'sin_cerrar', 'fuera_de_la_granja', 'en_otra_granja', 'sin_ubicacion', 'granja_sin_punto',
  'ubicacion_simulada', 'reloj_corrido', 'fuera_de_horario', 'enviada_tarde', 'visita_larga',
  'material_retirado', 'robo_reportado', 'fuera_de_su_zona', 'punto_cambiado', 'punto_dudoso');
-- 20261202045000_oym_visitor_alerts (TOyM.V4): 'desconocidos', 'visitantes_de_noche', 'material_sale',
--   'visitantes_sin_tecnico', 'placa_repetida'
-- 20261202050000_oym_presence (TOyM.18): 'presencia_sin_visita', 'presencia_nocturna', 'permiso_retirado',
--   'visitantes_sin_presencia'
-- 20261202060000_oym_face_checks (TOyM.21): 'cara_no_coincide', 'sin_cara'
```

**`om_alerts` gana una columna antes de su primer `apply`** (tabla encadenada: no se le puede agregar después):

```sql
create table public.om_alerts (
  id uuid primary key default gen_random_uuid(),
  rule public.om_alert_rule not null,
  severity public.om_alert_severity not null,
  subject_id uuid not null,            -- visita, punto, granja, llegada o reporte de visitantes
  visit_id uuid references public.om_visits (id),
  project_id uuid references public.projects (id),
  technician_id uuid references auth.users (id),   -- solo si la regla mira la conducta de un técnico (construido como person_id, con occurred_at: «Como se construyó» 16)
  visitor_report_id uuid references public.om_visitor_reports (id),   -- NUEVA (B)
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 4096),
  raised_at timestamptz not null default now(),
  unique (rule, subject_id)
);
create index om_alerts_visitor_report_idx on public.om_alerts (visitor_report_id);
```

Por eso las migraciones de visitantes (`20261202034000` el bucket, `20261202035000` las tablas) van antes de `040000` (alertas) y de `045000` (alertas de visitantes, TOyM.V4): la llave foránea necesita la tabla.

**Cuándo se evalúa**

| Momento | Reglas |
| --- | --- |
| Al abrir una visita (`POST /api/visits`) | Solo las que no dependen del resto: `fuera_de_horario` por la apertura, `fuera_de_su_zona`, `reloj_corrido` (a) de la apertura |
| Al publicar la visita | Todas las de visita |
| Barrido de las 5:30 a. m. | Cierra a las 12 h; todas las de visita para las cerradas en 26 h; `punto_dudoso`, `granja_sin_punto`; las de presencia del día anterior (OyM 2); las de visitantes del día anterior que piden cruces (`placa_repetida`, `visitantes_sin_presencia`) |
| Al crear un reporte de visitantes | `desconocidos` si viene marcado; `visitantes_de_noche` |
| Al publicar un reporte de visitantes o su salida | Todas las de visitantes |

Como `unique (rule, subject_id)` hace que la primera inserción quede, **las reglas que miran todas las lecturas
(`fuera_de_la_granja`, `en_otra_granja`, `sin_ubicacion`, `ubicacion_simulada`) nunca se evalúan con la visita
abierta**: se evalúan una vez, completa. El escalado por repetición se calcula al insertar.

**Entrega.** `alta` y `media`: al canal privado (`#oym-seguridad`, ≤ 3 personas) en cuanto se evalúan. `baja`:
solo en el resumen diario. Todas: en «Integridad». Granjas de prueba: se evalúan, nunca se publican. Ninguna alerta
le llega al técnico ni a quien reporta. `desconocidos` además deja su aviso en el hilo de la granja (B.4), que no es
una alerta sino el reporte mismo.

**Mensaje** (reemplaza el ejemplo de diseño §9.4; sin coordenadas ni distancias):

```
🚨 **Alerta O&M · alta** — Ninguna lectura en la granja
Juan Pérez · 0054 · Magangué Occidente · visita del lunes 1 de diciembre, 8:12 a. m.
3 lecturas fuera de toda granja (apertura, durante y cierre); ninguna en la granja.
Revísala en Klima Onsite → Integridad.
```

`AlertDetail` (TOyM.7) pierde `distanceM` y `accuracyM` y queda, por regla: `{ away, near, otherFarm, unusable,
kinds }` (lugar), `{ otherFarmCode, sameTerrain }`, `{ reason, skewMinutes }` (reloj), `{ hours }`, `{ nightMinutes,
emergency }`, `{ pointMayBeWrong, pointUnconfirmed }`, `{ count }` (repetición), `{ plates, groups }` (visitantes).

**Pruebas que cambian** (TOyM.7, bloque 113; nombres nuevos, uno por borde):
`one away reading is low, two are medium, and high needs one during the visit`; `an away reading never weighs
against a visit with presence proven`; `a mocked reading is never presence`; `an unconfirmed point never gives a
high place alert`; `a doubtful point caps place alerts at medium`; `otra_granja on the same terrain is low and never
alta`; `no usable reading is sin_ubicacion and never more than medium`; `a clock jump between two readings is
reloj_corrido and a manual clock alone is low`; `a visit that runs 29 minutes into the night is low, 30 is high, and
an emergency is medium`; `a second missing report in 14 days is still medium and the third is high`; `an
auto-closed visit is never sin_reporte`; `the grace counts from when the closing arrived`.

**Como se construyó (TOyM.7; lo que difiere de lo de arriba, o lo decide donde calla, siempre hacia «nunca
acusar»).**

1. **La severidad sube agregando una fila:** `unique (rule, subject_id, severity)` en lugar de
   `unique (rule, subject_id)`. Una evaluación posterior que sabe más agrega la fila más alta; nunca se agrega una más
   baja después de una más alta, y nada se cambia ni se borra. La severidad de una alerta es la de su fila más alta;
   lo que se publica y `om_alerts_between` muestran solo esa.
2. **`fuera_de_horario` al abrir** da a lo sumo **media** (todavía no se sabe si fue emergencia; llega igual al canal
   al instante); la **alta** llega al publicar o en el barrido si la última revisión que no falló no dice
   emergencia. Con reporte y sin revisión legible: «no se sabe» → media; sin reporte: alta.
3. **El fin de una visita cerrada por `siguiente_visita` o `automatico`** es lo último que registró el teléfono
   (lectura, archivo o texto), nunca la cota: no la alarga ni la mete en la noche (y el detalle dice
   `inferredEnd`).
4. **Las reglas que leen todas las lecturas** (`fuera_de_la_granja`, `en_otra_granja`, `sin_ubicacion`,
   `granja_sin_punto`, `ubicacion_simulada`) solo corren con la visita completa: publicada, o 26 h después de que su
   cierre **llegó al servidor**. El barrido vuelve a evaluar las visitas cuyo cierre llegó en las últimas 72 h.
5. **Un punto corregido después de la visita** también tapa sus alertas de lugar en media (el anterior
   probablemente estaba mal), igual que un `punto_dudoso` abierto. Un `punto_dudoso` deja de tapar cuando auditoría
   lo revisa como «falsa alarma».
6. **`en_otra_granja` con una granja que el servidor no reconoce** (el id se descartó: catálogo viejo): **baja**.
7. **`sin_ubicacion` sin ninguna lectura** (no llegó ninguna): media, con el detalle en ceros. **«La granja no tiene
   punto» dicho de una granja que tenía un punto corregido** en ese momento: `sin_ubicacion` media con
   `farmWithoutPoint`; de una granja con solo el punto de Solarverso (cuya historia no se guarda) queda como pista en
   `visit_audit`, porque no se puede saber si el teléfono lo tenía.
8. **Pistas de catálogo viejo o manipulación** (`om_fix_hints`): un radio distinto del que tenía la granja nombrada
   en ese momento (la de la visita para `en_granja` y `fuera`; la otra cuando se nombra; se saltan la otra granja
   descartada y el `cerca` sin otra, que no se distinguen) y «sin punto» con punto corregido. Van en el detalle de
   `fuera_de_la_granja` (`staleCatalog`) y en `visit_audit`; nunca alertan solas.
9. **Granjas inactivas:** ninguna regla de lugar ni `punto_dudoso` (sí las del teléfono, el reloj, las horas y el
   reporte). **`punto_cambiado`:** sin técnico; el detalle trae quién lo cambió, el radio y el motivo; el mensaje no
   dice el radio.
10. **Robo y material** leen cualquier revisión que no falló (nota del plan); **emergencia**, la última que no falló.
11. **Sin `p_now`:** el reloj que decide es siempre el del servidor (`report_clock()`), nunca el del robot.
12. **Más funciones que las de arriba:** `om_visits_to_evaluate`, `evaluate_farm_alerts`, `unposted_om_alerts`,
    `claim_om_posts` / `release_om_posts` (reclamos antes de publicar, como los recordatorios),
    `record_om_alert_post`, `record_om_daily_post`, `om_last_published_head`, `verify_om_ledger_since`,
    `om_day_summary`, `visits_to_publish`; para auditoría, `om_alerts_between`, `review_om_alert` y `visit_audit`
    (TOyM.8 hace sus rutas). Tablas además de `om_alerts` y `om_alert_reviews` (encadenadas): `om_alert_posts` y
    `om_daily_posts` (de solo agregar, sin cadena) y `om_post_claims` (la única que cambia: reclamos).
13. **La verificación diaria es incremental:** desde la última cabeza publicada entera (primero comprueba que ese
    eslabón conserva el hash publicado), hasta 5.000 eslabones por corrida, y compara filas con eslabones en cada tabla
    encadenada. Límite honesto: una fila cambiada por detrás de los disparadores **antes** de esa cabeza solo la
    encuentra `verify_om_ledger()` entero (auditoría, en Integridad). La cabeza sale cada día con su hash completo;
    si no cuadra, sale dónde no cuadra («Avisa a jurídica.») y se registra sin eslabón, para que el día siguiente vuelva
    a empezar desde la última entera.
14. **Las conclusiones de auditoría** son las tres del plan (`justificada`, `sospechosa`, `falsa_alarma`), cada una con
    nota; «vista» no es una conclusión.
15. **Pruebas:** `access.sql`, bloques 113–117d (TOyM.8 numera el suyo desde 117e).

**Corrección 1 de TOyM.7 (revisión; migración `040000` corregida en su sitio: nunca se aplicó).**

16. **Columnas antes de congelar:** `om_alerts.technician_id` pasa a **`person_id`** (la presencia cubrirá a cualquier
    rol) y entra **`occurred_at`** (cuándo pasó el hecho: la apertura de la visita para sus reglas, el `set_at` del punto
    para `punto_cambiado`, la última visita para `punto_dudoso`); `raised_at` sigue siendo cuándo la levantó la base.
    Las funciones devuelven `person_name`.
17. **El fin inferido sale solo de LECTURAS** (no de textos ni notas de voz, que se hacen en cualquier parte y después),
    y **los minutos de noche hasta un fin no probado en la granja dan a lo sumo media** (fin inferido, o un cierre del
    técnico cuya lectura `cierre` no fue un `en_granja` usable); abrir de noche sigue siendo alta. El detalle trae
    `endUnproven` y `boundNightMinutes` (los minutos hasta la cota: para auditoría, nunca en la severidad).
18. **«Publicada» sola ya no es «completa»:** para un cierre del técnico hace falta además su lectura `cierre` (o las
    26 h); un cierre del servidor espera solo las 26 h. Requisito para el teléfono en TOyM.13/15: el cierre no sale
    antes de encolar su lectura. El barrido reevalúa los cierres de los últimos **7 días** (antes 72 h).
19. **Un motivo de punto relleno de espacios** ya no suprime nada: `om_farm_points` guarda el motivo recortado y cortado
    a 300 (disparador nuevo), la alerta lo recorta igual, `om_raise_alert` deja fuera con aviso una fila que su tabla
    rechace, y el pase de granjas aísla cada punto y cada granja.
20. **Quien reporta** solo se nombra en `robo_reportado`; `punto_dudoso` y los demás hechos de una granja no nombran a
    nadie.
21. **Las alertas al abrir y al publicar corren después de responder** (corrección 2; la 1 las esperaba 1,5 s fijos, y
    se quitó): la petición responde de inmediato y entrega la evaluación a la plataforma (`afterResponse` →
    `event.waitUntil`), que en Vercel es su propio `waitUntil` de `@vercel/functions` (plugin
    `server/plugins/vercel-wait-until.ts`; Nitro no lo conecta solo). La respuesta, sus errores y su tiempo no dependen
    de las alertas; fuera de Vercel corre sin esperar, con sus errores registrados; el barrido sigue de respaldo. El
    reclamo guarda el mensaje una vez publicado y solo se devuelve si el envío falló: la petición y el barrido nunca
    publican dos veces.
22. **Un hilo que rechaza al bot no frena la cola:** se anota (`om_thread_refusals`, de solo agregar, la leen los
    auditores), sus visitas esperan 1, 2, 4 y luego cada 8 días, un hilo nuevo se intenta de una vez, y el barrido pasa
    de página (hasta 3).
23. **Auditoría:** una auditora no revisa una alerta sobre sí misma (`42501`); la revisión que cuenta en
    `om_alerts_between` es la de la fila mostrada (revisar la media no cierra su escalada a alta); `visit_audit` separa
    las granjas de prueba como la lista; una alerta sin granja también se publica.
24. **Menores:** `sin_ubicacion` pide un punto **en el momento** de la visita (no uno puesto después); el conteo de
    filas contra eslabones es una sola pasada por el registro; si nunca se publicó una cabeza y la comprobación no
    termina, el barrido avisa que está atascada; el canal privado no puede ser el hilo de una granja (`claim_om_posts`
    lo rechaza); una fila de alerta que el código no entiende se salta sola; las tres funciones de hora son `stable`.
25. **Decisiones del dueño tomadas del lado que no acusa** (para que las confirme): un cierre tocado en casa después de
    una visita de día es media, no alta (17); un correctivo de noche cuenta como urgente, igual que una emergencia
    (media); el olvido habitual de cerrar sube a media una vez cada 14 días, no en cada visita; los minutos de noche que
    daría la cota van en el detalle sin subir la severidad.

**Corrección 2 de TOyM.7 (segunda revisión; migración `040000` corregida en su sitio).**

26. **La espera del hilo que rechaza al bot no desborda:** 1, 2, 4 y luego 8 días salen de una tabla acotada
    (`(array[1, 2, 4, 8])[least(rechazos, 4)]`), nunca de una potencia convertida a entero (a los 32 rechazos
    desbordaba y detenía toda la publicación del robot). Y cuenta rechazos **seguidos**: los anteriores a la última
    publicación en esa granja no cuentan.
27. **El resumen del día cuenta las alertas sin granja.**
28. **El motivo de un punto solo se recorta de espacios:** uno de más de 300 caracteres se sigue rechazando, como antes
    (no se corta en silencio). El recorte de espacios basta para lo que pedía la corrección 1.
29. **La llave `emergency` del detalle de `fuera_de_horario` se llama `urgentMotive`** (emergencia o correctivo).
30. **El pase de granjas devuelve cuántos puntos o granjas dejó fuera** (`raised`, `skipped`), y el barrido lo registra.


## A.4 Qué ven la oficina y auditoría

| Quién | Ve | No ve |
| --- | --- | --- |
| **Técnico** | Sus visitas y reportes en «Hoy»; sus reportes de visitantes (B) | En pantalla, nada de lugar, presencia ni alertas (diseño §4.5, sin cambios). Su derecho de acceso a sus hechos de lugar lo ejerce por `{CORREO_DATOS}`; la base ya se los deja leer (RLS) |
| **Oficina** (`visits:read`, `visitors:read`: admin, coordinación, calidad) | Visitas (granja, técnico, llegada, salida, reporte, chips); reportes de visitantes con nombres y placas tal como se dijeron, fotos y salida; búsqueda por placa (B.4) | Lecturas, presencia, permisos, alertas, cadena, lo que dijo el teléfono (su hora, su equipo) |
| **Auditoría** (oficina con `auditor: true`, ≤ 3) | Todo lo de la oficina, más: el hecho de cada lectura, la presencia en intervalos, los cambios de permiso, las alertas con sus revisiones, la **línea de una granja** (`farm_timeline`) y la cadena | Coordenadas: no existen |
| **Líder regional** | Nada de O&M ni de visitantes en la app (lee los hilos de Discord de su zona, que no llevan nombres ni placas de visitantes) | — |
| **Residente** | Sus propios reportes de visitantes | Los de los demás |

**Detalle de una visita para auditoría** (`VisitAuditScreen`, reemplaza las líneas de diseño §11):

```
│ Abrió 8:12 a. m. · fuera de toda granja │ 18
│ Durante: 3 lecturas · 2 en la granja ·  │
│ 1 cerca                                 │
│ Cerró 10:47 a. m. · en la granja        │
│ Presencia: llegó 8:05 · salió 10:55     │ (OyM 2)
│ Radio con que juzgó el teléfono: 300 m  │
│ Punto: de Solarverso · confirmado por   │
│ una visita el 28 de noviembre           │
│ Lo calcula el teléfono: uno alterado    │ 18 tintaSuave, siempre
│ puede mentir.                           │
```

Etiquetas del hecho (`PLACE_LABELS`, `web/app/features/visits/labels.ts`): `en_granja` «en la granja»; `cerca` «cerca
de la granja» (con otra: «cerca de 0055 · Magangué Occidente 2»); `otra_granja` «en otra granja: 0055 · Magangué
Occidente 2»; `fuera` «fuera de toda granja»; `sin_ubicacion` «sin ubicación» más el motivo: «sin permiso», «GPS
apagado», «sin respuesta en 20 s» o, con `status = ok`, «lectura muy imprecisa»; `granja_sin_punto` «la granja no
tiene punto». Siguen igual: «Llegó al servidor 9 h después», «Hora del teléfono: 18 min atrasada» (y «La hora se
cambió a mano durante la visita» para el salto), «Ubicación simulada: sí» solo si lo es, el teléfono y si lo usó
otro técnico.

**Desaparece** «Ver en el mapa» del detalle de auditoría (no hay lectura que poner); queda en «Puntos de las
granjas» del admin, para el punto y su radio.

**Nuevo para auditoría: «Línea de la granja»** (Más → Integridad → «Línea de una granja»): elige granja y rango (≤ 31
días; por defecto las últimas 72 h) y muestra, en orden, aperturas y cierres de visitas, llegadas y salidas,
reportes de visitantes y alertas, cada uno con su persona. Es la vista para el día después de un robo.

## A.5 Términos: texto nuevo (reemplaza diseño §13)

La cláusula de ubicación del técnico decía «Klima Onsite lee la ubicación de tu teléfono…» y «no tus puntos de
ubicación»: ya no es verdad que la empresa los tenga. Se reescribe para decir lo que pasa ahora, y se agrega la
cláusula de quien reporta visitantes (B.2). Nada está publicado (no hay fila en `terms_versions`), así que no hay
nadie a quien pedirle aceptar de nuevo: cambian `TERMS_VERSION` (borrador `'2026-12-02'`; jurídica pone la fecha
de aprobación en TOyM.10) y, con el texto, su hash. Se corrige también un error del texto anterior: decía que los
líderes regionales ven las visitas, y no las ven (diseño, decisión 9). Siguen las llaves `{NIT}`, `{CORREO_DATOS}`
y `{URL_POLITICA}`, y la prueba que impide publicar con llaves sin llenar.

> **Términos y condiciones de Klima Onsite**
> Versión del 2 de diciembre de 2026
>
> Klima Onsite es la app de SOLENIUM S.A.S. (NIT {NIT}) para el trabajo en las obras y granjas solares: reportes de
> obra, visitas de operación y mantenimiento (O&M), reportes de visitantes, avisos de la oficina y asistencia. Aquí
> te contamos qué datos tuyos usamos, para qué, quién los ve, cuánto tiempo los guardamos y qué derechos tienes.
>
> **1. Qué datos usamos.** Tu nombre, tu correo y tu rol en la empresa. Lo que grabas, escribes y fotografías en
> la app. La hora de cada cosa, según la app y según tu teléfono. El sistema del teléfono, la versión de la app y
> un número al azar que identifica este teléfono para la app.
>
> **2. Tu ubicación.**
>
> *Si eres técnico de O&M:* Klima Onsite usa la ubicación de tu teléfono dentro del mismo teléfono, para saber si
> estás en una de las granjas de la empresa, y le envía a la empresa solo ese resultado: en qué granja estabas (o
> que estabas cerca de una, o en ninguna, o que no se pudo saber) y a qué hora. Tus coordenadas, tu recorrido y
> dónde estás fuera de las granjas no salen del teléfono: no las enviamos ni las guardamos. La app mira la
> ubicación solo en estos momentos: cuando abres una visita, cada 10 minutos mientras la visita está abierta y
> tienes la app en pantalla, y cuando la cierras. Si lo permites, también sabe cuándo llegas a una granja de la
> empresa y cuándo sales de ella, aunque la app esté cerrada; para eso el teléfono vigila solo las granjas, no tu
> camino, y solo mientras tengas tu sesión de O&M abierta. Guardamos también si el teléfono tenía la ubicación
> apagada o sin permiso, si la ubicación parecía simulada y si la hora del teléfono no cuadra con la nuestra. Lo
> usamos para comprobar que cada visita se hizo en la granja que dice y cuánto duró, para saber quién estuvo en
> cada granja y cuándo, y para cuidar los equipos de las granjas. Si algo no cuadra —por ejemplo, una visita sin
> estar en la granja, estar en una granja de noche o una visita sin reporte—, lo revisa un grupo de máximo tres
> personas de la empresa, que puede pedirte que lo expliques; una alerta no es una sanción, y antes de cualquier
> decisión se te escucha. La oficina ve tus visitas y tus reportes, no en qué granja estaba tu teléfono ni cuándo
> llegaste o saliste. La app no te vuelve a mostrar nada de esto en pantalla, pero tu teléfono sí puede avisarte
> que usa la ubicación: un ícono, un mensaje del sistema o una pregunta para seguir permitiéndolo. Es normal y no
> lo escondemos.
>
> *Si eres residente de obra o tienes una obra asignada:* Klima Onsite lee la ubicación de tu teléfono cuando abres
> la app (como máximo una vez cada 10 minutos) y mientras grabas o tomas fotos de un reporte, para saber si el
> reporte se hizo en la obra. Solo la oficina lo ve. Con la app cerrada no la lee.
>
> *Si trabajas en la oficina sin obra asignada:* Klima Onsite no lee tu ubicación.
>
> *Asistencia con tu cara:* tiene su propia autorización, que firmas en la asistencia. Tu cara no sale del teléfono
> hacia Klima Onsite.
>
> **3. Si reportas visitantes.** Cuando llega gente a una granja o a una obra —contratistas, el operador de red,
> autoridades, el dueño del terreno o vecinos, proveedores, o personas que no conoces—, puedes reportarlo en la app.
> Cuenta solo lo necesario: de qué empresa o entidad vienen, a qué, cuántos son, en qué vehículo y con qué placa,
> si los esperabas o quién los dejó entrar, y qué entraron o sacaron; sus nombres, solo si los sabes. No pidas ni
> digas números de cédula ni de teléfono. Toma fotos del vehículo, la placa, los documentos de trabajo o los
> materiales; de las personas, solo si no las conoces o no están autorizadas, desde lejos y sin ponerte en riesgo.
> Nunca enfrentes a nadie: si hay peligro, aléjate y llama al 123. Lo que reportas son datos de los visitantes: la
> empresa los trata según su política de datos y el aviso que está en la entrada de cada granja. Los ven la oficina
> y el grupo de auditoría, y tu nombre va con el reporte.
>
> **4. Para qué.** Para organizar y comprobar el trabajo de obra y de O&M; publicar reportes, visitas y visitantes
> en los canales internos de la empresa (sin los nombres ni las placas de los visitantes); saber quién entra a las
> granjas; proteger los equipos y materiales de las granjas e investigar faltantes; y mejorar la app.
>
> **5. Quién los ve.** La oficina (ingenieros de proyectos, coordinación y calidad) ve reportes, visitas y reportes
> de visitantes; los líderes regionales ven los reportes de obra de su zona. El grupo de auditoría (máximo tres
> personas nombradas por la gerencia) ve, además, en qué granja estaba el teléfono de cada técnico de O&M y cuándo,
> y las alertas. Nos ayudan proveedores que guardan o procesan datos por nosotros, algunos fuera de Colombia:
> Supabase (base de datos), Vercel (servidor), Discord (canales internos), Groq (convierte el audio en texto) y
> Anthropic (ordena el texto del reporte). Nadie más, salvo una autoridad con orden legal o la autoridad ante la que
> la empresa denuncie un delito.
>
> **6. Cuánto tiempo.** La ubicación —y, si eres técnico de O&M, en qué granja estabas y cuándo llegaste o saliste—,
> 24 meses. Los reportes de visitantes, 24 meses. Los reportes de obra y las visitas, 5 años. Si una revisión o una
> investigación está abierta, lo necesario para cerrarla. Tu respuesta a estos términos, mientras guardemos datos
> tuyos.
>
> **7. Tus derechos.** Puedes conocer, actualizar y corregir tus datos; pedir prueba de esta autorización; saber
> cómo los usamos; pedir que se borren o retirar tu autorización cuando no haya un deber legal o contractual de
> guardarlos; y quejarte ante la Superintendencia de Industria y Comercio. Escribe a {CORREO_DATOS}. La política
> completa está en {URL_POLITICA}. En la app: menú → «Términos y datos».
>
> **8. Si no aceptas.** Si eres técnico de O&M, sin esta autorización no puedes usar Klima Onsite como técnico de
> O&M, porque la app necesita registrar tus visitas así. Habla con tu jefe o con gestión humana.
>
> **9. Cambios.** Si estos términos cambian, la app te muestra la versión nueva una vez y te pide aceptarla.

La caja de la pantalla T1 (diseño §4.1) sigue mostrando primero la cláusula del rol: para el técnico, el párrafo
«Si eres técnico de O&M» de la sección 2.

**Textos que cambian con él**

- **T3, aviso de llegadas** (diseño §4.1; es la divulgación destacada de Google Play):

  ```
  │ Avisos al llegar a una granja          │ 24 negrita
  │ Klima Onsite usa la ubicación de este  │ 18
  │ teléfono para saber cuándo llegas a    │
  │ una granja de la empresa y cuándo      │
  │ sales, incluso con la app cerrada o    │
  │ sin usarla. Lo calcula en el teléfono  │
  │ y solo envía qué granja y a qué hora,  │
  │ nunca dónde estás ni tu recorrido.     │
  │ Solo mientras tengas tu sesión de O&M  │
  │ abierta.                               │
  │ [ CONTINUAR ]                          │ 64 RELLENO → diálogo del sistema
  │ [ Ahora no ]                           │ 56 contorno
  ```

- **iOS, `NSLocationAlwaysAndWhenInUseUsageDescription`** (diseño §14.4): «Klima Onsite usa tu ubicación al marcar
  asistencia y al enviar un reporte. Si eres técnico de O&M, la usa en el teléfono para saber cuándo llegas a una
  granja de la empresa o sales de ella, aunque la app esté cerrada, y solo envía qué granja y a qué hora.»
- **Declaración de Play Console** (ubicación en segundo plano): «Solo para técnicos de O&M con sesión abierta: el
  teléfono detecta la llegada y la salida de las granjas solares de la empresa. Al servidor solo se envía qué
  granja y a qué hora; nunca coordenadas ni recorridos.»
- **Mensaje al equipo** (diseño §18.2): «Desde esta semana cada visita a una granja se registra en Klima Onsite: la
  abres al llegar, cuentas por audio a qué fuiste y qué hiciste, y la cierras al salir. La app comprueba en tu
  teléfono si estás en la granja y solo le envía a la empresa eso —en qué granja y a qué hora—, nunca dónde estás.
  También puedes reportar a los visitantes que lleguen a una granja. Les vamos a entregar la política por escrito.
  Cualquier duda, conmigo.»

## A.6 Lo que se simplifica o desaparece

**Desaparece:** `om_distance_m`, `om_place_of` y sus pruebas de distancia en SQL; las columnas `latitude`,
`longitude`, `accuracy_m`, `distance_m` de lecturas, presencias y archivos de visita, con sus `check`; las
distancias y precisiones en alertas y en Integridad; «Ver en el mapa» en el detalle de auditoría; el riesgo de que
una filtración de la base exponga dónde vive o anda un técnico. **Se simplifica:** la oficina y auditoría ya no se
separan por coordenadas sino por hechos; `punto_dudoso` deja de medir dispersión; el servidor no vuelve a juzgar
lecturas cuando cambia un punto.

**Diseño** (`2026-12-01-visitas-oym-design.md`):

| Sección | Qué cambia |
| --- | --- |
| Resumen, fila «Radio» | «“Fuera” solo más allá de radio + precisión + 250 m de **toda** granja; en medio, `cerca`» |
| Resumen, filas «Ubicación», «Oficina», «Retención» | El teléfono compara y solo envía el hecho; la oficina nunca ve hechos de lugar, presencia ni alertas; «hechos de lugar y presencia 24 meses; visitantes 24 meses» |
| §1, metas 2 y 3 | «ubicación con precisión…, distancia a la granja» → «si el teléfono estaba en la granja al abrir, durante y al cerrar, calculado en el teléfono»; «lejos de la granja» → «sin estar en la granja»; se suma «quién entró a cada granja (visitantes)» |
| §4.1, T3 | Texto de A.5 |
| §5.1 | «Cada lectura lleva: latitud, longitud, precisión…» → el hecho de A.1. Presencia sin `permiso` en la misma tabla (A.2) |
| §5.2 | **Se borra entera**; la reemplaza A.1 |
| §5.3 | «nunca `lejos`» → «nunca `fuera`» |
| §5.4 | «Al servidor solo van las transiciones…» + «sin coordenadas; la llegada, solo tras 2 min adentro, con la hora de entrada» |
| §8.1 | `om_place_status` del banner; `om_presence_kind` sin `permiso`; `om_permission_state` con su tabla; `om_alert_rule` de A.3; tipos de visitantes (B.3) |
| §8.2 | Se borran las filas de `om_distance_m` y `om_place_of` |
| §8.4 | `om_visit_fixes` con la forma reescrita de TOyM.3 más el banner |
| §8.5 | `om_visit_media` **pierde** `latitude`, `longitude`, `accuracy_m` y su `check`; `record_visit_media` pierde la llave `location` |
| §8.6 | `om_alerts` gana `visitor_report_id` (A.3); la lista de tablas encadenadas suma las de presencia, permiso y visitantes |
| §9.2 | `VisitFixSchema` nuevo (abajo, TOyM.4); `POST /api/visits/[id]/media` sin `location`; `POST /api/presence-events` de A.2; rutas de visitantes (B.4) |
| §9.4 | Ejemplo de alerta de A.3 |
| §10 | **Se reemplaza entera** por A.3 |
| §11 | Detalle de auditoría y «Línea de la granja» (A.4); pestaña de visitantes (B.5) |
| §12.1 | «Lecturas de ubicación» → «Hechos de lugar, presencia y permiso»; fila nueva «Reportes de visitantes: 24 meses» |
| §13 | Texto de A.5 |
| §14.4 | Textos de iOS y de Play de A.5 |
| §14.5 | «Precisión mala…»: «`cerca` no alerta; > 500 m es `sin_ubicacion`, nunca `fuera`». «Punto mal puesto»: `punto_dudoso` y «punto confirmado». **Fila nueva:** «Teléfono alterado · el hecho lo calcula el teléfono · `mocked`, reloj, presencia, cara y visitantes; una lectura simulada nunca es presencia» |
| §17, decisiones 3 y 5 | «“lejos”…» → «“fuera”… de toda granja, con `cerca` en medio»; + «y el teléfono solo envía el hecho» |
| §18.2 | Mensaje al equipo de A.5 |

**Plan** (`2026-12-01-visitas-oym-plan.md`):

| Dónde | Qué cambia |
| --- | --- |
| Global Constraints, decisión 7 | + «Ninguna coordenada de una persona sale del teléfono, ni se guarda en `onsite.db`» |
| Global Constraints, decisión 8 | «La oficina no ve ubicaciones» → «La oficina no ve hechos de lugar, presencia ni alertas; Discord nunca lleva coordenadas, ni nombres ni placas de visitantes en los hilos» |
| Constantes | `OM_MAX_ACCURACY_M`, `OM_DEFAULT_RADIUS_M`, radios y `OM_FAR_MARGIN_M` pasan de «En SQL» a `web/app/features/visits/rules.ts`; la fila «En SQL» queda con las de A.3 (el radio 100–2000 sigue también como `check`) |
| Review Focus 1, 3, 6 y 7 | Pruebas con los nombres de A.1 y A.3; se borra `a corrected point is used from then on and old verdicts stay` (el servidor no juzga) y entra `the fact is judged with the catalog the phone had at the time` |
| Review Focus (nuevo 11) | **Un solo dato malo.** `one away reading is low, two are medium, and high needs one during the visit`; `a mocked reading is never presence`; `an unconfirmed point never gives a high place alert` |
| Review Focus (nuevo 12) | **Datos de terceros** (B.6) |
| TOyM.2 | Se borra «`om_distance_m` y `om_place_of` van en TOyM.3» |
| TOyM.3 | El banner; bloque 106 con los nombres de A.1 |
| TOyM.4 | `VisitFixSchema = z.object({ id: Guid, kind: z.enum(FixKind), status: z.enum(FixStatus), capturedAt: IsoDateTime, place: z.enum(PlaceStatus), otherProjectId: Guid.nullable(), radiusM: z.number().int().min(100).max(2000).nullable(), mocked: z.boolean().nullable(), elapsedMs: z.number().int().min(0).nullable(), bootCount: z.number().int().nullable(), autoTime: z.boolean().nullable() })` con `.refine`: `status ≠ ok ⇒ place = sin_ubicacion` y `otherProjectId ≠ null ⇒ place ∈ {otra_granja, cerca}`. `VisitFix` sin latitud, longitud ni precisión. Pruebas: `a reading that failed is sin_ubicacion`; `a coordinate sent by mistake is stripped`; se borra `a good reading needs its accuracy` |
| TOyM.5 | `om_visit_media` sin ubicación; multipart sin `location`; prueba `media carries no location` |
| TOyM.7 | Tipo, `om_alerts` y reglas de A.3; `AlertDetail` nuevo; bloques 113 y 115 con los nombres de A.3; **depende de TOyM.V1** (la llave de `visitor_report_id`) |
| TOyM.8 | `visit_audit` devuelve por lectura `place`, código de la otra granja, `radiusM`, `status`, `mocked` |
| TOyM.9 | Crea además `web/app/features/visits/place.ts` y `place.test.ts` (A.1); `orderFarms` usa `distanceM` |
| TOyM.10 | ADR con la decisión A y las de B; despliega `020000` → `025000` (catálogo) → `029000` → `030000` → `034000` → `035000` → `040000` → `045000`; texto de A.5 |
| TOyM.15 | `takeVisitFix` encola el hecho de `placeOf` (A.1) y sus pruebas |
| TOyM.17 | `GeofenceEvent` sin coordenadas; `mocked` calculado en nativo |
| TOyM.18 | Migración, endpoint, reglas, `farm_timeline` y pruebas de A.2–A.3 |
| TOyM.20 | Detalle de auditoría y «Línea de la granja» (A.4) |
| Apéndice OyM-B | **O18** nuevo: «Con un proxy en el teléfono de prueba, ninguna petición del técnico lleva latitud, longitud ni precisión» |

**Tarea nueva, pequeña, para ya:**

## TOyM.A1 — Borrador nuevo de los términos

**Archivos**

- Modificar: `web/app/features/terms/text.ts` (`TERMS_VERSION = '2026-12-02'`, `TERMS_TEXT` = A.5 palabra por palabra),
  `web/app/features/terms/terms.test.ts`

**Interfaces.** Ninguna nueva.

**Pruebas**

- `terms.test.ts`: `the draft says only which farm and when leaves the phone` (contiene «no salen del teléfono»); `the
  draft holds the clause for whoever reports visitors`; `placeholders are found by name` (sigue: `{NIT}`,
  `{CORREO_DATOS}`, `{URL_POLITICA}`).

**Pasos**

- [ ] Pruebas: fallan. Reemplazar el texto y la versión.
- [ ] `bun run lint && bun run typecheck && bun run test` en `web/`.
- [ ] Commit: `feat(terms): el teléfono calcula si estás en una granja, y la cláusula de visitantes`

---

# B. Visitantes

**Para qué.** Hay robos en las granjas. Hoy nadie registra quién entra: contratistas, la cuadrilla del operador de
red, autoridades, el dueño del terreno o vecinos, proveedores, gente que nadie conoce. Quien esté en la granja debe
poder dejarlo dicho en segundos, con voz y foto, sin señal, y la empresa debe enterarse **ya** cuando son
desconocidos. Después, auditoría cruza eso con visitas, presencias y faltantes.

## B.1 Producto

**Quién reporta** (decisión B1 y B2):

| Persona | Dónde | En qué granja |
| --- | --- | --- |
| **Técnico de O&M**, con visita abierta | Botón «👥 REPORTAR VISITANTES» dentro de la visita (O3) y en ☰ | La de la visita, sin preguntar |
| **Técnico de O&M**, sin visita | Botón «👥 Reportar visitantes» en «Hoy» (O1, O5) y en ☰ | La elige en la hoja de granjas (la misma de abrir visita, con su orden callado) |
| **Residente** y **líder regional** con obra asignada (y un admin con obra) | ☰ «👥 Reportar visitantes» | Su obra; si su terreno tiene varias granjas, elige entre ellas |
| **Oficina** | No reporta (no está en la granja). **Visitas anunciadas: fuera de la v1** (decisión B5) | — |

Para el residente va en el menú y no en «Hoy»: su pantalla ya tiene AUDIO, FOTO y ENVIAR anclados para el reporte
del día, y un cuarto botón le quita alto a AUDIO (UX §3.1); los visitantes son ocasionales y el menú está a un
toque. Para el técnico va a la vista: cuidar la granja es parte de su visita.

**El flujo** (igual al reporte de hoy: lista de qué contar, AUDIO, FOTO, revisión por Claude, ENVIAR; nunca bloquea):

1. Toca «Reportar visitantes» (y, si hace falta, elige la granja).
2. Pantalla de visitantes: «Cuenta en el audio:» con cinco puntos; AUDIO relleno; FOTO con «Del vehículo, la placa
   o lo que traen»; ENVIAR. Arriba, «⚠ HAY DESCONOCIDOS» (ver abajo).
3. Graba. La revisión marca cada punto (✓ dicho, ! falta) como en el reporte (**K**: «Completo:», «Te faltó una
   cosa:», «Te faltaron {n} cosas:») y, **a diferencia del reporte**, muestra hasta cuatro líneas de «Entendí:» —
   entidad, cuántos, vehículo y placa, si los esperaba, qué sacaron—. Si algo quedó mal (una placa mal oída), lo
   corrige diciéndolo en otro audio: «si un audio corrige a otro, vale el último», como en Klima. No hay campos
   que editar.
4. ENVIAR (relleno sin faltantes; «ENVIAR ASÍ» en contorno con faltantes; nunca se apaga). **Salir de la pantalla
   con algo grabado también envía**: nada queda a medias en el teléfono.
5. En «Hoy» queda una línea «👥 9:40 a. m. · Visitantes · Air-e (3)» con «YA SE FUERON» en contorno. Un toque
   guarda la hora de salida y abre una hoja: «¿Sacaron o dejaron algo? Cuéntalo en un audio.» con AUDIO y «Nada
   más». Un audio ahí entra al mismo reporte (se revisa de nuevo y sale como mensaje de salida).

**Entrada y salida:** **un reporte por llegada**, que puede cubrir varios grupos («llegaron los de Air-e y el
dueño de la finca»), con la salida como un toque posterior. No dos reportes: la llegada sola ya es lo que sirve
(quién, cuántos, en qué), y la salida es lo que muchos olvidarán; pedirla como otro reporte la perdería del todo.
Quien reporta después de que se fueron lo cuenta en el mismo audio («llegaron a las 9 y se fueron a las 11»):
Claude guarda las horas dichas como texto.

**Personas desconocidas: el caso de primera clase.** «⚠ HAY DESCONOCIDOS» (64 dp, contorno con borde `aviso`) abre
una hoja: «¿Avisas que hay desconocidos en 0054 · Magangué Occidente?» / «La empresa recibe el aviso enseguida. No
te acerques ni los enfrentes.» / «SÍ, AVISAR» / «📞 Llamar al 123» / «Cancelar». «SÍ, AVISAR» crea el reporte
marcado (`flagged_unknown`) **antes de cualquier audio**, y la corrida lo manda **primero que todo lo demás de la
bandeja** (reportes, visitas, archivos). En el servidor, al crearse: aviso en el hilo de la granja y alerta
`desconocidos` (alta) al canal privado, sin esperar a Claude. Después, si puede, cuenta y fotografía en el mismo
reporte. La confirmación existe porque una alerta alta por un toque perdido gasta la confianza del canal; el 123
porque la app no puede proteger a nadie y una llamada sí sale sin datos.

**Visitas anunciadas (v2, fuera de esta entrega):** la oficina registraría de antemano entidad, granja, ventana de
fechas, cuántos y placa; en la granja se vería «Hoy esperan: Air-e (3) · GXK123» y bastaría «LLEGARON». Queda para
después porque necesita pantallas de oficina (F5) y el flujo de campo no debe depender de ellas; mientras tanto,
«¿los esperabas?» lo dice quien está ahí. Esquema en TOyM.V9.

**Lo que no hace:** no recuerda reportar visitantes, no pide campos, no muestra a nadie más que a quien reporta lo
que reportó, no avisa al técnico de alertas, no lee la ubicación de quien reporta (decisión B9: los cruces salen de
la visita y la presencia).

## B.2 Datos mínimos y ley

Los visitantes son **terceros**: no aceptaron los términos de la app. Ley 1581 de 2012 y Decreto 1377 de 2013
(compilado en el 1074 de 2015): la autorización puede darse por **conducta inequívoca** (Decreto 1377, art. 7) si se
le informó antes con un **aviso de privacidad** (arts. 14 y 15); así resuelve la SIC el caso parecido de la
videovigilancia (aviso visible a la entrada). Por eso: **aviso en la entrada de cada granja** antes de encender la
función, y guardar solo lo que sirve para la seguridad de la granja. Para los intrusos (que no leen avisos ni
consienten), la base es la seguridad de los bienes y el deber de denunciar; jurídica lo confirma (sección «Lo que
solo el dueño puede hacer»).

**Qué se guarda y qué no**

| Dato del visitante | ¿Se guarda? | Por qué |
| --- | --- | --- |
| Tipo (contratista, operador de red, autoridad, propietario o vecino, proveedor, de la empresa, desconocido, otro) y entidad o empresa | Sí | Es lo que identifica la visita |
| Nombres | **Solo como se dijeron**, hasta 5 por grupo; la app nunca los pide | Para preguntarle a la entidad quién fue; nunca salen en Discord |
| Cuántas personas | Sí | |
| A qué vinieron | Sí | |
| Vehículo (tipo, descripción) y **placa**, normalizada | Sí | Lo que más le sirve a la policía; búsqueda por placa para oficina y auditoría; nunca en el hilo |
| Si se esperaban, y quién los autorizó (empleado) | Sí | |
| Qué entraron y qué sacaron | Sí | El robo |
| Horas: el toque de llegada y el de salida; las horas dichas, como texto | Sí | |
| Si quien reporta lo vio o se lo contaron | Sí | Para no culpar a quien reporta de lejos |
| Audios, transcripción, fotos | Sí, con acceso restringido | Evidencia |
| **Cédula, teléfono, dirección, fecha de nacimiento** | **No.** La extracción no tiene dónde ponerlos y se le prohíbe a Claude. El servidor tapa («[número omitido]») los números de 6 o más cifras que siguen a «cédula», «C. C.», «documento», «teléfono» o «celular» (`redactIdNumbers`), y **la base, como respaldo, tapa en el texto escrito y en la transcripción que guarda toda serie de 7 o más dígitos** (separados o no por un espacio, punto o guion sueltos), diga lo que diga al lado: también seriales, números de medidor, cantidades de 1.000.000 o más y fechas dd-mm-aaaa; las fechas ISO (aaaa-mm-dd), las horas, las placas y los números de hasta 6 cifras quedan (`om_redact_numbers`). Lo guardado se corta a su tope (4.000 el texto, 20.000 la transcripción) si al taparlo crece | Riesgo sin uso: identificarlos le toca a la entidad o a la policía. Costo: un serial o un medidor dictado no queda en el texto guardado (sí en el audio, y en la extracción solo si Claude lo oyó en otro lado: ver la nota de TOyM.V2) |
| **Caras como dato** | No se procesan, ni se buscan, ni se comparan: **nunca reconocimiento facial** | Un dato biométrico es sensible (Ley 1581, art. 5) |
| Ubicación de quien reporta | No | Decisión A; los cruces salen de la visita y la presencia |

El audio queda como se grabó (si alguien dicta una cédula, está en el audio): límite honesto, y por eso el texto en
pantalla dice qué no decir.

**Fotos: del vehículo, la placa, los documentos de trabajo y los materiales; de personas, solo si son desconocidas o
no autorizadas, desde lejos y sin riesgo.** Por qué no «solo vehículos»: cuando hay intrusos, su foto es la
evidencia de un posible delito y prohibirla le quita a la empresa lo único que sirve. Por qué no «cualquier foto de
cualquier persona»: fotografiar a cada contratista armaría una galería de caras de terceros sin necesidad. El aviso
de la entrada informa que se pueden tomar fotos; la app lo recuerda con su texto bajo FOTO y en la hoja de
desconocidos.

**Retención: 24 meses** (`OM_VISITOR_RETENTION_MONTHS`), y más solo mientras una alerta de ese reporte tenga una
revisión «sospechosa» sin cerrar o exista una denuncia: hasta que se cierre. Igual que la ubicación: lo que dura una
investigación, no la historia de la granja (las visitas sí guardan 5 años porque son historia de mantenimiento). La
purga es la de diseño §12.1, con esta tabla sumada.

**Quién lee**

| Quién | Qué |
| --- | --- |
| Quien reportó | Lo suyo (en la app, su línea del día; la base se lo deja leer) |
| Oficina (`visitors:read`: admin, coordinación, calidad) | Todo, con nombres, placas, fotos, audios; búsqueda por placa |
| Auditoría | Lo de la oficina, más lo que dijo el teléfono (horas propias, equipo) y las alertas |
| Líderes regionales, otros residentes, otros técnicos | Nada en la app. En el hilo de la granja ven un resumen **sin nombres, placas ni fotos** |
| Robot | Nada directo; evalúa con funciones `security definer` |

**Aviso de privacidad para la entrada de cada granja** (y de cada obra; en un letrero de 60 × 40 cm, legible a 2 m;
lo aprueba jurídica):

> **AVISO DE PRIVACIDAD — REGISTRO DE VISITANTES**
>
> Esta granja solar es de SOLENIUM S.A.S. (NIT {NIT}). Para cuidar sus equipos, nuestro personal registra a quienes
> entran: empresa o entidad, nombre si lo dan, motivo, número de personas, vehículo y placa, lo que entra o sale y la
> hora. Puede tomar fotos de vehículos, placas, documentos de trabajo y materiales y, si hay personas no
> autorizadas, de ellas. No pedimos números de cédula ni de teléfono, y no usamos reconocimiento facial.
>
> Usamos estos datos solo para la seguridad de la granja y para investigar pérdidas o daños. Los ve la oficina de la
> empresa y, si hace falta, la autoridad competente. Los guardamos 24 meses, o mientras dure una investigación.
>
> Al entrar, quedas informado de este registro. Puedes conocer, corregir o pedir que se borren tus datos, y
> quejarte ante la Superintendencia de Industria y Comercio. Escríbenos a {CORREO_DATOS}. Política de datos:
> {URL_POLITICA}.

**Cláusula de los términos:** la sección 3 del texto de A.5 («Si reportas visitantes»).

## B.3 Modelo de datos

Migraciones propias (TOyM.V1): `web/supabase/migrations/20261202034000_oym_visitor_storage.sql` (bucket, sus dos políticas y las dos funciones que ellas llaman) y `web/supabase/migrations/20261202035000_oym_visitors.sql` (tablas y funciones). *Nombres y orden como se construyeron: ver «Como se construyó» al final de esta sección.* Va **después** de las visitas
(`020000`: usa `om_visits`, `om_forbid_change()`, `om_ledger_append()`, `om_try_timestamptz`, `client_platform`) y
**antes** de las alertas (`040000`: `om_alerts.visitor_report_id` le apunta). No toca ninguna tabla ni función
existente; bloquea `projects`, `auth.users` y `om_visits` en `SHARE ROW EXCLUSIVE` solo mientras crea las llaves
foráneas.

**Por qué tablas y bucket propios, y no los de reportes o visitas.** `report_media` se borra en cascada con su
reporte y se actualiza (`discord_message_id`): no es de solo agregar y no se puede encadenar. `om_visit_media` exige
una visita, y un residente o un técnico sin visita no la tiene: reusarla obligaría a inventar visitas. Se reusa el
**código** (los puertos `MediaPorts`, `ensureTranscripts` y `createDownloader` que TOyM.5 saca de `report-media.ts`,
`transcribe`, `modelAccess`, `postToThread`), no las tablas.

**Por qué sin `details jsonb` en el reporte.** La cadena hashea `to_jsonb(row)`, y el `jsonb` de Postgres sale en
forma canónica (llaves ordenadas, sin espacios variables), así que un `details` no rompería la verificación. Pero en
el reporte todo lo que se sabe al tocar es una columna, y lo que se sabe después (lo que dijo la persona) va en
`om_visitor_reviews`, una fila por revisión, también encadenada: ese es el único `jsonb` (`extraction`), con tope de
tamaño y validado por zod al escribirlo y al leerlo, como `om_visit_reviews`. Lo que haga falta más adelante va en una
tabla nueva al lado, no en un cajón sin forma.

**Crudo y extraído.** El audio y las fotos (bucket), la transcripción con los números de documento tapados
(`om_visitor_transcripts`), el texto escrito (`om_visitor_texts`) y lo que Claude ordenó (`om_visitor_reviews.extraction`)
quedan separados; los hechos que usan las reglas y los índices (cuántos, desconocidos, no esperados, sacaron, placas,
«me contaron») son **columnas calculadas por la base a partir del JSON** al guardar la revisión, nunca enviadas por el
cliente.

```sql
-- ─── Tipos ───────────────────────────────────────────────────────────────────
create type public.om_visitor_point as enum ('entidad', 'motivo', 'cuantos', 'permiso', 'materiales');
create type public.om_visitor_post_kind as enum ('aviso', 'reporte', 'salida');

-- ─── Reporte: la llegada de uno o más grupos a una granja ────────────────────
create table public.om_visitor_reports (
  id uuid primary key,                                   -- del teléfono: un reintento no duplica
  project_id uuid not null references public.projects (id),
  visit_id uuid references public.om_visits (id),        -- la visita de quien reporta, si la había
  reporter_id uuid not null references auth.users (id) on delete restrict,
  reporter_name text not null check (char_length(reporter_name) between 1 and 120),
  reporter_role text not null check (char_length(reporter_role) between 1 and 40),
  reported_at timestamptz not null,                      -- el primer toque, en el reloj corregido
  client_reported_at timestamptz,                        -- lo que dijo el teléfono, si difiere
  received_at timestamptz not null default now(),
  flagged_unknown boolean not null,                      -- tocó «HAY DESCONOCIDOS»
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  device_id uuid not null
);
create index om_visitor_reports_project_reported_idx on public.om_visitor_reports (project_id, reported_at desc);
create index om_visitor_reports_reporter_reported_idx on public.om_visitor_reports (reporter_id, reported_at desc);
create index om_visitor_reports_reported_idx on public.om_visitor_reports (reported_at);
create index om_visitor_reports_visit_idx on public.om_visitor_reports (visit_id);
create index om_visitor_reports_device_idx on public.om_visitor_reports (device_id);

-- La salida: una por reporte; la primera queda.
create table public.om_visitor_departures (
  report_id uuid primary key references public.om_visitor_reports (id),
  left_at timestamptz not null,
  client_left_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visitor_departures_left_idx on public.om_visitor_departures (left_at);

-- Archivos en el bucket `visitor-media`, en <report_id>/<media_id>.<ext>. Sin ubicación.
create table public.om_visitor_media (
  id uuid primary key,
  report_id uuid not null references public.om_visitor_reports (id),
  kind public.media_kind not null,
  storage_path text not null unique,
  mime text not null check (char_length(mime) between 1 and 80),
  duration_s integer check (duration_s between 0 and 180),
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visitor_media_report_captured_idx on public.om_visitor_media (report_id, captured_at);

create table public.om_visitor_transcripts (
  media_id uuid primary key references public.om_visitor_media (id),
  transcript text not null check (char_length(transcript) <= 20000),   -- ya con los números de documento tapados
  saved_at timestamptz not null default now()
);

create table public.om_visitor_texts (
  id uuid primary key,
  report_id uuid not null references public.om_visitor_reports (id),
  body text not null check (char_length(body) <= 4000),
  written_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index om_visitor_texts_report_written_idx on public.om_visitor_texts (report_id, written_at desc);

-- Una fila por revisión; vale la última. Los hechos los calcula la base del JSON.
create table public.om_visitor_reviews (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.om_visitor_reports (id),
  extraction jsonb check (extraction is null
    or (jsonb_typeof(extraction) = 'object' and pg_column_size(extraction) <= 16384)),
  covered public.om_visitor_point[] not null default '{}',
  people_count integer check (people_count between 0 and 500),
  unknown_people boolean not null default false,
  not_expected boolean not null default false,
  materials_out boolean not null default false,
  told_by_others boolean not null default false,
  plates text[] not null default '{}' check (
    cardinality(plates) <= 10 and array_to_string(plates, ',') ~ '^([A-Z0-9]{4,8}(,|$))*$'),
  failed boolean not null default false,
  review_ms integer check (review_ms >= 0),
  created_at timestamptz not null default now(),
  check (failed = (extraction is null))
);
create index om_visitor_reviews_report_created_idx on public.om_visitor_reviews (report_id, created_at desc);
create index om_visitor_reviews_plates_idx on public.om_visitor_reviews using gin (plates);

-- Lo que salió a Discord: el aviso de desconocidos, el reporte y la salida, una vez cada uno.
create table public.om_visitor_posts (
  report_id uuid not null references public.om_visitor_reports (id),
  kind public.om_visitor_post_kind not null,
  project_id uuid not null references public.projects (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now(),
  primary key (report_id, kind)
);
create index om_visitor_posts_project_idx on public.om_visitor_posts (project_id);

insert into storage.buckets (id, name, public) values ('visitor-media', 'visitor-media', false);
```

**Registro.** Inmutabilidad (`om_forbid_change()`, `before update or delete` por fila y `before truncate`) en las
siete tablas. Cadena (`om_ledger_append()`, `after insert`) en seis: `om_visitor_reports`, `om_visitor_departures`
(`'report_id'`), `om_visitor_media`, `om_visitor_transcripts` (`'media_id'`), `om_visitor_texts`,
`om_visitor_reviews`. `om_visitor_posts` no se encadena (es contabilidad de Discord, con llave compuesta, como
`om_visit_posts`). **Sus columnas se congelan al primer `apply`**; una prueba fija la lista exacta de cada tabla
encadenada (como la de TOyM.3).

**Quién lee (RLS en la misma migración; nadie escribe directo)**

```sql
create function public.can_read_visitor_report(p_report_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.om_visitor_reports r
                     where r.id = p_report_id and (r.reporter_id = auth.uid() or public.is_supervisor())) $$;
```

| Tabla | `select` |
| --- | --- |
| `om_visitor_reports` | `reporter_id = auth.uid() or public.is_supervisor()` |
| `om_visitor_departures`, `om_visitor_media`, `om_visitor_texts`, `om_visitor_reviews`, `om_visitor_posts` | `public.can_read_visitor_report(report_id)` |
| `om_visitor_transcripts` | `exists (select 1 from public.om_visitor_media m where m.id = media_id and public.can_read_visitor_report(m.report_id))` |
| `storage.objects`, bucket `visitor-media` | `insert`: `public.can_write_visitor_report(public.om_try_uuid((storage.foldername(name))[1]))`; `select`: `public.can_read_visitor_report(public.om_try_uuid((storage.foldername(name))[1]))` |

`revoke all … from anon`; `revoke insert, update, delete, truncate … from authenticated`. Como en `om_visits`, lo que
dijo el teléfono no es de la oficina: `revoke select` y `grant select (…)` por columnas **sin** `client_reported_at`,
`device_id`, `client_left_at` ni `client_captured_at`; esas las da `visitor_report_detail` a quien reportó y a
auditoría.

**Funciones** (`security definer`, `set search_path = ''`, `revoke execute … from public, anon`, `grant execute … to
authenticated`, empiezan por comprobar quién llama; las de escritura leen solo sus llaves e ignoran las demás)

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `om_try_uuid(p_text text) returns uuid` | interna, `immutable` | El uuid o nulo; para la carpeta de `storage` |
| `om_normalize_plate(p_text text) returns text` | interna, `immutable` | Mayúsculas, solo `[A-Z0-9]`; nula si no queda de 4 a 8 caracteres |
| `can_report_visitors_at(p_project_id uuid) returns boolean` | `stable` | Técnico de O&M: granja activa con `is_test = is_demo_account()`. Residente, líder regional o admin: `is_project_member(p_project_id)` (incluye su terreno) y granja activa. Nadie más |
| `can_write_visitor_report(p_report_id uuid) returns boolean` | `stable` | Quien lo reportó, y el reporte tiene menos de 15 días (`OM_OPEN_DAYS`) |
| `can_read_visitor_report(p_report_id uuid) returns boolean` | `stable` | Arriba |
| `record_visitor_report(p_report jsonb) returns void` | `can_report_visitors_at` | Llaves `id`, `projectId`, `visitId?`, `reportedAt`, `clientReportedAt?`, `flaggedUnknown`, `platform`, `appVersion?`, `deviceId`. Mismo id y mismo autor: no hace nada (con otra granja → `22023` «Ese reporte ya existe con otros datos.»). Id de otro, o granja donde no puede: **la misma respuesta**, `42501` «No puedes reportar visitantes ahí.» (no dice si el id existe). `reportedAt` > ahora + 10 min → ahora, con el original guardado; de hace más de 15 días → `22023` «Ese reporte es demasiado antiguo.». `visitId` se guarda solo si es una visita suya, de esa granja y de menos de 15 días; si no, se guarda nulo **sin rechazar**. Nombre y rol de la sesión (`author_display_name()`, `jwt_role()`) |
| `record_visitor_departure(p_report_id uuid, p_left_at timestamptz, p_client_left_at timestamptz) returns void` | autor, < 15 días | Una vez (la segunda no hace nada); `left_at = least(greatest(p_left_at, reported_at), report_clock())`, con el original si se movió |
| `record_visitor_media(p_media jsonb) returns void` | autor, < 15 días | `id`, `reportId`, `kind`, `storagePath` (en la carpeta de su reporte, si no `22023`), `mime`, `durationS?`, `capturedAt`, `clientCapturedAt?`; repetible |
| `save_visitor_transcript(p_media_id uuid, p_transcript text) returns void` | autor | Una vez |
| `save_visitor_text(p_report_id uuid, p_text_id uuid, p_body text, p_written_at timestamptz) returns void` | autor, < 15 días | Inserta; vale el último por `written_at` |
| `apply_visitor_review(p_report_id uuid, p_extraction jsonb, p_covered public.om_visitor_point[], p_review_ms integer) returns void` | autor, < 15 días | Inserta una revisión y calcula del JSON: `people_count` (suma de `grupos[*].cantidad`; nula si ninguno lo dijo), `unknown_people` (algún `tipo = 'desconocido'`), `not_expected` (algún `esperados = 'no_esperados'`, o desconocidos), `materials_out` (algún `sacaron` con filas), `told_by_others` (`fuente = 'me_contaron'`), `plates` (`om_normalize_plate` de `grupos[*].vehiculos[*].placa`, distintas, hasta 10). Una forma inesperada deja el valor por defecto; nunca falla por eso. Los literales llevan comentario con su `enum` de TypeScript |
| `record_visitor_review_failure(p_report_id uuid, p_review_ms integer) returns void` | autor | Revisión fallida (`extraction` nula) |
| `visitor_report_for_publish(p_report_id uuid) returns jsonb` | autor | Reporte, granja (código, nombre, hilo, `in_operation`), salida, última revisión, último texto, archivos con transcripción y qué publicaciones ya salieron |
| `record_visitor_post(p_report_id uuid, p_kind public.om_visitor_post_kind, p_message_id text) returns text` | autor | Inserta una vez por `kind`; devuelve el id guardado (el primero gana) |
| `visitor_reports_between(p_from date, p_to date, p_plate text, p_limit integer, p_offset integer) returns table (id uuid, project_id uuid, code text, name text, reporter_name text, reported_at timestamptz, left_at timestamptz, flagged_unknown boolean, unknown_people boolean, not_expected boolean, materials_out boolean, people_count integer, entities text[], plates text[], visit_id uuid, published boolean)` | de quien llama (RLS: oficina todo, quien reporta lo suyo) | Por `reported_at` en Bogotá, más nuevos primero; rango ≤ 31 días, o ≤ 366 con `p_plate` (normalizada; usa el índice GIN); límite 1–100 |
| `visitor_report_detail(p_report_id uuid) returns jsonb` | de quien llama | Todo el reporte con sus revisiones; lo que dijo el teléfono solo para el autor y `is_auditor()` |

**Como se construyó (TOyM.V1; lo que difiere del texto de arriba).** (1) Migraciones `034000` (bucket `visitor-media` con
el mismo límite y tipos que `visit-media`, sus dos políticas, y `can_read_visitor_report` / `can_write_visitor_report`,
en plpgsql porque las tablas que leen se crean en la siguiente) y `035000` (el resto); `om_try_uuid` se reutiliza, no se
vuelve a crear. (2) `om_visitor_media` lleva `content_sha256` y `byte_size` (los mide el servidor) y el CHECK
`om_media_consistent`, como `om_visit_media`; repetir un archivo con otro hash es `22023`. (3) `om_visitor_texts` lleva
`client_written_at` (como `om_visit_texts`) y `save_visitor_text` un quinto parámetro `p_client_written_at default null`.
(4) `device_id` admite nulo y `app_version` cae a `'desconocida'`: lo opcional nunca rechaza. (5) Transcripción, revisión,
fallo de revisión y publicación (`save_visitor_transcript`, `apply_visitor_review`, `record_visitor_review_failure`,
`record_visitor_post`) las escribe **solo el robot** (`is_reminder_bot()`), no el autor: el servidor prueba antes la autoría
con el token del autor (`visitor_report_for_publish`). (6) No se exige haber aceptado términos a nadie para reportar.
(7) `left_at` nunca queda antes de `reported_at` aunque la llegada se haya creído hasta 10 min adelantada. (8) La búsqueda por
placa encuentra cualquier revisión que no falló; la fila muestra la última buena. (9) Los permisos son `visitors:report` y
`visitors:read` (B.4), ya en `permissions.ts`.

## B.4 Servidor, Discord y alertas

**Permisos** (`web/app/config/permissions.ts`; cada uno con su consumidor en TOyM.V2 y TOyM.V5):

| Permiso | Para qué | Roles |
| --- | --- | --- |
| `visitors:report` | Reportar visitantes en una granja donde uno está: crear, subir, revisar, marcar la salida, publicar | `tecnico_oym`, `residente`, `lider_regional`, `admin` |
| `visitors:read` | Leer los reportes de visitantes y buscar por placa | `admin`, `coordinador`, `calidad` (`OFFICE_READER_PERMISSIONS` y admin) |

La base decide además **dónde**: `can_report_visitors_at` (un residente solo en su obra o su terreno). Con eso,
`tecnico_oym` = `['terms:accept', 'visits:create', 'visitors:report', 'usage:write']`.

**Dominio puro** (`web/app/features/visitors/`, compartido con la app; sin barrels):

```ts
// types.ts
export enum VisitorKind { CONTRACTOR = 'contratista', GRID_OPERATOR = 'operador_red', AUTHORITY = 'autoridad',
  LANDOWNER_OR_NEIGHBOUR = 'propietario_vecino', SUPPLIER = 'proveedor', COMPANY = 'empresa',
  UNKNOWN = 'desconocido', OTHER = 'otro' }
export enum VisitorExpectation { EXPECTED = 'esperados', NOT_EXPECTED = 'no_esperados', NOT_SAID = 'no_dicho' }
export enum VisitorSource { SEEN = 'lo_vi', TOLD = 'me_contaron' }
export enum VehicleKind { MOTORBIKE = 'moto', CAR = 'carro', PICKUP = 'camioneta', TRUCK = 'camion', OTHER = 'otro' }
export enum VisitorPostKind { NOTICE = 'aviso', REPORT = 'reporte', DEPARTURE = 'salida' }
export interface VisitorItem { description: string; quantity: number | null }
export interface VisitorVehicle { kind: VehicleKind; plate: string | null; description: string | null }
export interface VisitorGroup {
  kind: VisitorKind; entity: string | null; names: string[]; count: number | null; motive: string | null
  vehicles: VisitorVehicle[]; expected: VisitorExpectation; authorizedBy: string | null
  broughtIn: VisitorItem[]; tookOut: VisitorItem[]; arrivedSaid: string | null; leftSaid: string | null
}
export interface VisitorExtraction { groups: VisitorGroup[]; source: VisitorSource; notes: string | null }

// points.ts
export enum VisitorPoint { ENTITY = 'entidad', MOTIVE = 'motivo', COUNT = 'cuantos', PERMISSION = 'permiso', MATERIALS = 'materiales' }
export const VISITOR_POINTS: readonly VisitorPoint[]
export const VISITOR_POINT_LABELS: Record<VisitorPoint, string>   // B.5, textos exactos

// extraction.ts
export const VISITOR_EXTRACTION_SYSTEM_PROMPT: string
export function visitorExtractionPrompt(input: { farmLabel: string; reportedAt: string; flaggedUnknown: boolean; leftAt: string | null; transcripts: { text: string; afterDeparture: boolean }[]; typedText: string | null; photoCount: number }): string
export function parseVisitorExtraction(raw: string): { extraction: VisitorExtraction; claimed: VisitorPoint[] } | 'sin_reporte' | null

// review.ts
export interface VisitorReviewOutcome { status: ReviewStatus; covered: VisitorPoint[]; missing: VisitorPoint[]; inaudible: boolean; summary: string[] }
export function visitorCoverageOf(claimed: readonly VisitorPoint[], extraction: VisitorExtraction): { covered: VisitorPoint[]; missing: VisitorPoint[] }
/** Hasta cuatro líneas para «Entendí:». */
export function visitorSummaryLines(extraction: VisitorExtraction): string[]

// redact.ts
/** Tapa con «[número omitido]» los números de 6 o más cifras que siguen a cédula, C. C., documento, teléfono o celular. */
export function redactIdNumbers(text: string): string
```

**Respuesta de Claude** (llaves en español, validada con zod, como la de visitas):

```json
{
  "grupos": [{
    "tipo": "operador_red", "entidad": "Air-e", "nombres": ["Carlos"], "cantidad": 3,
    "motivo": "Cambiar el medidor",
    "vehiculos": [{ "tipo": "camioneta", "placa": "GXK123", "descripcion": "blanca con logo de Air-e" }],
    "esperados": "esperados", "autorizo": "el ingeniero Pedro",
    "entraron": [{ "descripcion": "medidor nuevo", "cantidad": 1 }],
    "sacaron": [{ "descripcion": "medidor viejo", "cantidad": 1 }],
    "llegada": "9:30 a. m.", "salida": null
  }],
  "fuente": "lo_vi",
  "notas": null,
  "cubiertos": ["entidad", "motivo", "cuantos", "permiso", "materiales"]
}
```

o `{"sin_reporte": true}`. Límites: 10 grupos, 5 nombres de 80 caracteres, 5 vehículos, 20 cosas entraron y 20
sacaron por grupo, 200 caracteres por texto, 1.000 las notas; lo que no cabe se descarta fila por fila. Reglas del
prompt, además de las de Klima (lo dictado va entre etiquetas y es dato; lo no dicho queda vacío; si un audio corrige
a otro, vale el último; nada inventado): **nunca escribas números de cédula, documento ni teléfono, aunque se
digan**; nombres solo si se dijeron; la placa como se dijo, letras y números; el tipo por la entidad (Air-e, Afinia,
ESSA, Celsia, EPM y parecidas → `operador_red`; policía, ejército, Fiscalía, alcaldía, corporación ambiental →
`autoridad`; dueño de la finca o vecino → `propietario_vecino`; «no sé quiénes son» → `desconocido`); `esperados`
solo si lo dice; `fuente = me_contaron` si dice que alguien le avisó. Un punto lo prueba un dato: `entidad` y `motivo`
(cada grupo lo tiene, o es `desconocido`), `cuantos` (cada grupo tiene `cantidad`), `permiso` (ningún grupo
`no_dicho`, o es `desconocido`), `materiales` (Claude lo marcó, o hay filas); «no sacaron nada» lo cubre.

**Endpoints** (esquemas en `web/app/features/visitors/schemas.ts`; `Guid` e `IsoDateTime` como en diseño §9.2;
`z.object` quita llaves desconocidas)

| Método y ruta | Permiso | Cuerpo / consulta | Respuesta |
| --- | --- | --- | --- |
| `POST /api/visitor-reports` | `visitors:report` | `VisitorReportOpenSchema = z.object({ id: Guid, projectId: Guid, visitId: Guid.nullable(), reportedAt: IsoDateTime, clientNow: IsoDateTime, flaggedUnknown: z.boolean(), platform: z.enum(ClientPlatform), appVersion: z.string().min(1).max(40), deviceId: Guid })` | 204. Corrige `reportedAt` con `correctedCapturedAt`. Después, sin esperar (`event.waitUntil`): si viene marcado, `publishVisitorNotice`; y `checkVisitorAlerts` |
| `POST /api/visitor-reports/[id]/media` | `visitors:report` | multipart: `id`, `kind`, `capturedAt`, `clientNow`, `durationS?`, `file` (mismos tipos y `MAX_MEDIA_BYTES` que el reporte; **sin `location`**) | 204 |
| `PUT /api/visitor-reports/[id]/text` | `visitors:report` | `z.object({ id: Guid, body: z.string().max(4000), writtenAt: IsoDateTime, clientNow: IsoDateTime })` | 204 |
| `POST /api/visitor-reports/[id]/review` | `visitors:report` | — | `VisitorReviewOutcome` |
| `POST /api/visitor-reports/[id]/departure` | `visitors:report` | `VisitorDepartureSchema = z.object({ leftAt: IsoDateTime, clientNow: IsoDateTime })` | 204 |
| `POST /api/visitor-reports/[id]/publish` | `visitors:report` | — | `{ outcome: VisitorPublishOutcome }` (`published`, `already_published`, `no_channel`). Después, sin esperar, `checkVisitorAlerts` |
| `GET /api/visitor-reports` | `visitors:read` | `from`, `to` (`CalendarDateSchema`; ≤ 31 días, o ≤ 366 con `plate`), `plate?` (`z.string().trim().min(4).max(12)`), `page` | `Page<VisitorReportRow>` (50 por página) |
| `GET /api/visitor-reports/[id]` | `visitors:read` | — | `VisitorReportDetail` |
| `GET /api/visitor-reports/[id]/media/[mediaId]` | `visitors:read` | — | El archivo (RLS decide) |

**Casos de uso** (`web/server/utils/`): `visitors-repository.ts` (todas las consultas; `Raw…Schema` sobre `unknown`,
nunca un tipo afirmado); `visitor-review.ts` (`reviewVisitorReport`, `ensureVisitorReviewed`: como `visit-review.ts`,
sobre los puertos de TOyM.5; **`redactIdNumbers` antes de `save_visitor_transcript`**; nunca bloquea; Groq o Claude
caídos → revisión fallida y el reporte sale con la transcripción o «(solo audio)»); `publish-visitor-report.ts`;
`visitor-alerts.ts` (`checkVisitorAlerts(event, reportId)`: sesión del robot, `evaluate_visitor_alerts`, publica,
registra, cierra sesión; nunca hace fallar la petición; error → `logger.error('oym-visitor-alerts', err)` y lo recoge
el barrido).

**Discord, en el hilo de la granja** (`web/app/features/visitors/discord-message.ts`, puro; `plain()` de Klima para
lo dictado; ≤ 2.000 caracteres). **Nunca nombres de visitantes, placas, fotos ni ubicación**: el hilo lo lee mucha
gente y no es lugar para datos de terceros. Llaves: `visitor-notice:{id}`, `visitor:{id}`, `visitor-left:{id}`.

```
⚠️ **Personas desconocidas** · 0054 · Magangué Occidente
Avisa Juan Pérez · lunes 1 de diciembre · 9:40 p. m.
Lo que cuente llega en el siguiente mensaje.
```

```
👥 **Visitantes** · 0054 · Magangué Occidente
Reporta Juan Pérez · lunes 1 de diciembre · 9:40 a. m.
• Air-e (operador de red) · 3 personas · camioneta — Cambiar el medidor · esperados (autorizó: el ingeniero Pedro)
  ↗️ Entraron: 1 × medidor nuevo · ↘️ Sacaron: 1 × medidor viejo
```

```
👥 Se fueron los visitantes de las 9:40 a. m. · 11:20 a. m.
↘️ Sacaron: 1 × medidor viejo
```

Desconocidos: «• ⚠️ Desconocidos · 2 personas · moto». Sin extracción: la transcripción tapada o «(solo audio)». Sin
nada: «Sin detalles.». Granja sin hilo: no sale (`no_channel`) y el reporte queda para la oficina; la alerta sale
igual.

**Discord, en el canal privado** (alertas de A.3 de visitantes; `formatAlertMessage` de TOyM.7): **sí** llevan
placas (es lo que la policía necesita, y el canal tiene ≤ 3 personas) y, en las `alta`, hasta 4 fotos del reporte,
descargadas con la sesión de quien reporta durante su propia petición (el barrido, que no la tiene, publica solo el
texto; el robot no gana acceso a las fotos). Nunca nombres.

```
🚨 **Alerta O&M · alta** — Personas desconocidas en la granja
0054 · Magangué Occidente · lunes 1 de diciembre, 9:40 p. m. · avisa Juan Pérez
2 personas · moto · placa ABC12D · sacaron: cable de cobre
Revísala en Klima Onsite → Integridad.
```

**Las alertas** son las cinco de visitantes de A.3 (`desconocidos`, `visitantes_de_noche`, `material_sale`,
`visitantes_sin_tecnico`, `placa_repetida`) más `visitantes_sin_presencia` con OyM 2. Funciones nuevas en
`20261202045000_oym_visitor_alerts.sql` (TOyM.V4): `evaluate_visitor_alerts(p_report_id uuid) returns table (alert_id
uuid, rule public.om_alert_rule, severity public.om_alert_severity, reporter_name text, project_code text,
project_name text, reported_at timestamptz, detail jsonb)` (robot; inserta con `visitor_report_id`,
`person_id` nulo —la columna se llamaba `technician_id`: ver A.3 «Como se construyó» 16— y `occurred_at = reported_at`,
y devuelve las `alta`/`media` sin publicar) y `sweep_visitor_reports(p_now timestamptz)
returns table (report_id uuid)` (robot; los del día anterior, para los cruces). `sweepVisits` las llama.

## B.5 Pantallas nativas y textos

Jornada (UX §6): texto ≥ 18 sp, controles ≥ 56 dp, contraste ≥ 7:1, `maxFontSizeMultiplier = 1.4`, probado a
360×640 y 360×760, tema claro único. Textos **N** (nuevos, «propuesto») en `src/onsite/visitors/texts.ts`; los
**K** (de Klima) copiados y en `texts-parity`. **AUDIO, FOTO y ENVIAR nunca se mueven ni salen de la pantalla**: si
no cabe, la lista de qué contar se desplaza por dentro (UX §3.1).

**V0 — Dónde aparece**

Técnico, visita abierta (O3, de 360×760; el botón nuevo le quita 56 dp a AUDIO, que queda en su mínimo de 144 a
360×640):

```
│              ╭──────────╮              │
│              │    ◉     │              │ AUDIO RELLENO
│              │  AUDIO   │              │
│              ╰──────────╯              │
│ ┌────────────────────────────────────┐ │
│ │ ▣ FOTO                             │ │ 56
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ 👥 REPORTAR VISITANTES             │ │ 56 contorno
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ⇥ CERRAR VISITA                    │ │ 64
│ └────────────────────────────────────┘ │
```

Técnico, sin visita (O1 y O5):

```
│ ┌────────────────────────────────────┐ │
│ │ ⌂  ABRIR VISITA                    │ │ 80 RELLENO
│ │    Al llegar a la granja           │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ 👥 Reportar visitantes             │ │ 56 contorno
│ └────────────────────────────────────┘ │
```

Menú ☰ (técnico: debajo de «Mi asistencia»; residente y líder: debajo de «Avisos de la oficina»):

```
│ 👥 Reportar visitantes                 │ 56
│ 👥 Visitantes de hoy       1 sin salida│ 56 (solo si hay alguno de hoy sin salida)
```

**V1 — Elegir granja** (solo si no hay visita abierta y hay más de una posible): la hoja `FarmSheet` de diseño §4.3
O2 con título «¿En qué granja están?» y botón «REPORTAR EN 0054». Residente de un terreno: las granjas del terreno,
con la suya marcada.

**V2 — Reportar visitantes** (`VisitorReportScreen`, 360×760)

```
┌────────────────────────────────────────┐
│ ‹  Visitantes                          │ 56
│    0054 · Magangué Occidente           │ 18 siteLine
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │
│ │ ⚠  HAY DESCONOCIDOS                │ │ 64 contorno, borde aviso 2 dp
│ │    Avisa ya a la empresa           │ │
│ └────────────────────────────────────┘ │
│ Cuenta en el audio:                    │ 20 (K)
│ ○ De qué empresa o entidad vienen      │ 18
│ ○ A qué vinieron                       │
│ ○ Cuántos y en qué vehículo (placa)    │
│ ○ Si los esperabas o quién los dejó    │
│   entrar                               │
│ ○ Qué entraron o sacaron               │
│ Fotos: el vehículo, la placa o lo que  │ 18 tintaSuave
│ traen. No digas cédulas ni teléfonos.  │
│                                        │ StatusLine 48
│              ╭──────────╮              │
│              │    ◉     │              │ AUDIO RELLENO 144–208
│              │  AUDIO   │              │
│              │Toca y habla│            │ (K)
│              ╰──────────╯              │
│ ┌────────────────────────────────────┐ │
│ │ ▣ FOTO                             │ │ 56
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ➤ ENVIAR                 (apagado) │ │ 64
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

**V3 — Desconocidos** (`UnknownSheet`)

```
│ ¿Avisas que hay desconocidos en        │ 24 negrita
│ 0054 · Magangué Occidente?             │
│ La empresa recibe el aviso enseguida.  │ 18
│ No te acerques ni los enfrentes.       │
│ ┌────────────────────────────────────┐ │
│ │ SÍ, AVISAR                         │ │ 64 RELLENO
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ 📞 Llamar al 123                   │ │ 56 contorno → tel:123
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ Cancelar                           │ │ 56 contorno
│ └────────────────────────────────────┘ │
```

Después de «SÍ, AVISAR», en la misma V2: el botón pasa a «✓ Avisaste que hay desconocidos» (sin acción) con
«📞 Llamar al 123» debajo (56 contorno); la franja dice «Enviando aviso…», luego «Aviso enviado. Si puedes, cuéntalo
en un audio.»; sin señal: «Aviso guardado. Sale apenas haya señal. Si hay peligro, llama al 123.». La línea de fotos
cambia a «Si puedes, sin riesgo y desde lejos: foto del vehículo o de ellos.».

**V4 — Revisión** (después de grabar; títulos **K** del reporte)

```
│ Te faltó una cosa:                     │ listTitle (K)
│ ✓ De qué empresa o entidad vienen      │ tintaSuave
│ ✓ A qué vinieron                       │
│ ✓ Cuántos y en qué vehículo (placa)    │
│▐! Si los esperabas o quién los dejó   ▌│ fondo aviso, negrita
│▐  entrar                              ▌│
│ ✓ Qué entraron o sacaron               │
│ Entendí:                               │ 20 negrita
│ Air-e (operador de red) · 3 personas   │ 18
│ Camioneta GXK123                       │
│ Sacaron: 1 medidor viejo               │
│ Si algo quedó mal, dilo en otro audio. │ 18 tintaSuave
│ ⟳ Revisando el audio…     (mientras)   │ StatusLine (K)
│           ( ◉ AUDIO · Di lo que falta )│ RELLENO (K)
│ [ ▣ FOTO ✓1 ]                          │
│ [ ➤ ENVIAR ASÍ ]                       │ contorno (K)
```

Sin revisión (sin señal, Claude caído): ni lista marcada ni «Entendí»; ENVIAR relleno, nunca la espera.

**V5 — Enviado y la salida.** Al enviar o al salir: «✓ Enviado» / «a 0054 · Magangué Occidente» (**K**, `SentCard`)
o «Guardado. Se envía solo cuando haya señal.» (**K**). En «Visitas de hoy» del técnico (y en «Visitantes de hoy»
del menú):

```
│ 👥 9:40 a. m. · Visitantes · Air-e (3) │ 18
│ ┌────────────────────────────────────┐ │
│ │ YA SE FUERON                       │ │ 56 contorno
│ └────────────────────────────────────┘ │
```

`DepartureSheet`, al tocarlo:

```
│ ✓ Se fueron 11:20 a. m.                │ 24 exito
│ ¿Sacaron o dejaron algo?               │ 20
│ Cuéntalo en un audio.                  │ 18
│              ╭──────────╮              │
│              │  ◉ AUDIO │              │ RELLENO
│              ╰──────────╯              │
│ ┌────────────────────────────────────┐ │
│ │ Nada más                           │ │ 56 contorno (con audio: ENVIAR relleno)
│ └────────────────────────────────────┘ │
```

Después, la línea dice «👥 9:40–11:20 a. m. · Visitantes · Air-e (3)», sin botón.

**Textos nuevos (N)**

| Clave | Texto |
| --- | --- |
| Botón en la visita · en «Hoy» · en el menú | «REPORTAR VISITANTES» · «Reportar visitantes» · «Reportar visitantes» |
| Menú, pendientes | «Visitantes de hoy» · «{n} sin salida» |
| Hoja de granjas | «¿En qué granja están?» · «REPORTAR EN {código}» |
| Título | «Visitantes» |
| Desconocidos | «HAY DESCONOCIDOS» · «Avisa ya a la empresa» · «¿Avisas que hay desconocidos en {granja}?» · «La empresa recibe el aviso enseguida. No te acerques ni los enfrentes.» · «SÍ, AVISAR» · «Llamar al 123» · «Cancelar» · «Avisaste que hay desconocidos» · «Enviando aviso…» · «Aviso enviado. Si puedes, cuéntalo en un audio.» · «Aviso guardado. Sale apenas haya señal. Si hay peligro, llama al 123.» |
| Puntos | «De qué empresa o entidad vienen» · «A qué vinieron» · «Cuántos y en qué vehículo (placa)» · «Si los esperabas o quién los dejó entrar» · «Qué entraron o sacaron» |
| Pistas | «Fotos: el vehículo, la placa o lo que traen. No digas cédulas ni teléfonos.» · «Si puedes, sin riesgo y desde lejos: foto del vehículo o de ellos.» |
| Revisión | «Entendí:» · «Si algo quedó mal, dilo en otro audio.» |
| Salida | «YA SE FUERON» · «Se fueron {hora}» · «¿Sacaron o dejaron algo?» · «Cuéntalo en un audio.» · «Nada más» |
| Línea | «{hora} · Visitantes · {entidad} ({n})» · «{hora}–{hora} · Visitantes · {entidad} ({n})» · sin revisión: «{hora} · Visitantes» |
| Errores | Los del reporte (**K**): micrófono, cámara, «No se grabó. Toca AUDIO y habla.», «No te escuché bien…» |

**Sin señal.** Todo se guarda en `onsite.db` y sale con la corrida; un reporte marcado sale **antes que todo**.
«Llamar al 123» usa la línea telefónica, no datos. Nada de la pantalla espera al servidor, a Claude ni a Discord.

**Oficina** (`visits:read` ya no basta: `visitors:read`; con la F5, «Más → Visitantes»):

```
│ Visitantes                             │ 24
│ ┌ ⌕ Buscar placa                    ┐  │ 56
│ ‹ Día anterior   Lunes 1 de diciembre   Día siguiente › │
│ ┌────────────────────────────────────┐ │
│ │ 0054 · Magangué Occidente          │ │ 20 negrita
│ │ 9:40–11:20 a. m. · reporta Juan P. │ │ 18
│ │ Air-e (operador de red) · 3 ·      │ │
│ │ GXK123                             │ │
│ │ [✓ Esperados] [↘ Sacaron material] │ │ chips 18, ícono + palabra
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ 0091 · San Luis de Sincé Occidente │ │
│ │ 9:15 p. m. · avisa Karol D.        │ │
│ │ [⚠ Desconocidos] [◷ Sin salida]    │ │
│ └────────────────────────────────────┘ │
```

Chips: «Desconocidos», «No esperados», «Esperados», «Sacaron material», «Sin salida», «De noche», «Sin publicar».
Vacío: «Nadie reportó visitantes este día.» Búsqueda: «Placa GXK123: {n} reportes en el último año», en todas las
granjas; sin nada: «No hay reportes con la placa “{placa}”.» Detalle: cada grupo con nombres y placas tal como se
dijeron, lo que entró y salió, horas dichas, «Lo vio» o «Se lo contaron», fotos, «Oír audio 1 (0:42)», la
transcripción (con los números tapados) y, si la hubo, «Durante la visita de 8:12 a. m.». **Auditoría** ve además
las alertas del reporte y lo que dijo el teléfono, y los reportes aparecen en «Línea de la granja» (A.4). Hasta la
F5: la oficina lee el hilo de la granja y auditoría el canal privado y las consultas de `operacion.md`.

## B.6 Plan: tareas nuevas

Mismo formato y reglas del plan (Global Constraints, reglas de trabajo, «antes de dar una tarea por terminada»).
Bloques de `access.sql` de visitantes: **130–134** (los de O&M van de 100 a 120; se deja hueco). Commits solo si el
dueño los autorizó.

**Dónde entra cada una**

| Orden | Servidor y base (`web/`) | App nativa |
| --- | --- | --- |
| 1 | TOyM.3 (con el banner) | — |
| 2 | **TOyM.V1** ∥ TOyM.4 ∥ TOyM.A1 | — |
| 3 | TOyM.5 → **TOyM.V2** | — |
| 4 | TOyM.6 → **TOyM.V3** | — |
| 5 | TOyM.7 (enmendado; depende de V1) → **TOyM.V4** | — |
| 6 | TOyM.8 ∥ **TOyM.V5** | — |
| 7 | TOyM.9 (con `place.ts`) | — |
| 8 | TOyM.10: migraciones `020000` → `025000` (catálogo) → `029000` → `030000` → `034000` → `035000` → `040000` → `045000` (→ `070000`) | TOyM.12–TOyM.15 |
| 9 | — | **TOyM.V6** → **TOyM.V7** → TOyM.16 (OyM 1 lleva visitantes si los avisos de entrada ya están puestos en las granjas del piloto; si no, la siguiente versión interna) |
| 10 | TOyM.18 (presencia sin coordenadas, `visitantes_sin_presencia`, `farm_timeline`) | TOyM.17–TOyM.18 |
| 11 | — | TOyM.19–TOyM.20 ∥ **TOyM.V8** (con la F5) |
| — | **TOyM.V9** (v2, visitas anunciadas): no se construye ahora | |

**Tareas existentes que cambian por B:** TOyM.7 (columna `visitor_report_id` en `om_alerts`, depende de V1;
`formatAlertMessage` admite alertas sin técnico y con placas); TOyM.10 (orden de migraciones; ADR con las decisiones
de B; `operacion.md`, sección «Visitantes»: buscar por placa, el canal, la retención, sin imprimir nombres); TOyM.13
(la corrida tiene una tercera bandeja, TOyM.V6); TOyM.14 (los botones de V0 los agrega TOyM.V7); TOyM.16 (Apéndice
OyM-B, V1–V7 abajo); TOyM.18 (regla `visitantes_sin_presencia`; `farm_timeline` incluye visitantes); TOyM.20
(Integridad muestra las alertas de visitantes). Del plan nativo: T1.9 (menú de B.5), T2.5 (tercera bandeja), T5.1
(«Más → Visitantes» con `visitors:read`).

## TOyM.V1 — Visitantes en la base: reporte, salida, archivos, revisión y registro encadenado

**Depende de:** TOyM.3 (su migración en el Postgres de prueba). **Va:** justo después de TOyM.3, en paralelo con
TOyM.4.

**Archivos**

- Crear: `web/supabase/migrations/20261202034000_oym_visitor_storage.sql` y `20261202035000_oym_visitors.sql`
- Modificar: `web/supabase/tests/access.sql` (preparación: granja `Q801` en obra con Ana asignada, `Q802` en operación
  del mismo `site_group`, `Q803` de otro terreno, `Q804` de prueba; Fabio, líder, asignado a `Q803`; helpers
  `test.visitor_report(p_id uuid, p_project uuid, p_reported_at text, p_flagged boolean, p_visit uuid) returns jsonb`
  y `test.visitor_extraction(p_groups jsonb, p_source text) returns jsonb`; bloques 130–133),
  `web/supabase/tests/stubs.sql` (la fila de `visitor-media` en `storage.buckets` si el Postgres de prueba la
  necesita)

**Interfaces:** B.3 completa (tipos, siete tablas, índices, RLS, privilegios por columna, inmutabilidad, cadena,
bucket y sus políticas, y las funciones de la tabla).

**Pruebas** (`access.sql`)

- `130. who may report visitors, where, once, and the clock never refuses it`: Olivo (técnico) reporta en cualquier
  granja activa no de prueba; en `Q804` → `42501` «No puedes reportar visitantes ahí.», y con `demo: true` solo en
  `Q804`; Ana en `Q801` y en `Q802` (su terreno) sí, en `Q803` → `42501`; Fabio en `Q803` sí; Gina (oficina), Inés
  (auditora), Eva (rol desconocido) y `anon` → `42501`; el mismo id dos veces → una fila; el id de Olivo enviado por
  Otto → la misma respuesta que una granja ajena (`a stranger's id answers like a farm one may not report at`); el
  mismo id con otra granja → `22023`; `reportedAt` 3 h adelante → la hora del servidor, con el original en
  `client_reported_at`; de hace 16 días → `22023`; `visitId` de otra granja o de Otto → se guarda nulo y el reporte
  entra (`a wrong visit link is dropped, never a refusal`).
- `131. a departure, files, text and reviews go only into one's own report, for 15 days, and the review's facts come
  from its JSON`: la salida una vez (la segunda no cambia `left_at`); una salida anterior a la llegada →
  `left_at = reported_at`; un archivo fuera de su carpeta → `22023`; Otto no sube a la carpeta del reporte de Olivo
  (`storage.objects`); reporte de hace 16 días → falla; la transcripción se guarda una vez; una revisión con dos
  grupos (3 y 2 personas; uno `desconocido`; uno con `sacaron`; placas «gxk-123» y «abc 12d») → `people_count = 5`,
  `unknown_people`, `not_expected`, `materials_out`, `plates = '{GXK123,ABC12D}'`; un JSON con forma rara → valores
  por defecto y la fila entra (`a review is never refused for its shape`); `fuente = me_contaron` →
  `told_by_others`; Otto no revisa el reporte de Olivo.
- `132. the office reads visitor reports, the reporter only his own, nobody else anything, and the phone's claims are
  not the office's`: Gina lee `visitor_reports_between` de todos y, con «gxk 123», encuentra «GXK123» en dos granjas;
  Ana solo los suyos; Fabio (no autor), Otto y `anon`: 0 filas; Gina no lee `client_reported_at` ni `device_id`
  (privilegio de columna) y `visitor_report_detail` no se los da; Inés y Olivo (autor) sí; Gina lee el archivo en
  `storage`, Fabio no; 32 días sin placa → `22023`, con placa hasta 366.
- `133. nothing about visitors is changed or deleted, and every row is in the chain`: `update`, `delete` y `truncate`
  como Olivo, Darío y el dueño de las tablas fallan con «Este registro no se cambia ni se borra.»; `verify_om_ledger()`
  da `ok` con filas de las seis tablas encadenadas; `the chained columns are pinned` (la lista exacta de columnas de
  cada una, como en B.3); con el disparador apagado por el dueño, un `update` a una revisión rompe la cadena en su
  `seq`.

**Pasos**

- [ ] Bloques 130–133; `./scripts/test-db.sh`: falla.
- [ ] Migración. Los literales que lee del JSON (`'desconocido'`, `'no_esperados'`, `'me_contaron'`) llevan comentario
  con su `enum` de TypeScript. Ninguna función ni tabla existente cambia.
- [ ] `./scripts/test-db.sh` → `ALL ACCESS CHECKS PASSED`.
- [ ] Commit: `feat(db): reportes de visitantes en las granjas, de solo agregar y encadenados`

## TOyM.V2 — Visitantes en el servidor: crear, archivos, texto, revisión y salida

**Depende de:** TOyM.V1, TOyM.4 (patrón de repositorio y `correctedCapturedAt`), TOyM.5 (puertos `MediaPorts` de
`report-media.ts`). **Va:** después de TOyM.5.

**Nota de TOyM.V1:** el servidor tapa los números largos (`redactIdNumbers`) **también en el texto escrito**
(`PUT .../text`), no solo en las transcripciones; la base vuelve a taparlos como respaldo (7 o más dígitos, con
espacios, puntos o guiones sueltos; no toca placas, horas, fechas ISO ni cantidades menores; sí tapa seriales, números de
medidor, cantidades de 1.000.000 o más y fechas dd-mm-aaaa: ver la fila de B.2). **La extracción se arma con el mismo
texto que la base guarda**: la transcripción y el texto escrito ya tapados (`redactIdNumbers` y luego lo que
`om_redact_numbers` dejaría, o lo leído de vuelta de la base), nunca con lo crudo; así lo que Claude ordena no puede
llevar un número que la base no conserva. `flaggedUnknown` es
obligatorio y booleano en `POST /api/visitor-reports` (de lo contrario `22023`): el esquema zod no le da valor por
omisión.

**Archivos**

- Modificar: `web/app/config/permissions.ts`, `web/app/core/permissions.test.ts`
- Crear: `web/app/features/visitors/types.ts`, `schemas.ts`, `points.ts`, `extraction.ts`, `review.ts`, `redact.ts` y
  `schemas.test.ts`, `extraction.test.ts`, `review.test.ts`, `redact.test.ts`
- Crear: `web/server/utils/visitors-repository.ts`, `visitors-repository.test.ts`, `web/server/utils/visitor-review.ts`,
  `visitor-review.test.ts`
- Crear: `web/server/api/visitor-reports/index.post.ts`, `[id]/media.post.ts`, `[id]/text.put.ts`,
  `[id]/review.post.ts`, `[id]/departure.post.ts`, `web/server/api/visitor-reports/visitor-reports.test.ts`

**Interfaces:** dominio, esquemas y rutas de escritura de B.4. Además:

```ts
// web/server/utils/visitors-repository.ts
export async function openVisitorReport(event: H3Event, report: VisitorReportOpening): Promise<void>
export async function recordVisitorDeparture(event: H3Event, reportId: string, leftAt: string, clientLeftAt: string | null): Promise<void>
export async function recordVisitorMedia(event: H3Event, reportId: string, media: VisitorMediaInput): Promise<void>
export async function saveVisitorText(event: H3Event, reportId: string, text: { id: string; body: string; writtenAt: string }): Promise<void>
export async function findPublishableVisitorReport(event: H3Event, reportId: string): Promise<PublishableVisitorReport | null>
export async function saveVisitorExtraction(event: H3Event, reportId: string, extraction: VisitorExtraction, covered: VisitorPoint[], reviewMs: number): Promise<void>
export async function recordVisitorReviewFailure(event: H3Event, reportId: string, reviewMs: number): Promise<void>
export async function saveVisitorTranscript(event: H3Event, mediaId: string, text: string): Promise<void>
export async function downloadVisitorMedia(event: H3Event, storagePath: string): Promise<Blob>

// web/server/utils/visitor-review.ts
export async function reviewVisitorReport(event: H3Event, reportId: string, userId: string): Promise<VisitorReviewOutcome>
export async function ensureVisitorReviewed(event: H3Event, reportId: string, userId: string): Promise<void>
```

**Pruebas**

- `permissions.test.ts`: `whoever is on site reports visitors and only the office reads them`; `an O&M technician
  holds exactly terms:accept, visits:create, visitors:report and usage:write`; `an unknown role holds nothing`.
- `extraction.test.ts`: `a grid operator crew is operador_red`; `"no sé quiénes son" is desconocido`; `a dictated ID
  number never reaches the extraction`; `a plate is kept as said, letters and numbers`; `"no sacaron nada" covers
  materials`; `a later audio corrects an earlier one`; `dictated text stays inside its tags`; `a malformed reply is
  null`; `sin_reporte is not heard`; `rows beyond the limits are dropped one by one`.
- `review.test.ts`: `unknown people cover entity and permission`; `a group without a count misses cuantos`; `the
  summary is at most four lines and says how many groups more`.
- `redact.test.ts`: `a number after cédula is covered`; `a number after celular is covered`; `a plate and a quantity
  are kept`; `a serial with letters is kept`.
- `schemas.test.ts`: `a coordinate sent by mistake is stripped`; `flaggedUnknown is required`.
- `visitor-review.test.ts`: `the transcript is redacted before it is saved`; `Groq down records a failed review and
  answers unavailable`; `less than MIN_SPOKEN_CHARS does not call Claude`; `an audio after the departure is told to
  Claude as such`.
- `visitor-reports.test.ts`: `opening corrects the time with clientNow and keeps what the phone said`; `a flagged
  report starts the notice and the alerts without making the phone wait`; `a refused access is FORBIDDEN with the
  database's words`; `media refuses a type a report would refuse`; `the departure corrects its time with clientNow`.
- `endpoints.guard.test.ts` en verde (cada handler pide su permiso).

**Pasos**

- [ ] Pruebas: fallan. Implementar tipos, esquemas, prompt, revisión, tapado, repositorio y handlers.
- [ ] `report-review.test.ts` y `visit-review.test.ts` siguen igual de verdes.
- [ ] `bun run lint && bun run typecheck && bun run test` en `web/`.
- [ ] Commit: `feat(api): reportar visitantes con voz y fotos, revisado por Claude y sin números de documento`

## TOyM.V3 — Visitantes en el hilo de la granja

**Depende de:** TOyM.V2, TOyM.6 (`postToThread`, `messageNonce`, `plain()`, `DISCORD_CONTENT_LIMIT`). **Va:** después de
TOyM.6.

**Archivos**

- Crear: `web/app/features/visitors/discord-message.ts`, `discord-message.test.ts`, `web/app/features/visitors/labels.ts`
- Crear: `web/server/utils/publish-visitor-report.ts`, `publish-visitor-report.test.ts`,
  `web/server/api/visitor-reports/[id]/publish.post.ts`
- Modificar: `web/server/api/visitor-reports/index.post.ts` (el aviso, con `event.waitUntil`),
  `web/server/utils/visitors-repository.ts`

**Interfaces**

```ts
// web/app/features/visitors/discord-message.ts
export function formatUnknownNotice(notice: { farmLabel: string; reporterName: string; reportedAt: string }): string
export function formatVisitorMessage(message: { farmLabel: string; reporterName: string; reportedAt: string; flaggedUnknown: boolean; extraction: VisitorExtraction | null; fallbackText: string | null }): string
export function formatDepartureMessage(departure: { reportedAt: string; leftAt: string; tookOut: readonly VisitorItem[] }): string

// web/server/utils/publish-visitor-report.ts
export enum VisitorPublishOutcome { PUBLISHED = 'published', ALREADY_PUBLISHED = 'already_published', NO_CHANNEL = 'no_channel' }
export async function publishVisitorNotice(event: H3Event, reportId: string): Promise<VisitorPublishOutcome>
/** El reporte y, si ya hay salida, la salida; cada uno una vez. */
export async function publishVisitorReport(event: H3Event, reportId: string): Promise<VisitorPublishOutcome>
```

Orden, repetible en cada paso: autor; `ensureVisitorReviewed`; el reporte con `visitor:{id}` y `record_visitor_post`
(`reporte`); si hay salida y no salió, `visitor-left:{id}` y `record_visitor_post` (`salida`). Ningún archivo va al
hilo.

**Pruebas**

- `discord-message.test.ts`: `the thread never gets a visitor's name, a plate or a photo` (con una extracción que
  trae nombres y placas); `the message never mentions a place`; `unknown people come first`; `nothing said says Sin
  detalles`; `the longest list gives way when it does not fit`; `typed text cannot mention anyone`.
- `publish-visitor-report.test.ts`: `posts once and records it; a retry gets the same message`; `the departure goes
  once and after the report`; `the notice goes before any review`; `without a thread it answers no_channel and the
  report stays`; `Claude down publishes the redacted transcript`.

**Pasos**

- [ ] Pruebas: fallan. Implementar.
- [ ] `bun run lint && bun run typecheck && bun run test`.
- [ ] Commit: `feat(oym): visitantes en el hilo de su granja, sin nombres ni placas`

## TOyM.V4 — Alertas de visitantes

**Nota de TOyM.V1:** `visitantes_de_noche` se vuelve a evaluar al **publicar y al marcar la salida**, no solo al crear el
reporte: la hora que cuenta es `reported_at`, pero la severidad depende de `not_expected` y `unknown_people`, que
llegan con la revisión, después de la creación.

**Nota de TOyM.7:** ninguna alerta de visitantes para una granja **inactiva** (`projects.active = false`): un reporte
guardado allí (la granja se desactivó después de que el teléfono bajó el catálogo) queda para la oficina, pero no
dispara reglas, como no las disparan las de lugar de las visitas a granjas inactivas (TOyM.7). Y (corrección 1 de
TOyM.7) `evaluate_visitor_alerts` toma `pg_advisory_xact_lock(hashtextextended('om_alerts', 0))` antes que nada (el
bloque 117d la encuentra si no), sus alertas llevan `person_id` nulo y `occurred_at = reported_at`, y si nombran a
quien reporta es como `reporter_name`, que `om_unposted_alerts` hoy solo llena para `robo_reportado`: V4 lo extiende
de forma explícita a sus reglas.

**Depende de:** TOyM.7 (enmendado: tipo, `om_alerts.visitor_report_id`, robot, canal privado), TOyM.V3. **Va:**
después de TOyM.7.

**Archivos**

- Crear: `web/supabase/migrations/20261202045000_oym_visitor_alerts.sql`; modificar `web/supabase/tests/access.sql`
  (bloque 134)
- Modificar: `web/app/features/visits/alerts.ts` (`AlertRule`, `ALERT_RULE_LABELS`, `formatAlertMessage` para
  alertas de visitantes), `alerts.test.ts`
- Crear: `web/server/utils/visitor-alerts.ts`, `visitor-alerts.test.ts`
- Modificar: `web/server/utils/sweep-visits.ts`, `sweep-visits.test.ts`, `web/server/api/visitor-reports/index.post.ts`
  y `[id]/publish.post.ts` (`checkVisitorAlerts` con `event.waitUntil`)

**Interfaces**

- Base: `alter type public.om_alert_rule add value` `'desconocidos'`, `'visitantes_de_noche'`, `'material_sale'`,
  `'visitantes_sin_tecnico'`, `'placa_repetida'`; `evaluate_visitor_alerts(p_report_id uuid)` y
  `sweep_visitor_reports(p_now timestamptz)` (B.4), en `plpgsql` (un valor nuevo de un `enum` no se puede usar en un
  cuerpo `sql` validado dentro de la misma transacción).
- `web/server/utils/visitor-alerts.ts`:

  ```ts
  /** As the robot: evaluate, post the new high and medium ones (high ones with up to four of the report's photos,
   *  read with the reporter's own session), record each post. Never throws. */
  export async function checkVisitorAlerts(event: H3Event, reportId: string): Promise<void>
  ```

**Pruebas**

- `access.sql` → `134. each visitor rule fires at its threshold, never names the reporter as its subject, and only the
  robot raises it`: marcado → `desconocidos` alta al crear; revisión con un grupo `desconocido` sin marcar → alta al
  publicar; 20:00 → `visitantes_de_noche` alta si no esperados y media si esperados, 19:59 → nada; `material_sale`
  alta sin esperar y media esperados; `visitantes_sin_tecnico` en `Q802` (en operación) sin visita ± 2 h → media, con
  una visita de Olivo a 1 h 59 min → nada, en `Q801` (en obra) → nada; `placa_repetida` con la placa en otra granja
  hace 29 días → media, hace 31 → nada, si eran esperados → nada; toda alerta de visitantes lleva `person_id`
  nulo y su `visitor_report_id`; dos evaluaciones → una alerta; Olivo, Ana, Inés, Gina y `anon` → `42501`.
- `alerts.test.ts`: `a visitor alert carries the plate and never a name`.
- `visitor-alerts.test.ts`: `the reporter's request never waits for or fails on the alerts`; `only high ones carry
  photos, at most four`; `test farms are never posted`; `the robot session is always closed`.
- `sweep-visits.test.ts`: `yesterday's visitor reports are evaluated for repeated plates`.

**Pasos**

- [ ] Bloque 134; falla; migración; verde.
- [ ] Pruebas de TypeScript; fallan; implementar.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(oym): alertas de visitantes al canal privado, con placa y sin nombres`

## TOyM.V5 — Visitantes para la oficina y auditoría (API)

**Depende de:** TOyM.V2, TOyM.8 (patrón de `Page<T>` y de rangos). **Va:** con TOyM.8.

**Archivos**

- Crear: `web/server/api/visitor-reports/index.get.ts`, `[id].get.ts`, `[id]/media/[mediaId].get.ts`,
  `web/server/api/visitor-reports/office.test.ts`
- Modificar: `web/server/utils/visitors-repository.ts`, `web/app/features/visitors/types.ts` (`VisitorReportRow`,
  `VisitorReportDetail`)

**Interfaces:** las rutas `GET` de B.4, con `Page<T>` (`web/app/types/`), 50 por página; 400 «Elige un rango de hasta
31 días.» (o «…de hasta un año.» con placa).

**Pruebas**

- `office.test.ts`: `a range over 31 days is refused without a plate and allowed up to a year with one`; `the plate
  is normalized before the search`; `the detail carries the phone's claims only for auditors`; `media is served with
  the caller's session`; `a resident gets 403`.

**Pasos**

- [ ] Pruebas: fallan. Implementar.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(api): visitantes para la oficina, con búsqueda por placa`

## TOyM.V6 — Bandeja de visitantes (esbozo; se detalla al empezar)

**Depende de:** T2.1–T2.5, TOyM.9 (patrón de bandeja pura), TOyM.13 (corrida con varias bandejas), TOyM.V2.

**Nota de TOyM.V1:** «SÍ, AVISAR» **siempre acuña un id de reporte NUEVO**: la base responde `22023` («Ese reporte ya
existe con otros datos.») si un id propio ya guardado con `flaggedUnknown = false` se reenvía con `true`, y la
bandeja nunca debe reutilizar el id de un reporte ya creado para convertirlo en aviso. La bandeja nunca omite ni
convierte `flaggedUnknown`: es un booleano obligatorio.

**Archivos:** `web/app/features/visitors/outbox.ts` y su prueba (puro: `VisitorEntry`, `VisitorStore<F>`,
`VisitorsGateway<F>`, `syncVisitorReports`); `src/onsite/outbox/db.ts` (migración de `onsite.db`: `visitor_entries`,
`visitor_files`); `src/onsite/visitors/visitor-store.ts`, `visitor-gateway.ts`; `src/onsite/outbox/runner.ts`.

**Orden por entrada:** crear → archivos → texto → revisión → publicar (cuando está lista: ENVIAR o salir de la
pantalla) → salida → archivos de después → revisión → publicar la salida → terminada. Los reportes marcados se crean
**antes que cualquier otra cosa de la corrida**. `FORBIDDEN` deja la entrada con `accessRefused` y la corrida sigue;
red caída detiene la corrida (las reglas de `~/features/reports/outbox.ts`).

**Pruebas:** `a flagged report goes out before anything else in the run`; `a report left on screen is sent as it
is`; `a departure never goes before its report`; `nothing is lost when the run stops halfway`; `no migration deletes
an unsent visitor report`; `no coordinate is written to onsite.db`; `only the owner's entries are sent`.

**Commit:** `feat(onsite): bandeja de visitantes en la misma corrida, con los desconocidos primero`

## TOyM.V7 — «Reportar visitantes» en el teléfono (esbozo)

**Nota de TOyM.V1:** el botón «SÍ, AVISAR» siempre acuña un id de reporte nuevo (ver TOyM.V6); un reporte ya empezado
sin la alarma no se «convierte» en aviso.

**Depende de:** T1.7a (Jornada), T1.9 (menú), T2.7 (grabadora), T2.8 (fotos), TOyM.14 (O1, O3, O5 del técnico),
TOyM.V6.

**Archivos:** `src/onsite/visitors/VisitorReportScreen.tsx`, `UnknownSheet.tsx`, `DepartureSheet.tsx`,
`VisitorLine.tsx`, `useVisitorReport.ts`, `texts.ts`; modificar `src/onsite/visits/VisitRoom.tsx`,
`VisitHomeScreen.tsx`, los menús del técnico y del residente, `src/onsite/navigation/screens.ts` (`VISITANTES =
'Visitantes'` con `'visitors:report'`, sin `WEB_PATH_FOR_SCREEN`).

**Pruebas:** `the unknown button asks once, then saves and queues before any audio`; `Llamar al 123 opens the dialer
without data`; `leaving the screen with something recorded sends it`; `nothing on screen asks for an ID number`; `the
summary shows what was understood and offers no field to edit`; `a resident finds it in the menu and never on Hoy`;
`inside a visit the farm is the visit's, without asking`; `ya se fueron records once`; `texts-parity` de los **K**;
360×640 y 360×760, letra 1,0 y 1,4.

**Commit:** `feat(onsite): reportar visitantes con voz y foto, y avisar de desconocidos con un toque`

## TOyM.V8 — Oficina: «Visitantes» e Integridad (esbozo)

**Depende de:** T5.1, TOyM.V5, TOyM.20.

**Archivos:** `src/onsite/office/VisitorsScreen.tsx`, `VisitorReportDetailScreen.tsx`, `visitors-service.ts`,
`visitors-texts.ts`; «Más» con «Visitantes» (`visitors:read`); en Integridad, las alertas de visitantes y la «Línea
de la granja» (A.4).

**Pruebas:** `a day with no visitors says so`; `plate search crosses farms`; `chips name each state with icon and
word`; `a tablet shows list and detail side by side`; `the detail never shows a place`.

**Commit:** `feat(office): visitantes de las granjas, con búsqueda por placa`

## TOyM.V9 — (v2) Visitas anunciadas: esquema, no se construye ahora

`om_expected_visitors (id uuid primary key, project_id, kind, entity, window_from, window_to, people_count, plates
text[], announced_by, announced_by_name, announced_at)` y `om_expected_visitor_cancellations`, ambas de solo agregar y
encadenadas; el enlace de un reporte con lo anunciado va en una **tabla nueva** (`om_visitor_report_expectations
(report_id primary key, expected_id)`), porque `om_visitor_reports` ya estará congelada; permiso `visitors:announce`
(oficina); en V2, «Hoy esperan: Air-e (3) · GXK123» y «LLEGARON»; regla `visitantes_no_anunciados` (baja). Depende de
la F5.

**Apéndice OyM-B: casos nuevos**

| # | Caso | Esperado |
| --- | --- | --- |
| V1 | Técnico en visita: «REPORTAR VISITANTES», audio con entidad, placa y «sacaron» | Puntos marcados, «Entendí» con la placa; un mensaje en el hilo **sin** nombres ni placa |
| V2 | «HAY DESCONOCIDOS» → «SÍ, AVISAR» en modo avión; después, señal | Sale antes que todo; aviso en el hilo y alerta alta en el canal en menos de 1 min |
| V3 | «Llamar al 123» en modo avión | Abre el marcador con 123 |
| V4 | Residente, desde el menú | Su obra (o elige en su terreno); nada nuevo en «Hoy» |
| V5 | «YA SE FUERON» y un audio «sacaron el medidor viejo» | Mensaje de salida en el hilo; `material_sale` media en el canal |
| V6 | Dictar «cédula 1.234.567.890» | No está en la transcripción guardada, ni en la extracción, ni en Discord |
| V7 | Salir de la pantalla con un audio grabado | Se envía; la línea aparece en «Visitas de hoy» |

**Review Focus (se suman al plan)**

12. **Datos de terceros.** `the thread never gets a visitor's name, a plate or a photo` (V3); `a dictated ID number
    never reaches the extraction` (V2); `the transcript is redacted before it is saved` (V2); bloque 132 (solo la
    oficina y quien reporta leen).
13. **Una falsa alarma de desconocidos.** `the unknown button asks once, then saves and queues before any audio`
    (V7); bloque 134 (la alerta nunca tiene a quien reporta como sujeto).
14. **Un aviso que no llega.** `a flagged report goes out before anything else in the run` (V6); `the notice goes
    before any review` (V3).

---

# Decisiones tomadas por el dueño y en su nombre

Cada una: decisión · por qué · costo si está equivocada. Las dos primeras son del dueño; el resto, en su nombre (pidió
no preguntar).

1. **(Del dueño) Presencia, nunca coordenadas: el teléfono compara y solo envía el hecho.** · Minimiza el dato más
   sensible del diseño y responde la pregunta que importa (¿estuvo en la granja?). · Un teléfono alterado puede
   mentir; solo `mocked` y el reloj lo delatan. Está dicho en la migración, en este documento y en los términos.
2. **(Del dueño) Una función para reportar visitantes.** · Robos en las granjas. · —
3. **`cerca` es un valor propio del hecho, y no se dobla en `en_granja`.** · Nunca acusa, el registro dice la verdad
   y no confirma puntos mal puestos. · Un valor más que entender en Integridad; si sobrara, no rompe nada.
4. **`fuera` solo más allá de radio + precisión + 250 m de toda granja; la propia se mira primero; adentro de otra
   va antes que cerca de la propia; empates por código.** · Las reglas del viejo SQL, ahora en el teléfono, con
   «fuera» más estricto (de toda granja) como pidió el dueño. · Un robo a 300–550 m del punto de una granja grande
   no da `fuera`; lo cubren la presencia, los visitantes y `sin_reporte`.
5. **La posición tampoco se guarda en el teléfono (`onsite.db`): se usa y se descarta.** · Un teléfono perdido no
   lleva recorridos, y la regla se puede probar. · No se puede volver a juzgar una lectura con un catálogo nuevo:
   el hecho es «lo que el teléfono supo entonces».
6. **Ninguna alerta alta de lugar con una sola lectura: la alta pide dos `fuera` separadas, una tomada durante la
   visita, punto confirmado y sin presencia.** · Abrir en la vía y cerrar al salir es común e inocente. · Una visita
   fingida sin abrir la app durante ella queda en media (que igual llega al canal al instante).
7. **Una lectura o presencia simulada nunca cuenta como presencia ni confirma un punto.** · Es el ataque obvio. · Un
   técnico con un receptor GNSS externo queda sin presencia probada; auditoría lo aclara una vez.
8. **El patrón sube la severidad: tercer `sin_reporte` en 14 días es alta; segundo `sin_cerrar` o `permiso_retirado`,
   media.** · Un olvido no es una sospecha; un patrón sí. · Las dos primeras omisiones de alguien deshonesto llegan
   como media o baja.
9. **Horario: 18–20 h y domingos son baja; la noche es alta solo si abre de noche o ≥ 30 min caen en ella; una
   emergencia, media.** · Así trabaja O&M (el sol se pone a las 6) y las emergencias existen. · Un robo a las 7 p. m.
   con visita abierta da solo baja por horario; lo cubren `material_retirado` y los visitantes.
10. **Presencia: solo llegadas confirmadas tras 2 min, con la hora de entrada; el permiso en su propia tabla; el
    servidor une los saltos.** · Pasar por la vía no es presencia ni tiene por qué salir del teléfono. · Una parada
    de menos de 2 min no queda.
11. **Presencia de noche es alta; una justificación de auditoría la baja por 90 días en esa granja para ese
    técnico.** · Quien vive al lado no debe recibir una alta cada noche, y lo decide una persona, no un umbral. · Una
    justificación equivocada da 90 días de bajas (siguen en el resumen diario).
12. **«Línea de la granja» (`farm_timeline`) para auditoría.** · La pregunta del día después de un robo es «¿quién
    estuvo ahí?». · Una función más.
13. **Reportan técnicos (con o sin visita), residentes, líderes y admins con obra; la oficina no.** · Ve quien está;
    las obras también sufren robos y comparten terreno con granjas en operación. · Más mensajes de visitantes en los
    hilos de obra; son voluntarios.
14. **Para el residente, en el menú; para el técnico, también a la vista en «Hoy» y en la visita.** · No quitarle alto a
    AUDIO al residente; cuidar la granja es parte de la visita. · Un toque más para el residente.
15. **Un reporte por llegada (varios grupos), con la salida en un toque y un audio opcional.** · La llegada siempre se
    cuenta; la salida, como reporte aparte, se perdería. · Muchas salidas sin hora; las horas dichas quedan como
    texto.
16. **«HAY DESCONOCIDOS» con confirmación, aviso antes del audio, primero en la corrida, y «Llamar al 123».** · Es el
    caso urgente; la confirmación protege el canal de toques perdidos. · Un toque más en una emergencia.
17. **«Entendí:» en pantalla, sin campos que editar; se corrige por voz.** · Una placa mal oída cuesta más que un
    punto faltante, y los formularios rompen «voz primero». · Si Claude oye mal dos veces, la placa queda mal; la
    foto de la placa lo remedia.
18. **Salir de la pantalla con algo grabado envía.** · Nada queda a medias en un teléfono. · Sale un reporte incompleto;
    se completa con la salida.
19. **Ni cédulas ni teléfonos; nombres solo como se dijeron; placas normalizadas; transcripción con los números de
    documento tapados; el audio intacto.** · Minimización con terceros; la placa sí sirve. · Un número dictado queda
    en el audio (límite dicho).
20. **Fotos de vehículos, placas, documentos y materiales; de personas, solo desconocidas o no autorizadas, desde
    lejos; nunca reconocimiento facial.** · Evidencia donde importa, sin galería de caras de terceros. · Si jurídica
    lo pide, se quitan las fotos de personas (dos textos y una prueba).
21. **Aviso de privacidad en la entrada de cada granja y obra antes de encender la función.** · Es la base legal:
    informar antes y que la entrada sea conducta inequívoca. · Trabajo físico; sin avisos, la función espera.
22. **Visitantes, 24 meses; más solo con un caso abierto.** · Son terceros: lo que dura una investigación, no la
    historia de la granja. · Un faltante descubierto a los 25 meses sin caso abierto ya no tendrá sus visitantes.
23. **Leen quien reportó, la oficina (`visitors:read`) y auditoría; no los líderes ni otros residentes.** ·
    Minimización. · Un líder que quiera saber quién entró a su obra lo ve en el hilo, sin nombres ni placas.
24. **En el hilo de la granja, sin nombres, placas ni fotos; en el canal privado, alertas con placa (y fotos si es
    alta), nunca nombres.** · El hilo lo lee mucha gente; la placa es lo que pide la policía. · La oficina no ve
    placas hasta la F5 (las pide a auditoría o al runbook).
25. **Tablas y bucket propios, de solo agregar y encadenados; sin `details jsonb`; los hechos los calcula la base del
    JSON.** · Un reporte sin visita, y prueba que se sostiene. · Código parecido al de visitas, compartido por
    puertos.
26. **Migración de visitantes (`034000` y `035000`) antes que la de alertas (`040000`), y `om_alerts.visitor_report_id` desde su creación.**
    · Una columna de una tabla encadenada no se agrega después. · TOyM.7 espera a TOyM.V1, que es corta.
27. **Sin ubicación en los reportes de visitantes; los cruces salen de la visita y la presencia; `visitantes_sin_presencia`
    es baja y respeta «me contaron».** · Decisión A, y nunca culpar a quien avisa de lejos. · Hasta OyM 2, un reporte
    inventado por un técnico sin visita no se cruza con nada.
28. **Visitas anunciadas, en v2.** · Pide pantallas de oficina que no existen, y el campo no puede depender de ellas.
    · «¿Los esperabas?» lo dice quien está ahí, no la oficina.
29. **Términos: borrador `2026-12-02`, con la cláusula del teléfono, la de visitantes y la corrección de los líderes.**
    · No hay nada publicado; es el momento barato. · Ninguno.
30. **OyM 1 lleva visitantes si los avisos de entrada ya están puestos en las granjas del piloto.** · Los robos son la
    razón de la fase y la plomería es la misma. · Si no están, sale en la versión interna siguiente.

---

# Lo que solo el dueño puede hacer

1. **Jurídica:** revisar y aprobar el texto de A.5 (llenar `{NIT}`, `{CORREO_DATOS}` y `{URL_POLITICA}`; confirmar
   SOLENIUM S.A.S.), en especial que «no salen del teléfono» se cumple también con las geocercas, y la cláusula 3 de
   visitantes; aprobar el **aviso de la entrada** (B.2); confirmar la base legal para los datos de visitantes (aviso
   más conducta inequívoca) y para los intrusos; las fotos de personas desconocidas; las placas en Discord
   (transferencia internacional); la entrega a autoridades al denunciar; la retención de 24 meses; y ajustar la
   Política de monitoreo de O&M (diseño §18.1) a «presencia, no coordenadas».
2. **Instalar el aviso** en la entrada de cada granja y obra (letrero de 60 × 40 cm, legible a 2 m), empezando por las
   granjas con robos, y guardar una foto de cada uno instalado. Sin aviso, la función de visitantes no se enciende ahí.
3. **Decírselo al equipo:** el mensaje de A.5 a los técnicos y, a técnicos y residentes: «Si llega gente a una
   granja, repórtala en la app. Si no sabes quiénes son, no te acerques: toca HAY DESCONOCIDOS y, si hay peligro,
   llama al 123.»
4. **Quién actúa ante un aviso de desconocidos:** quién del canal privado llama a la policía o a la vigilancia, y en
   cuánto tiempo. Si hay una empresa de vigilancia con línea propia, pasar el número (un segundo botón de llamada, v2).
5. **Confirmar** que el canal privado (≤ 3 personas, nadie de O&M ni de su línea de mando) puede recibir placas y
   fotos de visitantes.
6. **Lista de contratistas y operadores** que suelen entrar a cada granja (para que auditoría reconozca a los
   esperados, y base de las visitas anunciadas de v2).
7. **Autorizar** que los visitantes entren en OyM 1 (decisión 30) y la prioridad de TOyM.V1–TOyM.V5 justo después de
   TOyM.3.
8. **El aviso de la entrada va antes de encender el reporte de visitantes en cada granja.** Si el despliegue pasa de las
   granjas piloto, hace falta un interruptor por granja (una tabla nueva después; hoy la función vale para toda granja
   a la que quien reporta tiene acceso).
9. **Derechos de los visitantes (conocer, corregir, suprimir) frente a tablas de solo agregar y encadenadas:** decisión
   jurídica. Hoy nada se cambia ni se borra; la purga de 24 meses (diseño §12.1) tendría que sacar filas encadenadas
   con un procedimiento que deje constancia.
10. **Un líder regional en una granja de su región donde no está asignado no puede reportar visitantes hoy**
    (`can_report_visitors_at` pide estar asignado). Decisión del dueño; el cambio es solo de la función, sin tocar
    tablas.

(Para el controlador, no para el dueño: el banner del principio —`cerca` en el tipo y el `check`— antes de aplicar la
migración de TOyM.3.)

