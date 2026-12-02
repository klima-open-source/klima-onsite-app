# Klima Onsite nativo — Fase OyM: visitas de O&M (plan)

> **Para agentes:** se ejecuta tarea por tarea, con `superpowers:subagent-driven-development` (recomendado) o
> `superpowers:executing-plans`. Los pasos usan casillas (`- [ ]`). El diseño que manda está en
> [`2026-12-01-visitas-oym-design.md`](./2026-12-01-visitas-oym-design.md) («diseño §n»); este plan no lo
> repite y lo cita por sección. Se suma al plan nativo [`2026-12-01-plan.md`](./2026-12-01-plan.md) («plan»)
> y a sus enmiendas [`2026-12-01-ux-plan-amendments.md`](./2026-12-01-ux-plan-amendments.md) («enmiendas»).

**Meta.** Que cada visita de un técnico de O&M a una granja quede registrada en la app nativa Klima Onsite —
llegada, salida, granja, persona, ubicación verificada y un reporte por voz y fotos—, publicada en el hilo de la
granja, con alertas para un grupo pequeño de auditoría y un registro que nadie puede cambiar; con la ubicación
autorizada una sola vez en los términos y nunca mencionada en la pantalla.

**Arquitectura.**

- **OyM-A (servidor y base, `web/`, empieza hoy):** tablas de solo agregar en Supabase con RLS, funciones
  `security definer`, endpoints Nitro con bearer (T1.1), revisión con Claude, Discord y alertas evaluadas por el
  robot. No depende de la F1 ni de la F2.
- **OyM-B (app nativa):** la casa del técnico («Hoy» de visitas) con Jornada, la bandeja de visitas en
  `onsite.db` sobre la corrida de la F2, la grabadora y las fotos de la F2, y un módulo nativo propio de
  geocercas.
- El dominio puro (tipos, esquemas, revisión, mensaje de Discord, bandeja de visitas) vive en
  `web/app/features/visits/` y `web/app/features/terms/`, y la app lo importa con `~/`.

**Stack.** El del plan nativo (RN 0.85.3, nueva arquitectura, Hermes, op-sqlite, zod 4.4.3, ofetch 1.5.1) y el
de Klima (Nuxt 4/Nitro en Vercel, Supabase, Groq, Claude, Discord). **Sin dependencias nuevas** salvo, si el
spike lo exige, `react-native-background-geolocation` (TOyM.11, decisión 16 del diseño).

**Tamaños (aproximados, como el plan):** S ≤ 1 semana · M de 2 a 4 semanas · L más de 4.

| Bloque | Qué entrega | Tamaño | Depende de | Empieza |
| --- | --- | --- | --- | --- |
| OyM-A (TOyM.0–TOyM.10) | Servidor y base completos, con pruebas de acceso, Discord y alertas | M | Aprobación del corte (TOyM.0) | **Hoy** |
| TOyM.11 | Spike de geocercas en teléfonos | S | Teléfonos de prueba | **Hoy** |
| OyM 1 (TOyM.12–TOyM.16) | Primera versión usable para técnicos | S–M | F1 (T1.3–T1.9, T1.7a, T1.7b), F2 (T2.1–T2.9, T2.13), OyM-A | Al cerrar la infraestructura de la F2 |
| OyM 2 (TOyM.17–TOyM.18) | Geocercas, avisos de llegada y salida, presencia | M | OyM 1, TOyM.11, declaración de Play | Después de OyM 1 |
| Oficina (TOyM.19–TOyM.20) | «Visitas», «Integridad», técnicos y puntos | S + S | T5.1 (pestañas de oficina), TOyM.8 | Con la F5 |
| TOyM.21 | Verificación de cara por visita | S | Consentimiento v6, enmienda de frontera | Condicional |

---

## Dónde vive cada archivo

- **Rutas sin prefijo:** este repositorio (`/Users/edospinas/Claude/fingerprint`), rama `unified`.
- **Rutas `web/…`:** el servidor, el dominio puro y Supabase de Klima, **en este repositorio**. Desde TOyM.0,
  `web/` es la fuente del servidor y de la base (corte del servidor adelantado, diseño decisión 17): las tareas
  `web/` de este plan se hacen aquí y no en `klima-onsite`, y `scripts/sync-web-snapshot.sh` queda bloqueado.
  Esto **enmienda** la regla del plan «Hasta el corte (F7), esas tareas se hacen en el repositorio
  `klima-onsite`» para todo lo que es servidor y base.
- **Producción** se despliega desde un worktree limpio de `unified` en el commit acordado, con `cd web` y el
  `.vercel/` copiado de `klima-onsite`, **solo con la confirmación del dueño y por el controlador**
  (`web/docs/operacion.md`: migración, después código).
- **Commits:** solo si el dueño los autorizó; si no, el paso «Commit» se salta. **Nada se sube** a GitLab ni a
  GitHub sin que el dueño lo diga.
- **graphify:** si existe `graphify-out/graph.json`, se siguen las reglas de `AGENTS.md`; si no, no aplican.

---

## Global Constraints

### Decisiones del diseño (obligatorias; el detalle está en el diseño)

1. **La visita es la unidad** (diseño §3): una granja, una persona, llegada y salida, reporte de cinco puntos;
   una abierta a la vez por técnico; abrir otra cierra la anterior (`siguiente_visita`); 12 h abierta se
   cierra sola (`automatico`).
2. **Solo nativo** (decisión 21). Ninguna página, componente ni composable web para O&M.
3. **Rol `tecnico_oym`** con `terms:accept`, `visits:create` y `usage:write`; oficina con `visits:read`;
   auditoría con `visits:audit` **y** `app_metadata.auditor = true` (diseño §9.1).
4. **Términos una vez por versión** (diseño §4.1, §13): obligatorios para `tecnico_oym`; si no acepta, no usa la
   app como O&M. La decisión se guarda siempre, también la negativa.
5. **Después de aceptar, nada en la app menciona la ubicación** (diseño §4.5): ni distancias, ni «fuera de la
   granja», ni avisos de permiso o GPS. Lo único derivado: el orden callado de la lista de granjas y, en OyM 2,
   «Llegaste a {granja}. Abre tu visita.» / «Saliste de {granja}. Cierra tu visita.».
6. **Nunca se bloquea** abrir, contar, cerrar ni enviar una visita, falle lo que falle (señal, GPS, permisos,
   cara, Groq, Claude, Discord, términos nuevos para lo que ya está en la bandeja). El hueco se registra y
   llega a auditoría.
7. **Ubicación** solo al abrir, al cerrar, cada 10 min con la visita abierta y la app en pantalla, y en las
   geocercas de granjas (diseño §5). Los técnicos no mandan `location_pings`.
8. **La oficina no ve ubicaciones; los técnicos no ven alertas; Discord nunca lleva coordenadas.**
9. **Solo agregar:** ninguna tabla de O&M admite `update`, `delete` ni `truncate`, para nadie (diseño §8.6).
10. **Los datos biométricos nunca van a Klima** (plan, Restricción 3; enmiendas §2.2). OyM 1 usa la asistencia de
    hoy tal cual; la verificación por visita es TOyM.21 y es condicional.

**Antimetas (del diseño):** mostrarle al técnico su ubicación o un reproche; que el GPS elija la granja;
perder o bloquear una visita; esconder los indicadores del sistema operativo.

### Restricciones (del plan nativo, vigentes)

1. **La web de Klima no cambia de comportamiento.** Todo cambio de servidor es aditivo: con cookies, el camino
   es el de hoy; tablas, funciones y rutas son nuevas; una función que cambia de forma recibe nombre nuevo; las
   migraciones solo agregan. «Ampliar, nunca romper». En este plan **no se reemplaza ninguna función existente**
   (tampoco `apply_solarverso_sync`).
2. **La asistencia funciona exactamente igual** en lo protegido (enmiendas §2.1). «Invocar no es cambiar».
3. **Los datos biométricos nunca van al servidor de Klima.** Fronteras de enmiendas §2.2.
4. **Ningún token fijo de la API de Klima va compilado en la app.** Los secretos nuevos
   (`NUXT_DISCORD_SECURITY_CHANNEL_ID`) viven en Vercel.
5. **No se fusionan historias de git.**
6. **No se leen `.env*` (salvo `.env.example`), `.env.residentes` ni `*.xlsx`, y no se imprimen llaves.**
7. **Una migración de `onsite.db` nunca borra entradas sin enviar**, y hay una prueba que lo exige.
8. **No se suprime ningún indicador del sistema operativo** (diseño §14.3): ni el ícono de ubicación, ni los
   avisos de acceso en segundo plano, ni las preguntas de iOS.

### Reglas de trabajo (de `web/CLAUDE.md` y del plan; obligatorias)

- Nunca `any` ni `as any`; `unknown` y angostar. `enum` para conjuntos cerrados; sin magic strings.
- **Services** son los únicos que llaman a la API desde el cliente (en nativo, `src/onsite/**/…-service.ts` sobre
  `OnsiteApi`). En el servidor, las consultas solo en `web/server/utils/*-repository.ts`; handlers delgados
  (validan, invocan, responden); cada servicio externo lo conoce un solo archivo.
- Cada handler de `web/server/api/` empieza por `event.context.requirePermission(...)`
  (`endpoints.guard.test.ts` debe seguir en verde). Rutas de cron fuera de `/api`, con `CRON_SECRET`.
- Errores por `normalizeError`/`AppError` y `logger.error(scope, err)`; nada de `console.error` suelto.
- Permisos denegados por defecto; cada permiso nuevo con su consumidor. Sin barrels; imports por ruta real
  (`~/…`, `~~/…`). Cero exports sin consumidor (una prueba no cuenta). Cambios mínimos y acotados.
- **Supabase:** nunca `service_role`; RLS en la misma migración que crea la tabla, con políticas por operación;
  funciones `security definer` con `set search_path = ''`, `revoke … from public, anon`, `grant … to
  authenticated`, y que empiezan por comprobar quién llama; índices en claves foráneas y en lo que filtran las
  políticas; listados paginados; constraints en la base. Cada migración es un archivo nuevo, **nunca se edita una
  existente**, y quien implementa **no** la aplica a producción.
- **Pruebas de acceso:** cada migración trae sus bloques en `web/supabase/tests/access.sql`, **desde el 100**
  (78–83 están reservados por las F2 y F3 del plan; 70–77 los trae TOyM.0), antes de `\echo 'ALL ACCESS CHECKS
  PASSED'`, incluido el negativo: alguien que no debería poder.
- **Pantallas de campo:** texto ≥ 18 sp, controles ≥ 56 dp, contraste ≥ 7:1, `maxFontSizeMultiplier = 1.4`,
  probado a 360×640 y 360×760, tema claro único, componentes Jornada (`src/ui/`), sin `react-native-paper`.
  Oficina: ≥ 16 sp en tablas de tableta.
- **Textos:** los de Klima se copian exactos y entran a `texts-parity`; los nuevos (diseño §4, §11) van en
  `src/onsite/visits/texts.ts`, `src/onsite/terms/texts.ts` y `src/onsite/office/visits-texts.ts`, marcados
  «propuesto». El texto legal es `web/app/features/terms/text.ts` y solo lo cambia jurídica.
- **Antes de dar una tarea por terminada:** en la raíz, `npm run lint`, `npm run typecheck`, `npm test --
  --runInBand`; en `web/`, `bun run lint`, `bun run typecheck` (los 2 errores previos de `gandalf/` no se tocan;
  ningún error nuevo), `bun run test`; si se tocó `web/supabase/`, `./scripts/test-db.sh` hasta `ALL ACCESS
  CHECKS PASSED`. O `scripts/verify-all.sh --db`. Se corre de verdad y se lee la salida.

### Constantes con sus valores exactos

Las de la app viven en `web/app/features/visits/rules.ts` (las importa el nativo) o en `src/onsite/visits/`;
las de las reglas de alerta viven **solo en el SQL**, nombradas en comentarios y fijadas en sus bordes por
`access.sql` (diseño §10). Ninguna se exporta sin consumidor.

| Constante | Valor | Dónde |
| --- | --- | --- |
| `TERMS_VERSION` | la fecha de aprobación de jurídica (`'2026-12-01'` en borrador) | `web/app/features/terms/text.ts` |
| `TERMS_REQUIRED_ROLES` | `[UserRole.OM_TECHNICIAN]` | `web/app/features/terms/text.ts` |
| `MAX_FIXES_PER_REQUEST` | `50` | `web/app/features/visits/rules.ts` |
| `OM_FIX_INTERVAL_MINUTES` | `10` | `web/app/features/visits/rules.ts` |
| `OM_GOOD_ACCURACY_M` (orden de granjas) | `500` | `web/app/features/visits/rules.ts` |
| `OM_ARRIVAL_DWELL_MINUTES` · `OM_DEPARTURE_PROMPT_MINUTES` | `2` · `15` | `src/onsite/visits/geofence-plan.ts` |
| `OM_GEOFENCES_ANDROID` · `OM_GEOFENCES_IOS` · `OM_REFRESH_REGION_MIN_M` · `OM_GEOFENCE_MIN_RADIUS_M` | `90` · `19` · `2000` · `200` | `src/onsite/visits/geofence-plan.ts` |
| En SQL | `OM_MAX_ACCURACY_M 500`, `OM_DEFAULT_RADIUS_M 300`, radio 100–2000, `OM_FAR_MARGIN_M 250`, `OM_OPEN_DAYS 15`, `OM_REPORT_GRACE_HOURS 2`, `OM_AUTO_CLOSE_HOURS 12`, `OM_LONG_VISIT_HOURS 8`, noche 20–5, jornada 6–18 lunes a sábado, `OM_CLOCK_ALERT_MINUTES 10`, `OM_LATE_FLAG_HOURS 1`, `OM_LATE_ALERT_HOURS 24`, punto dudoso 3 visitas · 2 técnicos · 300 m · 30 días · precisión ≤ 100, `OM_PRESENCE_MIN_MINUTES 10` | migraciones de TOyM.3, TOyM.7 y TOyM.18 |
| Se reutilizan (importadas) | `MAX_LOCATION_WAIT_MS 20_000`, `MAX_MEDIA_BYTES`, `MAX_VOICE_NOTE_SECONDS 180`, `MAX_PHOTOS_PER_REPORT 12`, `MIN_SPOKEN_CHARS`, guardas de `recording.ts` | `web/app/features/reports/*` |
| Cron | `/cron/oym-sweep` · `30 10 * * *` (5:30 a. m. de Bogotá) | `web/vercel.json` |

---

## Review Focus

Las formas en que esta fase puede **acusar a alguien sin razón** o **no ver un hecho real**. Cada una tiene
pruebas con nombre en su tarea.

1. **Deriva del GPS en el borde de la granja.** Una lectura a 320 m con precisión 30 no es «fuera». El borde lo
   juzga el teléfono (función pura del dominio compartido: `en_granja` si `d ≤ r + a`, `cerca` hasta +250 m, `fuera`
   más allá, `sin_ubicacion` si `a > 500`); sus pruebas con nombre (`a reading at radius plus accuracy is on the farm,
   and far needs 250 m more`, `a reading vaguer than 500 m is unknown, never far`) viven en TOyM.4/9/15, no en el
   SQL del bloque 106. La alerta «lejos» no se dispara con `cerca`.
2. **Carros y cuadrillas compartidas.** Dos técnicos llegan juntos y uno abre la visita. Pruebas: TOyM.18,
   bloque 119 → `presence during a crew mate's open visit is low`; TOyM.5, extracción → «Quién más estaba» se
   guarda.
3. **El punto de la granja está mal.** Todas las visitas salen «lejos». Pruebas: TOyM.7, bloque 115 → `a
   doubtful point is flagged once per point, and again after a new point`; `alerts.test.ts` → `a far alert on a
   doubtful point says the point may be wrong`; TOyM.3, bloque 106 → `a corrected point is used from then on and
   old verdicts stay`.
4. **Sincronización tardía.** Una visita abierta sin señal llega al día siguiente. Pruebas: TOyM.9 → `a visit
   opened and closed without signal goes out in order with its phone times`; TOyM.7, bloque 113 → `a late
   arrival is low and the night rule reads the phone's corrected time, not the arrival`.
5. **Reloj corrido.** Pruebas: TOyM.4 → `opening corrects the time with clientNow and keeps what the phone
   said`; TOyM.7, bloque 113 → `a clock 11 min off is reloj_corrido and 9 min is not`; TOyM.15 → `the clock
   anchor travels with every reading`.
6. **Dos granjas en un terreno.** Pruebas: TOyM.3, bloque 106 → `a reading on the farm next door is otra_granja,
   never lejos`; TOyM.7, bloque 113 → `otra_granja is media and never alta`.
7. **Un hecho que no se ve.** El técnico nunca abre visita (solo lo ve OyM 2), apaga el GPS o niega el permiso.
   Pruebas: TOyM.15 → `a denied permission becomes a reading with sin_permiso and nothing on screen`; TOyM.7,
   bloque 113 → `a visit with no usable reading is sin_ubicacion`; TOyM.18, bloque 118 → `presence with no visit
   is raised`.
8. **Una visita que se pierde o se bloquea.** Pruebas: TOyM.9 → `a refused access keeps the visit queued and lets
   the rest through`; TOyM.13 → `no migration deletes an unsent visit`; TOyM.14 → `ABRIR VISITA always works,
   with attendance pending or terms of a new version on a visit already open`; TOyM.15 → `opening never waits
   for a reading`.
9. **Alterar el registro.** Pruebas: TOyM.3, bloque 109 → `nothing written is changed or deleted, by anyone, and
   tampering shows in the chain`.
10. **Avisarle al sospechoso.** Pruebas: TOyM.7, bloque 116 → `only auditors read alerts`; TOyM.6 → `the visit
    message never mentions a place`; TOyM.14 → `the screen never mentions location`.

---

# Fase OyM — Visitas de O&M

## OyM-A — Servidor y base en `web/` (empieza hoy)

**Meta.** Todo lo que la app de los técnicos necesita del servidor, probado contra un Postgres real, desplegable
antes de que exista la app (no lo llama nadie hasta OyM 1).

**Aceptación.** `scripts/verify-all.sh --db` en verde con los bloques 100–117; un `tecnico_oym` de prueba abre,
ubica, cuenta, cierra y publica una visita con `curl` y bearer contra `scripts/local-stack` (TOyM.10), el
mensaje aparece en el Discord simulado y la alerta en el canal simulado.

## TOyM.0 — Poner `web/` al día con producción y adelantar el corte del servidor (controlador)

**Archivos**

- Modificar: `web/**` (lo que cambió en `klima-onsite` entre `3df3adf` y el commit de producción, con los terrenos
  `20261201000000_site_groups`), `web/.klima-snapshot`
- Modificar: `scripts/sync-web-snapshot.sh` (se niega a correr si `web/` tiene commits propios)
- Modificar: `__tests__/repo/web-snapshot.test.ts` (o el archivo de la prueba `web-snapshot` de la T0.2)

**Interfaces**

```sh
# scripts/sync-web-snapshot.sh — nueva guarda al principio
# Si web/ tiene commits propios desde la última instantánea, rsync --delete los borraría.
last="$(cut -d' ' -f1 "$dest/.klima-snapshot")"
if [ -n "$(git -C "$root" log --format=%H -1 --grep="web/ = klima-onsite@$last" --invert-grep -- web)" ]; then
  echo "web/ tiene cambios propios: sincroniza con un parche de tres vías (TOyM.0), no con este script." >&2
  exit 1
fi
```

(La condición exacta la ajusta quien implementa; la regla es: **con commits propios en `web/`, el script no
copia nada**.)

**Pruebas**

- `web-snapshot.test.ts` → `the sync refuses when web/ has its own commits`.
- `access.sql` corre con los bloques 70–77 de los terrenos y los 1–69 de antes.

**Pasos**

- [ ] Confirmar con el dueño el corte adelantado (diseño, decisión 17) y el commit de producción de
  `klima-onsite`.
- [ ] Generar el parche: `git -C /Users/edospinas/Claude/klimaonsite diff 3df3adf <sha-prod> -- .
  ':!.superpowers' ':!.claude' ':!.agents' > "$TMPDIR/klima-3df3adf-prod.patch"` y revisar que no traiga
  `.env*`, `*.xlsx` ni secretos.
- [ ] Aplicarlo con `git apply --3way --directory=web`; resolver los choques conservando T1.1 y T1.2 (bearer y
  sesión nativa). Esperado: choques solo si `klima-onsite` tocó `server/middleware/auth.ts` o `auth-api.ts`.
- [ ] `scripts/verify-all.sh --db`: verde, con los bloques de los terrenos.
- [ ] Escribir en `web/.klima-snapshot` el sha de producción y `corte-servidor`; agregar la guarda al script y su
  prueba.
- [ ] El controlador despliega una vez desde un worktree limpio de `unified` (`cd web`, `.vercel/` copiado) y
  corre la prueba de humo de `web/docs/operacion.md`: el comportamiento debe ser idéntico al de producción.
- [ ] Commit: `chore(web): terrenos traídos de producción y web/ como fuente del servidor`

## TOyM.1 — Rol `tecnico_oym`, permisos, auditoría y términos

**Archivos**

- Crear: `web/supabase/migrations/20261202000000_oym_role_terms.sql`
- Modificar: `web/supabase/tests/access.sql` (preparación: `olivo` y `otto` con rol `tecnico_oym`, `ines` con rol
  `calidad` y `auditor: true`; helper `test.sign_in_with(p_user uuid, p_role text, p_app_meta jsonb)`; versión de
  prueba en `terms_versions` insertada como dueño; bloques 100–101)
- Modificar: `web/app/types/user.ts`, `web/app/config/permissions.ts`, `web/app/core/permissions.test.ts`,
  `web/server/utils/auth-api.ts`, `web/server/utils/auth-api.test.ts`
- Crear: `web/app/features/terms/types.ts`, `web/app/features/terms/schemas.ts`,
  `web/app/features/terms/text.ts`, `web/app/features/terms/terms.test.ts`
- Crear: `web/server/utils/terms-repository.ts`, `web/server/api/terms/index.get.ts`,
  `web/server/api/terms/index.post.ts`, `web/server/api/terms/terms.test.ts`

**Interfaces**

```ts
// web/app/types/user.ts
export enum UserRole { /* …los cinco de hoy… */ OM_TECHNICIAN = 'tecnico_oym' }
export interface User extends BaseEntity { /* … */ auditor?: boolean }   // app_metadata.auditor === true

// web/app/config/permissions.ts
// Permission gana 'terms:accept' | 'visits:create' | 'visits:read' | 'visits:audit'
// ROLE_LABELS[OM_TECHNICIAN] = 'Técnico de O&M'
// ROLE_PERMISSIONS:
//   ADMIN:            lo de hoy + 'terms:accept', 'visits:read', 'visits:audit'
//   COORDINATOR/QUALITY (OFFICE_READER_PERMISSIONS): + 'terms:accept', 'visits:read', 'visits:audit'
//   REGIONAL_LEADER, RESIDENT: + 'terms:accept'
//   OM_TECHNICIAN:    ['terms:accept', 'visits:create', 'usage:write']

// web/app/features/terms/types.ts
export enum ClientPlatform { ANDROID = 'android', IOS = 'ios', WEB = 'web' }
export interface TermsDecision { version: string; accepted: boolean; decidedAt: string }
export interface TermsStatus { version: string; required: boolean; text: string; decision: TermsDecision | null }

// web/app/features/terms/text.ts
export const TERMS_VERSION: string
export const TERMS_TEXT: string            // diseño §13, palabra por palabra
export const TERMS_REQUIRED_ROLES: readonly UserRole[]
export function termsRequiredFor(role: UserRole): boolean
/** «{NIT}», «{CORREO_DATOS}», «{URL_POLITICA}»… que jurídica aún no llenó. */
export function unfilledPlaceholders(text: string): string[]

// web/app/features/terms/schemas.ts
export const TermsDecisionSchema = z.object({
  version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  accepted: z.boolean(),
  platform: z.enum(ClientPlatform),
  appVersion: z.string().min(1).max(40),
  clientDecidedAt: z.iso.datetime({ offset: true }),
})

// web/server/utils/terms-repository.ts
export function termsSha256(text: string): string           // node:crypto
export async function loadTermsStatus(event: H3Event): Promise<{ current: string | null; decision: TermsDecision | null }>
export async function recordTermsDecision(event: H3Event, input: z.infer<typeof TermsDecisionSchema>): Promise<void>
```

Base (diseño §8.1–§8.3): `client_platform`; `is_om_technician()`, `is_auditor()`, `is_demo_account()`; `terms_versions` y
`terms_acceptances` con RLS; `record_terms_decision`, `my_terms_status`, `has_accepted_terms`.

API: `GET /api/terms` y `POST /api/terms` (`terms:accept`, diseño §9.2). `GET` responde 503 «Los términos aún
no están publicados.» si `TERMS_VERSION` no está en `terms_versions` o si `unfilledPlaceholders(TERMS_TEXT)` no
está vacío; `POST` con otra versión → 400 «Esa versión de los términos ya no está vigente.».

**Pruebas**

- `access.sql`:
  - `100. only someone of the app records a decision, only for herself, and only on a published text`: Olivo
    acepta → una fila con su id, nombre y rol de la sesión; un hash que no es el de la versión → `22023`; Eva (rol
    desconocido) y `anon` → `42501`; Olivo no lee la fila de Otto; Gina lee las dos; un `insert` directo falla.
  - `101. a technician who never accepted, or who withdrew, is not taken as accepted`: `has_accepted_terms` falso
    sin filas; verdadero después de aceptar y para un instante posterior; falso para un instante anterior; falso
    después de un «no acepto» posterior.
- `permissions.test.ts`: `an O&M technician holds exactly terms:accept, visits:create and usage:write`; `the office
  reads and audits visits but never creates them`; `a resident gains only terms:accept`; `an unknown role holds
  nothing`.
- `auth-api.test.ts`: `auditor is true only when app_metadata says exactly true`.
- `terms.test.ts`: `the technician's role is the only one required for now`; `placeholders are found by name`.
- `web/server/api/terms/terms.test.ts`: `terms are not offered while the text has placeholders or is not
  published`; `a decision on another version is refused`; `the server, not the phone, computes the text's hash`.

**Pasos**

- [ ] Escribir los bloques 100–101 y correr `./scripts/test-db.sh`: falla.
- [ ] Escribir la migración; `./scripts/test-db.sh` → `ALL ACCESS CHECKS PASSED`.
- [ ] Escribir las pruebas de TypeScript: fallan. Implementar tipos, permisos, `toUser`, texto, repositorio y
  handlers.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(oym): rol de técnico de O&M, auditoría y términos versionados`

## TOyM.2 — Granjas: en operación desde Solarverso, punto corregible y zonas

**Archivos**

- Crear: `web/supabase/migrations/20261202010000_oym_farms.sql`
- Modificar: `web/supabase/tests/access.sql` (bloques 102–104)
- Modificar: `web/app/features/schedule/compare.ts`, `compare.test.ts` (`isOperating`),
  `web/app/features/schedule/types.ts` (`OperatingFarmItem`)
- Modificar: `web/server/utils/sync-solarverso.ts`, `sync-solarverso.test.ts`, `web/server/utils/reports-repository.ts`
  (`applyOperatingFarms`, `listOperatingFarmIds`)
- Modificar: `web/app/features/reports/board.ts`, `board.test.ts`, `web/server/api/board.get.ts`

**Interfaces**

```ts
// web/app/features/schedule/compare.ts
/** Solarverso says the farm already operates: its state, or its phase whatever the state. */
export function isOperating(project: SolarversoProject): boolean   // state 'Operación y Mantenimiento' o phase OPERATING_PHASE

// web/app/features/schedule/types.ts
export interface OperatingFarmItem {
  solarversoId: number; code: string; name: string; discordThreadId: string | null
  site: LatLng | null; inOperation: boolean; snapshot: SolarversoProject
}

// web/server/utils/reports-repository.ts
export async function applyOperatingFarms(event: H3Event, items: OperatingFarmItem[], token?: string): Promise<{ updated: number; added: number }>
export async function listOperatingFarmIds(event: H3Event): Promise<ReadonlySet<string>>   // in_operation and not under_construction

// web/app/features/reports/board.ts
/** The board keeps a farm that already operates only if someone is assigned to its terrain or reported today. */
export function dropIdleOperatingFarms(rows: readonly BoardRow[], operating: ReadonlySet<string>): BoardRow[]
```

Base (diseño §8.2): `projects.in_operation` e índice; `om_regions` y `om_farm_points` con RLS;
`apply_operating_farms`, `set_om_regions`, `set_farm_point`, `om_effective_point`, `visitable_farms`,
`managed_farm_points`. `om_distance_m` y `om_place_of` van en TOyM.3, con su primer consumidor.

`syncSolarverso`: después de `applySolarversoSync`, `applyOperatingFarms` con la misma sesión y todos los
proyectos (`inOperation: isOperating(p)`). Si la segunda falla, la primera ya quedó: `logger.error('solarverso',
err)` y responde lo de la primera (la copia de mañana lo reintenta).

**Pruebas**

- `access.sql`:
  - `102. operating farms come in from Solarverso, and nothing residents choose or are reminded of changes`: el
    robot aplica una granja nueva en operación → entra activa, `under_construction = false`, `in_operation =
    true`, sin hilo; la misma como admin → con hilo; una emparejada solo cambia `in_operation`;
    `choosable_projects()` no la ofrece; `pending_moment_reminders` no cambia; Ana, Carla y Olivo → `42501`.
  - `103. an admin corrects a farm's point with a reason, and the change stays for good`: Darío corrige con motivo →
    fila nueva y `om_effective_point` la usa; sin motivo o con radio 50 → error de `check`; Gina, Olivo y Ana →
    `42501`; Olivo no lee `om_farm_points`.
  - `104. a technician reads the farms he may visit and nothing else of a project`: Olivo con zona `sabana_costa`
    ve las granjas activas y no de prueba, con `in_my_regions` verdadero solo en las de su zona (y en las sin
    regional); con `demo: true` ve **solo** las de prueba; `select` de `projects` le da 0 filas; Ana ve 0 filas de `visitable_farms`; `set_om_regions` sobre Ana
    (residente) → `22023`; Olivo no puede darse zonas.
- `compare.test.ts`: `a farm in phase Operación or state Operación y Mantenimiento operates`.
- `sync-solarverso.test.ts`: `operating farms go in a second call with the same session`; `the second call failing
  leaves the first in place and is logged`.
- `board.test.ts`: `an operating farm with nobody and no report today is left out`; `one with a resident or a
  report stays`.

**Pasos**

- [ ] Bloques 102–104; `./scripts/test-db.sh`: falla. Migración; verde.
- [ ] Pruebas de TypeScript: fallan. Implementar.
- [ ] Comprobar con una búsqueda que `apply_solarverso_sync` no aparece en la migración nueva.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(oym): granjas en operación, punto corregible con motivo y zonas de los técnicos`

## TOyM.3 — Visitas en la base: abrir, ubicar, cerrar y un registro que no se cambia

**Archivos**

- Crear: `web/supabase/migrations/20261202020000_oym_visits.sql`
- Modificar: `web/supabase/tests/access.sql` (bloques 105–109)

**Interfaces** (diseño §8.1, §8.4, §8.6 «Cadena» e «Inmutabilidad»)

- Tipos `om_close_reason`, `om_fix_kind`, `om_fix_status`, `om_place_status`.
- Tablas `om_visits`, `om_visit_closings`, `om_visit_fixes`, `om_ledger`, con RLS e índices.
- Funciones internas (ya sin `om_distance_m` ni `om_place_of`: el servidor no calcula distancias) `can_write_visit`, `om_forbid_change()` y `om_ledger_append()`; de la API,
  `open_visit`, `close_visit`, `record_visit_fixes`, `om_technicians`, `verify_om_ledger`, `om_ledger_head`.
- Disparadores de inmutabilidad y de cadena en `terms_acceptances`, `om_farm_points`, `om_visits`,
  `om_visit_closings`, `om_visit_fixes` (y en `om_ledger`, solo inmutabilidad).

**Pruebas** (`access.sql`)

- `105. only a technician who accepted the terms opens a visit, once, and the clock never refuses it`: Olivo sin
  aceptar → `42501`; después de aceptar abre; el mismo id dos veces → una fila; el id de Olivo enviado por Otto →
  `42501`; `openedAt` 3 h adelante → `report_clock()` y `client_opened_at` con el original; de hace 16 días →
  `22023`; granja de prueba con una cuenta normal → `22023`, y con `demo: true` abre (y una granja real con
  `demo: true` → `22023`); Ana, Carla, Darío y `anon` → `42501`.
- `106. a reading is a fact about the place, never a position, and nothing of a person's coordinates is kept`: un
  lote con un lugar de cada clase (`en_granja`, `cerca`, `otra_granja` con su id, `fuera`, `granja_sin_punto`, un
  hueco `sin_permiso`) guarda el hecho y el radio; otra granja que es la de la visita es `en_granja`; una granja
  inactiva, de prueba o con un id malo se guarda sin id y se cuenta (nunca se rechaza); coordenadas, precisión y
  distancia enviadas no dejan rastro (llaves de la fila, filas y registro, y ninguna columna con ese nombre).
  Los umbrales de distancia (radio más precisión, +250 m, 500 m, granja vecina) pasan a la función pura del
  teléfono (TOyM.4/9/15).
- `107. opening another visit closes the one left open at its successor; an older visit arriving late waits for
  its own close`: A abierta 8:00, B abierta 10:00 → A cerrada `siguiente_visita` a las 10:00; después llega C
  abierta 7:00 → nada se cierra, y su cierre llega recortado a las 8:00 (la apertura de su sucesora) con la hora del
  teléfono en `client_closed_at`. `107b`: una visita de 17:00 a 18:00 que llega después de la de las 7:00 del día
  siguiente queda de 17:00 a 18:00; dos visitas a la misma hora se ordenan por id; un cierre nunca queda antes de
  su apertura.
- `108. readings and closing are the author's own; the office reads neither readings nor anyone else's`: Otto no
  agrega lecturas ni cierra la visita de Olivo; 51 lecturas → `22023`; una lectura con hora futura **se guarda con
  la hora del servidor** y la del teléfono en `client_captured_at`; Gina (sin bandera) lee la visita y su cierre
  pero 0 lecturas; Inés (auditora) las lee (y por `audit_visit_fixes`); Olivo lee las suyas; los `client_*` y el
  `device_id` solo por `visit_claims`.
- `109. nothing written is changed or deleted, by anyone, and tampering shows in the chain`: `update` y `delete`
  como Olivo y como Darío fallan; como dueño de la tabla, el disparador responde «Este registro no se cambia ni se
  borra.»; `verify_om_ledger()` da `ok`; como dueño, `alter table … disable trigger`, un `update` a una lectura y
  `enable trigger` → `verify_om_ledger()` da `broken_at` = el `seq` de esa fila; `truncate` falla.

**Enmienda (decisión del dueño, ronda de revisión 1):** ninguna coordenada de una persona llega al servidor ni se
guarda. El teléfono calcula la presencia contra los puntos de `visitable_farms` y manda solo el hecho
(`en_granja` · `cerca` · `otra_granja` · `fuera` · `sin_ubicacion` · `granja_sin_punto`); `om_visit_fixes` no tiene
latitud, longitud, precisión ni distancia, y `om_place_of`/`om_distance_m` no existen. Una lectura con hora futura
**no se descarta**: se guarda con la hora del servidor y la afirmación en `client_captured_at`. Un visita que sigue
abierta se cierra en la apertura de su sucesora (`(opened_at, id)`); una que llega tarde espera su propio cierre. Las
pruebas de umbrales del bloque 106 pasan a la función pura del teléfono (TOyM.4/TOyM.9/TOyM.15); el bloque 106 de
`access.sql` prueba ahora el hecho guardado y que no queda rastro de coordenadas.

**Pasos**

- [ ] Bloques 105–109; `./scripts/test-db.sh`: falla.
- [ ] Migración. Usar `sha256(convert_to(…, 'UTF8'))` de Postgres (sin `pgcrypto`). Candado del técnico en
  `open_visit`: `pg_advisory_xact_lock(hashtextextended('om_visits:' || auth.uid()::text, 0))`.
- [ ] `./scripts/test-db.sh` → `ALL ACCESS CHECKS PASSED`.
- [ ] Commit: `feat(db): visitas de O&M con lectura de lugar, cierre y registro encadenado que no se cambia`

## TOyM.4 — Endpoints de la visita y catálogo de granjas

> Enmienda TOyM.3: el teléfono calcula la presencia contra `visitable_farms` y manda solo el hecho (función pura en el dominio compartido, con los bordes que antes vivían en SQL: radio, margen de precisión 500 m y de 250 m; mismas constantes). Los lugares son `en_granja`, `cerca` (de `r + a` a `r + a + 250 m`: dudoso, nunca alerta), `otra_granja`, `fuera`, `sin_ubicacion`, `granja_sin_punto`. El servidor no recibe coordenadas: `VisitFixSchema` lleva `place`, `otherProjectId`, `radiusM`.

> Para TOyM.4: los esquemas zod no llevan ninguna posición y usan el `strip` por defecto (no `.strict()`: una llave de más
> se ignora, no rompe); nunca se registra el cuerpo de una petición (solo conteos). La lectura de visitas y cierres
> usa listas explícitas de columnas (`select=*` falla con 42501 por los privilegios por columna) y los `client_*` y el
> `device_id` se piden con `visit_claims`. Se registra cada descarga del catálogo de granjas del teléfono (cuándo bajó
> los puntos) en una tabla nueva de solo agregar, para poder explicar un `fuera` que viene de un catálogo viejo.

**Archivos**

- Crear: `web/app/features/visits/types.ts`, `web/app/features/visits/schemas.ts`,
  `web/app/features/visits/schemas.test.ts`, `web/app/features/visits/rules.ts`
- Crear: `web/server/utils/visits-repository.ts`, `web/server/utils/visits-repository.test.ts`
- Crear: `web/server/api/visits/farms.get.ts`, `web/server/api/visits/index.post.ts`,
  `web/server/api/visits/[id]/fixes.post.ts`, `web/server/api/visits/[id]/close.post.ts`,
  `web/server/api/visits/visits.test.ts`

**Interfaces**

```ts
// web/app/features/visits/types.ts
export enum VisitCloseReason { TECHNICIAN = 'tecnico', NEXT_VISIT = 'siguiente_visita', AUTOMATIC = 'automatico' }
export enum FixKind { OPENING = 'apertura', DURING = 'durante', CLOSING = 'cierre' }
export enum FixStatus { OK = 'ok', NO_PERMISSION = 'sin_permiso', GPS_OFF = 'gps_apagado', NO_READING = 'sin_lectura' }
export interface VisitableFarm {
  id: string; code: string; name: string; region: Region | null
  inOperation: boolean; underConstruction: boolean
  site: LatLng | null; radiusM: number; inMyRegions: boolean
}

// web/app/features/visits/schemas.ts
export const VisitOpenRequestSchema: z.ZodType<…>   // diseño §9.2
export const VisitFixSchema                          // con .refine: status OK ⇔ latitud, longitud y precisión presentes
export const VisitFixesRequestSchema = z.object({ fixes: z.array(VisitFixSchema).min(1).max(MAX_FIXES_PER_REQUEST), clientNow })
export const VisitCloseRequestSchema = z.object({ closedAt, clientNow })

// web/server/utils/visits-repository.ts
export async function listVisitableFarms(event: H3Event): Promise<VisitableFarm[]>
export async function openVisit(event: H3Event, visit: VisitOpening): Promise<void>
export async function recordVisitFixes(event: H3Event, visitId: string, fixes: VisitFix[]): Promise<number>
export async function closeVisit(event: H3Event, visitId: string, closedAt: string, clientClosedAt: string | null): Promise<void>
```

Cada `Raw…Schema` del repositorio valida lo que devuelve la base (`z.object` sobre `unknown`), nunca se afirma
un tipo (`web/CLAUDE.md`). Las horas se corrigen con `correctedCapturedAt` de `~/features/reports/moments`.

**Pruebas**

- `schemas.test.ts`: `a reading without a position needs a status that says why`; `a good reading needs its
  accuracy`; `more than 50 readings are refused`; `a platform outside the three is refused`.
- `visits.test.ts`: `opening corrects the time with clientNow and keeps what the phone said`; `each reading is
  corrected with the same clientNow`; `closing sends the corrected time and the phone's`; `farms answer from the
  database alone`; `a refused access is FORBIDDEN, never a crash` (42501 de la base → 403).
- `endpoints.guard.test.ts` en verde (los cuatro handlers piden su permiso).

**Pasos**

- [ ] Pruebas: fallan. Implementar tipos, esquemas, repositorio y handlers.
- [ ] `bun run lint && bun run typecheck && bun run test` en `web/`.
- [ ] Commit: `feat(api): abrir, ubicar y cerrar visitas de O&M, y catálogo de granjas`

## TOyM.5 — El reporte de la visita: archivos, texto y revisión con Claude

> Para TOyM.5: las fotos se suben **sin los datos GPS de su EXIF** (se quitan en el teléfono antes de subir y el servidor no los lee ni guarda); `record_visit_media` y `POST …/media` no llevan `location`.

**Archivos**

- Crear: `web/supabase/migrations/20261202030000_oym_visit_report.sql`
- Modificar: `web/supabase/tests/access.sql` (bloques 110–112), `web/supabase/tests/stubs.sql` si el bucket nuevo
  necesita su fila en `storage.buckets` del Postgres de prueba
- Crear: `web/app/features/visits/points.ts`, `extraction.ts`, `review.ts` y sus `*.test.ts`
- Modificar: `web/server/utils/report-media.ts`, `report-media.test.ts` (puertos), `web/server/utils/report-review.ts`
  (pasa los puertos de reportes)
- Crear: `web/server/utils/visit-review.ts`, `visit-review.test.ts`
- Crear: `web/server/api/visits/[id]/media.post.ts`, `web/server/api/visits/[id]/text.put.ts`,
  `web/server/api/visits/[id]/review.post.ts`
- Modificar: `web/server/utils/visits-repository.ts`, `web/server/api/visits/visits.test.ts`

**Interfaces**

```ts
// web/app/features/visits/points.ts
export enum VisitPoint { MOTIVE = 'motivo', WORK = 'trabajo', FINDINGS = 'novedades', EQUIPMENT = 'equipos', PEOPLE = 'personas' }
export const VISIT_POINTS: readonly VisitPoint[]
export const VISIT_POINT_LABELS: Record<VisitPoint, string>   // diseño §7, textos exactos

// web/app/features/visits/extraction.ts
export enum VisitMotive { PREVENTIVE = 'preventivo', CORRECTIVE = 'correctivo', EMERGENCY = 'emergencia', INSPECTION = 'inspeccion', CLEANING = 'limpieza', OTHER = 'otro' }
export enum WorkState { DONE = 'hecho', PENDING = 'pendiente' }
export enum FindingKind { DAMAGE = 'dano', MISSING = 'faltante', THEFT = 'robo', VANDALISM = 'vandalismo', OTHER = 'otro' }
export enum EquipmentMove { REMOVED = 'retirado', INSTALLED = 'instalado', MOVED = 'trasladado' }
export interface VisitExtraction {
  motive: { kind: VisitMotive; text: string } | null
  work: { description: string; state: WorkState }[]
  findings: { kind: FindingKind; description: string; equipment: string | null }[]
  equipment: { move: EquipmentMove; description: string; quantity: number | null; serial: string | null; destination: string | null }[]
  people: { name: string | null; company: string | null; role: string | null }[]
  notes: string | null
}
export interface VisitExtractionInput { farmLabel: string; openedAt: string; transcripts: string[]; typedText: string | null; photoCount: number }
export const VISIT_EXTRACTION_SYSTEM_PROMPT: string
export function visitExtractionPrompt(input: VisitExtractionInput): string
export function parseVisitExtraction(raw: string): { extraction: VisitExtraction; claimed: VisitPoint[] } | 'sin_reporte' | null

// web/app/features/visits/review.ts
export interface VisitReviewOutcome { status: ReviewStatus; covered: VisitPoint[]; missing: VisitPoint[]; inaudible: boolean }
export function visitCoverageOf(claimed: readonly VisitPoint[], extraction: VisitExtraction): { covered: VisitPoint[]; missing: VisitPoint[] }

// web/server/utils/report-media.ts (puertos; los reportes pasan los suyos y no cambian de comportamiento)
export interface MediaPorts { download: (storagePath: string) => Promise<Blob>; saveTranscript: (mediaId: string, text: string) => Promise<void> }
export function createDownloader(ports: Pick<MediaPorts, 'download'>): (media: StoredMediaRef) => Promise<Blob>
export async function ensureTranscripts(event: H3Event, notes: StoredMediaRef[], download: …, ports: Pick<MediaPorts, 'saveTranscript'>): Promise<string[]>

// web/server/utils/visit-review.ts
export async function reviewVisit(event: H3Event, visitId: string): Promise<VisitReviewOutcome>
export async function ensureVisitReviewed(event: H3Event, visitId: string): Promise<void>
```

Base (diseño §8.5): bucket `visit-media` con sus políticas en `storage.objects`; `om_visit_media`,
`om_media_transcripts`, `om_visit_texts`, `om_visit_reviews`, `om_visit_posts`, `om_visit_media_posts` con RLS,
inmutabilidad y cadena; `record_visit_media`, `save_visit_transcript`, `save_visit_text`, `apply_visit_review`,
`record_visit_review_failure`, `visit_for_publish`, `record_visit_post`, `record_visit_media_posts`,
`visits_between`, `visit_detail`.

**Pruebas**

- `access.sql`:
  - `110. files and text go only into one's own visit, in its folder, for 15 days`: Olivo sube a la carpeta de su
    visita; en la de otra → falla; Otto en la de Olivo → falla; visita de hace 16 días → falla; la transcripción se
    guarda una vez y la segunda no cambia nada.
  - `111. a review is added, never replaced, and counts what was removed or reported stolen`: dos revisiones → dos
    filas, `visit_for_publish` trae la última; `removed_items = 2` y `reported_theft` verdadero según el JSON;
    Otto → `42501`.
  - `112. the office reads visits and their reports, the technician only his own, and nobody else anything`: Gina
    lee `visits_between` y `visit_detail` de todos; Olivo solo los suyos; Ana, Fabio (líder) y `anon`, nada; Gina lee
    el archivo de la visita en `storage`; Ana no.
- `extraction.test.ts`: `"no saqué nada" covers equipment with an empty list`; `a removed module is equipment, not
  a finding`; `a theft is a finding of kind robo`; `sin_reporte is not heard`; `a malformed reply is null`; `dictated
  text stays inside its tags`; `an old points value is dropped`.
- `review.test.ts`: `data proves a point Claude did not claim`; `an inaudible recording misses all five`.
- `report-media.test.ts`: los casos de hoy siguen en verde con los puertos de reportes.
- `visit-review.test.ts`: `Groq down records a failed review and answers unavailable`; `a note is transcribed once
  and kept`; `less than MIN_SPOKEN_CHARS does not call Claude`.
- `visits.test.ts`: `media refuses a type a report would refuse`; `text over 4,000 characters is refused`.

**Pasos**

- [ ] Bloques 110–112; falla; migración; verde.
- [ ] Pruebas puras y de servidor; fallan; implementar. `report-review.test.ts` debe quedar igual de verde.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(oym): reporte de la visita por voz, fotos y texto, revisado por Claude en cinco puntos`

> Pendiente de TOyM.5 (seguimiento): tope **en el servidor al subir** de archivos por visita (hoy solo el de
> `publishVisit`, que publica los primeros 40 y deja el resto fuera, registrado): `POST …/media` debe rechazar el
> archivo 41 de una visita con un 400 neutral. Se hace en `saveVisitMedia` con una cuenta (una consulta) o en
> `record_visit_media`.

## TOyM.6 — Publicar la visita en el hilo de la granja

**Archivos**

- Crear: `web/app/features/visits/discord-message.ts`, `discord-message.test.ts`, `web/app/features/visits/labels.ts`
- Crear: `web/server/utils/publish-visit.ts`, `publish-visit.test.ts`, `web/server/api/visits/[id]/publish.post.ts`
- Modificar: `web/server/utils/visits-repository.ts`

**Interfaces**

```ts
// web/app/features/visits/discord-message.ts
export interface VisitMessage {
  farmLabel: string; technicianName: string; openedAt: string; closedAt: string; closeReason: VisitCloseReason
  extraction: VisitExtraction | null; fallbackText: string | null; hasAnything: boolean
}
export function formatVisitMessage(message: VisitMessage): string   // diseño §9.4, ≤ DISCORD_CONTENT_LIMIT

// web/server/utils/publish-visit.ts
export enum VisitPublishOutcome { PUBLISHED = 'published', ALREADY_PUBLISHED = 'already_published', NO_CHANNEL = 'no_channel' }
export async function publishVisit(event: H3Event, visitId: string): Promise<VisitPublishOutcome>
```

Orden, repetible en cada paso: comprobar autor y que la visita esté cerrada (si no, `CONFLICT` «Cierra la visita
antes de publicarla.»); `ensureVisitReviewed`; armar el texto; publicar con la llave `visit:{id}` y registrar con
`record_visit_post` (si ya hay uno, `ALREADY_PUBLISHED` y se siguen solo los archivos); archivos pendientes de a
10 con `visit-media:{ids}` y `record_visit_media_posts`. Granja sin hilo o sin bot → `NO_CHANNEL`.

**Pruebas**

- `discord-message.test.ts`: `follows the order of the design`; `the visit message never mentions a place` (sin
  «📍», «km», « m de», «ubicación»); `a visit with nothing said says Sin reporte`; `an auto-closed visit says it
  closed by itself`; `typed text cannot mention anyone`; `the longest list gives way when it does not fit`.
- `publish-visit.test.ts`: `posts once and records it; a retry gets the same message`; `files go below in tens and
  are never posted twice`; `without a thread it answers no_channel and the visit stays`; `Claude down publishes the
  transcript`; `an open visit is not published`.

**Pasos**

- [x] Pruebas: fallan. Implementar sobre `postToThread`, `messageNonce`, `MAX_FILES_PER_MESSAGE` y `plain()`.
- [x] Antes de publicar cada foto: volver a quitarle todos los metadatos (`stripPhotoMetadata`) y verificar su
  `content_sha256` contra lo guardado en Storage. Una subida directa a Storage con el token del técnico se salta la
  limpieza del servidor (la política lo permite), y es lo que esta verificación atrapa: una foto cuya huella no
  coincide, o que ya no se puede limpiar, no se publica.
- [x] Publicar desde `goodReview` (la última revisión que no falló), nunca desde la última a secas. Las
  escrituras que se derivan (`record_visit_post`, `record_visit_media_posts`) las hace el robot, una vez probado el
  autor con el token del técnico (`visit_for_publish` es solo del autor): una sola sesión del robot por petición, como
  en `reviewVisit`.
- [x] Decidir (y probar) si una visita a una granja desactivada publica en el hilo de esa granja: hoy una granja
  desactivada recibe la visita en la base (el teléfono pudo bajar el catálogo antes), pero su hilo puede estar
  archivado; la decisión es publicar o devolver `NO_CHANNEL`.
- [x] `bun run lint && bun run typecheck && bun run test`.
- [x] Commit: `feat(oym): cada visita sale en el hilo de su granja, sin ubicación`

> El audio de una visita es solo lo que graba la app nativa: `audio/mp4` (`.m4a`) y `audio/webm` (`.webm`), cada uno con la firma de su contenedor verificada al subir y al publicar (`features/visits/media.ts`); no cambian los tipos que aceptan los reportes de los residentes.

> Decisiones tomadas al implementar TOyM.6: una granja desactivada después de la visita **publica** en su hilo si lo
> tiene (`visit_for_publish` no filtra por `active`; bloque 111 de `access.sql`); una granja sin hilo o un hilo donde el
> bot no puede escribir responde `NO_CHANNEL` sin reintentos y la oficina la ve «no publicada» (TOyM.8, sin columna
> nueva). `VisitMessage` lleva `transcripts`, `typedText` y `voiceNotes` en lugar de `fallbackText`, para publicar lo dicho
> como los residentes (🎙️ y 📝, «(solo audio)»). Lo publicado se escribe con una sola sesión del robot, que `publishVisit`
> abre antes de publicar y comparte con `ensureVisitReviewed` (`server/utils/robot-session.ts`). La visita que el técnico
> nunca publica la publica el barrido del robot (TOyM.7, «Publicar lo no publicado»), solo el texto.

## TOyM.7 — Alertas: reglas en la base, robot, canal privado y barrido diario

> Enmiendas de TOyM.3 para esta tarea: (1) el barrido cierra (`automatico`) a `least(opened_at + 12 h, apertura de su sucesora)`, con la sucesora por `(opened_at, id)`, y respeta el orden de candados (por técnico, luego el del registro; ningún candado por técnico después del primer insert encadenado); (2) las reglas basadas en distancia (`lejos_de_la_granja`, `punto_dudoso`) se re-planean sobre los lugares `fuera`/`otra_granja`/`sin_ubicacion` que manda el teléfono (pendiente de enmienda); (3) un hueco en `om_ledger.seq` es una transacción deshecha, no un borrado.

> Regla de lectura para TOyM.7 (revisiones): las alertas de robo y de material (`robo_reportado`,
> `material_retirado`) leen CUALQUIER revisión de la visita que no haya fallado (`reported_theft` y `removed_items`
> sobre todas), no solo la última: una nota de voz posterior puede retractar lo dicho antes. `goodReview` (la última
> que no falló) es solo para mostrar y para publicar. Lo escribe en un comentario junto a cada lector
> (`om_review_json`, `visits_between`, `visit-review.ts`).

> Más para TOyM.7: `lejos_de_la_granja` solo con `fuera`, nunca con `cerca`. Las horas de cierre `siguiente_visita` y
> `automatico` son cotas superiores (se excluyen de `visita_larga` y se rotulan «inferida»). La verificación del
> registro es incremental desde la última cabeza publicada, más una comprobación del lado del robot («hash en el
> seq N»). Pistas de catálogo viejo o de manipulación: `granja_sin_punto` dicho de una granja que sí tenía punto, y
> `radius_m` distinto del radio efectivo.

**Archivos**

- Crear: `web/supabase/migrations/20261202040000_oym_alerts.sql`
- Modificar: `web/supabase/tests/access.sql` (bloques 113–116)
- Crear: `web/app/features/visits/alerts.ts`, `alerts.test.ts`
- Crear: `web/server/utils/visit-alerts.ts`, `visit-alerts.test.ts`, `web/server/utils/sweep-visits.ts`,
  `sweep-visits.test.ts`, `web/server/routes/cron/oym-sweep.get.ts`
- Modificar: `web/server/routes/cron/cron.guard.test.ts`, `web/vercel.json` (y la prueba de horarios
  `CRON_SCHEDULE_UTC`), `web/nuxt.config.ts` (`discordSecurityChannelId`), `web/.env.example`
  (`NUXT_DISCORD_SECURITY_CHANNEL_ID=`), `web/server/api/visits/index.post.ts` y `[id]/publish.post.ts`
  (`checkVisitAlerts` con `event.waitUntil`), `web/docs/adr/0002-recordatorios-robot.md`

**Interfaces**

```ts
// web/app/features/visits/alerts.ts
export enum AlertRule { /* los valores de om_alert_rule, diseño §8.1 */ }
export enum AlertSeverity { HIGH = 'alta', MEDIUM = 'media', LOW = 'baja' }
export enum AlertVerdict { JUSTIFIED = 'justificada', SUSPICIOUS = 'sospechosa', FALSE_ALARM = 'falsa_alarma' }
export const ALERT_RULE_LABELS: Record<AlertRule, string>          // diseño §10, textos exactos
export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string>  // «Alta», «Media», «Baja»
export interface RaisedAlert { alertId: string; rule: AlertRule; severity: AlertSeverity; technicianName: string; farmLabel: string; openedAt: string; detail: AlertDetail }
// (Como se construyó: personName: string | null; reporterName: string | null; farmLabel: string | null; openedAt: string | null; detail: AlertDetail | null)
export function formatAlertMessage(alert: RaisedAlert, appName: string): string   // diseño §9.4, sin coordenadas
export function formatDaySummary(day: string, counts: OmDayCounts, lows: readonly AlertRule[], head: LedgerHead | null): string

// web/server/utils/visit-alerts.ts
/** As the robot: evaluate, post the new high and medium ones, record each post. Never throws. */
export async function checkVisitAlerts(event: H3Event, visitId: string): Promise<void>

// web/server/utils/sweep-visits.ts
export async function sweepVisits(event: H3Event, now: Date): Promise<{ closed: number; evaluated: number; posted: number }>
```

`AlertDetail` es un `z.object` estrecho por regla (números y enums: `distanceM`, `accuracyM`, `hours`,
`skewMinutes`, `reason`, `otherFarmCode`, `pointMayBeWrong`), validado al leer.

Base (diseño §8.6, §10): tipos `om_alert_rule`, `om_alert_severity`, `om_alert_verdict`; `om_alerts`,
`om_alert_posts`, `om_alert_reviews` con RLS de auditoría, inmutabilidad y cadena; `evaluate_visit_alerts`,
`sweep_om_visits`, `record_om_alert_post`, `om_day_summary`, `om_alerts_between`, `visit_audit`, `review_om_alert`.

**Publicar lo no publicado (decisión de la revisión de TOyM.6).** El barrido diario **también publica**: visitas
cerradas hace más de una hora de gracia (`OM_PUBLISH_GRACE_HOURS 1`, nombrada en SQL) y sin fila en `om_visit_posts`,
de granjas con hilo. **Solo el texto**: el robot no puede leer el bucket de archivos de la visita. Si la visita
tiene archivos, el mensaje lleva al final «(archivos pendientes)»; la siguiente llamada de publicación del propio
técnico (`ALREADY_PUBLISHED` + archivos que faltan) publica los archivos. Interfaces (por escribir aquí, no en
TOyM.6):

```ts
// web/server/utils/publish-visit.ts (añade)
/** As the robot, with no technician: the text of a closed visit with no post, from `goodReview` or what was said. Never posts files. */
export async function publishVisitText(event: H3Event, robotToken: string, visit: UnpostedVisit): Promise<VisitPublishOutcome>
// web/app/features/visits/discord-message.ts (añade al VisitMessage)
filesPending: boolean   // «(archivos pendientes)» al final
```

Base: `visits_to_publish(p_limit integer)`, solo del robot (`is_reminder_bot()`), devuelve lo que `visit_for_publish`
(sin ser autor: texto, revisión `goodReview`, transcripciones, granja con hilo, `hasFiles`) para las visitas
cerradas, sin fila en `om_visit_posts`, con granja con hilo y cerradas hace más de `OM_PUBLISH_GRACE_HOURS`,
paginadas (≤ 50); la fila de lo publicado sigue siendo `record_visit_post` (la primera queda). Prueba de acceso (bloque
117): el robot la lee, Olivo, Inés y `anon` → `42501`; una visita con fila no sale; una sin hilo no sale; una cerrada
hace menos de la gracia no sale. Pruebas: `publish-visit.test.ts`: `a swept visit is posted as text with the files pending
and the technician's publish posts only the files`.

**Pruebas**

- `access.sql`:
  - `113. each visit rule fires at its threshold and not before`: una visita por regla, en el borde y un paso
    antes: `sin_reporte` a 2 h + 1 min y no a 1 h 59; `visita_larga` a 8 h 1 min; `fuera_de_horario` alta a las
    20:00 y media a las 19:00 y en domingo; `reloj_corrido` con 11 min y no con 9 (`a clock 11 min off is
    reloj_corrido and 9 min is not`); `enviada_tarde` con 24 h 1 min, baja, y la regla de noche lee la hora
    corregida y no la de llegada (`a late arrival is low and the night rule reads the phone's corrected time, not
    the arrival`); `lejos_de_la_granja` alta sin ninguna `en_granja` y media con una; `en_otra_granja` media,
    nunca alta (`otra_granja is media and never alta`); `sin_ubicacion` con todas las lecturas `sin_permiso` (`a
    visit with no usable reading is sin_ubicacion`); `material_retirado`, `robo_reportado`, `fuera_de_su_zona`,
    `ubicacion_simulada`, `granja_sin_punto`, `punto_cambiado`.
  - `114. an alert is raised once per rule and subject, and only the robot raises them`: dos evaluaciones → una
    alerta; `evaluate_visit_alerts` como Olivo, Inés, Darío y `anon` → `42501`; `record_om_alert_post` dos veces →
    la primera queda.
  - `115. a doubtful point is flagged once per point, and again after a new point`: 3 visitas de 2 técnicos con
    `apertura` lejos y juntas → `punto_dudoso`; otra visita no la repite; después de `set_farm_point`, si sigue,
    sale otra vez.
  - `116. only auditors read and review alerts`: Inés lee y revisa (con nota; sin nota → `check`); Gina y Darío
    sin bandera, Olivo, Ana y `anon` leen 0 filas y `review_om_alert` → `42501`; la revisión no se cambia ni se
    borra.
- `alerts.test.ts`: `messages carry no coordinates`; `a far alert on a doubtful point says the point may be wrong`;
  `the daily summary lists the low ones and the ledger head`.
- `visit-alerts.test.ts`: `the technician's request never waits for or fails on the alerts`; `only alta and media
  are posted, each once`; `visits to test farms are never posted`; `without a security channel nothing is posted and nothing fails`; `the robot session is
  always closed`.
- `sweep-visits.test.ts`: `closes what was left open, evaluates, and posts the summary with the ledger head`;
  `publishes closed visits with no post, text only, marked with the files pending`; `a visit with a post is not
  posted again`; `a farm without a thread is skipped without error`.
- `cron.guard.test.ts`: `/cron/oym-sweep` sin secreto → 401. La prueba de `vercel.json` incluye `30 10 * * *`.

**Pasos**

- [ ] Bloques 113–116; falla; migración; verde.
- [ ] Pruebas de TypeScript; fallan; implementar. `checkVisitAlerts` reutiliza `botSession`/`endBotSession`.
- [ ] Anotar en el ADR 0002 las funciones nuevas del robot y el costo (dos inicios de sesión por visita).
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(oym): alertas en la base, evaluadas por el robot y enviadas a un canal privado`

> Decisiones tomadas al implementar TOyM.7 (detalle en A.3 de las enmiendas, «Como se construyó»): la severidad sube
> agregando una fila (`unique (rule, subject_id, severity)`); `fuera_de_horario` al abrir es a lo sumo media; las
> funciones del barrido no reciben `p_now` (decide el reloj del servidor); el barrido son cinco pasos aislados
> (cerrar, evaluar y publicar alertas, publicar el texto de lo no publicado, comprobar y publicar la cabeza del
> registro, resumen de ayer), cada uno idempotente, con tope por corrida y reclamos antes de publicar; la cabeza y el
> resumen son dos mensajes (`formatLedgerHead`, `formatDaySummary(day, counts, lows)`), para que uno que falle no
> se lleve al otro. `AlertVerdict` no se exporta todavía en TypeScript (sin consumidor: lo agrega TOyM.8). Bloques de
> `access.sql`: 113–117d; TOyM.8 numera el suyo desde 117e.

## TOyM.8 — Lecturas de oficina, auditoría y administración

**Archivos**

- Crear: `web/server/api/visits/index.get.ts`, `web/server/api/visits/[id].get.ts`,
  `web/server/api/visits/[id]/media/[mediaId].get.ts`, `web/server/api/visits/office.test.ts`
- Crear: `web/server/api/integrity/alerts.get.ts`, `web/server/api/integrity/alerts/[id]/review.post.ts`,
  `web/server/api/integrity/visits/[id].get.ts`, `web/server/api/integrity/ledger.get.ts`,
  `web/server/api/integrity/integrity.test.ts`
- Crear: `web/server/api/assignments/technicians.get.ts`, `web/server/api/assignments/technicians/[id].put.ts`,
  `web/server/api/assignments/farm-points.get.ts`, `web/server/api/assignments/farm-points/[id].put.ts`
- Modificar: `web/server/api/assignments/assignments.test.ts`, `web/server/utils/visits-repository.ts`,
  `web/app/features/visits/types.ts` (`VisitRow`, `VisitDetail`, `AlertRow`, `VisitAudit`, `OmTechnician`,
  `ManagedFarmPoint`), `web/supabase/tests/access.sql` (bloque 117)

**Interfaces** (diseño §9.2): las rutas y formas de la tabla, con `Page<T>` (`web/app/types/`), 50 por página,
rango ≤ 31 días (400 «Elige un rango de hasta 31 días.»). Sin bandera de auditoría, la base responde `42501`
«Esta vista es solo para auditoría.» y la API lo entrega como 403 con ese mensaje.

**Pruebas**

- `access.sql` → `117. each reading answers each role exactly`: `visits_between` (oficina: todo; técnico: lo suyo;
  residente, líder, `anon`: nada), `om_alerts_between` y `visit_audit` (solo Inés), `om_technicians` y
  `managed_farm_points` (solo Darío).
- `office.test.ts`: `a range over 31 days is refused`; `the detail never carries a reading`; `media is served with
  the caller's session`.
- `integrity.test.ts`: `without the auditor flag the answer is 403 with the database's words`; `a review needs a
  verdict and a note`.
- `assignments.test.ts`: `zones are validated against Region`; `a point needs a radius between 100 and 2000 and a
  reason`.

**Pasos**

- [ ] Pruebas: fallan. Implementar.
- [ ] `scripts/verify-all.sh --db` en verde.
- [ ] Commit: `feat(api): visitas para la oficina, integridad para auditoría, técnicos y puntos para admin`

## TOyM.9 — Dominio puro para la app: bandeja de visitas y orden de granjas

> Enmienda TOyM.3: el teléfono calcula la presencia contra `visitable_farms` y manda solo el hecho (función pura en el dominio compartido, con los bordes que antes vivían en SQL: radio, margen de precisión 500 m y de 250 m; mismas constantes). Los lugares son `en_granja`, `cerca` (de `r + a` a `r + a + 250 m`: dudoso, nunca alerta), `otra_granja`, `fuera`, `sin_ubicacion`, `granja_sin_punto`. El servidor no recibe coordenadas: `VisitFixSchema` lleva `place`, `otherProjectId`, `radiusM`.

**Depende de:** T2.1 (puertos genéricos `OutboxStore<F>`, `StoredFile`). Si T2.1 no está hecha, se hace primero
tal como la define el plan.

**Archivos**

- Crear: `web/app/features/visits/outbox.ts`, `outbox.test.ts`, `web/app/features/visits/farms.ts`, `farms.test.ts`

**Interfaces**

```ts
// web/app/features/visits/outbox.ts
import type { OutboxMedia, StoredFile } from '~/features/reports/outbox'
export enum VisitSyncStage { PENDING = 'pendiente', OPENED = 'abierta', CLOSED = 'cerrada', DONE = 'enviada', REJECTED = 'rechazada' }
export interface QueuedFix extends VisitFix { visitId: string }
export interface VisitEntry {
  ownerId: string
  opening: VisitOpening                 // id, projectId, openedAt (hora del teléfono), platform, appVersion, deviceId, farmLabel
  closing: { closedAt: string } | null
  fixes: QueuedFix[]                     // se quitan al guardarse
  media: OutboxMedia[]
  text: { id: string; body: string; writtenAt: string } | null
  textSent: boolean
  needsReview: boolean
  review: VisitReviewOutcome | null
  reviewFailed: boolean
  stage: VisitSyncStage
  lastError: string | null
  accessRefused?: boolean
}
export interface VisitStore<F extends StoredFile = Blob> {
  list(): Promise<VisitEntry[]>; save(e: VisitEntry): Promise<void>
  update(visitId: string, change: (e: VisitEntry) => void): Promise<void>
  remove(visitId: string): Promise<void>; readBlob(mediaId: string): Promise<F | null>; removeBlob(mediaId: string): Promise<void>
}
export interface VisitsGateway<F extends StoredFile = Blob> {
  open(o: VisitOpening): Promise<void>
  addFixes(visitId: string, fixes: VisitFix[]): Promise<number>
  uploadMedia(visitId: string, media: OutboxMedia, file: F): Promise<void>
  saveText(visitId: string, text: { id: string; body: string; writtenAt: string }): Promise<void>
  review(visitId: string): Promise<VisitReviewOutcome>
  close(visitId: string, closedAt: string): Promise<void>
  publish(visitId: string): Promise<VisitPublishOutcome>
}
export interface VisitSyncResult { sent: number; blocked: number; rejected: number; stoppedBy: ErrorCode | null }
export function newVisitEntry(ownerId: string, opening: VisitOpening): VisitEntry
export function closeVisitEntry(entry: VisitEntry, closedAt: string): void   // una vez; la segunda no cambia nada
export function syncVisits<F extends StoredFile>(store: VisitStore<F>, gateway: VisitsGateway<F>, ownerId: string, now?: Date): Promise<VisitSyncResult>

// web/app/features/visits/farms.ts
/** Nearest first with a good reading; without one, his zones first, then by code. Never says why. */
export function orderFarms(farms: readonly VisitableFarm[], reading: GeoPoint | null): VisitableFarm[]
export function searchFarms(farms: readonly VisitableFarm[], query: string): VisitableFarm[]   // sobre matchProjects
```

Visitas que cerró el **servidor** (`automatico`, `siguiente_visita`): al enterarse del cierre (la lectura de la
bandeja de la visita trae su `closing`), el teléfono las publica como cualquier otra cerrada. Una publicación que
respondió `no_channel` se reintenta **una vez al día durante 7 días** (la granja puede recibir su hilo); pasados
los 7 días la entrada queda enviada. Pruebas: `outbox.test.ts`: `a visit the server closed is published once the phone
learns of it`; `no_channel is tried again once a day for 7 days and then left`.

Orden por entrada: `open` → lecturas pendientes → archivos → texto → revisión (si `needsReview`) → `close` (si
hay cierre) → `publish` (cerrada y revisada, o con la revisión fallida) → `DONE`. `FORBIDDEN` deja la entrada en
su sitio con `accessRefused` y la corrida sigue; `BAD_REQUEST` al abrir → `REJECTED` (con «Reintentar»); red caída
detiene la corrida. Las reglas son las de `~/features/reports/outbox.ts` (mismos tipos de archivo, mismos
`SkipReason`).

**Pruebas**

- `outbox.test.ts`: `an opened visit reaches the server before its readings and files`; `a visit opened and
  closed without signal goes out in order with its phone times`; `a refused access keeps the visit queued and lets
  the rest through`; `a reading is never sent twice once saved`; `a closed visit is published once reviewed, or
  when the review fails`; `nothing is lost when the run stops halfway`; `only the owner's entries are sent`;
  `closing twice keeps the first time`.
- `farms.test.ts`: `orders by distance with a good reading`; `a vague reading orders like none`; `without a
  reading, his zones first and then by code`; `search by code or name ignoring accents`.

**Pasos**

- [ ] Pruebas: fallan. Implementar sin Vue, Nuxt, HTTP ni IndexedDB (dominio puro).
- [ ] Comprobar que el bundle nativo lo empaqueta (`npx react-native bundle …`, como en la T0.4).
- [ ] Commit: `feat(oym): bandeja de visitas y orden de granjas, puros y compartidos con la app`

## TOyM.10 — Documentación, versión publicada de los términos y despliegue (controlador)

> **Nota de TOyM.7 (fix 1, M13):** el primer barrido después del despliegue levanta `punto_cambiado` (media, al canal)
> por cada punto corregido en los 15 días anteriores, hasta 50 por corrida: avisar a auditoría antes, y no sembrar
> puntos en lote justo antes de encender el barrido. Configurar `NUXT_DISCORD_SECURITY_CHANNEL_ID` con el canal
> privado, nunca con el hilo de una granja (la base lo rechaza).

> **Casilla obligatoria, antes de OyM 1** (junto con TOyM.6, ya no opcional): en el servidor, neutralizar en `audio/mp4` las cajas de ubicación `©xyz` y `loci`
> (renombrar la caja a `free`, con el mismo tamaño, sin mover ningún otro byte), igual que `photo-privacy.ts` lo hace
> con las fotos. Hoy el audio no se inspecciona: la grabadora de la app no escribe ubicación, pero el servidor no debe
> confiar en eso. No se implementa en TOyM.5. Está como paso de esta tarea: «- [ ] Neutralizar `©xyz` y `loci` del
> `audio/mp4` al subirlo y al publicarlo, con prueba (antes de OyM 1)».

**Archivos**

- Crear: `web/docs/adr/0003-visitas-oym.md` (las decisiones 1, 5, 9, 11, 16 y 17 del diseño, con su costo)
- Modificar: `web/docs/ARCHITECTURE.md` (visitas, términos, alertas, registro, roles y permisos, glosario),
  `web/docs/operacion.md` (sección «Visitas de O&M»), `web/README.md` (variable nueva)
- Crear (cuando jurídica apruebe el texto): `web/supabase/migrations/20261202070000_terms_version_1.sql`
- Modificar: `web/app/features/terms/text.ts` (texto aprobado y `TERMS_VERSION` = fecha de aprobación),
  `web/app/features/terms/terms.test.ts`

**Interfaces.** `operacion.md`, «Visitas de O&M», con: dar de alta un técnico (`app_metadata = {"role":
"tecnico_oym", "name": "…"}`); poner `auditor: true` por SQL; zonas y puntos; el canal privado y su variable; la
copia de Solarverso por un admin una vez (para que las granjas en operación entren con su hilo); qué hacer con un
«Reintentar»; y, mientras no exista «Integridad», las consultas de auditoría (alertas sin revisar por día, línea de
una visita con sus lecturas, verificación de la cadena), sin imprimir correos.

**Pruebas**

- `terms.test.ts`: `the published text has no placeholder`; `the hash in the version migration is the hash of
  TERMS_TEXT` (lee el archivo de la migración).

**Pasos**

- [ ] **Antes de OyM 1:** neutralizar la ubicación de los audios, al subir y al publicar, con prueba. En `audio/mp4`:
  renombrar **toda** caja `udta` y `meta` a `free` (mismo tamaño, sin mover ningún otro byte): las grabaciones del iPhone
  pueden guardar la ubicación en `meta`/`keys` (`com.apple.quicktime.location.ISO6709`), no solo en `©xyz`/`loci`. En
  `audio/webm`: neutralizar los `Tags` de Matroska. Un audio con ubicación sale sin ella y con el hash recalculado.
- [ ] Escribir el ADR y la documentación contra el código, no contra este plan.
- [ ] Cuando jurídica entregue el texto: llenarlo, fijar `TERMS_VERSION`, escribir la migración con su hash y sus
  pruebas.
- [ ] Ensayo con `scripts/local-stack`: con `curl` y bearer, un `tecnico_oym` de prueba acepta, abre, ubica, sube un
  audio, revisa, cierra y publica; aparece en el Discord simulado; una visita de noche deja su alerta en el canal
  simulado.
- [ ] **Con la confirmación del dueño:** migraciones `20261202000000` → `010000` → `020000` → `030000` → `040000` (y
  `070000` si ya está), cada una en una transacción con `set local lock_timeout = '5s'`; la consulta de
  comprobación de `operacion.md`; desplegar desde un worktree limpio de `unified`; variable
  `NUXT_DISCORD_SECURITY_CHANNEL_ID`; un admin corre «Copiar Solarverso ahora»; revisar que `/cron/oym-sweep`
  responda 200 al día siguiente.
- [ ] Commit: `docs(oym): arquitectura, operación y ADR de las visitas de O&M`

---

## OyM-B — App nativa

## TOyM.11 — Spike de geocercas en teléfonos (decisión con evidencia; puede empezar hoy)

No depende de la F1 ni de la F2: es una rama de prueba con un módulo mínimo que no se fusiona.

**Archivos**

- Crear: `docs/klima-onsite/spike-oym-geofence.md` (resultado)

**Interfaces.** El módulo de prueba registra N regiones circulares con una lista fija de granjas de prueba (puntos
reales cercanos a la oficina o a una granja), escribe cada transición en un archivo local con la hora del sistema
y la monotónica, y publica una notificación local.

**Pruebas** (en un Android de gama baja de 3 GB, un Android de fabricante agresivo con la batería —Xiaomi o
Huawei, si hay— y un iPhone; con la app cerrada desde recientes, con el teléfono en reposo 2 h, después de
reiniciar y con modo ahorro):

- latencia de entrada y de salida (minutos) a 200 y a 300 m;
- salidas falsas en 8 h quieto dentro de una granja;
- ¿sobreviven las 90 / 19 regiones a reinicio, actualización de la app y limpieza de datos?;
- consumo de batería en 24 h, contra la app sin geocercas;
- iOS: región de refresco + cambio significativo; Android: geocerca de refresco + WorkManager de 6 h.

**Pasos**

- [ ] Construir el módulo mínimo sobre `GeofencingClient` y `CLLocationManager` con el patrón de `TimeIntegrity`.
- [ ] Medir y anotar; si Android de gama baja pierde más del 20 % de las transiciones, repetir con
  `react-native-background-geolocation` (versión fijada) y comparar.
- [ ] Escribir la decisión con la versión fijada o el respaldo elegido. Sin commit de código.

## TOyM.12 — La casa del técnico y la primera vez: términos y permiso

**Depende de:** T1.5 (sesión), T1.6 (pantallas por permiso), T1.7a (Jornada), T1.8 (cascarón), T1.9 (menú), TOyM.1.

**Archivos**

- Modificar: `src/onsite/navigation/screens.ts`, `src/onsite/auth/access.ts`, `__tests__/onsite/auth/access.test.ts`
- Crear: `src/onsite/terms/TermsScreen.tsx`, `src/onsite/terms/DeclinedScreen.tsx`, `src/onsite/terms/terms-service.ts`,
  `src/onsite/terms/terms-cache.ts`, `src/onsite/terms/texts.ts`, `src/platform/location-permission.ts`
- Crear: `__tests__/onsite/terms/terms.test.tsx`, `__tests__/onsite/terms/terms-cache.test.ts`

**Interfaces**

```ts
// src/onsite/navigation/screens.ts (enmienda T1.6)
export enum OnsiteScreen { /* … */ VISITAS_HOY = 'VisitasHoy', TERMINOS = 'Terminos', NO_ACEPTO = 'NoAcepto',
  VISITAS = 'Visitas', VISITA_DETALLE = 'VisitaDetalle', INTEGRIDAD = 'Integridad', AUDITORIA_VISITA = 'AuditoriaVisita',
  TECNICOS = 'Tecnicos', PUNTOS = 'Puntos' }
// ONSITE_SCREEN_PERMISSIONS: VISITAS_HOY 'visits:create'; TERMINOS y NO_ACEPTO 'terms:accept';
// VISITAS y VISITA_DETALLE 'visits:read'; INTEGRIDAD y AUDITORIA_VISITA 'visits:audit'; TECNICOS y PUNTOS 'assignments:manage'.
// Ninguna tiene WEB_PATH_FOR_SCREEN.

// src/onsite/auth/access.ts (enmienda T1.6)
export function homeScreen(state: { user: User; hasProject: boolean; reportScreen: boolean; termsAccepted: boolean | null }): OnsiteScreen
// Con 'visits:create': termsAccepted === true → VISITAS_HOY; si no → TERMINOS. Lo demás, como hoy (homeFor).

// src/onsite/terms/terms-cache.ts — onsite_kv `terms:<userId>` = versión aceptada
export function acceptedVersion(userId: string): string | null
export function rememberDecision(userId: string, decision: TermsDecision): void

// src/platform/location-permission.ts
export enum LocationAccess { WHEN_IN_USE = 'when_in_use', ALWAYS = 'always', DENIED = 'denied', OFF = 'off' }
export function currentLocationAccess(): Promise<LocationAccess>   // no pregunta
export function askWhenInUseOnce(): Promise<LocationAccess>        // diálogo del sistema, una sola vez por instalación
```

Textos: diseño §4.1 (T1, T2), exactos. `TermsScreen` pinta `TERMS_TEXT` con la cláusula del rol primero; ACEPTO y
«No acepto» fijos al pie; «Términos y datos» del menú abre la misma pantalla en modo lectura con «Retirar mi
autorización» (diseño §4.4).

**Pruebas**

- `access.test.ts`: `a technician without accepted terms lands on Terminos`; `with them, on VisitasHoy`; `a
  technician never lands on Hoy, Tablero nor CualEsTuObra`; `every new screen declares a permission`; `a resident's
  home does not change`.
- `terms.test.tsx`: `nothing counts as accepted without the server's answer`; `declining is recorded and shows
  NoAcepto`; `without signal the first time it says so and offers Reintentar`; `after ACEPTO the system's location
  dialog is asked once and the app says nothing about it`; `a new version asks again only when opening a visit`;
  `withdrawing records the decision, forgets the geofences and keeps the outbox`.
- `terms-cache.test.ts`: `opening without signal trusts the accepted version kept on the phone`.

**Pasos**

- [ ] Pruebas: fallan. Implementar con `JText`, `BigActionButton`, `ScreenFrame`.
- [ ] Verde, typecheck, lint.
- [ ] Commit: `feat(onsite): casa del técnico de O&M, términos una vez y permiso sin pantalla propia`

## TOyM.13 — Bandeja de visitas en `onsite.db`

> **Requisito de TOyM.7 (fix 1, I2):** la entrada del cierre **no es enviable** hasta que `takeVisitFix(visitId,
> 'cierre')` resolvió (≤ `MAX_LOCATION_WAIT_MS`, 20 s) y su lectura quedó en la bandeja, delante del cierre: la base
> no da por completa una visita cerrada por el técnico (reglas de lugar) mientras no tenga su lectura `cierre`, y
> esa lectura puede ser el `en_granja` que prueba la presencia. Prueba: `the closing is never sent before its closing
> reading is queued`. Y `clientNow` se estampa en cada intento de envío, nunca al encolar (un `clientNow` viejo
> corre `opened_at` y finge `reloj_corrido` y minutos de noche).

**Depende de:** T2.2 (`onsite.db`), T2.3 (almacén y archivos), T2.4 (pasarela), T2.5 (corrida), TOyM.9.

**Archivos**

- Modificar: `src/onsite/outbox/db.ts` (migración nueva de `onsite.db`: `visit_entries`, `visit_files`)
- Crear: `src/onsite/visits/visit-store.ts`, `src/onsite/visits/visit-gateway.ts`, `src/onsite/visits/device-id.ts`
- Modificar: `src/onsite/outbox/runner.ts` (una corrida, un permiso de corrida, las dos bandejas)
- Crear: `__tests__/onsite/visits/visit-store.test.ts`, `visit-gateway.test.ts`, `__tests__/onsite/outbox/runner-visits.test.ts`

**Interfaces**

```ts
// src/onsite/visits/visit-store.ts
export function createSqliteVisitStore(db: SqlDb, files: OnsiteFiles): VisitStore<NativeFile> & {
  saveFile(mediaId: string, visitId: string, tmpPath: string, mime: string): Promise<NativeFile>
  openVisit(ownerId: string): Promise<VisitEntry | null>   // la abierta de esa persona en este teléfono
}
// src/onsite/visits/visit-gateway.ts
export function createVisitsGateway(api: OnsiteApi): VisitsGateway<NativeFile>   // clientNow en cada envío; plazos de T2.4
// src/onsite/visits/device-id.ts — onsite_kv `device_id`, uuid creado una vez por instalación
export function deviceId(): string
```

**Pruebas**

- `visit-store.test.ts`: la suite de `web/app/features/visits/outbox.test.ts` contra este almacén; `no migration
  deletes an unsent visit`; `an entry never points at a file that was not stored`; `update is atomic: a capture
  during a run is not erased`.
- `visit-gateway.test.ts`: `every request carries clientNow at the time of sending`; `the multipart carries id, kind,
  capturedAt and the file`.
- `runner-visits.test.ts`: `reports and visits go in one run under one lease`; `a visit failing never stops the
  report queue, nor the other way round`; `only the signed-in owner's visits are sent`.

**Pasos**

- [ ] Pruebas: fallan. Implementar.
- [ ] Verde, typecheck, lint.
- [ ] Commit: `feat(onsite): bandeja de visitas en onsite.db, en la misma corrida que los reportes`

## TOyM.14 — «Hoy» del técnico: abrir, contar y cerrar

**Depende de:** T1.7a, T1.7b, T2.7 (grabadora), T2.8 (fotos), TOyM.12, TOyM.13.

> Regla para la grabadora nativa (T2.7, y su uso aquí): la grabadora nunca fija una ubicación en el archivo. Se
> comprueba con un `m4a` real grabado por la app: no debe tener las cajas `©xyz` ni `loci` (Apéndice OyM-B, O18).

**Archivos**

- Crear: `src/day/visit-action.ts`, `__tests__/day/visit-action.test.ts`
- Crear: `src/onsite/visits/VisitHomeScreen.tsx`, `FarmSheet.tsx`, `VisitRoom.tsx`, `CloseVisitSheet.tsx`,
  `VisitLine.tsx`, `useVisit.ts`, `farms-service.ts`, `farms-cache.ts`, `texts.ts`
- Modificar: `src/onsite/report/PointsList.tsx` (puntos con `key` y `label`, para reportes y visitas; el reporte no
  cambia)
- Crear: `__tests__/onsite/visits/visit-home.test.tsx`, `use-visit.test.ts`

**Interfaces**

```ts
// src/day/visit-action.ts (puro, sin imports)
export enum VisitAction { VISIT = 'visit', MARK_ENTRY = 'mark_entry', OPEN = 'open', MARK_EXIT = 'mark_exit' }
export function nextVisitAction(state: { openVisit: boolean; marksAttendance: boolean; hasEntry: boolean; hasExit: boolean; hour: number }): VisitAction

// src/onsite/visits/useVisit.ts — el equivalente de useVoiceReport para una visita
export function useVisit(ownerId: string): {
  open: VisitEntry | null
  openAt(farm: VisitableFarm): Promise<void>      // guarda la entrada al instante; la ubicación la toma TOyM.15
  addAudio(file: RecordedAudioFile): Promise<void>; addPhoto(path: string): Promise<void>; saveText(body: string): Promise<void>
  close(): Promise<void>                           // una vez (closed)
  inTurn: boolean; closed: boolean
}
```

Textos y estados: diseño §4.2–§4.4 (O1–O5, menú), exactos; los de Klima, copiados (`texts-parity`).

**Pruebas**

- `visit-action.test.ts`: los cuatro casos de diseño §4.2; `ABRIR VISITA is never the only way blocked by
  attendance`.
- `visit-home.test.tsx`: `ABRIR VISITA always works, with attendance pending or terms of a new version on a visit
  already open`; `the screen never mentions location` (recorre todos los textos renderizados en O1–O5: ni
  «ubicación», «GPS», «km», «distancia», «cerca de ti»); `closing asks once and is never disabled`; `with nothing
  said the sheet says so`; `a visit open on the phone survives a restart`; `the farm list is ordered but never says
  why`; `without signal the first time the farm list says so`.
- `use-visit.test.ts`: `two taps on ABRIR VISITA open one visit`; `after closing nothing reopens it`; `an audio the
  phone could not keep stays on screen with Reintentar`.
- `texts-parity`: los textos **K** de diseño §4.3.

**Pasos**

- [ ] Pruebas: fallan. Implementar con las piezas de la F2 (`RecordButton`, `PhotoButton`, `StatusLine`,
  `StatusBand`) y Jornada.
- [ ] Probar a 360×640 y 360×760, letra 1,0 y 1,4.
- [ ] Commit: `feat(onsite): el día del técnico de O&M, una visita a la vez, sin hablar de ubicación`

## TOyM.15 — La ubicación de la visita, sin decir nada

> **Requisito de TOyM.7 (fix 1, I2):** la lectura `cierre` se encola **antes** de que se pueda enviar el cierre
> (ver TOyM.13); si no hay ubicación en 20 s, se encola igual como `sin_lectura` (un hueco también es un dato): el
> cierre nunca espera más que eso y nunca se bloquea.

> Enmienda TOyM.3: el teléfono calcula la presencia contra `visitable_farms` y manda solo el hecho (función pura en el dominio compartido, con los bordes que antes vivían en SQL: radio, margen de precisión 500 m y de 250 m; mismas constantes). Los lugares son `en_granja`, `cerca` (de `r + a` a `r + a + 250 m`: dudoso, nunca alerta), `otra_granja`, `fuera`, `sin_ubicacion`, `granja_sin_punto`. El servidor no recibe coordenadas: `VisitFixSchema` lleva `place`, `otherProjectId`, `radiusM`.

**Depende de:** T2.9 (ubicación), TOyM.14.

**Archivos**

- Crear: `src/onsite/visits/visit-fixes.ts`, `src/platform/clock-anchor.ts`, `__tests__/onsite/visits/visit-fixes.test.ts`

**Interfaces**

```ts
// src/platform/clock-anchor.ts — el mismo módulo nativo TimeIntegrity, sin importar src/facial
export interface ClockAnchor { elapsedMs: number | null; bootCount: number | null; autoTime: boolean | null }
export function readClockAnchor(): Promise<ClockAnchor>

// src/onsite/visits/visit-fixes.ts
/** Queues the best reading taken within MAX_LOCATION_WAIT_MS, or a reading with the status that says why. Never awaited by the screen. */
export function takeVisitFix(visitId: string, kind: FixKind): void
/** While a visit is open and the app is in the foreground: the best reading every OM_FIX_INTERVAL_MINUTES. */
export function useDuringFixes(visitId: string | null): void
```

**Pruebas**

- `visit-fixes.test.ts`: `opening never waits for a reading`; `a denied permission becomes a reading with
  sin_permiso and nothing on screen`; `GPS off becomes gps_apagado`; `no answer in 20 s becomes sin_lectura`; `the
  clock anchor travels with every reading`; `mocked travels as the platform says it, or null`; `during: one reading
  every 10 minutes, only while on screen`; `nothing is read without an open visit`.

**Pasos**

- [ ] Pruebas: fallan. Implementar sobre `src/platform/location.ts` (T2.9).
- [ ] Verde, typecheck, lint.
- [ ] Commit: `feat(onsite): lecturas al abrir, durante y al cerrar la visita, sin mostrar nada`

## TOyM.16 — «OyM 1»: la primera versión usable para los técnicos (controlador y dueño)

**Depende de:** OyM-A desplegado (TOyM.10), TOyM.12–TOyM.15, T2.13 (segundo plano).

**Archivos**

- Modificar: `android/app/build.gradle`, `ios/Facial.xcodeproj` (versión), `docs/klima-onsite/2026-12-01-visitas-oym-plan.md`
  (Apéndice OyM-B, resultados)

**Interfaces.** Una versión de las pistas internas (la siguiente libre de la serie del plan). Sin geocercas, sin
permiso en segundo plano (no hace falta la declaración de Play), sin pantallas de oficina: la oficina lee los
hilos de Discord y auditoría el canal privado y las consultas de `operacion.md`.

**Pruebas:** Apéndice OyM-B, O1–O10 y O18 (el `m4a` de iPhone y el `webm` de Android no traen ubicación: ni `©xyz`, `loci`, `udta`, `meta`/`keys` ni `Tags`), en un Android de gama baja y, si hay técnicos con iPhone, en un iPhone.

**Pasos**

- [ ] Dueño: lista de técnicos (correo, plataforma, zonas), cuentas creadas con `tecnico_oym`, jurídica aprobó los
  términos (TOyM.10), el equipo fue informado en persona y recibió la política (diseño §18).
- [ ] Distribución: prueba interna de Google Play (correos de los técnicos) o Firebase App Distribution; TestFlight
  para iPhone.
- [ ] Apéndice OyM-B completo (O1–O10 y O18 para OyM 1); corregir lo que falle.
- [ ] Una semana con los técnicos: cada visita del grupo de WhatsApp de O&M **[I]** debe aparecer en
  `om_visits`; ninguna visita perdida (cada una de «Visitas de este teléfono» está en el servidor con su id).
- [ ] Commit: `chore(release): OyM 1 para los técnicos de O&M`

## TOyM.17 — Módulo nativo de geocercas `KlimaGeofence`

**Depende de:** TOyM.11 (decisión con evidencia).

**Archivos**

- Crear: `android/app/src/main/java/co/solenium/facial/GeofenceModule.kt`, `GeofencePackage.kt`,
  `GeofenceReceiver.kt`, `GeofenceRefreshWorker.kt`; modificar `MainApplication.kt`, `AndroidManifest.xml`
  (`ACCESS_BACKGROUND_LOCATION`, el receptor, `RECEIVE_BOOT_COMPLETED`, ya pedido por T4.2)
- Crear: `ios/Facial/Geofence.swift`, `ios/Facial/Geofence.m`; modificar `AppDelegate.swift`, `Info.plist`
  (`NSLocationAlwaysAndWhenInUseUsageDescription`, diseño §14.4)
- Crear: `src/platform/geofence.ts`, `src/onsite/visits/geofence-plan.ts`, `__tests__/onsite/visits/geofence-plan.test.ts`,
  `__tests__/platform/geofence.test.ts` (módulo simulado)

**Interfaces**

```ts
// src/platform/geofence.ts
export interface FarmRegion { id: string; label: string; latitude: number; longitude: number; radiusM: number }
export enum GeofenceTransition { ENTER = 'enter', DWELL = 'dwell', EXIT = 'exit' }
export interface GeofenceEvent { regionId: string; transition: GeofenceTransition; at: number; elapsedMs: number | null; latitude: number | null; longitude: number | null; accuracyM: number | null; mocked: boolean | null }
export interface KlimaGeofence {
  /** Replaces every region; the refresh region is the device's own and never leaves it. */
  watch(regions: readonly FarmRegion[], refresh: { latitude: number; longitude: number; radiusM: number } | null, texts: { arrival: string; departure: string }): Promise<void>
  clear(): Promise<void>
  /** Events stored natively since the last drain, oldest first. */
  drain(): Promise<GeofenceEvent[]>
  setOpenVisit(regionId: string | null): Promise<void>   // decide qué notificación corresponde
}
export function klimaGeofence(): KlimaGeofence

// src/onsite/visits/geofence-plan.ts (puro)
export const OM_GEOFENCES_ANDROID = 90; export const OM_GEOFENCES_IOS = 19
export const OM_REFRESH_REGION_MIN_M = 2000; export const OM_GEOFENCE_MIN_RADIUS_M = 200
export const OM_ARRIVAL_DWELL_MINUTES = 2; export const OM_DEPARTURE_PROMPT_MINUTES = 15
export function regionsToWatch(farms: readonly VisitableFarm[], at: GeoPoint | null, platform: ClientPlatform): { regions: FarmRegion[]; refresh: { latitude: number; longitude: number; radiusM: number } | null }
```

El texto de las notificaciones lo pone JS al registrar («Llegaste a {código} · {nombre}. Abre tu visita.» y
«Saliste de {código} · {nombre}. Cierra tu visita.»); el módulo las publica sin despertar JS.

**Pruebas**

- `geofence-plan.test.ts`: `Android watches every farm when there are 90 or fewer`; `iOS watches the 19 nearest and a
  refresh region`; `the refresh region reaches half way to the last farm watched, never under 2 km`; `a farm's radius
  is never under 200 m`; `farms without a point are not watched`.
- `geofence.test.ts`: `clear runs before sign-out finishes`; `nothing is registered without terms or without the
  technician's role`.
- En teléfonos: Apéndice OyM-B, O11–O15.

**Pasos**

- [ ] Pruebas puras: fallan; implementar el plan.
- [ ] Implementar Kotlin y Swift con el patrón de `TimeIntegrity`; eventos a un archivo SQLite propio del módulo
  (o a `onsite.db` si el spike lo valida), nunca borrados antes de `drain`.
- [ ] Apéndice OyM-B O11–O15 en los teléfonos del spike.
- [ ] Commit: `feat(platform): geocercas de granjas con las API del sistema, sin rastreo`

## TOyM.18 — Llegadas, salidas y presencia (OyM 2)

> **Regla de TOyM.7 (fix 1, M10):** toda función que levante alertas (`evaluate_presence_alerts`,
> `evaluate_visitor_presence_alerts`, …) toma `pg_advisory_xact_lock(hashtextextended('om_alerts', 0))` antes de
> cualquier lectura o inserción, y ningún otro candado después; el bloque 117d de `access.sql` encuentra la que no lo
> haga. `om_alerts.person_id` (no `technician_id`) es la persona de la alerta, de cualquier rol, y `occurred_at` la
> hora del hecho (la llegada).

**Depende de:** TOyM.13, TOyM.16, TOyM.17, TOyM.7.

**Archivos**

- Crear: `web/supabase/migrations/20261202050000_oym_presence.sql`; modificar `web/supabase/tests/access.sql`
  (bloques 118–119)
- Crear: `web/server/api/presence-events.post.ts`, `web/server/api/presence-events.test.ts`; modificar
  `web/server/utils/visits-repository.ts`, `web/app/features/visits/types.ts`, `schemas.ts`, `alerts.ts`
- Crear: `src/onsite/visits/ArrivalDisclosureScreen.tsx`, `src/onsite/visits/presence-queue.ts`,
  `src/onsite/visits/useGeofences.ts`; modificar `src/onsite/terms/texts.ts`, `src/onsite/visits/texts.ts`,
  `src/onsite/outbox/runner.ts`
- Crear: `__tests__/onsite/visits/presence.test.ts`, `__tests__/onsite/visits/arrival-disclosure.test.tsx`

**Interfaces**

- Base: `om_presence_kind`, `om_permission_state`; `alter type public.om_alert_rule add value
  'presencia_sin_visita'` y `'permiso_retirado'`; tabla `om_presence_events (id uuid primary key, technician_id uuid
  not null references auth.users (id), project_id uuid references public.projects (id), kind
  public.om_presence_kind not null, occurred_at timestamptz not null, client_occurred_at timestamptz, received_at
  timestamptz not null default now(), mocked, permission
  public.om_permission_state, elapsed_ms, boot_count, auto_time, device_id uuid not null, check ((kind =
  'permiso') = (permission is not null)), check ((kind = 'permiso') = (project_id is null)))` con índices
  `(technician_id, occurred_at)`, `(project_id, occurred_at)`, RLS (`select`: el técnico lo suyo, `is_auditor()`),
  inmutabilidad y cadena; `record_presence_events(p_events jsonb) returns integer` (técnico, términos aceptados en
  `occurred_at`, ≤ 50, idempotente); **funciones nuevas** `evaluate_presence_alerts(p_from timestamptz, p_to
  timestamptz)` (robot) y `presence_audit(p_visit_id uuid) returns jsonb` (auditor) — `visit_audit` no se
  reemplaza.
- API: `POST /api/presence-events` (`visits:create`), `PresenceEventSchema` (diseño §9.2).
- Barrido: `sweepVisits` llama además a `evaluate_presence_alerts` del día anterior.
- App: primera vez con T3 (diseño §4.1) y el paso «Permitir todo el tiempo» de Android; `useGeofences` registra con
  `regionsToWatch` al abrir con sesión, al refrescar granjas y al despertar; los eventos van a la bandeja y salen
  con la corrida; `setOpenVisit` al abrir y cerrar.

**Pruebas**

- `access.sql`:
  - `118. presence with no visit is raised, and only the robot raises it`: llegada 9:00 y salida 9:30 sin visita →
    `presencia_sin_visita` alta; 8 min → nada; con visita propia cruzada → nada; Olivo, Inés y `anon` no evalúan;
    Gina no lee eventos.
  - `119. presence during a crew mate's open visit is low`: Otto presente mientras Olivo tiene visita abierta en esa
    granja → baja; `permiso` de `siempre` a `negado` → `permiso_retirado` media.
- `presence.test.ts`: `the refresh region never leaves the phone`; `events wait without signal and go out once`;
  `signing out clears every region before the session ends`.
- `arrival-disclosure.test.tsx`: `the disclosure shows once, before the system's dialog`; `Ahora no is never asked
  again by the app`; `after it, nothing on screen mentions location`.
- Apéndice OyM-B O11–O17.

**Pasos**

- [ ] Bloques 118–119; falla; migración; verde.
- [ ] Endpoint y pruebas; app y pruebas.
- [ ] Dueño: declaración de ubicación en segundo plano en Play Console con el video del flujo (TOyM.18 no sale a
  los técnicos hasta que Play la apruebe; en iPhone, por TestFlight).
- [ ] Commit: `feat(oym): llegadas y salidas de las granjas, con aviso al técnico y presencia para auditoría`

## TOyM.19 — Oficina nativa: «Visitas»

**Depende de:** T5.1 (pestañas de oficina), TOyM.8.

**Archivos**

- Crear: `src/onsite/office/VisitsScreen.tsx`, `VisitDetailScreen.tsx`, `visits-service.ts`, `visits-texts.ts`;
  modificar `T5.1`'s `OfficeTabs` (pestaña «Visitas» con `visits:read`)
- Crear: `__tests__/onsite/office/visits.test.tsx`

**Pruebas:** `a day with no visits says so`; `chips name each state with icon and word`; `the detail never shows a
place`; `a tablet shows list and detail side by side`; `paging asks for the next 50`.

**Pasos**

- [ ] Pruebas: fallan. Implementar (diseño §11).
- [ ] Commit: `feat(office): visitas de O&M del día, con su reporte`

## TOyM.20 — «Integridad», «Técnicos de O&M» y «Puntos de las granjas»

**Depende de:** T5.1, TOyM.8 (y TOyM.18 para la presencia en el detalle).

**Archivos**

- Crear: `src/onsite/office/IntegrityScreen.tsx`, `VisitAuditScreen.tsx`, `integrity-service.ts`,
  `src/onsite/assignments/TechniciansScreen.tsx`, `FarmPointsScreen.tsx`, `oym-assignments-service.ts`
- Modificar: «Más» de la oficina (Integridad solo si `user.auditor`; Técnicos y Puntos con `assignments:manage`)
- Crear: `__tests__/onsite/office/integrity.test.tsx`, `__tests__/onsite/assignments/oym.test.tsx`

**Pruebas:** `Integridad always says an alert is a question, not proof`; `without the flag it shows «Esta vista es
solo para auditoría.»`; `a review needs a verdict and a note and cannot be edited`; `a broken chain shows the
warning band`; `a point change asks to confirm and says old visits do not change`; `zones are saved per technician`.

**Pasos**

- [ ] Pruebas: fallan. Implementar (diseño §11).
- [ ] Commit: `feat(office): integridad de O&M para auditoría, técnicos y puntos para admin`

## TOyM.21 — Verificación de cara al abrir (condicional)

**Solo si:** jurídica entregó el consentimiento biométrico **v6** que nombre este uso; el dueño aprobó la enmienda
de frontera; los técnicos están inscritos en la asistencia.

**Archivos**

- Crear: `web/supabase/migrations/20261202060000_oym_face_checks.sql` (tipo `om_face_check`; `alter type …
  add value 'cara_no_coincide'`, `'sin_cara'`; tabla `om_face_checks (visit_id uuid primary key references
  public.om_visits (id), verdict public.om_face_check not null, checked_at timestamptz not null, client_checked_at
  timestamptz, received_at timestamptz not null default now())` con RLS de auditoría, inmutabilidad y cadena;
  `record_face_check(p_visit_id uuid, p_verdict public.om_face_check, p_checked_at timestamptz) returns void`
  (autor, una vez); **función nueva** `evaluate_face_alerts(p_visit_id uuid)` (robot)); `access.sql` bloque 120
- Crear: `web/server/api/visits/[id]/face-check.post.ts`
- Modificar: `src/facial/bridge.ts` (punto de entrada de solo verificación), `__tests__/repo/module-boundaries.test.ts`,
  `src/onsite/visits/useVisit.ts`

**Interfaces**

```ts
// src/facial/bridge.ts (enmienda a enmiendas §2.2: la verificación 1:1, sin marcación, sin foto, sin publicar)
export enum FaceVerdict { MATCH = 'coincide', NO_MATCH = 'no_coincide', UNAVAILABLE = 'no_disponible', NO_PROFILE = 'sin_perfil', SKIPPED = 'omitida' }
export interface AttendanceBridge { /* … */ verifyLinkedFace(personaId: number | null): Promise<FaceVerdict> }
```

**Pruebas:** bloque `120. a face verdict is recorded once by the visit's author and raises its alert`;
`bridge.test.ts` → `verification saves no mark, no photo and publishes nothing`; `use-visit.test.ts` → `the visit is
already open when the face is asked for`; Apéndice A completo.

**Pasos**

- [ ] Confirmar las tres condiciones.
- [ ] Pruebas: fallan. Implementar. Apéndice A, A1–A11.
- [ ] Commit: `feat(oym): verificación de cara al abrir la visita, solo el veredicto sale del teléfono`

---

## La primera versión usable (OyM 1), en orden honesto

1. **Hoy:** TOyM.0 (con la aprobación del dueño) y OyM-A completo (TOyM.1–TOyM.10), en paralelo con la F1. El
   spike TOyM.11 también puede correr hoy.
2. **Cuando la F1 esté hecha** (T1.3–T1.9 con T1.7a y T1.7b; la sesión nativa ya está): TOyM.12.
3. **Prioridad de la F2:** primero su infraestructura —T2.1–T2.9 y T2.13—, que comparten el residente y el técnico;
   después **TOyM.13–TOyM.15** y, recién entonces, la pantalla del residente (T2.10 en adelante). Diseño, decisión 18.
4. **OyM 1** (TOyM.16) sale a los técnicos por distribución interna en cuanto pase el Apéndice OyM-B. No espera
   tiendas, FCM, oficina nativa ni geocercas.
5. **OyM 2** (TOyM.17–TOyM.18) cuando Play apruebe la ubicación en segundo plano; **oficina** (TOyM.19–TOyM.20) con
   la F5; **TOyM.21** si se cumplen sus condiciones.

**Lo que OyM 1 necesita del dueño:** la lista de técnicos (correo, Android o iPhone, zonas); el texto de los
términos aprobado por jurídica y la política entregada al equipo en persona; el canal privado de Discord con el
bot y su id; las personas de auditoría (`auditor: true`); la aprobación del corte (TOyM.0) y de cada
despliegue; una cuenta de Play Console con la pista interna (o Firebase App Distribution) y, si hay iPhones,
TestFlight; los puntos de las granjas con robos, revisados primero.

---

## Enmiendas al plan nativo que trae esta fase

| Tarea del plan | Qué cambia |
| --- | --- |
| «Dónde vive cada archivo» | Desde TOyM.0, `web/` es la fuente del servidor y la base; `sync-web-snapshot.sh` queda bloqueado si `web/` tiene commits propios |
| T1.6 | `OnsiteScreen` y `ONSITE_SCREEN_PERMISSIONS` ganan las pantallas de O&M; `homeScreen` recibe `termsAccepted` y manda al técnico a `TERMINOS` o `VISITAS_HOY` (TOyM.12) |
| T1.9 | El menú del técnico es el de diseño §4.4 |
| T2.5 | La corrida envía también la bandeja de visitas, con el mismo permiso de corrida (TOyM.13) |
| T2.10 | `PointsList` recibe `{ key; label; state }` para servir a reportes y visitas (TOyM.14) |
| T4.2 | Android agrega `ACCESS_BACKGROUND_LOCATION` (solo con TOyM.18); iOS, el texto de «siempre» de diseño §14.4 |
| T4.3 | Notas de revisión con una cuenta `tecnico_oym` con `demo: true`, que solo ve granjas de prueba sin hilo real; declaración de ubicación en segundo plano en Play |
| T5.1 | `OfficeTabs` gana «Visitas» (`visits:read`); «Más» gana «Integridad» (con bandera), «Técnicos de O&M» y «Puntos de las granjas» |
| Global Constraints | Bloques de `access.sql` de O&M desde el 100 |
| Apéndice A | Con TOyM.21: A1–A11 completos |

---

## Apéndice OyM-B — Lista de chequeo en teléfonos

En un Android de gama baja (3 GB) y, si hay técnicos con iPhone, en un iPhone; con una cuenta `tecnico_oym` con
`demo: true` y una granja de prueba (`is_test = true`) cuyo punto esté donde se hace la prueba: así nada sale en
hilos reales ni en el canal privado. Para comprobar O5–O7 y O16 en el canal, una cuenta normal en una granja real,
con el dueño presente.

| # | Caso | Esperado |
| --- | --- | --- |
| O1 | Primera vez con señal | Términos con la cláusula de O&M primero; ACEPTO; diálogo del sistema una vez; «Hoy» de visitas |
| O2 | «No acepto» | Pantalla de no aceptar; la decisión está en `terms_acceptances` |
| O3 | Abrir sin señal (modo avión) | Abre al instante; graba audio y foto; cierra; «Guardada. Se envía sola cuando haya señal.» |
| O4 | Volver la señal | Sale en orden: apertura, lecturas, archivos, revisión, cierre, publicación; un mensaje en el hilo |
| O5 | Permiso de ubicación negado | La pantalla es idéntica; las lecturas quedan `sin_permiso`; alerta `sin_ubicacion` en el canal privado |
| O6 | GPS apagado | Igual que O5, con `gps_apagado` |
| O7 | Abrir de noche (o con la hora puesta a mano) | Alerta `fuera_de_horario` alta (o `reloj_corrido`) en el canal privado en menos de 1 min con señal |
| O8 | Cerrar sin decir nada | La hoja dice «No contaste nada de esta visita.»; cierra; al día siguiente, `sin_reporte` |
| O9 | Doble toque en ABRIR y en SÍ, CIERRA | Una visita, un cierre |
| O10 | Buscar cualquier texto de ubicación en todas las pantallas del técnico | No aparece («ubicación», «GPS», «km», «distancia») |
| O11 | (OyM 2) Aviso de llegadas y «Permitir todo el tiempo» | Una vez; después nada |
| O12 | (OyM 2) Llegar a una granja con la app cerrada | «Llegaste a {granja}. Abre tu visita.» en ≤ 5 min de estar dentro |
| O13 | (OyM 2) Tocar la notificación | «Hoy» con esa granja marcada; abrir sigue siendo un toque |
| O14 | (OyM 2) Salir 15 min con la visita abierta | «Saliste de {granja}. Cierra tu visita.» |
| O15 | (OyM 2) Reiniciar el teléfono | Las geocercas vuelven (≤ 6 h en Android, al primer cambio significativo en iOS) |
| O16 | (OyM 2) Estar 30 min en una granja sin abrir visita | `presencia_sin_visita` en el canal privado |
| O17 | (OyM 2) Cerrar sesión | Ninguna geocerca queda registrada (comprobado en el registro del sistema) |
| O18 | Grabar una nota de voz en iPhone y en Android y abrir el `m4a` y el `webm` que sube la app (con `xxd` o `exiftool`) | Ninguno trae ubicación: ni `©xyz`, `loci`, `udta`, `meta`/`keys` (`com.apple.quicktime.location.ISO6709`) en el `m4a`, ni `Tags` en el `webm`: la grabadora nunca fija una ubicación |

## Enmiendas del 2 de diciembre

- La migración de visitantes es `20261202035000_oym_visitors.sql` (después de `20261202030000_oym_visit_report`, antes de `20261202040000_oym_alerts`; no `20261202027000` ni `20261202025000`, que es `oym_catalog_fetches`). `public.om_try_uuid(text)` la crea `20261202029000_oym_visit_storage.sql` y la migración de visitantes la reutiliza, no la vuelve a crear; el documento de enmiendas vive en la rama `unified`, en `docs/klima-onsite/2026-12-02-oym-enmiendas.md` (el controlador fusionará las ramas).
- Las políticas de `storage.objects` del reporte viven en su propia migración mínima, `20261202029000_oym_visit_storage.sql` (el `create policy` toma ACCESS EXCLUSIVE sobre `storage.objects` y frena todo Storage mientras dure la transacción).
- Lo que el servidor deriva de una visita (transcripciones, revisiones, fallos de revisión, registros de publicación) lo escribe solo el robot (`is_reminder_bot()`); el token del técnico recibe 42501. Cada archivo guarda `content_sha256` y `byte_size`, calculados por el servidor sobre los bytes exactos que almacenó.
