# Reporte por voz — diseño

Fecha: 2026-11-29 · Estado: **aprobado por Eduardo** (2026-11-29)

## Por qué

El formulario actual (actividades, personal, bloqueos, clima, charla, plan de mañana) es demasiado
para un residente en campo, con guantes, sol y poca señal. Eduardo quiere que reportar sea lo más
sencillo del mundo: **un botón grande para el audio y otro para la foto**. La app procesa el audio y
las fotos y le dice al residente qué le faltó, para que lo complete con otro audio u otra foto.
Además, saber si estaba **en la obra**.

Lo que no se puede perder: el tablero, el % de plan cumplido, el ranking, la comparación con
Solarverso y el mensaje diario de Discord siguen saliendo de datos estructurados. Esos datos ahora
los saca Claude del audio y las fotos, en lugar de escribirlos el residente.

Lo que se gana, y Eduardo pidió explícitamente: **quién no asistió** (de Solé y de los
contratistas), **incumplimientos de los contratistas** y **horas extra**.

## Objetivos

- Un reporte en menos de 2 minutos, con una mano, sin leer casi nada.
- Con señal, después de cada audio o foto la app dice (en pantalla y en voz alta) qué falta; el
  residente lo completa con otro audio u otra foto.
- Las mismas cifras de hoy (plan, avance, personal, bloqueos, plan de mañana) para el tablero, el
  ranking y Discord, más ausencias, incumplimientos de contratistas y horas extra.
- Funciona sin señal: audios y fotos se guardan y se envían solos al volver la señal.
- Saber si el residente estaba en la obra: en cada reporte y cada vez que abre la app.

## No objetivos

- Seguimiento del GPS con la app cerrada o la pantalla apagada (exigiría app nativa; se descartó).
- App nativa.
- Editar campo por campo lo que Claude entendió: la corrección es otro audio.
- Reportes de almacenista, SST, calidad o ingeniero de proyectos (más adelante).
- Recordatorios con notificación al celular (siguiente fase, ver abajo).

## Anti-objetivos (sería un fracaso aunque funcione)

- Que el residente tenga que leer o tocar mucho: pantallas de confirmación, formularios escondidos,
  textos pequeños, diálogos.
- Que un reporte se pierda o se quede atascado porque no hay señal, Groq o Claude fallan, o el
  residente cerró la app a mitad. El audio y las fotos siempre se guardan y siempre se envían.
- Que Claude invente: actividades, cifras, nombres, horas, responsables o fechas que no se dijeron.
- Que la revisión de "qué falta" se vuelva un interrogatorio: siempre se puede enviar así.
- Que el registro de ubicación se haga a escondidas.

## Enfoques considerados

1. **Solo voz y foto (elegido).** Claude saca los datos estructurados de los audios (y usa las
   fotos); el residente ve un resumen corto de lo entendido y corrige con otro audio. Se puede
   escribir en vez de hablar. El formulario actual desaparece.
2. Voz con el formulario actual de respaldo. Más seguro ante errores de Claude, pero conserva la
   complejidad que se quiere quitar.
3. Voz como nota sin extraer datos. Lo más fácil, pero se pierden tablero, % de plan, ranking y
   comparación con Solarverso.

Eduardo eligió el 1.

## La experiencia del residente

Pantalla de inicio = pantalla de reporte. Nada de menús para llegar.

```
┌──────────────────────────────┐
│ Magangué Occidente ▾   Cierre│   ← proyecto (el más cercano por GPS) y momento
│                              │
│ Cuenta:                  🔊  │   ← 🔊 lee la lista en voz alta
│  ✓ Qué se hizo de lo planeado│
│    Hincado MG2 · Postes ·    │   ← lo que dijo en la mañana
│    ❔ Cajas BT               │
│  ○ Horas extra               │
│  ○ Foto del avance           │
│                              │
│ ┌──────────────────────────┐ │
│ │       🎙️  AUDIO          │ │   ← botón grande
│ └──────────────────────────┘ │
│ ┌──────────────────────────┐ │
│ │       📷  FOTO           │ │   ← botón grande
│ └──────────────────────────┘ │
│  🎙️ 1:12   🎙️ 0:20   [foto]  │   ← lo grabado hasta ahora
│                              │
│ Te faltó: qué pasó con Cajas │
│ BT y si hubo horas extra.    │
│                              │
│ [        ENVIAR        ]     │   ← aparece cuando hay al menos un audio
│        ✍️ Prefiero escribir   │
└──────────────────────────────┘
```

1. **Momento.** Si hoy no hay reporte de inicio en ese proyecto, es _Inicio_; si ya hay, es
   _Cierre_. Un toque en la etiqueta lo cambia. El reporte de mediodía sale de la pantalla (los
   reportes de mediodía viejos siguen siendo válidos en la base).
2. **Proyecto.** Si el residente tiene uno, no se muestra selector. Si tiene varios, se preselecciona
   el más cercano por GPS (o el último usado si no hay ubicación), con un toque para cambiarlo.
3. **Qué contar.** Una lista corta con ícono por punto:
   - Inicio: quiénes están en obra (cuántos y de qué empresa); **quién faltó, de Solé y de los
     contratistas**; qué van a hacer hoy; si algo les impide trabajar; charla de seguridad.
   - Cierre: de lo planeado, qué se hizo, qué quedó a medias o no se hizo y por qué; **si algún
     contratista incumplió**; **horas extra: quiénes, cuántas horas y por qué**; qué los frenó o qué
     necesitan de la oficina (quién lo resuelve y para cuándo); qué harán mañana; foto del avance.
   - En el cierre, si se conoce el plan de la mañana, se listan sus actividades.
   - 🔊 lee la lista con la voz del teléfono (`speechSynthesis`, funciona sin señal en la mayoría de
     teléfonos). La primera vez de cada día se lee sola.
4. **🎙️ AUDIO.** Toque para empezar, toque para terminar (un cierre dura 1–2 minutos; "mantener
   presionado" cansa). Durante la grabación: botón rojo latiendo, contador, nivel de voz, vibración
   al empezar y al terminar. Máximo 3 minutos por audio. Micrófono con supresión de ruido.
5. **📷 FOTO.** Abre la cámara del teléfono. Se pueden tomar varias (hasta el máximo actual por
   reporte).
6. **Revisión (con señal).** Después de cada audio o foto, "Revisando…" (objetivo: menos de 10 s) y:
   - Los puntos de la lista se marcan ✓; los que faltan quedan resaltados.
   - Un resumen corto de lo entendido, con íconos, por ejemplo:
     `👥 16 en obra · Solé 5 · Construyendo 11` · `🚫 Faltaron 3 de Construyendo` ·
     `✅ 3 de 5` · `🟡 Hincado MG2 70% — equipos` · `⏱️ 4 personas × 2 h extra` · `Mañana: …`
   - "Te faltó: …" en una frase, dicha también en voz alta.
   - Si un bloqueo no tiene responsable o fecha, eso cuenta como faltante ("¿Quién debe resolver lo
     del tracker y para cuándo?").
   - Si una foto no sirve (oscura, borrosa, no muestra la obra), la revisión lo dice ("La foto salió
     oscura, toma otra").
   - Si el audio salió vacío o casi vacío (ruido, teléfono lejos): "No te escuché bien, repítelo
     más cerca".
   - Si algo quedó mal entendido, el residente lo corrige en otro audio ("No, eran 12 de
     Construyendo"). Cada audio nuevo se revisa junto con los anteriores.
7. **Sin señal.** No hay revisión: "Sin señal — lo revisamos cuando vuelva". La lista de qué contar
   ya está en pantalla (y se leyó en voz alta), que es lo que más ayuda.
8. **ENVIAR.** Aparece cuando hay al menos un audio (o texto escrito). Siempre se puede enviar,
   falte lo que falte. Después: "✓ Enviado" o "✓ Guardado — se envía cuando haya señal", y en el
   cierre una línea que motive ("🔥 4 días seguidos · vas 3.º esta semana", con los datos del
   ranking que ya existe). Vuelve al inicio, que ya muestra el siguiente momento.

**Escribir en vez de hablar.** "✍️ Prefiero escribir" cambia el botón de audio por un cuadro de texto.
El texto recibe exactamente el mismo tratamiento que un audio.

**Diseño visual.** Tema claro de alto contraste (sol directo), textos de 18 px o más, los dos
botones grandes a todo el ancho (unos 96 px de alto o más), el resto de botones de al menos 56 px.
Íconos siempre con palabra. Todo usable con el pulgar.

## Ubicación

**Permiso.** La primera vez, una pantalla explica: "La app guarda tu ubicación cada vez que la abres
y cuando reportas, para saber que estás en la obra". Sin permiso, todo funciona igual y sale como
"📍 Sin ubicación".

**En cada reporte.** Mientras la app está abierta mantiene la ubicación actualizada
(`watchPosition`). Cada audio y cada foto guardan la mejor lectura tomada durante su captura; el
reporte guarda la del primer audio, como hoy.

**Cada vez que abren la app.** Al abrirla y al volver a ella desde otra app (como máximo una vez cada
10 minutos) se registra: quién, cuándo, dónde, precisión. Sin señal se guarda en el teléfono y se
envía al volver, igual que los reportes. Solo ocurre con la app abierta.

**"En obra".** Los proyectos guardan la latitud y longitud de la obra, tomadas de Solarverso (los 126
proyectos tienen `lat`/`lon`) al vincularlos y en cada sincronización. Un punto está "en obra" si
está a menos de un umbral de la obra más cercana de las del residente (constante tipada: 500 m o la
precisión del GPS, lo que sea mayor). Se calcula en el servidor.

**Dónde se ve.** En Discord: "📍 En obra" / "📍 A 4,2 km de la obra" / "📍 Sin ubicación". En el
tablero: por residente, la primera vez que se le vio en la obra hoy ("Alvaro — en obra desde las
6:50"). El ranking no cambia en esta versión.

## Cómo funciona por dentro

### Flujo de datos

El reporte se crea primero y los audios y fotos se le adjuntan, reutilizando el camino actual
(bandeja de salida → guardar reporte → subir archivos → publicar):

1. Con el primer audio, foto o texto, la app crea la entrada en la bandeja de salida con un reporte
   **mínimo** (id, proyecto, momento, fecha, hora, ubicación, texto escrito si lo hay).
2. Con señal, sincroniza esa entrada en el momento (guardar reporte + subir archivos) y llama a la
   **revisión** (`POST /api/reports/[id]/review`).
3. La revisión transcribe con Groq los audios que no tengan transcripción (y la guarda, como hoy) y
   le pasa a Claude las transcripciones, el texto escrito, las fotos, la lista de puntos del momento
   y, en el cierre, el plan del inicio del mismo día. Recibe:
   - los datos estructurados con la forma que hoy envía el formulario (actividades con estado,
     avance y motivo; personal; bloqueos nuevos con responsable y fecha; bloqueos cerrados; plan de
     mañana; clima; charla de seguridad; notas), más **ausencias**, **incumplimientos de
     contratistas** y **horas extra** (ver abajo);
   - qué puntos de la lista quedaron cubiertos, qué fotos no sirven, y una frase corta de lo que
     falta (o nada).
4. El servidor guarda los datos estructurados en el reporte (reemplazando una extracción anterior
   del mismo reporte) y devuelve a la app los puntos cubiertos, lo que falta y el resumen.
5. Cada audio o foto nuevo se agrega al mismo reporte y se repite la revisión con todo.
6. Al tocar ENVIAR, la entrada se marca **terminada**. Solo una entrada terminada se publica, para
   que el cierre no llegue a Discord a mitad.
7. Sin señal, todo espera en la bandeja; al sincronizar, después de subir los archivos, se llama a
   la revisión (sin mostrarle nada al residente) y luego se publica como hoy.
8. Al publicar el cierre (como hoy, un solo mensaje diario por residente y proyecto), si algún
   reporte del día no tiene extracción, se revisa primero. Luego "Lo importante" y el mensaje, igual
   que ahora, más ubicación, ausencias, incumplimientos y horas extra.

**Actividades planeadas que el residente no menciona en el cierre** (regla de Last Planner que ya usa
la app: lo que no se reporta como hecho no cuenta como hecho):

- El servidor, no Claude, copia al cierre las actividades del plan de la mañana. Claude solo les
  pone estado, avance y motivo según lo que se dijo.
- Mientras quede alguna sin mencionar, la revisión la pregunta ("¿Qué pasó con Cajas BT?").
- Si se envía así, queda como "sin reporte", cuenta como no hecha en el % de plan cumplido y sale en
  Discord como "❔ Cajas BT — sin reporte".
- Si el inicio se extrae después que el cierre (por ejemplo, porque se grabó sin señal), el cierre
  se vuelve a extraer cuando se conoce el plan.

Si Groq o Claude fallan, el reporte queda guardado sin datos estructurados, el mensaje de Discord cae
al texto transcrito (o al audio, si tampoco hay transcripción) y la revisión se reintenta en la
siguiente sincronización o publicación. Nunca se bloquea el envío.

### Ausencias, incumplimientos y horas extra

Datos nuevos que Claude extrae y se guardan con el reporte:

- **Ausencias:** empresa (Solé o contratista), cargo o nombre si se dijo, cuántas personas, motivo si
  se dijo. Ej.: "Construyendo · 3 ayudantes · no llegaron".
- **Incumplimientos de contratistas:** empresa y qué incumplió. Ej.: "Construyendo · no trajo la
  retroexcavadora".
- **Horas extra:** empresa, cargo, cuántas personas, cuántas horas cada una, motivo si se dijo. Ej.:
  "Construyendo · 4 oficiales · 2 h · fundida de postes".

En Discord, solo si hay algo:
`🚫 Faltaron: Construyendo 3 ayudantes · Solé 1 oficial` ·
`⚠️ Incumplimientos: Construyendo — no trajo la retroexcavadora` ·
`⏱️ Horas extra: Construyendo 4 oficiales × 2 h (fundida de postes)`.

Que Claude no invente aplica igual: si no se dijo cuántas horas, no hay cifra; si no se dijo nada de
horas extra en el cierre, el punto queda sin marcar y la revisión lo pregunta.

### Entradas que nadie terminó

Si el residente cierra la app a mitad (después del audio, antes de ENVIAR), la entrada se considera
terminada sola pasados 30 minutos desde la última captura, y se publica la próxima vez que se abra la
app (decisión de Eduardo). El reporte y sus archivos ya están en la base desde que se sincronizaron,
así que el tablero lo muestra en el momento; solo el mensaje de Discord espera. No hay tarea
programada en el servidor: todo sigue ocurriendo con la sesión del residente.

### Base de datos (cambios)

- `projects`: latitud y longitud de la obra.
- `reports`: texto escrito por el residente (si eligió escribir); ausencias, incumplimientos de
  contratistas y horas extra (como `crew`, que ya es `jsonb`, con `check` de forma y tamaño); marca de
  cuándo se extrajeron los datos; cuántas revisiones tuvo y cuánto tardó la última. Las validaciones
  actuales que exigen actividades en el inicio, y estado y motivo en cada actividad del cierre, dejan
  de aplicarse al envío: ahora se cumplen (o no) después de la extracción.
- `report_media`: latitud, longitud y precisión de cada archivo.
- Tabla nueva de registros de ubicación al abrir la app: usuario, hora, latitud, longitud,
  precisión. RLS: cada uno inserta solo los suyos; los lee él mismo, coordinadores y administradores.
  Índice por usuario y fecha.
- Función nueva para guardar la extracción de un reporte existente: solo su autor, solo reportes
  recientes, reemplaza actividades, personal, plan de mañana, clima, charla, notas, ausencias,
  incumplimientos y horas extra, y los bloqueos abiertos por ese reporte; cierra los bloqueos
  indicados. Mismas reglas que `submit_report`: corre con el token del usuario, nunca con la
  `service_role`.
- Pruebas de acceso en `supabase/tests/access.sql` para todo lo nuevo, incluido un usuario que no es
  el autor.

### Claude

- Un archivo de servidor (como `server/utils/day-digest.ts`) hace la extracción y la revisión en una
  sola llamada, con las fotos como imágenes; el prompt y el parser (zod) viven en
  `app/features/reports/` y se prueban sin red.
- Lo dicho por el residente se pasa como datos, no como instrucciones (igual que en el resumen
  diario).
- Instrucción explícita: no inventar. Lo que no se dijo queda vacío y cuenta como faltante.
- Modelo y esfuerzo configurables en `runtimeConfig`; se elige el que cumpla la meta de menos de 10 s
  por revisión con buena calidad, midiendo con audios reales.

### Lo que se elimina

El formulario y sus piezas (`ReportForm`, `ActivityEditor`, `CrewEditor`, `BlockerEditor`, los
borradores del formulario) y el momento de mediodía en la pantalla. No se deja código muerto.

## Para que sea el mejor producto

1. **Prueba en obra antes de darlo a todos.** Tres residentes reales (uno civil, uno eléctrico, uno
   con varios proyectos) lo usan una semana. Se mira: segundos desde abrir la app hasta enviar,
   cuántos audios de corrección hacen falta, cuántos reportes salen sin señal y cuántos datos
   entendió mal Claude (comparando con lo que dijeron). Se ajusta y después se abre a todos.
2. **Medir desde el primer día.** Cada reporte guarda cuántas revisiones tuvo, cuánto tardó la
   última y si la extracción falló.
3. **"No te escuché bien"** y **"la foto salió oscura"**, en lugar de dar por bueno un reporte vacío.
4. **Cerrar con algo que motive**: racha y puesto de la semana al enviar el cierre.

## Recordatorios al celular (agregado por Eduardo el 2026-11-29)

Eduardo pidió sumar los recordatorios a esta versión y eligió el canal: **notificación en el
celular** (no Discord ni WhatsApp).

- **Cuándo:** de lunes a sábado. A las 8:30 a. m. (hora de Colombia), a quien no haya enviado el
  inicio de hoy; a las 5:00 p. m., a quien no haya enviado el cierre. Solo a residentes asignados a
  proyectos activos que no son de prueba. Una sola notificación por persona y momento, aunque tenga
  varios proyectos.
- **Qué dice:** «Alvaro, falta tu reporte de inicio en Magangué Occidente. Toca para grabarlo».
  Con varios proyectos: «… en Magangué Occidente y Girón». Al tocarla se abre la app con ese
  proyecto y ese momento elegidos. El navegador no deja encender el micrófono sin un toque del
  residente, así que el botón grande queda listo.
- **Permiso:** se pide en un buen momento, después del primer reporte enviado, con la pregunta «¿Te
  aviso si se te pasa el reporte?» y las opciones «Sí, avísame» o «Ahora no». En iPhone solo se
  ofrece si la app está instalada en la pantalla de inicio, porque Safari no lo permite de otra
  forma. Sin permiso, todo funciona igual.
- **Nunca dos veces:** cada recordatorio enviado se registra, así que si la tarea corre dos veces no
  se repite.
- **Cómo se envía (decisión de arquitectura, va en un ADR):**
  - Una tarea programada de Vercel llama dos veces al día a una ruta del servidor protegida con un
    secreto.
  - Esa ruta no tiene la sesión de ningún residente. En vez de la llave maestra de Supabase
    (`service_role`, prohibida), inicia sesión con una **cuenta robot** cuyo único permiso es leer
    quién debe recibir recordatorio y marcar los enviados, mediante funciones `security definer` que
    exigen ese rol.
  - El estándar de Unergy pone las tareas programadas en Django. Aquí es una tarea de segundos, dos
    veces al día, y montar Django solo para esto sería desproporcionado. La desviación queda
    justificada en el ADR.
- **Siguiente fase:** festivos de Colombia, y un segundo aviso por Discord si el primero no
  funcionó.

## Avisos a quienes están en campo (agregado por Eduardo el 2026-11-29)

Eduardo quiere poder enviar mensajes desde la app a todo el personal en campo. Eligió **avisos con
confirmación** (no chat, ni respuestas). Se hacen ahora, antes de desplegar.

- **Quién envía:** coordinadores y administradores. Permiso nuevo `notices:send`.
- **Quién recibe:** todos los residentes, o los residentes de los proyectos que se elijan. Los
  destinatarios se fijan en el momento del envío, así el conteo de lecturas no cambia después.
- **Qué es un aviso:** un texto de hasta 500 caracteres, sin adjuntos en esta versión. Firma con el
  nombre de quien lo envía.
- **Cómo llega:**
  - Como notificación al celular, con la infraestructura de los recordatorios, a quienes la
    activaron. Título «Aviso de Karol», cuerpo con el texto (recortado si es largo).
  - Además, arriba de la pantalla de inicio, como una tarjeta clara con el texto completo y un botón
    grande «Entendido». Se queda ahí hasta que la persona lo toca, aunque no tenga notificaciones
    activadas.
  - Sin señal, el «Entendido» se guarda en el teléfono y se envía al volver. Los avisos ya
    descargados se ven sin señal, igual que los proyectos.
- **En la oficina:** una página «Avisos» (`/avisos`) para escribir uno (texto + todos o ciertos
  proyectos) y ver los enviados con su lectura: «12 de 15 lo leyeron». Al abrir uno se ve quién falta.
- **Cuánto dura:** un aviso que nadie confirmó deja de mostrarse al residente a los 7 días, pero en la
  oficina se sigue viendo como no leído.
- **Seguridad:**
  - Un residente solo ve los avisos que le llegaron a él.
  - Solo los coordinadores y administradores crean avisos y ven las lecturas.
  - Quien envía un aviso puede usar las suscripciones de notificación de sus destinatarios solo para
    ese aviso, mediante una función que lo comprueba. Nunca con la llave maestra.
- **Fuera de esta versión:** respuestas, adjuntos, avisos programados, avisos a la oficina.

## Restricciones

- Reglas de `AGENTS.md`: services para llamadas a la API, repositorio en el servidor, enums, sin
  `any`, `requirePermission` en cada endpoint, RLS, sin `service_role`, errores por `normalizeError`.
- Sigue funcionando como PWA instalable y sin señal; la sincronización en segundo plano de Android se
  mantiene.
- Las llaves de Groq y Anthropic ya están configuradas en Vercel.
- El mensaje de Discord sigue siendo uno por día por residente y proyecto.

## Decisiones tomadas por mí (revisadas con Eduardo al aprobar)

- Quitar el reporte de mediodía de la pantalla.
- Tocar para empezar y tocar para terminar, en vez de mantener presionado.
- ~~Leer la lista en voz alta sola la primera vez de cada día.~~ Cambiado en la construcción: los
  navegadores no dejan hablar antes de un toque, y hablar al tocar AUDIO quedaría grabado. En su
  lugar, el botón «Escucha qué contar» se resalta hasta que se toca una vez por día y momento.
- Terminar sola una entrada abandonada a los 30 minutos.
- Umbral de "en obra": 500 m o la precisión del GPS, lo que sea mayor.
- Las actividades de la mañana que no se mencionen en el cierre cuentan como no hechas.
- Cambiado en la construcción: una foto sola no dispara la revisión (no hay nada que escuchar y
  solo respondería con la lista completa); la revisión empieza con el primer audio o texto.
- Cambiado en la construcción: en voz alta «Te faltó…» nombra a lo sumo 2 puntos; el resto queda
  marcado en la lista de la pantalla.
- "Faltas de los contratistas" se cubre de dos formas: su gente que no vino (ausencias) y lo que
  incumplieron (incumplimientos).

## Lo que queda a criterio de quien lo construya

- La redacción exacta de la lista de puntos y de los mensajes de voz.
- El prompt de Claude y el modelo, mientras cumpla la meta de tiempo y no invente.
- Detalles visuales dentro de Tailwind, shadcn y las capas de componentes existentes.
- Cómo se ve "en obra" en el tablero.
