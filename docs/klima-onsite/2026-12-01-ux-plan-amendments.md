# Klima Onsite nativo — enmiendas al plan por el diseño de experiencia

Fecha: 2026-12-01 · Diseño que las origina: [`2026-12-01-ux.md`](./2026-12-01-ux.md) («UX §n») · Plan que
enmiendan: [`2026-12-01-plan.md`](./2026-12-01-plan.md) · Spec: [`2026-12-01-spec.md`](./2026-12-01-spec.md).

**Estado de partida.** Rama de trabajo `unified`. La Fase 0 está hecha; T1.1 y T1.2 (sesión nativa en el
servidor) están implementadas (`9b16fed`, `dbea915`, `4663940`). **Estas enmiendas empiezan en T1.3** y no
reabren nada de lo hecho: lo que el diseño necesita del servidor entra como cambios aditivos nuevos (T2.12,
T3.3).

**Cómo se aplican.** Cada tarea afectada lista qué cambia en **Archivos**, **Interfaces**, **Pruebas** y
**Pasos**; lo que no se menciona queda como está en el plan. Las tareas nuevas siguen el formato del plan.
Quien ejecute una tarea lee primero su texto en el plan y después su enmienda aquí; si chocan, **manda la
enmienda**. Las reglas globales del plan (Global Constraints, Restricciones, Reglas de trabajo, `verify-all`)
siguen intactas salvo lo que la sección 2 dice.

**Restricciones duras que estas enmiendas respetan:** la asistencia conserva su comportamiento, sus datos y
su consentimiento; ningún token fijo de la API de Klima va en la app; un reporte nunca se pierde ni se
bloquea; la web sigue funcionando igual; una falla del módulo facial nunca bloquea el reporte.

---

## 0. Resumen

| Tarea | Tipo | Qué cambia en una línea |
| --- | --- | --- |
| T1.3–T1.5 | Sin cambios | — |
| T1.6 | Enmienda | `homeScreen` ya no devuelve `ACTUALIZA`; desaparece esa pantalla |
| T1.7 | Enmienda | `FacialGate` con textos nuevos, salida opcional a «Hoy» y sin «mismos estilos» |
| **T1.7a** | **Nueva** | Sistema Jornada: tokens, `JText`, `BigActionButton` |
| **T1.7b** | **Nueva** | Puente de lectura de la asistencia (`src/facial/bridge.ts`) y tipos de `src/day/` |
| T1.8 | Enmienda | `firstRoute` reemplaza a `entryDoors`; franja del cascarón; tokens Jornada; se quita `react-native-paper` |
| T1.9 | Enmienda | Menú con «Mi asistencia» y «Asistencia de otra persona»; actualizar es franja + hoja; «Reporta en la web» ofrece marcar |
| T1.11 | Enmienda | Apéndice A con A11 |
| T2.5 | Enmienda | `createAttendanceSender`: los disparadores de Klima también publican marcaciones |
| T2.10 | Enmienda | La pantalla pasa a ser `HoyScreen` con el cuarto del día y la regla de tamaño de AUDIO |
| T2.11 | Enmienda | `TodayList` pasa a `DayTimeline` (reportes + marcaciones) |
| T2.12 | Enmienda | `web/`: tres eventos nuevos, dos campos en `outbox_health` y `attendanceMetrics` en `NativeClientConfig` |
| T2.14 | Enmienda | «Reportes de este teléfono» con la sección de marcaciones |
| T2.15 | Enmienda | La salida del piloto exige B21–B24 |
| **T2.16** | **Nueva** | Un día en «Hoy»: enlace local, siguiente acción, línea del día, jornada, vuelta automática |
| **T2.17** | **Nueva** | Historial unificado |
| T3.3 | Enmienda | `web/`: un canal por persona (la app nativa gana a Web Push) |
| T3.4, T3.6 | Enmienda | Lugar de la oferta y diseño de Avisos |
| T4.1–T4.3 | Enmienda | Ícono Jornada; notas de revisión |
| **T4.7** | **Nueva** | Piel Jornada en la asistencia, solo presentación (el id T4.6 ya lo usa «Límite de intentos») |
| **T4.8** | **Nueva** | Aviso único «Solé Face ID ahora es Klima Onsite» |
| T5.1–T5.4, F6 | Enmienda | Componentes propios, sin Paper; tableta con riel; tablero por terreno |
| T7.4 | Enmienda | Limpieza de `UsaLaWeb` conserva marcar |
| **F8** | **Futura** | Horas oficiales, ranura de asistencia, «Quién vino», marcar en un paso. No planificada |
| Apéndices A y B | Enmienda | A10, A11; B21–B27 |

**Orden de ejecución en la F1:** T1.3 → T1.4 → T1.5 → T1.6 → T1.7 → **T1.7a** → **T1.7b** → T1.8 → T1.9 →
T1.10 → T1.11. En la F2, T2.16 va después de T2.11 y antes de T2.12; T2.17 después de T2.16. En la F4, T4.7 y
T4.8 antes de T4.4 (lanzamiento).

---

## 1. Lo que este diseño contradice, y cómo se resuelve

| # | Dónde | Decía | Queda | Por qué (UX §) |
| --- | --- | --- | --- | --- |
| 1 | Spec §2.1 | «Las dos identidades no se enlazan» | No se enlazan **hacia ningún servidor**. Dentro del teléfono, `onsite_kv` guarda `attendance_link:<userId> = <personaId>`, creado por la primera marcación propia | Un solo día en «Hoy» sin preguntar (UX §2.4, decisión 5) |
| 2 | Spec §2.2 y decisión 12; plan T1.8 `entryDoors` | Inicio siempre sin sesión; orden de puertas según perfiles | Con perfiles y sin sesión, la asistencia directo con la franja «¿Residente u oficina? Entra con tu cuenta». Inicio solo en un teléfono vacío, MARCAR ASISTENCIA primero | Cero toques extra para el trabajador (UX §2.2, decisión 6) |
| 3 | Spec §1.12 y plan T1.7 | «Iniciando...» y «Error al iniciar modelos», con los mismos estilos | Textos de UX §4.4 con estilos Jornada y salida a «Hoy» | Un error técnico no se le muestra a una persona |
| 4 | Spec §2.8 y plan T1.6/T1.9 | `Actualiza` como pantalla y casa cuando la versión es vieja | Franja + hoja una vez al día; `OnsiteScreen.ACTUALIZA` desaparece | La pantalla bloqueaba capturar, contra «nunca se bloquea un envío» (UX §4.12) |
| 5 | Spec §6 y decisión 16; plan T1.8 («Paper llega con la oficina») y T5.1 (`PaperProvider`) | `react-native-paper` para la oficina | Componentes propios Jornada en todo; se quita la dependencia en T1.8 | UX §6.7, decisión 15 |
| 6 | Spec §8.2; plan T1.8 `theme.test` | Contraste AA ≥ 4,5:1; `KLIMA_THEME` en `src/shell/theme.ts` | Texto ≥ 7:1; tokens en `src/ui/tokens.ts` | Sol directo (UX §6.2) |
| 7 | Spec §7 y plan T3.3 | Se envía a las suscripciones web **y** a los tokens de la persona | Si la persona tiene token nativo, solo FCM; Web Push solo para quien no lo tiene | Dos avisos iguales en un teléfono (UX §5 C7, decisión 10) |
| 8 | Spec §5.8 | «La asistencia sí muestra su geocerca […]; es otro módulo y otra población» | Se mantiene, pero ya no es «otra población»: la residente ve ubicación al **marcar**, nunca en «Hoy», Historial ni Avisos | Decisión 24 |
| 9 | Plan, Restricción 3 | El cascarón solo monta `FacialGate`/`FacialNavigator` y lee `getRegisteredIds()` | Además usa `src/facial/bridge.ts`, que expone marcaciones sin lugar, foto ni cédula. `getRegisteredIds` deja de importarse fuera de `src/facial` | El día unificado necesita leer marcaciones (T1.7b) |
| 10 | Plan, Restricción 2 | «La asistencia funciona exactamente igual» | Igual en lo **protegido** (sección 2.1). La **presentación** cambia en T4.7, con prueba de huella del texto legal y del alcance del diff | Una app no puede verse como dos (decisión 18) |
| 11 | Plan T1.9 `menu.test` | «a resident sees Hoy, Avisos de la oficina, Ranking, Marcar asistencia and Cerrar sesión» | Ver T1.9 | Menú de UX §4.9 |
| 12 | Plan F4 | T4.6 «Límite de intentos» | Las tareas nuevas de la F4 son T4.7 y T4.8 | Ids libres |
| 13 | Spec §4.3 (árbol) | `src/shell/theme.ts` | `src/ui/` (tokens y componentes neutros) y `src/day/` (reglas puras de la jornada) | Los usa también la asistencia, que no puede importar `src/shell` ni `src/onsite` |

---

## 2. Cambios globales

### 2.1 Cómo se lee la Restricción 2 (asistencia)

Se agrega al plan, debajo de «Restricciones de esta migración», punto 2:

> **Protegido (no cambia en ninguna fase de este plan):** inscripción (poses, procesamiento, duplicados,
> datos pedidos), consentimiento (texto, versión, cuándo se pide), verificación 1:1, regla de identidad,
> umbrales, ubicación y geocerca, reloj e integridad, cola, publicación a Sunboarding, esquema y migraciones
> de `zentrack.db`, qué se guarda y qué se borra, y el orden de pasos de marcar (lugar → cara → comentario →
> resultado).
>
> **Presentación (cambia solo en T4.7):** colores, tamaños, alineación, textos no legales listados en UX §8.3,
> quitar la campana «Próximamente», y mostrar datos que el teléfono ya guarda (la semana real, la línea de
> jornada).
>
> **Invocar no es cambiar:** llamar a `publishPendingRegistros` desde los disparadores de Klima (T2.5) o abrir
> la pila de asistencia en una de sus pantallas con sus parámetros de hoy (T2.16) no cambia la asistencia.

### 2.2 Fronteras entre módulos (reemplaza las tres pruebas de `module-boundaries.test.ts` de T1.7)

| Carpeta | Puede importar | No puede importar |
| --- | --- | --- |
| `src/ui/` | `react`, `react-native`, `react-native-vector-icons`, `react-native-safe-area-context`, `src/ui/**` | `src/facial`, `src/onsite`, `src/shell`, `src/day`, `~/` |
| `src/day/` | Nada (TypeScript puro) | Todo lo demás |
| `src/facial/` | Lo de hoy, `src/ui/**`, `src/day/**` | `src/onsite`, `src/shell`, `~/` |
| `src/onsite/`, `src/shell/` | `~/` (lista de T0.4), `src/ui`, `src/day`, `src/platform`, y de `src/facial` **solo** `FacialGate`, `navigation/FacialNavigator`, `navigation/types` (tipos) y `bridge` | Servicios, base, utilidades y pantallas de `src/facial` |

Pruebas (en `__tests__/repo/module-boundaries.test.ts`):

- `src/ui imports only react, react-native, vector icons, safe area and itself`.
- `src/day imports nothing`.
- `src/facial imports only itself, src/ui and src/day`.
- `src/onsite and src/shell reach src/facial only through the gate, the navigator, its types and the bridge`.
- `nothing outside src/facial imports the attendance backend config`.

### 2.3 Reglas de trabajo (añadidos)

- **Pantallas de campo** (Klima y, desde T4.7, la asistencia): texto ≥ 18 sp, controles ≥ 56 dp, **texto ≥ 7:1**
  sobre su fondo, estados nunca solo por color, `maxFontSizeMultiplier = 1.4`, probado a 360×640 y 360×760.
- **Oficina:** ≥ 16 sp en tablas de tableta, ≥ 18 sp en teléfono; mismo contraste.
- **Textos nuevos** de este diseño van en `src/shell/texts.ts`, `src/onsite/**/texts.ts` y
  `src/facial/gate-texts.ts`, marcados «propuesto». Los de Klima se copian exactos y entran a `texts-parity`.
- **Cero exports sin consumidor:** cada token o componente de `src/ui` entra con su primer consumidor.

### 2.4 Review Focus: un sexto riesgo

Se agrega al plan, después del 5:

> **6. La asistencia y el reporte se cruzan.** Un perfil ajeno queda enlazado, una falla de la base de
> asistencia tumba «Hoy», o la asistencia tapa un reporte en curso. Pruebas:
> - T1.7b: `bridge.test.ts` → `returns null when the attendance database does not open, without throwing`.
> - T1.7b: `bridge.test.ts` → `never loads the face models`.
> - T2.16: `hoy.test.tsx` → `attendance never blocks a report: AUDIO works before the entry`.
> - T2.16: `hoy.test.tsx` → `while a report is under way the room never shows attendance`.
> - T2.16: `attendance-return.test.ts` → `another person's mark never links nor returns`.
> - T2.5: `attendance-sender.test.ts` → `an attendance failure never stops the report queue`.

---

# Fase 1

## T1.3, T1.4, T1.5 — sin cambios

Nada de este diseño los toca. (T1.5: el enlace local de asistencia vive en `onsite_kv` y no depende de la
sesión; `signOut` no lo borra, igual que no borra la bandeja.)

## T1.6 — Pantallas nativas por permiso (enmienda)

**Interfaces**

- `OnsiteScreen`: se quita `ACTUALIZA` (y su entrada en `ONSITE_SCREEN_PERMISSIONS`). `HISTORIAL` llega en
  T2.17.
- `homeScreen` pierde `outdated`:

  ```ts
  /** Where the app opens, as the web decides it (homeFor). Being outdated never changes it: a band says so. */
  export function homeScreen(state: { user: User; hasProject: boolean; reportScreen: boolean }): OnsiteScreen
  // homeFor REPORT → reportScreen ? HOY : USA_LA_WEB; BOARD → TABLERO;
  // CHOOSE_PROJECT → reportScreen ? CUAL_ES_TU_OBRA : USA_LA_WEB; NOTHING → MENU
  ```

**Pruebas**

- Se quita `an outdated app opens on Actualiza`.
- Se agrega `being outdated never changes where the app opens`.

## T1.7 — Montar la asistencia como módulo (enmienda)

**Archivos**

- Crear además: `src/facial/gate-texts.ts`.

**Interfaces**

```tsx
// src/facial/FacialGate.tsx
export interface FacialGateProps {
  children: React.ReactNode
  /** The way back the shell offers (to Hoy, to the board); absent when nobody is signed in. */
  onLeave?: () => void
  leaveLabel?: string
  /** «Tus reportes no se ven afectados.» under a failure: only for someone who reports. */
  reassureReports?: boolean
}
export default function FacialGate(props: FacialGateProps): React.JSX.Element

// src/facial/gate-texts.ts — PROPUESTOS (UX §4.4)
export const GATE_TEXTS = {
  loading: 'Preparando la asistencia…',
  loadingFirstTime: 'La primera vez puede tardar hasta un minuto.',
  loadingSlow: 'Sigue preparando. No cierres la app.',
  failed: 'No se pudo preparar la asistencia.',
  reportsSafe: 'Tus reportes no se ven afectados.',
  detail: (message: string) => `Detalle: ${message}`,
  retry: 'REINTENTAR',
  back: 'VOLVER',
} as const
export const GATE_SLOW_AFTER_MS = 8_000
```

- «REINTENTAR» vuelve a correr `databaseService.initialize()` y `mlService.loadModels()`; «VOLVER» llama a
  `onLeave` o, sin él, a `navigation.goBack()`.
- Los estilos salen de `src/ui` (T1.7a). Mientras T1.7a no exista, `FacialGate` usa estilos locales; T1.7a
  los reemplaza.

**Pruebas** (`__tests__/facial/facial-gate.test.tsx`; reemplazan las dos primeras del plan)

- `shows «Preparando la asistencia…» until the database and the models are ready`.
- `after 8 s it also says «Sigue preparando. No cierres la app.»`.
- `a models failure shows «No se pudo preparar la asistencia.» with the detail, inside the module only`.
- `REINTENTAR starts the database and the models again`.
- `with onLeave the gate offers its label and, with reassureReports, says the reports are safe`.
- Se quedan: `starts nothing before it is mounted`, `stops the location watch when the app goes to the background`.

**Pasos** — se agrega, después de «Hacer el cambio de nombre y la compuerta»:

- [ ] Escribir `gate-texts.ts` y usarlo en los tres estados. Ningún texto técnico sin el prefijo «Detalle:».

**Pendiente heredado de T1.7a** (T1.7 debe cumplirlo):

- Pasar `FacialGate` a `JText` y `BigActionButton` (en T1.7a no existía).
- Agregar a `__tests__/repo/module-boundaries.test.ts` las cuatro pruebas restantes de §2.2 (`src/day`, `src/facial`, `src/onsite`/`src/shell` y la config del backend de asistencia) a medida que existan sus carpetas.

## T1.7a — Sistema Jornada: tokens y piezas base (nueva)

**Archivos**

- Crear: `src/ui/tokens.ts`, `src/ui/JText.tsx`, `src/ui/BigActionButton.tsx`
- Crear las pruebas: `__tests__/ui/tokens.test.ts`, `__tests__/ui/big-action-button.test.tsx`
- Modificar: `src/facial/FacialGate.tsx` (usa `JText` y `BigActionButton`), `__tests__/repo/module-boundaries.test.ts`
  (reglas de la sección 2.2)

**Interfaces**

```ts
// src/ui/tokens.ts — UX §6.2–6.4. Every value here has a consumer in this task or the next.
export const JORNADA_COLORS = {
  fondo: '#FFFFFF',
  fondoSuave: '#F3F5F8',
  tinta: '#0B1220',
  tintaSuave: '#3A4556',
  divisor: '#C7CDD6',
  marca: '#152644',
  sobreMarca: '#FFFFFF',
  acento: '#E2FF65',
  grabando: '#A30D0D',
  grabandoAnillo: '#FFC9C9',
  exito: '#14532D',
  exitoFondo: '#DCFCE7',
  aviso: '#FFF0C2',
  avisoTinta: '#7A2E00',
  peligro: '#A11212',
  peligroFondo: '#FDE2E2',
  foco: '#1D3E8A',
  camaraFondo: '#000000',
  camaraTinta: '#FFFFFF',
  camaraAcento: '#8CC3E1',
} as const

export enum TextRole {
  DISPLAY = 'display', TITLE_XL = 'title_xl', TITLE = 'title', HEADING = 'heading',
  BODY_LG = 'body_lg', BODY = 'body', LABEL = 'label',
}
export enum TextTone { DEFAULT = 'default', SOFT = 'soft', SUCCESS = 'success', DANGER = 'danger', ON_BRAND = 'on_brand', ON_CAMERA = 'on_camera' }
export interface TypeStyle { fontSize: number; lineHeight: number; fontWeight: '400' | '600' | '700' }
export const JORNADA_TYPE: Record<TextRole, TypeStyle>
// DISPLAY 48/52/700 · TITLE_XL 28/32/700 · TITLE 24/30/700 · HEADING 20/26/700
// BODY_LG 20/26/400 · BODY 18/24/400 · LABEL 18/24/600
export const TONE_COLOR: Record<TextTone, string>
// DEFAULT tinta · SOFT tintaSuave · SUCCESS exito · DANGER peligro · ON_BRAND sobreMarca · ON_CAMERA camaraTinta
export const JORNADA_SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const
export const SCREEN_GUTTER = 16
export const JORNADA_RADIUS = { control: 12, sheet: 20 } as const
export const JORNADA_BORDER = { control: 2, focus: 3 } as const
export const MAX_FONT_SCALE = 1.4
/** The web's SCREEN_SETTLE_MS (web/app/features/reports/recording.ts), copied: src/ui cannot import ~/. */
export const PRESS_SETTLE_MS = 1000

// src/ui/JText.tsx
export interface JTextProps {
  role: TextRole
  tone?: TextTone
  children: React.ReactNode
  numberOfLines?: number
  accessibilityRole?: AccessibilityRole
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive'
}
export function JText(props: JTextProps): React.JSX.Element   // allowFontScaling, maxFontSizeMultiplier = MAX_FONT_SCALE

// src/ui/BigActionButton.tsx
export enum ButtonVariant { FILLED = 'filled', OUTLINE = 'outline', DANGER = 'danger', QUIET = 'quiet' }
export enum ButtonSize { L = 'l', XL = 'xl', DOOR = 'door' }
export const BUTTON_HEIGHT: Record<ButtonSize, number>   // L 56 · XL 64 · DOOR 80
export interface BigActionButtonProps {
  label: string
  sublabel?: string
  /** A Feather glyph name (react-native-vector-icons). */
  icon?: string
  variant: ButtonVariant
  size: ButtonSize
  busy?: boolean
  disabled?: boolean
  onPress: () => void
  accessibilityHint?: string
}
export function BigActionButton(props: BigActionButtonProps): React.JSX.Element
```

Reglas: borde de 2 dp `tinta` en `OUTLINE`; `FILLED` en `marca` con texto `sobreMarca`; `DANGER` borde y texto
`peligro`; deshabilitado al 40 % de opacidad; foco con anillo `foco` de 3 dp; un segundo toque dentro de
`PRESS_SETTLE_MS` no hace nada; `busy` muestra el indicador y no acepta toques.

**Pruebas**

- `tokens.test.ts` (calcula el contraste WCAG dentro de la prueba; no se exporta una utilidad sin consumidor):
  - `every text tone reaches 7:1 on the background it is used on` (pares: cada tono sobre `fondo`, `tinta` y
    `tintaSuave` sobre `fondoSuave`, `aviso`, `exitoFondo`, `peligroFondo`; `sobreMarca` sobre `marca` y
    `grabando`; `marca` sobre `acento`; `camaraTinta` y `camaraAcento` sobre `camaraFondo`);
  - `every type role is at least 18 sp`;
  - `every button height is at least 56 dp`;
  - `PRESS_SETTLE_MS matches the web's SCREEN_SETTLE_MS` (lee `web/app/features/reports/recording.ts`, como
    `constants-parity`).
- `big-action-button.test.tsx`:
  - `a second press within the settle time does nothing`;
  - `busy shows a spinner and refuses presses`;
  - `disabled refuses presses and says so to screen readers`;
  - `label, sublabel and hint reach the accessibility label`.

**Pasos**

- [ ] Escribir las pruebas y correrlas: fallan.
- [ ] Crear `tokens.ts`, `JText.tsx` y `BigActionButton.tsx` (íconos con `react-native-vector-icons/Feather`,
  ya instalado).
- [ ] Pasar `FacialGate` a `JText` y `BigActionButton`. Su prueba de T1.7 sigue verde.
- [ ] Actualizar `module-boundaries.test.ts` con la sección 2.2. Verde.
- [ ] `npm run lint`, `npm run typecheck`, `npm test -- --runInBand`: verde.
- [ ] Commit: `feat(ui): sistema Jornada — tokens de alto contraste y botones grandes con guarda de doble toque`

## T1.7b — Puente de lectura de la asistencia (nueva)

**Archivos**

- Crear: `src/day/types.ts`, `src/facial/bridge.ts`, `__tests__/facial/bridge.test.ts`
- Modificar: `__tests__/repo/module-boundaries.test.ts` (el puente es la única puerta de lectura)

**Interfaces**

```ts
// src/day/types.ts
export enum MarkKind { ENTRADA = 'entrada', SALIDA = 'salida' }
/** A mark as the rest of the app sees it: no place, no photo, no cédula, no coordinates. */
export interface DayMark {
  kind: MarkKind
  /** Bogotá wall time, `YYYY-MM-DDTHH:MM:SS-05:00`, from registros_asistencia.fecha + hora. */
  at: string
  sent: boolean
}

// src/facial/bridge.ts
export interface AttendanceProfile { personaId: number; name: string }
export interface AttendanceSnapshot {
  profiles: readonly AttendanceProfile[]
  /** The attendance module's current user (SessionService.getCurrentUser). */
  currentPersonaId: number | null
  /** Unsent marks of every profile on this phone: publishing sends them all. */
  waiting: number
}
export interface AttendanceSendResult { published: number; attempted: number; failed: boolean }
export interface AttendanceBridge {
  /** null when zentrack.db does not open or does not answer in time: the caller shows no attendance and goes on. */
  snapshot(): Promise<AttendanceSnapshot | null>
  /** From `fromDate` to `toDate` (YYYY-MM-DD, Bogotá), oldest first. Empty on any failure. */
  marks(personaId: number, fromDate: string, toDate: string): Promise<readonly DayMark[]>
  /** The very publish of «Sincronizar» (single flight). Does nothing in demo mode. */
  sendPending(): Promise<AttendanceSendResult>
}
export const ATTENDANCE_BRIDGE_TIMEOUT_MS = 1_500
export function createAttendanceBridge(): AttendanceBridge
```

Reglas:

- Solo llama a `databaseService.initialize()`, `getRegistros`, `getPersonaById`, a `getRegisteredIds` y
  `getCurrentUser` de `SessionService`, y a `publishPendingRegistros`. **Nunca** a `mlService` ni a
  `locationService`. **No agrega métodos** a ningún servicio de la asistencia.
- `waiting` se cuenta con `getRegistros({})` filtrando `!enviado` (sin consultas nuevas).
- `name` es `persona.nombre`. La cédula, el rol, las plantillas y el consentimiento no salen del módulo.
- Todo va en una carrera con `ATTENDANCE_BRIDGE_TIMEOUT_MS`; una excepción o un plazo vencido dan `null`
  (o lista vacía) y un `console.warn` con el ámbito `attendance-bridge`, sin datos de la persona.
- `sendPending` con `isDemoMode()` devuelve `{ published: 0, attempted: 0, failed: false }`.

**Pruebas** (`bridge.test.ts`, con los servicios simulados)

- `never loads the face models nor touches location`.
- `returns null when the attendance database does not open, without throwing`.
- `a slow database answers null at the deadline`.
- `marks carry kind, Bogotá time and sent, and nothing else` (las claves son exactamente `kind`, `at`, `sent`).
- `profiles carry id and name only, never the cédula`.
- `waiting counts the unsent marks of every profile`.
- `sendPending uses the same single-flight publish and does nothing in demo mode`.

**Pasos**

- [ ] Escribir las pruebas y correrlas: fallan.
- [ ] Crear `src/day/types.ts` y `src/facial/bridge.ts`.
- [ ] Actualizar `module-boundaries.test.ts`: el cascarón deja de importar `getRegisteredIds` y usa
  `bridge.snapshot()`.
- [ ] Verde, typecheck y lint.
- [ ] **Apéndice A, A1–A4** en un Android (el puente abre la base antes que la compuerta; nada debe cambiar).
- [ ] Commit: `feat(facial): puente de solo lectura — marcaciones sin lugar, foto ni cédula para el día unificado`

## T1.8 — Klima Onsite como app (enmienda)

**Archivos**

- Ya no se crean: `src/shell/theme.ts`, `__tests__/shell/theme.test.ts` (los reemplaza T1.7a).
- Crear además: `src/shell/strip.ts`, `src/shell/ShellStrip.tsx`, `__tests__/shell/strip.test.ts`,
  `__tests__/repo/no-paper.test.ts`.
- Modificar además: `package.json` y `package-lock.json` (`npm uninstall react-native-paper --legacy-peer-deps`).

**Interfaces** (reemplazan las de `entry.ts`, `texts.ts`, `types.ts` y `theme.ts` del plan)

```ts
// src/shell/types.ts
export enum ShellRoute { INICIO = 'Inicio', ASISTENCIA = 'Asistencia', ENTRAR = 'Entrar', KLIMA = 'Klima' }
/** Who opened the attendance module, and so whether a finished mark links and returns (T2.16). */
export enum AttendanceOrigin { ENTRY = 'entry', MINE = 'mine', OTHER = 'other' }
export type ShellStackParams = {
  [ShellRoute.INICIO]: undefined
  [ShellRoute.ASISTENCIA]: (NavigatorScreenParams<RootStackParams> & { origin: AttendanceOrigin }) | undefined
  [ShellRoute.ENTRAR]: { email?: string; next?: OnsiteScreen } | undefined
  [ShellRoute.KLIMA]: NavigatorScreenParams<OnsiteStackParams> | undefined
}

// src/shell/entry.ts — reemplaza EntryDoor/entryDoors
/** Where the app opens. A phone with face profiles and no account opens straight on attendance, as 1.3.3 did. */
export function firstRoute(state: { session: SessionStatus; hasFacialProfiles: boolean }): ShellRoute
// SIGNED_IN | EXPIRED → KLIMA; hasFacialProfiles → ASISTENCIA (origin ENTRY); otherwise → INICIO

// src/shell/texts.ts — PROPUESTOS
export const ENTRY_TEXTS = {
  title: 'Klima Onsite',
  tagline: 'Asistencia y reportes de obra, con o sin señal.',
  attendanceTitle: 'MARCAR ASISTENCIA',
  attendanceSubtitle: 'Con tu cara, sin cuenta',
  accountTitle: 'ENTRAR CON MI CUENTA',
  accountSubtitle: 'Residentes y oficina',
  maker: 'Una app de Solé',
} as const
export const STRIP_TEXTS = {
  signIn: '¿Residente u oficina? Entra con tu cuenta',
  backToHoy: 'Volver a Hoy',
  backToBoard: 'Volver al tablero',
} as const

// src/shell/strip.ts
export enum ShellStripKind { SIGN_IN = 'sign_in', BACK_TO_KLIMA = 'back_to_klima' }
export interface ShellStrip { kind: ShellStripKind; label: string }
/** The 56 dp strip under the attendance stack. Only on its Login and Dashboard; never over a camera. */
export function shellStripFor(state: {
  facialRoute: keyof RootStackParams | null
  session: SessionStatus
  home: OnsiteScreen | null
}): ShellStrip | null
// sin sesión: Login → SIGN_IN; con sesión: Login | Dashboard → BACK_TO_KLIMA (backToBoard si home es TABLERO); otro caso → null

// src/shell/ShellStrip.tsx
export function ShellStripBar(props: { strip: ShellStrip; onPress: () => void }): React.JSX.Element
```

**Navegación.** La ruta inicial es `firstRoute(...)`; `hasFacialProfiles` sale de `bridge.snapshot()` (T1.7b),
con `false` si devuelve `null`. `Asistencia` renderiza
`<FacialGate onLeave? leaveLabel? reassureReports?><FacialNavigator/></FacialGate>` y, debajo, la franja; la
ruta activa de la pila anidada se lee del estado del navegador raíz (`navigation.addListener('state', …)`),
sin tocar pantallas de asistencia. Inicio usa `BigActionButton` con `ButtonSize.DOOR`.

**Pruebas** (reemplazan las de `entry.test.ts` y `theme.test.ts`; las de `root-navigator.test.tsx` se amplían)

- `entry.test.ts`:
  - `a phone with face profiles and no session opens on attendance, as 1.3.3 did`;
  - `an empty phone opens on Inicio with MARCAR ASISTENCIA first`;
  - `any session, even an expired one, opens on Klima`;
  - `a bridge that cannot read counts as no profiles`.
- `strip.test.ts`:
  - `without a session the attendance Login offers to sign in`;
  - `with a session Login and Dashboard offer the way back, to the board for the office`;
  - `no strip over the cameras, the consent or the result`.
- `root-navigator.test.tsx`: se agregan `the strip opens Entrar` y `the way back returns to Klima without
  touching the attendance stack`.
- `no-paper.test.ts`: `react-native-paper is neither a dependency nor imported`.

**Pasos** — reemplazan el segundo y el cuarto:

- [ ] Implementar con los tokens y piezas de T1.7a. Desinstalar `react-native-paper`; comprobar que el
  `postinstall` sigue parcheando.
- [ ] En el teléfono: teléfono vacío → Inicio; con perfil de 1.3.3 → la asistencia directo con la franja;
  franja → Entrar; atrás (Android) desde Entrar → la asistencia.

**Commit:** `feat(shell): Klima Onsite como app — primera pantalla por estado, franja del cascarón y tokens Jornada`

## T1.9 — Entrar, menú, «reporta en la web» y actualizar (enmienda)

**Archivos**

- Ya no se crea: `src/onsite/home/UpdateScreen.tsx`.
- Crear además: `src/onsite/home/UpdateSheet.tsx`, `src/ui/Sheet.tsx`, `src/ui/MenuRow.tsx`, `src/ui/StatusBand.tsx`.

**Interfaces**

```ts
// src/onsite/menu/menu.ts — reemplaza MenuItem/menuItems del plan
export enum MenuDestination { NATIVE = 'native', WEB = 'web', ATTENDANCE = 'attendance', ACTION = 'action' }
export enum MenuEntry {
  MY_ATTENDANCE = 'my_attendance', OTHER_ATTENDANCE = 'other_attendance', HISTORY = 'history',
  NOTICES = 'notices', WRITE_INSTEAD = 'write_instead', REMINDERS = 'reminders', RANKING = 'ranking',
  OUTBOX = 'outbox', BOARD = 'board', SEND_NOTICES = 'send_notices', SIGN_OUT = 'sign_out',
}
export interface MenuItem {
  entry: MenuEntry
  title: string
  detail: string | null
  destination: MenuDestination
  screen: OnsiteScreen | null
}
/** In this order, only what the role opens; attendance rows only when the attendance module answers. */
export function menuItems(input: {
  user: User
  nativeScreens: ReadonlySet<OnsiteScreen>
  attendance: { profiles: number; ownerName: string | null } | null
}): MenuItem[]
// F1: MY_ATTENDANCE, OTHER_ATTENDANCE (profiles ≥ 1), NOTICES, RANKING, BOARD / SEND_NOTICES por rol, SIGN_OUT.
// HISTORY, WRITE_INSTEAD y OUTBOX llegan en la F2; REMINDERS en la F3.

// src/onsite/version.ts — se agrega
/** The update sheet shows at most once per Bogotá day. */
export function updateSheetDue(state: { outdated: boolean; lastShownDay: string | null; today: string }): boolean

// src/ui/Sheet.tsx
export function Sheet(props: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }): React.JSX.Element
// src/ui/MenuRow.tsx
export enum MenuRowRole { BUTTON = 'button', SWITCH = 'switch' }
export interface MenuRowProps {
  icon: string; label: string; detail?: string; trailing?: string; badge?: number; checked?: boolean
  role: MenuRowRole; action?: { label: string; onPress: () => void }; onPress: () => void; disabled?: boolean
}
export function MenuRow(props: MenuRowProps): React.JSX.Element
// src/ui/StatusBand.tsx
export enum BandTone { NEUTRAL = 'neutral', WARNING = 'warning' }
export interface BandAction { label: string; onPress: () => void; disabled?: boolean }
export function StatusBand(props: { text: string; tone: BandTone; actions: readonly BandAction[] }): React.JSX.Element
```

**Textos** — se agregan (propuestos, `src/onsite/home/texts.ts` y `src/onsite/menu/texts.ts`): «Mi asistencia»,
«Perfil: {nombre}», «Inscribe tu cara para marcar», «Cambiar», «Asistencia de otra persona», «Con su cara, en
este teléfono», «Mostrar», «Ocultar», «Ahora no», «Hay una versión nueva de Klima Onsite.», «Actualizar». Se
copian exactos y entran a `texts-parity`: «Avisos de la oficina», «Ranking de la semana», «Tablero», «Enviar
avisos», «Cerrar sesión» (`web/app/features/reports/components/FieldMenu.vue:203,242,261,270,274`).
`UseWebScreen` agrega el botón «MARCAR ASISTENCIA» (`ENTRY_TEXTS.attendanceTitle`) que abre la asistencia con
`origin: MINE`.

**Pruebas** — reemplazan las de `menu.test.ts` y amplían `version.test.ts`:

- `a resident sees Mi asistencia, Avisos de la oficina, Ranking de la semana and Cerrar sesión`.
- `with no face profile Mi asistencia says «Inscribe tu cara para marcar»`.
- `Asistencia de otra persona appears only with a profile on the phone`.
- `when attendance cannot be read the menu has no attendance rows`.
- `an item not native yet opens the web at its own path` (queda) y `nothing the role cannot open appears` (queda).
- `an outdated app opens on its home and shows the update band` (reemplaza la de T1.6).
- `the update sheet shows at most once a day`.
- `the web fallback offers MARCAR ASISTENCIA`.

**Pasos** — se agrega:

- [ ] En el teléfono con `NUXT_NATIVE_MIN_VERSION` por encima: «Hoy» o `UsaLaWeb` abren igual; franja y hoja
  una vez.

## T1.11 — Versión 1.4.0 (enmienda)

**Pasos** — en «Apéndice A completo» se incluye **A11** (sección 10 de este archivo).

---

# Fase 2

## T2.5 — Corrida y disparadores (enmienda)

**Archivos** — crear además `src/onsite/outbox/attendance-sender.ts` y `__tests__/onsite/outbox/attendance-sender.test.ts`.

**Interfaces**

```ts
// src/onsite/outbox/attendance-sender.ts
/** Publishes the attendance queue on Klima's triggers. Its own coalescing runner: never shares the report lease. */
export function createAttendanceSender(deps: {
  bridge: AttendanceBridge
  isConnected: () => Promise<boolean | null>
}): () => Promise<AttendanceSendResult | null>
```

- Se dispara con los mismos eventos que la bandeja (arranque con sesión, `AppState` activa, NetInfo
  conectado, «Enviar ahora»), **solo con sesión**. Sin sesión, la asistencia publica como hoy, desde su
  Dashboard.
- Corre en paralelo a la bandeja de reportes, nunca antes ni en su lugar. Un error se registra con
  `logger.error('attendance-sender', …)` y no se reintenta hasta el próximo disparador.

**Pruebas**

- `the report runner never waits for the attendance sender`.
- `two triggers make one attendance publish`.
- `without signal the attendance sender does nothing`.
- `an attendance failure never stops the report queue`.
- `signed out, nothing is published from Klima's triggers`.

## T2.10 — Pantalla del reporte → «Hoy» (enmienda)

> **Nota que se arrastra (T1.8, ronda 1):** `hasProject` es desconocido en la Fase 1 (el cascarón lo pasa en
> `false`): un líder regional o un administrador que sí tiene proyecto aterriza en el menú. T2 debe traer el
> proyecto del perfil y pasarlo a `homeScreen` y a `decideEntry`.

**Archivos**

- `src/onsite/report/ReportScreen.tsx` pasa a `src/onsite/home/HoyScreen.tsx`; las piezas siguen en
  `src/onsite/report/` (`RecordButton`, `PhotoButton`, `PointsList`, `SendButton`) más `ProjectHeader.tsx`,
  `StatusLine` (en `src/ui/StatusLine.tsx`) y `src/onsite/home/DayRoom.tsx`.
- Crear además: `src/onsite/home/layout.ts`, `src/onsite/home/hoy-band.ts`, `__tests__/onsite/home/layout.test.ts`,
  `__tests__/onsite/home/hoy-band.test.ts`.

**Interfaces**

```ts
// src/onsite/home/layout.ts
export const AUDIO_MIN_DP = 144
export const AUDIO_MAX_DP = 208
/** AUDIO takes what is left: clamp(144, usable − fixed, 208). The room scrolls inside before AUDIO shrinks below 144. */
export function audioDiameter(input: { usableHeight: number; fixedHeights: number }): number

// src/onsite/home/hoy-band.ts
export enum NativeBand { UPDATE = 'update' }
export type HoyBandKind = ScreenBand | NativeBand
/** The web's screenBand, then stuck marks join STUCK, then UPDATE last. One band at a time. */
export function hoyBand(input: Parameters<typeof screenBand>[0] & { marksStuck: boolean; outdated: boolean }): HoyBandKind | null
/** «1 reporte por enviar.» (stuckLine, verbatim) · «1 marcación por enviar.» · «2 reportes y 1 marcación por enviar.» */
export function pendingLine(reports: number, marks: number): string

// src/onsite/report/RecordButton.tsx — props
export enum RecordPhase { IDLE = 'idle', STARTING = 'starting', RECORDING = 'recording', STOPPING = 'stopping' }
export interface RecordButtonProps {
  phase: RecordPhase; filled: boolean; hint: string; clock: string; level: number
  disabled: boolean; diameter: number; onPress: () => void
}
```

- `filled` = `primary !== PrimaryAction.SEND && nextAction ∉ { MARK_ENTRADA, MARK_SALIDA, NONE }` (la parte de
  `nextAction` la trae T2.16; hasta entonces, la regla de la web).
- El cuarto del día (`DayRoom`) reserva su alto y se desplaza por dentro; AUDIO, FOTO y ENVIAR quedan fijos.

**Pruebas** — se agregan:

- `AUDIO is 208 on a tall phone, 144 at the floor and never below`.
- `on 360×640 with a band, a terrain and text at 1.4, FOTO and ENVIAR stay on screen`.
- `stuck marks join the stuck band and its line names both`.
- `the update band only shows when nothing else does`.
- En `texts-parity`: «Reportes de este teléfono», «Enviar ahora», «Ver» (`ReportScreen.vue:539-582`).

## T2.11 — Lo de hoy, la racha y la obra (enmienda)

- `TodayList` pasa a `src/onsite/day/DayTimeline.tsx` (T2.16 lo llena con marcaciones). Sin asistencia, su
  título y sus renglones son exactamente los de la web: «Reportes de hoy», «{hora} · {momento}», «recién
  enviado», «enviando…» (`web/app/features/reports/components/TodayList.vue:102-130`).
- `ProjectGateScreen` muestra la línea del terreno de cada opción (`siteMatesLine`,
  `klima:app/features/assignments/site.ts:33-36`) cuando la instantánea de `web/` la traiga.
- **Prueba nueva:** `without attendance the day list is the web's, word for word`.

## T2.12 — Uso y `outbox_health` (enmienda)

**`web/` (aditivo, sin reabrir T1.2):**

- La misma migración `<ts>_outbox_health.sql` amplía el `check` de `usage_events.name` con **cuatro**
  nombres: `outbox_health`, `attendance_opened`, `attendance_marked`, `day_summary`. Bloque **78** de
  `access.sql`: «the four native events are accepted and an unknown name is still refused».
- `web/app/features/usage/events.ts`:

  ```ts
  UsageEvent.ATTENDANCE_OPENED = 'attendance_opened'
  UsageEvent.ATTENDANCE_MARKED = 'attendance_marked'
  UsageEvent.DAY_SUMMARY = 'day_summary'
  // props
  [UsageEvent.OUTBOX_HEALTH]: z.strictObject({
    waiting: Count, rejected: Count, blocked: Count, oldestWaitingHours: Count, orphanFiles: Count,
    marksWaiting: Count, oldestMarkHours: Count,
  }),
  [UsageEvent.ATTENDANCE_OPENED]: z.strictObject({ from: z.enum(AttendanceDoor), kind: z.enum(MarkKindName).nullable() }),
  [UsageEvent.ATTENDANCE_MARKED]: z.strictObject({ kind: z.enum(MarkKindName), secondsFromDoor: Elapsed(SECOND_MS) }),
  [UsageEvent.DAY_SUMMARY]: z.strictObject({ date: IsoDate, markedIn: z.boolean(), markedOut: z.boolean(), moments: z.number().int().min(0).max(3) }),
  ```

  `AttendanceDoor` (`hoy`, `menu`, `web_fallback`) y `MarkKindName` (`entrada`, `salida`) se declaran en
  `web/app/features/usage/types.ts`. Ningún evento lleva hora de marcación, lugar, foto, cédula ni id de
  persona de asistencia.
- `web/app/features/auth/types.ts`: `NativeClientConfig.attendanceMetrics: boolean`;
  `web/server/utils/native-client.ts`: `attendanceMetrics = runtimeConfig.nativeAttendanceMetrics === true`;
  `web/nuxt.config.ts`: `nativeAttendanceMetrics: false`; `web/.env.example`: `NUXT_NATIVE_ATTENDANCE_METRICS=`.
  **Se enciende solo cuando jurídica lo apruebe** (UX §9).
- Pruebas web: `native.test.ts` → `attendanceMetrics is off unless switched on`; `events.test.ts` → `a day
  summary refuses a time of day`.

**Nativo:**

- `src/onsite/usage/attendance-metrics.ts`:

  ```ts
  /** The summary of `date` goes once, at the first opening of a later day. */
  export function daySummaryDue(state: { lastSentDate: string | null; today: string; date: string }): boolean
  export function daySummaryOf(input: { date: string; marks: readonly DayMark[]; reports: readonly TodayReport[] }): {
    date: string; markedIn: boolean; markedOut: boolean; moments: number
  }
  ```

- Pruebas: `attendance events are not sent while the server flag is off`, `a day summary is sent once, the
  next day`, `outbox_health counts marks waiting without naming anyone`.

## T2.14 — «Reportes de este teléfono» (enmienda)

- La hoja agrega, al final, `PendingSection` (`marksWaiting`, `lastFailed`, «Enviar ahora») con los textos de
  UX §4.13. Nunca muestra nombres ni cédulas de las marcaciones.
- Prueba nueva: `the marks section shows a count and sends through the bridge`.

## T2.15 — Piloto (enmienda)

**Salida del piloto** — se agrega:

- Apéndice B **B21–B24** completos en un Android de gama baja y en un iPhone.
- Apéndice A completo **con A11**.
- Con la bandera de métricas encendida para el piloto (si jurídica ya aprobó), la mediana de
  `attendance_marked.secondsFromDoor` queda anotada en `docs/klima-onsite/spike-f2.md`; si no, se anota la
  sesión de campo de **B25**.

## T2.16 — Un día en «Hoy»: entrada y salida con los reportes (nueva)

> **Pendiente trasladado (T1.8, ronda 1):** «Cambiar» en «Mi asistencia» (quién marca en este teléfono) se difiere
> a esta tarea; hoy el menú solo muestra «Perfil: {nombre}».

**Archivos**

- Crear:
  - `src/day/shift.ts`;
  - `src/onsite/day/attendance-link.ts`, `next-action.ts`, `timeline.ts`, `attendance-return.ts`,
    `useAttendanceDay.ts`, `texts.ts`;
  - `src/onsite/day/ArrivalCard.tsx`, `src/onsite/day/MarkLine.tsx`, `src/ui/ShiftLine.tsx`;
  - si T2.11 no lo creó: `src/onsite/outbox/kv.ts` (`OnsiteKv` sobre `onsite_kv`);
  - las pruebas `__tests__/day/shift.test.ts`, `__tests__/onsite/day/{attendance-link,next-action,timeline,attendance-return}.test.ts`,
    `__tests__/onsite/home/hoy.test.tsx`.
- Modificar: `src/onsite/day/DayTimeline.tsx` (T2.11), `src/onsite/home/HoyScreen.tsx`, `src/onsite/home/DayRoom.tsx`,
  `src/shell/RootNavigator.tsx` (regla de vuelta), `src/onsite/menu/menu.ts` (detalle de «Mi asistencia»).

**Interfaces**

```ts
// src/day/shift.ts — UX §3.7
/** Ley 2101 de 2021: 42 h a week from 2026-07-15, over the 6 working days Klima already uses, plus 1 h of lunch. */
export const REFERENCE_SHIFT_MINUTES = 480
/** Beyond this the exit was surely missed, or the clock is wrong: no estimate. */
export const MAX_PLAUSIBLE_SHIFT_MINUTES = 960
export enum ShiftEstimateKind { NONE = 'none', RUNNING = 'running', CLOSED = 'closed' }
export interface ShiftEstimate {
  kind: ShiftEstimateKind
  minutes: number
  extraMinutes: number
  /** false on Sunday and below the reference. */
  showExtra: boolean
}
export function estimateShift(input: { marks: readonly DayMark[]; now: Date; isSunday: boolean }): ShiftEstimate
/** «45 min» · «8 h» · «9 h 12 min». */
export function formatDuration(minutes: number): string
/** «Llevas … desde tu entrada.» / «Tu jornada de hoy: ….» and, with showExtra, «Tiempo extra estimado: …. Lo aprueba tu líder.» */
export function shiftLines(estimate: ShiftEstimate): readonly string[]

// src/ui/ShiftLine.tsx
export function ShiftLine(props: { estimate: ShiftEstimate }): React.JSX.Element | null

// src/onsite/day/attendance-link.ts
export interface AttendanceLinkStore {
  read(userId: string): number | null
  write(userId: string, personaId: number): void
}
/** `attendance_link:<userId>` in onsite_kv. Never sent anywhere. */
export function createAttendanceLinkStore(kv: OnsiteKv): AttendanceLinkStore
/** The linked profile if it still exists; else the only profile on the phone; else nobody. */
export function attendanceOwner(input: { linked: number | null; profiles: readonly AttendanceProfile[] }): AttendanceProfile | null

// src/onsite/day/next-action.ts — UX §3.2
export enum NextAction { MARK_ENTRADA = 'mark_entrada', REPORT = 'report', MARK_SALIDA = 'mark_salida', NONE = 'none' }
export function nextAction(state: {
  attendance: boolean
  marks: readonly DayMark[]
  captureInProgress: boolean
  reportsToday: readonly TodayReport[]
  now: Date
}): NextAction

// src/onsite/day/timeline.ts
export enum DayStepKind { MARK = 'mark', REPORT = 'report', UPCOMING_MOMENT = 'upcoming_moment', PENDING_EXIT = 'pending_exit', MISSING_ENTRY = 'missing_entry' }
export enum DayStepState { DONE = 'done', WAITING = 'waiting', SENDING = 'sending', NEXT = 'next', LATER = 'later' }
export interface DayStep {
  key: string
  kind: DayStepKind
  state: DayStepState
  label: string
  markKind: MarkKind | null
  moment: ReportMoment | null
}
export function dayTimeline(input: {
  marks: readonly DayMark[]
  reports: readonly TodayReport[]
  sentId: string | null
  syncing: boolean
  attendance: boolean
  next: NextAction
  now: Date
}): DayStep[]
export enum DayRoomContent { ARRIVAL = 'arrival', POINTS = 'points', DAY = 'day' }
export function dayRoomContent(state: { next: NextAction; listingToday: boolean; captureInProgress: boolean }): DayRoomContent

// src/onsite/day/attendance-return.ts
export const RETURN_AFTER_RESULT_MS = 2_000
/** Where «MARCAR» opens the attendance stack, with the params its screens take today. */
export function attendanceEntry(state: { owner: AttendanceProfile | null; profiles: number }): NavigatorScreenParams<RootStackParams>
// owner → { screen: 'Onboarding', params: { mode: 'verify', personaId }, initial: false }
// sin owner y ≥ 2 perfiles → { screen: 'SwitchAccount', initial: false } ; 0 perfiles → { screen: 'Login' }
/** A mark of my own that was saved sends me back to Hoy; another person's or a failed save never does. */
export function shouldReturnToHoy(state: { origin: AttendanceOrigin; facialRoute: keyof RootStackParams | null; markedSinceOpen: boolean }): boolean
// MINE && markedSinceOpen && (facialRoute === 'ResultadoReconocimiento' || facialRoute === 'Dashboard')

// src/onsite/day/useAttendanceDay.ts
export interface AttendanceDay {
  available: boolean
  owner: AttendanceProfile | null
  profiles: number
  marksToday: readonly DayMark[]
  waiting: number
  open(origin: AttendanceOrigin): void
  sendNow(): Promise<void>
}
export function useAttendanceDay(): AttendanceDay
```

**Reglas**

- `markedSinceOpen` se sabe pidiendo `bridge.marks(owner)` al cambiar de ruta en la pila anidada y comparando
  con lo que había al abrir. Al volver: `write(userId, currentPersonaId)` (el enlace), `Vibration.vibrate(60)` y
  `navigate(KLIMA, { screen: HOY })`, 2 s después de que aparece `ResultadoReconocimiento` o al llegar a
  `Dashboard`, lo que pase primero.
- `origin: OTHER` nunca enlaza ni vuelve; `ENTRY` tampoco.
- **Reemplaza la regla provisional de TN.2 (identidad, ronda 1).** Hasta este enlace, Jornada y «Mi registro»
  muestran las horas del perfil actual de la asistencia, que puede no ser la persona con sesión («Asistencia de otra
  persona» lo cambia): siempre con su nombre («Jornada de Juan Pérez»), y la tarjeta «Mi registro» da su número solo
  si el teléfono tiene un único perfil. Con el enlace, las horas son las del perfil enlazado a la cuenta y esa regla
  se quita (con sus pruebas: `home-cards-jornada.test.tsx`, `jornada-lines.test.ts`).
- `useAttendanceDay` relee al enfocar «Hoy» y cada minuto con la pantalla a la vista; si el puente devuelve
  `null`, `available = false` y «Hoy» es exactamente el de la web (UX R14–R15).
- Domingo se calcula con la hora de Bogotá (`APP_TIME_ZONE`).

**Pruebas**

- `shift.test.ts`: `before eight hours only the time since entry`; `from eight hours the estimated extra and
  who approves it`; `with an exit, the day's total`; `no extra on Sunday`; `nothing when negative, beyond
  sixteen hours or without an entry`; `durations read 45 min, 8 h and 9 h 12 min`.
- `next-action.test.ts`: `a capture under way always wins`; `no entry and nothing sent: mark the entry`;
  `entry marked: report the moment`; `afternoon sent and no exit: mark the exit`; `without attendance the web's
  order stands`; `a report sent before the entry never asks for the entry again`.
- `timeline.test.ts`: `marks and reports in one day, oldest first`; `a mark waiting to go shows the cloud`;
  `the next moment reads «Ahora: reporte del mediodía»`; `the exit button only after the afternoon report`;
  `a missing entry is a quiet row, never the next action`.
- `attendance-link.test.ts`: `the only profile is the candidate`; `a link to a deleted profile is ignored`;
  `with two profiles and no link, Hoy shows no attendance`.
- `attendance-return.test.ts`: `a saved mark of my own links that profile and returns to Hoy`; `another
  person's mark never links nor returns`; `a failed save never returns`; `MARCAR opens verify for the owner,
  the account list with several profiles and Login with none`.
- `hoy.test.tsx`: `attendance never blocks a report: AUDIO works before the entry`; `while a report is under
  way the room never shows attendance`; `the attendance module failing leaves Hoy as the web's`; `only one
  thing is filled at a time`.
- En `texts-parity`: «Reportes de hoy», «recién enviado», «enviando…», `REPORT_MOMENT_NAMES`.

**Pendiente de la revisión de T1.7b.**

- `currentPersonaId` del puente nunca es el respaldo de «es mío»: solo vale el enlace local, o el único
  perfil del teléfono. Sin enlace y con 0 o con 2 o más perfiles, no se llama a `marks`.

**Pasos**

- [ ] Escribir las pruebas y correrlas: fallan.
- [ ] Implementar `src/day/shift.ts` y las reglas puras; después `useAttendanceDay`, `ArrivalCard`,
  `MarkLine`, `ShiftLine` y el llenado de `DayTimeline`.
- [ ] Conectar en `HoyScreen`: `nextAction` decide el contenido del cuarto (`dayRoomContent`) y qué va
  relleno; la franja suma las marcaciones (T2.10).
- [ ] Regla de vuelta en `RootNavigator`.
- [ ] Verde, typecheck y lint.
- [ ] En el teléfono, con un perfil inscrito en la 1.3.3 y una cuenta residente: **A11** y **B21–B24**.
- [ ] Commit: `feat(onsite): un día en Hoy — entrada y salida junto a los reportes, jornada estimada y vuelta sola`

## T2.17 — Historial unificado (nueva)

**Archivos**

- Crear: `src/onsite/history/history.ts`, `src/onsite/history/HistoryScreen.tsx`, `src/onsite/history/texts.ts`,
  `__tests__/onsite/history/history.test.ts`
- Modificar: `src/onsite/navigation/screens.ts` (`OnsiteScreen.HISTORIAL = 'Historial'`, permiso
  `projects:read`, sin página web), `src/onsite/navigation/OnsiteNavigator.tsx`, `src/onsite/menu/menu.ts`
  (`MenuEntry.HISTORY`)

**Interfaces**

```ts
// src/onsite/history/history.ts
export interface HistoryDay {
  date: string
  /** «Lunes 1 de diciembre». */
  title: string
  steps: readonly DayStep[]
  shift: ShiftEstimate
}
/** This phone's days, newest first: the owner's reports still in the outbox (14 days) and the linked profile's marks (a month). */
export function historyDays(input: {
  entries: readonly OutboxEntry[]
  ownerId: string
  projectId: string
  marks: readonly DayMark[]
  today: string
  now: Date
}): HistoryDay[]
```

- Los días hábiles sin reporte de un momento muestran «{Momento} · sin reporte»; el domingo, nada.
- No llama al servidor. Vacío: el texto de UX §4.7.
- `ONSITE_SCREEN_PERMISSIONS[HISTORIAL] = 'projects:read'`; la prueba de T1.6 que compara con las páginas
  web excluye `HISTORIAL` (no tiene página).

**Pruebas**

- `days come newest first, each in time order`.
- `reports of another owner never appear`.
- `it opens without signal from what the phone keeps`.
- `a working day without a report of a moment says so; Sunday says nothing`.
- `without a linked profile only reports are listed`.

**Pasos**

- [ ] Escribir las pruebas y correrlas: fallan.
- [ ] Implementar con `DayTimeline` en modo lectura (sin botones) y `ShiftLine`.
- [ ] Verde, typecheck y lint.
- [ ] Commit: `feat(onsite): historial del teléfono — marcaciones y reportes por día`

---

# Fase 3

## T3.3 — `web/`: FCM y reparto (enmienda: un canal por persona)

- `send-reminders.ts`: por cada persona reclamada, **si tiene al menos un token de `device_push_tokens`, se
  envía solo por FCM**; si no tiene ninguno, solo por Web Push. Si todos sus tokens resultan `GONE` en esa
  corrida, se envía por Web Push en la misma corrida. Un solo reclamo por persona, como hoy.
- `send-notice.ts`: la misma regla con `notice_device_push_targets` y `notice_push_targets`.
- Pruebas — reemplaza `a person with a phone and a browser is claimed once and reached on both`:
  - `a person with the native app is reminded only there`;
  - `a person with only the web keeps Web Push`;
  - `when every native token is gone, the same run falls back to Web Push`;
  - `a notice follows the same rule`.

## T3.4 — Token y oferta de recordatorios (enmienda)

- `ReminderOffer` vive dentro de `DayTimeline`, debajo de la racha (UX R7), con los textos exactos de
  `web/app/features/reports/components/ReminderOffer.vue:42-57`. «Recordarme el reporte» entra al menú
  (`MenuEntry.REMINDERS`) como interruptor (`MenuRowRole.SWITCH`) con `MOMENT_REMINDER_TIMES`.
- Prueba nueva: `the menu switch and the offer share one state`.

## T3.6 — Avisos de la oficina (enmienda)

- Pantalla según UX §4.8: tarjetas con `BigActionButton` «Entendido» (`ButtonSize.L`, contorno), reproductor
  de 56 dp, vacío «No tienes avisos sin leer.». El punto de avisos nuevos va en el ☰ de `ProjectHeader`.

---

# Fase 4

## T4.1 — Nombre e identidad (enmienda)

- Ícono: el sol y el panel de `web/public/icon.svg` sobre `#152644` (no `#0f172a`), sol `#FBBF24`, panel
  `#F8FAFC`; ícono adaptativo de Android (primer plano: sol y panel; fondo: `#152644`) y monocromo.
- Prueba nueva: `the adaptive icon background is the brand navy`.

## T4.3 — Revisión (enmienda)

- Notas para Apple y Google: un teléfono con perfiles abre en la asistencia; un residente entra con su
  cuenta; «Mi asistencia» en el menú; la cara nunca sale del teléfono; el estimado de tiempo extra no es un
  cálculo de pago.

## T4.7 — Piel Jornada en la asistencia, solo presentación (nueva, M)

**Archivos**

- Modificar (solo estilos y los textos de UX §8.3):
  - `src/facial/constants/theme.ts` (valores; **los nombres de las claves no cambian**);
  - `src/facial/screens/auth/{LoginScreen,OnboardingScreen,SwitchAccountScreen,EditarCuentaScreen}.tsx`;
  - `src/facial/screens/home/DashboardScreen.tsx`;
  - `src/facial/screens/proyectos/{ReconocimientoFacialScreen,RegistroComentarioScreen,ResultadoReconocimientoScreen}.tsx`;
  - `src/facial/screens/profile/ProfileScreen.tsx`;
  - `src/facial/components/{PermissionScreen,PrimaryButton,WeekStrip}.tsx`;
  - `__tests__/facial/theme.test.ts` (sus aserciones de color pasan a los valores Jornada; las de espaciado y
    radios no cambian).
- Crear: `__tests__/facial/fixtures/consent-v5.txt`, `__tests__/facial/consent-text.test.ts`,
  `__tests__/facial/skin-scope.test.ts`, `__tests__/facial/skin-readability.test.ts`,
  `__tests__/facial/dashboard-day.test.tsx`.

**Interfaces**

```ts
// src/facial/constants/theme.ts — mismas claves, valores de src/ui/tokens.ts
import { JORNADA_COLORS as J } from '../../ui/tokens';
export const Colors = {
  background: J.fondo, paper: J.fondo, primary: J.marca, primaryLight: J.fondoSuave,
  textPrimary: J.tinta, textSecondary: J.tintaSuave, textMuted: J.tintaSuave,
  success: J.exito, successLight: J.exitoFondo, warning: J.avisoTinta, warningLight: J.aviso,
  error: J.peligro, errorLight: J.peligroFondo, border: J.divisor, divider: J.divisor,
  brandNavy: J.marca, brandLime: J.acento, brandSky: J.camaraAcento, brandSkyLight: J.fondoSuave,
  brandNavyText: J.sobreMarca, brandGreen: J.exito, brandGreenLight: J.exitoFondo, brandDot: J.acento,
  redAlert: J.peligro, redAlertLight: J.peligroFondo, brandIndigo: J.marca, brandIndigoLight: J.fondoSuave,
  brandLimeBorder: J.exito,
};
```

- `DashboardScreen`: la semana lee las marcaciones reales también fuera del modo demo
  (`DashboardScreen.tsx:106-110` hoy pasa `[]` y pinta en rojo todos los días pasados); debajo de las
  tarjetas, `<ShiftLine estimate={estimateShift(...)} />` con las marcaciones de hoy de la persona; se quita la
  campana «Próximamente» (`:412`); el encabezado pasa a «Hola, {nombre}» + rol.
- `PrimaryButton` y los botones de las pantallas: 64 dp de alto los principales, 56 los demás.
- Consentimiento: texto 18/26 alineado a la izquierda (`textAlign: 'left'` en lugar de `'justify'`);
  **mismo contenido y mismo orden**.
- El botón de luz de pantalla muestra «Luz» además del ícono.

**Lo que esta tarea no puede tocar** (lo verifica `skin-scope.test.ts`): `src/facial/services/**`,
`navigation/**`, `types/**`, `utils/**`, `hooks/**`, `FacialGate.tsx`, `bridge.ts`, las 17 migraciones, los
parámetros de navegación, los manejadores `onPress` (salvo quitar la campana) y cualquier llamada a un servicio.

**Pruebas**

- `consent-text.test.ts`:
  - `the consent and re-consent paragraphs are byte-identical to v5` (extrae del código los textos de
    `consentStyles.body_text`, el título y los botones, y los compara con `fixtures/consent-v5.txt`, generado en
    el primer paso **desde el código antes de tocarlo**);
  - `CURRENT_POLICY_VERSION is still v5`.
- `skin-scope.test.ts`: `the skin changed only styles, the theme and the listed texts` → `git diff --name-only
  <SKIN_BASE>..HEAD -- src/facial` contra la lista de archivos de arriba, y ninguna línea del diff fuera de
  `StyleSheet.create`, del objeto `Colors` o de un literal de la tabla de UX §8.3. `SKIN_BASE` es el sha del
  commit anterior a la tarea, escrito en la prueba.
- `skin-readability.test.ts`: `every fontSize in the attendance screens and components is at least 18,
  except the camera's countdown label at 18 and up`; `every text color of the theme reaches 7:1 on white or on
  the camera black`.
- `dashboard-day.test.tsx`: `the week shows the person's real days`; `the shift line follows src/day/shift`;
  `there is no bell`.
- Las 11 suites de la asistencia siguen verdes (con `theme.test.ts` actualizado como se dijo).

**Pasos**

- [ ] Generar `fixtures/consent-v5.txt` desde el código actual y escribir las cuatro pruebas. Correrlas: fallan
  las de legibilidad y la del Dashboard.
- [ ] Cambiar `theme.ts`, después pantalla por pantalla los estilos y los textos de UX §8.3.
- [ ] Verde, typecheck y lint.
- [ ] **Apéndice A completo, con A10**, en un Android de 360 dp y en un iPhone, sobre una instalación anterior
  con datos.
- [ ] Commit: `style(facial): piel Jornada para la asistencia — mismo flujo, mismo consentimiento, texto legible al sol`

## T4.8 — Aviso único «Solé Face ID ahora es Klima Onsite» (nueva, S)

**Archivos**

- Crear: `src/shell/rename-notice.ts`, `src/shell/RenameNotice.tsx`, `__tests__/shell/rename-notice.test.ts`
- Modificar: `src/shell/RootNavigator.tsx`, `src/shell/texts.ts`

**Interfaces**

```ts
// src/shell/rename-notice.ts
export const RENAME_NOTICE_SEEN_KEY = 'klima-onsite:rename-notice-seen'
/** Once, to a phone that already had face profiles: those people knew the app by its old name. */
export function renameNoticeDue(state: { facialProfiles: number; seen: boolean }): boolean

// src/shell/texts.ts — PROPUESTOS
export const RENAME_TEXTS = {
  title: 'Solé Face ID ahora es Klima Onsite',
  body: 'Marcas igual que siempre: con tu cara.',
  data: 'Tus datos siguen en este teléfono.',
  ok: 'ENTENDIDO',
} as const
```

Una hoja (`Sheet`) sobre el `Login` de la asistencia; no toca la pila de asistencia.

**Pruebas**: `shown once to a phone with profiles`; `never to a phone without profiles`; `ENTENDIDO
remembers it even without signal`.

**Pasos**

- [ ] Prueba, implementación, verde. En el teléfono: actualizar desde 1.3.3 con perfil → la hoja una vez.
- [ ] Commit: `feat(shell): aviso único del nombre nuevo para quien ya marcaba con Solé Face ID`

---

# Fases 5 y 6 — Oficina

## T5.1 — Navegación de la oficina (enmienda)

- **Sin `PaperProvider`.** `src/onsite/office/OfficeTabs.tsx` sobre `@react-navigation/bottom-tabs` con
  componentes Jornada:

  ```ts
  export enum TabsLayout { BOTTOM = 'bottom', RAIL = 'rail' }
  export enum OfficeTab { TABLERO = 'tablero', AVISOS = 'avisos', SEMANA = 'semana', MAS = 'mas' }
  export function tabsLayoutFor(widthDp: number): TabsLayout   // ≥ 600 → RAIL
  export function officeTabs(user: User): readonly OfficeTab[] // solo lo que el rol abre
  ```

  «Más» lista Cronograma, Uso, Asignaciones (por permiso), «Mi asistencia», «Asistencia de otra persona» y
  «Cerrar sesión» con `MenuRow`.
- Se agrega `TextRole.OFFICE_DENSE` (16/22/400) a `src/ui/tokens.ts`, con su prueba `office tables never go
  below 16`.
- Pruebas: `a tablet shows the tabs on the left` (queda); `no screen imports react-native-paper` (queda
  desde T1.8); `the office never sees tabs it cannot open`.

## T5.2 — Tablero y día (enmienda)

- Necesita la instantánea de `web/` en `6f1689a` o después (`boardLabel`, terrenos). Teléfono: `BoardCard`
  por terreno; tableta: `BoardTable` y el día en un panel a la derecha (UX §4.15).
- **No se dibuja ninguna ranura de asistencia** hasta la F8: `BoardRow` no tiene ese dato.

## T5.3, T5.4 — Avisos (enmienda)

- Textos exactos de `web/app/features/notices/components/NoticeComposer.vue` y `NoticeList.vue`; en tableta,
  redactar y enviados lado a lado. El grabador de oficina reutiliza `RecordButton`.

## F6 — Cronograma, uso y asignaciones (enmienda)

- Las mismas piezas Jornada; tablas con `FlatList` y `getItemLayout`; Asignaciones con lista y detalle en
  tableta y pila de listas en teléfono. Uso separa `native-*` de la web y, si la bandera de métricas está
  encendida, agrega «Marcaciones desde Klima Onsite» por residente (conteo de `attendance_marked`).

---

# Fase 7

## T7.4 — Limpieza (enmienda)

- Al quitar `UsaLaWeb`, el botón «MARCAR ASISTENCIA» se va con ella; «Mi asistencia» del menú queda.

---

# F8 — Futura, no planificada

Queda escrita para que nadie la improvise. Cada parte exige lo que dice.

| Parte | Qué | Requiere | Se ve en |
| --- | --- | --- | --- |
| F8.1 | Lectura de marcaciones de Sunboarding a Supabase (`attendance_days`, `análisis` §7 (iii-a)) | Endpoint de lectura del dueño de Sunboarding; cruce `remote_id` ↔ `solarverso_id` verificado | — |
| F8.2 | Ranura de asistencia en Tablero y Día | F8.1 | «Asistencia: 14 entradas · 2 sin salida · 6 h 30 min extra (oficial)» (UX §4.15) |
| F8.3 | Horas oficiales en Historial | F8.1 y `NativeClientConfig.attendanceHours` | «Horas aprobadas: 9 h 30 min · oficial»; oculta el estimado de ese día |
| F8.4 | «Quién vino» como ayuda en el reporte | F8.1 | «14 marcaron entrada» bajo el renglón; la revisión no cambia |
| F8.5 | Marcar en un paso | Mediana de `attendance_marked.secondsFromDoor` > 45 s durante 4 semanas; levantar la Restricción 2 solo para el orden de pasos; Apéndice A completo | Lugar del día recordado, una sola cara desde «Hoy», reconsentimiento antes del escaneo |

---

# Apéndices

## Apéndice A — Regresión de la asistencia (se agregan)

- **A9** (se amplía): con sesión, ☰ → «Asistencia de otra persona» → marcar → «Listo» → franja «Volver a Hoy».
  El enlace de la residente no cambió.
- **A10 Piel (desde T4.7):**
  - el consentimiento y el reconsentimiento se leen completos y con las mismas palabras;
  - inscribir, verificar, marcar con y sin señal, cambiar, editar y borrar perfil funcionan igual que en A1–A6;
  - a 360 dp con letra del sistema al 140 %, ningún texto cortado ni botón fuera de pantalla;
  - la cámara de marcar y la de inscribir se ven igual de claras con la luz de pantalla.
- **A11 Un día (desde T1.8 y T2.16):**
  - teléfono con perfil de 1.3.3 y sin sesión → abre en la asistencia con la franja «¿Residente u oficina?»;
  - con sesión de residente y un solo perfil: «Hoy» → MARCAR ENTRADA → verificar → lugar → ENTRADA →
    Continuar sin comentario → vuelve solo a «Hoy» con «✓ Entrada …» y la vibración;
  - modelo renombrado en una compilación de prueba → «No se pudo preparar la asistencia.» y «Hoy» intacto.

## Apéndice B — Lista de chequeo en teléfonos (se agregan)

- **B21 Hoy con asistencia:** antes de entrar, MARCAR ENTRADA relleno y AUDIO en contorno; AUDIO funciona
  igual sin marcar.
- **B22 Jornada:** con entrada a las 7:00, a las 3:10 p. m. aparece «Tiempo extra estimado: 10 min. Lo aprueba
  tu líder.»; el domingo no aparece; con el reloj adelantado 20 h, desaparece.
- **B23 Una franja:** modo avión, un reporte y una marcación; con señal pero sin abrir nada, «1 reporte y 1
  marcación por enviar.» → «Enviar ahora» → las dos salen.
- **B24 Historial:** sin señal abre; muestra hoy y ayer con marcaciones y reportes en orden.
- **B25 Cronómetro de campo:** 3 trabajadores y 3 residentes, cada uno marca entrada 3 veces; se anota la
  mediana (meta ≤ 60 s).
- **B26 Sol:** al mediodía, al sol directo y con el brillo automático, se leen la obra, la franja, la línea del
  día y los botones a un brazo de distancia.
- **B27 Guantes:** con guantes de obra, MARCAR, AUDIO, FOTO, ENVIAR, ☰ y «Entendido» responden al primer toque y
  un doble toque no duplica nada.
- **B28 Perfiles y sin sesión (T1.8, ronda de correcciones 1):** teléfono con perfiles de cara y sin sesión,
  arranque en frío ×5: abre directo en la asistencia, sin ver Inicio ni una pantalla en blanco.
- **B29 Cerrar sesión sin señal (T1.8):** «Cerrar sesión» sin señal; mientras dura, MARCAR ASISTENCIA y el menú
  no responden; al terminar y volver atrás se llega a la primera pantalla sin sesión, nunca a un blanco.
- **B30 Entrar con teclado en Android 35/36 (T1.9):** de borde a borde, el teclado no tapa el botón ENTRAR ni
  los mensajes bajo cada campo; «‹ Volver» arriba a la izquierda.
- **B31 Versión mínima (T1.8):** con `min_version` mayor que la app, franja y hoja de actualización una vez al
  día; con `1.4` o `2` (sin tres partes) también.
- **B32 Modo oscuro y primer cuadro (T1.8):** la ventana de arranque es blanca (`windowBackground` blanco en
  `AppTheme`, sin `values-night`) y la pantalla neutra usa el token `fondo`; con el teléfono en modo oscuro no hay
  destello negro al abrir.
- **B33 Tamaño de letra 1,4 (T1.8/T1.9):** cambiarlo con la app abierta no la reinicia ni borra lo escrito (el
  cambio de densidad sí recrea la actividad, como en la plantilla de RN);
  «Mostrar»/«Ocultar» no toca su borde; Inicio en horizontal muestra las dos puertas.
