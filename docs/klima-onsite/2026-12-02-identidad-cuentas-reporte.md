# Identidad, cuentas para todos, qué pide el audio y visitantes — enmienda

Fecha: 2026-12-02 · Estado: **decidido en nombre del dueño** (cinco decisiones suyas, del 2026-12-02) · Enmienda a
[`2026-12-01-ux.md`](./2026-12-01-ux.md), [`2026-12-01-ux-plan-amendments.md`](./2026-12-01-ux-plan-amendments.md),
[`2026-12-01-plan.md`](./2026-12-01-plan.md) y, en lo de visitantes, a
[`2026-12-02-oym-enmiendas.md`](./2026-12-02-oym-enmiendas.md) §B. Donde se contradigan, **manda este documento**.

> **Reemplazado en lo de cuentas y aprobación (3 de diciembre):** el modelo de solicitudes, aprobador y códigos de obra de este documento ya no existe; manda [`2026-12-03-acceso-por-cedula.md`](./2026-12-03-acceso-por-cedula.md). Lo que dice aquí de visitantes y del audio sigue vigente.

**Convenciones de cita.** Rutas sin prefijo: este repositorio (`/Users/edospinas/Claude/fingerprint`, rama `unified`).
`web/…`: el servidor y la web de Klima tal como están en `web/` (instantánea). `oym:` es el worktree
`/Users/edospinas/Claude/fingerprint-oym` (rama `oym`, `9c754c5`). «UX §x» es `2026-12-01-ux.md`; «enm. Tx» es
`2026-12-01-ux-plan-amendments.md`; «OyM-enm. §B» es `2026-12-02-oym-enmiendas.md`. Capturas del emulador:
`…/scratchpad/android/run3/01-inicio.png` y `02-signin.png` (Android 1080×2400). **[I]** marca una inferencia.
Contrastes: fórmula WCAG 2.x, calculados para este documento.

**Reglas que no se discuten aquí** (vienen de la spec y del plan): un reporte nunca se pierde ni se bloquea; la
asistencia conserva comportamiento, datos y consentimiento v5, y `src/facial/**` está **congelado** (solo
arreglos de errores); textos de tú; controles ≥ 56 dp, texto ≥ 18 sp, texto de cuerpo ≥ 7:1; la web de Klima está
en producción con ~40 residentes: **ampliar, nunca romper**; las tareas de `web/` se hacen en el repositorio
`klimaonsite` y se traen con `scripts/sync-web-snapshot.sh` (plan, «Dónde vive cada archivo»).

---

## 0. Resumen: las cinco decisiones, qué hacemos y dónde no estamos de acuerdo

| # | El dueño dijo | Se decide | Desacuerdo (dicho claro) | Si nos equivocamos, cuesta |
| --- | --- | --- | --- | --- |
| 1 | «Debe predominar el UI/UX de la app de reconocimiento facial» | La identidad visual de toda la app es la de Solé Face ID: azul `#152644`, lima `#E2FF65`, celeste `#8CC3E1`, botones píldora en MAYÚSCULAS con flecha, tarjetas suaves con ícono, logo Solé, íconos propios. Se cambian **valores** de `src/ui/tokens.ts`, no nombres. Nombre **Klima Onsite**; ícono: **el mismo «S» lima sobre azul que ya tienen instalado** | No se copia su letra de 12–13 sp ni sus grises de 2,5:1: fallan al sol y con guantes. Se adopta la identidad, no la letra pequeña | Rehacer tokens (S). Mantener el ícono viejo cuesta poco; cambiarlo cuesta gente que «perdió la app» |
| 2–3 | «Todos deben tener cuenta; correo y contraseña, incluso personal; incluso Gmail» | **Sí, todos con cuenta**, pero: **Google primero** (Apple en iPhone, obligatorio), correo y contraseña solo por invitación; **la asistencia nunca espera a la cuenta** (gracia con bandera remota); una cuenta nueva **no puede nada** hasta que la apruebe alguien de su obra (código de obra + cédula + un toque del residente) | No con correo y contraseña tecleados como camino principal: cientos de contraseñas olvidadas y correos mal escritos. No exigir sesión a cada persona que marca en un teléfono compartido: la cuenta es de **quien tiene el teléfono**; los demás siguen marcando con su cara | Mal hecho, un día de nómina sin marcas (por eso la gracia) o una puerta abierta a cualquier Gmail (por eso negar por defecto) |
| 4 | «El audio debería pedir: lo logrado en las últimas horas, el plan de las próximas 4–5 h, si está todo el personal, si faltan materiales, etc.» | **Cinco puntos, siempre en el mismo orden**: lo logrado (o cómo amaneció la obra), lo que sigue, la gente, materiales y equipos, frenos y accidentes. Cambia la frase según el momento, nunca el orden ni el número. Sale **primero en la web, sin migración**; después, los datos nuevos (cantidades, materiales, incidentes) con migración aditiva | Coincidimos casi en todo. Se agrega **seguridad (accidentes)**, que hoy no se pregunta, y **horas extra** pasa a preguntarse solo al cierre | Si el audio pide de más, los residentes dejan de mirar las marcas; por eso cinco y nunca bloquea |
| 5 | «¿Visitantes activo para todos? ¿Quién registra, el almacenista?» | **«HAY DESCONOCIDOS» para toda persona con cuenta ligada a la granja.** El registro rutinario de visitantes lo lleva un **responsable por granja**: almacenista (obra) o vigilante (operación); si no hay, el residente o el técnico de visita. Roles nuevos `almacenista` y `vigilante`. La bitácora de entrada y salida de material entra **en v1** (§R.3) | No «reporte completo para todos»: 50 trabajadores registrando al mismo proveedor es ruido y duplicados. Más ojos para lo raro, un responsable para lo rutinario | Ruido: alertas que nadie lee. Silencio: el robo sin registro |
| R | Después de ver la vista previa: «me gusta mucho más este UI/UX»; **los reportes son lo principal**, la asistencia sirve sobre todo para las horas extra; que la gente **vea valor**, sin tono de empresa vieja; nada de menú abajo, pero sí ver las horas extra y los reportes a tiempo; **saber si alguien entra a cualquier minigranja** (también personal de contratistas) **sin monitorear fuera del horario ni saber dónde está la persona**, y sin advertirlo en los textos | **§R manda sobre todo lo demás.** Una **casa con tarjetas** por persona (sin barra de pestañas): la acción principal arriba y tres tarjetas que muestran su estado sin entrar — **Jornada, Avisos y Mi registro** —; nunca más de dos niveles. **Reportes a tiempo** como reconocimiento personal («38 de 40 a tiempo este mes»). **Registro de ingreso a las minigranjas** para toda cuenta aprobada: el teléfono solo envía «entró / salió de la minigranja X a tal hora»; lejos de las minigranjas no envía ni guarda nada | La propuesta de pestañas se descarta (§R.4); queda documentado el respaldo de dos posiciones. El registro de ingreso solo es legal y aceptable si es abierto: se dice qué se registra y para qué; lo que no se publica son los criterios internos de revisión | Encubierto, es ilegal y se cae al primer reclamo; sin valor para el trabajador, se apaga el permiso y no detecta nada |

**Columnas que hay que cambiar antes del primer `apply` de visitantes en producción: ninguna** (§4.3). Sí cambian,
antes de escribirse o aplicarse, la migración de términos y las de presencia y alertas de O&M, ninguna aplicada en
producción (§R.7).

**Lo primero que se construye:** TR.1 (los cinco puntos en la web en vivo, sin migración), TI.1 (tokens Solé en
`src/ui`) y TC.1–TC.2 (servidor: personas, reclamos y entrar con Google/Apple, negando por defecto). §7.

---

# R. Rediseño de la integración (manda sobre el resto de este documento)

**Lo que dijo el dueño después de ver la vista previa** (`…/scratchpad/uiux/klima-onsite-aspecto-nuevo.html`, la piel de
la asistencia sobre las pantallas de Klima): «Me gusta mucho más este UI/UX». Y, obligatorio:

1. «Lo más importante son los **reportes** de residentes, almacenistas, etc. Marcar asistencia es una función, sobre todo
   para calcular las **horas extra**, pero **no es la principal**.»
2. «Tenemos un problema de confianza, pero no quiero algo de empresa anticuada: quiero que la gente **vea valor** en la
   app.»
3. Navegación: le gustó lo que la versión con pestañas dejaba ver (las horas extra y los reportes a tiempo), **no la
   barra de abajo**. Revisión del controlador (`…/scratchpad/uiux/klima-onsite-sin-menu.html`): **casa con tarjetas**, sin
   barra; «Mi registro» a la vista en la casa, no escondido.
4. «Saber si la persona llega **cerca de cualquier minigranja** —en construcción o en operación—, porque hemos tenido
   robos de noche y sospechamos de gente del equipo; aunque la app la tenga personal de **contratistas**.» Precisado:
   «**No quiero monitorear luego del horario laboral**, solo saber si van [a las minigranjas] en la noche u horas donde
   se presentan robos; **no es de mi interés saber dónde está la persona**.» Y: «Retira cosas como "si alguien entra de
   noche, la empresa lo sabe"; la idea no es advertirles que dejen el celular para robar.»
5. Reportan residentes, almacenistas, «etc.»: decidir supervisor/SST y si el personal de contratistas reporta.

## R.1 Principios de producto

1. **El reporte es la casa.** Quien reporta abre en su acción de reportar; la asistencia es una tarjeta, y su valor visible son las horas.
2. **Primero lo que gana la persona.** Lo que la empresa necesita le devuelve algo a quien lo usa: horas extra a la vista, constancia de dónde estuvo, menos papeles, respuesta a lo que pidió.
3. **Abierto, nunca vigilante ni regañón.** La app dice en palabras simples qué registra y para qué, y te deja ver lo tuyo; ningún texto amenaza, compara para castigar ni explica cómo se revisa.
4. **Solo hechos en las minigranjas.** Se registra la entrada y la salida de las minigranjas de la empresa; lejos de ellas no se envía ni se guarda nada, ni siquiera «no está».
5. **Simple con guantes, al sol y sin señal.** Una acción obvia por pantalla, toques ≥ 56 dp, letra ≥ 18 sp, dos niveles como máximo, nada se pierde ni se bloquea sin señal.

## R.2 Qué gana cada persona

| Persona | Lo que gana en v1 | Después | Lo que la empresa le pide |
| --- | --- | --- | --- |
| **Trabajador** (de Solé o de un contratista) | **Sus horas a la vista**: entrada, salida, horas del día y tiempo extra estimado del día y del mes («lo aprueba tu líder»). **Aviso al llegar y al salir** de la minigranja para no olvidar marcar. **Mis ingresos**: su propio registro de entradas y salidas de las minigranjas, su constancia si reclama horas o si algo se pierde. **Avisos de su obra** («mañana no hay trabajo por lluvia», «el pago es el viernes»). Todo sin señal | Horas aprobadas desde Sunboarding (F8) | Marcar con su cara; avisar si ve desconocidos |
| **Almacenista** | Entrada y salida de material en 30 s, con foto de la remisión y de la placa: **su registro lo respalda** cuando algo falta; adiós a la planilla. Un **reporte de audio del almacén** al día (lo que está por agotarse y lo que no cuadra llega a la oficina sin llamar a nadie). Visitantes en segundos. Reportes a tiempo y sus horas | Lo que el residente pidió «para mañana» le llega como aviso (con TR.3) | Registrar lo que entra, lo que sale y quién llega; contar cómo va el almacén |
| **SST** (seguridad y salud en el trabajo) | Su reporte por voz en un minuto, mañana y tarde, publicado en el hilo de la obra; **lo que pidió corregir, con responsable y en qué va** (Avisos); los accidentes llegan a la oficina enseguida; reportes a tiempo y sus horas | Tablero de pendientes de seguridad por obra (F5) | Charla, protección, riesgos, incidentes y pendientes, dos veces al día |
| **Vigilante** | Visitantes y desconocidos en segundos; revisión de salida de material; sus ingresos como **constancia de sus rondas**; sus horas | — | Registrar quién entra y lo que sale |
| **Residente** | El reporte en un minuto que **se escribe solo** (el mensaje del día en Discord); **lo que pidió, a la vista** (sus bloqueos y materiales, abiertos o resueltos y por quién); **reportes a tiempo** («38 de 40 este mes · 12 seguidos»); aprobar a su cuadrilla de un toque; sus horas | La oficina responde cada bloqueo con responsable y fecha (F5) | Tres reportes al día, cinco puntos |
| **Técnico de O&M** | **Al llegar a una granja, «¿Abres la visita?»** en vez de buscarla en la lista; la visita es el reporte; sus horas | La historia de cada granja (qué encontró el anterior) | Abrir, contar y cerrar cada visita |
| **Oficina** | El tablero con los cinco puntos, materiales para hoy y accidentes; aprobar personas; avisos con quién leyó | Plan contra logrado | Responder lo que piden las obras |

**Los tres valores de v1 para los trabajadores:** (1) **mis horas y mi tiempo extra a la vista**, (2) **aviso al llegar y
al salir para no olvidar marcar**, (3) **mis ingresos**, la constancia propia de cuándo estuve en la minigranja.

## R.3 Quién reporta

Decisión del dueño: **reportan por audio el residente, el almacenista, SST y el técnico de O&M; el trabajador de obra
no**.

| Rol (etiqueta) | Reporte de audio | Además | Su acción principal (casa) | Obra por |
| --- | --- | --- | --- | --- |
| `residente` (Residente) | **Reporte de obra**: 3 al día, cinco puntos (§3) | Visitantes y desconocidos | AUDIO | `project_assignments` |
| `lider_regional` / `admin` con obra | Igual que el residente | Las obras de su regional | AUDIO | `project_assignments` |
| `sst` (SST) — **nuevo** | **Reporte de seguridad**: mañana y tarde, cinco puntos propios (§3.9) | Visitantes y desconocidos | AUDIO | `project_assignments` (la pone un admin) |
| `almacenista` (Almacenista) | **Reporte del almacén**: 1 al día, cuatro puntos (§3.9) | **Entra / sale material** (v1), visitantes, desconocidos | ENTRA / SALE material | `project_assignments` (lo aprueba el residente) |
| `tecnico_oym` (Técnico de O&M) | **La visita** (diseño de visitas) | Visitantes y desconocidos | ABRIR VISITA | Ninguna: todas las granjas |
| `vigilante` (Vigilante) | No | Visitantes, desconocidos, revisión de salida de material | LLEGARON VISITANTES | `site_crew` |
| `trabajador` (**Operario**), de Solé o de un contratista, **también el capataz** | **No** | Marcar; «VI A ALGUIEN EXTRAÑO» | MARCAR ENTRADA / SALIDA | `site_crew` |
| Oficina (`admin`, `coordinador`, `calidad`) | No (el reporte de oficina L-M-V sigue en la web) | Tablero, avisos, aprobar | Obras | — |

- **Por qué almacenista y SST entran a `project_assignments` y el operario y el vigilante no:** quien reporta necesita
  `can_report_in` para escribir reportes (`20261130050000_roles_assignments.sql:102-112,213-214`), y con eso lee los
  reportes del terreno (`is_project_member`): para el equipo técnico de la obra es correcto. El operario y el vigilante no
  reportan, y darles esa tabla les abriría por RLS la lectura y escritura de reportes (§2.7): van en `site_crew`.
- **Capataz del contratista: operario.** Una sola voz por obra (el residente) evita dos versiones del día. Si en obras de
  más de 60 personas el residente no alcanza a contar los frentes, v2 agrega `jefe_cuadrilla` con un «reporte de frente»
  (mismos cinco puntos). Disparador: lo piden dos residentes o la cobertura del punto 1 baja de 70 % en esas obras.
- **«VI A ALGUIEN EXTRAÑO» se queda para el operario.** El dueño quiso abierto a todos el aviso de visitantes, y para lo
  raro más ojos ayudan; el ruido se controla con límites y agrupación (§4.5). No se le da el registro rutinario de
  visitantes ni un reporte libre: «Avisar de algo en la obra» **se quita**, por decisión del dueño.
- **SST con una obra (o su terreno) en v1**, como el residente. Un SST regional que recorre varias obras necesita lectura
  por regional y elegir la obra al reportar: v2, con el mismo patrón de `lider_regional`.
- **Bitácora de material: v1**, en la casa del almacenista (§4.4).

## R.4 Navegación: una casa con tarjetas, sin menú abajo

**Decisión: no hay barra de pestañas.** Cada persona tiene **una casa**: arriba, su acción principal; debajo, tarjetas
que muestran su estado sin entrar —**Jornada**, **Avisos** y **Mi registro**— y que abren su pantalla con una flecha de
volver. Es el patrón del Dashboard de la asistencia (tarjetas de Check-In/Check-Out y estado, `DashboardScreen.tsx:330-402`)
y el de «una sola casa» de UX §2.5, ahora con tarjetas que hacen visible el valor.

**Por qué no pestañas** (la revisión del controlador, con la que coincido; no encuentro una razón fuerte en contra):
una barra le da el mismo peso a cuatro cosas que no pesan igual; le quita 64–72 dp fijos a AUDIO en una pantalla que ya
va justa (UX §3.1); queda junto a ENVIAR, donde un toque con guantes saca a la persona en mitad de un reporte; y a
quien solo marca le muestra pestañas que no usa.

**Lo que se pierde, dicho claro:** sin barra, llegar a algo **dentro** de «Mi registro» (mis ingresos, mi cuenta) son
dos toques en vez de uno. Ver la jornada completa, los avisos o «Mi registro» sigue siendo **un** toque desde la casa.
Lo que en la versión con pestañas gustó (horas extra y reportes a tiempo) queda **en la casa**, sin tocar nada.

**Respaldo documentado:** un control de dos posiciones arriba, «Reportar | Jornada», con Avisos y Mi registro como
botones con texto en la cabecera (H15). Se usa solo si la prueba con cinco personas de obra (TN.7) muestra que la casa
con tarjetas confunde.

**Reglas de la casa**

- **Una sola cosa rellena** por pantalla (la acción principal). Las tarjetas son blancas o con tinte suave.
- **Nada debajo de ENVIAR.** AUDIO, FOTO y ENVIAR quedan abajo, en la zona del pulgar, y no se mueven (UX §3.1); las
  tarjetas van arriba. Esto **corrige el boceto** del controlador, que ponía Jornada y Avisos debajo de ENVIAR.
- **FOTO y ENVIAR en una fila** (dos píldoras de 64 dp con 16 dp entre ellas), como en la vista previa: devuelve 64 dp
  a la lista. «Guardado: 1 audio» se dice en la línea de estado cuando no hay otra cosa que decir (se va la fila aparte).
- **Dos niveles como máximo:** casa → pantalla (Jornada, Avisos, Mi registro, una captura) → una pantalla más o una hoja.
  Volver: la flecha de arriba o el gesto atrás del sistema; nunca se pierde lo grabado.
- **Mientras graba**, las tarjetas y el botón VISITANTES se apagan, como hoy ☰ en la web (`ReportScreen.vue:499`).
- **Terminar algo devuelve a la casa** (regla del prototipo aprobado, `…/scratchpad/uiux/klima-onsite-prototipo.html`):
  guardar una entrada de material, enviar visitantes o marcar vuelven solos a la casa. Enviar el reporte no abre otra
  pantalla: la casa misma cambia a «Enviado» (H2), así no hace falta un «LISTO».
- **Letra al 140 %:** las tarjetas pasan de dos columnas a una fila cada una dentro de la parte que se desplaza; la
  acción principal sigue fija.
- **Cuenta en revisión, sin sesión, sesión vencida:** las pantallas de §2 y §5.1; no hay casa con tarjetas hasta que la
  cuenta esté activa.

**Las cuatro áreas y lo que contienen**

| Área | Dónde vive | Residente / líder con obra | SST | Almacenista | Vigilante | Técnico O&M | Operario | Oficina |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Acción principal** | Arriba en la casa | Lista de qué contar + AUDIO + FOTO/ENVIAR; botón VISITANTES en la cabecera | Igual, con sus cinco puntos (H1s) | ENTRA / SALE material; LLEGARON VISITANTES; REPORTE DE AUDIO; HAY DESCONOCIDOS; «Hoy en el almacén» | LLEGARON VISITANTES; HAY DESCONOCIDOS; REVISAR SALIDA; «Hoy en portería» | «Llegaste a…» + ABRIR VISITA; con visita abierta, la visita | Entrada/Salida + MARCAR + horas del día; VI A ALGUIEN EXTRAÑO | Obras (tablero) |
| **Jornada** (tarjeta → pantalla) | Tarjeta: entrada y horas de hoy | Igual para todos: marcas de hoy, MARCAR, horas, tiempo extra estimado, la semana, «Marcar a otra persona» | ← | ← | ← | ← | Es su acción principal (no hay tarjeta) | Si marca en sede |
| **Avisos** (tarjeta → pantalla) | Tarjeta: el último y cuántos nuevos | Oficina, personas por aprobar, lo que pidió | Oficina, lo que pidió corregir | Oficina, «para mañana» del residente (TR.3), lo que pidió | Oficina | Oficina | Avisos de su obra, su cuenta | Escribir y enviados, personas por aprobar |
| **Mi registro** (tarjeta → pantalla) | Tarjeta: el valor del mes | Tiempo extra del mes, reportes a tiempo, mis reportes, mis ingresos, qué registra la app, mi cuenta | Igual | Tiempo extra, registros del mes, reportes a tiempo, … | Tiempo extra, registros del mes, … | Tiempo extra, visitas con reporte, … | Tiempo extra del mes, días con entrada y salida, … | Lo suyo y «Herramientas de oficina» |

**Insignias:** la tarjeta de Avisos lleva el número de no leídos (círculo azul de 32 dp con número de 18 sp); la de
Jornada, «Falta tu salida» en `avisoTinta` cuando hay entrada sin salida después de la hora de cierre; nunca hay
puntos rojos sin texto.

**H1 — Casa del residente** (mediodía, 12:20 p. m., entrada marcada, nada grabado)

```
┌────────────────────────────────────────┐
│ 0054 · Magangué Occ.  [👥 VISITANTES ] │ 64 · HEADING 20/700 · contorno 56
│ Reporte del mediodía                   │ BODY tintaSuave
├────────────────────────────────────────┤
│ ╭─────────────────╮ ╭────────────────╮ │ 72 · dos tarjetas, radio 20, sombra
│ │ [☀] Jornada   › │ │ [🔔] Avisos  › │ │ LABEL 18/600
│ │ 7:02 a. m.      │ │ ( 2 ) nuevos   │ │ BODY · exitoFondo / blanca
│ ╰─────────────────╯ ╰────────────────╯ │
│ ╭────────────────────────────────────╮ │ 72 · tarjetaLima
│ │ [⭐] Mi registro                 › │ │
│ │ 38 de 40 a tiempo · 14 h extra     │ │ BODY
│ ╰────────────────────────────────────╯ │
│ Cuenta en el audio · Ver ejemplos    › │ 48 · toca: hoja con ayudas y ejemplos
│ ○ Qué lograron en la mañana            │ BODY_LG 20
│ ○ Qué harán en la tarde                │
│ ○ Si sigue toda la gente               │
│ ○ Qué material llegó y qué falta       │
│ ○ Qué los frena y si hubo accidentes   │
│                                        │ StatusLine 48
│              ╭──────────╮              │
│              │   🎙     │              │ AUDIO 144 (mínimo en 360×760) · azul, aro lima 4 dp
│              │  AUDIO   │              │
│              │Toca y habla│            │
│              ╰──────────╯              │
│ ╭───────────────╮  ╭─────────────────╮ │ 64 · contorno | azul (apagado sin nada grabado)
│ │ 📷 FOTO       │  │ ➤ ENVIAR        │ │
│ ╰───────────────╯  ╰─────────────────╯ │
└────────────────────────────────────────┘
```

Alto: 64 + 72 + 8 + 72 + 12 + 48 + 150 + 8 + 48 + 144 + 8 + 64 + 14 ≈ **712 dp**: cabe justo en 360×760 con AUDIO en su
mínimo (144); en teléfonos más altos AUDIO crece hasta 208. **Costo honesto:** las tarjetas le cuestan 64 dp a AUDIO
frente a UX §3.1; es el precio de que el valor se vea sin tocar nada. Con letra al 140 %, la parte de arriba (tarjetas y
lista) se desplaza y AUDIO/FOTO/ENVIAR quedan fijos.

**Hoja «Ver ejemplos»** (una para los cinco, con las ayudas de §3.2 del momento): «Qué lograron en la mañana — Con
cantidades: hincas, mesas, módulos, metros. Ejemplo: "Hincamos 120 perfiles del bloque 2."» · «Qué harán en la tarde —
Ejemplo: "Montaje de mesas del bloque 3, unas 20."» · «Si sigue toda la gente — Ejemplo: "Somos 18: 6 de Solé y 12 de
Construyendo; se fue un ayudante."» · «Qué material llegó y qué falta — Ejemplo: "Llegaron dos contenedores de módulos;
faltan 200 prensaestopas."» · «Qué los frena y si hubo accidentes — Ejemplo: "Nada nos frena. Sin accidentes."» ·
ENTENDIDO.

**H2 — Casa del residente después de enviar** (el cuarto muestra el día; la regla de UX §3.3)

```
│ 0054 · Magangué Occ.  [👥 VISITANTES ] │
│ [Jornada · 7:02 a. m.] [Avisos · ( 2 )]│ 72
│ [⭐ Mi registro · 39 de 40 a tiempo ›] │ 72 · el número sube al enviar
│ ╭────────────────────────────────────╮ │ exitoFondo · borde acentoBorde
│ │ ✓ Enviado · a tiempo               │ │ TITLE 24/800 («Guardado. Se envía solo cuando haya señal.» sin señal)
│ │   a 0054 · Magangué Occidente      │ │ BODY
│ │   1 audio y 2 fotos · 13 seguidos  │ │ BODY exito
│ ╰────────────────────────────────────╯ │
│ Entendí:                               │ HEADING · hasta 4 líneas, armadas desde los datos
│ ✅ Hincado bloque 2: 42 de 60 perfiles │ BODY_LG
│ 🔜 Tarde: terminar la fila 3           │
│ 👷 Faltan 2 de la cuadrilla eléctrica  │
│ ✓ Sin frenos ni accidentes             │
│ Te faltó contar: Materiales y equipos. │ BODY avisoTinta (si falta algo)
│        ( 🎙 AGREGAR OTRO AUDIO )       │ contorno · abre un reporte nuevo del mismo momento, que se suma
│ [ 📷 FOTO ]          [ ➤ ENVIAR ]      │ apagado
```

Sin revisión todavía (sin señal), en lugar de «Entendí» va la línea del día (✓ 8:15 a. m. · mañana · ✓ 12:40 p. m. ·
mediodía · ○ Tarde · desde las 3:00 p. m.). «Entendí» sale de `understoodLines(extraction, moment)`, código puro del
dominio compartido: actividades hechas (con cantidad si la hay), lo planeado, la gente, y frenos o «Sin frenos ni
accidentes» solo si el punto 5 se cubrió diciendo que no hubo.

**H2b — Grabando** (la lista se queda a la vista en chips; tarjetas, VISITANTES, FOTO y ENVIAR apagados)

```
┌────────────────────────────────────────┐
│ 0054 · Magangué Occidente · Grabando   │ 64
│ Cuenta:                                │ BODY tintaSuave
│ ( Qué se logró ) ( Qué sigue )         │ chips 40, contorno divisor, BODY 18
│ ( Personal ) ( Materiales y equipos )  │
│ ( Frenos y seguridad )                 │
│                                        │
│              ╭──────────╮              │ AUDIO grabando #9F1239, aro grabandoAnillo, barras de nivel
│              │   1:12   │              │ DISPLAY 48/900
│              │Toca para │              │ (K)
│              │ terminar │              │
│              ╰──────────╯              │
│ Se guarda en el teléfono mientras      │ BODY tintaSuave
│ hablas.                                │
│ [ 📷 FOTO ]          [ ➤ ENVIAR ]      │ apagados mientras el micrófono está abierto
└────────────────────────────────────────┘
```

**H3 — VISITANTES** (botón de la cabecera del residente, del líder con obra y de SST; abre la pantalla de visitantes
de OyM-enm. §B.5, con «⚠ HAY DESCONOCIDOS» arriba). En la cabecera no le quita alto a AUDIO; la referencia lo ponía como
botón ancho al pie de la casa, que dejaba algo debajo de ENVIAR. El residente no registra material: lo hace el
almacenista, y el punto 4 de su reporte cuenta lo que llegó y lo que falta.

**H1s — Casa de SST** (7:10 a. m.; mismo esqueleto que H1)

```
┌────────────────────────────────────────┐
│ SST · 0054 · Magangué Occ. [👥 VISIT.] │ 64 · «VISITANTES» completo con letra al 100 %
│ Reporte de seguridad de la mañana      │ BODY tintaSuave
├────────────────────────────────────────┤
│ [☀ Jornada · 6:45 a. m.] [🔔 Avisos]   │ 72
│ [⭐ Mi registro · 18 a tiempo seguidos]│ 72 · tarjetaLima · «3 h extra en diciembre»
│ Cuenta en el audio · Ver ejemplos    › │ 48
│ ○ La charla de hoy                     │ BODY_LG 20
│ ○ Personal, protección y permisos      │
│ ○ Riesgos que viste                    │
│ ○ Incidentes o casi accidentes         │
│ ○ Qué falta corregir y quién           │
│                                        │ StatusLine 48
│              ( 🎙 AUDIO )              │ 144 · azul, aro lima
│ [ 📷 FOTO ]          [ ➤ ENVIAR ]      │ 64
└────────────────────────────────────────┘
```

**H4 — Casa del trabajador** (Solé o contratista; 4:10 p. m.)

```
┌────────────────────────────────────────┐
│ Hola, Juan                             │ 64 · HEADING
│ Operario · Construyendo · 0054         │ BODY tintaSuave
├────────────────────────────────────────┤
│ ╭─────────────────╮ ╭────────────────╮ │ 88 · exitoFondo | blanca
│ │ [☀] Entrada     │ │ [🌙] Salida    │ │
│ │ 6:58 a. m.      │ │ Pendiente      │ │
│ ╰─────────────────╯ ╰────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · azul con flecha
│ │ [🌙] MARCAR SALIDA              ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 96 · blanca
│ │ Llevas hoy                         │ │ BODY tintaSuave
│ │ 9 h 12 min                         │ │ TITLE_XL 28/800
│ │ Tiempo extra estimado: 1 h 12 min  │ │ BODY · «Lo aprueba tu líder» en Jornada
│ ╰────────────────────────────────────╯ │
│ ╭─────────────────╮ ╭────────────────╮ │ 72
│ │ [🔔] Avisos   › │ │ [⭐] Mi        │ │
│ │ Sin nuevos      │ │ registro     › │ │ BODY: «9 h extra en diciembre»
│ ╰─────────────────╯ ╰────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · contorno, borde aviso
│ │ ⚠ VI A ALGUIEN EXTRAÑO             │ │ abre la hoja de «HAY DESCONOCIDOS» (OyM-enm. §B.1)
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

Sin reporte de audio ni aviso libre: el operario no reporta (decisión del dueño). MARCAR abre la pila de la asistencia (verificar la cara, el lugar, marcar) y vuelve sola a la casa: el flujo
congelado, con origen `MINE` (T2.16). En un teléfono compartido, la tarjeta Jornada muestra a la persona enlazada; «Marcar
a otra persona» está dentro de Jornada. Las horas son las de las marcas **de este teléfono**: quien marca en el teléfono
de la residente no las ve en el suyo hasta F8; la pantalla lo dice («Con las marcas de este teléfono.»).

**H5 — Casa del almacenista**

```
┌────────────────────────────────────────┐
│ Almacén · 0054 · Magangué Occidente    │ 64
├────────────────────────────────────────┤
│ ╭────────────────╮ ╭─────────────────╮ │ 80 · azul | contorno
│ │ ⬇ ENTRA        │ │ ⬆ SALE          │ │ TITLE 24/800
│ │   material     │ │   material      │ │ BODY
│ ╰────────────────╯ ╰─────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · lima
│ │ 👥 LLEGARON VISITANTES             │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────╮ ╭─────────────────╮ │ 56 · contorno | contorno borde aviso
│ │ 🎙 REPORTE DE  │ │ ⚠ HAY           │ │ «Cómo va el almacén» (H6b) | hoja de desconocidos
│ │   AUDIO        │ │   DESCONOCIDOS  │ │
│ ╰────────────────╯ ╰─────────────────╯ │
│ Hoy en el almacén          Ver todo ›  │ HEADING · QUIET 56
│ ✓ 8:10 a. m. · Entró: 40 módulos ·     │ BODY
│   GXK123                               │
│ ✓ 9:30 a. m. · Visitantes: 3, de la    │
│   interventoría                        │
│ ☁ 11:05 a. m. · Salió: 2 carretes de   │ ☁ = se envía cuando haya señal
│   cable                                │
│ [Jornada · 6:50 a. m.] [Avisos · ( 1 )]│ 72
│ [⭐ Mi registro · 31 registros en dic.]│ 72
└────────────────────────────────────────┘
```

**H6 — «Entra material»** (pantalla de captura; «Sale material» igual con sus puntos)

```
┌────────────────────────────────────────┐
│ ‹ Entra material                       │ 56
│   0054 · Magangué Occidente            │ BODY tintaSuave
│ Cuenta en el audio:                    │ BODY
│ ○ Qué material y cuánto                │ BODY_LG 20
│ ○ Quién lo trae, de dónde y la placa   │
│ ○ Si llegó completo y en buen estado   │
│                                        │ StatusLine 48
│              ╭──────────╮              │ AUDIO 176 · «Qué llegó y cuánto»
│              │  AUDIO   │              │
│              ╰──────────╯              │
│ ╭───────────────╮  ╭─────────────────╮ │ 56 · dos fotos con nombre (de la referencia)
│ │ 📷 REMISIÓN   │  │ 📷 PLACA        │ │
│ ╰───────────────╯  ╰─────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · azul · vuelve a la casa
│ │ ➤ GUARDAR ENTRADA                  │ │
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

«Sale material»: «Qué material y cuánto» · «Quién se lo lleva, para dónde y la placa» · «Quién autorizó la salida»;
fotos «📷 MATERIAL» y «📷 PLACA»; «➤ GUARDAR SALIDA». Volver con algo grabado guarda y envía, como los visitantes
(OyM-enm. §B.1, paso 4).

**H6b — «Reporte del almacén»** (un toque desde la casa; uno al día, desde las 11:00)

```
┌────────────────────────────────────────┐
│ ‹ Reporte del almacén                  │ 56
│   0054 · Hoy registraste 2 entradas y  │ BODY tintaSuave · de la bitácora del día
│   1 salida                             │
│ Cuenta en el audio · Ver ejemplos    › │ 48
│ ○ Qué entró y salió que no registraste │ BODY_LG 20
│ ○ Qué está por agotarse                │
│ ○ Qué se espera que llegue             │
│ ○ Faltantes, daños o algo que no cuadra│
│                                        │ StatusLine 48
│              ( 🎙 AUDIO )              │ 176
│ [ 📷 FOTO ]          [ ➤ ENVIAR ]      │ 64 · vuelve a la casa
└────────────────────────────────────────┘
```

**H7 — Casa del vigilante:** como H5, con LLEGARON VISITANTES (azul, 80) primero, HAY DESCONOCIDOS (contorno aviso,
64), «⬆ REVISAR SALIDA DE MATERIAL» (contorno, 56: es «Sale material» con la placa primero), «Hoy en portería», y las
tres tarjetas.

**H8 — Casa del técnico de O&M** (sin visita; su teléfono notó la llegada hace 3 min)

```
┌────────────────────────────────────────┐
│ Técnico de O&M · Sucre y Córdoba       │ 64
├────────────────────────────────────────┤
│ ╭────────────────────────────────────╮ │ fondoSuave · solo si hubo llegada < 30 min
│ │ [📍] Llegaste a 0071 · Sincé 2     │ │ HEADING
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · azul con flecha
│ │ ABRIR VISITA EN 0071            ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · contorno → hoja de granjas (diseño O2)
│ │ Abrir visita en otra granja        │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────╮ ╭─────────────────╮ │ 56 · contorno aviso | contorno
│ │ ⚠ DESCONOCIDOS │ │ 👥 VISITANTES   │ │
│ ╰────────────────╯ ╰─────────────────╯ │
│ Hoy                                    │ HEADING
│ ✓ 8:12–10:47 a. m. · 0054 · enviada    │ BODY
│ [Jornada · 7:40 a. m.] [Avisos]        │ 72
│ [⭐ Mi registro · 15 visitas con reporte] 72
└────────────────────────────────────────┘
```

Sin llegada reciente, la tarjeta de llegada no aparece y el botón dice «ABRIR VISITA» (diseño O1). Con una visita
abierta, la casa **es** la visita (diseño O3) con las tres tarjetas arriba, como H1.

**H9 — Jornada** (pantalla; igual para todos)

```
┌────────────────────────────────────────┐
│ ‹ Jornada                              │ 56
│   Lunes 1 de diciembre                 │
│ ╭────────────────────────────────────╮ │ fondoSuave · solo si el teléfono notó la llegada
│ │ [📍] Llegaste a Magangué Occidente │ │ HEADING · y no hay entrada hoy (R.6.3)
│ │      ¿Marcas tu entrada?           │ │
│ ╰────────────────────────────────────╯ │
│ [☀ Entrada · 6:58 a. m.] [🌙 Salida ·  │ 88 · las tarjetas de H4
│                           Pendiente]   │
│ ╭────────────────────────────────────╮ │ 64 · azul
│ │ [🌙] MARCAR SALIDA              ▸  │ │
│ ╰────────────────────────────────────╯ │
│ Llevas 9 h 12 min.                     │ BODY_LG
│ Tiempo extra estimado: 1 h 12 min.     │
│ Lo aprueba tu líder.                   │ BODY tintaSuave (UX §3.7)
│ Esta semana                            │ HEADING
│ L ✓  M ✓  M ✓  J ✓  V ●  S ○           │ 56 · días reales: ✓ entrada y salida
│ Tiempo extra estimado: 4 h 30 min.     │
│ Con las marcas de este teléfono.       │ BODY tintaSuave
│ 👥 Marcar a otra persona            ›  │ 56 · solo con otros perfiles
└────────────────────────────────────────┘
```

**H10 — Avisos** (pantalla; residente)

```
┌────────────────────────────────────────┐
│ ‹ Avisos                               │ 56
│ ╭────────────────────────────────────╮ │ tarjetaAzul · solo quien aprueba
│ │ [👥] Personas por aprobar · 2    › │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ blanca · punto azul = no leído
│ │ ● Oficina · hoy, 10:20 a. m.       │ │ BODY tintaSuave
│ │ El cable BT llega el jueves.       │ │ BODY_LG
│ │ ( ENTENDIDO )                      │ │ 56 (K)
│ ╰────────────────────────────────────╯ │
│ Lo que pediste                         │ HEADING
│ ⚠ Prensaestopas BT · abierto desde el  │ BODY
│   lunes                                │
│ ✓ Permiso del predio 3 · resuelto por  │ BODY exito
│   Alejandro, ayer                      │
│ Antes                                  │ HEADING · avisos leídos
└────────────────────────────────────────┘
```

Para el trabajador: avisos «a toda la obra» y su cuenta («Tu cuenta fue aprobada»). Para el almacenista: además, lo que el
residente pidió «para mañana» (con TR.3).

**H11 — Mi registro** (pantalla; residente)

```
┌────────────────────────────────────────┐
│ ‹ Mi registro                          │ 56
│   Diciembre                            │
│ ╭────────────────────────────────────╮ │ blanca
│ │ Tiempo extra estimado este mes     │ │ BODY tintaSuave
│ │ 14 h 30 min                        │ │ TITLE_XL 28/800
│ │ Lo aprueba tu líder.               │ │ BODY
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ tarjetaLima
│ │ Reportes a tiempo                  │ │
│ │ 38 de 40 · 12 seguidos             │ │ TITLE 24/800
│ │ Racha: 4 días completos            │ │ BODY (K)
│ ╰────────────────────────────────────╯ │
│ 🎙 Mis reportes                     ›  │ 56
│ 📍 Mis ingresos a las minigranjas   ›  │ 56
│ 🏆 Tabla de la semana               ›  │ 56 · la de hoy en la web
│ 🛡 Qué registra la app              ›  │ 56
│ 👤 Mi cuenta                        ›  │ 56
└────────────────────────────────────────┘
```

**H12 — Mi cuenta** (segundo nivel): nombre, rol, obra, correo; «Código de la obra: K7P-2QX · CAMBIAR» (quien aprueba);
«Escribir en vez de grabar»; «Recordarme el reporte» (F3); «Abrir en el navegador»; «Ayuda»; «Salir de esta cuenta»;
«Eliminar mi cuenta» (`tintaSuave`); «Klima Onsite 2.0.0 · Una app de Solé».

**H13 — «Mis ingresos a las minigranjas»** (segundo nivel)

```
┌────────────────────────────────────────┐
│ ‹ Mis ingresos a las minigranjas       │ 56
│ Lo que tu teléfono anotó: cuándo       │ BODY tintaSuave
│ entraste y saliste de una minigranja.  │
│ Hoy                                    │ HEADING
│ 6:51 a. m. · Entraste a 0054 ·         │ BODY_LG
│ Magangué Occidente                     │
│ Ayer                                   │
│ 6:55 a. m. · Entraste a 0054           │
│ 5:48 p. m. · Saliste de 0054           │
│ ☁ 2 por enviar                         │ BODY tintaSuave
│ ¿Qué registra la app?               ›  │ 56
└────────────────────────────────────────┘
```

**H14 — Casa de la oficina** (teléfono; en tableta, la oficina de enm. T5.1)

```
┌────────────────────────────────────────┐
│ Obras · lunes 1 · mediodía             │ 64 · HEADING
├────────────────────────────────────────┤
│ [🔔 Avisos · ( 3 )] [⭐ Mi registro]   │ 72
│ ( Todas ▾ )  ( Sin reportar · 5 )      │ 56 · chips
│ ╭────────────────────────────────────╮ │ tarjeta por obra
│ │ 0054 · Magangué Occidente        › │ │ HEADING
│ │ ✓ Mañana  ● Mediodía  ○ Tarde      │ │ BODY
│ │ Gente 18 de 20 · Material hoy: 2   │ │
│ │ 🦺 1 · Frena: permiso del predio 3 │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │
│ │ 0061 · La Mojana · sin reportar  › │ │ peligro
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

«Herramientas de oficina» (cronograma, uso, asignaciones, personas, y para auditoría «Integridad») va al final de la
lista de obras y en «Mi registro»; todas abren su pantalla o el navegador (enm. F6).

**H15 — Respaldo: dos posiciones** (solo si TN.7 lo pide)

```
│ 0054 · Magangué Occidente [Avisos 2][Yo]│ 64 · dos botones con texto, 56
│ ╭──────────────────┬─────────────────╮ │ 56 · control de dos posiciones
│ │ ███ REPORTAR ███ │     JORNADA     │ │ activa: azul con texto blanco
│ ╰──────────────────┴─────────────────╯ │
│ … lista de qué contar, AUDIO, FOTO/ENVIAR …
```

### R.4.1 Frente a la referencia visual que vio el dueño

La referencia consolidada (`…/scratchpad/uiux/klima-onsite-rediseno-final.html`) y estas pantallas coinciden en la piel,
la casa con tarjetas, «Mi registro» visible, la racha, la jornada con aviso de llegada, «Qué registra la app» y la
pantalla de auditoría. Donde este documento **se aparta**, y por qué:

| Pantalla | La referencia | Este diseño | Por qué |
| --- | --- | --- | --- |
| Entrar | «¿Primera vez? Sirve tu correo personal.» | «¿No tienes cuenta? Usa Google.» El correo personal entra **por Google**; correo y contraseña solo por invitación | Contraseñas olvidadas y correos mal escritos en cientos de cuentas (§2.1) |
| Entrar, tarjetas | «Cuenta lo que pasa en la obra · Con tu voz y fotos. Sirve sin internet.» / «Tus horas, bien contadas · Marcas con tu cara y ves tus horas extras.» | **Se adoptan** en I1 (reemplazan «Tu cara marca la asistencia» / «Funciona sin señal») | Dicen primero el reporte y el valor, como pidió el dueño |
| Primera vez | «La app sabe cuándo llegas…» / «Queda tu registro de ingreso» / «No te sigue» | P1 adopta «No te sigue» y agrega **«también con la app cerrada»** y **«la seguridad de las instalaciones»** | Google Play exige decir que funciona con la app cerrada; la Ley 1581 exige nombrar la finalidad (R.6.7) |
| Cuenta sin activar | «Falta que te activen» + «Tengo un código de mi obra» | C1 se abre sola al entrar; si la persona sale con «Ahora no», ve **C0** con ese texto y ese botón | Así se aprovecha el momento en que la persona tiene el código a mano, sin quitarle la salida |
| Casa del residente | AUDIO arriba; Jornada, Avisos y Mi registro **debajo de ENVIAR**; «Qué contar» en otra pantalla | Tarjetas **arriba**, la lista de los cinco puntos **en la casa**, AUDIO/FOTO/ENVIAR abajo y nada debajo | Nada junto a ENVIAR (toques con guantes); la lista se lee antes de hablar y es la decisión 4; la guía con ejemplos sigue a un toque |
| Técnico al llegar | «La casa ya es el reporte de esa visita» | Llegada detectada → **un toque** «ABRIR VISITA EN 0071»; abierta, la casa es la visita | Abrir sola una visita por una geocerca crea visitas falsas (la vía, la granja vecina) que después saltan como «sin reporte»; abrir es una declaración del técnico |
| Operario | «Vi a alguien extraño» (y antes «Avisar de algo en la obra») | **«VI A ALGUIEN EXTRAÑO» se adopta**, y abre la hoja de «HAY DESCONOCIDOS»; el aviso libre **se quita** | Decisión del dueño: el operario no reporta; el aviso de desconocidos es para todos |
| Residente | Botón ancho «Llegaron visitantes» al pie de la casa | Botón **VISITANTES en la cabecera** | No deja nada debajo de ENVIAR ni le quita alto a AUDIO |
| Después de enviar | Pantalla «Enviado» con LISTO | La casa misma pasa a «Enviado» (H2) | Un toque menos; cumple «terminar devuelve a la casa» |
| Rol visible | «Operario» | **Se adopta «Operario»** como etiqueta del rol `trabajador` | Es la palabra que la asistencia ya usa (`OnboardingScreen.tsx:572`) |
| Guía «Qué contar» | Cinco títulos fijos («Qué se logró», «Qué sigue», «Personal», «Materiales y equipos», «Qué los frena») | **Títulos cortos adoptados** para chips, Discord y «Te faltó contar», con el quinto como **«Frenos y seguridad»**; las frases largas cambian por momento (§3.2) | En la mañana «qué se logró» no aplica y en el cierre «qué sigue» es mañana; la seguridad tiene que verse |
| Después de enviar | «Entendí:» con 4 líneas + «Te faltó contar» + racha | **Se adopta**, con las líneas armadas por código desde los datos (no texto de Claude) | Que el residente vea lo que la oficina va a leer genera confianza; enmienda la decisión 3 del dueño («sin resumen de lo que entendimos»), que él ya vio y aprobó en la referencia |
| Entra material | Tres puntos y dos fotos (remisión, placa) | **Se adoptan las dos fotos**; la placa también se dice (es lo que se busca) | Una placa en foto no se busca; dicha, sí (`om_normalize_plate`) |
| Visitantes | Cuatro puntos | Los **cinco** de OyM-enm. §B.5 (con «qué entraron o sacaron») | Es la señal del robo |
| Trabajador, «Mi registro» | «22 días completos» | «22 días con entrada y salida» | «Días completos» ya significa «los tres reportes» para el residente |

**Veredictos sobre lo que la referencia inventó**

- **Bitácora de material del almacenista:** se diseña y entra en v1 (§4.4).
- **Avisos con «Resuelto» / «En revisión» de lo que la persona pidió:** el estado sale de `blockers` (ya existen `status`,
  `closed_by`, `closed_at`, `owner`, `due_date`: `20261128000000_site_reports.sql:189-203`). **v1:** «Abierto» y
  «Resuelto por {nombre}» (lo cierra el residente al decirlo en un audio o la oficina). En W1 los materiales que faltan
  ya son bloqueos de categoría materiales, así que tienen ese estado; en W2, un material que falta **para hoy o mañana**
  también abre un bloqueo, para que tenga recorrido. **«En revisión» y la respuesta de la oficina** («Llega mañana a las 7
  a. m.») piden dos columnas aditivas en `blockers` (`acknowledged_by`, `acknowledged_at`, `office_note` ≤ 300) y los
  botones «Lo vi» / «Responder» en el tablero: **v1.1**, con F5.
- **Tiempo extra «aprobadas / por aprobar»:** la aprobación la hace el líder autorizado **en Sunboarding** (lo dice el
  consentimiento de la asistencia, `OnboardingScreen.tsx:396`), y hoy la app **no tiene cómo leerla** (la asistencia
  solo publica; las horas oficiales esperan una lectura de Sunboarding, UX §1 y F8). **v1 muestra solo el estimado** con
  «Lo aprueba tu líder.»; «aprobadas / por aprobar» cuando Sunboarding ofrezca esa lectura.
- **Números de la tarjeta «Mi registro»**, exactos:

| Persona | Primera línea | Segunda línea | De dónde |
| --- | --- | --- | --- |
| Residente, líder con obra, SST | «{n} a tiempo seguidos» | «{h} h extra en {mes}» (estimado) | `my_on_time` (R.5); marcas de este teléfono |
| Almacenista | «{n} movimientos en {mes}» (entradas + salidas de material que registró; sus reportes a tiempo, dentro) | «{h} h extra en {mes}» | Sus filas en el servidor; marcas |
| Vigilante | «{n} registros en {mes}» (visitantes + revisiones de salida) | «{h} h extra en {mes}» | ídem |
| Técnico de O&M | «{n} visitas con reporte en {mes}» | «{h} h extra en {mes}» | `visits_between` propio |
| Operario | «{h} h extra en {mes}» | «{d} días con entrada y salida» | Marcas de este teléfono |

  Tiempo extra estimado = por cada día con entrada y salida, lo que pase de la jornada de referencia de 8 h de presencia
  (UX §3.7), sumado en el mes; siempre «estimado» hasta F8.

## R.5 Reconocimiento: reportes a tiempo

**Qué ve la persona, primero ella:** en la tarjeta «Mi registro» y en su pantalla, «38 de 40 a tiempo este mes» y «12
seguidos»; al enviar, «13 a tiempo seguidos.» (H2). Sin puntos abstractos, sin premios en dinero, sin tabla nueva.

**Qué es «a tiempo», exacto**

- Un **momento** es mañana, mediodía o tarde de un día hábil: lunes a sábado, sin festivos nacionales ni días que un
  admin marque sin trabajo en esa obra (parada, cierre). Las horas de cada momento son las de hoy
  (`web/app/features/reports/moments.ts:10-25`: antes de las 11:00, de 11:00 a 14:59, desde las 15:00, Bogotá).
- **Qué momentos espera cada rol** (los demás reportes que mande cuentan, pero no suman posibles):

| Rol | Reporte | Momentos esperados por día hábil | A tiempo si… |
| --- | --- | --- | --- |
| Residente, líder o admin con obra | Obra | 3: mañana, mediodía, tarde | hay uno grabado en cada momento |
| SST | Seguridad | 2: mañana y tarde | hay uno grabado en la mañana (la charla y el arranque) y uno en la tarde (lo que pasó y lo pendiente) |
| Almacenista | Almacén | 1 | hay uno grabado desde las 11:00 (mediodía o tarde); las entradas y salidas de material no son «a tiempo»: se cuentan como movimientos |
| Técnico de O&M | La visita | — | No hay «a tiempo»: cuenta «visitas con reporte» (sin la alerta `sin_reporte`, OyM-enm. §A.3) |
| Operario, vigilante | — | — | Sin reporte: cuenta días con entrada y salida o registros |
- Un momento está **a tiempo** si la persona tiene al menos un reporte **grabado** dentro de él que pasa el filtro de
  calidad. Cuenta la hora de **grabación** corregida por el servidor (`correctedCapturedAt`, `moments.ts:40-55`), no la de
  envío: **lo guardado sin señal antes de que termine el momento cuenta a tiempo**, aunque salga horas después. Un
  reporte grabado en el momento siguiente cuenta para ese, no para el que faltó. Esto ya es lo que cuenta la tabla de la
  semana (`20261130120000_weekly_compliance.sql`: «moments … with a report of theirs»).
- **Filtro de calidad** (que un audio vacío no sume): W1, el reporte se oyó —tiene extracción guardada (lo inaudible y el
  ruido no se guardan, `web/server/utils/report-review.ts:192,218`) o texto escrito—, o, si la revisión no se pudo hacer,
  una transcripción de al menos 15 letras (la regla de `isInaudible`, `review.ts:45-61`); W2, además, **al menos 3 de los
  5 puntos** cubiertos (`reports.covered_points`; 2 de 4 en el del almacén).
- **Posibles:** los momentos ya empezados de los días hábiles del mes desde que la persona tiene obra (como `possible`
  en la tabla de la semana). **Seguidos:** momentos a tiempo hacia atrás; el momento en curso no rompe la cuenta mientras
  no termine; domingos, festivos y días sin trabajo ni cuentan ni rompen.
- **Se deriva de lo que ya hay** (`reports.author_id`, `captured_at`, `moment`, `extracted_at`, `resident_text`,
  transcripciones; en W2, `covered_points`): **ninguna columna nueva.** Lo nuevo es una tabla de días sin trabajo
  (`non_working_days`, festivos sembrados por migración cada año y paradas por obra que pone un admin) y dos funciones:
  `my_on_time(p_month date)` (lo propio) y `on_time_by_person(p_from date, p_to date)` (oficina).

**Decisiones y por qué**

- **Sin «puntos» abstractos.** El número **es** la cuenta de reportes a tiempo: dice algo verdadero y no se puede
  inflar. «Puntos» invita a preguntar «¿y qué me dan?». Si el dueño prefiere la palabra, un reporte a tiempo = un punto:
  mismo dato, otra etiqueta.
- **Sin premio en dinero ni efecto en el pago en v1.** Con plata de por medio, el contador se vuelve tema laboral y el
  incentivo es mandar audios vacíos (el filtro ayuda, no basta). Se revisa con tres meses de datos.
- **Tabla pública: no se agrega ninguna nueva**, y la tabla de la semana que ya existe para residentes (decisión 11 del
  dueño, `…rediseno-simple-design.md:77-79`; permiso `ranking:read`, `web/app/config/permissions.ts:18-20`) **se
  queda** en la web y, en la app, dentro de «Mi registro», no en la casa. **Desacuerdo parcial con el controlador**, que
  propone ninguna tabla pública: quitarla deshace una decisión del dueño que ya funciona, ordena por cumplimiento (no por
  calidad ni volumen) y la señal mala no castiga porque cuenta la hora de grabación. Para almacenistas, vigilantes,
  técnicos y trabajadores, nada público.
- **Reconocimiento positivo, opcional:** un mensaje semanal en Discord con **solo** quienes completaron la semana; nadie
  aparece por fallar. Apagado por defecto (`NUXT_WEEKLY_PRAISE`); lo enciende el dueño.
- **Lo que ve la oficina:** por residente, a tiempo del mes y seguidos, en la fila de cada obra del tablero y en «Uso»;
  nunca una lista de incumplidos fuera de la oficina.
- **Otros roles** ven en «Mi registro» su propio número: el almacenista, movimientos del mes y, dentro, sus reportes a
  tiempo; el vigilante, registros del mes; el técnico, visitas con reporte; el operario, días con entrada y salida. Su
  trabajo llega cuando pasa, no a una hora. SST tiene «a tiempo» como el residente, con dos momentos.
- **Lo que hay que cambiar para no contar mal:** `weekly_compliance` (la tabla de la semana) y los recordatorios por
  momento (`20261130110000_moment_reminders.sql`) recorren `project_assignments`; con almacenista y SST adentro, hay que
  filtrar por rol para que la tabla siga siendo de residentes y cada rol reciba solo los recordatorios de sus momentos
  (cambio de funciones, sin columnas; TS.1).

## R.6 Registro de ingreso a las minigranjas (para todas las cuentas)

### R.6.1 Qué es, y qué no es

**Es** el registro de que el teléfono de una cuenta **entró o salió del área de una minigranja de la empresa**, con qué
minigranja y a qué hora, a cualquier hora. **No es** saber dónde está una persona: el teléfono compara su posición con
los puntos de las minigranjas **dentro del teléfono** y descarta la posición (el diseño ya decidido para los técnicos,
OyM-enm. §A.1–A.2); **lejos de toda minigranja no se envía ni se guarda nada**, ni siquiera «no está en una granja».
No hay rutas, ni recorridos, ni tiempo dentro de la granja más allá de «entró» y «salió». Nombre para las personas:
**«registro de ingreso a las minigranjas»**; nunca «monitoreo» ni «rastreo».

### R.6.2 Quién, dónde, cuándo y qué sale

| | Decisión |
| --- | --- |
| **Quién** | Toda cuenta **aprobada** con sesión en la app nativa, de cualquier rol: empleados de Solé y personal de contratistas. Una cuenta sin aprobar no envía nada (no tiene rol, §2.5). La web no registra nada |
| **Dónde** | Todas las minigranjas activas con punto, en construcción y en operación (`projects.active`; punto efectivo de O&M o el de Solarverso) |
| **Cuándo** | A cualquier hora, solo al **entrar** (después de 2 min adentro: pasar por la vía no cuenta, `OM_ARRIVAL_DWELL_MINUTES`) y al **salir** |
| **Qué sale** | `{ id, projectId, kind: llegada \| salida, occurredAt, radiusM, mocked, elapsedMs, bootCount, autoTime, deviceId }` y, cuando cambia, el estado del permiso (`siempre · al_usar · negado · gps_apagado`). **Nunca** una coordenada, una precisión ni una distancia (`PresenceEventSchema` quita llaves desconocidas, OyM-enm. §A.2) |
| **Qué se guarda en el teléfono** | Lo mismo, en `onsite.db`, hasta enviarlo; y los últimos 30 días para «Mis ingresos». Ninguna posición |
| **Límite de geocercas del sistema** | Android admite 100 por app; iOS, 20. El teléfono registra las **90 / 18 granjas más cercanas** a donde está, calculadas en el teléfono, más una región de refresco alrededor de esa zona; al salir de ella recalcula. La región y la posición **nunca salen del teléfono** (diseño §5.4, OyM-enm. §A.2) |
| **Catálogo que baja al teléfono** | Id, código, punto y radio de cada granja activa; el **nombre solo de las granjas con las que la persona tiene vínculo** (su obra, su terreno, las de su zona si es técnico). Las granjas se ven desde la vía y desde el satélite; aun así, el catálogo no dice cuáles están en operación ni sin personal |

### R.6.3 El valor para la persona, con la misma señal

- **Aviso al llegar:** notificación «Llegaste a 0054 · Magangué Occidente. ¿Marcas tu entrada?» con MARCAR ENTRADA y «Ahora
  no»; al tocar, abre la asistencia. Solo si la persona marca asistencia en este teléfono y no tiene entrada hoy; una vez
  al día.
- **Aviso al salir:** «Saliste de 0054 · Magangué Occidente. ¿Marcas tu salida?»; solo con entrada y sin salida.
- **Técnico de O&M:** «Llegaste a 0071 · Sincé 2. ¿Abres la visita?» (H8).
- **Mis ingresos** (H13): la persona ve primero lo que la empresa recibe de ella.
- **Regla interna, no visible:** los avisos al llegar y salir solo se muestran en horario de jornada
  (`PRESENCE_PROMPT_FROM_HOUR = 5`, `PRESENCE_PROMPT_UNTIL_HOUR = 19`, Bogotá), salvo al vigilante en la granja de su
  cuadrilla. Fuera de ese horario el hecho se registra igual y no se muestra nada: nadie recibe un aviso a medianoche.

### R.6.4 Lo que lee la persona (todos los textos)

**Regla para todo texto que un usuario pueda leer** —primera vez, «Qué registra la app», términos, textos del permiso
del sistema, ficha de tienda, notificaciones, ayuda—: se dice **qué** se registra (entrada y salida de las minigranjas
de la empresa, cuál y cuándo, a cualquier hora; nada lejos de ellas), que la persona **ve su propio registro**, y los
**fines en términos generales**: recordarte marcar, contar bien tus horas y **la seguridad de las instalaciones**. **No**
se menciona la noche, horarios de riesgo, alertas, robos, quién revisa ni qué hace que algo se revise. El hecho de la
recolección **nunca** se esconde; lo que no se publica son los criterios internos.

**P1 — Primera vez: «Registro de ingreso a las minigranjas»** (la divulgación destacada que exige Google Play, antes del
permiso del sistema; va después de aceptar los términos, una sola vez)

```
┌────────────────────────────────────────┐
│               ╭────────╮               │
│               │  [📍]  │               │ insignia 96 fondoSuave · icon_location
│               ╰────────╯               │
│     Registro de ingreso a las          │ TITLE_XL 28/800
│     minigranjas                        │
│ ╭────────────────────────────────────╮ │ tarjetaVerde
│ │ Te avisamos al llegar              │ │ LABEL
│ │ Para que no se te olvide marcar y  │ │ BODY
│ │ tus horas queden bien contadas.    │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ tarjetaAzul
│ │ No te sigue                        │ │
│ │ Klima Onsite usa la ubicación del  │ │
│ │ teléfono, también con la app       │ │
│ │ cerrada, para anotar cuándo entras │ │
│ │ y sales de una minigranja de la    │ │
│ │ empresa. Lejos de ellas no anota   │ │
│ │ nada, y tu ubicación no sale del   │ │
│ │ teléfono.                          │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ tarjetaLima
│ │ Lo ves tú primero                  │ │
│ │ En «Mi registro» están tus         │ │
│ │ ingresos. También sirve para la    │ │
│ │ seguridad de las instalaciones.    │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · azul con flecha → permiso del sistema
│ │            CONTINUAR            ▸  │ │
│ ╰────────────────────────────────────╯ │
│                Ahora no                │ QUIET 56 · la app sigue igual
└────────────────────────────────────────┘
```

Android 11+: después del permiso «al usar», una pantalla «Para que te avise aunque la app esté cerrada, elige "Permitir
todo el tiempo".» con ABRIR AJUSTES y «Ahora no». Android 13+: el permiso de notificaciones con «Para avisarte al llegar a
la minigranja.». iOS: el sistema pide «al usar» y, más tarde, «siempre».

**Textos del permiso del sistema** (iOS `Info.plist`; Android, la divulgación de arriba):

- `NSLocationWhenInUseUsageDescription`: «Klima Onsite anota cuándo entras y sales de las minigranjas de la empresa para
  recordarte marcar y contar bien tus horas.»
- `NSLocationAlwaysAndWhenInUseUsageDescription`: «Para anotar cuándo entras y sales de las minigranjas aunque la app esté
  cerrada: así te recuerda marcar, cuenta bien tus horas y ayuda a la seguridad de las instalaciones. Lejos de las
  minigranjas no anota nada.»

**H16 — «Qué registra la app»** (en «Mi registro»; no es una franja ni un aviso: está ahí cuando alguien quiere saber)

```
┌────────────────────────────────────────┐
│ ‹ Qué registra la app                  │ 56
│ Todo lo que la app guarda de ti, en    │ BODY tintaSuave
│ palabras simples.                      │
│ ╭ [👤] Tu cara ──────────────────────╮ │ tarjetaVerde
│ │ Se queda en este teléfono y nunca  │ │
│ │ sale. Cada marca lleva una foto.   │ │
│ ╰────────────────────────────────────╯ │
│ ╭ [📍] Ingreso a las minigranjas ────╮ │ tarjetaAzul
│ │ Cuándo entras y sales de una       │ │
│ │ minigranja de la empresa, a        │ │
│ │ cualquier hora. Lejos de ellas, no │ │
│ │ se anota nada. Tu ubicación no     │ │
│ │ sale del teléfono.                 │ │
│ │ Ahora: activo ✓  ·  Mis ingresos › │ │
│ ╰────────────────────────────────────╯ │
│ ╭ [🎙] Tus reportes ─────────────────╮ │ tarjetaLima
│ │ Audios, fotos y texto: los lee la  │ │
│ │ oficina y salen al hilo de la obra.│ │
│ ╰────────────────────────────────────╯ │
│ ╭ [🪪] Tu cuenta ────────────────────╮ │ blanca
│ │ Nombre, correo y cédula (guardada  │ │
│ │ de forma que nadie la puede leer). │ │
│ ╰────────────────────────────────────╯ │
│ Para qué: recordarte marcar, contar    │ BODY
│ bien tus horas y la seguridad de las   │
│ instalaciones. Tus ingresos los ve un  │
│ grupo pequeño de la empresa.           │
│ Leer los términos                   ›  │ 56
└────────────────────────────────────────┘
```

Con el permiso negado, la línea dice «Ahora: apagado. Actívalo para que te avisemos al llegar.» con ACTIVAR (contorno):
una vez aquí, nunca como franja ni recordatorio.

**Cláusula de términos** (todas las cuentas; reemplaza la de ubicación del técnico de OyM-enm. §A.5; borrador para
jurídica):

> **Registro de ingreso a las minigranjas.** Si das el permiso de ubicación, también con la app cerrada, tu teléfono
> compara su posición con el punto de cada minigranja de SOLENIUM S.A.S. y, solo cuando entras al área de una o sales de
> ella, envía ese hecho: qué minigranja, si entraste o saliste, y la hora, a cualquier hora del día. Tu posición no sale
> del teléfono ni se guarda; lejos de las minigranjas la app no envía ni guarda nada. Usamos estos hechos para recordarte
> marcar tu entrada y salida, para contar bien tus horas y para la seguridad de las instalaciones. Tú ves tus propios
> ingresos en la app; en la empresa los ve un grupo reducido. Los guardamos el tiempo que necesitan esos fines, como
> dice la política de datos. Puedes negar o quitar el permiso cuando quieras en los ajustes del teléfono; la app sigue
> funcionando para tus reportes y tu asistencia.

**Ficha de tienda** (una línea): «Klima Onsite usa tu ubicación, también con la app cerrada, para avisarte al llegar a
las minigranjas de la empresa y anotar tus entradas y salidas. Lejos de ellas no anota nada.»

### R.6.5 Diseño interno (no aparece en ningún texto que lea un usuario)

**Ventana de riesgo:** ajuste del servidor, `PRESENCE_RISK_FROM_HOUR = 20` y `PRESENCE_RISK_UNTIL_HOUR = 5` (Bogotá;
hoy `OM_NIGHT_FROM_HOUR`/`OM_NIGHT_UNTIL_HOUR`, OyM-enm. §A.3), con excepción por granja en `farm_risk_windows` (la
pone un admin con auditoría: p. ej. domingos o 18–6 en una granja aislada). Se evalúa con la ventana vigente al recibir
el evento y se guarda como hecho (`in_risk_window`).

**Los eventos se registran a cualquier hora**; **las alertas solo existen** para un ingreso dentro de la ventana de
riesgo o en una granja donde la persona no tiene vínculo. Un ingreso de día de alguien vinculado a esa granja no levanta
nada: es solo su registro.

| Regla | Sujeto | Condición | Severidad | ¿Puede acusar a un inocente? |
| --- | --- | --- | --- | --- |
| `ingreso_en_horario_de_riesgo` | Persona · intervalo | ≥ 10 min del intervalo (`OM_PRESENCE_MIN_MINUTES`) dentro de la ventana de esa granja; y no es: un vigilante con cuadrilla vigente ahí, ni un técnico con visita propia que se cruce ± 30 min | **alta**; **media** si en ese intervalo hay un reporte de visitantes o una visita abierta de otra persona en esa granja; **baja** si una revisión «justificada» de la misma persona y granja tiene < 90 días | Quien vive al lado o duerme en el campamento: la primera es alta, auditoría la justifica, las de los 90 días siguientes son bajas |
| `ingreso_sin_vinculo` | Persona · intervalo | ≥ 10 min fuera de la ventana en una granja donde ese día no tiene `site_crew`, ni asignación (`project_assignments`, incluido su terreno), ni visita propia ± 30 min; no aplica a `admin`, `coordinador`, `calidad` ni al líder de esa regional | **media**; **baja** si alguien de su misma empresa estaba vinculado ahí ese día (vino con la cuadrilla) o está justificada | Préstamo de cuadrilla entre obras vecinas; el terreno compartido ya cuenta como vínculo. Cubre «personal de un contratista en una granja que no es la suya» |
| `ingresos_de_riesgo_repetidos` | Persona | ≥ 2 `ingreso_en_horario_de_riesgo` no justificados en 30 días, en cualquier granja | **alta**, una por persona cada 30 días | Cada una ya pasó por su revisión |
| `permiso_retirado` | Evento de permiso | De `siempre` a otro estado | **baja**; **media** el segundo en 30 días | Android reinicia permisos de apps poco usadas; iOS pregunta solo |
| `ubicacion_simulada` | Evento | `mocked = true` | media; alta con ≥ 2 en el mismo intervalo | Receptores GNSS externos |

Reemplazan a `presencia_sin_visita` y `presencia_nocturna` (OyM-enm. §A.3), que eran solo para técnicos y aún no se
aplican. Las demás reglas de visitas y visitantes no cambian; `visitantes_sin_presencia` mira a cualquier persona que
reporte, no solo técnicos.

**Entrega:** `alta` y `media` al canal privado (`#seguridad-granjas`, ≤ 3 personas, el de OyM-enm. §A.3 renombrado);
`baja` al resumen diario; todas en «Integridad». Un evento dentro de la ventana sale del teléfono **en cuanto hay señal**
(WorkManager acelerado en Android; el tiempo de fondo que da iOS al evento de región); los demás, con la bandeja normal
(T2.5, T2.13). Ninguna alerta llega a la persona ni a su residente.

**Quién ve qué:** la persona, sus hechos (app y RLS); auditoría (oficina con `auditor: true`), los hechos, los intervalos,
la línea de la granja (`farm_timeline`) y las alertas; nadie más (ni residentes, ni líderes, ni la oficina sin bandera).

**A1 — «Ingresos por revisar»** (solo auditoría, en «Integridad» de la oficina, TOyM.20; nunca en la app de campo)

```
┌────────────────────────────────────────┐
│ ‹ Ingresos por revisar · 3             │ 56
│ ╭────────────────────────────────────╮ │ blanca, borde 2 dp aviso
│ │ 0044 · Mompox Norte                │ │ HEADING
│ │ Martes 2 · 11:42 p. m. · alta      │ │ BODY
│ │ Pedro Ruiz · Operario · contratista│ │ BODY tintaSuave (nombre, rol y empresa)
│ │ Qué se sabe:                       │ │ LABEL
│ │ • Entró 11:42 p. m., salió 12:20   │ │ BODY
│ │   a. m. (38 min)                   │ │
│ │ • Sin cuadrilla, asignación ni     │ │
│ │   visita en esa granja             │ │
│ │ • Segundo ingreso así en 30 días   │ │
│ │ • Sin visitantes reportados esa    │ │
│ │   noche                            │ │
│ │ Lo calcula el teléfono: uno        │ │ BODY tintaSuave, siempre (OyM-enm. §A.4)
│ │ alterado puede mentir.             │ │
│ │ ( JUSTIFICADA ) ( SOSPECHOSA )     │ │ 56 · contorno | contorno peligro (om_alert_verdict)
│ │ Línea de la granja esa noche     › │ │ 56 · farm_timeline ± 6 h
│ ╰────────────────────────────────────╯ │
│ Es una pregunta, no una acusación.     │ BODY tintaSuave
└────────────────────────────────────────┘
```

«JUSTIFICADA» pide una línea de motivo («vive al lado», «turno de vigilancia acordado») y baja las siguientes 90 días;
«SOSPECHOSA» la deja abierta y extiende la retención (R.6.5). La tercera opción del tipo, `falsa_alarma`, queda para
las alertas de visitantes.

**Retención** (purga del diseño §12.1): ingresos **sin nada que revisar** (fuera de la ventana, con vínculo, sin alerta),
**90 días** (`PRESENCE_ROUTINE_RETENTION_DAYS`: cubre un trimestre de reclamos de horas); dentro de la ventana o parte de
una alerta, **24 meses** (`PRESENCE_RISK_RETENTION_MONTHS`) o hasta que cierre su revisión o una denuncia; cambios de
permiso, **12 meses**.

### R.6.6 Si la persona niega «todo el tiempo»

La app **sigue igual** para reportes y asistencia: nunca bloquea (regla de este diseño). No hay avisos al llegar ni «Mis
ingresos». El estado del permiso queda registrado (señal débil, `permiso_retirado`). Lo que puede exigir la empresa es
**política, no código**: un reglamento interno para empleados y una cláusula con cada contratista para su personal que
entra a las minigranjas; el cumplimiento lo ve auditoría con los cambios de permiso. La app no insiste: una sola línea en
H16.

### R.6.7 Marco legal (Colombia) y reglas de las tiendas — para revisión de un abogado colombiano

- **Base:** autorización previa, expresa e informada de cada persona (Ley 1581 de 2012, art. 9; deber de informar la
  finalidad, art. 12; principios de finalidad, libertad, transparencia y acceso restringido, art. 4), obtenida en la app
  y guardada con su versión (`terms_acceptances`, que exige un rol: por eso solo cuentas aprobadas). La ubicación no está
  en la lista de datos sensibles (art. 5), pero se trata con el mismo cuidado.
- **Finalidad dicha en términos generales, criterios internos sin publicar:** los textos nombran «la seguridad de las
  instalaciones»; la ventana de riesgo y las reglas son medidas internas de seguridad, como un aviso de videovigilancia
  no publica quién mira y cuándo. **Para el abogado:** (1) que la finalidad general basta para el art. 12; (2) cómo se
  responde una consulta del titular (art. 14) que pida las alertas sobre él: los hechos se le dan siempre; las alertas
  son datos personales y en principio también, salvo una excepción que el abogado confirme.
- **Proporcionalidad**, el argumento central: no se vigila a una persona fuera del horario; se registra el **ingreso a
  predios de la empresa**, que son lugar de trabajo y bienes de la empresa a cualquier hora, como lo haría el libro de
  portería. Solo entrada y salida, solo en las minigranjas, nada afuera, sin posiciones ni rutas, 2 min mínimos para no
  registrar a quien pasa por la vía, retención corta para lo rutinario, acceso de ≤ 3 personas, y la persona ve lo suyo.
  Es lo que la SIC pide en sus guías sobre videovigilancia y geolocalización de trabajadores (aviso previo, finalidad
  concreta, proporcionalidad, no invadir la vida privada); el abogado confirma las referencias exactas.
- **Personal de contratistas** (no son empleados de Solenium: no hay subordinación): la base es su **autorización
  individual** en la app, más una **cláusula en el contrato con el contratista**: su personal que entra a las minigranjas
  usa la app con el registro de ingreso, el contratista se lo informa y colabora; Solenium es responsable del tratamiento
  y el contratista no recibe los datos. Quien no autoriza sigue usando la app; el acceso al sitio sin la app lo decide la
  política del sitio (p. ej. el libro de portería), no la app.
- **Libertad del consentimiento:** que la app funcione sin el permiso y que el permiso traiga beneficios propios (aviso al
  llegar, horas, constancia) sostiene que la autorización es libre. El abogado decide si el reglamento puede exigirlo a
  quien entra a las minigranjas.
- **Aviso en la entrada de cada minigranja** (el letrero de visitantes de OyM-enm. §B.2 suma una línea): «Quien entra con
  la app Klima Onsite queda registrado al entrar y al salir.»
- **Google Play:** la ubicación en segundo plano exige la **divulgación destacada** antes del permiso (P1 dice
  «ubicación», «también con la app cerrada» y para qué), la declaración de permisos en Play Console con un video, y que la
  función le sirva al usuario: se declara como función principal «avisar al llegar al sitio de trabajo para marcar
  asistencia y contar horas», y la seguridad de las instalaciones, sin esconderla. **Riesgo:** que Play niegue el permiso
  de segundo plano. Plan B: registro solo con la app abierta (mucho más débil) y las medidas de R.6.8.
- **Apple:** «Siempre» se pide en dos pasos; iOS recuerda cada tanto «¿seguir permitiendo?» y muestra su indicador; ni eso
  ni el indicador de Android se pueden ocultar. Los textos del permiso deben ser exactos (pautas 5.1.1 y 5.1.2).

### R.6.8 Límites honestos (para el dueño) y lo que hay que poner al lado

- **Quien planea robar deja el teléfono en la casa o apaga la ubicación.** El registro detecta al descuidado y disuade;
  **no prueba ausencia**: «no apareció» no es «no estuvo».
- **Permiso negado, GPS apagado, app desinstalada, teléfono apagado:** son señales, pero débiles (batería, teléfonos
  baratos, Android que reinicia permisos de apps poco usadas).
- **El hecho lo calcula el teléfono:** una app de ubicación simulada lo engaña; `mocked` es una pista, no una prueba.
- **Geocercas rurales:** llegan tarde o se pierden visitas cortas; menos de 2 min no se envía por diseño.
- **Vecinos y campamentos:** falsas alarmas al principio; la justificación de auditoría las baja.
- **Al lado, a nivel de esbozo** (no es parte de este plan): cámaras perimetrales con analítica nocturna y aviso al canal
  de seguridad; alarmas de desconexión de inversores, seguidores y strings del monitoreo de planta, cruzadas con la línea
  de la granja (`farm_timeline`); placas de los reportes de visitantes (`placa_repetida`); seriales de módulos y carretes
  en la bitácora de material (§4.4); iluminación y rondas del vigilante (su registro de ingreso es la prueba de la ronda);
  relación con la policía del cuadrante y con la comunidad.

### R.6.9 Datos: la presencia deja de ser solo de técnicos

Nada de esto está aplicado en producción (la última migración de producción es `20261201000000_site_groups.sql`; las de
O&M viven en `oym:`), así que **se cambia antes de escribir o aplicar**:

```sql
-- web/supabase/migrations/20261202050000_site_presence.sql (reemplaza la «oym_presence» de OyM-enm. §A.2)
create type public.presence_kind as enum ('llegada', 'salida');
create type public.location_permission_state as enum ('siempre', 'al_usar', 'negado', 'gps_apagado');

-- Que el teléfono de una cuenta entró o salió del área de una minigranja. Nunca una posición.
create table public.site_presence_events (
  id uuid primary key,                                        -- del teléfono: un reintento no duplica
  user_id uuid not null references auth.users (id) on delete restrict,
  user_role text not null check (char_length(user_role) between 1 and 40),   -- el rol al recibirlo (jwt_role)
  project_id uuid not null references public.projects (id),
  kind public.presence_kind not null,
  occurred_at timestamptz not null,
  client_occurred_at timestamptz,
  received_at timestamptz not null default now(),
  in_risk_window boolean not null,                            -- con la ventana vigente de esa granja al recibirlo
  radius_m integer check (radius_m between 100 and 2000),
  mocked boolean,
  elapsed_ms bigint check (elapsed_ms >= 0),
  boot_count integer,
  auto_time boolean,
  device_id uuid not null
);
create index site_presence_events_user_occurred_idx on public.site_presence_events (user_id, occurred_at);
create index site_presence_events_project_occurred_idx on public.site_presence_events (project_id, occurred_at);
create index site_presence_events_device_idx on public.site_presence_events (device_id);
create index site_presence_events_routine_idx on public.site_presence_events (occurred_at) where not in_risk_window;

create table public.site_permission_events (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete restrict,
  state public.location_permission_state not null,
  observed_at timestamptz not null,
  client_observed_at timestamptz,
  received_at timestamptz not null default now(),
  device_id uuid not null
);
create index site_permission_events_user_observed_idx on public.site_permission_events (user_id, observed_at);

-- Excepción a la ventana de riesgo por granja (no encadenada: es configuración, con su autor).
create table public.farm_risk_windows (
  project_id uuid primary key references public.projects (id),
  from_hour smallint not null check (from_hour between 0 and 23),
  until_hour smallint not null check (until_hour between 0 and 23),
  set_by uuid not null references auth.users (id),
  set_at timestamptz not null default now(),
  constraint farm_risk_windows_not_empty check (from_hour <> until_hour)
);
create index farm_risk_windows_set_by_idx on public.farm_risk_windows (set_by);
```

Las dos tablas de eventos: RLS en la misma migración (`select` si `user_id = auth.uid() or public.is_auditor()`),
inmutabilidad y cadena como en OyM-enm. §A.2, sin escritura directa; `farm_risk_windows`: `select` y escritura solo por
`set_farm_risk_window` (admin con `is_auditor()`).

| Función | Quién | Cambio frente a OyM-enm. §A.2 |
| --- | --- | --- |
| `record_presence_events(p_events jsonb)` | **cualquier rol aprobado** (`jwt_role()` conocido); antes solo `is_om_technician()` | Mismas reglas de llaves, horas y términos (`has_accepted_terms(occurred_at)`); calcula `in_risk_window` y guarda `user_role` |
| `record_permission_events(p_events jsonb)` | cualquier rol aprobado | ídem |
| `presence_farms()` | cualquier rol aprobado | **Nueva**, hermana de `visitable_farms()` (que sigue solo para técnicos, `oym:web/supabase/migrations/20261202010000_oym_farms.sql:340-371`): id, código, punto y radio de toda granja activa; nombre solo con vínculo |
| `presence_risk_window(p_project_id uuid, p_at timestamptz) returns boolean` | interna | La ventana por defecto o la de la granja |
| `set_farm_risk_window(p_project_id uuid, p_from smallint, p_until smallint)` | admin auditor | — |
| `evaluate_presence_alerts(p_from, p_to)` | robot | Reglas de R.6.5; devuelve `person_name` (antes `technician_name`) |
| `farm_timeline(…)` | auditor | Incluye la presencia de cualquier persona, con su rol y empresa |

**`om_alerts`** (`20261202040000`, sin escribir aún): `technician_id` pasa a **`person_id`** («solo si la regla mira la
conducta de una persona»); el tipo `om_alert_rule` agrega `ingreso_en_horario_de_riesgo`, `ingreso_sin_vinculo`,
`ingresos_de_riesgo_repetidos` en vez de `presencia_sin_visita` y `presencia_nocturna`.

**Permiso de la app:** `presence:write` para **todos** los roles (como `usage:write`); `POST /api/presence-events` lo
pide en lugar de `visits:create`.

**Términos:** `TERMS_REQUIRED_ROLES` (`oym:web/app/features/terms/text.ts:19`, hoy solo `tecnico_oym`) pasa a todos los
roles **en la app nativa** (la web no registra ingresos y no se lo pide a los residentes); el texto de OyM-enm. §A.5 se
reescribe con la cláusula de R.6.4 para todos.

## R.7 Lo que cambia en lo construido y en lo no aplicado

**Código ya construido (`fingerprint`, rama `unified`)**

| Archivo | Cambio | Tamaño |
| --- | --- | --- |
| `src/shell/RootNavigator.tsx` | La ruta Klima abre la **casa del rol** (no un menú); pantallas empujadas Jornada, Avisos, Mi registro, Mi cuenta, Qué registra la app, Mis ingresos, capturas | M |
| `src/onsite/home/KlimaCasa.tsx` | Pasa a ser el contenedor de las casas por rol (H1, H4, H5, H7, H8, H14) | M |
| `src/onsite/menu/MenuScreen.tsx`, `menu.ts`, `texts.ts` | **Se reemplazan**: sus filas se reparten entre «Mi registro», «Mi cuenta», Avisos y el botón VISITANTES (R.8) | M |
| `src/onsite/auth/access.ts` | `landingFor` devuelve la casa del rol (`HomeKind`) en vez de una pantalla suelta; `NO_ACCESS` sigue para un rol desconocido | S |
| `src/onsite/navigation/screens.ts` | Pantallas nuevas con su permiso (`JORNADA`, `AVISOS`, `MI_REGISTRO`, `MIS_INGRESOS`, `QUE_REGISTRA`, `MATERIAL`, `VISITANTES`, `PERSONAS`) | S |
| `src/shell/strip.ts` | La franja bajo la asistencia queda solo sin sesión («Crea tu cuenta o entra»); con sesión, la asistencia vuelve sola a la casa | S |
| `src/ui/` | Piezas neutras nuevas: `StatusCard` (muestra estado y abre su pantalla) y `Chip` | S |

No hay código de presencia construido en `fingerprint` (no existe `src/onsite/visits/`): nada que deshacer.

**Migraciones no aplicadas** (todas en `oym:`; producción termina en `20261201000000_site_groups.sql`)

| Migración | Cambio por «registro de ingreso para todos» |
| --- | --- |
| `20261202000000_oym_role_terms.sql` | Ninguna columna. `TERMS_REQUIRED_ROLES` (TS) a todos los roles en la app nativa; el texto de OyM-enm. §A.5 con la cláusula de R.6.4 para todas las cuentas |
| `20261202010000_oym_farms.sql` | Se agrega `presence_farms()` (o va en la de presencia); `visitable_farms()` sigue solo para técnicos |
| `20261202040000_oym_alerts.sql` (por escribir) | `om_alerts.person_id` en vez de `technician_id`; reglas de R.6.5 |
| `20261202050000` (por escribir) | **`site_presence`** en vez de `oym_presence`: tablas por `user_id`, con `user_role` e `in_risk_window`; `farm_risk_windows`; funciones abiertas a todo rol aprobado (R.6.9) |
| `20261202035000_oym_visitors.sql` | Solo funciones (§4.3) |

**Planes que cambian:** TOyM.12 (la primera vez del técnico: términos y permiso) pasa a **todas** las cuentas al
activarse (TP.5); TOyM.17 (`KlimaGeofence`) y TOyM.18 (llegadas y salidas) se mudan de `src/onsite/visits/` a
`src/onsite/presence/` y corren para todo rol aprobado; `presencia_sin_visita` y `presencia_nocturna` se reemplazan
(R.6.5).

## R.8 Dónde cae lo ya diseñado

| Lo diseñado | Dónde queda |
| --- | --- |
| Los cinco puntos (§3) y la revisión | Casa del residente (H1), «Ver ejemplos», «Entendí» y «Te faltó contar» (H2) |
| Línea del día con reportes (UX §3.3) | Casa del residente después de enviar, mientras no hay revisión |
| Entrada, salida, tiempo extra estimado (UX §3.6–3.7) | Tarjeta y pantalla Jornada (H9); casa del operario (H4) |
| Marcar a otra persona (teléfono compartido, UX §2.3) | Dentro de Jornada |
| Visitantes y «HAY DESCONOCIDOS» (OyM-enm. §B; §4) | Residente, líder con obra y SST: botón VISITANTES de la cabecera (H3); técnico, almacenista y vigilante: en su casa; operario: «VI A ALGUIEN EXTRAÑO» |
| Bitácora de material (§4.4) | Casas del almacenista y del vigilante |
| Reportes de SST y del almacén (§3.9) | Casa de SST (H1s); «REPORTE DE AUDIO» en la casa del almacenista (H6b) |
| Visita de O&M (diseño de visitas) | Casa del técnico (H8); abierta, la casa es la visita |
| Cuentas: C0–C8 (§2) | Antes de la casa; «Personas por aprobar» en Avisos; el código de la obra en Mi cuenta |
| Avisos de la oficina (enm. T3.6) | Tarjeta y pantalla Avisos (H10) |
| Racha y tabla de la semana | Mi registro (H11) y al enviar (H2) |
| «Reportes de este teléfono» (UX §4.13) | «Por enviar» dentro de Avisos y la marca ☁ en cada lista |
| Historial unificado (enm. T2.17) | Mi registro › «Mis reportes» |
| Escribir en vez de grabar, recordatorios (F3) | Mi cuenta |
| Tablero, día, avisos de la oficina (F5) | Casa de la oficina (H14) |
| Registro de ingreso (R.6) | Invisible en la casa; aviso al llegar y al salir, «Mis ingresos», «Qué registra la app» |

## R.9 Plan: casa con tarjetas, reconocimiento y registro de ingreso

## TN.1 — Casas por rol y pantallas empujadas

**Archivos**

- Crear: `src/onsite/home/homes.ts` (`homeKindFor`, puro), `src/onsite/home/ReporterHome.tsx`, `WorkerHome.tsx`,
  `StoreHome.tsx`, `GateHome.tsx`, `OymHome.tsx`, `OfficeHome.tsx`, `src/ui/StatusCard.tsx`, `src/ui/Chip.tsx`, pruebas en
  `__tests__/onsite/home/` y `__tests__/ui/`
- Modificar: `src/shell/RootNavigator.tsx`, `src/onsite/home/KlimaCasa.tsx`, `src/onsite/auth/access.ts`,
  `src/onsite/navigation/screens.ts`; borrar `src/onsite/menu/*` cuando sus filas estén en su sitio

**Interfaces**

```ts
export enum HomeKind { REPORTER = 'reporta', STORE = 'almacen', GATE = 'porteria', OYM = 'oym', WORKER = 'jornada', OFFICE = 'obras' }
export function homeKindFor(state: { user: User; hasProject: boolean; reportScreen: boolean }): HomeKind | null
```

**Pruebas**: `every role lands on its home and an unknown role on «No tienes acceso.»`; `nothing is below ENVIAR on the
reporter home`; `at 140 % the cards stack and AUDIO, FOTO and ENVIAR stay`; `cards and VISITANTES are disabled
while recording`; `finishing a capture returns home`; `no screen is more than two levels deep`.

**Commit**: `feat(onsite): una casa por rol con tarjetas de jornada, avisos y mi registro`

## TN.2 — Jornada (tarjeta y pantalla)

**Archivos**: `src/onsite/day/JornadaCard.tsx`, `JornadaScreen.tsx`, `month-overtime.ts` (puro, sobre `src/day/`),
pruebas. **Pruebas**: `overtime of the month adds only days with entry and exit`; `the screen says the hours are from
this phone`; `MARCAR opens attendance with origin MINE and comes back home`.
**Commit**: `feat(onsite): la jornada con sus horas y el tiempo extra del mes`

**Ronda 1 (revisión de TN.2):**

- **De quién son las horas, hasta T2.16.** Son las del perfil actual de la asistencia, que puede no ser la persona con
  sesión. Toda hora o tiempo extra lleva el nombre del perfil («Jornada de Juan Pérez», «Juan Pérez lleva … desde su
  entrada.», «Tiempo extra estimado de Juan Pérez en diciembre»), y la tarjeta «Mi registro» da su número solo si el
  teléfono tiene un único perfil de asistencia; con más, no da número y las horas se ven, con el nombre, en Jornada.
  El enlace cuenta↔perfil de T2.16 reemplaza esta regla.
- **Pendientes del cálculo** (hoy no se cuentan, y la pantalla lo dice: «No cuenta turnos que terminan al día siguiente
  ni festivos.» — sin «medianoche»: la regla de textos no nombra la noche):
  - **Turnos que pasan la medianoche:** la entrada de un día y la salida del siguiente no forman un día completo, así
    que ninguno de los dos suma. Hace falta parear entrada y salida a través de la medianoche, con un tope.
  - **Festivos nacionales:** hoy se estiman como día común. Para nómina son dominicales: se tratarán como el domingo
    (sin estimado) con la lista de festivos que también necesita R.5.

## TN.3 — Avisos y «lo que pediste»

**Archivos**: `web/server/api/blockers/mine.get.ts` (permiso `reports:create`; los bloqueos que abrió quien llama, con
estado y quién cerró) y su prueba; `src/onsite/notices/AvisosCard.tsx`, `AvisosScreen.tsx`, pruebas.
**Pruebas**: `a resident sees only the blockers she opened`; `a closed one says who closed it`; `pending approvals show
only to approvers`. **Commit**: `feat(onsite): avisos con lo que pediste y en qué va`

## TN.4 — Mi registro, Mi cuenta y «Qué registra la app»

**Archivos**: `src/onsite/me/MyRecordScreen.tsx`, `MyAccountScreen.tsx`, `WhatWeRecordScreen.tsx`, `texts.ts`, pruebas.
**Pruebas**: `the card shows the persona's two numbers of R.4.1`; `no user text mentions night, risk hours, alerts,
thefts or reviews` (palabras prohibidas sobre todos los `texts.ts` de `src/` y las cadenas de `Info.plist`); `the
presence line says activo or apagado with one ACTIVAR`.
**Commit**: `feat(onsite): mi registro con horas, reportes a tiempo y qué registra la app`

## TN.5 — `web/`: avisos «a toda la obra»

**Archivos**: migración aditiva (`notices.audience`: `residentes · toda_la_obra`, por defecto `residentes`; lectura para
quien tiene `site_crew` vigente en esas obras), `web/app/features/notices/*`, la casilla en `/avisos`, pruebas.
**Pruebas** (`test-db.sh`): `a worker reads only notices to his whole site`; `an old notice keeps its audience`.
**Commit**: `feat(notices): avisos para toda la obra, también para los operarios`

## TN.6 — `web/`: «Lo vi» y respuesta de la oficina a un bloqueo (v1.1, con F5)

**Archivos**: migración aditiva (`blockers.acknowledged_by`, `acknowledged_at`, `office_note` ≤ 300), botones en el
tablero, prueba `the resident sees «En revisión» and the office's answer`. **Commit**:
`feat(blockers): la oficina responde lo que piden las obras`

## TN.7 — Prueba con cinco personas de obra

- [ ] Dos residentes, un almacenista, dos operarios (uno de contratista), en obra, con un teléfono de gama baja.
- [ ] Tareas: enviar el reporte del mediodía; ver el tiempo extra del mes; marcar salida; avisar desconocidos; encontrar
  «Mis ingresos». Se mide si lo logran sin ayuda y con cuántos toques.
- [ ] Si ≥ 2 de 5 no encuentran la jornada o Mi registro, se pasa al respaldo H15. Resultado en
  `docs/klima-onsite/pruebas/2026-12-casa-con-tarjetas.md`.

## TK.1 — `web/`: reportes a tiempo

**Archivos**

- Crear: `web/supabase/migrations/20261204010000_on_time.sql` (`non_working_days` con los festivos de 2026–2027,
  `my_on_time(p_month date)`, `on_time_by_person(p_from date, p_to date)`), `web/supabase/tests/on_time.sql`,
  `web/server/api/me/on-time.get.ts` y su prueba
- Modificar: `web/app/features/ranking/*` (texto «a tiempo seguidos»)

**Pruebas**: `a report recorded offline before the moment ended counts on time`; `a report recorded in the next moment
counts for that one`; `an inaudible report never counts`; `Sundays, holidays and site stoppages neither count nor
break`; `the moment in progress does not break the streak`; `nobody reads another person's numbers except the office`.

**Commit**: `feat(ranking): reportes a tiempo, primero para cada persona`

## TP.1 — `web/`: registro de ingreso para todas las cuentas (base)

**Archivos**: `oym:web/supabase/migrations/20261202050000_site_presence.sql` (R.6.9) y sus bloques en `access.sql`.
**Pruebas**: `any approved role stores its own entries and only the auditors read them`; `a pending account stores
nothing`; `a coordinate sent by mistake leaves no trace`; `in_risk_window follows the farm's window or the default`;
`an entry before accepting the terms is dropped`.
**Commit**: `feat(db): registro de ingreso a las minigranjas para todas las cuentas`

## TP.2 — `web/`: API, catálogo y términos

**Archivos**: `web/server/api/presence-events.post.ts` (`presence:write`), `web/server/api/presence-farms.get.ts`,
`web/app/config/permissions.ts`, `web/app/features/terms/text.ts` (todos los roles en la app nativa; texto de R.6.4).
**Pruebas**: `every role holds presence:write`; `the catalog carries names only for linked farms`; `the terms text has no
word about night, risk hours, alerts or thefts`. **Commit**: `feat(presence): API y catálogo de minigranjas para todas las cuentas`

## TP.3 — `web/`: reglas internas y su entrega

**Archivos**: `20261202040000_oym_alerts.sql` (`person_id`, tipo con las reglas de R.6.5), `evaluate_presence_alerts`,
el barrido, `farm_risk_windows` con `set_farm_risk_window`, pruebas en `access.sql`.
**Pruebas** (una por borde): `10 min inside the window is high and 9 is nothing`; `a guard at his own farm raises
nothing`; `a visit of one's own lowers it to nothing`; `a contractor at a farm not his is medium by day`; `a second one
in 30 days raises the repeated rule once`; `a justified one lowers the next 90 days`; `daytime at one's own farm raises
nothing`. **Commit**: `feat(alerts): ingresos en horario de riesgo o sin vínculo, solo para auditoría`

## TP.4 — Teléfono: geocercas para todos (TOyM.17 y TOyM.18, mudados)

**Archivos**: `src/onsite/presence/` (`KlimaGeofence`, `presence-queue.ts`, `nearest-farms.ts` puro), pruebas.
**Pruebas**: `the phone registers the 90 nearest farms on Android and 18 on iOS and refreshes on leaving the region`;
`a pass-by under two minutes is never sent`; `no coordinate is ever written to onsite.db`; `an entry inside the window
is sent at once when there is signal`. **Commit**: `feat(onsite): registro de ingreso a las minigranjas en segundo plano`

## TP.5 — Teléfono: primera vez (términos, P1 y permisos)

**Archivos**: `src/onsite/presence/FirstRunScreen.tsx`, `permission-flow.ts`, `ios/Facial/Info.plist` (los dos textos de
R.6.4), `android/app/src/main/AndroidManifest.xml` (`ACCESS_BACKGROUND_LOCATION`, `POST_NOTIFICATIONS`), pruebas.
**Pruebas**: `P1 shows before any system permission`; `«Ahora no» opens the home and never asks again on its own`;
`denying keeps reports and attendance working`. **Commit**: `feat(onsite): primera vez con el registro de ingreso, en palabras claras`

## TP.6 — Teléfono: avisos al llegar y al salir

**Archivos**: `src/onsite/presence/arrival-prompts.ts` (puro: horario de avisos, una vez al día, solo con perfil y sin
entrada), `notifications.ts`, pruebas. **Pruebas**: `no prompt outside 5 a. m.–7 p. m. except a guard at his own farm`;
`no arrival prompt with an entry today`; `a technician gets «¿Abres la visita?»`.
**Commit**: `feat(onsite): te avisamos al llegar para que no se te olvide marcar`

## TP.7 — Teléfono: «Mis ingresos»

**Archivos**: `src/onsite/presence/MyEntriesScreen.tsx` (lee `onsite.db`, 30 días), prueba `it shows what the phone
recorded and what is still to send`. **Commit**: `feat(onsite): mis ingresos a las minigranjas`

## TP.8 — Jurídica, contratos y tiendas (dueño)

- [ ] Abogado colombiano: la cláusula de R.6.4 y los puntos de R.6.7 (finalidad general, consultas sobre alertas,
  libertad del consentimiento).
- [ ] Cláusula para los contratos con contratistas y la línea del letrero de cada minigranja.
- [ ] Declaración de ubicación en segundo plano en Play Console, con video; textos de App Store.

## TP.9 — `web/`: retención

**Archivos**: la purga del diseño §12.1 con `PRESENCE_ROUTINE_RETENTION_DAYS = 90`, `PRESENCE_RISK_RETENTION_MONTHS = 24`
y 12 meses para permisos; prueba `routine entries go at 90 days and the ones under review stay`.
**Commit**: `feat(db): los ingresos rutinarios se borran a los 90 días`

---

# 1. Decisión 1 — La identidad visual es la de la asistencia

## 1.1 Inventario: cómo se ve Solé Face ID, en código

**Color** (`src/facial/constants/theme.ts:5-42`). Comentario del propio archivo: la paleta se «retokenizó a la
paleta Solé del rediseño de Figma» (`theme.ts:8-10`).

| Clave | Hex | Dónde se ve | Contraste |
| --- | --- | --- | --- |
| `paper` | `#FFFFFF` | Fondo de Login y Dashboard (`LoginScreen.tsx:211`, `DashboardScreen.tsx:550`) | — |
| `background` | `#F9FAFB` | Fondo del resultado (`ResultadoReconocimientoScreen.tsx:206`); texto de botón sobre azul (`LoginScreen.tsx:251`) | sobre azul 14,4:1 |
| `primary` = `brandNavy` | `#152644` | Botón principal, píldoras, texto de marca (`theme.ts:10,27`) | blanco encima 15,1:1 |
| `primaryLight` = `brandSkyLight` | `#EDF8FD` | Insignia del logo, fila activa, chip «Sede» (`theme.ts:14,30`; `LoginScreen.tsx:24`) | — |
| `brandLime` | `#E2FF65` | Botón secundario «CAMBIAR DE CUENTA», banda de demo (`LoginScreen.tsx:255`, `DashboardScreen.tsx:557`) | azul encima 13,5:1 |
| `brandSky` | `#8CC3E1` | Acentos de cámara: puntos del anillo, indicador (`ReconocimientoFacialScreen.tsx:638,644`) | sobre negro 11,0:1 |
| `brandGreen` / `brandGreenLight` / `brandLimeBorder` | `#ADDD05` / `#F7FDDD` / `#DCFF42` | Tarjeta «Check-In» hecha (`DashboardScreen.tsx:625`) | `#ADDD05` sobre `#F7FDDD` **1,5:1** |
| `brandIndigo` / `brandIndigoLight` | `#1D3663` / `#E5EBF8` | Tarjeta «Check-Out» hecha, hora (`DashboardScreen.tsx:626,638`) | 10,0:1 |
| `redAlert` / `redAlertLight` | `#F02450` / `#FFEFF3` | Chip «Registrar» (`DashboardScreen.tsx:640`) | blanco encima **4,1:1** |
| `textPrimary` | `#111827` | Texto principal | 17,7:1 |
| `textSecondary` | `#6B7280` | Texto secundario | **4,8:1** |
| `textMuted` | `#9CA3AF` | Rol, placeholders, enlace de demo (`DashboardScreen.tsx:578`, `LoginScreen.tsx:264`) | **2,5:1** |
| `success` / `warning` / `error` | `#10B981` / `#F59E0B` / `#EF4444` | Íconos de resultado, banda de sincronización | **2,5 / 2,2 / 3,8:1** |
| Tintes de tarjetas (locales) | `#E9F8E1` · `#E5F1F8` · `#F8FFE9` | Las tres tarjetas informativas del Login (`LoginScreen.tsx:21-23`) | texto `#111827` ≥ 15:1 |

**Tipografía.** Fuente del sistema: no hay un solo `fontFamily` en `src/facial/**` (búsqueda en todo `src/`).
Tamaños más usados: **13 sp (31 veces), 15 (19), 12 (17), 16 (13), 14 (11), 11 (9)**; solo 6 usos de 18. Pesos
altos en títulos: 22/800 en el resultado (`ResultadoReconocimientoScreen.tsx:218`), 18/800 en modales
(`DashboardScreen.tsx:675`), 64/900 en la cuenta regresiva (`ReconocimientoFacialScreen.tsx:647`). Botones en
MAYÚSCULAS, 13/700 (`LoginScreen.tsx:249-252`) o 16/700 (`PrimaryButton.tsx:49-52`).

**Espacio y radios** (`theme.ts:68-85`): `Spacing` 4·8·16·24·32·48 y margen lateral 16/20/24 según ancho
(`theme.ts:76`); `Radii` 8·16·24·32 y píldora 9999. Tarjetas de 20–23 dp (`LoginScreen.tsx:234`,
`DashboardScreen.tsx:616`); modales de 24 (`DashboardScreen.tsx:673`); insignia del logo 93×93 con radio 29
(`LoginScreen.tsx:215-224`).

**Botones.** Principal: **píldora azul** de 52 dp con texto blanco 16/700 (`PrimaryButton.tsx:33-55`); en el Login,
píldora azul con texto en MAYÚSCULAS y **flecha a la derecha** (`LoginScreen.tsx:121-124,244-253`). Secundario:
**píldora lima** con texto azul (`LoginScreen.tsx:126-132,254-261`) o blanca con borde gris de 1,5 dp
(`PrimaryButton.tsx:44-48`). Enlace terciario subrayado gris (`LoginScreen.tsx:262-267`).

**Tarjetas y encabezados.** Tarjeta informativa: fondo tinte, ícono 28 dp, título y descripción
(`LoginScreen.tsx:196-208,232-242`). Tarjetas de Check-In/Check-Out: blancas, radio 23, borde 1 dp `#F3F4F6` y
sombra 0,04 (`DashboardScreen.tsx:615-622`), con chip de hora o chip rojo «Registrar». Encabezado del Dashboard:
avatar de iniciales 46 dp + logo Solé + rol (`DashboardScreen.tsx:278-290`); píldora de lugar con ícono de
ubicación y flecha (`:311-328`); **barra inferior flotante** en píldora con campana y perfil (`:409-421,650-663`).
Sombras suaves (`theme.ts:44-66`), la grande teñida de azul.

**Íconos.** PNG propios en `src/facial/assets/`: `icon_sun_fog` (entrada), `icon_moon` (salida),
`icon_location`, `icon_user`, `icon_notification`, `icon_shield_tick`, `icon_personalcard`, `icon_home_wifi`,
`icon_people`, flechas; más Feather para lo demás (`cloud-off`, `refresh-cw`, `check`, `x`, `search`:
`DashboardScreen.tsx:8,339,367`).

**Tono de los textos.** De tú y tranquilizador sobre la privacidad: «seguridad y transparencia en campo»,
«Reconocimiento facial al 100% local en el dispositivo», «Funciona sin internet», «Tus fotos nunca se comparten con
terceros» (`LoginScreen.tsx:100-115`). Llamados en MAYÚSCULAS: «INGRESAR A MI CUENTA», «COMENZAR MI REGISTRO»
(`:122,140`). Mezcla inglés y mayúscula inicial: «Check-In», «Check-Out», «Face ID Solenium», «Sincronización
Pendiente», «Identidad Verificada» (`DashboardScreen.tsx:381,395,342`; `ReconocimientoFacialScreen.tsx:536`;
`ResultadoReconocimientoScreen.tsx:169`).

**Cámaras.** Fondo negro, título blanco 18/700, instrucción 22/800 («Mira fijamente a la cámara»), subtítulo 13 al
60 %, anillo con puntos celestes, cuenta regresiva 64/900, botones redondos translúcidos de 44 dp, error con velo
85 % y píldora roja «Reintentar» (`ReconocimientoFacialScreen.tsx:536-585,593-665`).

**Nombre, ícono y arranque.** «Solé Face ID» en Android e iOS (`android/app/src/main/res/values/strings.xml:2`,
`ios/Facial/Info.plist:9-10`); `applicationId "co.solenium.facial"`, versión 1.3.3
(`android/app/build.gradle:100,104`). Ícono: **«S» lima con gota celeste sobre azul**
(`android/app/src/main/res/mipmap-*/ic_launcher.png`). Arranque: Android, ventana blanca (`styles.xml:4-8`); iOS,
la pantalla de plantilla con «Facial» y «Powered by React Native» (`ios/Facial/LaunchScreen.storyboard:19-28`)
— **un error a corregir**. Tema claro único: el tema de Android fuerza blanco y no hay nada oscuro en `theme.ts`.

**El cascarón nuevo, comparado** (capturas `01-inicio.png`, `02-signin.png`): sol de Feather como logo
(`src/shell/EntryScreen.tsx:69-75`), botones rectangulares de radio 12 con borde 2 dp (`src/ui/BigActionButton.tsx:78-87`),
texto 18–28 sp, sin logo Solé, sin tarjetas, sin lima. Se ve como la web (tokens «Jornada» derivados de
`web/app/assets/css/tailwind.css`, UX §6.2), no como la app que la gente ya usa.

## 1.2 Veredicto

- **Se adopta la identidad de la asistencia** en todo lo nuevo: paleta azul/lima/celeste, píldoras en MAYÚSCULAS con
  flecha, tarjetas con ícono sobre tintes suaves, insignia redonda con escudo, logo Solé, íconos PNG propios, sombras
  suaves, el tono tranquilizador sobre los datos.
- **No se adopta su letra**: 12–13 sp con gris `#9CA3AF` (2,5:1) no se lee al mediodía en obra, y botones de 52 dp
  quedan cortos con guantes. Se mantienen texto ≥ 18 sp, toques ≥ 56 dp y cuerpo ≥ 7:1. **Desacuerdo con el dueño
  en este punto**, con la forma más segura de hacer lo que pide: la piel es de Solé Face ID y la letra es de obra.
- **`src/facial/**` no se toca** (congelado): ya es la identidad. La enm. T4.7 («piel Jornada en la asistencia»)
  **queda cancelada**: la asistencia no cambia de piel, es el cascarón el que se le parece. Sus fallas de contraste
  quedan como riesgo conocido (§6.2) y como arreglo opcional de un solo archivo cuando el dueño lo autorice
  (TI.7, fuera del alcance de ahora).
- **Tema claro único**, como la asistencia (`styles.xml:6-8`) y la pantalla de campo de la web (UX §6.2).
- El código conserva los nombres `JORNADA_*` y `TextRole`: renombrar 15 archivos no le da nada al usuario. El
  sistema se llama, en estos documentos, **«Jornada, piel Solé»**.

## 1.3 Tokens nuevos de `src/ui/tokens.ts`

Mismos nombres, valores nuevos. Se **agregan** cinco claves (las tarjetas y los estados hechos de la asistencia).

| Token | Hoy (`src/ui/tokens.ts:2-24`) | Nuevo | De dónde sale | Contraste (mín. 7:1 texto, 3:1 estado) |
| --- | --- | --- | --- | --- |
| `fondo` | `#FFFFFF` | `#FFFFFF` | `paper` (`theme.ts:7`) | — |
| `fondoSuave` | `#F3F5F8` | `#EDF8FD` | `brandSkyLight` (`theme.ts:30`) | `tinta` 16,4:1 · `tintaSuave` 7,1:1 |
| `tinta` | `#0B1220` | `#111827` | `textPrimary` (`theme.ts:15`) | 17,7:1 sobre blanco |
| `tintaSuave` | `#3A4556` | **`#475467`** (ajuste) | `textSecondary #6B7280` da 4,8:1; `#4B5563` (subtítulo del Login, `LoginScreen.tsx:228`) da 7,56:1 en blanco pero **6,998:1** sobre `fondoSuave`. Se oscurece un paso hacia el azul | 7,7:1 blanco · 7,1:1 `fondoSuave` · 7,2:1 `exitoFondo` |
| `divisor` | `#C7CDD6` | `#E5E7EB` | `border` (`theme.ts:24`) | 1,2:1: **solo** líneas decorativas, nunca texto ni borde de estado |
| `marca` | `#152644` | `#152644` | `brandNavy` | blanco encima 15,1:1 |
| `sobreMarca` | `#FFFFFF` | `#FFFFFF` | texto de `PrimaryButton` (`PrimaryButton.tsx:54`) | 15,1:1 |
| `acento` | `#E2FF65` | `#E2FF65` | `brandLime` | `marca` encima 13,5:1; nunca línea sobre blanco |
| `grabando` | `#A30D0D` | **`#9F1239`** (ajuste) | tono de `redAlert #F02450` (blanco encima 4,1:1), oscurecido | blanco encima 8,0:1 |
| `grabandoAnillo` | `#FFC9C9` | `#FECDD3` | familia de `redAlertLight` (`#FFEFF3` no se ve sobre blanco) | decorativo |
| `exito` | `#14532D` | **`#365314`** (ajuste) | tono de `brandGreen #ADDD05` (1,6:1), oscurecido | 8,7:1 blanco · 8,3:1 `exitoFondo` |
| `exitoFondo` | `#DCFCE7` | `#F7FDDD` | `brandGreenLight`: la tarjeta de entrada hecha (`DashboardScreen.tsx:625`) | `tinta` 16,9:1 |
| `aviso` | `#FFF0C2` | `#FEF3C7` | `warningLight` (`theme.ts:21`) | `tinta` 15,9:1 |
| `avisoTinta` | `#7A2E00` | **`#7C2D12`** (ajuste) | el `#92400E` de la banda de sincronización (`DashboardScreen.tsx:606`) da 6,4:1 sobre `aviso` | 8,4:1 sobre `aviso` · 9,4:1 blanco |
| `peligro` | `#A11212` | **`#991B1B`** (ajuste) | `error #EF4444` (3,8:1), oscurecido | 8,3:1 blanco. Sobre `peligroFondo` el texto va en `tinta` (14,5:1) |
| `peligroFondo` | `#FDE2E2` | `#FEE2E2` | `errorLight` | — |
| `foco` | `#1D3E8A` | `#1D3663` | `brandIndigo` (`theme.ts:39`) | 11,9:1 |
| `velo` | `rgba(11,18,32,0.5)` | `rgba(17,24,39,0.5)` | velo del modal del Login (`LoginScreen.tsx:270`) | — |
| `camaraFondo` · `camaraTinta` · `camaraAcento` | `#000` · `#FFF` · `#8CC3E1` | iguales | `brandSky` | acento sobre negro 11,0:1 |
| **`marcaSuave`** (nueva) | — | `#E5EBF8` | `brandIndigoLight`: salida hecha (`DashboardScreen.tsx:626`) | `marca` encima 10,0:1 |
| **`acentoBorde`** (nueva) | — | `#DCFF42` | `brandLimeBorder`: borde de entrada hecha | decorativo; el estado lo dice el texto «✓ Entrada 7:02 a. m.» |
| **`tarjetaVerde` · `tarjetaAzul` · `tarjetaLima`** (nuevas) | — | `#E9F8E1` · `#E5F1F8` · `#F8FFE9` | tarjetas informativas (`LoginScreen.tsx:21-23`) | `tinta` ≥ 15,4:1 |

**Dónde se ajustó la paleta y por qué:** cinco valores (`tintaSuave`, `grabando`, `exito`, `avisoTinta`, `peligro`)
son el mismo tono de la asistencia oscurecido lo mínimo para pasar 7:1 como texto. Ninguno cambia de familia de
color: el rojo sigue siendo el rosado-rojo de `redAlert`, el verde sigue siendo el de la lima.

**Tipografía** (`JORNADA_TYPE`, `tokens.ts:51-59`): mismos tamaños (todos ≥ 18 sp); pesos al estilo de la
asistencia: `DISPLAY` 48/52 **900**, `TITLE_XL` 28/32 **800**, `TITLE` 24/30 **800**; el resto igual. `TypeStyle.fontWeight`
pasa a `'400' | '600' | '700' | '800' | '900'`. Fuente del sistema, como la asistencia. Mayúsculas en los verbos de
los botones grandes, como hoy.

**Radios** (`JORNADA_RADIUS`, `tokens.ts:79`): `control` 12 → **9999** (píldora, `PrimaryButton.tsx:36`), `sheet`
20 → **24** (`Radii.lg`); se agregan `campo: 12` (cajas de texto: una caja píldora se lee como botón) y
`tarjeta: 20` (`LoginScreen.tsx:234`).

**Bordes:** `JORNADA_BORDER` igual (2 dp control, 3 dp foco): el borde gris de 1,5 dp de la asistencia no se ve al
sol. El contorno pasa de `tinta` a **`marca`**, que es el azul de la asistencia.

**Sombras** (nuevo `JORNADA_SHADOW`, de `theme.ts:44-66`): `tarjeta` (negro, 0,07, radio 10, elevación 4) y
`hoja` (azul `#152644`, 0,25, radio 16, elevación 8). Las tarjetas llevan sombra **y** borde 1 dp `divisor`, como
las de Check-In (`DashboardScreen.tsx:619-621`): al sol la sombra no se ve y el borde sí. Fondos siempre opacos
(la regla de `theme.ts:11-13` sobre manchas en Android).

**Espacio:** igual (`JORNADA_SPACE`, margen 16 = el `ph` de la asistencia en teléfonos < 380 dp, `theme.ts:76`).

**Botones** (`BigActionButton`): `FILLED` = píldora azul; `OUTLINE` = píldora blanca con borde 2 dp `marca`;
**nueva `ACCENT`** = píldora lima con texto azul (el «CAMBIAR DE CUENTA» de la asistencia); `DANGER` y `QUIET`
iguales, `QUIET` subrayado como el enlace de demo. Prop nueva `trailingArrow?: boolean` (la flecha de
`LoginScreen.tsx:123`). Alturas iguales: 56 / 64 / 80.

## 1.4 Pantallas del cascarón: qué cambia y cómo (360×760 dp)

Glifos: `[🛡]` insignia redonda `fondoSuave` con `icon_shield_tick` · `Solé` logo `sole_logo.png` 88×34 ·
`(▸)` flecha · `[G]` logo de Google · `[]` logo de Apple · `⚠` alerta · `☰` menú. «píldora azul» = `FILLED`;
«píldora lima» = `ACCENT`; «contorno» = `OUTLINE`.

**I1 — Inicio** (teléfono sin perfiles y sin sesión; reemplaza `01-inicio.png`). El contenido de las puertas es el de
la decisión 2 (§2.3); aquí manda la forma.

```
┌────────────────────────────────────────┐
│                                        │ 24
│               ╭────────╮               │
│               │  [🛡]  │               │ insignia 96, radio 30, fondoSuave, sombra tarjeta
│               ╰────────╯               │
│                  Solé                  │ logo 88×34
│              Klima Onsite              │ TITLE_XL 28/800 tinta
│     Reportes y jornada de obra.        │ BODY 18 tintaSuave
│                                        │
│ ╭────────────────────────────────────╮ │ tarjetaVerde, radio 20
│ │ [🎙] Cuenta lo que pasa en la obra │ │ LABEL 18/600
│ │      Con tu voz y fotos. Sirve sin │ │ BODY 18 tintaSuave
│ │      internet.                     │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ tarjetaAzul
│ │ [☀] Tus horas, bien contadas       │ │ icon_sun_fog
│ │      Marcas con tu cara y ves tus  │ │
│ │      horas extra.                  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 64 · botón de Google (tema claro, borde #747775)
│ │ [G]  Continuar con Google          │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · píldora lima
│ │      ENTRAR CON CORREO             │ │
│ ╰────────────────────────────────────╯ │
│      Marcar asistencia sin cuenta      │ 56 · QUIET subrayado (mientras la gracia lo permita)
│            Una app de Solé             │ BODY tintaSuave
└────────────────────────────────────────┘
```

Alto: 24 + 96 + 12 + 34 + 8 + 32 + 4 + 24 + 24 + 172 (dos tarjetas) + 24 + 64 + 12 + 56 + 8 + 56 + 40 ≈ **690 dp**
de 712 útiles: cabe con navegación por gestos y se desplaza con tres botones o letra al 140 % (ya es un
`ScrollView`, `EntryScreen.tsx:77-84`). En iPhone, encima de Google va «Continuar con Apple» del mismo tamaño
(regla de Apple: el botón de Apple no puede ser menos visible que los otros), y las tarjetas se juntan en una.

**El botón de Google no es azul de Solé, a propósito:** las reglas de marca de Google admiten solo el botón claro,
oscuro o neutro con su «G» (tema claro: fondo blanco, borde 1 dp `#747775`, texto `#1F1F1F`); un botón azul con
«Continuar con Google» arriesga el rechazo en la verificación de la pantalla de consentimiento. Es una píldora, que
Google sí permite. Su borde `#747775` sobre blanco da 4,6:1 (≥ 3:1).

**I2 — Entrar con correo** (reemplaza `02-signin.png`; solo para cuentas invitadas: residentes y oficina de hoy)

```
┌────────────────────────────────────────┐
│ ‹ Volver                               │ 56 · BackButton
│                                        │
│ Entrar con correo                      │ TITLE_XL 28/800
│ Para residentes y oficina con cuenta.  │ BODY tintaSuave
│                                        │
│ Correo                                 │ LABEL 18/600
│ ┌────────────────────────────────────┐ │ 64 · radio campo 12 · borde 2 dp tinta
│ │                                    │ │
│ └────────────────────────────────────┘ │
│ Contraseña                             │
│ ┌──────────────────────────┐┌────────┐ │
│ │                          ││MOSTRAR │ │ 64 · contorno
│ └──────────────────────────┘└────────┘ │
│ ╭────────────────────────────────────╮ │ 64 · píldora azul con flecha
│ │            ENTRAR               ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ¿Olvidaste tu contraseña?              │ 56 · QUIET → envía el enlace
│ ¿No tienes cuenta? Usa Google.         │ BODY tintaSuave
└────────────────────────────────────────┘
```

«¿Olvidaste tu contraseña?» deja de decir «Pídele a tu coordinador…» (`src/onsite/home/texts.ts:10`): llama al
endpoint que ya existe (`web/server/api/auth/recover.post.ts:14-31`, misma respuesta exista o no la cuenta) y la
pantalla dice «Si el correo tiene cuenta, te llegó un enlace para crear una contraseña nueva.».

**I3 — La franja bajo la asistencia** (Login de la asistencia, sin sesión; reemplaza «¿Residente u oficina? Entra
con tu cuenta», `src/shell/texts.ts:13`)

```
│      … Login de la asistencia, intacto (congelado) …      │
│  ( INGRESAR A MI CUENTA ▸ )   ( CAMBIAR DE CUENTA )       │ los de LoginScreen.tsx:121-132
├────────────────────────────────────────┤
│ [👤] Crea tu cuenta o entra         ▸  │ 56 · fondoSuave · borde superior 2 dp divisor → marca
└────────────────────────────────────────┘
```

Con sesión, la franja no hace falta: la asistencia se abre desde la casa y vuelve sola a ella (R.4, R.7).

**I4 — El menú ☰ desaparece.** Lo que tenía se reparte en la casa con tarjetas (§R.4): Jornada (Mi asistencia,
asistencia de otra persona), Avisos (avisos de la oficina, personas por aprobar), Mi registro (tabla de la semana, mis
reportes) y Mi cuenta (abrir en el navegador, salir, eliminar mi cuenta). Las filas de Mi registro y Mi cuenta usan
`MenuRow` con el ícono en un cuadro de 36×36 `fondoSuave` (`DashboardScreen.tsx:676`).

**I5 — «Usa la web»** (`src/onsite/home/UseWebScreen.tsx`; mismos textos, `src/onsite/home/texts.ts:23-26`)

```
┌────────────────────────────────────────┐
│ 0054 · Magangué Occidente          [☰] │ 56
│               ╭────────╮               │
│               │  [🌐]  │               │ insignia 96 fondoSuave
│               ╰────────╯               │
│      Por ahora, reporta en la web      │ TITLE_XL 28/800 centrado
│  Tu reporte sigue en Klima Onsite en   │ BODY tintaSuave
│  el navegador.                         │
│ ╭────────────────────────────────────╮ │ 64 · píldora azul con flecha
│ │  ABRIR EN EL NAVEGADOR          ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · contorno
│ │  MARCAR ASISTENCIA                 │ │
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

**I6 — Compuerta «Preparando la asistencia…»** (`src/facial/FacialGate.tsx` ya usa los tokens de `src/ui`, así que
cambia sola; textos de `src/facial/gate-texts.ts:3-9` intactos): insignia 96 con `icon_shield_tick`, «Preparando la
asistencia…» `TITLE`, «La primera vez puede tardar hasta un minuto.» `BODY`, indicador `marca`; la falla en tarjeta
`peligroFondo` con «REINTENTAR» píldora azul y «VOLVER» contorno.

## 1.5 Lo que esto le hace a «Hoy» y al reporte

«Hoy» pasa a ser **la casa del residente con tarjetas** (§R.4, H1–H2b), que manda sobre este apartado. De la
estructura de UX §3.1 se queda: la lista de qué contar sobre AUDIO, la línea de estado, y AUDIO, FOTO y ENVIAR que
nunca se mueven (FOTO y ENVIAR ahora en una fila). La piel:

- Encabezado: obra y momento, con el botón VISITANTES a la derecha (sin ☰).
- Cuarto del día: tarjetas radio 20 con sombra; **entrada hecha** en `exitoFondo` + borde `acentoBorde` con chip de
  hora, **salida hecha** en `marcaSuave` (los dos estados de la asistencia, `DashboardScreen.tsx:623-626`); íconos
  `icon_sun_fog` (entrada) y `icon_moon` (salida). Las palabras siguen siendo **«Entrada» y «Salida»**, no
  «Check-In/Check-Out»: es la regla de poca lectura (UX §7). La asistencia congelada sigue diciendo «Check-In» en su
  Dashboard: una diferencia de palabra que se acepta mientras siga congelada.
- AUDIO: círculo azul 144–208 con micrófono blanco y aro lima de 4 dp (la vista previa); grabando, `grabando #9F1239`
  con anillo `grabandoAnillo`.
- FOTO y ENVIAR: una fila de dos píldoras de 64 dp (contorno y azul); «ENVIAR ASÍ» en contorno.
- La lista de qué contar: renglones 20 sp con ○ / ✓ `exito` / ! sobre `aviso` (UX §3.4 R4), con los cinco puntos de §3.

La casa del operario (H4) es nueva y se pinta con esta piel; el Dashboard de la asistencia sigue igual detrás de
MARCAR.

## 1.6 Nombre, ícono y arranque

- **Nombre: «Klima Onsite».** La función principal es el reporte (decisión anterior del dueño), la web en producción
  ya se llama así y la ficha de tienda se planeó con ese nombre (plan F4). Subtítulo de tienda: «de Solé».
- **Ícono: se queda el «S» lima con gota celeste sobre azul** que hoy tienen instalado cientos de trabajadores. Se
  **reemplaza** la enm. T4.1 (sol y panel de `web/public/icon.svg` sobre azul): para gente de poca lectura, el ícono
  es la app; si cambia en una actualización, «se borró la app» y llaman al residente. Es coherente con la decisión
  1: la cara visible de la app es la de Solé. Android: ícono adaptativo con la «S» en primer plano y `#152644` de
  fondo, monocromo para Android 13.
- **Arranque:** blanco con el logo Solé (`sole_logo.png`) centrado, como el Login de la asistencia. Android 12+
  muestra el ícono sobre la ventana blanca de `styles.xml:8`: no hace falta librería. iOS: se corrige
  `LaunchScreen.storyboard` (hoy «Facial» y «Powered by React Native», `:19-28`).
- **Aviso único del nombre** (enm. T4.8): el texto pasa a «Solé Face ID ahora se llama Klima Onsite» / «Marcas igual
  que siempre: con tu cara.» / «Tus datos siguen en este teléfono.» / «ENTENDIDO».
- **Costo si nos equivocamos:** cambiar el ícono después es un archivo y una versión; recuperar la confianza de quien
  creyó perder la app no.

## 1.7 Plan: re-pintar (tareas pequeñas y mecánicas)

Van después de lo hecho hasta T2.5 y antes de T2.10 («Hoy»): todo lo que se pinte después nace con la piel.

## TI.1 — Tokens con la identidad Solé

**Archivos**

- Modificar: `src/ui/tokens.ts`, `__tests__/ui/tokens.test.ts`

**Interfaces**

```ts
// src/ui/tokens.ts — mismos nombres, valores de §1.3, cinco claves nuevas
export const JORNADA_COLORS = { /* … */ marcaSuave: '#E5EBF8', acentoBorde: '#DCFF42',
  tarjetaVerde: '#E9F8E1', tarjetaAzul: '#E5F1F8', tarjetaLima: '#F8FFE9' } as const;
export interface TypeStyle { fontSize: number; lineHeight: number; fontWeight: '400' | '600' | '700' | '800' | '900' }
export const JORNADA_RADIUS = { control: 9999, campo: 12, tarjeta: 20, sheet: 24 } as const;
export const JORNADA_SHADOW = {
  tarjeta: { shadowColor: '#000000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.07, shadowRadius: 10, elevation: 4 },
  hoja: { shadowColor: '#152644', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 16, elevation: 8 },
} as const;
```

**Pruebas** (`tokens.test.ts`, las seis de hoy con los valores nuevos, más):

- `every text tone reaches 7:1 on fondo, fondoSuave, exitoFondo and aviso`.
- `the brand colors are the attendance's` (`marca`, `acento`, `camaraAcento`, `exitoFondo`, `marcaSuave` iguales a
  `src/facial/constants/theme.ts`, leído como texto: `src/ui` no puede importarlo).
- `divisor is never a text tone`.
- `every type role is at least 18 sp` y `every button height is at least 56 dp` (siguen).

**Pasos**

- [ ] Pruebas nuevas: fallan. Cambiar valores. Verde, typecheck, lint.
- [ ] Commit: `style(ui): la piel de Solé Face ID en los tokens, con letra y contraste de obra`

## TI.2 — Piezas con la forma de la asistencia

**Archivos**

- Modificar: `src/ui/BigActionButton.tsx` (píldora, `ACCENT`, `trailingArrow`, contorno `marca`),
  `src/ui/Sheet.tsx` (radio 24, sombra `hoja`), `src/ui/StatusBand.tsx` (botón píldora), `src/ui/MenuRow.tsx`
  (ícono en cuadro 36 `fondoSuave`), `src/onsite/auth/SignInScreen.tsx` (cajas con `JORNADA_RADIUS.campo`),
  `__tests__/ui/big-action-button.test.tsx`, `__tests__/ui/field-pieces.test.tsx`
- Crear: `src/ui/Card.tsx` (`tone: CardTone (BLANCA, VERDE, AZUL, LIMA, HECHO_ENTRADA, HECHO_SALIDA)`), con su prueba

**Pruebas**: `the accent variant is lime with brand text`; `buttons are pills and text fields are not`;
`a card has a visible border besides its shadow`; las de hoy siguen (doble toque, foco, 56 dp).

**Pasos**: prueba → implementación → verde → commit `style(ui): píldoras, tarjetas y hojas como en la asistencia`.

## TI.3 — Íconos de la asistencia en `src/ui`

**Archivos**

- Crear: `src/ui/assets/` con **copias** (no movidos: la asistencia está congelada) de `icon_sun_fog`, `icon_moon`,
  `icon_location`, `icon_user`, `icon_shield_tick`, `icon_personalcard`, `icon_home_wifi`, `icon_people`,
  `icon_arrow_right`, `sole_logo`; `src/ui/BrandIcon.tsx` (`name: BrandIconName`); `__tests__/ui/brand-icon.test.tsx`
- Respeta `module-boundaries.test.ts:59-70` (un `require` relativo dentro de `src/ui`).

**Pruebas**: `every brand icon is a copy byte-identical to the attendance's` (compara con `src/facial/assets`);
`a brand icon is hidden from screen readers unless it has a label`.

**Commit**: `feat(ui): íconos y logo de Solé para el cascarón`

## TI.4 — Cascarón con la piel Solé (mismo contenido)

**Archivos**

- Modificar: `src/shell/EntryScreen.tsx` (insignia, logo, tarjetas; las dos puertas de hoy, todavía),
  `src/shell/ShellStrip.tsx`, `src/onsite/home/UseWebScreen.tsx`, `src/onsite/home/UpdateSheet.tsx`, y sus pruebas
  en `__tests__/shell/` y `__tests__/onsite/`. El menú y `KlimaCasa` no se pintan: los reemplaza TN.1.

**Pruebas**: `Inicio shows the Solé logo and keeps one header for screen readers`; las de `entry-screen.test.tsx` y
`shell-strip.test.tsx` siguen verdes con los mismos textos.

**Pasos**: verde; capturas de TI.6; commit `style(shell): Inicio, franja, menú y «usa la web» con la piel de Solé`.

## TI.5 — Nombre, ícono y arranque

**Archivos**

- Modificar: `android/app/src/main/res/values/strings.xml` (`app_name` «Klima Onsite»), `ios/Facial/Info.plist`
  (`CFBundleDisplayName`), `ios/Facial/LaunchScreen.storyboard` (blanco + logo Solé), íconos solo si falta el
  adaptativo; `src/shell/texts.ts` (`RENAME_TEXTS` de §1.6)
- **No** cambian `applicationId` ni el bundle id: cambiarlos es otra app en las tiendas y pierde a quien ya la tiene.

**Pruebas**: `the launcher keeps the Solé icon` (hash de `mipmap-*/ic_launcher.png` igual al de 1.3.3);
`the iOS launch screen has no template text`; `the app is called Klima Onsite on both platforms`.

**Commit**: `chore(app): Klima Onsite con el ícono de Solé y arranque sin plantilla`

## TI.6 — Lista de capturas (para el dueño)

- [ ] En un Android de 360×760 (densidad por defecto), letra al 100 % y al 140 %: Inicio, Entrar con correo, Login
  de la asistencia con la franja, menú, «Usa la web», compuerta, «Hoy» R2. Al lado, el Login y el Dashboard de la
  asistencia: **mismo azul, misma lima, mismas píldoras, misma insignia**.
- [ ] Al sol, al mediodía: todo texto legible a un brazo de distancia (Apéndice B del plan).
- [ ] Con guantes: ningún toque falla en botones de 56.
- [ ] Guardar en `docs/klima-onsite/capturas/2026-12-piel-sole/` (sin datos personales).

## TI.7 — (opcional, solo con autorización) Contraste de la asistencia

Un arreglo de un archivo: `textMuted #9CA3AF → #6B7280` y `textSecondary #6B7280 → #4B5563` en
`src/facial/constants/theme.ts`, sin tocar nada más. **No se hace ahora**: el módulo está congelado. Se propone
como arreglo de legibilidad si el dueño lo clasifica como error.

---

# 2. Decisiones 2 y 3 — Todas las personas con cuenta

## 2.1 Veredicto

**Hazlo, pero distinto.** Cada persona que tenga la app tiene cuenta, entrando con **Google** (Apple en iPhone) y
nunca tecleando una contraseña nueva; correo y contraseña solo para quien la oficina invita. **La asistencia nunca
espera a la cuenta**, y una cuenta nueva **no puede nada** hasta que alguien de su obra la apruebe.

Por qué sí: la cuenta da nombre a quien reporta visitantes o desconocidos (decisión 5), quita el día de mañana los
secretos compartidos que hoy viajan compilados en el APK (`src/facial/services/BackendService.ts:5,190-208` los lee de
`BACKEND`), permite desactivar a quien se va, y une cédula ↔ persona ↔ obra en el servidor sin mover una sola
plantilla de cara.

**Los tres riesgos más fuertes y cómo el diseño los quita**

| # | Riesgo | Qué lo quita |
| --- | --- | --- |
| R1 | **El día de la actualización, cientos no pueden marcar** (nómina, horas extra, reclamos laborales). La 1.3.3 marca sin cuenta y la gente no lee instrucciones | **Gracia**: la asistencia abre igual que hoy (`src/shell/entry.ts:23-26`), con un paso «Crea tu cuenta» que se puede saltar. Una bandera remota (`accountNudge`: `off · suave · diario · obligatorio`) sube la presión sin publicar versión, y **ningún valor bloquea marcar**: en `obligatorio` el botón «MARCAR ASISTENCIA» sigue debajo. La bandera se lee sin sesión y su valor guardado sobrevive sin señal |
| R2 | **Cualquier Gmail entra**: el registro libre con Google crea cuentas para cualquiera | **Negar por defecto**, como ya hace el servidor: una cuenta nueva no tiene rol (`web/server/utils/auth-api.ts:83-89`; `web/docs/ARCHITECTURE.md:378-379`), así que no tiene permisos ni filas (`jwt_role()` vacío, `web/supabase/migrations/20261128000000_site_reports.sql:23-28`). El rol solo llega por una **aprobación** de alguien de esa obra, con código de obra + cédula, por una función que comprueba quién aprueba y qué rol da (§2.5). Pruebas en `test-db.sh` con una cuenta sin aprobar |
| R3 | **Cuentas que no son de quien dicen**: el teléfono tiene la cuenta de Google del hijo o de la empresa; la persona olvida con qué correo entró; dos personas reclaman la misma cédula | Antes de enviar, la pantalla muestra **con qué correo entró** y ofrece «Usar otro correo». La cédula es única en el servidor (HMAC único): un segundo reclamo de la misma cédula no se aprueba solo, va a la oficina. Recuperar = volver a tocar «Continuar con Google»; si perdió esa cuenta de Google, la oficina desliga y la persona reclama de nuevo |

**Desacuerdos con el dueño, dichos claro, y lo más seguro para hacer lo que pide:**

1. *«Correo y contraseña, incluso personal»*: sí al correo personal, **a través de Google** (todo Android ya tiene uno),
   no tecleando correo y contraseña. Con cientos de trabajadores, la contraseña tecleada produce olvidos diarios,
   correos mal escritos y enlaces de confirmación que nadie abre. Correo y contraseña queda para las cuentas que la
   oficina invita (residentes y oficina de hoy, que ya entran así).
2. *«Todas las personas»*: la cuenta es **de quien tiene el teléfono**. En un teléfono compartido (el de la residente
   donde marca la cuadrilla, UX §2.3), los demás siguen marcando con su cara y su cédula, como hoy, sin iniciar
   sesión: exigir una sesión por persona en ese teléfono rompe la marcación de la mañana. Esas personas tienen su
   cuenta en **su** teléfono, si lo tienen; si no, su cédula ya los identifica en la asistencia.
3. *Fecha límite*: se decide no ponerla ahora. Se sube la presión con la bandera cuando ≥ 80 % de las personas
   activas tengan cuenta (§2.4).

## 2.2 Métodos, orden y textos

| Plataforma | Orden en Inicio | Por qué |
| --- | --- | --- |
| Android | 1. **Continuar con Google** (botón de Google, 64 dp) · 2. ENTRAR CON CORREO (píldora lima, 56) · 3. «Marcar asistencia sin cuenta» (enlace, solo mientras la bandera lo permita) | Toda persona con Android tiene ya una cuenta de Google en el teléfono: cero contraseñas |
| iPhone | 1. **Continuar con Apple** · 2. Continuar con Google · 3. ENTRAR CON CORREO · 4. enlace | Apple exige «Iniciar sesión con Apple» cuando la app ofrece un inicio de terceros (pauta 4.8 de App Store), y que no sea menos visible |

Textos exactos (viven en `src/onsite/account/texts.ts`, nuevos **N**, se aprueban sin frenar):

| Dónde | Texto |
| --- | --- |
| Botón Google | «Continuar con Google» (el texto oficial de Google en español) |
| Botón Apple | «Continuar con Apple» (el componente nativo de Apple) |
| Botón correo | «ENTRAR CON CORREO» |
| Enlace | «Marcar asistencia sin cuenta» |
| Sin señal | «Necesitas señal para crear tu cuenta.» / «Sin señal puedes marcar asistencia, como siempre.» |
| Google cancelado | (nada: vuelve a Inicio sin mensaje) |
| Google falló | «No pudimos entrar con Google. Intenta otra vez.» |
| Cuenta de otro | «Entraste como {correo}.» / «¿No es tu correo? Usar otro» |

## 2.3 Primera vez de un trabajador nuevo

1. Instala la app (o se la instala el residente). Abre en **Inicio** (I1, §1.4).
2. Toca «Continuar con Google» → el selector de cuentas de Android (del sistema) → elige la suya. El teléfono obtiene
   un *ID token* de Google y lo cambia por una sesión en `POST /api/auth/native/id-token` (§2.7).
3. El servidor responde con la sesión y `client.account = sin_reclamar` (no tiene rol). La app abre **«Una cosa más»**
   (C1): código de la obra, cédula, nombre, para quién trabaja y la autorización de datos.
4. ENVIAR → `POST /api/auth/native/claim`. Respuesta siempre igual: «Recibido». La app abre **«En revisión»** (C2),
   con MARCAR ASISTENCIA a la vista.
5. Mientras tanto marca asistencia como hoy (inscribe su cara la primera vez: el flujo de la asistencia, intacto).
6. El residente ve «Personas por aprobar · 1» en Avisos (en la web, en su menú, mientras la app no esté instalada), ve nombre, «C. C. terminada en 7890»,
   la empresa y si está en la lista de la obra; toca **APROBAR** y elige el rol (Trabajador por defecto).
7. En el teléfono del trabajador, al volver a abrir la app o tocar «Revisar otra vez», `my_account_status()` dice
   `activa`; la app renueva la sesión (`/api/auth/native/refresh`, que trae el rol nuevo en el token), pide una vez
   los términos y el registro de ingreso (P1, §R.6.4) y abre su casa (§5.1). Si el teléfono tiene un perfil de cara con
   esa cédula, queda enlazado (§2.6).

**C0 — «Falta que te activen»** (sesión sin reclamar, si la persona salió de C1 con «Ahora no»; texto de la referencia)

```
┌────────────────────────────────────────┐
│ Hola, Juan                             │ 64 · HEADING (nombre de Google)
├────────────────────────────────────────┤
│ ╭────────────────────────────────────╮ │ aviso · borde 2 dp avisoTinta
│ │ Falta que te activen               │ │ LABEL
│ │ Tu cuenta aún no está ligada a una │ │ BODY
│ │ obra.                              │ │
│ ╰────────────────────────────────────╯ │
│ Mientras tanto, puedes marcar tu       │ BODY tintaSuave
│ jornada como siempre.                  │
│ ╭────────────────────────────────────╮ │ 64 · azul con flecha (solo con perfil de cara o para inscribirse)
│ │ [☀] MARCAR ENTRADA              ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · lima → C1
│ │ TENGO UN CÓDIGO DE MI OBRA         │ │
│ ╰────────────────────────────────────╯ │
│          Salir de esta cuenta          │ QUIET 56
└────────────────────────────────────────┘
```

**C1 — «Una cosa más»** (sesión sin reclamar)

```
┌────────────────────────────────────────┐
│ Entraste como persona@example.com     │ BODY tintaSuave
│ ¿No es tu correo? Usar otro            │ QUIET 56
│ Una cosa más                           │ TITLE_XL 28/800
│ Con esto tu residente sabe quién eres. │ BODY
│ Código de la obra                      │ LABEL · te lo da tu residente
│ ┌────────────────────────────────────┐ │ 64 · 6 letras y números, mayúsculas solas
│ │ K 7 P 2 Q X                        │ │
│ └────────────────────────────────────┘ │
│ Tu cédula                              │ LABEL
│ ┌────────────────────────────────────┐ │ 64 · teclado numérico, 5 a 12 dígitos
│ │ 1045678901                         │ │
│ └────────────────────────────────────┘ │
│ Tu nombre y apellido                   │ LABEL
│ ┌────────────────────────────────────┐ │ 64 · lleno con el de Google o el del perfil de cara
│ │ Juan Pérez                         │ │
│ └────────────────────────────────────┘ │
│ Trabajas para                          │ LABEL
│ ( Solé )  ( Un contratista )           │ 56 · chips; con contratista, una caja «¿Cuál?» opcional
│ [✓] Autorizo el uso de mis datos para  │ 56 · casilla 32
│     darme la cuenta. Leer la           │
│     autorización                       │ QUIET → hoja con el texto de §2.9
│ ╭────────────────────────────────────╮ │ 64 · píldora azul con flecha, anclada abajo
│ │            ENVIAR               ▸  │ │
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

Errores en el renglón de cada caja, `peligro`: «Escribe los 6 caracteres del código.» · «Ese código no es de ninguna
obra. Pídeselo a tu residente.» · «Escribe solo los números de tu cédula.» · «Escribe tu nombre y apellido.» ·
«Para crear la cuenta tienes que autorizar el uso de tus datos.». Se desplaza; ENVIAR nunca sale de la pantalla.

**C2 — «En revisión»** (sesión con reclamo pendiente: es la pantalla de «negado por defecto»)

```
┌────────────────────────────────────────┐
│               ╭────────╮               │
│               │  [🕘]  │               │ insignia 96 fondoSuave
│               ╰────────╯               │
│      Tu cuenta está en revisión        │ TITLE_XL 28/800 centrado
│   Juan Pérez · cédula terminada en     │ BODY
│   7890 · obra 0054                     │
│   Tu residente o la oficina la         │ BODY tintaSuave
│   aprueba. Mientras tanto, marca como  │
│   siempre.                             │
│ ╭────────────────────────────────────╮ │ 64 · píldora azul con flecha
│ │ [☀] MARCAR ASISTENCIA           ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · píldora lima
│ │      REVISAR OTRA VEZ              │ │
│ ╰────────────────────────────────────╯ │
│   Corregir mis datos                   │ QUIET → C1 lleno (cancela el reclamo pendiente)
│   Salir de esta cuenta                 │ QUIET
└────────────────────────────────────────┘
```

«REVISAR OTRA VEZ» sin cambios: «Todavía no la aprueban.» en la línea de estado (`StatusLine`). Sin señal:
«Sin señal. Revisamos cuando vuelva.».

**C3 — Rechazada:** misma insignia; «No aprobaron tu cuenta» / «Puede ser el código o la cédula. Pídele a tu
residente el código de la obra y envía otra vez.» / ENVIAR DE NUEVO (píldora azul → C1) / MARCAR ASISTENCIA
(contorno).

**C4 — Desactivada** (la persona salió de la empresa, §2.6): «Tu cuenta está desactivada» / «Si es un error, habla
con la oficina.» / MARCAR ASISTENCIA (contorno; la asistencia la decide Sunboarding, no esta cuenta) / «Salir de
esta cuenta».

**C5 — Sin señal al crear la cuenta:** después de tocar Google sin red, una hoja: «Necesitas señal para crear tu
cuenta.» / «Sin señal puedes marcar asistencia, como siempre.» / MARCAR ASISTENCIA (píldora azul) / «Ahora no».

## 2.4 La transición de quienes ya marcan sin cuenta

**Qué pasa con lo que tienen en el teléfono: nada.** `zentrack.db` (perfiles con su vector, cédula, nombre, rol,
consentimiento v5, y las marcaciones sin enviar con su foto) no se migra ni se lee distinto. Las marcaciones siguen
saliendo con el mecanismo de hoy (`publishPendingRegistros`, `BackendService.ts:281-292`). Entrar o salir de una
cuenta **nunca** borra perfiles ni marcaciones (UX §7, «Teléfono compartido»). Desinstalar los pierde, como hoy: la
actualización es en el mismo paquete (`co.solenium.facial`, que no cambia: TI.5).

**Qué ven, según la bandera `accountNudge`** (la sirve `GET /api/auth/native/config` sin sesión; el teléfono guarda
el último valor; sin valor guardado, `suave`):

| Valor | Teléfono con perfiles, sin sesión | Teléfono sin perfiles, sin sesión |
| --- | --- | --- |
| `off` | Como 1.3.3: el Login de la asistencia, sin franja | Inicio con «Marcar asistencia sin cuenta» |
| **`suave`** (al publicar) | Login de la asistencia + franja «Crea tu cuenta o entra» (I3) | Inicio con el enlace «Marcar asistencia sin cuenta» |
| `diario` (dos semanas después) | Lo de `suave` + **una vez al día, al volver al Dashboard después de una marcación**, la hoja C6. Nunca antes de marcar | Igual que `suave` |
| `obligatorio` (con fecha del dueño) | Al abrir, la pantalla C7 **con «MARCAR ASISTENCIA» como segundo botón**; la asistencia sigue entera | Inicio **sin** el enlace: para inscribir una cara nueva hay que crear la cuenta (queda pendiente y ya puede marcar) |

**C6 — Hoja diaria «Crea tu cuenta»** (sobre el Dashboard, después de una marcación)

```
┌────────────────────────────────────────┐
│               ▬▬▬▬▬▬                   │
│ ✓ Marcaste tu entrada.                 │ BODY exito
│ Crea tu cuenta                         │ TITLE 24/800
│ Con tu Google, en un minuto. Sigues    │ BODY
│ marcando igual: con tu cara.           │
│ ╭────────────────────────────────────╮ │ 64 · botón de Google
│ │ [G]  Continuar con Google          │ │
│ ╰────────────────────────────────────╯ │
│              Ahora no                  │ QUIET 56 · no vuelve hasta mañana
└────────────────────────────────────────┘
```

**C7 — Pantalla de `obligatorio`:** insignia `[👤]`; «Desde el {fecha}, todos entran con su cuenta» / «Tus marcas y tu
cara siguen en este teléfono.» / botón de Google (o Apple) / MARCAR ASISTENCIA (contorno) / ENTRAR CON CORREO (QUIET).

**Valores por defecto ya elegidos:** se publica en `suave`; a las dos semanas, `diario`; `obligatorio` solo cuando el
dueño ponga fecha y haya ≥ 80 % de cuentas activas entre las personas que marcaron el último mes (se mide con las
aprobaciones contra la nómina de Sunboarding, a mano, hasta F8). La bandera es también el **interruptor de
emergencia**: `off` devuelve la app a 1.3.3 en comportamiento sin publicar versión.

**El paso de reclamo, más corto para quien ya tiene perfil:** si el teléfono tiene un solo perfil, C1 llega con el
nombre de ese perfil (el puente ya da nombres, `src/facial/bridge.ts:11-22`). La cédula se teclea una vez: el
puente **nunca** saca una cédula del módulo (`bridge.ts:30-33`), así que la comparación la hace el módulo
(`matchProfile(cedula)`, §2.6).

## 2.5 Roles, quién aprueba y qué puede una cuenta sin aprobar

**Roles nuevos** (texto en `app_metadata.role`, como `tecnico_oym`: no hay tipo enum en la base,
`web/supabase/migrations/20261202000000_oym_role_terms.sql:3-6`):

| Rol | Etiqueta | Qué puede (v1) | Permisos | Su obra, en |
| --- | --- | --- | --- | --- |
| `trabajador` | **Operario** | Marcar asistencia (no depende de la cuenta), «VI A ALGUIEN EXTRAÑO» en su obra, avisos de su obra | `terms:accept`, `usage:write`, `presence:write`, `visitors:report` (la base le deja crear solo reportes con desconocidos, §4.3) | `site_crew` |
| `vigilante` | Vigilante | Visitantes completo, desconocidos, revisión de salida de material | `terms:accept`, `usage:write`, `presence:write`, `visitors:report`, `materials:log` | `site_crew` |
| `almacenista` | Almacenista | **Reporte del almacén** por audio, entrada y salida de material, visitantes, desconocidos | `projects:read`, `reports:create`, `ranking:read`, `notices:read`, `terms:accept`, `usage:write`, `presence:write`, `visitors:report`, `materials:log` | `project_assignments` |
| `sst` | SST | **Reporte de seguridad** por audio, visitantes, desconocidos | `projects:read`, `reports:create`, `ranking:read`, `notices:read`, `terms:accept`, `usage:write`, `presence:write`, `visitors:report` | `project_assignments` (solo un admin la pone) |

A `residente`, `lider_regional` y `admin` se les suma `people:approve`; a `admin`, `people:manage` (importar la lista,
desligar, desactivar). Ningún permiso se agrega antes que su consumidor (regla de `web/app/config/permissions.ts:10-11`).
La matriz completa, con todos los roles, está en §5.2.

**Quién aprueba — un camino principal y uno de respaldo**

- **Principal: código de obra + cédula + un toque de quien responde por la obra.** Cada obra tiene un código de 6
  caracteres que el residente ve en «Mi cuenta» y en «Personas por aprobar» (y puede rotar). El trabajador lo escribe en C1; el reclamo llega a esa
  obra; el residente (o el líder regional con esa obra, o un admin) lo aprueba **viendo a la persona en la obra**. Si
  la obra tiene lista de personal cargada, la fila dice «En la lista» y propone el rol; la lista **ayuda, no aprueba**.
- **Respaldo: la oficina.** Un admin ve todos los reclamos (los de más de 48 h sin decidir, primero), aprueba los de
  obras sin residente (granjas en operación, sedes), resuelve cédulas repetidas, e invita por correo a quien no tiene
  Google (el enlace de contraseña es la invitación, `auth-api.ts:163-170`).
- **Qué rol puede dar quien aprueba:** el residente y el líder, solo `trabajador` (Operario), `almacenista` o
  `vigilante`, y solo en una obra de su terreno (`is_project_member`). El operario y el vigilante quedan en `site_crew`;
  el almacenista, en `project_assignments` (reporta). Nunca sobrescribe un rol que ya exista. `sst`, los roles de
  oficina y el de residente los pone un admin o el operador, como hoy.
- Se descartan como principales: la lista de personal sola (los contratistas cambian gente cada semana y la lista
  llega tarde), el QR (cámara y permisos en la primera pantalla; queda para después como atajo del mismo código) y
  la auto-aprobación por cédula (una cédula no es secreta: está en cada planilla).

**C8 — «Personas por aprobar»** (residente; en la web hoy, en la app desde Avisos)

```
┌────────────────────────────────────────┐
│ ‹  Personas por aprobar                │ 56
│ Código de la obra: K7P-2QX   CAMBIAR   │ BODY · contorno 56
├────────────────────────────────────────┤
│ ╭────────────────────────────────────╮ │ tarjeta blanca radio 20
│ │ Juan Pérez                         │ │ HEADING 20/700
│ │ Cédula terminada en 7890 · Solé    │ │ BODY tintaSuave
│ │ ✓ En la lista de la obra           │ │ BODY exito (o «No está en la lista», tintaSuave)
│ │ Hace 20 min                        │ │
│ │ ( Operario ▾ )                     │ │ 56 · rol propuesto (Operario, Almacenista, Vigilante)
│ │ ( APROBAR ▸ )  ( NO ES DE AQUÍ )   │ │ 56 · píldora azul · contorno
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │
│ │ Luis Gómez · …                     │ │
└────────────────────────────────────────┘
```

**Una cuenta sin aprobar no puede nada en el servidor:** sin rol, `ROLE_PERMISSIONS` no tiene entrada
(`web/app/config/permissions.ts:84-86`) y RLS no le devuelve filas. Solo puede llamar, por estar bajo `/api/auth`
(rutas sin permiso por diseño, `permissions.ts:141-155`): `native/config`, `native/claim`, `native/refresh`,
`native/logout` y `native/delete-account`. En el teléfono ve C1, C2, C3 o C4, y puede marcar asistencia.

## 2.6 Cuenta ↔ cédula ↔ cara ↔ persona: qué se guarda dónde

| Dato | Teléfono | Servidor Klima | Sunboarding |
| --- | --- | --- | --- |
| Vector de la cara, fotos de inscripción | `zentrack.db`, **nunca sale** | Nada | Nada |
| Foto de cada marcación | Hasta enviarla | Nada | Como hoy |
| Cédula | En el perfil de cara (`src/facial/types/index.ts`, `Persona.cedula`) | **HMAC-SHA256** con un pimienta del servidor + los 4 últimos dígitos. Nunca en claro | Como hoy (`cedula_snapshot` en cada marca) |
| Nombre | En el perfil | `people.full_name` (el aprobado) y `app_metadata.name` | Como hoy |
| Enlace cuenta ↔ perfil de cara | `attendance_link:<userId> = <personaId>` en `onsite_kv` (UX §2.4) | Nada | Nada |
| Enlace cuenta ↔ persona ↔ obra | — | `people.user_id`, `site_crew` | Nada (hasta F8) |

- **Por qué HMAC y no hash ni texto:** una cédula tiene pocos valores posibles; un hash simple se revierte probando
  todas en minutos. Con HMAC y la llave fuera de la base (`runtimeConfig.cedulaPepper`, privada), una copia de la base
  no revela cédulas. Los 4 últimos dígitos bastan para que un humano distinga a dos Juan Pérez. **Costo si nos
  equivocamos:** perder la llave obliga a recargar la lista desde una fuente con cédulas (RR. HH. o Sunboarding); se
  guarda en el gestor de secretos con respaldo.
- **En el teléfono, el enlace por cédula:** después de un reclamo aceptado por el servidor («Recibido»), la app pide
  al módulo `matchProfile(cedula)` — entra una cédula, sale un `personaId` o nada; la cédula no sale del módulo — y
  si hay un perfil escribe el enlace local. Si hay varios perfiles y ninguno coincide, no enlaza; «Mi asistencia» lo
  corrige como hoy (UX §2.4). `matchProfile` es la **única** adición a `src/facial/bridge.ts`, la costura de
  integración (enm. T1.7b), no a la asistencia.
- **Salir de la empresa:** un admin marca la persona `retirado` (`retire_person`): termina su `site_crew`, deja su rol
  vacío y borra sus sesiones (`auth.sessions`), así que el siguiente refresco falla y el teléfono queda en C4. Lo que
  grabó sigue siendo de la empresa (reportes con `author_id … on delete restrict`). Sunboarding desactiva su
  asistencia por su propio proceso (se le avisa a RR. HH.; F8 lo automatiza).
- **Eliminar mi cuenta** (exigido por App Store, pauta 5.1.1(v), y por Google Play cuando la app crea cuentas): Mi
  registro › Mi cuenta › «Eliminar mi cuenta» → hoja «Se borra tu cuenta y tu correo. Tus reportes quedan en la empresa sin tu correo. Tu
  cara sigue solo en este teléfono.» / ELIMINAR MI CUENTA (`DANGER`) / Cancelar → `POST /api/auth/native/delete-account`:
  correo reemplazado por uno anónimo, identidades de Google/Apple desligadas, rol vacío, sesiones borradas,
  `people.user_id` en nulo. En iPhone, además, la app pide una autorización nueva de Apple y el servidor **revoca** el
  token con la API de Apple (exigido desde 2022). Página web pública con las mismas instrucciones para la ficha de Play.

## 2.7 Diseño técnico

**Flujo nativo con ID token, aditivo a `web/server/api/auth/native/*`**

1. Teléfono: Google (`GoogleSignin.signIn()` → `idToken`) o Apple (`appleAuth.performRequest` con `nonce` = SHA-256 de
   uno aleatorio → `identityToken`).
2. `POST /api/auth/native/id-token` `{ provider: 'google' | 'apple', idToken, nonce? }` → el servidor llama a Supabase
   `POST /auth/v1/token?grant_type=id_token` con `{ provider, id_token, nonce }` (nueva `GrantType.ID_TOKEN` en
   `auth-api.ts:30-33`, junto a `PASSWORD` y `REFRESH`) y responde `NativeSessionResponse` como `native/login`
   (`login.post.ts:22-40`), con `client.account` nuevo. `signInWithGoogle` (el 501 de `auth-api.ts:217-225`, del flujo
   web) no se toca.
3. Desde ahí la sesión es la de hoy: llavero, `refresh`, `logout` (T1.2, T1.5).

**Librerías para RN 0.85 con Nueva Arquitectura** (se verifican en el spike TC.0 antes de construir encima):

| Para | Paquete | Nota |
| --- | --- | --- |
| Google | `@react-native-google-signin/google-signin` (versión gratuita, API «original», ≥ 13, compatible con Nueva Arquitectura) | `GoogleSignin.configure({ webClientId, iosClientId })`; el `idToken` sale con audiencia = el cliente web. En Android no trae `nonce`; en iOS, si trae uno que no controlamos, se activa «Skip nonce checks» en Supabase |
| Apple | `@invertase/react-native-apple-authentication` | Solo iOS. Apple da el nombre **solo la primera vez**: se manda al servidor para llenar C1 |
| SHA-256 del nonce | Ninguno nuevo si `crypto.subtle` no está en Hermes: el paquete de Apple trae su propio nonce/sha | Decidir en el spike |

**Lo que el dueño crea (valores por defecto ya elegidos; ninguno bloquea el diseño)**

- **Google Cloud** (proyecto «Klima Onsite» en la organización de Solenium): pantalla de consentimiento externa
  «Klima Onsite», logo Solé, correo de soporte, alcances `openid email profile` (no piden verificación más allá de la
  de marca). Tres clientes OAuth: **Web** (es la audiencia del token; va en Supabase), **Android** (paquete
  `co.solenium.facial` y el **SHA-1 de la llave de firma de Play App Signing** — Play vuelve a firmar el APK, así que
  el SHA-1 del keystore propio no basta —, más el de la llave de subida y el de depuración), **iOS** (bundle
  `co.solenium.facial`, `ios/Facial.xcodeproj/project.pbxproj:303`).
- **Apple Developer:** capacidad «Sign in with Apple» en el App ID `co.solenium.facial`; una llave `.p8` con SIWA
  (Key ID, Team ID) para revocar tokens al eliminar una cuenta. No hace falta Service ID mientras la web no ofrezca
  Apple.
- **Supabase Auth:** proveedor Google activo con «Client IDs» = cliente web e iOS; proveedor Apple activo con «Client
  IDs» = `co.solenium.facial`; **confirmación de correo encendida** (las cuentas de Google y Apple llegan ya
  confirmadas); longitud mínima 8 (`web/app/features/auth/schemas.ts:12`), protección de contraseñas filtradas si el
  plan la tiene, sin reglas de composición; límites de tasa por defecto. Si el plan tiene el *hook* «before user
  created», se usa para rechazar registros por correo que no vengan de una invitación; si no, la confirmación de
  correo y el negar por defecto bastan (una cuenta así no confirma ni puede nada).
- **Secretos nuevos del servidor** (privados, en `runtimeConfig`, sin valores en `.env.example`):
  `NUXT_CEDULA_PEPPER` (≥ 32 bytes aleatorios), `NUXT_APPLE_TEAM_ID`, `NUXT_APPLE_KEY_ID`, `NUXT_APPLE_PRIVATE_KEY`.
  Públicos del teléfono (no son secretos): los dos *client IDs* de Google, en la config nativa.
- **Banderas** (privadas, servidas por `native/config`): `NUXT_ACCOUNT_NUDGE` (`off|suave|diario|obligatorio`),
  `NUXT_ACCOUNT_DEADLINE` (fecha o vacío), `NUXT_SIGN_IN_METHODS` (`google,apple,password`: apagar Google si su
  configuración falla, sin publicar versión).

**Postura frente a la enumeración de cuentas:** entrar y recuperar ya responden igual exista o no la cuenta
(`login.post.ts:36-37`, `recover.post.ts:7-13`); el reclamo responde «Recibido» esté o no la cédula en la lista o
ligada a otra cuenta (eso lo ve quien aprueba); solo el **código de obra** equivocado se dice, porque sin eso la
persona espera para siempre; los códigos se rotan y el reclamo está limitado.

**Límites de tasa** (en la base, sin infraestructura nueva): ≤ 5 reclamos por cuenta en 24 h y uno pendiente a la vez
(`claim_account`); ≤ 20 aprobaciones por minuto por aprobador (evita un script); `native/config` cacheable 5 min.

**`app_metadata` y `user_metadata`:** `app_metadata` (solo el servidor la escribe): `role`, `name` (el aprobado),
`native_report`, `auditor`, `demo`. `user_metadata` (lo que trae Google/Apple, editable por el usuario): nombre y foto,
**solo para mostrar** antes de la aprobación (`auth-api.ts:35-40,76-82`); nunca decide nada.

**Cómo se escribe el rol sin la `service_role`:** `approve_claim` es una función `security definer` cuyo dueño puede
escribir `auth.users.raw_app_meta_data`; empieza comprobando quién llama, qué obra y qué rol, como `assign_project`
(`web/supabase/migrations/20261130050000_roles_assignments.sql:296-344`). El token nuevo trae el rol en el siguiente
refresco (`jwt_role()` lee el JWT). **Plan B** si en producción el dueño de la función no puede escribir
`auth.users`: un *custom access token hook* que lee el rol de `people`/`site_crew` (y `toUser` lo lee del token);
se decide en TC.1 con una prueba contra el proyecto de pruebas.

**RLS: los trabajadores no entran a `project_assignments`.** Esa tabla da, por RLS, **lectura de los reportes del
terreno** (`is_project_member`, `20261130050000_roles_assignments.sql:88-97,206-212`) y **escritura de reportes**
(`can_report_in`, `:102-112,213-214`), aunque la app no les dé el permiso: cualquiera con sesión puede hablarle a la
base con su token (`web/docs/ARCHITECTURE.md:595-597`). Por eso la obra de un trabajador, almacenista o vigilante va en
una tabla propia, `site_crew`, y una función propia, `is_site_crew(project_id)`, que solo usan visitantes (y luego la
bitácora). `assign_project` sigue rechazando estos roles (`:318-321`). Prueba: «un trabajador con obra no lee ni
escribe reportes de su terreno».

**Modelo de datos** (migración `web/supabase/migrations/20261203000000_people_accounts.sql`; solo agrega)

```sql
create type public.person_status as enum ('activo', 'retirado');
create type public.claim_status as enum ('pendiente', 'aprobada', 'rechazada');
-- Los roles que da quien aprueba en obra. Los de oficina no están: los pone el operador.
create type public.field_role as enum ('trabajador', 'almacenista', 'vigilante');

create table public.people (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 3 and 120),
  -- HMAC-SHA256(pimienta del servidor, solo dígitos). La base nunca ve la cédula.
  cedula_hmac text not null unique check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  cedula_last4 text not null check (cedula_last4 ~ '^[0-9]{4}$'),
  company text not null check (char_length(company) between 1 and 80),
  user_id uuid unique references auth.users (id) on delete restrict,
  status public.person_status not null default 'activo',
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  retired_by uuid references auth.users (id),
  constraint people_retired_check check ((status = 'retirado') = (retired_at is not null))
);
create index people_created_by_idx on public.people (created_by);
create index people_retired_by_idx on public.people (retired_by);

create table public.site_crew (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  project_id uuid not null references public.projects (id),
  -- Quien no reporta: el almacenista reporta y va en project_assignments (§R.3).
  role public.field_role not null check (role in ('trabajador', 'vigilante')),
  assigned_by uuid not null references auth.users (id),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  constraint site_crew_ends_after_start check (ended_at is null or ended_at >= assigned_at)
);
create unique index site_crew_one_active_idx on public.site_crew (person_id) where ended_at is null;
create index site_crew_project_active_idx on public.site_crew (project_id, role) where ended_at is null;
create index site_crew_assigned_by_idx on public.site_crew (assigned_by);

create table public.project_join_codes (
  project_id uuid primary key references public.projects (id),
  code text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{6}$'),   -- sin 0/O ni 1/I
  rotated_at timestamptz not null default now(),
  rotated_by uuid references auth.users (id)
);

-- Una versión del texto de autorización entra en su propia migración cuando jurídica la aprueba.
create table public.account_consent_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now()
);

create table public.account_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  project_id uuid not null references public.projects (id),
  cedula_hmac text not null check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  cedula_last4 text not null check (cedula_last4 ~ '^[0-9]{4}$'),
  claimed_name text not null check (char_length(claimed_name) between 3 and 120),
  company text not null check (char_length(company) between 1 and 80),
  person_id uuid references public.people (id),          -- la fila de la lista que coincide, si hay
  consent_version text not null references public.account_consent_versions (version),
  status public.claim_status not null default 'pendiente',
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decided_role public.field_role,
  constraint account_claims_decided_check check ((status = 'pendiente') = (decided_at is null)),
  constraint account_claims_role_check check ((status = 'aprobada') = (decided_role is not null))
);
create unique index account_claims_one_pending_idx on public.account_claims (user_id) where status = 'pendiente';
create index account_claims_project_pending_idx on public.account_claims (project_id, created_at) where status = 'pendiente';
create index account_claims_user_created_idx on public.account_claims (user_id, created_at desc);
create index account_claims_cedula_idx on public.account_claims (cedula_hmac);
create index account_claims_person_idx on public.account_claims (person_id);
create index account_claims_decided_by_idx on public.account_claims (decided_by);
```

RLS en la misma migración, nadie escribe directo (`revoke insert, update, delete, truncate … from authenticated`;
`revoke all … from anon`): `people` — `select` si `user_id = auth.uid() or is_supervisor()`; `site_crew` — propio,
supervisor, o `is_project_member(project_id)` (el residente ve su cuadrilla); `project_join_codes` —
`is_project_member(project_id) or is_supervisor()`; `account_claims` — propio o supervisor (el residente los lee por
función, enmascarados); `account_consent_versions` — `select` para `authenticated`.

| Función (`security definer`, `set search_path = ''`) | Quién | Qué hace |
| --- | --- | --- |
| `is_site_crew(p_project_id uuid) returns boolean` | interna | Cuadrilla vigente de quien llama en esa obra o su terreno, con rol de campo vigente en el JWT |
| `my_account_status() returns text` | cualquier sesión | `activa` si el JWT trae un rol; si no, `desactivada` (persona retirada), `pendiente`, `rechazada` o `sin_reclamar` |
| `claim_account(p_code text, p_cedula_hmac text, p_last4 text, p_name text, p_company text, p_consent_version text) returns void` | sesión **sin rol** | Valida código (si no existe: `22023` «Ese código no es de ninguna obra.»), límites, una pendiente; busca `people` por HMAC solo para marcar `person_id`; inserta. Nunca dice si la cédula existe |
| `cancel_my_claim() returns void` | autor | La pendiente pasa a `rechazada` con `decided_by = auth.uid()` («Corregir mis datos») |
| `pending_claims(p_limit integer, p_offset integer) returns table (id, claimed_name, cedula_last4, company, project_code, in_roster boolean, duplicate_cedula boolean, created_at)` | `people:approve` | Las de las obras de su terreno; un admin, todas, las de > 48 h primero |
| `approve_claim(p_claim_id uuid, p_role public.field_role) returns void` | residente o líder de esa obra, o admin | Bloqueo por persona; rechaza si la cuenta ya tiene rol, si la cédula está ligada a otra cuenta (`22023` «Esa cédula ya tiene cuenta. Lo resuelve la oficina.») o la persona está retirada (solo un admin reactiva); crea o liga `people`; para operario o vigilante termina y crea `site_crew`, para almacenista hace lo de `assign_project` (que acepta `almacenista` y `sst`); escribe `role` y `name` en `raw_app_meta_data`; cierra el reclamo |
| `reject_claim(p_claim_id uuid) returns void` | ídem | `rechazada` |
| `join_code_for_my_project() returns text` · `rotate_join_code() returns text` | residente/líder con obra, admin | Lee o rota el código (lo crea la primera vez) |
| `import_people(p_rows jsonb) returns integer` | admin | Lista de personal ya con HMAC (lo calcula el servidor): crea o actualiza `people` y, si trae obra, `site_crew` |
| `retire_person(p_person_id uuid) returns void` | admin | §2.6 |
| `delete_my_account() returns void` | cualquier sesión | §2.6 (lo de Apple lo hace el servidor) |

**Sin señal:** crear la cuenta exige señal (Google y el reclamo); C5 lo dice y ofrece marcar. Después, todo lo de
hoy funciona sin señal: la asistencia, la bandeja de reportes, la casa abre de lo guardado (`profile-cache.ts`).

**Vida de la sesión:** la de hoy (token de 1 h, refresco rotativo, sin vencimiento por inactividad): el uso diario
no teclea nada. En un teléfono compartido la sesión es del dueño del teléfono; «Salir de esta cuenta» no borra nada.
Un admin puede cerrar todas las sesiones de una persona (`retire_person`).

**Sunboarding:** la asistencia sigue publicando con su mecanismo actual. Lo que la cuenta habilita **después** (F8):
que el servidor de Klima entregue a la persona con sesión un token propio y corto para Sunboarding, y quitar los
secretos compartidos compilados en la app (hoy cualquiera que abra el APK los saca).

## 2.8 Lo que cambia en lo ya construido (cuentas)

| Archivo | Cambio | Tamaño |
| --- | --- | --- |
| `src/shell/entry.ts` | `firstRoute`/`decideEntry` reciben `accountNudge` y `account`; nuevo destino `ShellRoute.CUENTA` (C1–C4, C7); la regla «sin sesión y con perfiles → asistencia» se mantiene salvo `obligatorio` | M |
| `src/shell/strip.ts`, `src/shell/texts.ts` | `ShellStripKind.CREATE_ACCOUNT` («Crea tu cuenta o entra») reemplaza `SIGN_IN` y solo se muestra sin sesión | S |
| `src/shell/EntryScreen.tsx` | Puertas de I1 (Google/Apple, correo, enlace según bandera) | M |
| `src/shell/RootNavigator.tsx` | Rutas de cuenta; hoja C6 sobre el Dashboard después de una marcación | M |
| `src/onsite/auth/auth-service.ts` | `signInWithProvider(provider)`; `client.account` en el perfil guardado | M |
| `src/onsite/auth/SignInScreen.tsx` | Pasa a «Entrar con correo» (I2); «¿Olvidaste…?» usa `recover` | S |
| `src/onsite/auth/access.ts` | `LandingKind.ACCOUNT` (rol vacío + estado); la casa de cada rol nuevo (§R.4, TN.1) | S |
| `src/onsite/navigation/screens.ts` | `PERSONAS` (`people:approve`), `ALMACEN`, `PORTERIA`, `VISITANTES` (`visitors:report`) | S |
| `src/facial/bridge.ts` | Solo `matchProfile(cedula): Promise<number \| null>` | S |
| `web/server/utils/auth-api.ts` | `GrantType.ID_TOKEN`, `signInWithIdToken`; nada más | S |
| `web/app/types/user.ts`, `web/app/config/permissions.ts` | Tres roles, dos permisos, etiquetas | S |
| UX §2.2 (primera pantalla) | Reemplazada por §6.1 | — |
| UX §8.1 (puertas, franja, «Entrar») | Reemplazado por §1.4 y §2.2 | — |

## 2.9 Autorización de datos de la cuenta (borrador para jurídica)

> Autorizo a SOLENIUM S.A.S. a tratar mi nombre, mi correo, mi número de cédula y la empresa y la obra donde trabajo
> para crear mi cuenta en Klima Onsite, darme acceso a sus funciones y relacionarla con mis registros de asistencia,
> reportes y avisos. Mi cédula se guarda de forma que nadie la puede leer; solo sirve para reconocerme. Mi cara sigue
> solo en este teléfono, como autoricé en la asistencia. Puedo consultar, corregir o pedir que se borren mis datos
> en {CORREO_DATOS}, eliminar mi cuenta desde la app, y quejarme ante la Superintendencia de Industria y Comercio.
> Política de tratamiento de datos: {URL_POLITICA}. (Ley 1581 de 2012 y Decreto 1377 de 2013.)

El consentimiento biométrico v5 no cambia (`OnboardingScreen.tsx:378-405`). La versión y el SHA-256 del texto quedan
en `account_consent_versions`; cada reclamo guarda la versión aceptada (`account_claims.consent_version`). No se
reutiliza `terms_acceptances`: exige un rol (`20261202000000_oym_role_terms.sql:59-65`) y una cuenta sin aprobar no lo
tiene.

## 2.10 Plan: cuentas (servidor primero, aditivo; después el teléfono)

## TC.0 — Spike: Google y Apple en RN 0.85.3 con Nueva Arquitectura

**Archivos**: rama desechable; nada se fusiona. Resultado en `docs/klima-onsite/spikes/2026-12-google-apple.md`.

**Pasos**

- [ ] Instalar los dos paquetes de §2.7 en una rama; compilar Android **release** (R8) e iOS.
- [ ] Obtener un `idToken` de Google con el cliente de depuración y uno de Apple en un iPhone real.
- [ ] Cambiarlos por una sesión contra el proyecto de pruebas de Supabase (curl a `/auth/v1/token?grant_type=id_token`).
- [ ] Anotar: versiones exactas, si hace falta «Skip nonce checks», reglas de R8, peso añadido al APK.
- [ ] Si un paquete no sirve con Nueva Arquitectura: alternativa (Credential Manager por módulo propio) y su costo.

## TC.1 — `web/`: personas, reclamos, códigos de obra y cuadrilla (base)

**Archivos**

- Crear: `web/supabase/migrations/20261203000000_people_accounts.sql`, `web/supabase/tests/people_accounts.sql`
  (el formato de las pruebas de `scripts/test-db.sh`)
- Modificar: `web/docs/ARCHITECTURE.md` (Roles y RLS, Modelo de datos)

**Interfaces**: las tablas, tipos, RLS y funciones de §2.7.

**Pruebas** (`./scripts/test-db.sh`)

- `a session without a role reads nothing and writes nothing` (cada tabla nueva y las de reportes).
- `a claim with a wrong code says so; with a right one it never says whether the cédula exists`.
- `one pending claim per account and at most five a day`.
- `a resident approves only at a project of her terrain, and only field roles`.
- `approving never overwrites an existing role` y `a cédula linked to another account is refused`.
- `an approved worker gets the role in app_metadata and a site_crew row, and no project_assignments row`.
- `a worker with a site never reads or writes the reports, blockers or files of his terrain`.
- `a retired person loses role, crew and sessions`.
- `another resident, a visitor without session and an unknown role cannot read pending claims`.
- Si `auth.users` no se puede escribir desde la función en el proyecto de pruebas: activar el plan B y su prueba.

**Pasos**: pruebas → migración → verde (`test-db.sh` y `SKIP=…` como pide la arquitectura) → commit
`feat(db): personas, reclamos de cuenta y cuadrillas, negados por defecto`.

## TC.2 — `web/`: entrar con Google o Apple

**Archivos**

- Crear: `web/server/api/auth/native/id-token.post.ts`
- Modificar: `web/server/utils/auth-api.ts` (+ `.test.ts`), `web/app/features/auth/schemas.ts`
  (`NativeIdTokenSchema`), `web/app/features/auth/types.ts`, `web/server/api/auth/native/native.test.ts`

**Interfaces**

```ts
export enum IdTokenProvider { GOOGLE = 'google', APPLE = 'apple' }
export const NativeIdTokenSchema = z.object({
  provider: z.enum(IdTokenProvider),
  idToken: z.string().min(1).max(8192),
  nonce: z.string().min(16).max(256).optional(),
})
// auth-api.ts
export function signInWithIdToken(event: H3Event, req: z.infer<typeof NativeIdTokenSchema>): Promise<SignInResult>
```

**Pruebas**: `id-token returns a session for a Google token`; `a refused token answers 401 «No pudimos entrar.»`;
`an outage answers 503, never 401`; `a new account comes back with an empty role and account sin_reclamar`;
`toUser never takes the role from user_metadata`.

**Commit**: `feat(auth): entrar con Google o Apple desde la app nativa`

## TC.3 — `web/`: configuración sin sesión y estado de la cuenta

**Archivos**

- Crear: `web/server/api/auth/native/config.get.ts`
- Modificar: `web/server/utils/native-client.ts` (`account` en `NativeClientConfig`), `web/nuxt.config.ts`,
  `web/.env.example`, `web/README.md`, `web/app/features/auth/types.ts`

**Interfaces**

```ts
export enum AccountNudge { OFF = 'off', SOFT = 'suave', DAILY = 'diario', REQUIRED = 'obligatorio' }
export enum AccountStatus { UNCLAIMED = 'sin_reclamar', PENDING = 'pendiente', ACTIVE = 'activa',
  REJECTED = 'rechazada', RETIRED = 'desactivada' }
export interface PublicClientConfig { accountNudge: AccountNudge; accountDeadline: string | null;
  signInMethods: IdTokenProvider[]; passwordSignIn: boolean; minVersion: string | null }
export interface NativeClientConfig { reportScreen: boolean; minVersion: string | null; account: AccountStatus }
```

**Pruebas**: `config answers without a session and with no user data`; `an unknown nudge value reads as suave`;
`account is activa for a role and comes from my_account_status otherwise`; `endpoints.guard.test.ts` sigue verde.

**Commit**: `feat(auth): configuración pública de la app y estado de la cuenta`

## TC.4 — `web/`: reclamar la identidad

**Archivos**

- Crear: `web/server/api/auth/native/claim.post.ts`, `web/server/utils/cedula.ts` (HMAC; único lugar que ve la
  cédula en claro, que nunca se registra ni se guarda), `web/server/utils/cedula.test.ts`
- Modificar: `web/server/utils/people-repository.ts` (nuevo), `web/app/features/auth/schemas.ts` (`ClaimSchema`)

**Pruebas**: `the cédula is normalised to digits and never logged`; `the same cédula gives the same HMAC and another
pepper a different one`; `claim answers 204 whatever the roster says`; `a wrong code answers 400 with its message`;
`a session with a role cannot claim`; `without the consent version the claim is refused`.

**Commit**: `feat(auth): reclamar la cuenta con código de obra y cédula`

## TC.5 — `web/`: roles de campo y aprobar personas

**Archivos**

- Crear: `web/server/api/people/claims.get.ts`, `web/server/api/people/claims/[id]/approve.post.ts`,
  `…/[id]/reject.post.ts`, `web/server/api/people/join-code.get.ts`, `web/server/api/people/join-code.post.ts`,
  sus pruebas
- Modificar: `web/app/types/user.ts` (`WORKER = 'trabajador'`, `STOREKEEPER = 'almacenista'`, `GUARD = 'vigilante'`,
  `SAFETY = 'sst'`), `web/app/config/permissions.ts` (`people:approve`, `people:manage`, `presence:write`,
  `materials:log`; grants de §5.2; `ROLE_LABELS`: «Operario», «Almacenista», «Vigilante», «SST»),
  `web/app/config/permissions.test.ts`; la función `assign_project` acepta `almacenista` y `sst` (cambio de función,
  `20261130050000_roles_assignments.sql:318-321`)

**Pruebas**: `field roles hold exactly their grants`; `people:approve is held by resident, regional leader and admin
only`; `approve refuses a role outside field_role` (400 por esquema); `every new handler calls requirePermission`
(el guardia).

**Commit**: `feat(auth): trabajador, almacenista y vigilante; aprobar personas por obra`

## TC.6 — `web/`: desactivar y eliminar la cuenta

**Archivos**

- Crear: `web/server/api/people/[id]/retire.post.ts`, `web/server/api/auth/native/delete-account.post.ts`,
  `web/server/utils/apple-revoke.ts`, `web/public/eliminar-cuenta.html` (instrucciones públicas para Play)
- Pruebas: `retire ends crew, role and sessions`; `delete-account anonymises the email and keeps the reports`;
  `apple revoke is called only for Apple identities and never blocks the deletion`.

**Commit**: `feat(auth): desactivar a quien sale y eliminar la cuenta desde la app`

## TC.7 — `web/`: «Personas por aprobar» en la web (residente y oficina)

Los residentes usan la web **hoy** y la app no se puede instalar todavía: sin esto, nadie aprueba.

**Archivos**

- Crear: `web/app/pages/personas.vue`, `web/app/features/people/components/PendingClaims.vue`,
  `web/app/features/people/services/people.ts` (extiende `BaseService`), `web/app/features/people/types.ts`, pruebas
- Modificar: `web/app/config/permissions.ts` (`'/personas': 'people:approve'`),
  `web/app/features/reports/components/FieldMenu.vue` («Personas por aprobar · n» y el código de la obra)

**Pruebas**: `a resident sees only her terrain's claims`; `approving removes the row and shows «Aprobado»`;
`the page is denied to a role without people:approve`.

**Commit**: `feat(people): aprobar personas desde la web, con el código de la obra`

## TC.8 — Teléfono: sesión con Google y Apple

**Archivos**

- Crear: `src/onsite/auth/provider-sign-in.ts`, `src/onsite/auth/ProviderButtons.tsx`, pruebas en `__tests__/onsite/`
- Modificar: `src/onsite/auth/auth-service.ts`, `package.json` (los dos paquetes con versión exacta del spike),
  `ios/Podfile.lock`, `android/app/build.gradle` (solo si el spike lo pide), `__tests__/repo/dependency-parity.test.ts`

**Pruebas**: `a Google token becomes a stored session`; `a cancelled chooser changes nothing`; `without signal the
sheet C5 shows and attendance stays reachable`; `the Apple button is first and the same size on iOS`.

**Commit**: `feat(onsite): entrar con Google y con Apple`

## TC.9 — Teléfono: la puerta nueva, la franja y la bandera

**Archivos**

- Modificar: `src/shell/entry.ts`, `src/shell/strip.ts`, `src/shell/texts.ts`, `src/shell/EntryScreen.tsx`,
  `src/shell/RootNavigator.tsx`, `__tests__/shell/{entry,strip,entry-screen,root-navigator}.test.*`
- Crear: `src/onsite/account/client-config.ts` (lee y guarda `PublicClientConfig`), `src/onsite/account/texts.ts`

**Pruebas** (en `entry.test.ts`, la tabla de §5.1 entera): `a phone with profiles opens on attendance in off, suave and
diario`; `in obligatorio it opens on C7 and MARCAR ASISTENCIA is there`; `a phone without profiles never shows the
no-account link in obligatorio`; `the daily sheet shows once a day and only after a mark`; `without a saved config
the app behaves as suave`.

**Commit**: `feat(shell): todos con cuenta, sin bloquear nunca la asistencia`

## TC.10 — Teléfono: «Una cosa más», «En revisión» y el enlace por cédula

**Archivos**

- Crear: `src/onsite/account/ClaimScreen.tsx`, `PendingScreen.tsx`, `claim.ts` (validación pura), pruebas
- Modificar: `src/facial/bridge.ts` (solo `matchProfile`), `__tests__/facial/bridge.test.ts`,
  `src/onsite/auth/access.ts` (`LandingKind.ACCOUNT`)

**Pruebas**: `the claim form shows the email it signed in with`; `REVISAR OTRA VEZ refreshes the session when the
account is active`; `matchProfile returns the persona of that cédula and never exposes one`; `a pending account
lands on PendingScreen and can open attendance`.

**Commit**: `feat(onsite): reclamar la cuenta y esperar la aprobación marcando igual`

## TC.11 — Teléfono: aprobar personas y el código de la obra

**Archivos**: `src/onsite/people/PendingClaimsScreen.tsx`, `src/onsite/people/people-service.ts`, la fila en Avisos
(TN.3) y el código en Mi cuenta (TN.4), pruebas.

**Pruebas**: `Avisos shows the pending count only to approvers`; `approving twice sends once` (guarda de doble toque).

**Commit**: `feat(onsite): aprobar personas desde el teléfono`

## TC.12 — Teléfono: eliminar la cuenta y las casas de los roles nuevos

**Archivos**: `src/onsite/account/DeleteAccountSheet.tsx`, `src/onsite/auth/access.ts`, `src/onsite/navigation/screens.ts`,
pruebas (las casas mismas son TN.1).

**Pruebas**: `an operario lands on his jornada home with VI A ALGUIEN EXTRAÑO`; `a storekeeper lands on Almacén`; `an
SST lands on the safety report`; `an unknown role still lands on «No tienes acceso.»`; `delete account is in every
signed-in Mi cuenta`.

**Commit**: `feat(onsite): roles nuevos en su casa; eliminar la cuenta`

## TC.13 — La base instalada: actualizar sin perder nada

**Archivos**: `docs/klima-onsite/2026-12-01-plan.md` Apéndice A (se agregan A11–A14), `__tests__/shell/upgrade.test.ts`

**Pruebas y chequeo en teléfonos**

- A11: desde 1.3.3 con 2 perfiles y 3 marcaciones sin enviar → actualizar → abre en el Login de la asistencia con la
  franja; las 3 marcaciones salen solas con señal; los perfiles verifican igual.
- A12: crear cuenta en ese teléfono → pendiente → marcar entrada sigue funcionando sin señal.
- A13: aprobada → la casa del rol; el perfil con esa cédula queda enlazado; «Salir de esta cuenta» no borra nada.
- A14: bandera en `off` desde el servidor → la app se comporta como 1.3.3 al siguiente arranque con señal.

**Commit**: `test(app): actualizar desde 1.3.3 con cuentas, sin perder perfiles ni marcaciones`

---

# 3. Decisión 4 — Qué pide el audio

## 3.1 Lo que se pide hoy, y por qué no le sirve a un jefe de obra

**Hoy** (en vivo en la web): **los mismos cuatro renglones a toda hora** — «Qué van a hacer y qué hicieron»,
«Problemas y logros», «Quién vino y quién faltó», «Horas extra» (`web/app/features/reports/checklist.ts:7-27`;
decisión 3 del dueño en `web/docs/superpowers/specs/2026-11-30-rediseno-simple-design.md:42-45`; «el momento cambia
lo que dice el residente, no lo que pregunta la oficina», `checklist.ts:2-5`). El momento sale de la hora de Bogotá:
mañana antes de las 11:00, mediodía hasta las 14:59, tarde desde las 15:00 (`web/app/features/reports/moments.ts:10-25`).
Claude saca actividades (con estado hecha/planeada/parcial/no hecha y motivo), personal por empresa, ausencias, horas
extra, bloqueos nuevos y resueltos, logros y notas (`web/app/features/reports/extraction.ts:118-152`). La revisión
marca cada renglón dicho o faltante; los datos solo **suman** cobertura (`web/app/features/reports/review.ts:79-95`).
Ya **no** se pide ni se escribe el clima, la charla de seguridad, el plan de mañana ni las fallas de contratistas: las
columnas siguen ahí (`web/supabase/migrations/20261130080000_four_points.sql:1-14`).

**Lo que un jefe de obra de minigranjas echa de menos** (hincado, estructuras, módulos, cableado DC/AC, zanjas, MT y
conexión, puesta en marcha; cuadrillas de contratistas):

1. **Plan y avance en un solo renglón.** «Qué van a hacer y qué hicieron» se marca cubierto con cualquiera de las dos
   mitades: la oficina no puede comparar lo que se prometió en la mañana con lo que se hizo al mediodía, y nadie dice
   **cuánto** (hincas, mesas, módulos, metros de zanja).
2. **No hay plan de las próximas horas ni de mañana.** La oficina se entera de lo que va a pasar cuando ya pasó; lo que
   hay que pedir para mañana (material, máquina, cuadrilla) se pide tarde.
3. **Materiales solo existen como problema** (un bloqueo de categoría materiales, `extraction.ts:128`). Lo que llegó,
   lo que llegó dañado y lo que hace falta mañana no queda: es justo lo que sirve para controlar material y robos.
4. **Seguridad no se pregunta.** Ni accidentes ni casi accidentes. «seguridad» en los motivos es **orden público**
   (`web/app/features/reports/labels.ts:31`), no seguridad y salud en el trabajo. En obra eléctrica y con maquinaria,
   esa ausencia es la más cara.
5. **«Horas extra» se pide tres veces al día** y solo existe al cierre: a las 9 a. m. la revisión dice «te faltó: horas
   extra». Eso enseña a no mirar las marcas.
6. **«Quién vino» sin «cuántos debían venir»**: no se sabe si la cuadrilla está completa.

## 3.2 Los cinco puntos

**Regla:** cinco, **siempre en el mismo orden**, para que se vuelva costumbre: *lo que pasó → lo que sigue → la gente →
el material → lo que frena*. Cambia la frase según el momento; nunca el número ni el orden. La foto no es un punto. Un
reporte **nunca** se bloquea por un punto faltante.

| # | Punto (valor en el cable) | Mañana (antes de 11:00) | Mediodía (11:00–14:59) | Tarde (desde 15:00) |
| --- | --- | --- | --- | --- |
| 1 | **Lo logrado** (`trabajo`) | «Cómo encontraron la obra» · *Lo que quedó de ayer, el clima, daños o faltantes.* | «Qué lograron en la mañana» · *Con cantidades: hincas, mesas, módulos, metros.* | «Qué lograron en la tarde» · *Con cantidades: hincas, mesas, módulos, metros.* |
| 2 | **Lo que sigue** (`plan`) | «Qué harán hasta el mediodía» · *Frentes, cuadrillas y cuánto esperan avanzar.* | «Qué harán en la tarde» · *Frentes, cuadrillas y cuánto esperan avanzar.* | «Qué harán mañana» · *Lo primero de mañana y qué necesitan listo.* |
| 3 | **La gente** (`asistencia`) | «Si llegó toda la gente» · *Cuántos por cuadrilla o contratista, y quién faltó.* | «Si sigue toda la gente» · *Quién llegó tarde o se fue.* | «La gente de hoy y horas extra» · *Quién faltó, quién se queda más tarde y cuántas horas.* |
| 4 | **Materiales y equipos** (`materiales`) | «Qué materiales o equipos faltan» · *Lo que no llegó o la máquina varada.* | «Qué material llegó y qué falta» · *Si llegó algo, la remisión en una foto.* | «Qué materiales necesitan para mañana» · *Pídelo hoy: lo que no llega frena mañana.* |
| 5 | **Frenos y seguridad** (`problemas_logros`) | «Qué los frena y si hubo accidentes» · *Y el tema de la charla de seguridad.* | «Qué los frena y si hubo accidentes» · *Lluvia, permisos, comunidad, daños; también casi accidentes.* | «Qué los frena y si hubo accidentes» · *Lluvia, permisos, comunidad, daños; también casi accidentes.* |

Todas las frases tienen ≤ 8 palabras y van sin signos de pregunta, como las de hoy, debajo de «Cuenta en el audio:»
(texto **K** que se queda, `web/app/features/reports/report-screen.ts:128-137`). La línea de ayuda (cursiva arriba) **no**
va en la casa (no cabe con las tarjetas, §R.4): vive en la hoja «Ver ejemplos», con un ejemplo por punto. Los **títulos
cortos** («Qué se logró», «Qué sigue», «Personal», «Materiales y equipos», «Frenos y seguridad») se usan en los chips
mientras se graba, en «Te faltó contar» y en las secciones de Discord.

**Por qué estos cinco y no los del dueño tal cual:** son los suyos (logrado, plan 4–5 h, personal, materiales) más
**seguridad**, que no estaba y no puede faltar. «Etc.» se resolvió así: el clima entra en el 1 (mañana) y en el 5
(paradas); la charla de seguridad, en la ayuda del 5 de la mañana; las horas extra, en el 3 de la tarde; los logros,
en el 1 (un logro es algo logrado). Seis puntos no: la lista ya ocupa el cuarto del día (UX §3.1) y cada renglón de más
le quita alto a AUDIO.

**Por qué se reutilizan valores viejos** (`trabajo`, `asistencia`, `problemas_logros`): la web guardada en los teléfonos
compara los valores que le llegan con su lista vieja (`report-screen.ts:94-102`). Con los mismos valores, esa web
marca bien tres de sus cuatro renglones; los valores nuevos (`plan`, `materiales`) los ignora sin romperse, y
`horas_extra` le queda en ○ (nunca «falta»). La app nativa ya degrada a «sin revisión» ante un valor que no conoce
(`src/onsite/outbox/native-gateway.ts:80-103`).

## 3.3 La revisión: qué marca y qué dice

**Cubierto = lo que Claude oyó, más lo que los datos prueban** (la regla de hoy, `review.ts:75-95`):

| Punto | Lo prueban los datos (aunque Claude no lo marque) |
| --- | --- |
| 1 Lo logrado | Una actividad con estado hecha, parcial o no hecha; un logro; en la mañana, además, el clima o un bloqueo de categoría clima/orden público/predio (daños, robo, lluvia de la noche) |
| 2 Lo que sigue | Una actividad planeada; en la tarde, un renglón del plan de mañana |
| 3 La gente | Una fila de personal o de ausencias; «toda la gente» dicho (W2: `all_present`); en la tarde, horas extra |
| 4 Materiales | Un bloqueo de materiales o maquinaria (W1); una fila de materiales o equipos (W2) |
| 5 Frenos y seguridad | Un bloqueo nuevo de otra categoría o uno resuelto; la charla de seguridad; un evento de seguridad (W2) |

Decir que **no** hubo algo cubre el punto («toda la gente llegó», «no falta nada», «nada nos frena, sin accidentes»),
como hoy (`extraction.ts:123`).

**Lo que se ve:** la lista de siempre, con sus marcas en su sitio (○ / ✓ / ! sobre `aviso`) y su título K («Completo:»,
«Te faltó una cosa:», «Te faltaron {n} cosas:»). **La línea de estado** (`StatusLine`, 48 dp, la que dice «Revisando el
audio…») dice, cuando termina la revisión y algo falta, **una frase**:

| Falta | Frase en la línea de estado (y en `prompt`, para la web guardada en los teléfonos) |
| --- | --- |
| 1 (mañana) | «Te faltó contar cómo encontraron la obra.» |
| 1 (mediodía / tarde) | «Te faltó contar qué lograron.» |
| 2 (mañana) | «Te faltó contar qué harán hasta el mediodía.» |
| 2 (mediodía) | «Te faltó contar qué harán en la tarde.» |
| 2 (tarde) | «Te faltó contar qué harán mañana.» |
| 3 (mañana / mediodía) | «Te faltó contar si está toda la gente.» |
| 3 (tarde) | «Te faltó contar la gente y las horas extra.» |
| 4 (mañana / mediodía) | «Te faltó contar si falta material o equipo.» |
| 4 (tarde) | «Te faltó contar qué material necesitan mañana.» |
| 5 | «Te faltó contar si algo los frena o hubo accidentes.» |
| Dos o más | «Te faltó contar {n} cosas. Graba otro audio o envía así.» |
| Nada se oyó | «No te escuché bien. Acércate el teléfono y repítelo.» (K, `review.ts:42`) |

Con un solo faltante, la frase nombra ese; con varios, cuenta. AUDIO dice «Di lo que falta» (K) y ENVIAR pasa a
«ENVIAR ASÍ» en contorno, **siempre habilitado** (`report-screen.ts:39-54`; UX §3.4 R4). Esto enmienda en parte la
decisión 3 del dueño («no hay frase aparte», `…rediseno-simple-design.md:43-45`): la frase vive en la línea de estado
que ya existe, no en una caja nueva, y la pidió él ahora.

## 3.4 Datos: lo que se saca de cada audio

**W1 — sin migración** (sale primero, en días). Todo cabe en columnas que ya existen y que `apply_report_extraction`
ya sabe escribir cuando la carga trae la llave (`20261130080000_four_points.sql:56-67`):

| Lo dicho | Llave nueva en la respuesta de Claude | Va a |
| --- | --- | --- |
| Lo hecho y lo planeado | `actividades` (igual) | `report_activities` (igual) |
| Plan de mañana (tarde) | `plan_manana: ["…"]` | `reports.tomorrow_plan` (llave `tomorrowPlan`) |
| Clima | `clima: "lluvia"` (`soleado · nublado · lluvia · tormenta`, `site_reports.sql:12`) | `reports.weather` (llave `weather`) |
| Charla de seguridad | `charla: "trabajo en alturas"` | `reports.safety_topic` (llave `safetyTopic`) |
| Gente, faltas, horas extra | igual; horas extra **solo en la tarde** | `crew`, `absences`, `overtime` |
| Material o equipo que falta | `bloqueos_nuevos` con categoría `materiales` o `maquinaria` (la regla de hoy) | `blockers` |
| Accidente o casi accidente | `notas` que empiezan por «Seguridad: …»; si paró el trabajo, también un bloqueo `otro` | `reports.notes`, `blockers` |

**W2 — migración aditiva** (`web/supabase/migrations/20261204000000_report_points_v2.sql`), lo que la oficina y la
comparación con el cronograma necesitan:

| Necesidad | Hoy | Cambio (solo agrega) |
| --- | --- | --- |
| Cantidad, unidad y frente de lo hecho y lo planeado | `report_activities` (descripción, empresa, estado, planeada, avance %, motivo, EDT; `site_reports.sql:127-139`) | `quantity numeric(12,2)`, `unit text` (1–20, ortografía única por `KNOWN_UNITS` como `KNOWN_COMPANIES`, `extraction.ts:93-114`), `front text` (1–80: «bloque 2», «zanja MT»), `horizon plan_horizon` (`proximas_horas · manana`, solo si es planeada) |
| Gente presente contra esperada | `crew` jsonb `{company, role, count}` | `expected` opcional en cada fila (jsonb: sin migración) y `reports.all_present boolean` |
| Ausencias por cuadrilla o contratista | `absences` jsonb | Igual |
| Materiales y equipos: falta, llegó, dañado; urgencia | Solo como bloqueo | Tabla `report_supplies` |
| Seguridad: tipo y gravedad | Nada | Tabla `report_safety_events` |
| Horas paradas por clima | `weather` (vuelve a escribirse) | `reports.weather_stop_hours numeric(3,1)` (0,5–24) |
| Cobertura, para medir | No se guarda | `reports.covered_points report_point[]`, `reports.checklist_version smallint` |
| Aviso inmediato de un accidente | — | `reports.safety_alerted_at timestamptz` (una vez por reporte) |

```sql
create type public.plan_horizon as enum ('proximas_horas', 'manana');
create type public.supply_kind as enum ('material', 'equipo');
create type public.supply_status as enum ('falta', 'llego', 'danado');      -- danado: material roto o máquina varada
create type public.supply_urgency as enum ('hoy', 'manana', 'semana');
create type public.safety_event_kind as enum ('casi_accidente', 'accidente', 'condicion_insegura');
create type public.safety_severity as enum ('sin_lesion', 'primeros_auxilios', 'con_incapacidad', 'grave');
-- Se agregan valores, nunca se quitan: horas_extra queda para los reportes viejos.
create type public.report_point as enum ('trabajo', 'plan', 'asistencia', 'materiales', 'problemas_logros', 'horas_extra');

alter table public.report_activities
  add column quantity numeric(12, 2) check (quantity > 0 and quantity < 1000000),
  add column unit text check (char_length(unit) between 1 and 20),
  add column front text check (char_length(front) between 1 and 80),
  add column horizon public.plan_horizon,
  add constraint report_activities_quantity_unit check ((quantity is null) = (unit is null)),
  add constraint report_activities_horizon_planned check (horizon is null or planned);

alter table public.reports
  add column all_present boolean,
  add column weather_stop_hours numeric(3, 1) check (weather_stop_hours between 0.5 and 24),
  add column covered_points public.report_point[] not null default '{}' check (cardinality(covered_points) <= 6),
  add column checklist_version smallint check (checklist_version between 1 and 99),
  add column safety_alerted_at timestamptz;

create table public.report_supplies (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  position integer not null,
  kind public.supply_kind not null,
  description text not null check (char_length(description) between 1 and 200),
  quantity numeric(12, 2) check (quantity > 0 and quantity < 1000000),
  unit text check (char_length(unit) between 1 and 20),
  status public.supply_status not null,
  urgency public.supply_urgency,
  unique (report_id, position),
  constraint report_supplies_quantity_unit check ((quantity is null) = (unit is null)),
  constraint report_supplies_urgency_missing check (urgency is null or status = 'falta')
);

create table public.report_safety_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  position integer not null,
  kind public.safety_event_kind not null,
  severity public.safety_severity not null,
  description text not null check (char_length(description) between 1 and 300),
  people integer check (people between 1 and 500),
  unique (report_id, position)
);
```

RLS en la misma migración, como `report_activities`: `select` con la misma condición que su reporte
(`site_reports.sql:175-176`), sin escrituras para `authenticated` ni `anon` (como `20261130070000_report_moments.sql:300-301`);
solo `apply_report_extraction` escribe. Los índices los da el `unique (report_id, position)`.

`apply_report_extraction` se **reemplaza con la misma firma** (`20261130080000_four_points.sql:39`): escribe las
columnas nuevas y borra/inserta `report_supplies` y `report_safety_events` **solo si la carga trae esas llaves**
(`supplies`, `safetyEvents`, `allPresent`, `weatherStopHours`, `coveredPoints`, `checklistVersion`), igual que hace
hoy con `tomorrowPlan`. Así el servidor anterior, que no las manda, durante el despliegue no borra nada que el nuevo
haya escrito.

**Lo que pide W2 a Claude** (llaves nuevas, en español como las de hoy): en cada actividad `cantidad`, `unidad`,
`frente`, `horizonte`; `toda_la_gente: true|false|null`; `materiales: [{tipo, descripcion, cantidad, unidad, estado,
urgencia}]`; `seguridad: [{tipo, gravedad, descripcion, personas}]`; `horas_parada_clima`. Reglas nuevas del prompt:
«no inventes cantidades: si no se dijo un número, va null»; «un material que falta va en materiales; solo si los tiene
parados va también como bloqueo»; «un accidente se cuenta como lo dijo el residente; si no dijo la gravedad, es
`sin_lesion` solo si dijo que nadie se lastimó; si no, `primeros_auxilios`… nunca subas ni bajes la gravedad por tu
cuenta»: la gravedad dudosa queda como la dijo y la oficina la corrige.

**Clientes viejos:** la web guardada en los teléfonos sigue mandando su reporte igual (`submit_report` no cambia); las
columnas nuevas quedan nulas; su revisión le llega con valores que conoce o ignora (§3.2). El servidor viejo durante
el despliegue (migración primero, código después) manda cargas sin llaves nuevas y la función nueva las acepta.

## 3.5 El mensaje del día en Discord y el tablero

**Discord** (`web/app/features/reports/discord-message.ts:192-209` hoy: «Qué van a hacer y qué hicieron», «Problemas y
logros», «Gente, faltas y horas extra»). Se ordena por los cinco puntos:

```
**Mañana** · Karol Domínguez · 8:12 a. m. · 📍 En obra
**Qué se logró**
• 🌧️ Llovió en la noche; zanja MT con agua
• ✅ Hincado bloque 2 — 120 hincas
**Qué sigue**
• 🔜 Hincado bloque 3 — 150 hincas (hasta el mediodía)
**Personal**
• Gente: Solé 6/6 · Construyendo 12/14
• Faltaron: 2 ayudantes de Construyendo (enfermos)
**Materiales y equipos**
• 🔴 Falta para hoy: prensaestopas BT — 200 und
• 📦 Llegó: 2 contenedores de módulos (remisión en foto)
**Frenos y seguridad**
• ⚠️ Permiso de servidumbre del predio 3 sin firmar (predio)
• 🦺 Casi accidente: retro cerca de la línea MT, sin lesión
• Charla: trabajo cerca de líneas energizadas
```

- W1 cambia solo títulos y orden con los datos que ya hay (bloqueos de materiales/maquinaria pasan a «Materiales y
  equipos»; plan de mañana bajo «Qué sigue» como «Mañana: …»). W2 agrega cantidades, «presentes/esperados»,
  materiales con urgencia y seguridad.
- **Accidente con incapacidad o grave:** al guardarse la revisión (después de la transacción, nunca dentro), un mensaje
  aparte en el hilo de la obra y en el canal privado de alertas de la oficina: «🦺 Accidente en 0054 · Magangué
  Occidente, reportado por Karol Domínguez a las 10:40 a. m.: {descripción} ({gravedad}).» Una vez por reporte
  (`safety_alerted_at`). La app no reemplaza el reporte a la ARL: lo hace quien lleva seguridad y salud en el trabajo.

**Tablero** (rediseño: una fila por obra con los tres momentos, el sello y lo que frena, `…rediseno-simple-design.md:88-89`):
la fila suma tres señales chicas, leídas por una función nueva aparte para no cambiar la forma de la fila que lee la
web guardada: «Gente 18/20», «Material para hoy: 2», «🦺 1». Orden: primero las que no reportaron (igual), luego las
que tienen un accidente o material para hoy. La comparación plan contra logrado (lo planeado en la mañana contra lo
hecho al mediodía y la tarde, por frente y cantidad) queda para después de dos semanas de datos W2.

## 3.6 Visitas de O&M y reportes de visitantes

- **Visita de O&M** (`2026-12-01-visitas-oym-design.md:300-306`: «A qué viniste», «Qué hiciste», «Qué encontraste:
  daños o faltantes», «Equipos o materiales que sacaste o pusiste», «Quién más estaba»): **se quedan**, con un solo
  cambio de palabras: «Qué encontraste: daños, faltantes o riesgos». Ya siguen el mismo orden (lo hecho → lo
  encontrado → material → gente). Es solo la etiqueta: el enum `om_visit_point` no cambia.
- **Visitantes** (OyM-enm. §B.5, `2026-12-02-oym-enmiendas.md:1199-1206`): se quedan como están.

## 3.7 Despliegue y cómo saber si los reportes mejoraron

**Lo más chico y seguro primero (la web está en vivo con residentes):**

1. **TR.1 (W1):** textos, prompt y revisión en la web. Sin migración, sin cambio de forma en el cable. Se revierte con
   un despliegue.
2. Dos semanas midiendo contra la línea base.
3. **TR.3–TR.5 (W2):** migración aditiva, extracción nueva, Discord y tablero.
4. **TR.6:** la app nativa toma la misma lista (dominio compartido `~/features/reports/checklist`) en su «Hoy» (T2.10).

**Medidas** (línea base: las dos semanas antes de TR.1):

| Medida | De dónde | Meta a dos semanas |
| --- | --- | --- |
| Cobertura de cada punto en su momento | W1: los puntos faltantes en `REVIEW_SHOWN` y `REPORT_SENT` (campo nuevo opcional `missingPoints` en `web/app/features/usage/events.ts:128-146`) y lo que prueban los datos; W2: `reports.covered_points` | ≥ 80 % por punto |
| Largo del audio | `AUDIO_RECORDED.seconds` (`events.ts:120-125`), suma por reporte | Mediana entre 60 y 150 s; no más de +30 % sobre la base |
| Tasa de seguimiento | Reportes con `review_count ≥ 2` y ≥ 2 audios entre los que tuvieron faltantes en la primera revisión (`reports.review_count`, `20261130000000_voice_reports.sql:32`) | ≥ 40 % |
| «ENVIAR ASÍ» con ≥ 2 faltantes | `REPORT_SENT.missing` (`events.ts:136-146`) | ≤ 15 % |
| Calidad para la oficina (W2) | % de reportes con una cantidad; con plan; con gente presente/esperada; materiales «para hoy» por semana; eventos de seguridad | Cantidad en ≥ 50 % de mediodía y tarde |

Si la cobertura baja o el audio se alarga más de 30 %, se acortan las ayudas antes que los puntos.

## 3.8 Plan: el audio

## TR.1 — `web/`: los cinco puntos en la web en vivo, sin migración

**Archivos**

- Modificar: `web/app/features/reports/checklist.ts` (+ `.test.ts`), `web/app/features/reports/review.ts` (+ `.test.ts`),
  `web/app/features/reports/extraction.ts` (+ `.test.ts`), `web/app/features/reports/report-screen.ts` (+ `.test.ts`),
  `web/app/features/reports/components/PointsList.vue`, `web/app/features/reports/discord-message.ts` (+ `.test.ts`),
  `web/server/utils/reports-repository.ts` (leer `tomorrow_plan`, `weather`, `safety_topic` para el mensaje),
  `web/app/features/usage/events.ts` (+ `.test.ts`), `web/server/utils/report-review.test.ts`

**Interfaces**

```ts
// checklist.ts — los valores viejos se quedan: la web guardada en los teléfonos los conoce
export enum ChecklistItem {
  DONE = 'trabajo',
  PLAN = 'plan',
  PEOPLE = 'asistencia',
  SUPPLIES = 'materiales',
  BLOCKERS = 'problemas_logros',
}
export const CHECKLIST: readonly ChecklistItem[] = [ChecklistItem.DONE, ChecklistItem.PLAN,
  ChecklistItem.PEOPLE, ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS]
export const CHECKLIST_VERSION = 2
export function checklistLabel(item: ChecklistItem, moment: ReportMoment): string   // §3.2
export function checklistHelp(item: ChecklistItem, moment: ReportMoment): string    // §3.2
export function missingLine(missing: readonly ChecklistItem[], moment: ReportMoment): string | null // §3.3

// extraction.ts — Extraction gana tres campos que ya tienen columna
export interface Extraction { /* … lo de hoy … */ tomorrowPlan: string[]; weather: Weather | null; safetyTopic: string | null }
```

**Pruebas**

- `checklist.test.ts`: `five points, same order at every moment`; `every label has at most eight words`;
  `the old values trabajo, asistencia and problemas_logros are kept`; `overtime is asked only in the afternoon`.
- `review.test.ts`: `a planned activity proves the plan, a done one proves what was achieved`;
  `a materials blocker proves supplies, another blocker proves blockers`; `saying nothing is missing covers the point`;
  `the legacy prompt names the one missing point`; `two missing points are counted`.
- `extraction.test.ts`: `the prompt lists the five points with the moment's words`; `tomorrow's plan, the weather and
  the safety talk are read into their columns`; `overtime said in the morning is still kept` (no se pierde lo dicho).
- `report-screen.test.ts`: `the status line says what is missing after a review`; `ENVIAR is never disabled by a
  missing point`.
- `discord-message.test.ts`: `sections follow the five points`; `a report from before keeps all its lines`.
- `report-review.test.ts`: `the saved payload carries tomorrowPlan, weather and safetyTopic`.
- `events.test.ts`: `missingPoints is optional and never carries what was said`.

**Pasos**

- [ ] Pruebas: fallan. Implementar. `bun run lint`, `bun run typecheck`, `bun run test`: verde.
- [ ] En el proyecto de pruebas: tres audios de prueba (mañana, mediodía, tarde) con voces sintéticas; revisar marcas,
  frase y Discord.
- [ ] Desplegar con el procedimiento de Klima (`web/docs/operacion.md`), **con la confirmación del dueño**.
- [ ] Commit: `feat(reports): cinco puntos en el mismo orden — logrado, lo que sigue, gente, materiales, frenos y seguridad`

## TR.2 — `web/`: línea base y tablero de medidas

**Archivos**: `web/docs/medidas-reporte.md` (consultas SQL de §3.7, sin datos personales), `web/supabase/tests/` no
cambia. **Pasos**: correr la línea base antes de desplegar TR.1; repetir a la semana y a las dos. **Commit**:
`docs(reports): cómo medimos si los reportes mejoraron`.

## TR.3 — `web/`: datos nuevos del reporte (migración aditiva)

**Archivos**

- Crear: `web/supabase/migrations/20261204000000_report_points_v2.sql`, `web/supabase/tests/report_points_v2.sql`
- Modificar: `web/app/features/reports/schemas.ts` (`SupplySchema`, `SafetyEventSchema`, campos opcionales de
  actividad y `expected` en `CrewEntrySchema`), `web/app/features/reports/types.ts` (enums de §3.4),
  `web/docs/ARCHITECTURE.md` (Modelo de datos)

**Pruebas** (`test-db.sh`): `the previous server's payload still saves and deletes no supplies`; `a payload with
supplies replaces the report's supplies`; `another resident cannot read a report's supplies or safety events`;
`nobody can insert supplies directly`; `a quantity needs a unit`; `urgency only for missing supplies`.

**Commit**: `feat(db): cantidades, materiales, seguridad y cobertura en el reporte — solo agrega`

**Seguimiento de TR.1 (puente W1, N2):** mientras TR.5 no muestre `tomorrow_plan`, el plan de mañana también se escribe
como actividad «planeada»; esas actividades no tienen `horizon`, así que lo planeado en el periodo W1 puede ser de
mañana, y la comparación plan contra logrado debe tenerlo en cuenta. Lo de mañana dicho en un reporte de la mañana o
del mediodía entra como planeado y cubre «Qué harán hasta el mediodía / en la tarde» (así era antes de TR.1).

## TR.4 — `web/`: extracción v2

**Archivos**: `web/app/features/reports/extraction.ts` (+ `.test.ts`), `web/app/features/reports/review.ts`
(pruebas con materiales y seguridad), `web/server/utils/report-review.ts` (manda `coveredPoints` y
`checklistVersion`).

**Pruebas**: `a quantity without a number said is null`; `units are written one way («hincas», «m», «und»)`;
`a missing material is a supply, and also a blocker only when it stops the work`; `severity is never raised or
lowered`; `covered points are saved with the version`.

**Commit**: `feat(reports): Claude saca cantidades, materiales y seguridad del audio`

## TR.5 — `web/`: Discord, tablero y aviso de accidente

**Archivos**: `web/app/features/reports/discord-message.ts`, `web/app/features/reports/board.ts`, una función de
tablero nueva en una migración propia (`board_day_signals(p_date date)`), `web/server/utils/safety-alert.ts`, pruebas.

**Pruebas**: `materials for today come first in their section`; `an accident with incapacity is posted once, after
the save`; `the board row keeps its shape and the signals come apart`.
**Requisito agregado (de TS.2, revisión):** un pendiente del SST (`seguridad_trabajo`) solo lo cierra un reporte de SST
(`blockers_report_type_rule`). TR.5 debe dar un camino para el que queda **huérfano** (la obra se queda sin SST):
que la oficina o el residente con obra lo cierren o lo reasignen desde el tablero, con quién y por qué, extendiendo la
regla en la base (hoy solo un cierre sin reporte, a mano por el operador, lo evita; `docs/operacion.md`, «Límites
conocidos»).

**Commit**: `feat(reports): el día en Discord por los cinco puntos y aviso inmediato de accidentes`

**Seguimiento de TR.1 (N3):** al mostrar `tomorrow_plan`, el clima y la charla desde sus columnas (lectura propia en
`reports-repository.ts`, con comprobación de la RLS de `reports_select` para obras hermanas), quitar del prompt los «va
también en actividades / en notas» del puente W1, o saldrán dos veces en Discord.

## TR.6 — Teléfono: los cinco puntos en «Hoy»

**Archivos**: `src/onsite/report/PointsList.tsx` (o donde T2.10 lo cree), `__tests__/onsite/points-list.test.tsx`.
Toma `checklistLabel`, `checklistHelp` y `missingLine` del dominio compartido; nada propio.

**Pruebas**: `the list shows the moment's words and the help only before a review`; `an unknown point from a newer
server shows no marks` (ya lo cubre `native-gateway`, se agrega el caso de la lista).

**Commit**: `feat(onsite): los cinco puntos en la pantalla del reporte`

## 3.9 Otros reportes de audio: SST y almacén

Decisión del dueño: «almacenista y SST también pueden enviar reporte de audio; trabajador de obra no es necesario». Los
dos usan la misma tubería (bandeja, revisión, «Entendí», Discord, a tiempo) con su propia lista.

### 3.9.1 Reporte de seguridad (SST)

**Cuándo:** mañana y tarde (las horas de `moments.ts`); uno en el mediodía cuenta, pero no se espera. **Dónde:** el
mismo hilo de Discord de la obra, como su propio bloque en el mensaje del día, con el encabezado como etiqueta:
«**🦺 Seguridad** · Laura Gómez · 7:10 a. m. · 📍 En obra». Un hilo aparte partiría la historia de la obra en dos.

| # | Punto (valor) | Frase (≤ 8 palabras) | Ayuda y ejemplo (hoja «Ver ejemplos») | Título corto |
| --- | --- | --- | --- | --- |
| 1 | `charla` | «La charla de hoy» | Si se dio, el tema y cuántos asistieron. «Charla de 15 minutos sobre trabajo en alturas, 22 personas.» | Charla |
| 2 | `proteccion` | «Personal, protección y permisos» | Si todos tienen sus elementos y los permisos de trabajo al día: alturas, eléctrico, excavación. «Dos sin guantes dieléctricos; permiso de alturas firmado.» | Protección y permisos |
| 3 | `riesgos` | «Riesgos que viste» | Condiciones o actos inseguros, y dónde. «Zanja de media tensión sin señalizar en el bloque 3.» | Riesgos |
| 4 | `incidentes` | «Incidentes o casi accidentes» | Qué pasó y a quién, o que no hubo. «Sin incidentes.» | Incidentes |
| 5 | `pendientes` | «Qué falta corregir y quién» | Quién lo corrige y para cuándo. «Señalizar la zanja: Construyendo, hoy antes de las 2.» | Pendientes |

**Qué mejora frente al borrador del controlador:** suma los **permisos de trabajo** (alturas, eléctrico, excavación: las
tres maneras más comunes de morir en una obra solar, junto con la maquinaria), **cuántos asistieron** a la charla, y
**para cuándo** se corrige un pendiente (sin fecha, un pendiente no se cierra nunca).

**Datos:** charla → `reports.safety_topic` (ya existe) y `reports.talk_attendees` (nueva); protección y riesgos → tabla
nueva `report_safety_observations` (`condicion_insegura · acto_inseguro · epp_faltante · permiso_faltante`, descripción,
área); incidentes → `report_safety_events` (W2, §3.4); pendientes → `blockers` con la categoría nueva
`seguridad_trabajo` («Seguridad y salud en el trabajo»), responsable y fecha (columnas que ya existen): así tienen
recorrido en «Lo que pediste» (H10) y en el tablero («🦺 Pendientes: 2»). «Te faltó contar» por punto: «la charla de
hoy», «si todos tienen protección y permisos», «qué riesgos viste», «si hubo incidentes», «qué falta corregir y quién».

**Rol, permisos y RLS:** `sst` (§2.5); su obra en `project_assignments`, puesta por un admin (`assign_project` acepta
`sst`); RLS sin cambios (`can_report_in`, `is_project_member`); el servidor marca el reporte como `sst` por el rol de
quien lo envía (§3.9.3).

### 3.9.2 Reporte del almacén

**Cuándo:** uno por día hábil, desde las 11:00. **Dónde:** el mismo hilo, como bloque «**📦 Almacén** · Luis Sánchez ·
5:20 p. m.», que empieza con los movimientos del día tomados de la bitácora (§4.4) y sigue con lo dicho.

| # | Punto (valor) | Frase | Ayuda | Título corto |
| --- | --- | --- | --- | --- |
| 1 | `movimientos` | «Qué entró y salió que no registraste» | Lo que no quedó en ENTRA o SALE. La pantalla dice cuántos registró hoy | Movimientos |
| 2 | `por_agotarse` | «Qué está por agotarse» | Tornillería, conectores, cable, combustible | Por agotarse |
| 3 | `esperado` | «Qué se espera que llegue» | Qué y cuándo, para que el residente lo sepa | Lo que llega |
| 4 | `novedades` | «Faltantes, daños o algo que no cuadra» | También herramienta prestada sin devolver | Novedades |

**Qué mejora frente al borrador:** el punto 1 pide solo lo que **no** se registró (no repetir la bitácora); el 4 nombra la
**herramienta prestada sin devolver**, la vía más común de pérdida en obra. **Datos:** `report_supplies` (W2) con los
estados `por_agotarse` y `esperado` además de `falta`, `llego`, `danado` y `salio`; lo que no cuadra abre un bloqueo de
categoría `seguridad` (orden público) y una alerta interna `material_faltante` (§4.5).

### 3.9.3 Datos comunes (en la migración de TS.2, aditiva)

```sql
create type public.report_type as enum ('obra', 'sst', 'almacen');
alter table public.reports
  add column report_type public.report_type not null default 'obra',   -- la web guardada sigue mandando sin él
  add column talk_attendees smallint check (talk_attendees between 1 and 500);
create type public.safety_observation_kind as enum ('condicion_insegura', 'acto_inseguro', 'epp_faltante', 'permiso_faltante');
create table public.report_safety_observations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  position integer not null,
  kind public.safety_observation_kind not null,
  description text not null check (char_length(description) between 1 and 300),
  area text check (char_length(area) between 1 and 80),
  unique (report_id, position)
);
alter type public.variance_reason add value 'seguridad_trabajo';
alter type public.report_point add value 'charla';   -- y 'proteccion', 'riesgos', 'incidentes', 'pendientes',
                                                     -- 'movimientos', 'por_agotarse', 'esperado', 'novedades'
-- supply_status (W2, aún sin aplicar) nace con: 'falta', 'llego', 'danado', 'salio', 'por_agotarse', 'esperado'
```

- `submit_report` pone `report_type` **por el rol** de quien envía (`sst` → `sst`, `almacenista` → `almacen`, el resto →
  `obra`), nunca por lo que diga el teléfono, y nunca rechaza un reporte por eso.
- El dominio: `ChecklistItem` sigue para la obra; enums nuevos `SafetyPoint` y `StorePoint`; `checklistFor(type, moment)`,
  `checklistLabel`, `missingLine` y `understoodLines` por tipo; un prompt de extracción por tipo
  (`extraction-safety.ts`, `extraction-store.ts`). La web de los residentes no cambia.
- **La web también los recibe:** como la app no se puede instalar todavía, la pantalla de campo de la web elige la lista
  por el rol (`checklistFor`): SST y almacenistas reportan por voz desde el navegador desde TS.2. La bitácora de material
  y las casas por rol son de la app.

## TS.1 — `web/`: almacenista y SST reportan (roles y funciones)

**Archivos**: migración `web/supabase/migrations/20261204020000_reporting_roles.sql` (solo funciones: `assign_project`
acepta `almacenista` y `sst`; `weekly_compliance` cuenta solo residentes, líderes y admins con obra; los recordatorios
por momento mandan a cada rol sus momentos: SST mañana y tarde, almacenista uno desde las 11:00), `web/app/types/user.ts`,
`web/app/config/permissions.ts`, pruebas en `web/supabase/tests/`.
**Pruebas**: `an SST and a storekeeper with a project can report there and read their terrain`; `the weekly table still
lists only residents`; `a storekeeper gets one reminder a day and an SST two`; `an operario still cannot write a report`.
**Commit**: `feat(db): almacenistas y SST reportan en su obra`

## TS.2 — `web/`: reportes de seguridad y del almacén

**Archivos**: migración de §3.9.3, `web/app/features/reports/checklist.ts` (`SafetyPoint`, `StorePoint`,
`checklistFor`), `extraction-safety.ts`, `extraction-store.ts`, `review.ts`, `discord-message.ts` (bloques 🦺 y 📦),
`board.ts`, `components/PointsList.vue` (lista por rol), sus pruebas.
**Pruebas**: `the server sets the report type from the role, whatever the phone says`; `a pending item with an owner and
a date becomes a safety blocker`; `the store block starts with the day's movements`; `a resident's screen is
unchanged`; `an SST report covered 3 of 5 counts on time`.
**Commit**: `feat(reports): reporte de seguridad y reporte del almacén, por voz`

## TS.3 — Teléfono: casa de SST y reporte del almacén

**Archivos**: `src/onsite/home/ReporterHome.tsx` (lista por tipo), `src/onsite/store/StoreReportScreen.tsx` (H6b),
pruebas. **Pruebas**: `an SST home shows the five safety points`; `the store report shows today's movement count`;
`sending returns home`. **Commit**: `feat(onsite): SST y almacén reportan por voz desde su casa`

---

# 4. Decisión 5 — Visitantes: quién reporta y quién responde

## 4.1 La regla

**Más ojos para lo raro, un responsable para lo rutinario.**

| Quién | Qué puede | Dónde (§R.4) | Obra |
| --- | --- | --- | --- |
| Residente, líder o admin con obra, SST | Reporte de visitantes completo y «HAY DESCONOCIDOS» | Botón VISITANTES de la cabecera | Su obra o su terreno (`is_project_member`, `can_report_in`) |
| Almacenista | Completo y desconocidos | LLEGARON VISITANTES en su casa | Su obra (`project_assignments`) |
| Vigilante | Completo y desconocidos | LLEGARON VISITANTES, primero en su casa | Su granja (`site_crew`) |
| Técnico de O&M | Completo y desconocidos | En la visita y en su casa (diseño de visitas) | Cualquier granja activa (sin cambio) |
| Operario (de Solé o contratista) | **Solo «HAY DESCONOCIDOS»**, con su confirmación, y un audio o una foto si puede | «VI A ALGUIEN EXTRAÑO» en su casa | Su obra (`site_crew`) |

**Quién responde por los visitantes de cada granja** (el responsable; se calcula, no se guarda):

| Fase de la granja | Responsable |
| --- | --- |
| En construcción (`in_operation = false`) | El **almacenista** con asignación vigente; si no hay, el **residente** |
| En operación (`in_operation = true`) | El **vigilante** con cuadrilla vigente; si no hay, el **técnico** con visita abierta ahí; si no hay nadie, la oficina por las alertas (como hoy, `visitantes_sin_tecnico`, OyM-enm. §A.3) |

**Qué cambia para el responsable**

- **En la app:** LLEGARON VISITANTES es acción principal de su casa (almacenista y vigilante). Una vez al día, a las 4:00
  p. m. (al vigilante, al final de su turno), una tarjeta en su casa: «¿Entró alguien hoy que no sea de la obra?» con
  NO, NADIE y SÍ, REGISTRAR. «NO, NADIE» deja constancia del día (`visitor_day_checks`). Enmienda OyM-enm. §B.1 («no
  recuerda reportar visitantes») **solo para el responsable**; nadie más recibe recordatorios.
- **En los avisos:** cuando alguien de su granja toca «HAY DESCONOCIDOS», el responsable recibe «{nombre} avisó que hay
  desconocidos en 0054. No te acerques ni los enfrentes.» (notificación, desde F3; antes, en Avisos), para que llame o
  coordine. La alerta a la oficina sale igual que hoy, sin esperarlo.
- **En la oficina:** el resumen diario dice qué granjas en construcción no tienen constancia de visitantes del día. No
  es una alerta: es una pregunta para el día siguiente.

**Datos mínimos:** sin cambio frente a OyM-enm. §B.2: ni cédulas, ni teléfonos, ni reconocimiento facial; el operario
reporta lo mismo que cualquiera dentro de su reporte de desconocidos.

## 4.2 Roles

`almacenista` y `vigilante` (§2.5, §R.3), con sus casas H5 y H7. `vigilante` no reporta por audio, no entra a
`project_assignments` y no lee reportes; su granja va en `site_crew`.

## 4.3 Base de datos en la rama `oym` (solo funciones; ninguna columna)

| Objeto | Cambio |
| --- | --- |
| `can_report_visitors_at(p_project_id)` (`oym:…/20261202035000_oym_visitors.sql:334-349`) | Se suman ramas: `almacenista` y `sst` como el residente (`is_project_member(p.id) or can_report_in(p.id)`); `trabajador` y `vigilante` con `is_site_crew(p.id)` (§2.7). Granja activa en todos los casos |
| `record_visitor_report(p_report jsonb)` | Si el rol es `trabajador` y el reporte no viene marcado como desconocidos: `42501` «Desde tu cuenta solo puedes avisar que hay desconocidos.» (la app nunca lo ofrece; es defensa en la base) |
| `visitor_custodian(p_project_id uuid) returns table (user_id uuid, role text)` | **Nueva** (`security definer`): el responsable según §4.1, para el aviso y la tarjeta diaria |
| `visitor_day_checks` | **Tabla nueva**, de solo agregar: `(project_id, day date, checked_by, none boolean, checked_at)`, una por persona y día; la escribe `record_visitor_day_check(p_project_id, p_day, p_none)` solo el responsable |
| Permisos (`web/app/config/permissions.ts`) | `visitors:report` también para `trabajador`, `almacenista`, `vigilante` y `sst` |

**¿Hay que cambiar alguna columna antes del primer `apply`? No.** `reporter_role` es texto de 1 a 40 caracteres que la base
llena con `jwt_role()` (`oym:…/20261202035000_oym_visitors.sql:114,460`): `almacenista`, `vigilante`, `trabajador` y
`sst` caben sin tocarla. Quién era responsable un día se deduce del historial de `site_crew` y `project_assignments`
(`assigned_at`, `ended_at`). Unir dos reportes de la misma llegada, cerrar una falsa alarma o la salida ya tienen dónde
vivir (alertas con su veredicto, `om_visitor_departures`) o irían en una tabla al lado. `visit_id` nulo para quien no es
técnico ya está permitido.

## 4.4 Bitácora de entrada y salida de material (v1)

**Para qué:** lo que entra y lo que sale de la obra, con voz, foto de la remisión o del material, y la placa: el registro
más fuerte contra robos, y el que **respalda al almacenista** cuando algo falta. **Pantallas:** H5, H6, H7 (§R.4).

**Datos** (migración `oym:web/supabase/migrations/20261202037000_material_movements.sql`, en la línea de O&M porque usa
`om_forbid_change()`, `om_ledger_append()`, `om_normalize_plate()` y el patrón de visitantes; de solo agregar y
encadenada, como los visitantes, porque es evidencia):

```sql
create type public.material_direction as enum ('entra', 'sale');
create type public.material_point as enum ('material', 'origen_destino', 'estado', 'autorizacion');
create type public.material_photo_purpose as enum ('remision', 'placa', 'material');

create table public.material_movements (
  id uuid primary key,                                   -- del teléfono: un reintento no duplica
  project_id uuid not null references public.projects (id),
  direction public.material_direction not null,
  recorder_id uuid not null references auth.users (id) on delete restrict,
  recorder_name text not null check (char_length(recorder_name) between 1 and 120),
  recorder_role text not null check (char_length(recorder_role) between 1 and 40),
  recorded_at timestamptz not null,
  client_recorded_at timestamptz,
  received_at timestamptz not null default now(),
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  device_id uuid
);
create index material_movements_project_recorded_idx on public.material_movements (project_id, recorded_at desc);
create index material_movements_recorder_recorded_idx on public.material_movements (recorder_id, recorded_at desc);

create table public.material_movement_media (
  id uuid primary key,
  movement_id uuid not null references public.material_movements (id),
  kind public.media_kind not null,
  purpose public.material_photo_purpose,                  -- solo fotos
  storage_path text not null unique,
  mime text not null check (char_length(mime) between 1 and 80),
  duration_s integer check (duration_s between 0 and 180),
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now(),
  check ((kind = 'foto') = (purpose is not null))
);
create index material_movement_media_movement_idx on public.material_movement_media (movement_id, captured_at);

create table public.material_movement_transcripts (
  media_id uuid primary key references public.material_movement_media (id),
  transcript text not null check (char_length(transcript) <= 20000),     -- números de documento tapados, como visitantes
  saved_at timestamptz not null default now()
);

-- Una fila por revisión; vale la última. Los hechos los calcula la base del JSON al guardar.
create table public.material_movement_reviews (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references public.material_movements (id),
  extraction jsonb check (extraction is null
    or (jsonb_typeof(extraction) = 'object' and pg_column_size(extraction) <= 16384)),
  covered public.material_point[] not null default '{}',
  items_count integer check (items_count between 0 and 200),
  plates text[] not null default '{}' check (cardinality(plates) <= 5),
  damaged boolean not null default false,
  unauthorized boolean not null default false,            -- una salida sin quién la autorizó
  failed boolean not null default false,
  review_ms integer check (review_ms >= 0),
  created_at timestamptz not null default now(),
  check (failed = (extraction is null))
);
create index material_movement_reviews_movement_idx on public.material_movement_reviews (movement_id, created_at desc);
create index material_movement_reviews_plates_idx on public.material_movement_reviews using gin (plates);
```

- **Quién escribe:** `can_log_materials_at(p_project_id)`: almacenista con asignación vigente ahí, vigilante con
  cuadrilla vigente ahí. **Quién lee** (RLS en la misma migración): quien registró, el residente y el equipo de la obra
  (`is_project_member`), y la oficina (`materials:read`). Nadie escribe directo; funciones `record_material_movement`,
  `record_material_media`, `save_material_transcript`, `apply_material_review`, como sus hermanas de visitantes. Bucket
  privado `material-media`.
- **Lo que saca Claude:** `materiales: [{descripcion, cantidad, unidad, serial?}]`, `proveedor` o `destino`, `placas`,
  `remision`, `estado` (`completo · incompleto · danado`), `autorizado_por` (como se dijo) o `sin_autorizacion`. Las
  placas se normalizan con `om_normalize_plate` y se cruzan con las de visitantes (`placa_repetida`).
- **Publicación:** no hay un mensaje por movimiento (serían diez al día); el bloque «📦 Almacén» del mensaje del día los
  lista. **Alertas internas** (canal privado, nunca en textos de usuario): `material_sale_sin_autorizacion` (media) y
  `material_faltante` (media, cuando el reporte del almacén dice que algo no cuadra).
- **Oficina:** búsqueda por placa y lista por obra y día por API en v1 (`GET /api/materials`, `materials:read`); la
  pantalla, con F5.
- **Retención:** movimientos y revisiones, 5 años (son el inventario de la obra); audios, transcripciones y fotos, 24
  meses (tienen placas y voces de terceros), como los visitantes.

## 4.5 Ruido

- **Límites** (en la base): ≤ 3 «HAY DESCONOCIDOS» por persona, granja y hora: el cuarto se guarda igual, pero se suma a
  la alerta anterior («y 2 avisos más») en vez de abrir otra; ≤ 20 reportes de visitantes por persona al día; ≤ 60
  movimientos de material por persona al día.
- **La misma llegada dos veces:** las alertas de desconocidos de una granja dentro de 30 min se juntan en una con todos
  los que avisaron (`OM_UNKNOWN_MERGE_MINUTES = 30`); en la vista de la oficina, reportes de la misma granja con la misma
  placa o la misma entidad dentro de 2 h salen agrupados («Lo reportó también Pedro»). Nada se borra.
- **Falsa alarma:** quien reportó, o el responsable, toca «YA SE FUERON» y cuenta en un audio quiénes eran; la revisión
  se repite y auditoría cierra la alerta como `falsa_alarma` (veredicto que ya existe). El responsable no cierra alertas.
- **El operario** solo tiene el aviso de desconocidos, con la hoja de confirmación (OyM-enm. §B.1), que existe justo
  para que un toque perdido no gaste la confianza del canal.

## 4.6 Plan: visitantes y material

## TV.1 — `oym`: quién reporta visitantes y quién responde

**Archivos**: migración de funciones `oym:web/supabase/migrations/20261202036000_oym_visitor_custody.sql`
(`can_report_visitors_at` con las ramas de §4.3, el chequeo de `record_visitor_report`, `visitor_custodian`,
`visitor_day_checks` y su función), `oym:web/app/config/permissions.ts`, bloques nuevos en `access.sql`.
**Pruebas**: `an operario can only send unknown-people reports at his own site`; `a storekeeper and an SST report at
their project`; `a guard reports at his farm and nowhere else`; `the custodian is the storekeeper, else the resident; in
operation the guard, else the technician on visit`; `only the custodian can record the day check`; `reporter_role keeps
the new role names`.
**Commit**: `feat(db): visitantes para toda la granja, con un responsable por fase`

## TV.2 — `oym`: límites y agrupación

**Archivos**: `record_visitor_report` (límites), la evaluación de `desconocidos` (unión en 30 min), la vista de la
oficina (agrupación por placa o entidad), pruebas.
**Pruebas**: `the fourth unknown-people report in an hour joins the previous alert`; `two people reporting the same
arrival make one alert with both names`; `nothing is deleted when grouping`.
**Commit**: `feat(alerts): menos ruido con visitantes reportados por muchos`

## TV.3 — `oym`: bitácora de material (base)

**Archivos**: `oym:web/supabase/migrations/20261202037000_material_movements.sql` (§4.4, con RLS, inmutabilidad, cadena,
bucket y funciones), bloques en `access.sql` (con la lista exacta de columnas de cada tabla encadenada, como TOyM.3).
**Pruebas**: `a storekeeper records an entry at his project and a guard an exit at his farm`; `an operario cannot record
a movement`; `the resident of the site reads its movements and another resident does not`; `a retry with the same id
saves once`; `the chain verifies`; `an exit without who authorised it is flagged unauthorized by the database`.
**Commit**: `feat(db): entrada y salida de material, de solo agregar y encadenada`

## TV.4 — `web/`: API, revisión y Discord de la bitácora

**Archivos**: `web/server/api/materials/*.ts` (crear, archivos, texto, revisión; lista y búsqueda por placa para la
oficina), `web/app/features/materials/{extraction,review,types,schemas}.ts`, el bloque «📦 Almacén» en
`discord-message.ts`, las dos alertas internas, pruebas.
**Pruebas**: `a plate said twice is kept once, normalised`; `the day block lists the movements in order`; `an
unauthorised exit raises a medium alert only in the private channel`.
**Commit**: `feat(materials): la bitácora del almacén en el servidor`

## TV.5 — Teléfono: entra, sale, hoy en el almacén y la constancia del responsable

**Archivos**: `src/onsite/store/{MaterialCaptureScreen,TodayStoreScreen}.tsx`, `material-queue.ts` (bandeja, con la
corrida de la F2), la tarjeta «¿Entró alguien hoy…?», la hoja de desconocidos desde «VI A ALGUIEN EXTRAÑO», pruebas.
**Pruebas**: `GUARDAR ENTRADA returns home and the movement shows with ☁ until sent`; `leaving with something recorded
still saves it`; `the day check shows once a day only to the custodian`; `VI A ALGUIEN EXTRAÑO opens the confirmation
before anything is sent`.
**Commit**: `feat(onsite): entrada y salida de material y la constancia de visitantes`

---

# 5. Transversal

## 5.1 La primera pantalla, por persona y estado (reemplaza UX §2.2)

**Sin sesión o sin cuenta activa:**

| Estado | Teléfono sin perfiles de cara | Teléfono con perfiles de cara |
| --- | --- | --- |
| Sin sesión, bandera `off` o `suave` | Inicio (I1) con «Marcar asistencia sin cuenta» | El Login de la asistencia, como 1.3.3 (`src/shell/entry.ts:23-26`), con la franja «Crea tu cuenta o entra» (`suave`) |
| Sin sesión, `diario` | Igual | Igual, más la hoja C6 una vez al día después de marcar |
| Sin sesión, `obligatorio` | Inicio sin el enlace | C7 con «MARCAR ASISTENCIA» debajo |
| Sesión sin reclamar | C1 (o C0 si salió con «Ahora no») | C1 / C0; MARCAR siempre a un toque |
| Reclamo pendiente | C2 «Tu cuenta está en revisión» | C2 con MARCAR ASISTENCIA |
| Reclamo rechazado | C3 | C3 |
| Cuenta desactivada | C4 | C4 (MARCAR sigue: lo decide Sunboarding) |
| Cuenta activa, primera vez | Términos → P1 (registro de ingreso) → la casa | Igual |

**Cuenta activa — la casa de cada persona** (§R.4):

| Persona | Casa (acción principal) | Tarjetas | Sesión vencida | Versión vieja |
| --- | --- | --- | --- | --- |
| Operario (`trabajador`) | H4: entrada/salida, MARCAR, horas de hoy, VI A ALGUIEN EXTRAÑO | Avisos, Mi registro | La casa con la franja «Tu sesión se cerró. Entra otra vez para enviar.» (K); marcar sigue | La casa con «Hay una versión nueva de Klima Onsite.»; nada se bloquea |
| Vigilante | H7: LLEGARON VISITANTES, desconocidos, revisar salida, hoy en portería | Jornada, Avisos, Mi registro | Igual | Igual |
| Almacenista | H5: ENTRA / SALE, LLEGARON VISITANTES, REPORTE DE AUDIO, desconocidos, hoy en el almacén | Jornada, Avisos, Mi registro | Igual (lo grabado espera en la bandeja) | Igual |
| Residente; líder o admin con obra | H1: los cinco puntos, AUDIO, FOTO/ENVIAR; VISITANTES | Jornada, Avisos, Mi registro | Igual | Igual |
| SST | H1s: los cinco puntos de seguridad, AUDIO, FOTO/ENVIAR; VISITANTES | Jornada, Avisos, Mi registro | Igual | Igual |
| Técnico de O&M | H8: llegada + ABRIR VISITA; con visita abierta, la visita | Jornada, Avisos, Mi registro | Igual | Igual |
| Residente sin obra | «¿Cuál es tu obra?» una vez (UX §4.6); sin opciones, «Pídele tu obra a la oficina.» | — | — | — |
| Oficina; líder sin obra | H14: Obras | Avisos, Mi registro | Igual | Igual |
| Rol desconocido o vacío con sesión de otro origen | «No tienes acceso.» (deny by default) | — | — | — |

## 5.2 Matriz de permisos (todos los roles)

`x` = lo tiene; `(x)` = llega con la tarea que trae su consumidor (ningún permiso antes que su uso).

| Permiso | admin | coordinador · calidad | lider_regional | residente | sst | almacenista | vigilante | trabajador (Operario) | tecnico_oym |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `projects:read` | x | x | x | x | x | x | | | |
| `projects:manage` | x | | | | | | | | |
| `reports:create` | x | | x | x | x | x | | | |
| `board:read` | x | x | x | | | | | | |
| `ranking:read` | x | x | x | x | x | x | | | |
| `notices:send` | x | x | x | | | | | | |
| `notices:read` | x | x | x | x | x | x | (x) TN.5 | (x) TN.5 | |
| `usage:write` | x | x | x | x | x | x | x | x | x |
| `usage:read` | x | x | | | | | | | |
| `assignments:manage` | x | | | | | | | | |
| `terms:accept` | x | x | x | x | x | x | x | x | x |
| `visits:create` | | | | | | | | | x |
| `visits:read` · `visits:audit` | x | x | | | | | | | |
| `visitors:report` | x | | x | x | x | x | x | x (solo desconocidos) | x |
| `visitors:read` | x | x | | | | | | | |
| `people:approve` (TC.5) | x | | x | x | | | | | |
| `people:manage` (TC.5) | x | | | | | | | | |
| `presence:write` (TP.2) | x | x | x | x | x | x | x | x | x |
| `materials:log` (TV.4) | | | | | | x | x | | |
| `materials:read` (TV.4) | x | x | | | | | | | |

Lo que la base decide aparte (filas): reportes y lectura del terreno por `project_assignments` (residente, líder y admin
con obra, SST, almacenista); visitantes por `can_report_visitors_at`; material por `can_log_materials_at`; ingresos solo
propios y auditoría. Los dos controles siguen siendo independientes (`web/docs/ARCHITECTURE.md:376-380`).

## 5.3 Lo ya construido que cambia (todo junto)

| Archivo | Cambio | Tamaño | Dónde |
| --- | --- | --- | --- |
| `src/ui/tokens.ts` | Valores Solé y cinco claves nuevas | S | TI.1 |
| `src/ui/BigActionButton.tsx`, `Sheet.tsx`, `StatusBand.tsx`, `MenuRow.tsx` | Píldoras, `ACCENT`, flecha, radios, sombras | S | TI.2 |
| `src/onsite/auth/SignInScreen.tsx` | «Entrar con correo»; cajas con radio de campo; recuperar contraseña | S | TI.2, TC.8 |
| `src/shell/EntryScreen.tsx`, `texts.ts` | Logo y tarjetas Solé; puertas de cuenta (Google/Apple, correo, enlace según bandera) | M | TI.4, TC.9 |
| `src/shell/entry.ts` | Bandera de cuentas y estado de la cuenta en la decisión de entrada | M | TC.9 |
| `src/shell/strip.ts`, `ShellStrip.tsx` | Solo sin sesión: «Crea tu cuenta o entra» | S | TC.9, R.7 |
| `src/shell/RootNavigator.tsx` | Rutas de cuenta, casas por rol, pantallas empujadas, hoja C6 | M | TC.9, TN.1 |
| `src/onsite/home/KlimaCasa.tsx`, `src/onsite/menu/*` | Casas por rol; el menú se reparte y se borra | M | TN.1 |
| `src/onsite/auth/access.ts` | `LandingKind.ACCOUNT`, casa por rol | S | TC.10, TN.1 |
| `src/onsite/auth/auth-service.ts` | `signInWithProvider`, `client.account` | M | TC.8 |
| `src/onsite/navigation/screens.ts` | Pantallas nuevas con permiso | S | TN.1 |
| `src/facial/bridge.ts` | Solo `matchProfile(cedula)` | S | TC.10 |
| `android/…/strings.xml`, `ios/Facial/Info.plist`, `LaunchScreen.storyboard` | Nombre, arranque, textos de ubicación | S | TI.5, TP.5 |
| `web/server/utils/auth-api.ts` | `GrantType.ID_TOKEN`, `signInWithIdToken` | S | TC.2 |
| `web/app/types/user.ts`, `web/app/config/permissions.ts` | Cuatro roles, permisos de §5.2 | S | TC.5, TS.1, TP.2, TV.1 |
| `web/app/features/reports/checklist.ts`, `review.ts`, `extraction.ts`, `report-screen.ts`, `PointsList.vue`, `discord-message.ts` | Cinco puntos por momento; tipos de reporte; «Entendí» | M | TR.1, TS.2 |

## 5.4 Lo que queda reemplazado en los planes

| Documento | Queda reemplazado por |
| --- | --- |
| UX §2.2 (primera pantalla), §2.3 (árboles con ☰), §2.5 («una sola casa, sin pestañas») | §5.1 y §R.4: una casa por rol con tarjetas, sin menú |
| UX §3.1 (alto de AUDIO 144–208) | H1: AUDIO en su mínimo en 360×760 por las tarjetas |
| UX §3.4 R2–R4 (cuatro renglones) | Los cinco puntos por momento (§3.2) |
| UX §6.1–6.2 (ícono sol y panel; tokens derivados de la web) | §1.3 y §1.6 |
| UX §8.1 (puertas «Con tu cara, sin cuenta» / «Residentes y oficina», franja) | §1.4 I1, §2.2 |
| Enm. T1.9 («Pídele a tu coordinador…») | I2: recuperar con el enlace |
| Enm. T4.1 (ícono) | TI.5: se queda la «S» de Solé |
| Enm. T4.7 (piel Jornada en la asistencia) | Cancelada: la asistencia es la identidad |
| Enm. T4.8 (aviso del nombre) | Texto de §1.6 |
| Spec rediseño, decisión 3 (cuatro renglones; sin frase ni «lo que entendimos») | §3.2–3.3 y H2 («Entendí», «Te faltó contar») |
| Spec rediseño, antimeta «la app no muestra nada de ubicación al residente» | §R.6.3: solo «Llegaste a {granja}» y «Mis ingresos», nunca un mapa, una distancia ni una coordenada |
| OyM-enm. §A.2 (presencia solo de técnicos), §A.3 (`presencia_sin_visita`, `presencia_nocturna`), §A.5 (cláusula del técnico) | §R.6 |
| OyM-enm. §B.1 (quién reporta; «no recuerda reportar visitantes») | §4.1 |
| Plan de visitas TOyM.12, TOyM.17, TOyM.18 | TP.4–TP.6 (para todas las cuentas) |

---

# 6. Riesgos y lo que solo el dueño puede hacer

## 6.1 Decisiones que ya tienen valor por defecto (no frenan nada)

| Tema | Valor por defecto | Quién lo cambia |
| --- | --- | --- |
| Google Cloud: proyecto, pantalla de consentimiento, tres clientes OAuth (con el SHA-1 de Play App Signing) | Se crean en la organización de Solenium con el nombre «Klima Onsite» | El dueño o su TI (§2.7) |
| Apple: «Sign in with Apple» en `co.solenium.facial` y la llave `.p8` | Se activan antes de la primera versión de iOS con cuentas | El dueño |
| Fecha límite de cuentas | Sin fecha: `suave` al publicar, `diario` a las dos semanas, `obligatorio` con ≥ 80 % de cuentas | El dueño, con la bandera |
| Quién aprueba cuentas | El residente de la obra; respaldo, la oficina (48 h) | El dueño, si prefiere solo la oficina |
| Textos legales: autorización de la cuenta (§2.9), cláusula de registro de ingreso (§R.6.4), cláusula para contratistas, línea del letrero | Borradores en este documento | Abogado colombiano (TP.8) |
| Ventana de riesgo | 8 p. m.–5 a. m. en todas las granjas; excepciones por granja | Auditoría |
| Mensaje semanal positivo en Discord | Apagado | El dueño |
| Personas SST y su obra | Las asigna un admin | Oficina |
| Lista de personal por obra | Opcional (ayuda a aprobar) | RR. HH. / residentes |
| Declaración de ubicación en segundo plano en Play Console | Se envía con la versión que trae TP.4 | El dueño (cuenta de desarrollador) |

## 6.2 Riesgos

| # | Riesgo | Qué lo reduce |
| --- | --- | --- |
| 1 | Google Play niega la ubicación en segundo plano | Divulgación destacada (P1), función útil para la persona (aviso al llegar), video de la declaración; plan B: solo con la app abierta (R.6.7) |
| 2 | Cuello de botella de aprobaciones al lanzar (cientos de reclamos) | Aprobación de un toque por residente, «en la lista» si hay lista, respaldo de la oficina, bandera `suave` sin apuro |
| 3 | Cuentas de Google ajenas en teléfonos prestados | «Entraste como…» antes de enviar; cédula única; la oficina desliga |
| 4 | Discusiones por el tiempo extra estimado frente al aprobado | Siempre «estimado» y «Lo aprueba tu líder»; las horas oficiales cuando Sunboarding tenga lectura (F8) |
| 5 | Quien roba deja el teléfono | Dicho como límite (R.6.8); medidas físicas al lado |
| 6 | Ruido de desconocidos con muchos ojos | Confirmación, límites y agrupación (§4.5) |
| 7 | AUDIO más chico en el residente por las tarjetas | Mínimo de 144 dp respetado; TN.7 lo prueba con guantes |
| 8 | La asistencia congelada sigue con letra de 12–13 sp y grises de 2,5:1 | TI.7 propuesto como arreglo de un archivo cuando el dueño lo autorice |
| 9 | SST y almacenistas reportan en la web antes de la app | Misma pantalla de campo con la lista por rol (TS.2); la bitácora espera a la app |
| 10 | Revocar el token de Apple al eliminar cuentas | El servidor lo intenta y nunca frena la eliminación (TC.6) |
| 11 | Perder la llave HMAC de cédulas | Gestor de secretos con respaldo; recargar desde RR. HH. si pasa |
| 12 | El rol nuevo tarda hasta una hora en el token | La app renueva la sesión al ver `activa` (TC.10) |
| 13 | Una consulta de un titular pide las alertas sobre él | Criterio del abogado (R.6.7) antes de encender el registro de ingreso |

---

# 7. Secuencia recomendada

Los residentes reportan hoy en la web y nada nativo se puede instalar todavía. Por eso, primero lo que mejora la web en
vivo sin riesgo, en paralelo lo mecánico del teléfono, y la presencia solo con jurídica y Play al día.

1. **Esta semana, en la web en vivo:** TR.2 (línea base) y **TR.1** (cinco puntos, sin migración). Se revierte con un
   despliegue.
2. **En paralelo, en el teléfono (mecánico):** **TI.1**–TI.6 (piel Solé) y TC.0 (spike de Google y Apple).
3. **Servidor, aditivo:** **TC.1–TC.2**, luego TC.3–TC.7 (cuentas y aprobación en la web, porque los residentes aprueban
   desde la web hasta que haya app); TS.1–TS.2 (SST y almacén reportan por voz en la web); TK.1 (a tiempo).
4. **Antes de aplicar la línea de O&M en producción:** reescribir TP.1 y TP.3 (presencia y alertas para todos), TV.1 y
   TV.3 (visitantes con responsable y bitácora de material); después se aplica todo junto, en orden, como pide
   `web/docs/operacion.md`.
5. **Teléfono:** TN.1–TN.4 (casas), TC.8–TC.13 (cuentas), TS.3, TV.5; **TN.7** (cinco personas de obra) antes de abrir
   la prueba interna.
6. **W2 del reporte:** TR.3–TR.5 con dos semanas de datos de W1.
7. **Registro de ingreso:** TP.8 (jurídica y Play) desde el primer día; TP.2, TP.4–TP.7 y TP.9 salen solo cuando el
   abogado aprobó los textos y Play aceptó la declaración.

**Las tres primeras:** TR.1, TI.1 y TC.1 + TC.2.
