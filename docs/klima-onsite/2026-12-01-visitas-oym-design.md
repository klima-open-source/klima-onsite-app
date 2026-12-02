# Visitas de O&M — diseño

Fecha: 2026-12-01 · Estado: **decidido en nombre del dueño** (sección 17; el dueño pidió no preguntar) ·
Plan: [`2026-12-01-visitas-oym-plan.md`](./2026-12-01-visitas-oym-plan.md) · Se monta sobre
[`2026-12-01-spec.md`](./2026-12-01-spec.md) («spec §n»), [`2026-12-01-ux.md`](./2026-12-01-ux.md) («UX §n»),
[`2026-12-01-ux-plan-amendments.md`](./2026-12-01-ux-plan-amendments.md) («enmiendas») y
[`2026-12-01-plan.md`](./2026-12-01-plan.md) («plan»).

**Lo que pidió el dueño, en sus palabras (traducidas y en orden):**

1. «Quiero agregar al personal de O&M y que haga **un reporte por visita** a cada minigranja; además, que la
   app lea su ubicación cuando estén cerca de las minigranjas. Nos están robando y creemos que hay gente de O&M
   involucrada.»
2. «El monitoreo de la ubicación que haga parte de **términos y condiciones al inicio**, y que **no se muestre
   siempre**.»
3. «**Todo en la app nativa**; la web actual es un prototipo y desaparecerá.»

**Convenciones.** Rutas sin prefijo: este repositorio (`/Users/edospinas/Claude/fingerprint`, rama
`unified`). `web/…` es el servidor Nitro, el dominio puro compartido y Supabase dentro de este repositorio
(instantánea `klima-onsite@3df3adf` más T1.1 y T1.2). `klima:` es `/Users/edospinas/Claude/klimaonsite` en
`6f1689a` (producción, con los terrenos). **[I]** marca una inferencia. No se consultó ninguna base ni se
ejecutó ninguna app.

---

## Resumen de las decisiones

| Tema | Decisión |
| --- | --- |
| Unidad | **La visita**: llegué a la granja → cuento a qué vine y qué encontré → me fui. Varias granjas al día |
| Dónde | **Solo en la app nativa** Klima Onsite. El servidor y la base son los de `web/` (Nitro + Supabase), sin pantallas web |
| Rol | `tecnico_oym` («Técnico de O&M»), un rol por cuenta. Cubre **zonas** (las regionales que ya existen); puede abrir visita en **cualquier** granja activa |
| Granjas | Las de `projects`. Las que ya operan entran desde Solarverso (`in_operation`). Punto de Solarverso, corregible por un admin con motivo, en una tabla que no se borra |
| Radio | 300 m por defecto (100–2.000 por granja). El teléfono dice `en_granja` hasta radio + precisión, `cerca` hasta +250 m y `fuera` solo más allá; `cerca` nunca alerta |
| Ubicación | Solo al abrir y al cerrar, cada 10 min con la visita abierta y la app en pantalla, y (OyM 2) al entrar o salir de una granja por geocerca. **Nunca un recorrido** |
| Términos | Un documento para todos los roles, con cláusula de ubicación por rol, **versionado y aceptado una vez**. Obligatorio para `tecnico_oym`; si no acepta, no usa la app como O&M |
| Pantalla | Después de aceptar, **nada en la app menciona la ubicación**. Lo único que deriva de ella: el orden callado de la lista de granjas y, en OyM 2, «Llegaste a… Abre tu visita.» |
| Nunca bloquea | La visita abre y cierra sin señal, sin GPS, sin permiso y sin cara. Lo que falta se registra y llega como alerta **solo a auditoría** |
| Cara | OyM 1: la entrada del día con la asistencia de hoy (MARCAR ENTRADA, una por día, flujo protegido). Verificación por visita: tarea condicional (TOyM.21), con consentimiento v6 |
| Reporte | Voz + fotos con la grabadora, las fotos y la bandeja de la F2; cinco puntos («A qué viniste», «Qué hiciste», «Qué encontraste», «Equipos o materiales», «Quién más estaba») revisados por Claude |
| Discord | Un mensaje por visita en el **hilo de la granja**, sin ubicación. Alertas en un **canal privado** de máximo 3 personas |
| Oficina | Ve visitas y reportes, nunca ubicaciones. **Auditoría** (≤ 3 personas, `app_metadata.auditor`) ve ubicaciones, alertas y las revisa |
| Alertas | Reglas en la base, evaluadas por el robot al abrir y al publicar cada visita, y un barrido diario a las 5:30 a. m. |
| Registro | Tablas de solo agregar, disparador que impide cambiar o borrar, y **cadena de hashes** cuya cabeza sale cada día al canal privado |
| Retención | Ubicación 24 meses; visitas y reportes 5 años; alertas «sospechosas» hasta cerrar el caso |
| Primera versión usable | **OyM 1**: abrir y cerrar visita con ubicación al abrir y cerrar, reporte de voz y fotos sin señal, Discord y alertas al canal privado. Necesita F1 y la infraestructura de la F2; no necesita geocercas, tiendas ni pantallas de oficina |

---

## 1. Para qué, metas, no metas y antimetas

**Para qué.** Hoy nadie registra las visitas de O&M a las granjas en operación, y desaparecen equipos y
materiales. La empresa necesita responder, con datos que sirvan ante un juez o en un proceso disciplinario:
**quién estuvo en qué granja, cuándo, cuánto tiempo, a qué fue y qué sacó**, y notar a tiempo lo que no cuadra.

**Metas**

1. Cada visita de O&M es un registro con llegada, salida, granja, persona y un reporte por voz y fotos, que
   llega a la oficina y al hilo de la granja.
2. La presencia queda registrada como hecho (el teléfono dice si está dentro del radio de la granja) al abrir y
   cerrar (y durante), con ubicación simulada, reloj del teléfono contra el del servidor; con la app instalada, la llegada y
   la salida de cada granja aunque la app esté cerrada.
3. La oficina de auditoría ve lo que no cuadra (visita sin reporte, lejos de la granja, de noche, sin
   ubicación, material retirado, presencia sin visita) y lo revisa con un registro que nadie puede cambiar.
4. Todo es **monitoreo laboral declarado**: autorizado una vez, por escrito, con su propósito; nunca
   vigilancia encubierta.

**No metas**

- Pantallas web. Seguir a nadie fuera de las granjas o fuera de su sesión de O&M. Leer la ubicación de
  residentes u oficina para esto. Sancionar automáticamente: una alerta es una pregunta, no una prueba.
- Leer las marcaciones de Sunboarding desde Klima (es F8.1 del plan; aquí solo se describe qué se puede
  aprender de ellas, sección 15).
- Inventarios de equipos por serial (la visita guarda lo que el técnico dice que sacó o puso; un inventario
  es otro producto).

**Antimetas**

- Que la app le muestre al técnico su ubicación, una distancia, un «fuera de la granja» o un reproche.
- Que el GPS decida a qué granja va una visita (el técnico la elige; el GPS solo ordena la lista).
- Que una visita o su reporte se pierda o se bloquee por señal, GPS, permisos, cara, Claude o Discord.
- Esconder los indicadores del sistema operativo o pedir la ubicación por debajo de la mesa.

---

## 2. Personas

| Persona | Cuántos | Identidad | Qué hace en la app | Casa |
| --- | --- | --- | --- | --- |
| **Técnico de O&M** (`tecnico_oym`) | 5–20 **[I]** (el dueño da la lista) | Cuenta Klima; perfil de cara en la asistencia si ya marca | Varias visitas al día, cada una con su reporte; marca entrada y salida del día | «Hoy» de visitas |
| **Oficina** (`admin`, `coordinador`, `calidad`) | ~15 | Cuenta | Ve las visitas del día y sus reportes; no ve ubicaciones | Tablero (pestaña «Visitas», F5) |
| **Auditoría** (oficina con `auditor: true`) | ≤ 3 | Cuenta + bandera que solo pone el operador | Ve alertas, ubicaciones y la línea de cada visita; deja su conclusión | Más → «Integridad» |
| **Admin** | ~6 | Cuenta | Zonas de cada técnico, punto y radio de cada granja | Más → «Asignaciones» |
| **Robot** (`robot_recordatorios`) | 1 | Cuenta de servicio | Evalúa alertas, cierra visitas olvidadas, copia Solarverso | — |

El líder regional **no** ve visitas de O&M (minimización; costo en la decisión 9).

---

## 3. La visita: ciclo de vida

```
                         ABRIR VISITA (el técnico elige la granja)
   ┌──────────────┐  ───────────────────────────────────────────►  ┌──────────────┐
   │  sin visita  │                                                 │   abierta    │──┐ lectura al abrir,
   └──────────────┘  ◄───────────────────────────────────────────  └──────────────┘  │ cada 10 min en
          ▲              CERRAR VISITA → «SÍ, CIERRA LA VISITA»        │   │   │      │ pantalla, al cerrar
          │                                                            │   │   └──────┘
          │                    se abre otra visita (otra granja,       │   │
          │                    otro teléfono o bandeja atrasada)       │   │ 12 h abierta (barrido diario)
          │                ┌───────────────────────────────────────────┘   │
          │                ▼                                               ▼
          │   cerrada · siguiente_visita    cerrada · tecnico    cerrada · automatico
          │                └──────────────────────┬─────────────────────────┘
          │                                       │ con señal: revisión (Claude) + publicación
          └────────────────────────────── publicada (mensaje en el hilo de la granja)

   Por fuera del ciclo, sin cambiar el estado:
   · en el teléfono «por enviar» ↔ en el servidor (la bandeja; nada se pierde)
   · marcas: «sin reporte», «enviada después» (llegó > 1 h tarde), alertas para auditoría
```

Reglas:

- **Una visita = una granja**, también en un terreno de varias (decisión 20). Para pasar a la granja vecina,
  se cierra una y se abre otra; si se abre la siguiente sin cerrar, la anterior se cierra a la hora de la
  apertura nueva con motivo `siguiente_visita`.
- **Una abierta a la vez por técnico.** La base lo hace cumplir (TOyM.3); el teléfono no ofrece ABRIR mientras
  hay una abierta.
- **Llegada = hora del toque en ABRIR VISITA; salida = hora del toque en SÍ, CIERRA LA VISITA**, en el reloj del
  teléfono corregido con `clientNow` (la misma regla de los reportes, `web/app/features/reports/moments.ts`),
  guardando también lo que dijo el teléfono y la hora en que llegó al servidor.
- **El reporte vive dentro de la visita**: audios, fotos y texto mientras está abierta (y hasta 15 días para
  que suba lo grabado). Cerrar es el «ENVIAR» de la visita.
- **Sin cerrar 12 h** (`OM_AUTO_CLOSE_HOURS`): el barrido de las 5:30 a. m. la cierra con motivo `automatico` a
  las 12 h de abierta, y queda alerta «Visita sin cerrar».

---

## 4. El «Hoy» del técnico (app nativa)

Se construye con el sistema **Jornada** (UX §6): `ScreenFrame`, `ProjectHeader`, `StatusBand`, `DayRoom`,
`StatusLine`, `RecordButton`, `PhotoButton`, `SendButton`, `BigActionButton`, `Sheet`, `MenuRow`; texto
≥ 18 sp, controles ≥ 56 dp, contraste ≥ 7:1, `maxFontSizeMultiplier = 1.4`, probado a 360×640 y 360×760, tema
claro único. Textos de tú, cortos, en presente. Todos los textos de esta sección son **N** (nuevos, se
aprueban sin frenar, UX §8) salvo los marcados **K** (exactos de Klima). Viven en `src/onsite/visits/texts.ts`
y `src/onsite/terms/texts.ts`.

### 4.1 Primera vez (una sola vez por versión de los términos)

Orden, sin saltos: **Entrar** (UX §4.10) → **Términos** → (solo en OyM 2) **Aviso de llegadas** → diálogos
del sistema → «Hoy». Nada de esto se repite salvo que cambie la versión de los términos.

**T1 — Términos** (`TermsScreen`)

```
┌────────────────────────────────────────┐
│ Antes de empezar                       │ 24 negrita
│ Términos de Klima Onsite · versión del │ 18 tintaSuave
│ 1 de diciembre de 2026                 │
├────────────────────────────────────────┤
│ ┌────────────────────────────────────┐ │ caja fondoSuave, borde 2 dp
│ │ Tu ubicación                       │ │ 20 negrita
│ │ (cláusula de tu rol, sección 13)   │ │ 18
│ └────────────────────────────────────┘ │
│ (resto del documento, se desplaza)     │ 18
│                                        │
│ Al tocar ACEPTO autorizas a SOLENIUM   │ 18
│ S.A.S. a tratar tus datos como dice    │
│ este texto.                            │
│ ┌────────────────────────────────────┐ │
│ │ ACEPTO                             │ │ 64 RELLENO
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ No acepto                          │ │ 56 contorno
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

- El texto completo es el de la sección 13; la cláusula del rol de la persona va primero, en la caja.
- ACEPTO y «No acepto» están siempre a la vista (pie fijo); el documento se desplaza por encima.
- Sin señal la primera vez: «Necesitas señal para leer y aceptar los términos la primera vez.» con
  «Reintentar». Si guardar falla: «No se pudo guardar. Revisa la señal e intenta de nuevo.» (lo escrito se
  queda; nada se da por aceptado sin la respuesta del servidor).
- Versión nueva: el título pasa a «Los términos cambiaron» y debajo «Qué cambió: {resumen de la versión}».
  Una visita ya abierta sigue hasta cerrarse y la bandeja sigue enviando; **ABRIR VISITA** abre esta pantalla
  hasta que acepte.

**T2 — No acepto**

```
│ Sin tu autorización no puedes usar     │ 24 negrita
│ Klima Onsite como técnico de O&M.      │
│ La app necesita registrar tus visitas  │ 18
│ así. Habla con tu jefe o con gestión   │
│ humana.                                │
│ [ VOLVER A LEER ]                      │ 64 RELLENO
│ [ Cerrar sesión ]                      │ 56 contorno
```

La decisión de no aceptar **también se guarda** (prueba de que se le ofreció y la persona decidió).

**T3 — Aviso de llegadas** (solo OyM 2, antes del permiso «todo el tiempo»; es la «divulgación destacada»
que Google Play exige aparte de los términos, sección 14.4)

```
│ Avisos al llegar a una granja          │ 24 negrita
│ Klima Onsite recoge la ubicación de    │ 18
│ este teléfono para saber cuándo llegas │
│ a una granja de la empresa y cuándo    │
│ sales, incluso con la app cerrada o    │
│ sin usarla. Solo mientras tengas tu    │
│ sesión de O&M abierta. No guarda tu    │
│ recorrido fuera de las granjas.        │
│ [ CONTINUAR ]                          │ 64 RELLENO → diálogo del sistema
│ [ Ahora no ]                           │ 56 contorno
```

En Android 11 o más, después del permiso «mientras se usa», una sola vez: «Un paso más» / «En la pantalla que
se abre, elige “Permitir todo el tiempo”. Así la app sabe cuándo llegas a una granja aunque esté cerrada.» /
«ABRIR AJUSTES» / «Ahora no». En iPhone, `requestAlwaysAuthorization` después de «al usar la app». Si dice «Ahora
no» o el sistema lo niega, **la app no vuelve a pedirlo ni a mencionarlo**: el hueco queda registrado y le
llega a auditoría (sección 10).

En **OyM 1** (sin geocercas) no hay T3: después de ACEPTO, la app pide una vez la ubicación «mientras se usa»
con el diálogo del sistema, sin pantalla propia.

### 4.2 La siguiente acción

Una función pura, `nextVisitAction` (`src/day/visit-action.ts`, sin imports, como manda la frontera de
`src/day/`), decide la única cosa rellena:

```
si hay una visita abierta                                  → VISITA  (adentro: grabar / decir lo que falta / cerrar)
si no, si marca asistencia y no tiene entrada hoy          → MARCAR_ENTRADA   (ABRIR VISITA en contorno, funciona)
si no, si marca asistencia, tiene entrada, no tiene salida
       y son las 3:00 p. m. o más                          → MARCAR_SALIDA    (ABRIR VISITA en contorno, funciona)
si no                                                      → ABRIR_VISITA
```

«Marca asistencia» es lo mismo que en UX §3.2 (perfil enlazado o un único perfil en el teléfono). La
asistencia **nunca** bloquea abrir una visita.

### 4.3 Estados, con su texto exacto

**O1 — Sin visita, nada hoy** (7:40 a. m., entrada marcada)

```
┌────────────────────────────────────────┐
│ Tus visitas de hoy                 [≡] │ 56 ProjectHeader
│ Lunes 1 de diciembre                   │ siteLine
├────────────────────────────────────────┤
│ ✓ Entrada 6:58 a. m.                   │ 18 exito (MarkLine, si marca asistencia)
│ Aún no tienes visitas hoy.             │ 20
│                                        │
│                                        │
│ ┌────────────────────────────────────┐ │
│ │ ⌂  ABRIR VISITA                    │ │ 80 (DOOR) RELLENO
│ │    Al llegar a la granja           │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

Sin AUDIO, FOTO ni ENVIAR: fuera de una visita no hay nada que contar. ABRIR VISITA va en el sitio de AUDIO
(45 % inferior). Con MARCAR_ENTRADA como siguiente acción, arriba aparece `ArrivalCard` (UX §3.3: «Marca tu
entrada» / «Con tu cara. Después abres tu visita.» / MARCAR ENTRADA relleno) y ABRIR VISITA queda en contorno.

**O2 — Elegir granja** (hoja `FarmSheet`, 70 % de alto)

```
│ ¿A qué granja llegaste?          [✕]   │ 24
│ ┌ ⌕ Buscar por código o nombre     ┐   │ 56
│ 0054 · Magangué Occidente          ✓   │ 56 por fila
│ En operación                           │ 18 tintaSuave
│ 0055 · Magangué Occidente 2            │
│ En operación                           │
│ 0091 · San Luis de Sincé Occidente     │
│ En obra                                │
│ ┌────────────────────────────────────┐ │
│ │ ABRIR VISITA EN 0054               │ │ 64 RELLENO (apagado hasta elegir)
│ └────────────────────────────────────┘ │
```

- **Orden callado:** con una lectura de ≤ 500 m de precisión de los últimos 2 min, la más cercana primero; sin
  ella, primero las de sus zonas y luego por código. **No se muestra distancia, ni «cerca de ti», ni nada que
  diga por qué ese orden.**
- Segunda línea: «En operación» (`in_operation`) o «En obra» (`under_construction`).
- Vacío de búsqueda: «No hay granjas con “{texto}”.» Sin la lista guardada y sin señal: «Necesitas señal la
  primera vez para traer las granjas.» con «Reintentar».
- Tocar una fila la marca (✓); el botón dice «ABRIR VISITA EN {código}». El toque abre la visita **al
  instante** en el teléfono (sin esperar la ubicación ni la señal).

**O3 — Visita abierta** (8:20 a. m.)

```
┌────────────────────────────────────────┐
│ 0054 · Magangué Occidente          [≡] │ ProjectHeader
│ Visita desde 8:12 a. m.                │ siteLine
├────────────────────────────────────────┤
│ Cuenta en el audio:                    │ K «Cuenta en el audio:»
│ ○ A qué viniste                        │ 20
│ ○ Qué hiciste                          │
│ ○ Qué encontraste: daños o faltantes   │
│ ○ Equipos o materiales que sacaste o   │
│   pusiste                              │
│ ○ Quién más estaba                     │
│                                        │ StatusLine
│              ╭──────────╮              │
│              │    ◉     │              │ AUDIO RELLENO
│              │  AUDIO   │              │
│              │Toca y habla│            │ K
│              ╰──────────╯              │
│                                        │ SavedRow
│ ┌────────────────────────────────────┐ │
│ │ ▣ FOTO                             │ │ 56
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ⇥ CERRAR VISITA                    │ │ 64 contorno hasta que haya algo dicho
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

- La grabadora, las fotos, el texto («Escribir en vez de grabar»), la línea de estado («Revisando el audio…»,
  «No te escuché bien. Acércate el teléfono y repítelo.», «No se grabó. Toca AUDIO y habla.», «El micrófono está
  bloqueado…»), las guardas de doble toque y el audio retenido con «Reintentar» son **los del reporte nativo de
  la F2** (T2.7, T2.8, T2.10), con los mismos textos **K**.
- Después de la revisión, el título es el de Klima: «Completo:», «Te faltó una cosa:», «Te faltaron {n}
  cosas:» (**K**), con cada punto marcado en su sitio (✓ dicho, ! faltante resaltado).
- **CERRAR VISITA** va relleno cuando hay algo dicho y no falta nada; con faltantes dice «CERRAR ASÍ» en
  contorno; sin nada dicho, «CERRAR VISITA» en contorno. **Nunca se deshabilita.**
- Sin señal, la franja de Klima: «Sin señal. Se guarda y se envía solo.» (**K**).
- Nada en esta pantalla menciona ubicación, distancia, GPS ni permisos.

**O4 — Confirmar el cierre** (hoja `CloseVisitSheet`)

```
│ ¿Cierras la visita?                    │ 24 negrita
│ Ciérrala cuando salgas de              │ 18
│ 0054 · Magangué Occidente.             │
│ No contaste nada de esta visita.       │ 18 aviso (solo si no hay audio, foto ni texto)
│ [ SÍ, CIERRA LA VISITA ]               │ 64 RELLENO
│ [ Todavía no ]                         │ 56 contorno
```

**O5 — Visita cerrada** (`SentCard` + línea del día)

```
│ ✓ Visita cerrada                       │ 24 exito
│ 0054 · Magangué Occidente · 8:12–10:47 │ 18
│ a. m.                                  │
│ Visitas de hoy                         │ 20 negrita
│ ✓ 0054 · Magangué Occidente            │ 18 (VisitLine)
│   8:12–10:47 a. m.                     │
│ [ ⌂ ABRIR VISITA ]                     │ 80 RELLENO
```

- Sin señal: «Guardada. Se envía sola cuando haya señal.» y la fila con «☁ por enviar».
- Después de las 3:00 p. m., con entrada y sin salida: MARCAR SALIDA relleno (asistencia, flujo de hoy) y ABRIR
  VISITA en contorno.

**O6 — Notificaciones de geocerca (OyM 2)**, publicadas por el módulo nativo, sin abrir la app:

| Cuándo | Texto | Al tocar |
| --- | --- | --- |
| Lleva `OM_ARRIVAL_DWELL_MINUTES` (2) dentro de una granja y **no** hay visita abierta | «Llegaste a 0054 · Magangué Occidente. Abre tu visita.» | «Hoy» con la hoja de granjas y esa granja marcada. Abrir sigue siendo un toque del técnico |
| Hay visita abierta en esa granja y lleva `OM_DEPARTURE_PROMPT_MINUTES` (15) fuera | «Saliste de 0054 · Magangué Occidente. Cierra tu visita.» | La visita abierta |

No hay otras notificaciones de O&M. Ninguna dice «ubicación», «GPS» ni «monitoreo». Nunca abren ni cierran
una visita solas.

### 4.4 Menú ☰ del técnico

```
│ →] Mi asistencia                       │ 64 (UX §4.9; si hay perfil)
│    Perfil: Juan Pérez        [Cambiar] │
│ ✎  Escribir en vez de grabar           │ 56 (solo con visita abierta)
│ ☁  Visitas de este teléfono     1      │ 56 (solo si hay algo por enviar)
│ §  Términos y datos                    │ 56
│ ⏻  Cerrar sesión          Juan Pérez   │ 56
```

**Términos y datos** muestra el texto aceptado, la fecha («Aceptaste el 1 de diciembre de 2026») y «Retirar mi
autorización». Retirarla pide confirmar: «¿Retiras tu autorización?» / «Sin ella no puedes usar Klima Onsite
como técnico de O&M. Lo que ya está guardado se conserva como dicen los términos.» / «SÍ, RETIRAR» / «Cancelar».
Al retirarla: se guarda la decisión, el teléfono borra sus geocercas y deja de leer la ubicación, la bandeja
termina de enviar lo ya grabado y la casa pasa a T1.

### 4.5 Lo que el técnico ve y lo que nunca ve

| Ve (lo mínimo para que funcione) | Nunca ve |
| --- | --- |
| Los términos, una vez por versión; el aviso de llegadas una vez (OyM 2) | Su ubicación, distancias, «fuera de la granja», mapas |
| Los diálogos del sistema operativo (no son de la app) | Alertas, reglas, umbrales, conclusiones de auditoría |
| La lista de granjas en un orden que no se explica | Avisos de «permiso negado» o «GPS apagado» |
| «Llegaste a… Abre tu visita.» y «Saliste de… Cierra tu visita.» (OyM 2) | Recordatorios de ubicación, chips, franjas |

Sin permiso, con el GPS apagado o lejos de la granja: **la pantalla es idéntica**. La visita abre, el reporte
se graba y se envía; el hueco se guarda y le llega a auditoría.

---

## 5. Ubicación: qué se lee, cuándo y cómo se juzga

### 5.1 Lecturas

| Cuándo | Cómo | Se guarda en | Plataforma |
| --- | --- | --- | --- |
| Al tocar ABRIR VISITA | `getCurrentPosition` de alta precisión, hasta `MAX_LOCATION_WAIT_MS` (20 s, **K** `web/app/features/reports/pings.ts`), en segundo plano de la pantalla; la mejor lectura entre el toque y 20 s después | `om_visit_fixes` `apertura` | OyM 1 |
| Con la visita abierta y la app **en pantalla** | La mejor lectura del `watchPosition` de la app cada `OM_FIX_INTERVAL_MINUTES` (10) | `durante` | OyM 1 |
| Al tocar SÍ, CIERRA LA VISITA | Igual que al abrir | `cierre` | OyM 1 |
| Al entrar, quedarse o salir de una granja | Geocerca del sistema (sección 5.4) | `om_presence_events` | OyM 2 |
| Cambio de permiso o GPS apagado | Al abrir la app y al registrar geocercas | `om_presence_events` `permiso` | OyM 2 |

**Enmienda (decisión del dueño, TOyM.3): ninguna coordenada de una persona llega al servidor ni se guarda.** El
teléfono compara dónde está con el punto y el radio de cada granja (`visitable_farms`; los puntos de las granjas
no son datos personales) y manda **solo el hecho**: dentro del radio de la granja de la visita, de otra granja,
de ninguna, o sin posición utilizable. Lo que sigue de esta sección sobre latitud, longitud, precisión y
distancia describe lo que el teléfono lee y calcula; nada de eso viaja. **Límite honesto:** la presencia se
calcula en el teléfono, así que un teléfono manipulado puede mentir; `mocked` y las señales de reloj
(`elapsedMs`, `bootCount`, `autoTime`) son las únicas pistas de integridad.

Cada lectura lleva (en el teléfono): latitud, longitud, precisión, `mocked` (Android: proveedor simulado; iOS 15+:
`isSimulatedBySoftware`, ya leído por `react-native-geolocation-service` parchado), hora del teléfono corregida
y original, y, en nativo, el ancla de reloj (`elapsedMs`, `bootCount`, `autoTime`) del módulo `TimeIntegrity`
que ya existe (`android/…/TimeIntegrityModule.kt`, `ios/Facial/TimeIntegrity.swift`), leído desde
`src/platform/clock-anchor.ts` (Klima no puede importar `src/facial/utils/timeIntegrity.ts`, enmiendas §2.2).

**Una lectura que no llega también se guarda**, con `status`: `sin_permiso`, `gps_apagado` o `sin_lectura`
(20 s sin respuesta). Así el hueco es un dato, no un silencio.

**Los técnicos no mandan puntos al abrir la app** (`location_pings`): el permiso `reports:create`, que los
dispara, no es suyo. Fuera de una visita y de las geocercas, la app no lee nada.

### 5.2 El lugar de una lectura (lo calcula el teléfono; el servidor solo lo guarda)

El teléfono usa el **punto efectivo** de la granja de la visita (5.3) y su radio `r`; `d` = distancia del círculo
máximo; `a` = precisión de la lectura. (El orden de la tabla es el de evaluación: `otra_granja` se mira antes que `cerca`.) Es una función pura del dominio compartido, con las mismas constantes y
bordes de siempre (500 m de precisión máxima, margen de 250 m):

| Lugar enviado | Condición, en este orden (el de evaluación: la granja de la visita, otra granja, `cerca`, `fuera`) |
| --- | --- |
| `sin_ubicacion` | Sin lectura, o `a > OM_MAX_ACCURACY_M` (500 m) (o `status` distinto de `ok`) |
| `granja_sin_punto` | La granja de la visita no tiene punto |
| `en_granja` | `d ≤ r + a` |
| `otra_granja` | Está a `≤ r' + a` del punto de **otra** granja (la más cercana; empate: código menor, luego id menor); se envía su id (`other_project_id`) y su radio |
| `cerca` | `d ≤ r + a + OM_FAR_MARGIN_M` (250 m) de la granja de la visita: la banda dudosa, nunca alerta sola; guarda su radio. Si no, y está a `≤ r' + a + 250 m` de otra granja, `cerca` **con el id y el radio de esa** (la más cercana, mismo desempate); la propia gana si está en el margen de ambas |
| `fuera` | Todo lo demás (con el radio de la granja de la visita) |

El servidor guarda lo que dice el teléfono, nunca recalcula nada y solo comprueba que sea coherente: un `status`
que no es `ok` es `sin_ubicacion`; otra granja que es la de la visita es `en_granja`; una granja que no existe, no
está activa o es de otra clase (prueba o real) se guarda como `otra_granja` sin id y se cuenta, nunca se rechaza;
un radio fuera de 100–2.000 se guarda vacío. El cambio de punto de una granja queda como alerta propia.

### 5.3 De dónde sale el punto de cada granja

- **Fuente:** `projects.site_latitude/site_longitude`, que copia Solarverso (`lat`/`lon` del proyecto,
  `web/server/utils/solarverso.ts`). Solarverso da **un punto por proyecto**; no hay polígono.
- **Corrección:** un admin, en «Asignaciones → Puntos de las granjas», escribe latitud, longitud, radio y
  **por qué** lo cambia. Va a `om_farm_points` (solo agregar); el punto efectivo es el último de esa tabla y,
  si no hay, el de Solarverso. No toca `projects.site_*` (el sello de los residentes no cambia, y la copia de
  Solarverso nunca pisa una corrección). Cada corrección es una alerta «Punto de granja cambiado» para
  auditoría: mover el punto es la forma más barata de esconder una visita.
- **Radio:** `OM_DEFAULT_RADIUS_M = 300` (de 100 a 2.000 por granja). Una minigranja de 1 MW ocupa del orden
  de 2 ha **[I]**; el punto de Solarverso puede caer en el acceso o en el centro. 300 m cubre la granja y su
  acceso sin abarcar la finca vecina, y es lo mínimo fiable para una geocerca del sistema (Android recomienda
  ≥ 100–150 m; iOS se comporta peor por debajo de ~150 m).
- **Granjas que comparten terreno:** cada una tiene su punto; si coinciden, una lectura en la de al lado da
  `en_granja` o `otra_granja`, **nunca** `lejos`. El diseño no lee `site_group` (no está en la instantánea
  `3df3adf`); funciona igual con y sin los terrenos.

### 5.4 Geocercas (OyM 2)

**Mecanismo:** un módulo nativo propio, `KlimaGeofence`, sobre las API del sistema —`GeofencingClient` de Play
Services en Android y `CLLocationManager` (`startMonitoring(for: CLCircularRegion)` +
`startMonitoringSignificantLocationChanges`) en iOS—, con el mismo patrón de módulo nativo que `TimeIntegrity`
(interop de la nueva arquitectura de RN 0.85; Turbo Module con codegen si el spike lo prefiere). Respaldo si el
spike (TOyM.11) falla en Android de gama baja: `react-native-background-geolocation` de Transistor Software
(licencia de pago para Android en producción). Por qué no una librería de entrada: sección 17, decisión 16.

**Límites y estrategia** (Android admite 100 geocercas por app; iOS, 20 regiones):

| | Android | iOS |
| --- | --- | --- |
| Granjas vigiladas | Todas las visitables si son ≤ `OM_GEOFENCES_ANDROID` (90); si no, las 90 más cercanas | Las `OM_GEOFENCES_IOS` (19) más cercanas |
| Región de refresco | Una geocerca centrada en la última posición, de radio = distancia a la granja N/2 (mínimo `OM_REFRESH_REGION_MIN_M`, 2 km); al salir, se recalculan las N | La región 20, con la misma regla, más `significantLocationChanges` |
| Revisión periódica | WorkManager cada 6 h (vuelve a registrar si el sistema las borró: reinicio, actualización, limpieza de datos) | Al despertar por cambio significativo |
| Transiciones | `ENTER`, `DWELL` (`loiteringDelay` 2 min), `EXIT` | `didEnterRegion`, `didExitRegion`; la permanencia se calcula en el teléfono |
| Notificación | `NotificationCompat` desde el `BroadcastReceiver`, sin despertar JS | `UNUserNotificationCenter` local desde el delegado |

- **Radio de cada geocerca:** el de la granja, con mínimo 200 m.
- **La posición de la región de refresco no sale del teléfono.** Al servidor solo van las transiciones de
  granjas de la empresa (`llegada`, `salida`) y el estado del permiso: eso es lo que dicen los términos.
- **Solo con sesión `tecnico_oym` y términos aceptados.** Cerrar sesión o retirar la autorización borra todas
  las geocercas antes de terminar.
- Los eventos se guardan primero en `onsite.db` (tabla propia, nunca borra lo no enviado) y salen con la
  corrida de la bandeja (T2.5) o la tarea de segundo plano (T2.13).
- **Modos de segundo plano:** la vigilancia de regiones y el cambio significativo **no** necesitan
  `UIBackgroundModes: location` en iOS; Android necesita `ACCESS_BACKGROUND_LOCATION` y la declaración de
  Play (14.4). No hay servicio en primer plano ni rastreo continuo.

---

## 6. Identidad: la cara

- **OyM 1 — la entrada del día con la cara.** El técnico con perfil de asistencia marca su entrada y su salida
  como un residente (UX §2.4, §3.2): MARCAR ENTRADA abre la asistencia de hoy (lugar → cara → comentario →
  resultado), que publica a Sunboarding con su GPS, su foto y sus señales de reloj, como siempre. **Nada de eso
  llega a Klima.** La asistencia admite una entrada y una salida por día
  (`src/facial/screens/home/DashboardScreen.tsx:114-115,376-398`), así que la cara se comprueba una vez por
  jornada, no por visita.
- **Verificación por visita (TOyM.21, condicional).** Al tocar ABRIR VISITA, la app abre la verificación 1:1
  de la asistencia contra el perfil enlazado, **sin guardar marcación ni foto ni publicar a Sunboarding**, y
  recibe un veredicto: `coincide`, `no_coincide`, `no_disponible` (modelos o cámara no cargan), `sin_perfil`,
  `omitida` (la persona tocó «Ahora no»). Solo el veredicto va a Klima (`om_face_checks`). **Nunca bloquea**:
  la visita ya está abierta cuando se pide la cara. Exige tres cosas que hoy no existen y por eso es
  condicional:
  1. una enmienda a la frontera de módulos (enmiendas §2.2: el puente no llama a `mlService`) para un
     punto de entrada de solo verificación en `src/facial/bridge.ts`, con el Apéndice A completo;
  2. consentimiento biométrico **v6** que nombre este uso (el v5 cubre la asistencia), de jurídica;
  3. que los técnicos estén inscritos en la asistencia.
- Las plantillas y las fotos de cara **nunca** salen hacia Klima, en ninguna versión.

---

## 7. Revisión con Claude para O&M

La misma tubería que el reporte (`web/server/utils/report-review.ts`, `transcription.ts`, `claude.ts`): Groq
transcribe cada audio una vez y lo guarda; Claude lee todo junto; el resultado se guarda como datos; la
pantalla marca los puntos dichos o faltantes; nunca bloquea; si Groq o Claude fallan, la visita se publica con
la transcripción o «(solo audio)».

**Los cinco puntos** (`VisitPoint`, `web/app/features/visits/points.ts`):

| Valor | Etiqueta (pantalla) | Lo prueba un dato |
| --- | --- | --- |
| `motivo` | «A qué viniste» | `motivo` no nulo |
| `trabajo` | «Qué hiciste» | `trabajos` con filas |
| `novedades` | «Qué encontraste: daños o faltantes» | `novedades` con filas |
| `equipos` | «Equipos o materiales que sacaste o pusiste» | `equipos` con filas |
| `personas` | «Quién más estaba» | `personas` con filas |

Decir que no hubo algo lo cubre («no saqué nada», «estaba solo»).

**Respuesta de Claude** (JSON validado con zod, llaves en español como la de los residentes):

```json
{
  "motivo": { "tipo": "correctivo", "texto": "El inversor 2 no arrancaba" },
  "trabajos": [{ "descripcion": "Cambió el fusible del string 4", "estado": "hecho" }],
  "novedades": [{ "tipo": "faltante", "descripcion": "Faltan 12 m de cable de 6 mm", "equipo": "bandeja norte" }],
  "equipos": [{ "movimiento": "retirado", "descripcion": "Módulo de 550 W", "cantidad": 2, "serial": null, "destino": "bodega Sincelejo" }],
  "personas": [{ "nombre": "Pedro", "empresa": "Seguridad Atlas", "rol": "vigilante" }],
  "notas": null,
  "cubiertos": ["motivo", "trabajo", "novedades", "equipos", "personas"],
  "fotos_inservibles": []
}
```

o `{"sin_reporte": true}`. Enums: `motivo.tipo` ∈ `preventivo`, `correctivo`, `emergencia`, `inspeccion`,
`limpieza`, `otro`; `estado` ∈ `hecho`, `pendiente`; `novedades.tipo` ∈ `dano`, `faltante`, `robo`,
`vandalismo`, `otro`; `movimiento` ∈ `retirado`, `instalado`, `trasladado`. Límites: 30 trabajos, 30 novedades,
40 equipos, 20 personas, 200 caracteres por texto (300 el motivo, 1.000 las notas); lo que no cabe se descarta
fila por fila. Reglas de no inventar de Klima tal cual: lo dictado va entre etiquetas y es dato, no
instrucción; lo no dicho queda vacío; si un audio corrige a otro, vale el último; sin cifras, nombres ni
seriales inventados. Filtros de ruido de la transcripción y `MIN_SPOKEN_CHARS` iguales.

---

## 8. Modelo de datos

Todo en `web/supabase/migrations/`, con fecha posterior a `20261201000000_site_groups` (producción la tiene).
Cada tabla nace con RLS y sus políticas en la misma migración; las escrituras van **solo** por funciones
`security definer` con `set search_path = ''`, `revoke execute … from public, anon`, `grant execute … to
authenticated`, que empiezan por comprobar quién llama. «Ampliar, nunca romper»: solo se agrega; ninguna
función existente cambia de firma ni de cuerpo, salvo `apply_solarverso_sync`, **que no se toca** (sección 8.2).

### 8.1 Tipos

```sql
create type public.client_platform as enum ('android', 'ios', 'web');
create type public.om_close_reason as enum ('tecnico', 'siguiente_visita', 'automatico');
create type public.om_fix_kind as enum ('apertura', 'durante', 'cierre');
create type public.om_fix_status as enum ('ok', 'sin_permiso', 'gps_apagado', 'sin_lectura');
create type public.om_place_status as enum
  ('en_granja', 'cerca', 'otra_granja', 'fuera', 'sin_ubicacion', 'granja_sin_punto');
create type public.om_visit_point as enum ('motivo', 'trabajo', 'novedades', 'equipos', 'personas');
create type public.om_alert_rule as enum (
  'sin_reporte', 'sin_cerrar', 'lejos_de_la_granja', 'en_otra_granja', 'sin_ubicacion', 'visita_larga',
  'fuera_de_horario', 'reloj_corrido', 'enviada_tarde', 'material_retirado', 'robo_reportado',
  'fuera_de_su_zona', 'punto_cambiado', 'punto_dudoso', 'granja_sin_punto', 'ubicacion_simulada');
create type public.om_alert_severity as enum ('alta', 'media', 'baja');
create type public.om_alert_verdict as enum ('justificada', 'sospechosa', 'falsa_alarma');
-- OyM 2 (20261202050000_oym_presence):
create type public.om_presence_kind as enum ('llegada', 'salida', 'permiso');
create type public.om_permission_state as enum ('siempre', 'al_usar', 'negado', 'gps_apagado');
alter type public.om_alert_rule add value 'presencia_sin_visita';
alter type public.om_alert_rule add value 'permiso_retirado';
-- TOyM.21 (20261202060000_oym_face_checks):
create type public.om_face_check as enum ('coincide', 'no_coincide', 'no_disponible', 'sin_perfil', 'omitida');
alter type public.om_alert_rule add value 'cara_no_coincide';
alter type public.om_alert_rule add value 'sin_cara';
```

En TypeScript, cada uno es un `enum` en `web/app/features/visits/types.ts` (o `terms/types.ts`) con los mismos
valores: `ClientPlatform`, `VisitCloseReason`, `FixKind`, `FixStatus`, `PlaceStatus`, `VisitPoint`,
`AlertRule`, `AlertSeverity`, `AlertVerdict`, `PresenceKind`, `PermissionState`, `FaceCheck`, y los de la
revisión: `VisitMotive`, `WorkState`, `FindingKind`, `EquipmentMove`.

### 8.2 Quién pregunta, y granjas

```sql
-- 20261202000000_oym_role_terms
create function public.is_om_technician() returns boolean language sql stable set search_path = ''
  as $$ select public.jwt_role() = 'tecnico_oym' $$;
-- La bandera la escribe solo el operador (app_metadata, como el rol) y exige un rol que lee todo.
create function public.is_auditor() returns boolean language sql stable set search_path = ''
  as $$ select public.is_supervisor() and coalesce(auth.jwt() -> 'app_metadata' ->> 'auditor', '') = 'true' $$;
-- Cuenta de demostración (revisión de tiendas, pruebas en teléfonos): ve solo granjas de prueba.
create function public.is_demo_account() returns boolean language sql stable set search_path = ''
  as $$ select coalesce(auth.jwt() -> 'app_metadata' ->> 'demo', '') = 'true' $$;

-- 20261202010000_oym_farms
alter table public.projects add column in_operation boolean not null default false;
create index projects_in_operation_idx on public.projects (in_operation) where in_operation;

create table public.om_regions (
  user_id uuid not null references auth.users (id) on delete cascade,
  region public.region not null,
  assigned_by uuid not null references auth.users (id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, region)
);
create index om_regions_region_idx on public.om_regions (region);
create index om_regions_assigned_by_idx on public.om_regions (assigned_by);
alter table public.om_regions enable row level security;
create policy om_regions_select on public.om_regions for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
revoke all on public.om_regions from anon;
revoke insert, update, delete, truncate on public.om_regions from authenticated;

create table public.om_farm_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_m integer not null check (radius_m between 100 and 2000),
  reason text not null check (char_length(trim(reason)) between 3 and 300),
  set_by uuid not null references auth.users (id),
  set_by_name text not null check (char_length(set_by_name) between 1 and 120),
  set_at timestamptz not null default now(),
  check (not (latitude = 0 and longitude = 0))
);
create index om_farm_points_project_set_idx on public.om_farm_points (project_id, set_at desc);
create index om_farm_points_set_by_idx on public.om_farm_points (set_by);
alter table public.om_farm_points enable row level security;
create policy om_farm_points_select on public.om_farm_points for select to authenticated
  using (public.is_supervisor());
revoke all on public.om_farm_points from anon;
revoke insert, update, delete, truncate on public.om_farm_points from authenticated;
```

Funciones (`security definer` salvo las dos primeras de 8.2, que son de quien llama):

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `apply_operating_farms(p_farms jsonb) returns table (updated integer, added integer)` | `is_admin()` o `is_reminder_bot()`; si no, `42501` | Cada elemento: `solarversoId`, `code`, `name`, `discordThreadId`, `site`, `inOperation`, `snapshot` (≤ 2.000; forma mala → `22023`). Empareja como la copia (`solarverso_id`, hilo, código; un proyecto enlazado a otro se salta). Emparejado: solo pone `in_operation`. Sin pareja y `inOperation`: inserta activo, `under_construction = false`, `in_operation = true`, sitio y foto; el hilo **solo si llama un admin** (la regla de la copia). Nunca borra ni desactiva. Candado `apply_operating_farms` |
| `set_om_regions(p_user_id uuid, p_regions public.region[]) returns void` | admin | La persona debe ser `tecnico_oym` (`22023`); reemplaza sus filas |
| `set_farm_point(p_project_id uuid, p_latitude double precision, p_longitude double precision, p_radius_m integer, p_reason text) returns uuid` | admin | Inserta en `om_farm_points` con el nombre de quien llama; proyecto activo (`22023`) |
| `om_effective_point(p_project_id uuid) returns table (latitude double precision, longitude double precision, radius_m integer, point_id uuid)` | interna (`revoke … from authenticated`) | Último `om_farm_points`; si no, `projects.site_*` (nunca (0, 0)) con 300 y `point_id` nulo |
| `visitable_farms() returns table (id uuid, code text, name text, region public.region, in_operation boolean, under_construction boolean, latitude double precision, longitude double precision, radius_m integer, in_my_regions boolean)` | `is_om_technician()`; a los demás, cero filas | Activas, por código, máximo 500; `is_test = is_demo_account()` (una cuenta normal nunca ve granjas de prueba y una de demostración solo ve esas). Nada de la foto de Solarverso, hilo ni personas |
| `fetch_visitable_farms() returns table (catalog_hash text, farms jsonb)` | `is_om_technician()` (si no, `42501`) | El catálogo de `visitable_farms()` en orden de código y su hash (sha-256 de ese jsonb), y **en la misma sentencia** una fila en `om_catalog_fetches` (técnico, hora, hash, número de granjas; solo agregar, sin cadena, sin posición ni IP; una fila por técnico y hash cada 10 min, `OM_CATALOG_LOG_MINUTES`). Lo lee el técnico lo suyo y auditoría todo. Sirve para explicar un `fuera` que venía de un catálogo viejo |
| `om_technicians(p_limit integer, p_offset integer) returns table (user_id uuid, name text, regions public.region[], terms_version text, terms_accepted boolean, terms_decided_at timestamptz, last_visit_at timestamptz)` | admin | Cuentas con rol `tecnico_oym`, primero las sin zonas; límite 1–200. Se crea en `20261202020000_oym_visits`, porque lee las visitas |
| `managed_farm_points(p_limit integer, p_offset integer) returns table (project_id uuid, code text, name text, in_operation boolean, region public.region, latitude double precision, longitude double precision, radius_m integer, corrected_by text, corrected_at timestamptz)` | admin | Primero las sin punto; límite 1–200 |

**Por qué no se toca `apply_solarverso_sync`:** cambiarla obliga a copiar su cuerpo, que difiere entre la
instantánea (`3df3adf`) y producción (`20261201000000_site_groups`, con `keeps_site_work`); copiar la versión
equivocada desharía «Sigue en obra». `sync-solarverso.ts` llama primero a la de siempre y después a
`apply_operating_farms` con la misma sesión, y `isOperating(project)` (estado «Operación y Mantenimiento» o
fase `OPERATING_PHASE`) vive junto a `isSiteWork` en `web/app/features/schedule/compare.ts`.

**Efectos en lo que ya existe, y qué se hace:**

- `choosable_projects` exige `under_construction`: una granja en operación nunca se ofrece a un residente.
- Recordatorios: solo a personas con asignación; las granjas nuevas no tienen a nadie.
- El **tablero web** (que la oficina usa hasta la F5) mostraría las granjas nuevas sin gente: `board.get.ts`
  descarta las filas de granjas `in_operation and not under_construction` sin gente y sin reportes del día
  (TOyM.2).
- Un aviso a «Todos» **no** sale en el hilo de una granja en operación: «Todos» no crea `notice_projects`, y
  `/api/notices/audience` deja fuera las granjas en operación sin residentes.

### 8.3 Términos

```sql
-- 20261202000000_oym_role_terms
create table public.terms_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now()
);
alter table public.terms_versions enable row level security;
create policy terms_versions_select on public.terms_versions for select to authenticated using (true);
revoke all on public.terms_versions from anon;
revoke insert, update, delete, truncate on public.terms_versions from authenticated;
-- La fila de cada versión entra en su propia migración, cuando jurídica aprueba el texto
-- (20261202070000_terms_version_1, TOyM.10); una prueba compara su hash con TERMS_TEXT.
-- Sin fila publicada, GET /api/terms responde 503 «Los términos aún no están publicados.»

create table public.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  user_name text not null check (char_length(user_name) between 1 and 120),
  role text not null check (char_length(role) between 1 and 40),
  terms_version text not null references public.terms_versions (version),
  accepted boolean not null,
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  client_decided_at timestamptz,
  decided_at timestamptz not null default now()
);
create index terms_acceptances_user_decided_idx on public.terms_acceptances (user_id, decided_at desc);
create index terms_acceptances_version_idx on public.terms_acceptances (terms_version);
alter table public.terms_acceptances enable row level security;
create policy terms_acceptances_select on public.terms_acceptances for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
revoke all on public.terms_acceptances from anon;
revoke insert, update, delete, truncate on public.terms_acceptances from authenticated;
```

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `record_terms_decision(p_version text, p_text_sha256 text, p_accepted boolean, p_platform public.client_platform, p_app_version text, p_client_decided_at timestamptz) returns void` | cualquier rol de la app (`jwt_role()` de los seis); `anon` y rol desconocido, `42501` | La pareja versión–hash debe estar en `terms_versions` (`22023`); toma quién, nombre y rol de la sesión; inserta siempre (cada decisión es una fila) |
| `my_terms_status() returns table (current_version text, decided_version text, accepted boolean, decided_at timestamptz)` | de quien llama | La versión más reciente y la última decisión de quien llama |
| `has_accepted_terms(p_at timestamptz) returns boolean` | de quien llama, `stable` | La última decisión de quien llama con `decided_at ≤ p_at` fue aceptar (cualquier versión: una versión nueva la pide la app, no la base, para no varar lo que ya está en la bandeja) |

### 8.4 Visitas

```sql
-- 20261202020000_oym_visits
create table public.om_visits (
  id uuid primary key,                                   -- del teléfono: un reintento no duplica
  technician_id uuid not null references auth.users (id) on delete restrict,
  technician_name text not null check (char_length(technician_name) between 1 and 120),
  project_id uuid not null references public.projects (id),
  opened_at timestamptz not null,                        -- toque, en el reloj corregido
  client_opened_at timestamptz,                          -- lo que dijo el teléfono, si difiere
  received_at timestamptz not null default now(),        -- primera llegada al servidor
  in_my_regions boolean not null,
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  device_id uuid                                         -- al azar por instalación (onsite_kv)
);
create index om_visits_technician_opened_idx on public.om_visits (technician_id, opened_at desc);
create index om_visits_project_opened_idx on public.om_visits (project_id, opened_at desc);
create index om_visits_opened_idx on public.om_visits (opened_at);
create index om_visits_device_idx on public.om_visits (device_id);

create table public.om_visit_closings (
  visit_id uuid primary key references public.om_visits (id),
  closed_at timestamptz not null,
  client_closed_at timestamptz,
  reason public.om_close_reason not null,
  closed_by uuid references auth.users (id),             -- nulo si la cerró el sistema
  received_at timestamptz not null default now(),
  check ((reason = 'tecnico') = (closed_by is not null))
);
create index om_visit_closings_closed_idx on public.om_visit_closings (closed_at);
create index om_visit_closings_closed_by_idx on public.om_visit_closings (closed_by);

create table public.om_visit_fixes (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  technician_id uuid not null references auth.users (id),
  kind public.om_fix_kind not null,
  status public.om_fix_status not null,
  captured_at timestamptz not null,                      -- corregida: nunca posterior al servidor
  client_captured_at timestamptz,
  received_at timestamptz not null default now(),
  place public.om_place_status not null,                 -- lo dice el teléfono; nunca una posición
  other_project_id uuid references public.projects (id),
  radius_m integer check (radius_m between 100 and 2000),
  mocked boolean,                                        -- nulo: la plataforma no lo dice
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  check (status = 'ok' or place = 'sin_ubicacion'),
  check (other_project_id is null or place in ('otra_granja', 'cerca'))
);
create index om_visit_fixes_visit_captured_idx on public.om_visit_fixes (visit_id, captured_at);
create index om_visit_fixes_technician_captured_idx on public.om_visit_fixes (technician_id, captured_at);
create index om_visit_fixes_other_project_idx on public.om_visit_fixes (other_project_id);
```

RLS (habilitada en la misma migración; sin políticas de escritura; `revoke insert, update, delete, truncate …
from authenticated, anon`):

| Tabla | `select` |
| --- | --- |
| `om_visits` | `technician_id = auth.uid() or public.is_supervisor()` |
| `om_visit_closings` | la de su visita: `exists (select 1 from public.om_visits v where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor()))` |
| `om_visit_fixes` | `technician_id = auth.uid() or public.is_auditor()` (el técnico ve lo suyo, que es solo lo que dijo su teléfono: derecho de acceso; la oficina no). Los `client_*` y el `device_id` de visitas y cierres no se leen por la tabla (privilegios por columna): los leen el autor y auditoría con `visit_claims`; auditoría lee las lecturas con `audit_visit_fixes` |

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `open_visit(p_visit jsonb) returns void` | `is_om_technician()` (si no, `42501` «No eres técnico de O&M.») y términos aceptados a la hora de la visita **o ahora** (si no, `42501` «Falta aceptar los términos.») | Llaves `id`, `projectId`, `openedAt`, `clientOpenedAt`, `platform`, `appVersion`, `deviceId`. Si el id existe y es suyo, no hace nada (con otra granja, `22023`); de otro, `42501`. `clientOpenedAt` ilegible queda vacío; `appVersion` solo se guarda con forma de versión (`1.2.3`, `1.2.3-beta.2+45`), si no es `desconocida`; `deviceId` es un uuid o nada (ilegible o ausente se guarda vacío; nunca rechaza). Una granja que existe, de prueba si y solo si la cuenta es de demostración: un id que no es granja o de la otra clase es `22023`; una granja **desactivada** después de que el teléfono guardó su catálogo sí recibe la visita (una visita no se pierde). `openedAt` posterior a `report_clock() + 10 min` se guarda como `report_clock()` con el original en `client_opened_at`; anterior a 15 días, `22023`. `in_my_regions` según `om_regions` y la regional de la granja (sin regional, `true`). Candado por técnico: cada visita suya abierta y **anterior** (por `(opened_at, id)`) se cierra `siguiente_visita` en la apertura de **su sucesora**; una que llega tarde no cierra nada y espera su propio cierre |
| `close_visit(p_visit_id uuid, p_closed_at timestamptz, p_client_closed_at timestamptz) returns void` | autor de la visita, abierta hace < 15 días | Una vez (la segunda no hace nada, aunque ya la haya cerrado el sistema); `closed_at` = la hora dada, recortada a `report_clock()` y a la apertura de su sucesora, y **nunca antes de `opened_at`**; la afirmación del teléfono queda en `client_closed_at` |
| `record_visit_fixes(p_visit_id uuid, p_fixes jsonb) returns table (stored integer, dropped integer, unknown_farms integer)` | autor, visita de < 15 días | ≤ 50 (`22023`). Cada uno: `id`, `kind`, `capturedAt`, `status`, `place`, `otherProjectId`, `radiusM`, `mocked`, `elapsedMs`, `bootCount`, `autoTime`, `clientCapturedAt`; **cualquier otra llave (una coordenada, una precisión, una distancia) se ignora y no se guarda**. Una hora más de 10 min adelante del servidor es la del servidor, con la afirmación en `client_captured_at`. Solo descarta lo que no se puede guardar (sin `id`, `kind` ni `capturedAt` válidos) y lo de un momento sin términos aceptados. `on conflict (id) do nothing` |

### 8.5 El reporte de la visita

```sql
-- 20261202030000_oym_visit_report
insert into storage.buckets (id, name, public) values ('visit-media', 'visit-media', false);
-- archivos en <visit_id>/<media_id>.<ext>

create table public.om_visit_media (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  kind public.media_kind not null,
  storage_path text not null unique,
  mime text not null check (char_length(mime) <= 80),
  -- Lo que el servidor midió sobre los bytes exactos que almacenó (la foto, ya sin metadatos).
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null check (byte_size > 0),
  duration_s integer check (duration_s between 0 and 180),
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visit_media_visit_idx on public.om_visit_media (visit_id);

create table public.om_media_transcripts (
  media_id uuid primary key references public.om_visit_media (id),
  transcript text not null check (char_length(transcript) <= 20000),
  saved_at timestamptz not null default now()
);

create table public.om_visit_texts (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  body text not null check (char_length(body) <= 4000),
  written_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index om_visit_texts_visit_written_idx on public.om_visit_texts (visit_id, written_at desc);

create table public.om_visit_reviews (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.om_visits (id),
  extraction jsonb check (extraction is null or (jsonb_typeof(extraction) = 'object' and pg_column_size(extraction) <= 32768)),
  covered public.om_visit_point[] not null default '{}',
  removed_items integer not null default 0 check (removed_items >= 0),
  reported_theft boolean not null default false,
  failed boolean not null default false,
  review_ms integer check (review_ms >= 0),
  created_at timestamptz not null default now(),
  check (failed = (extraction is null))
);
create index om_visit_reviews_visit_created_idx on public.om_visit_reviews (visit_id, created_at desc);

create table public.om_visit_posts (
  visit_id uuid primary key references public.om_visits (id),
  project_id uuid not null references public.projects (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);
create index om_visit_posts_project_idx on public.om_visit_posts (project_id);

create table public.om_visit_media_posts (
  media_id uuid primary key references public.om_visit_media (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);
```

RLS: las cinco tablas se leen como su visita (técnico autor o `is_supervisor()`); nadie escribe directo.
`storage.objects` del bucket `visit-media`: `insert` si `public.can_write_visit(((storage.foldername(name))[1])::uuid)`
(autor y visita de < 15 días, `stable`, `security definer`); `select` si autor, `is_supervisor()` o
`is_auditor()`.

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `record_visit_media(p_media jsonb) returns void` | autor, < 15 días | `id`, `visitId`, `kind`, `storagePath` (en la carpeta de su visita, `22023` si no), `mime`, `contentSha256` y `byteSize` (los calcula el servidor; `22023` si no son 64 hex en minúscula y un entero > 0), `durationS`, `capturedAt`, `clientCapturedAt`; repetible, pero el mismo id con otra huella es `22023`; las fotos suben sin su EXIF de GPS |
| `save_visit_transcript(p_media_id uuid, p_transcript text) returns void` | **solo el robot** (`is_reminder_bot()`); el token del técnico, `42501` | Una vez (`on conflict do nothing`); el archivo debe existir |
| `save_visit_text(p_visit_id uuid, p_text_id uuid, p_body text, p_written_at timestamptz) returns void` | autor, < 15 días | Inserta; el último por `written_at` vale |
| `apply_visit_review(p_visit_id uuid, p_extraction jsonb, p_covered public.om_visit_point[], p_review_ms integer) returns void` | **solo el robot**; la visita debe existir y tener < 15 días | Inserta una revisión; calcula `removed_items` (filas `equipos` con `retirado`) y `reported_theft` (`novedades` con `robo` o `faltante`) del propio JSON |
| `record_visit_review_failure(p_visit_id uuid, p_review_ms integer) returns void` | **solo el robot** | Revisión fallida (`extraction` nula); no agrega fila si la última revisión de la visita ya es un fallo de los últimos 10 minutos |
| `visit_for_publish(p_visit_id uuid) returns jsonb` | autor | Visita, cierre, granja (código, nombre, hilo), última revisión, último texto, archivos con transcripción y qué archivos ya salieron |
| `record_visit_post(p_visit_id uuid, p_message_id text) returns text` | **solo el robot** | Inserta una vez; devuelve el id guardado (el primero gana) |
| `record_visit_media_posts(p_media_ids uuid[], p_message_id text) returns void` | **solo el robot** | Una vez por archivo |
| `visits_between(p_from date, p_to date, p_limit integer, p_offset integer) returns table (id uuid, project_id uuid, code text, name text, technician_name text, opened_at timestamptz, closed_at timestamptz, close_reason public.om_close_reason, has_report boolean, motive text, removed_items integer, reported_theft boolean, synced_late boolean, published boolean)` | de quien llama (RLS: la oficina ve todo, el técnico lo suyo) | Por `opened_at` en Bogotá, más nuevas primero; límite 1–100; `synced_late` = llegó > 1 h después de abrir |
| `visit_detail(p_visit_id uuid) returns jsonb` | de quien llama | Lo de `visit_for_publish` sin hilo ni ids de Discord, más `has_report` y `published` |

### 8.6 Alertas, revisión y registro

```sql
-- 20261202040000_oym_alerts
create table public.om_alerts (
  id uuid primary key default gen_random_uuid(),
  rule public.om_alert_rule not null,
  severity public.om_alert_severity not null,
  subject_id uuid not null,            -- la visita; o el punto o la granja en las reglas de granja
  visit_id uuid references public.om_visits (id),
  project_id uuid references public.projects (id),
  technician_id uuid references auth.users (id),
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 4096),
  raised_at timestamptz not null default now(),
  unique (rule, subject_id)            -- una alerta por regla y sujeto: un reintento no duplica
);
create index om_alerts_raised_idx on public.om_alerts (raised_at desc);
create index om_alerts_visit_idx on public.om_alerts (visit_id);
create index om_alerts_project_idx on public.om_alerts (project_id);
create index om_alerts_technician_raised_idx on public.om_alerts (technician_id, raised_at desc);

create table public.om_alert_posts (
  alert_id uuid primary key references public.om_alerts (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);

create table public.om_alert_reviews (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.om_alerts (id),
  verdict public.om_alert_verdict not null,
  note text not null check (char_length(trim(note)) between 3 and 1000),
  reviewed_by uuid not null references auth.users (id),
  reviewed_by_name text not null check (char_length(reviewed_by_name) between 1 and 120),
  reviewed_at timestamptz not null default now()
);
create index om_alert_reviews_alert_reviewed_idx on public.om_alert_reviews (alert_id, reviewed_at desc);
create index om_alert_reviews_reviewed_by_idx on public.om_alert_reviews (reviewed_by);

create table public.om_ledger (
  seq bigint generated always as identity primary key,
  table_name text not null,
  row_id text not null,
  row_hash text not null check (row_hash ~ '^[0-9a-f]{64}$'),
  prev_hash text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
```

RLS: `om_alerts`, `om_alert_posts` y `om_alert_reviews` se leen solo con `is_auditor()`; `om_ledger` con
`is_auditor()`; nadie escribe directo.

| Firma | Quién | Qué hace |
| --- | --- | --- |
| `evaluate_visit_alerts(p_visit_id uuid) returns table (alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, technician_name text, project_code text, project_name text, opened_at timestamptz, detail jsonb)` | solo `is_reminder_bot()` | Aplica las reglas de visita de la sección 10 a esa visita, inserta las que falten (`on conflict do nothing`) y devuelve las `alta` y `media` aún sin publicar |
| `sweep_om_visits(p_now timestamptz) returns table (visit_id uuid)` | robot | Cierra (`automatico`, a `opened_at + 12 h`) las abiertas hace más de 12 h; aplica las reglas de granja (`punto_dudoso`, `granja_sin_punto`); devuelve las visitas a evaluar (cerradas en las últimas 26 h y las recién cerradas) |
| `record_om_alert_post(p_alert_id uuid, p_message_id text) returns void` | robot | Una vez |
| `om_day_summary(p_date date) returns table (visits integer, alta integer, media integer, baja integer)` | robot o auditor | Para el resumen diario |
| `om_alerts_between(p_from date, p_to date, p_open_only boolean, p_limit integer, p_offset integer) returns table (id uuid, rule public.om_alert_rule, severity public.om_alert_severity, raised_at timestamptz, visit_id uuid, project_code text, project_name text, technician_name text, detail jsonb, verdict public.om_alert_verdict, reviewed_by_name text, reviewed_at timestamptz)` | `is_auditor()` | `p_open_only` = sin revisión; primero `alta`, luego más nuevas; límite 1–100 |
| `visit_audit(p_visit_id uuid) returns jsonb` | `is_auditor()` | Visita, cierre, lecturas con veredicto, alertas con sus revisiones, revisiones de Claude (todas), dispositivo, versión, recepción, desfase de reloj. En OyM 2, la presencia de ese técnico ± 2 h la da una función **nueva**, `presence_audit(p_visit_id uuid) returns jsonb`; `visit_audit` no se reemplaza |
| `review_om_alert(p_alert_id uuid, p_verdict public.om_alert_verdict, p_note text) returns void` | `is_auditor()` | Inserta una revisión (la última vale; las anteriores quedan) |
| `verify_om_ledger() returns table (ok boolean, checked bigint, broken_at bigint)` | auditor o robot | Recalcula la cadena desde el principio |
| `om_ledger_head() returns table (seq bigint, hash text)` | auditor o robot | El último eslabón |

**Cadena de hashes** (`om_ledger_append()`, disparador `after insert` en `terms_acceptances`, `om_farm_points`,
`om_visits`, `om_visit_closings`, `om_visit_fixes`, `om_visit_media`, `om_media_transcripts`, `om_visit_texts`,
`om_visit_reviews`, `om_alerts`, `om_alert_reviews` y, en OyM 2, `om_presence_events` y `om_face_checks`):
`row_hash = sha256(to_jsonb(new)::text)`; con candado `pg_advisory_xact_lock(hashtextextended('om_ledger', 0))`,
`prev_hash` = el último `hash` (64 ceros al empezar) y `hash = sha256(prev_hash || table_name || row_id ||
row_hash)`. Se usa la `sha256()` de Postgres (≥ 11), sin extensiones. El robot publica la cabeza cada día en el
canal privado: esa copia fuera de la base es lo que delata una reescritura completa de la cadena.

**Inmutabilidad** (`om_forbid_change()`, disparador `before update or delete` por fila y `before truncate`
por sentencia en todas las tablas de arriba y en `om_ledger`): «Este registro no se cambia ni se borra.»
(`42501`). Corre también para el dueño de las tablas. Límite honesto en 12.2.

---

## 9. Servidor (Nitro, `web/server/`)

Reglas de siempre: el handler valida, llama al repositorio o al caso de uso y responde; las consultas solo en
`web/server/utils/visits-repository.ts` y `terms-repository.ts`; cada handler empieza por
`event.context.requirePermission(...)` (`endpoints.guard.test.ts` lo exige); errores por `apiError`/
`normalizeError`; la sesión del usuario (cookies o `Authorization: Bearer`, T1.1) y nunca `service_role`.

### 9.1 Rol y permisos

- `UserRole.OM_TECHNICIAN = 'tecnico_oym'` (`web/app/types/user.ts`), etiqueta «Técnico de O&M».
- `User.auditor?: boolean` ← `app_metadata.auditor === true` en `toUser` (`web/server/utils/auth-api.ts`), igual
  que `nativeReport`.
- Permisos nuevos (`web/app/config/permissions.ts`), cada uno con su consumidor:

| Permiso | Para qué | Roles |
| --- | --- | --- |
| `terms:accept` | Leer y decidir sobre los términos | Todos los roles de la app |
| `visits:create` | Granjas, abrir, ubicar, contar, cerrar, publicar | `tecnico_oym` |
| `visits:read` | Ver visitas y sus reportes | `admin`, `coordinador`, `calidad` |
| `visits:audit` | Integridad (la base exige además `is_auditor()`; sin bandera, 403 «Esta vista es solo para auditoría.») | `admin`, `coordinador`, `calidad` |

`tecnico_oym` = `['terms:accept', 'visits:create', 'usage:write']`. No tiene `projects:read` ni
`reports:create`: nunca ve obras, reportes ni tablero, y no manda puntos de ubicación al abrir.

### 9.2 Endpoints

Esquemas zod en `web/app/features/visits/schemas.ts` y `web/app/features/terms/schemas.ts` (compartidos con la
app nativa). `Guid = z.guid()`, `IsoDateTime = z.iso.datetime({ offset: true })`.

| Método y ruta | Permiso | Cuerpo / consulta | Respuesta |
| --- | --- | --- | --- |
| `GET /api/terms` | `terms:accept` | — | `TermsStatus = { version: string; required: boolean; text: string; decision: { version: string; accepted: boolean; decidedAt: string } \| null }` |
| `POST /api/terms` | `terms:accept` | `TermsDecisionSchema = z.object({ version: z.literal(TERMS_VERSION), accepted: z.boolean(), platform: z.enum(ClientPlatform), appVersion: z.string().min(1).max(40), clientDecidedAt: IsoDateTime })` | 204. El servidor calcula el hash del texto de esa versión |
| `GET /api/visits/farms` | `visits:create` | `If-None-Match` opcional | `VisitableFarm[]` (≤ 500; catálogo para guardar en el teléfono) con `ETag` (hash del catálogo servido) y `Vary: Authorization, Cookie`; con la misma versión, 304 sin cuerpo. La base registra la descarga (`fetch_visitable_farms()`, §8.2: una fila por técnico y versión cada 10 min) |
| `POST /api/visits` | `visits:create` | `VisitOpenRequestSchema = z.object({ id: Guid, projectId: Guid, openedAt: IsoDateTime, clientNow: IsoDateTime.optional().catch(undefined), platform: z.enum(ClientPlatform), appVersion: z.string().max(40).regex(<la forma de versión de la base>).optional().catch(undefined), deviceId: Guid.optional().catch(undefined) })`: una versión o un id del teléfono ilegibles se guardan vacíos (`desconocida` / nulo), nunca rechazan la visita | 204. Corrige `openedAt` con `correctedCapturedAt`; después, sin esperar, `checkVisitAlerts` |
| `POST /api/visits/[id]/fixes` | `visits:create` | `z.object({ fixes: z.array(z.unknown()).min(1).max(50), clientNow: IsoDateTime.optional().catch(undefined) })`; el handler lee cada elemento con `VisitFixSchema = z.object({ id: Guid, kind: z.enum(FixKind), status: z.enum(FixStatus).catch(NO_READING), capturedAt: IsoDateTime, place: z.enum(PlaceStatus).catch(UNKNOWN), otherProjectId, radiusM (100–2000), mocked, elapsedMs, bootCount, autoTime })`: las afirmaciones del teléfono ilegibles quedan vacías; un elemento sin `id`, `kind` o `capturedAt` legibles se descarta y se cuenta en `dropped`, nunca rechaza el lote | `{ stored: number; dropped: number; unknownFarms: number }` |
| `POST /api/visits/[id]/media` | `visits:create` | multipart: `id`, `kind`, `capturedAt`, `clientNow`, `durationS` (opcional), `file` (mismos tipos y tope que el reporte, `MAX_MEDIA_BYTES`) | 204 |
| `PUT /api/visits/[id]/text` | `visits:create` | `z.object({ id: Guid, text: z.string().max(4000), writtenAt: IsoDateTime.optional(), clientNow: IsoDateTime.optional() })` (el campo del cuerpo es `text`; la columna sigue siendo `body`; `writtenAt` y `clientNow` son opcionales y tolerantes: uno que no se puede leer es la hora del servidor) | 204 |
| `POST /api/visits/[id]/review` | `visits:create` | — | `VisitReviewOutcome = { status: ReviewStatus; covered: VisitPoint[]; missing: VisitPoint[]; inaudible: boolean }` |
| `POST /api/visits/[id]/close` | `visits:create` | `z.object({ closedAt: IsoDateTime.optional().catch(undefined), clientNow: IsoDateTime.optional().catch(undefined) })` (sin `closedAt` legible, la base cierra a su `now`) | 204 |
| `POST /api/visits/[id]/publish` | `visits:create` | — | `{ outcome: VisitPublishOutcome }` (`published`, `already_published`, `no_channel`); después, sin esperar, `checkVisitAlerts` |
| `GET /api/visits` | `visits:read` | `from`, `to` (`CalendarDateSchema`, ≤ 31 días), `page` | `Page<VisitRow>` (`{ items; hasMore }`, 50 por página) |
| `GET /api/visits/[id]` | `visits:read` | — | `VisitDetail` |
| `GET /api/visits/[id]/media/[mediaId]` | `visits:read` | — | el archivo (RLS decide) |
| `GET /api/integrity/alerts` | `visits:audit` | `from`, `to`, `open` (`'1'`), `page` | `Page<AlertRow>` |
| `GET /api/integrity/visits/[id]` | `visits:audit` | — | `VisitAudit` |
| `POST /api/integrity/alerts/[id]/review` | `visits:audit` | `z.object({ verdict: z.enum(AlertVerdict), note: z.string().trim().min(3).max(1000) })` | 204 |
| `GET /api/integrity/ledger` | `visits:audit` | — | `{ head: { seq: number; hash: string } \| null; ok: boolean; checked: number; brokenAt: number \| null }` |
| `GET /api/assignments/technicians` | `assignments:manage` | `page` | `Page<OmTechnician>` |
| `PUT /api/assignments/technicians/[id]` | `assignments:manage` | `z.object({ regions: z.array(z.enum(Region)).max(3) })` | 204 |
| `GET /api/assignments/farm-points` | `assignments:manage` | `page` | `Page<ManagedFarmPoint>` |
| `PUT /api/assignments/farm-points/[id]` | `assignments:manage` | `z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radiusM: z.number().int().min(100).max(2000), reason: z.string().trim().min(3).max(300) })` | 204 |
| `POST /api/presence-events` (OyM 2) | `visits:create` | `z.object({ events: z.array(PresenceEventSchema).min(1).max(50), clientNow: IsoDateTime })` | `{ saved: number }` |
| `POST /api/visits/[id]/face-check` (TOyM.21) | `visits:create` | `z.object({ verdict: z.enum(FaceCheck), checkedAt: IsoDateTime, clientNow: IsoDateTime })` | 204 |
| `GET /cron/oym-sweep` | `Authorization: Bearer <CRON_SECRET>` | — | `{ closed; evaluated; posted }` |

### 9.3 Casos de uso

- `web/server/utils/visit-review.ts` — como `report-review.ts`, con `VISIT_EXTRACTION_SYSTEM_PROMPT`,
  `visitExtractionPrompt`, `parseVisitExtraction` (`web/app/features/visits/extraction.ts`, puro) y
  `buildVisitReviewOutcome` (`review.ts`). `ensureTranscripts` y `createDownloader` de `report-media.ts`
  pasan a recibir sus puertos (`download`, `saveTranscript`) en vez de importar el repositorio de reportes:
  segundo consumidor, misma lógica, misma prueba.
- `web/server/utils/publish-visit.ts` — publica la visita en el hilo de su granja (9.4).
- `web/server/utils/visit-alerts.ts` — `checkVisitAlerts(event, visitId)`: inicia sesión como el robot
  (`botSession`), llama a `evaluate_visit_alerts`, publica cada alerta nueva en el canal privado, la registra y
  cierra la sesión. Corre con `event.waitUntil` y **nunca** hace fallar la petición del técnico: un error va a
  `logger.error('oym-alerts', err)` y el barrido del día lo recoge. Solo se llama al abrir y al publicar (dos
  inicios de sesión del robot por visita).
- `web/server/utils/sweep-visits.ts` — el barrido diario (`/cron/oym-sweep`, `30 10 * * *` UTC = 5:30 a. m. de
  Bogotá): `sweep_om_visits`, evalúa cada visita devuelta, publica las nuevas `alta`/`media`, y un resumen con
  las `baja` del día anterior y la cabeza de la cadena.
- `web/server/utils/sync-solarverso.ts` — después de `applySolarversoSync`, `applyOperatingFarms` con la misma
  sesión.

### 9.4 Discord

**Visita, en el hilo de la granja** (`formatVisitMessage`, `web/app/features/visits/discord-message.ts`, puro;
`plain()` de Klima para lo dictado; ≤ 2.000 caracteres, recortando primero las listas más largas con «…
(completo en Klima Onsite)»). Un mensaje por visita, al publicar (después de cerrarla), con la llave
`visit:{id}`; los archivos debajo, de a 10, con `visit-media:{ids}`. **Nunca lleva ubicación.**

```
🛠️ **Visita de O&M** · 0054 · Magangué Occidente
Juan Pérez · lunes 1 de diciembre · 8:12 a. m. – 10:47 a. m. (2 h 35 min)
**A qué vino:** Correctivo — el inversor 2 no arrancaba
**Qué hizo**
• ✅ Cambió el fusible del string 4
• 🔜 Revisar el string 7
**Qué encontró**
• ⚠️ Faltante: 12 m de cable de 6 mm (bandeja norte)
**Equipos y materiales**
• ↘️ Retiró: 2 × módulo de 550 W → bodega Sincelejo
• ↗️ Instaló: 1 × fusible de 15 A
**Quién más estaba:** 2 personas: electricista de Acme; vigilante
```

«Quién más estaba» dice **solo rol y empresa, nunca nombres** («2 personas: electricista de Acme; vigilante»; «una
persona» si no se dijo ni rol ni empresa): el hilo lo leen muchos y un nombre pondría a un tercero delante de todos. Los
nombres quedan en la revisión guardada, para las vistas de oficina y auditoría. Glifos: ✅ hecho · 🔜 pendiente · ⚠️ daño o faltante · 🚨 robo o vandalismo · ↘️ retirado · ↗️ instalado · ↔️
trasladado. Sin extracción: la transcripción o «(solo audio)». Sin nada: «Sin reporte.». Cerrada sola: la hora
de salida dice «(se cerró sola)». Archivos: «📎 Visita · 8:12 a. m. · Juan Pérez». Granja sin hilo: no sale
(`no_channel`) y la visita queda para la oficina.

**Alerta, en el canal privado** (`NUXT_DISCORD_SECURITY_CHANNEL_ID`, `runtimeConfig.discordSecurityChannelId`,
privado; vacío = no se publica y nada falla):

```
🚨 **Alerta O&M · alta** — Lejos de la granja
Juan Pérez · 0054 · Magangué Occidente · visita del lunes 1 de diciembre, 8:12 a. m.
Abrió fuera del radio de la granja.
Revísala en Klima Onsite → Integridad.
```

Sin coordenadas en Discord. **Resumen diario**, 5:30 a. m.:

```
🧾 **O&M · lunes 1 de diciembre:** 14 visitas · alertas: 2 altas, 3 medias, 4 bajas.
Bajas: 3 × Llegó tarde al servidor, 1 × Fuera de su zona.
Registro: #1.284 · 9f2c…e1a0
```

---

## 10. Alertas

Una alerta es **una pregunta para auditoría, no una prueba ni una sanción**. Las reglas viven en la base
(`evaluate_visit_alerts`, `sweep_om_visits`), con estos valores, nombrados en comentarios del SQL y fijados por
las pruebas de acceso en sus bordes:

| Constante | Valor |
| --- | --- |
| `OM_MAX_ACCURACY_M` | 500 m |
| `OM_DEFAULT_RADIUS_M` · `OM_MIN_RADIUS_M` · `OM_MAX_RADIUS_M` | 300 · 100 · 2.000 m |
| `OM_FAR_MARGIN_M` | 250 m |
| `OM_OPEN_DAYS` | 15 días (recibir datos de una visita) |
| `OM_REPORT_GRACE_HOURS` | 2 h |
| `OM_AUTO_CLOSE_HOURS` | 12 h |
| `OM_LONG_VISIT_HOURS` | 8 h |
| `OM_NIGHT_FROM_HOUR` · `OM_NIGHT_UNTIL_HOUR` | 20 · 5 (Bogotá) |
| `OM_WORK_FROM_HOUR` · `OM_WORK_UNTIL_HOUR` | 6 · 18 (Bogotá, lunes a sábado) |
| `OM_CLOCK_ALERT_MINUTES` | 10 min |
| `OM_LATE_FLAG_HOURS` · `OM_LATE_ALERT_HOURS` | 1 h · 24 h |
| `OM_DOUBTFUL_POINT_VISITS` · `OM_DOUBTFUL_POINT_SPREAD_M` · `OM_DOUBTFUL_POINT_DAYS` | 3 visitas de ≥ 2 técnicos · 300 m · 30 días |
| `OM_PRESENCE_MIN_MINUTES` (OyM 2) | 10 min |

| Regla (`AlertRule`) | Etiqueta | Condición exacta | Severidad |
| --- | --- | --- | --- |
| `sin_reporte` | «Visita sin reporte» | Cerrada, `closed_at + 2 h < now`, sin audio, foto ni texto | alta |
| `sin_cerrar` | «Visita sin cerrar (se cerró sola)» | Cierre `automatico` | media |
| `lejos_de_la_granja` | «Lejos de la granja» (pendiente de enmienda: ahora, `fuera`) | Alguna lectura `apertura` o `cierre` en `fuera`. **Alta** si ninguna lectura de la visita fue `en_granja`; **media** si alguna lo fue | alta / media |
| `en_otra_granja` | «En otra granja» | Lectura `apertura` o `cierre` en `otra_granja` y ninguna `en_granja` | media |
| `sin_ubicacion` | «Sin ubicación» (pendiente de enmienda) | Ninguna lectura de la visita con `place` en `en_granja`, `cerca`, `fuera` u `otra_granja` (detalle: `sin_permiso`, `gps_apagado`, `sin_lectura` o precisión mala) | media |
| `visita_larga` | «Visita muy larga» | `closed_at − opened_at > 8 h` (y no `automatico`) | baja |
| `fuera_de_horario` | «Fuera de horario» | `opened_at`, `closed_at` o una lectura entre las 20:00 y las 5:00 → **alta**; si no, en domingo o entre 5:00–6:00 / 18:00–20:00 → **media** | alta / media |
| `reloj_corrido` | «Reloj del teléfono corrido» | Algún `client_*` a más de 10 min de su hora corregida, o `auto_time = false` | media |
| `enviada_tarde` | «Llegó tarde al servidor» | `received_at − opened_at > 24 h` | baja |
| `material_retirado` | «Material retirado» | Última revisión con `removed_items > 0` | media |
| `robo_reportado` | «Robo o faltante reportado» | Última revisión con `reported_theft` | alta |
| `fuera_de_su_zona` | «Fuera de su zona» | `in_my_regions = false` | baja |
| `ubicacion_simulada` | «Ubicación simulada» | Alguna lectura con `mocked = true` | alta |
| `punto_cambiado` | «Punto de granja cambiado» | Cada fila nueva de `om_farm_points` (sujeto: el punto) | media |
| `punto_dudoso` | «¿Punto de la granja equivocado?» (pendiente de enmienda: sin distancias ni precisión no se puede medir la dispersión; se re-planea en TOyM.7) | En 30 días, ≥ 3 visitas de ≥ 2 técnicos con `apertura` en `fuera` (sujeto: el punto efectivo, o la granja si es el de Solarverso) | media |
| `granja_sin_punto` | «Granja sin punto» | Visita a una granja sin punto (sujeto: la granja) | baja |
| `presencia_sin_visita` (OyM 2) | «En la granja sin visita» | `llegada`…`salida` en una granja con ≥ 10 min dentro y ninguna visita suya abierta que se cruce. **Baja** si otro técnico tenía visita abierta en esa granja (cuadrilla o carro compartido); si no, **alta** | alta / baja |
| `permiso_retirado` (OyM 2) | «Permiso de ubicación retirado» | Evento `permiso` que pasa de `siempre` a otra cosa | media |
| `cara_no_coincide` (TOyM.21) | «La cara no coincide» | Veredicto `no_coincide` | alta |
| `sin_cara` (TOyM.21) | «Visita sin verificar la cara» | `omitida`, `sin_perfil` o `no_disponible` | media |

**Entrega.** `alta` y `media`: al canal privado en cuanto se evalúan (al abrir, al publicar y en el barrido).
`baja`: solo en el resumen diario. Todas: en «Integridad». Las visitas a granjas de prueba se evalúan pero
nunca se publican (ni en el canal ni en el resumen). Cuando un `lejos` cae en una granja con
`punto_dudoso` abierto, el mensaje agrega «Ojo: el punto de esta granja puede estar mal.».

**Quién las recibe (decisión 10):** un canal privado de Discord, `#oym-seguridad`, con el dueño y, como
máximo, dos personas que él nombre de gerencia o jurídica — **nadie de O&M ni de su línea de mando**, y ningún
líder regional. Las mismas personas reciben `auditor: true`.

---

## 11. Oficina y auditoría en la app nativa

Componentes Jornada, pestañas de la oficina (UX §4.15, T5.1): texto ≥ 18 sp en teléfono, ≥ 16 sp en tablas de
tableta; tableta con lista y detalle lado a lado.

**Pestaña «Visitas»** (`visits:read`; la agrega TOyM.19 a `OfficeTabs`)

```
│ Visitas de O&M                         │ 24
│ ‹ Día anterior   Lunes 1 de diciembre   Día siguiente › │
│ ┌────────────────────────────────────┐ │
│ │ 0054 · Magangué Occidente          │ │ 20 negrita
│ │ Juan Pérez · 8:12–10:47 a. m.      │ │ 18
│ │ (2 h 35 min)                       │ │
│ │ A qué vino: Correctivo — el        │ │ 18
│ │ inversor 2 no arrancaba            │ │
│ │ [Retiró material] [Enviada después]│ │ chips 18, ícono + palabra
│ └────────────────────────────────────┘ │
```

Chips: «Abierta», «Sin reporte», «Retiró material», «Robo o faltante», «Enviada después», «Sin publicar», «Se
cerró sola». Vacío: «Nadie abrió visitas este día.» Detalle: el mensaje entero (como Discord, sin recortar),
fotos y «Oír audio 1 (0:42)». **Ninguna ubicación.**

**Más → «Integridad»** (`visits:audit` y bandera; sin bandera: «Esta vista es solo para auditoría.»)

```
│ Integridad O&M                         │ 24
│ Una alerta es una pregunta, no una     │ 18 tintaSuave, siempre visible
│ prueba.                                │
│ [ Sin revisar | Todas ]                │ 56
│ ▲ Alta · Lejos de la granja            │ 20 (ícono + palabra, nunca solo color)
│   Juan P. · 0054 · lun 1 dic, 8:12 a. m.│ 18
│ ● Media · Material retirado            │
│   Ana R. · 0061 · lun 1 dic, 2:30 p. m. │
```

Detalle de una visita (`VisitAuditScreen`):

- «Abrió 8:12 a. m. · fuera de la granja» / «Cerró 10:47 a. m. · en la granja» / «Durante: 3 lecturas, todas en la
  granja» / «Cerró: sin ubicación (sin permiso)». (Sin distancias ni precisión: el teléfono dice el lugar.)
- «Llegó al servidor 9 h después» · «Hora del teléfono: 18 min atrasada» · «Ubicación simulada: sí» (solo si
  lo es) · «Teléfono: Android · app 1.7.0 · equipo 3f2a…» · «Primera visita desde este teléfono» (si el
  `device_id` es nuevo para él) · «Este teléfono también lo usó: Ana R.» (si el `device_id` aparece con otro
  técnico).
- Las alertas de la visita y su historia de revisiones (sin mapa: no hay posición que mostrar).
- Revisar: «¿Qué concluyes?» con «Justificada», «Sospechosa», «Falsa alarma» (56 dp), «Qué encontraste (queda
  en el registro y no se puede borrar)», «GUARDAR». Sin nota no se guarda.
- Pie: «Registro íntegro hasta el #1.284.» o, si `verify_om_ledger` falla, «El registro no cuadra desde el
  #812. Avisa a jurídica.» (franja de aviso).

**Más → «Asignaciones» → «Técnicos de O&M» y «Puntos de las granjas»** (`assignments:manage`)

- Técnicos: «Juan Pérez» / «Zonas: Sucre, Córdoba, Atlántico y Bolívar» / «Aceptó los términos el 1 dic.»
  («No aceptó», «Sin responder») / «Última visita: hoy 8:12 a. m.»; editar zonas con las casillas de
  `REGION_LABELS` y «Guardar». Primero los que no tienen zona.
- Puntos: «0054 · Magangué Occidente» / «Punto de Solarverso» o «Corregido por Yacob L. el 1 dic.» / «Corregir
  punto» → «Latitud», «Longitud», «Radio (m)» (300), «Por qué lo cambias», «Ver en el mapa», «GUARDAR PUNTO» →
  «¿Guardar el punto nuevo?» / «Desde ahora las visitas a 0054 se comparan con este punto. Las anteriores no
  cambian.» / «Guardar» / «Revisar». Primero las que no tienen punto.

Hasta que existan estas pantallas (dependen de la F5), la oficina lee las visitas en los hilos de Discord y
auditoría en el canal privado y con las consultas de `web/docs/operacion.md` (TOyM.10).

---

## 12. Registro inmutable y retención

### 12.1 Qué se guarda y por cuánto

| Dato | Tiempo | Después |
| --- | --- | --- |
| Lecturas (`om_visit_fixes`: solo el hecho del lugar, nunca una posición; `om_presence_events`) y descargas del catálogo de granjas (`om_catalog_fetches`: quién, cuándo y qué versión; sin posición ni cadena) | 24 meses (`OM_FIX_RETENTION_MONTHS`) | Se borran por una función de purga del robot; la cadena conserva solo hashes |
| Visitas, cierres, textos, archivos, transcripciones, revisiones, publicaciones | 5 años (historia de mantenimiento de cada granja) | Igual |
| Alertas y revisiones | 24 meses; las que tengan una revisión «sospechosa» sin una posterior, hasta que auditoría la cierre | Igual |
| Decisiones sobre los términos | Mientras se guarde cualquier dato de esa persona, + 2 años | — |
| `om_ledger` | Indefinido (solo hashes e ids) | — |

La purga se diseña ahora y se construye antes de que venza el primer plazo (diciembre de 2028): una
migración reemplaza `om_forbid_change()` para dejar borrar **solo** dentro de `purge_om_data(p_now)` (robot,
con `set local klima.om_purge = 'on'`), y deja una fila en el registro por cada lote. Construirla hoy sería una
abstracción sin consumidor.

### 12.2 Límites honestos del registro

- El dueño de la base (el rol `postgres` del proyecto de Supabase) puede desactivar un disparador y cambiar
  una fila. No hay forma de impedirlo dentro de la misma base. Lo que el diseño garantiza es que **se note**:
  `verify_om_ledger` encuentra el eslabón roto, y si alguien reescribe la cadena entera, la cabeza publicada cada
  día en Discord ya no coincide.
- **Cada lugar es la palabra del propio teléfono** (se calcula allí y no se guarda ninguna posición): prueba débil.
  Se corrobora con las horas del servidor, la asistencia y fuentes de fuera; un teléfono manipulado puede mentir.
- Para usarlo como prueba (cadena de custodia), jurídica define el procedimiento de exportación: consulta,
  hash del archivo exportado y acta. El diseño entrega los datos y su verificación, no el procedimiento.

---

## 13. Términos y condiciones: texto exacto (versión 2026-12-01)

Vive en `web/app/features/terms/text.ts` como `TERMS_TEXT` (un solo documento para todos los roles; su hash
SHA-256 va a `terms_versions`). Los valores entre llaves los llena jurídica **antes** de publicarlo; una prueba
impide desplegar con llaves sin llenar. La app muestra primero, en la caja, la cláusula del rol de la persona.

> **Términos y condiciones de Klima Onsite**
> Versión del 1 de diciembre de 2026
>
> Klima Onsite es la app de SOLENIUM S.A.S. (NIT {NIT}) para el trabajo en las obras y granjas solares:
> reportes de obra, visitas de operación y mantenimiento (O&M), avisos de la oficina y asistencia. Aquí te
> contamos qué datos tuyos usamos, para qué, quién los ve, cuánto tiempo los guardamos y qué derechos tienes.
>
> **1. Qué datos usamos.** Tu nombre, tu correo y tu rol en la empresa. Lo que grabas, escribes y fotografías
> en la app. La hora de cada cosa, según la app y según tu teléfono. El sistema del teléfono, la versión de la
> app y un número al azar que identifica este teléfono para la app.
>
> **2. Tu ubicación.**
>
> *Si eres técnico de O&M:* Klima Onsite lee la ubicación de tu teléfono solo en estos momentos: cuando abres
> una visita, cada 10 minutos mientras la visita está abierta y tienes la app en pantalla, y cuando la cierras.
> Si lo permites, la app también sabe cuándo llegas a una granja de la empresa y cuándo sales de ella, aunque
> la app esté cerrada; para eso el teléfono vigila solo las granjas, no tu camino. Fuera de esos momentos no
> la lee: no sigue tu recorrido ni sabe dónde estás en tu casa o en tu tiempo libre. Guardamos también si el
> teléfono tenía la ubicación apagada o sin permiso, si la ubicación parecía simulada y si la hora del teléfono
> no cuadra con la nuestra. La usamos para comprobar que cada visita se hizo en la granja que dice y cuánto
> duró, y para cuidar los equipos de las granjas. Si algo no cuadra —por ejemplo, una visita lejos de la
> granja, de noche o sin reporte—, lo revisa un grupo de máximo tres personas de la empresa, que puede pedirte
> que lo expliques; una alerta no es una sanción, y antes de cualquier decisión se te escucha. Tu jefe y la
> oficina ven tus visitas y tus reportes, no tus puntos de ubicación. La app no te vuelve a mostrar nada de
> esto en pantalla, pero tu teléfono sí puede avisarte que la usa: un ícono, un mensaje del sistema o una
> pregunta para seguir permitiéndolo. Es normal y no lo escondemos.
>
> *Si eres residente de obra o tienes una obra asignada:* Klima Onsite lee la ubicación de tu teléfono cuando
> abres la app (como máximo una vez cada 10 minutos) y mientras grabas o tomas fotos de un reporte, para saber
> si el reporte se hizo en la obra. Solo la oficina lo ve. Con la app cerrada no la lee.
>
> *Si trabajas en la oficina sin obra asignada:* Klima Onsite no lee tu ubicación.
>
> *Asistencia con tu cara:* tiene su propia autorización, que firmas en la asistencia. Tu cara no sale del
> teléfono hacia Klima Onsite.
>
> **3. Para qué.** Para organizar y comprobar el trabajo de obra y de O&M; publicar reportes y visitas en los
> canales internos de la empresa; proteger los equipos y materiales de las granjas e investigar faltantes; y
> mejorar la app.
>
> **4. Quién los ve.** La oficina (ingenieros de proyectos, coordinación, calidad y líderes regionales de su
> zona) ve reportes y visitas. El grupo de auditoría (máximo tres personas nombradas por la gerencia) ve
> ubicaciones y alertas. Nos ayudan proveedores que guardan o procesan datos por nosotros, algunos fuera de
> Colombia: Supabase (base de datos), Vercel (servidor), Discord (canales internos), Groq (convierte el audio
> en texto) y Anthropic (ordena el texto del reporte). Nadie más, salvo una autoridad con orden legal.
>
> **5. Cuánto tiempo.** La ubicación, 24 meses. Los reportes y las visitas, 5 años. Si una revisión está
> abierta, lo necesario para cerrarla. Tu respuesta a estos términos, mientras guardemos datos tuyos.
>
> **6. Tus derechos.** Puedes conocer, actualizar y corregir tus datos; pedir prueba de esta autorización;
> saber cómo los usamos; pedir que se borren o retirar tu autorización cuando no haya un deber legal o
> contractual de guardarlos; y quejarte ante la Superintendencia de Industria y Comercio. Escribe a
> {CORREO_DATOS}. La política completa está en {URL_POLITICA}. En la app: menú → «Términos y datos».
>
> **7. Si no aceptas.** Si eres técnico de O&M, sin esta autorización no puedes usar Klima Onsite como
> técnico de O&M, porque la app necesita registrar tus visitas así. Habla con tu jefe o con gestión humana.
>
> **8. Cambios.** Si estos términos cambian, la app te muestra la versión nueva una vez y te pide aceptarla.

Botones: «ACEPTO» y «No acepto», con la línea «Al tocar ACEPTO autorizas a SOLENIUM S.A.S. a tratar tus datos
como dice este texto.» encima.

**Alcance por rol (decisión 6):** en esta fase la pantalla es **obligatoria solo para `tecnico_oym`**
(`TERMS_REQUIRED_ROLES = [UserRole.OM_TECHNICIAN]`). Residentes y oficina reciben el mismo documento cuando el
dueño y jurídica lo decidan, agregando su rol a esa lista, con dos reglas ya diseñadas: (1) para quien
reporta, la pantalla **nunca** aparece con una captura en curso ni con reportes por enviar, y la bandeja sigue
enviando mientras tanto (nada en la decisión toca la corrida); (2) un residente que no acepta sigue
reportando, pero el teléfono deja de leer su ubicación (sus reportes salen «Sin ubicación» y no manda puntos),
porque el reporte es su trabajo y la ubicación no es indispensable para él.

---

## 14. Ley y proporcionalidad

### 14.1 Marco

- **Ley 1581 de 2012** y su reglamentación (Decreto 1377 de 2013, compilado en el Decreto 1074 de 2015):
  la autorización debe ser **previa, expresa e informada**, y hay que poder probarla (de ahí `terms_acceptances`
  con versión, hash del texto, hora del servidor y plataforma). Principios que el diseño aplica: finalidad
  (sección 13.3), libertad (puede no aceptar; se guarda), transparencia (texto claro, menú «Términos y datos»),
  acceso restringido (oficina sin ubicación, auditoría ≤ 3), seguridad (RLS, cadena de hashes), temporalidad
  (sección 12.1).
- **Constitución, artículo 15** (intimidad) y **29** (debido proceso; es nula la prueba obtenida con violación
  del debido proceso). **Código Sustantivo del Trabajo**: las medidas de control van en el reglamento interno
  o en una política entregada, y una sanción exige escuchar a la persona (de ahí «una alerta no es una sanción»).
- **Transferencia internacional**: Supabase, Vercel, Discord, Groq y Anthropic guardan o procesan fuera de
  Colombia; ya ocurre con los reportes de hoy. Jurídica lo valida.

### 14.2 Por qué no se rastrea a escondidas

1. **Exposición legal.** Tratar datos de ubicación sin autorización expone a sanciones de la SIC (Ley 1581,
   artículo 23) y a demandas laborales.
2. **Prueba que no sirve.** Lo obtenido violando la intimidad o el debido proceso puede quedar por fuera en un
   proceso penal o disciplinario: justo cuando más se necesita.
3. **Las tiendas no lo permiten.** Google Play exige divulgación destacada y declaración para la ubicación en
   segundo plano; iOS muestra el uso y vuelve a preguntar. Una app que lo esconda se retira de la tienda.
4. **Mide el teléfono, no a la persona.** Quien sabe que lo siguen deja el teléfono en la casa o en el carro;
   quien no lo sabe y es honesto pierde la confianza en la empresa.
5. **Lo declarado también disuade.** Saber que cada visita queda registrada, con su reporte y su hora, ya cambia
   la conducta.

### 14.3 Lo que la app no puede esconder, y no intenta

- Los **diálogos de permiso** del sistema (Android e iOS), siempre.
- **Android:** el ícono de ubicación en la barra de estado cuando se usa; el aviso periódico «Klima Onsite
  accedió a tu ubicación en segundo plano» (Android 10+); el reinicio automático de permisos de apps sin uso;
  el panel de privacidad.
- **iOS:** la flecha o la píldora azul de ubicación; la pregunta periódica «¿Seguir permitiendo que use tu
  ubicación siempre?» y el paso de «al usar» a «siempre», que iOS decide cuándo mostrar.
- **No se usa ninguna técnica para suprimirlos** (ni servicios disfrazados, ni permisos pedidos con otro
  pretexto). Los términos le dicen a la persona que los verá.

### 14.4 Tiendas (OyM 2)

- **Google Play:** `ACCESS_BACKGROUND_LOCATION` exige (a) una **divulgación destacada dentro de la app**,
  aparte de los términos y de la política, justo antes de pedir el permiso, que diga que se recoge la ubicación,
  que es también con la app cerrada y para qué (T3 de 4.1, que va en el mismo flujo de primera vez para que
  ocurra una sola vez); (b) el **formulario de declaración de permisos** en Play Console con un video del flujo;
  (c) que sea una función central de la app para esos usuarios. La aprobación puede tardar días: OyM 1 no la
  necesita (solo «mientras se usa»).
- **Apple:** `NSLocationAlwaysAndWhenInUseUsageDescription` con el propósito: «Klima Onsite usa tu ubicación al
  marcar asistencia, al enviar un reporte y, si eres técnico de O&M, para saber cuándo llegas a una granja de la
  empresa o sales de ella, aunque la app esté cerrada.» La vigilancia de regiones no exige el modo de segundo
  plano `location`. Notas de revisión: cuenta `tecnico_oym` con `demo: true`, que solo ve granjas de prueba
  (sin hilo de Discord real); sus visitas nunca llegan al canal privado.

### 14.5 Límites honestos

| Caso | Qué pasa | Qué hace el diseño |
| --- | --- | --- |
| Deja el teléfono en la casa o en el carro | La app mide el teléfono | La visita sin el teléfono no existe; la entrada del día con la cara (y la verificación por visita, TOyM.21) ata la persona al teléfono; un carro estacionado en la granja da presencia, no visita |
| GPS apagado o permiso negado | No hay lectura | La visita abre igual; la lectura sale con `status`; alerta `sin_ubicacion` (media) y, en OyM 2, `permiso_retirado` |
| Sin señal | Nada llega al servidor | Todo se guarda en `onsite.db` con horas del teléfono y ancla de reloj; llega después con `received_at`; «Enviada después» |
| Teléfono que mata procesos (Xiaomi, Huawei…) | Geocercas que no disparan | Revisión cada 6 h; guía de ahorro de batería en el Apéndice B; una visita abierta sigue siendo la fuente principal |
| Ubicación simulada en un teléfono con root, o en iPhone antes de iOS 15 | `mocked` no se entera | Se dice; las otras reglas (cuadrilla, reloj, sin reporte) siguen |
| Precisión mala dentro de una granja (cielo tapado, teléfono barato) | Lectura de 300–800 m | El teléfono suma la precisión al radio; > 500 m es `sin_ubicacion`, nunca `fuera` |
| Punto de Solarverso mal puesto | Todas las visitas salen «lejos» | `punto_dudoso`, la nota en cada alerta y la corrección con motivo |
| Terceros en un hilo que leen muchos | El mensaje de la visita no lleva nombres de terceros (solo rol y empresa) | **Límite:** si Claude no pudo revisar la visita, el hilo lleva la transcripción tal cual, como en los reportes de los residentes (necesidad operativa), y ahí puede haber nombres dichos en voz alta |
| Geocerca: latencia de 1–5 min y salidas falsas por saltos del GPS | Llegadas tardías, salidas cortas | Permanencia mínima de 2 min para avisar y de 10 min para la alerta |

---

## 15. Lo que ya se puede saber hoy, sin construir nada

Para la investigación del dueño. **No se consultó nada**; esto describe qué hay, qué pregunta responde y quién
lo tiene. Antes de usar datos recogidos para otro fin (por ejemplo, los reportes de los residentes) en una
investigación, jurídica confirma la base legal y el procedimiento.

| Fuente | Qué guarda | Preguntas que responde | Quién la tiene |
| --- | --- | --- | --- |
| **Asistencia (Solé Face ID → Sunboarding)** | Por marcación: cédula, nombre, entrada o salida, fecha y hora del teléfono, reloj monotónico y conteo de reinicios, hora automática sí/no, latitud y longitud de la marcación, lugar (proyecto o sede) y su ubicación, comentario, **foto JPEG de la cara**, versión de la app, sistema; consentimiento y su versión (`src/facial/services/BackendService.ts:294-380`) | ¿Quién de O&M marcó en una granja o cerca, qué días y a qué horas? ¿Marcas de noche o en domingo? ¿Marcas lejos del lugar elegido? ¿Entradas sin salida? ¿Hora puesta a mano o reinicio entre entrada y salida? ¿La foto corresponde a quien dice? | El dueño del backend Sunboarding (gestión humana [I]); copias locales en `zentrack.db` de cada teléfono |
| **Klima (Supabase de producción)** | Reportes de residentes con ubicación del primer audio y sello (`reports.latitude/longitude/site_status/site_distance_m`), ubicación de cada foto y audio (`report_media`), `location_pings` al abrir la app, transcripciones, personal por empresa (`crew`), bloqueos de categoría `materiales`, notas | ¿Desde cuándo los residentes reportan faltantes o robos en granjas vecinas? ¿Qué empresas y cuántas personas había en obra esos días? ¿Hay fotos con fecha del equipo antes y después? | La empresa (operador de Supabase) |
| **Discord** | Hilos de cada granja (mensajes del día, fotos con fecha), canales de O&M si existen; Edubot ya indexa los servidores de la empresa para búsqueda | ¿Cuándo se reportó por primera vez cada faltante, quién y desde qué granja? ¿Hay fotos de seriales instalados? | Administradores del Discord de la empresa |
| **Solarverso (Sun Factory)** | Coordenadas, estado y fase, suministros por proyecto (`products_tracking`: qué llegó y cuándo) | ¿Qué equipos se entregaron en cada granja y en qué fecha? Contra lo que hay hoy | Dueño de Solarverso |
| **App de operaciones de la empresa** | Tiene un módulo de **visitas de campo** (lo expone su API interna de solo lectura [I]) | ¿O&M ya registra visitas ahí? ¿Coinciden con las marcaciones? | Equipo de la app de operaciones |
| **Monitoreo de las plantas (inversores, SCADA)** [I] | Producción y desconexiones por inversor o string, con hora | **¿A qué hora exacta se desconectó cada equipo robado?** Cruzado con quién marcó o estuvo cerca a esa hora, es la evidencia más fuerte | Equipo de O&M y el proveedor del monitoreo (ojo: si O&M está involucrado, que la extracción la haga otra persona) |
| **Seguridad física y vehículos** [I] | Minutas de vigilancia, cámaras, GPS de los vehículos de la empresa | ¿Qué vehículo y quién entró a la granja esa noche? | Empresa de vigilancia; administración de flota |

---

## 16. Dependencias

- **Servidor y base (`web/`):** no dependen de la F1 ni de la F2 y **empiezan hoy** (OyM-A del plan). No leen
  `site_group` ni `keeps_site_work`: funcionan sobre la instantánea `3df3adf` y sobre producción. **Pero** la
  próxima sincronización no puede ser `scripts/sync-web-snapshot.sh` tal cual: hace `rsync --delete` y borraría
  T1.1, T1.2 y todo lo de O&M. TOyM.0 trae los terrenos con un parche de tres vías y **adelanta el corte del
  servidor**: desde ahí `web/` es la fuente del servidor y la base, y `klima-onsite` deja de recibir cambios de
  servidor (decisión 17).
- **App nativa:** necesita de la F1 la sesión, el cliente, las pantallas por permiso, el cascarón, Jornada y el
  puente de asistencia (T1.3–T1.9, T1.7a, T1.7b); de la F2, la bandeja genérica, `onsite.db`, el almacén, la
  pasarela, la corrida, la grabadora, las fotos, la ubicación y el segundo plano (T2.1–T2.9, T2.13). **No**
  necesita la pantalla del residente (T2.10–T2.12, T2.14–T2.16), las notificaciones FCM (F3), las tiendas (F4)
  ni la oficina (F5–F6) para la primera versión.
- **Oficina nativa:** «Visitas» e «Integridad» van sobre `OfficeTabs` (T5.1).

---

## 17. Decisiones tomadas en nombre del dueño

Cada una: decisión · por qué · costo si está equivocada.

1. **Las visitas son registros propios (`om_visits` y sus tablas), no reportes de residente.** · Los reportes
   tienen momento, día, racha, recordatorios y tablero; nada de eso es una visita, y `submit_report` está en
   producción. · Algo de código parecido (archivos, revisión, Discord); se comparte lo puro y los puertos.
2. **Rol `tecnico_oym`, cobertura por zonas (`om_regions` sobre las regionales que ya existen) y visita en
   cualquier granja activa.** · Un técnico cubre muchas granjas; bloquear una visita fuera de su lista haría
   perder la visita legítima de un reemplazo. · Una visita fuera de zona solo da una alerta baja; si el dueño
   quiere impedirla, es una condición en `open_visit`.
3. **Punto de Solarverso, corregible en una tabla que no se borra; radio 300 m; «fuera» solo más allá de radio
   + precisión + 250 m (`cerca` en la banda).** · Pocas falsas alarmas en el borde y cada corrección queda a la vista. · Un robo a
   300–550 m del punto de una granja grande no alerta solo; lo cubren `sin_reporte`, la presencia y la
   cuadrilla.
4. **Las granjas en operación entran a `projects` por una función nueva, sin tocar `apply_solarverso_sync`.**
   · Las visitas necesitan hilo, punto y zona, que ya viven ahí; tocar la copia arriesgaba «Sigue en obra». ·
   Un aviso a «Todos» no llega a sus hilos (no crea `notice_projects`); el tablero web y la lista de destinos de avisos las filtran.
5. **Ubicación solo al abrir, al cerrar, cada 10 min con la app en pantalla y en las geocercas de granjas.**
   · Proporcional: responde «¿estuvo en la granja?» sin un recorrido. · No se sabe dónde estuvo entre granjas
   ni con la app de fondo durante una visita.
6. **Un documento de términos para todos los roles, obligatorio por ahora solo para `tecnico_oym`.** ·
   Ninguna pantalla nueva se interpone hoy entre un residente y su reporte; la base ya sirve para todos. · La
   ubicación de los residentes sigue sin una autorización registrada en la app hasta que jurídica lo decida
   (riesgo que ya existe hoy).
7. **Después de aceptar, nada en la app menciona la ubicación.** · Instrucción del dueño y regla de Klima. · El
   técnico no sabe que una lectura falló; la alerta llega a auditoría, que puede preguntarle.
8. **Nunca se bloquea una visita ni su reporte.** · Una granja con un inversor caído no puede esperar a un GPS;
   y un bloqueo enseña a evitar la app. · Hay que leer alertas en vez de confiar en que «no se pudo abrir». **Se rechaza solo por lo que se lista a continuación**, y nunca por un identificador del teléfono ilegible; la regla de 15 días existe porque una visita más vieja ya no podría reportarse. Las negativas son exactamente: no ser técnico, términos sin aceptar, la regla de 15 días, no ser el autor, ids obligatorios mal formados, una granja desconocida o de la otra clase (prueba/real) y más de 50 lecturas.
9. **La oficina ve visitas y reportes; solo auditoría (≤ 3, bandera `auditor`) ve ubicaciones y alertas; los
   líderes regionales no ven O&M.** · Minimización y no alertar a quien podría estar involucrado. · Si un líder
   necesita las visitas de su zona, es una política más (`leads_project`).
10. **Alertas a un canal privado de Discord con el dueño y hasta dos personas de gerencia o jurídica.** · Llega
    al teléfono de inmediato sin construir notificaciones de oficina. · Discord guarda nombres y granjas fuera
    de Colombia; jurídica lo valida, y se puede pasar a FCM cuando exista la F3.
11. **Tablas de solo agregar, disparador contra cambios y cadena de hashes con la cabeza publicada cada día.** ·
    Lo que se registra debe poder sostenerse ante un juez. · Más filas y un candado por inserción (volumen bajo).
12. **Retención: ubicación 24 meses, visitas 5 años, «sospechosas» hasta cerrar el caso.** · Lo suficiente para
    una investigación y un proceso; no más. · Jurídica puede alargar o acortar; es un número en la purga.
13. **Un mensaje por visita en el hilo de la granja, sin ubicación.** · La historia de cada granja queda en un
    sitio y nadie se entera por ahí de lo que mira auditoría. · Quien lee el hilo ve qué material se sacó.
14. **Cinco puntos para la revisión (motivo, trabajo, novedades, equipos, personas), y «retirado» y «robo»
    como alertas.** · Son lo que la oficina necesita para cruzar faltantes. · Un técnico que no lo dice no lo
    dispara; por eso `sin_reporte` es alta.
15. **Cara: OyM 1 con la entrada del día (asistencia de hoy, una por día); por visita, condicional.** · La
    asistencia está protegida y admite una entrada diaria; la verificación por visita exige frontera nueva y
    consentimiento v6. · Hasta TOyM.21, otra persona con la sesión del técnico podría abrir visitas el mismo
    día.
16. **Geocercas con un módulo nativo propio sobre las API del sistema.** · Sin licencia de pago, sin depender de
    que un tercero soporte la nueva arquitectura de RN 0.85, superficie pequeña, y el equipo ya mantiene módulos
    nativos (`TimeIntegrity`). · Dos plataformas que mantener; si el spike falla en gama baja, Transistor
    Software (de pago).
17. **Se adelanta el corte del servidor: `web/` pasa a ser la fuente antes del primer cambio de O&M.** · Un
    `rsync --delete` de la instantánea borraría O&M y la sesión nativa; dos fuentes divergen. · Cualquier
    arreglo urgente de producción se hace desde `unified/web` y se despliega desde un worktree limpio de este
    repositorio.
18. **Prioridad: OyM 1 justo después de la infraestructura de la F2, antes de la pantalla nativa del
    residente.** · Los residentes ya tienen la web; O&M no tiene nada y hay robos. · El piloto nativo de
    residentes se corre unas semanas.
19. **Cerrar pide confirmar; 12 h abierta se cierra sola; abrir otra cierra la anterior.** · La salida es un dato
    clave y no debe salir de un toque perdido. · Un toque más por visita.
20. **Una visita = una granja, también en un terreno.** · Lo que se saca o se pone es de una granja concreta. ·
    En un terreno de tres, tres visitas seguidas (la anterior se cierra sola al abrir la siguiente).
21. **Sin pantallas web para O&M.** · Decisión del dueño. · Hasta la F5, la oficina mira Discord y auditoría usa
    las consultas del runbook.
22. **Avisos de llegada y salida, nunca apertura ni cierre automáticos.** · El técnico confirma; un GPS que salta
    no abre ni cierra visitas. · Una visita olvidada se cierra a las 12 h, no al salir.
23. **Presencia sin visita es baja si un compañero tenía visita abierta ahí.** · Carros y cuadrillas compartidas
    no deben acusar a nadie. · Un cómplice que acompaña a otro da solo una alerta baja.
24. **Una alerta nunca es una sanción; Integridad lo dice siempre y cada conclusión queda escrita.** · Debido
    proceso y prueba utilizable. · Más trabajo para auditoría.

---

## 18. Lo que solo el dueño puede hacer

1. **Jurídica:** revisar y aprobar el texto de la sección 13 (llenar NIT, correo y URL de la política; confirmar
   la razón social SOLENIUM S.A.S.); redactar y entregar por escrito la **Política de monitoreo de visitas de
   O&M** (alcance: solo técnicos de O&M en servicio y solo granjas de la empresa; qué se lee y cuándo; quién ve;
   cuánto tiempo; cómo se revisa una alerta y que antes de cualquier sanción se escucha a la persona; derechos y
   canal de quejas); decidir si va en el reglamento interno o como anexo firmado; validar la transferencia
   internacional; decidir si los términos se extienden a residentes y oficina; para TOyM.21, el consentimiento
   biométrico v6.
2. **Decírselo al equipo de O&M**, en persona, antes de instalarles la app: qué se registra, por qué, quién lo
   ve, y entregar la política. Texto sugerido para el grupo: «Desde esta semana cada visita a una granja se
   registra en Klima Onsite: la abres al llegar, cuentas por audio a qué fuiste y qué hiciste, y la cierras al
   salir. La app registra la hora y la ubicación de tus visitas, como dicen los términos que vas a aceptar. Les
   vamos a entregar la política por escrito. Cualquier duda, conmigo.»
3. **La lista de O&M**: nombre, correo, teléfono Android o iPhone, zonas que cubre cada uno, y si ya marca
   asistencia con la cara.
4. **Quién recibe las alertas** (máximo tres, nadie de O&M ni de su línea de mando), crear el canal privado de
   Discord, dar acceso al bot y pasar el id del canal.
5. **Aprobar el corte adelantado del servidor** (decisión 17) y quién confirma cada migración y despliegue.
6. **Builds y distribución:** prueba interna de Google Play (correos de los técnicos) o Firebase App
   Distribution para Android; TestFlight si hay iPhones; más adelante, la declaración de ubicación en segundo
   plano con su video (OyM 2).
7. **Granjas:** las zonas de las granjas en operación (en Asignaciones) y, primero, el punto de las granjas
   donde ha habido robos.
8. **La investigación con los datos que ya existen** (sección 15): pedir a cada dueño de datos su extracción,
   con jurídica, y que el monitoreo de plantas lo extraiga alguien ajeno a O&M.
9. **Poner `auditor: true`** a las personas elegidas (el operador, por SQL).
