# Investigación: usabilidad en campo, reporte por voz y confianza en el registro de ingreso

**Para:** el fundador y el equipo de producto de Klima Onsite.
**Fecha de la investigación:** 1 de diciembre de 2026.
**Qué es:** un informe de evidencia para guiar el rediseño de la app nativa (React Native, Android primero, teléfonos
de gama baja, sol directo, guantes, sin señal). No es código ni un plan de implementación.

## Cómo leer este documento

- **Acceso a la web: sí.** Usé búsqueda y lectura web durante esta sesión. Abrí y leí **71 fuentes** (lista completa
  al final, sección «Fuentes»). Cada cita del texto, `[F12]`, remite a esa lista. **Solo cito lo que abrí.** Cuando una
  fuente no cargó (por ejemplo, la guía de la ICO británica, el artículo original de HBR o la página de la APA), lo digo
  y no la uso como evidencia.
- Separo siempre:
  - **Evidencia:** lo que dice la fuente.
  - **Inferencia nuestra:** lo que yo deduzco para esta app. Puede estar mal y hay que probarlo.
- **Confianza** (en la tabla final): **alta** = varias fuentes sólidas que coinciden; **media** = una fuente sólida o
  varias de práctica; **baja** = extrapolación, fuentes de proveedores o evidencia mixta.
- **Lo legal no es asesoría jurídica.** Cito los textos que pude abrir y marco con **[abogado]** lo que debe revisar un abogado o
  abogada en Colombia. La lista completa está al final.
- **Ajustes del dueño que este documento ya incorpora** (recibidos durante la investigación):
  1. La función de presencia **no es monitoreo de personas** ni seguimiento fuera del horario. Es un **registro de
     ingreso a las minigranjas**: el teléfono envía solo «el celular de esta cuenta entró / salió del radio de la
     minigranja X a la hora T». Lejos de las minigranjas no se envía ni se guarda nada. Las alertas existen solo para
     presencia en una minigranja durante la franja de riesgo o de alguien sin motivo para estar ahí.
  2. Los textos que lee el usuario **no describen la lógica de detección** (se retira «si alguien entra de noche, la
     empresa lo sabe»). Se dice **qué** se registra, que cada quien ve **lo suyo**, y los **propósitos** en términos
     generales. Esto lo analizo en C.4 y D.1.4 con la evidencia y la ley que encontré.

---

## Resumen ejecutivo: los diez hallazgos que deberían cambiar el diseño

1. **Las personas con poca lectura o poca experiencia digital se pierden en jerarquías, no en pantallas.** En un estudio
   con 90 personas de baja alfabetización, 56 no pudieron navegar menús jerárquicos ni para tareas simples; las
   interfaces solo de texto fueron inutilizables para quienes no leen. La recomendación de los autores: pistas
   gráficas, voz, idioma local, minimizar la jerarquía y evitar menús que obliguen a desplazarse `[F1]`.
   → **Una acción obvia por pantalla, máximo dos niveles, nada escondido en menús.**
2. **Los íconos solos no comunican; pocas secciones, siempre con texto.** Casi ningún ícono es universal y las
   etiquetas de texto deben estar siempre visibles `[F3]`. Apple pide etiquetas y desaconseja esconder la barra
   `[F7]`; Material admite de 3 a 5 destinos y con 3 o menos muestra el texto siempre `[F9]`. La navegación escondida
   (menú hamburguesa) se usó la mitad que la visible en un estudio con 179 personas (44 % frente a 89 %) `[F5]`.
   → **Tres áreas, con texto, sin menú hamburguesa.**
3. **Al sol, con guantes y con frío, todo debe ser más grande que el mínimo.** WCAG 2.2 pide toques de al menos
   24×24 px (AA) y recomienda 44×44 px (AAA) `[F11]`; Android recomienda 48 dp, unos 9 mm `[F10]`; Apple, 44 pt
   `[F8]`. El frío baja la precisión y la velocidad al tocar `[F15]`. Contraste: 4,5:1 para texto y 3:1 para controles
   (AA) `[F12][F13]`. → **Botón principal ≥ 64 dp, nada por debajo de 48 dp, texto ≥ 18 sp, contraste de texto ≥ 7:1,
   modo claro por defecto.**
4. **Sin señal, la confianza depende de decir la verdad sobre el estado de cada cosa.** Las guías piden avisar de
   inmediato los cambios de estado, encolar lo pendiente y decir de quién es el problema de conexión `[F18][F19]`;
   comunicar el estado del sistema genera confianza `[F20]`. → **Cada reporte muestra «Guardado en el celular» o
   «Enviado» con palabras e ícono; nunca «enviado» si no llegó.**
5. **La voz sirve para contar, no para navegar.** Dictar fue casi 3 veces más rápido que escribir, pero en laboratorio
   silencioso `[F25]`. Con campesinos de poca escolaridad, elegir opciones con teclas funcionó mejor que con voz `[F2]`.
   El reconocimiento de voz en español latinoamericano falla una de cada cinco palabras en un sistema masivo (Colombia:
   22 % de error por palabra) `[F27]` y todos los modelos empeoran con ruido `[F26]`. → **Voz para el contenido;
   botones para todo lo demás; mostrar «Esto entendí» y pedir confirmación explícita solo cuando hay mucho en juego.**
6. **El hábito nace de un disparador fijo; las rachas pueden castigar.** El hábito se automatiza en semanas, con mucha
   variación entre personas, si se repite en la misma situación `[F30]`. Ver una racha rota baja la persistencia, más si
   la persona se culpa `[F31]`. Un juego impuesto en el trabajo empeoró el ánimo de quien no lo aceptó `[F32]`.
   → **Recordatorio atado a la llegada y a la hora fija; nada de «12 seguidos» ni de rachas rotas visibles.**
7. **Vigilar no mejora el desempeño y sí sube el estrés; lo invasivo se asocia con más conductas contraproducentes.**
   Metaanálisis de 94 muestras y 23.461 personas: ninguna mejora de desempeño, más estrés siempre; más transparencia,
   mejores actitudes y más sensación de justicia; lo más invasivo (como la ubicación) es lo que más viola la privacidad
   percibida `[F33]`. Personas monitoreadas reportaron más pausas no autorizadas, daños e incluso hurto de equipos
   `[F34]`. → **El registro de ingreso no puede sentirse como vigilancia; si se siente así, puede empeorar lo que busca
   evitar.**
8. **La transparencia sola no basta: sin valor para la persona, explicar más empeora la aceptación.** En un experimento
   sobre monitoreo por ubicación, el efecto negativo del riesgo percibido se reduce cuando hay transparencia **y** valor
   percibido, pero se vuelve aún más fuerte cuando hay transparencia y poco valor `[F37]`. Las guías de OIT y del
   Grupo del Artículo 29 piden informar por adelantado y dar acceso a los propios datos `[F39][F40]`. → **Primero lo que
   gana la persona (sus horas, su constancia), después la explicación.**
9. **La geocerca del celular es un indicio, no una prueba, y menos en el campo.** En la mayoría de los Android la
   geocerca usa la ubicación por red: sin conexión de datos puede no avisar, con el wifi apagado puede no avisar nunca,
   tarda de 2 a 6 minutos y en zonas rurales la precisión puede ser de cientos de metros a kilómetros `[F58]`. Varios
   fabricantes matan los procesos en segundo plano (Samsung, Xiaomi, Huawei, OnePlus, entre los peores) `[F61]`. iOS
   permite máximo 20 zonas por app `[F62]`. Y el celular se puede dejar en casa o falsear `[F60]`. → **Para el robo, la
   defensa principal está en la minigranja (perímetro, cámaras con analítica, control de acceso), no en el teléfono.**
10. **La ley colombiana y las tiendas exigen decir para qué, en concreto, y dejar decir que no.** Autorización previa,
    expresa e informada `[F44]`, con **todas las finalidades específicas** `[F45]`; datos biométricos sensibles que no
    pueden condicionar ninguna actividad `[F45]` y para los que la SIC exigió una alternativa (en un caso de copropiedad)
    `[F50]`. Google Play pide
    una divulgación destacada antes del permiso y que la ubicación en segundo plano sea función central con beneficio
    claro para el usuario `[F54][F55]`; Apple prohíbe exigir la ubicación para usar la app `[F64]`. → **«Seguridad de las
    instalaciones» a secas probablemente es muy genérico **[abogado]**; la app debe funcionar si la persona niega «todo el tiempo».**

**El desacuerdo más grande entre la evidencia y las ideas del dueño** (detalle en C, D y G): el registro de ingreso de
**todas** las cuentas, contratistas incluidos, como herramienta contra el robo. La evidencia dice que (a) como detector de
robo es débil y fácil de evadir, y en minigranjas rurales sin señal también es poco confiable; (b) presentado o vivido
como antirrobo para todos, puede bajar la confianza de la gente honesta y hasta aumentar conductas contraproducentes;
(c) en celulares personales de contratistas, las 24 horas, es la parte de mayor riesgo legal. **La forma más segura de
lograr su objetivo:** que el registro sea ante todo valor para el trabajador (recordatorio de marcar, horas bien
contadas, su propia constancia); declarar la seguridad de las minigranjas como un propósito **específico**, con garantías
de debido proceso publicadas; no publicar las reglas internas de alerta; y poner la detección del robo en la minigranja
misma.

**Estructura recomendada** (detalle en F): **tres áreas — Reportar (la casa), Mis horas, Avisos —, sin cuarta
pestaña.** «Qué registra la app» y «Mis ingresos» viven en *Mis horas* y en un botón con texto «Mis datos» en la
cabecera. Quien solo marca asistencia ve **una sola pantalla**, sin navegación. Presentación: casa con tarjetas, con una
regla clara para cambiar a tres pestañas con texto si la prueba 1 muestra que la gente se desorienta.

---

## A. Usabilidad para trabajadores de campo y personas con poca experiencia digital

### A.1 Profundidad de navegación y jerarquía

**Evidencia**

- Medhi y colegas estudiaron a 90 personas de baja alfabetización en India, Kenia, Filipinas y Sudáfrica. **56 de 90 no
  pudieron entender ni navegar menús jerárquicos**, ni siquiera para devolver una llamada perdida; de las 40 que no
  tenían celular, ninguna lo logró. Las funciones enterradas en jerarquías profundas eran poco descubribles, incluso
  para personas que leían bien. **48 de 90 no entendían las barras de desplazamiento verticales** (no sabían que había
  más contenido «debajo») `[F1]`.
- En el mismo trabajo, una interfaz solo de texto fue **inutilizable** para personas que no leen: ninguna completó la
  transacción; 72 % la completó por diálogo hablado y 100 % con una interfaz gráfica, aunque más despacio y con más
  ayuda. Para captura de datos de salud, el error con formularios de texto fue de 4,2 % a 4,5 %; con un operador humano,
  0,45 % `[F1]`.
- Sus seis recomendaciones: (1) pistas gráficas; (2) anotaciones de voz donde se pueda; (3) idioma local en texto y
  audio; (4) **minimizar estructuras jerárquicas**; (5) evitar pedir texto no numérico; (6) **evitar menús que exijan
  desplazarse** `[F1]`.
- Con personas de menor alfabetización (en la web), Nielsen observó que no escanean: leen palabra por palabra, se pierden
  al desplazarse y aceptan lo primero «suficientemente bueno». Recomienda una sola columna, navegación lineal con una
  lista simple de opciones y nada que se mueva `[F6]`.

**Qué significa para Klima Onsite** *(inferencia)*: la profundidad cuesta más que el número de pantallas. Cada nivel
extra es un sitio donde alguien se pierde y deja de usar la función. Las listas largas que obligan a desplazarse son un
riesgo para la parte de la gente que no tiene costumbre.

**Recomendación**
- **Máximo dos niveles**: casa → pantalla (o una hoja). Nada importante en un tercer nivel.
- **Lo importante sin desplazarse** en un teléfono de 360×760 dp. La acción principal **fija**, nunca dentro de la parte
  que se desplaza.
- **Nada de menú hamburguesa** ni «más opciones» con funciones que se usan a diario.

### A.2 Barra de pestañas: cuántas, con texto y qué no poner ahí

**Evidencia**

- **Material (Google):** «Navigation bars can have three to five destinations»; cada destino lleva ícono y texto; por
  defecto el texto se ve siempre con 3 destinos o menos y solo en el seleccionado con 4 o más; el componente no admite
  más de 5 `[F9]`. *(Nota: el sitio de Material 3 no cargó en esta sesión; cito la documentación oficial de los
  componentes de Material para Android.)*
- **Apple:** «Use a tab bar to support navigation, not to provide actions»; incluir etiquetas, de una palabra si se
  puede; es más fácil navegar con pocas pestañas; evitar pestañas de desborde; mantener la barra visible, porque «If you
  hide the tab bar, people can forget which area of the app they're in»; reservar los indicadores numéricos (insignias)
  para información crítica `[F7]`.
- **NN/g:** las barras de pestañas son persistentes; con más de 5 opciones es difícil que quepan con toques del tamaño
  adecuado; los menús escondidos son «out of sight is out of mind» `[F4]`. En un estudio con 179 personas, la navegación
  visible o combinada se usó más y más rápido que la escondida (89 % frente a 44 % de uso; 24 s frente a 33 s) `[F5]`.
- **Íconos:** solo unos pocos son universales (inicio, buscar, imprimir); un ícono oscuro es una función desperdiciada;
  las etiquetas de texto deben verse siempre `[F3]`.
- **Costumbre local:** WhatsApp pasó sus pestañas de Android a la parte de abajo en 2024, «closer to your thumbs»
  `[F23]`. *(Inferencia: casi todos los trabajadores en Colombia usan WhatsApp a diario, así que una barra de abajo con
  texto es un patrón conocido. No encontré datos de uso de WhatsApp en obras.)*

**Qué significa** *(inferencia)*: tanto una barra con tres pestañas con texto como una «casa con tarjetas» cumplen la
evidencia, porque ambas dejan todo a un toque y sin jerarquía. Lo que la evidencia **sí descarta** es: más de 4–5
destinos, íconos sin texto, pestañas usadas como botones de acción («Grabar») y funciones diarias escondidas. La decisión
entre barra y casa con tarjetas la desarrollo en F.

### A.3 Acción principal y zona del pulgar

**Evidencia**

- Hoober observó a 1.333 personas en la calle (780 tocando la pantalla): 49 % usaba el celular con una mano, 36 % lo
  sostenía con una y tocaba con la otra, y 15 % con las dos; además cambiaban de agarre cada pocos segundos `[F14]`.
- **Advertencia honesta:** el propio autor pidió en 2017 ignorar sus dibujos de «zonas del pulgar» de ese artículo por
  imprecisos, y dijo que la gente toca más el centro de la pantalla `[F14]`. La idea de «la mitad de abajo es más fácil
  con una mano» es razonable, pero los mapas de calor exactos no tienen buena base.

**Recomendación**
- La **acción principal** (AUDIO; MARCAR; ENTRA / SALE material) grande, en la mitad de abajo, a lo ancho, y **siempre
  en el mismo sitio**.
- **Nada destructivo ni de salida** junto a la acción principal (por ejemplo, ni una pestaña ni «Cancelar» pegados a
  ENVIAR); separación ≥ 16 dp entre acciones que no deben confundirse.
- Probar en teléfonos reales de la gente, con una mano y con guantes (prueba 3 en F.6).

### A.4 Tamaño de los toques, guantes y frío

**Evidencia**

- **WCAG 2.2, 2.5.8 Target Size (Minimum), nivel AA:** «at least 24 by 24 CSS pixels», con excepciones (espaciado,
  control equivalente, en línea con el texto, control del sistema, esencial). **2.5.5 (Enhanced), AAA:** 44×44 px; para
  controles importantes se sugiere apuntar a ese nivel `[F11]`.
- **Android:** al menos **48×48 dp**, «about 9mm, regardless of screen size», separados ≥ 8 dp `[F10]`.
- **Apple:** control por defecto **44×44 pt**, mínimo 28×28 pt; unos 12 pt de margen alrededor de elementos con borde y
  24 pt alrededor de los que no lo tienen `[F8]`.
- **Frío:** en cámara fría, tocar fue más lento y menos preciso; con una mano, el frío también subió la tasa de error. Los
  autores anotan que los guantes táctiles se usan poco porque conducen mal y molestan `[F15]`.
- **Guantes:** no encontré un estudio grande y abierto sobre guantes y tamaño de toque; solo un resumen de un estudio
  militar con 6 personas (no lo pude abrir, así que no lo uso como evidencia).

**Recomendación** *(inferencia sobre evidencia de mínimos)*
- **Acción principal ≥ 64 dp** de alto, a lo ancho. **Botones secundarios ≥ 56 dp.** **Nada por debajo de 48 dp**, ni
  siquiera «cerrar» o «volver».
- Separación ≥ 8 dp siempre y ≥ 16 dp entre acciones que no deben confundirse.
- Evitar gestos finos (arrastrar, deslizar para borrar, doble toque, mantener presionado) como única forma de hacer algo.

### A.5 Letra y contraste para leer al sol

**Evidencia**

- **WCAG 1.4.3 (AA):** texto con contraste **≥ 4,5:1**; texto grande (18 pt, o 14 pt en negrita) **≥ 3:1**. **1.4.6
  (AAA): 7:1**, elegido para compensar la pérdida de sensibilidad al contraste; la página no menciona el sol `[F12]`.
- **WCAG 1.4.11 (AA):** lo necesario para identificar controles y sus estados, y las partes de gráficos necesarias para
  entenderlos, **≥ 3:1** contra lo que tienen al lado `[F13]`.
- **Apple:** texto por defecto 17 pt (mínimo 11 pt); permitir agrandar la letra al menos al 200 %; usar valores AA como
  guía y ofrecer más contraste cuando el sistema lo pida `[F8]`.
- **Modo claro u oscuro:** con buena vista, el texto oscuro sobre fondo claro suele leerse mejor; en lecturas rápidas de
  día no hubo diferencia significativa; con luz ambiente muy fuerte la diferencia parece desaparecer; NN/g recomienda no
  poner el modo oscuro por defecto y dejar cambiarlo `[F17]`.
- **Campo:** un estudio de UTS con técnicos de campo menciona el clima y la elección de colores para uso en campo como
  temas que se suelen pasar por alto `[F16]`.
- **Hueco:** no encontré un estudio reciente y abierto que mida legibilidad de celulares modernos al sol directo con la
  luz como variable controlada.

**Recomendación** *(inferencia)*
- **Texto de lectura ≥ 18 sp**, títulos ≥ 22 sp; soportar letra del sistema al 200 % sin cortar la acción principal.
- **Contraste de texto ≥ 7:1** (apuntar a AAA porque el reflejo del sol se come el contraste), controles y bordes
  ≥ 4,5:1 (por encima del 3:1 mínimo).
- **Modo claro por defecto.** No usar el color como única señal (estado «guardado / enviado» con palabra e ícono, no
  solo verde o gris).

### A.6 Tolerancia al error

**Evidencia:** las guías de conversación de Google recomiendan **confirmación explícita** (sí o no) solo antes de algo
difícil de deshacer, como borrar datos o enviar un mensaje que no se puede corregir, y **confirmación implícita** (repetir
lo entendido y seguir) para lo demás `[F29]`.

**Recomendación** *(inferencia)*
- **Nada se pierde:** lo grabado se guarda en el teléfono desde el primer segundo; salir de una pantalla no borra.
- **Deshacer en vez de preguntar:** «Borraste el audio · DESHACER» durante unos segundos, en vez de «¿Seguro?» a cada
  paso.
- **Confirmación explícita solo cuando hay mucho en juego:** accidentes e incidentes de seguridad, salidas de material,
  borrar un reporte enviado.

### A.7 Sin señal: avisar «guardado, se envía después» y que la gente lo crea

**Evidencia**

- web.dev: informar el cambio de estado lo antes posible; **encolar tareas** para enviarlas cuando mejore la conexión sin
  bloquear a la persona; decir si el problema es nuestro («la red está caída») o del usuario («estás sin conexión»)
  `[F18]`.
- Google Design: el estado sin conexión es parte normal de la experiencia; ícono **más texto** («sin internet»), lo que
  ayuda a personas con poca lectura; encolar y avisar cuando lo encolado ya está listo `[F19]`.
- NN/g: «A better way to build trust is to explicitly communicate the current system's status»; «A lack of information
  often equates to a lack of control» `[F20]`.
- UTS (técnicos de campo): «Reliable data capture and offline capabilities are critical»; la batería es un factor de
  éxito fundamental `[F16]`.
- Las guías de práctica que encontré (blogs de proveedores, no investigación) coinciden en que el estado vaya **por
  elemento** y no con un indicador de carga general, y en no mostrar «guardado» si no llegó al servidor. No las cito
  como evidencia por ser de baja calidad.

**Recomendación**
- **Tres estados con palabra e ícono, en cada reporte o registro:** «Guardado en el celular» → «Enviando…» → «Enviado a
  la oficina». Un cuarto, «No se pudo enviar · REINTENTAR», solo si de verdad falló.
- **Un contador en la casa** («2 por enviar») que abre la lista de pendientes.
- **Al recuperar la señal**, se envía solo y se avisa una vez («Se enviaron tus 2 reportes»). Nunca pedir que se repita
  algo que ya está guardado.
- **Prueba 4 (F.6):** medir si la gente entiende el estado sin ayuda.

### A.8 Primera vez: personas que estrenan smartphone o la app

**Evidencia**

- Medhi y colegas: casi nadie leía los manuales; **la mediación humana fue crítica** para lograr las tareas; el miedo a
  «dañar» el teléfono frenaba a la gente `[F1]`.
- El kit de habilidades digitales de la GSMA, para personas con poca o ninguna experiencia, ofrece sesiones de **2 a 3
  minutos** con explicación y práctica en el propio teléfono, y sesiones largas de 45–60 minutos; propone empezar por lo
  que le sirve a la persona `[F21]`.

**Recomendación** *(inferencia)*
- **La primera vez es acompañada en la obra** (residente, almacenista o quien instala): 3 minutos, haciendo **un
  reporte o una marca real** juntos. Sin tutoriales de varias pantallas.
- **Un «modo práctica»** para el primer reporte, que se marca como prueba y no llega a la oficina.
- **Pedir los permisos uno por uno, cuando se necesitan** (micrófono al primer audio; ubicación «todo el tiempo» con su
  propia explicación, ver D.2), nunca todos al abrir la app.

### A.9 Idioma: palabras simples, español de Colombia

**Evidencia**

- La guía de lenguaje claro del DNP recomienda **oraciones cortas, estructura simple, voz activa, palabras sencillas** y
  evitar palabras técnicas, siglas y extranjerismos; trae ejemplos de palabras que la gente no usa («radicación»,
  «peticionario», «contestación») `[F22]`.
- Medhi y colegas: los términos especializados no se entendían ni en el idioma local («Ver última transacción», «Cambiar
  PIN») `[F1]`.
- La política de Google Play pide que las divulgaciones de permisos se entiendan con el nivel de lectura de una persona
  de 13 años `[F55]`; Nielsen sugiere nivel de sexto grado en las páginas clave `[F6]`.

**Recomendación**
- **Palabras de obra, no de sistema:** «Enviar», «Guardado en el celular», «Mis horas», «Avisos»; nunca «sincronizar»,
  «geocerca», «telemetría», «monitoreo» ni «check-in».
- **Tú o usted:** *(inferencia)* en obra en Colombia el «usted» es frecuente en el trato laboral, pero varía por región.
  Probarlo en la prueba 5 con dos versiones; no lo encontré estudiado.
- **Cifras en formato local:** «2:30 p. m.», «1 h 45 min», «12 de diciembre».

### A.10 Íconos o texto

**Evidencia:** íconos solo para lo universal y siempre con texto visible `[F3]`; Medhi recomienda pistas gráficas y voz
para quien no lee `[F1]`; Google Design empareja ícono y texto para personas con poca lectura `[F19]`.

**Recomendación:** **ícono + palabra siempre.** Pictogramas solo donde ayudan a reconocer rápido (micrófono, cámara,
reloj) y probados con la gente (pregunta abierta: «¿qué cree que hace esto?»).

---

## B. Reporte por voz y hábito de reportar

### B.1 ¿Qué tan bien funciona la voz como forma de capturar datos en campo?

**Evidencia**

- **Velocidad:** en un experimento con mensajes cortos, dictar fue 2,93 veces más rápido que escribir en inglés (153
  frente a 52 palabras por minuto) y 2,87 veces en mandarín. La voz tuvo menos errores corregidos durante la captura
  (5,30 % frente a 11,22 %), pero dejó algo más de errores sin corregir en el texto final (1,30 % frente a 0,79 %).
  **Ojo:** fue en laboratorio, en silencio, y los autores dicen que falta estudiar condiciones reales (caminando, con
  ruido, con distracciones) `[F25]`.
- **Ruido:** en el artículo de Whisper, **todos** los modelos empeoran rápido al subir el ruido; Whisper supera a los
  otros con ruido de bar por debajo de 10 dB de relación señal–ruido, pero también se degrada `[F26]`.
- **Acentos:** un estudio de 2026 sobre los subtítulos automáticos en español de YouTube midió **22 % de error por
  palabra para Colombia** (entre 16 % de Puerto Rico y 24 % de Argentina), sin diferencia entre mujeres y hombres
  colombianos `[F27]`. Otro estudio de 2026 con siete modelos encontró brechas por dialecto **no uniformes** (por
  ejemplo, el chileno con más error que el dominicano); en lo que pude leer no aparece el colombiano `[F28]`.
- **Hueco:** no encontré estudios con cifras de error en audio real de obra (maquinaria, viento, generadores), ni por
  acentos regionales de Colombia (costeño, paisa, pastuso, santandereano).

**Qué significa** *(inferencia)*: transcribir palabra por palabra al aire libre va a tener errores frecuentes. Lo que le
importa a la oficina no es cada palabra, sino que los **cinco puntos** del reporte queden bien (qué se logró, plan,
personas, materiales, bloqueos / seguridad). La métrica correcta es «¿quedó bien cada punto?», no el error por palabra.

### B.2 Voz para contar, botones para elegir

**Evidencia**

- Con 45 campesinos de Gujarat (India), elegir opciones del menú **marcando teclas** logró más tareas completas que
  decir palabras sueltas, sobre todo en menores de 30 años y en quienes tenían menos de octavo grado; además aprendieron
  más rápido y reportaron menos dificultad `[F2]`.
- En el estudio de Medhi, quien entendía el diálogo hablado lo usaba **más rápido y con menos ayuda**, porque hablar es
  natural; quien no entendía el contexto o las palabras se quedaba atascado sin salida `[F1]`.

**Recomendación:** **la voz es para el contenido** (contar el día con sus palabras); **la navegación y las decisiones son
botones** (enviar, borrar, elegir obra, marcar). Nada de comandos de voz del tipo «enviar reporte».

### B.3 ¿Lista corta o habla libre? ¿Cuánto debe durar?

**Evidencia:** no encontré estudios que comparen directamente «guion corto a la vista» frente a «habla libre» para
reportes de trabajo, ni una duración óptima de nota de voz. El estudio de Medhi muestra que el **habla libre con una
persona del otro lado** (operador humano) fue lo más exacto, porque podía repreguntar `[F1]`.

**Recomendación** *(inferencia, confianza baja; validar en la prueba 2)*
- **Lista visible de los cinco puntos** mientras se graba, con palabras de obra; cada punto se marca a medida que la IA
  lo detecta. Guía sin obligar a un orden.
- **Clips cortos y varios:** sugerir 30–90 s por clip, permitir varios clips por reporte; no cortar a la fuerza.
  *(Razonamiento: si un clip largo falla al subir o queda mal, se pierde menos.)*
- **Repreguntar solo lo que falta**, como el operador humano: como máximo una o dos preguntas cortas («No escuché
  materiales: ¿necesitas algo para mañana?»), contestables con otro audio corto o con «Nada».

### B.4 Mostrar «Esto entendí»

**Evidencia:** confirmación **implícita** (decir lo entendido y seguir, con opción de corregir) para la mayoría de datos;
confirmación **explícita** solo para lo difícil de deshacer; avisar cuando una acción quedó hecha `[F29]`.

**Recomendación**
- Después de grabar: **«Esto entendí»** con los cinco puntos en frases cortas y un **«Corregir»** por punto (con otro
  audio corto, no escribiendo).
- **Confirmación explícita** solo para: accidentes o incidentes de seguridad, salidas de material y cantidades que
  disparen compras.
- El audio original **siempre viaja con la transcripción** para que la oficina lo escuche si algo no cuadra.

### B.5 Acentos regionales: cómo protegerse

**Recomendación** *(inferencia)*
- Antes de escoger el motor de transcripción, **grabar 50 reportes reales** de al menos tres regiones y dos ambientes
  (sitio tranquilo y junto a maquinaria), y medir dos cosas: error por palabra y **«punto bien capturado»** (los cinco
  puntos). Repetir cada vez que cambie el modelo.
- Dar al modelo **vocabulario de obra** (nombres de minigranjas, contratistas, materiales: «string», «inversor»,
  «tracker», «hincado») si el motor lo permite.

### B.6 Hábito: estructura fija, recordatorios y rachas

**Evidencia**

- **Hábito:** en el estudio de Lally y colegas (2010), la automatización llegó en promedio a los **66 días**, con
  enorme variación (de 18 días a una proyección de 254); el hábito se forma si la conducta se repite **de forma
  consistente en la misma situación** `[F30]`.
- **Rachas:** en siete experimentos con más de 4.000 personas, resaltar una racha intacta aumentó la persistencia (por
  ejemplo, 66 % frente a 58 % eligió seguir con el mismo ejercicio); **resaltar una racha rota la redujo**, sobre todo
  si la persona se culpaba; poder «reparar» la racha suavizaba el efecto. Los autores recomiendan **no resaltar rachas
  rotas** y no avisar cuando se rompen `[F31]`.
- **Juegos impuestos en el trabajo:** en un experimento con vendedores, el juego subió el ánimo de quienes lo aceptaban
  y **lo bajó en quienes no**, con una leve caída de desempeño en estos últimos; no mejoró las ventas `[F32]`.

**Qué significa** *(inferencia)*: tres reportes al día en la obra son un buen terreno para el hábito, porque tienen
disparadores naturales (llegar, mediodía, cierre). El riesgo está en convertirlo en marcador: una racha visible de
«12 seguidos» se rompe por cosas ajenas a la persona (sin señal, lluvia, sin obra) y, en un contexto de desconfianza, se
lee como control.

**Recomendación**
- **Recordatorio atado a la situación:** al llegar a la minigranja («¿Abres el reporte de inicio?») y a la hora fija del
  mediodía y del cierre, **solo si aún no se envió**. Nunca después de la jornada (ver Ley 2191 de 2022, en D.1).
- **Mostrar el progreso como cuenta del mes** («38 de 40 este mes»), sin «seguidos» y sin resaltar los días que faltan.
  Si un día no hubo obra o señal, ese día no cuenta.
- **El reconocimiento que vale es el efecto:** «Tu reporte llegó a 6 personas», «Compras respondió tu pedido de
  material». Es valor real y no compara a nadie.
- **Nada de tablas de posiciones** entre personas ni de premios por rachas.

---

## C. Confianza, transparencia y monitoreo en el trabajo

> Encuadre: según el dueño, la función **no es** seguir a las personas sino un **registro de ingreso a las
> minigranjas**. La investigación sobre «monitoreo» aplica igual, por dos razones: (1) así lo vivirá parte de la gente,
> se le llame como se le llame; (2) la literatura muestra que lo que pesa es **cómo se vive** la medida, más que lo que la
> empresa dice de ella `[F33]`.

### C.1 Qué le hace el monitoreo a la confianza, la justicia percibida y la conducta

**Evidencia**

- **Metaanálisis (Ravid y colegas, 2023), 94 muestras independientes y 23.461 personas** `[F33]`:
  - «Results provide no evidence that EPM improves worker performance.»
  - La sola presencia de monitoreo electrónico se asocia con **más estrés**, sin importar sus características.
  - **Lo más invasivo se asocia con peores actitudes y con más conductas contraproducentes** (por ejemplo, retener
    esfuerzo). Ninguna relación fue más fuerte que la de lo invasivo con la **violación de privacidad percibida**: los
    autores señalan que rastrear información personal «(e.g., location, social exchanges)» es particularmente propenso a
    violar las expectativas de privacidad. Y anotan que esto es llamativo porque el propósito explícito del monitoreo
    suele ser **disuadir** esas conductas: «highly invasive EPM may be counterproductive».
  - **Más transparencia, mejores resultados:** satisfacción, compromiso, apoyo percibido y percepciones de justicia
    procedimental más positivas cuando la organización es abierta sobre el monitoreo.
  - **El propósito comunicado no cambió casi nada:** los autores sugieren que la gente saca sus propias conclusiones
    sobre para qué es el monitoreo, aunque se le diga, y que **cómo se vive** importa más que lo que se comunica.
- **Estudio de Thiel y colegas (HBR, 2022), según la cobertura de Fortune:** en un experimento con 200 empleados, a
    quienes se les dijo que estarían bajo vigilancia electrónica **hicieron más trampa**; en una encuesta a más de 100,
    las personas monitoreadas reportaron más pausas no autorizadas, ignorar instrucciones, **dañar propiedad, llevarse
    equipos** y trabajar más lento a propósito. El mecanismo propuesto: la persona vigilada siente menos responsabilidad
    moral propia y se la traslada a quien vigila. Recomiendan involucrar a los empleados en decidir cuándo monitorear,
    darles acceso a los datos y explicar el uso `[F34][F35]`. *(No pude abrir el artículo original de HBR; cito la
    cobertura.)*
- **Encuesta de la APA (Harris Poll, 2.515 adultos empleados en EE. UU., abril de 2023), según el comunicado:** entre
  las personas monitoreadas frente a las no monitoreadas, 46 % frente a 23 % se sentía incómoda con el rastreo; 51 %
  frente a 33 % se sentía microgestionada; 39 % frente a 22 % reportó agotamiento emocional; 26 % frente a 17 % sentía que
  no la valoraban. **Son asociaciones, no causas** `[F36]`.
- **Amenaza interna (CERT, Carnegie Mellon):** su buena práctica 21 propone **incentivos positivos** (compromiso con el
  trabajo, apoyo organizacional percibido, conexión con compañeros) como base de los controles tradicionales; reportan
  que, a más apoyo organizacional percibido, menos riesgo de incidentes internos `[F41]`. *(La página no da cifras.)*

**Qué significa para Klima Onsite** *(inferencia)*: la empresa sospecha de personas del equipo, y la reacción natural es
vigilar más. La evidencia sugiere que, con la gente honesta (la mayoría), eso tiene costos ciertos (estrés, sensación de
desconfianza, quizá rotación) y beneficios dudosos; y que en algunos casos puede aumentar justo las conductas que se
quieren evitar. **No dice que no haya que controlar el robo**; dice que el control se diseñe para que la persona honesta
no lo viva como sospecha.

### C.2 Qué hace aceptable una medida de este tipo

**Evidencia**

- **Transparencia + valor (Jandl y colegas, 2023):** en un experimento de monitoreo por ubicación, a más preocupación por
  la privacidad y más riesgo percibido, menos aceptación; «the negative effect of perceived risk diminishes when both,
  transparency and the value of monitoring are high, but becomes even stronger when only transparency is high and
  perceived value is low» `[F37]`. *(Participantes: estudiantes en un montaje de laboratorio; extrapolar con cuidado.)*
- **Grupo del Artículo 29 (UE), Opinión 2/2017** — referencia comparada, no obligatoria en Colombia `[F39]`:
  - los empleados «are seldom in a position to freely give, refuse or revoke consent», por la dependencia de la relación
    laboral;
  - informar de forma efectiva qué se monitorea, **para qué y en qué circunstancias**; políticas claras y accesibles; y
    recomienda **involucrar a una muestra representativa de empleados** en crear y evaluar las reglas;
  - minimizar lo registrado **y lo que se le muestra al empleador**; los sistemas pueden diseñarse para guardar la
    posición **sin mostrársela** al empleador salvo cuando ocurra algo («break-the-glass»);
  - **«Prevention should be given much more weight than detection»**;
  - control de acceso a un cuarto sensible: registrar quién entra y sale para saber quién tuvo acceso si algo se pierde
    **es legítimo si se informó**, pero **no** se justifica usar esos mismos registros para otra cosa, como evaluar el
    desempeño;
  - ubicación de vehículos fuera del horario: es improbable que haya base legal; si hubiera necesidad, hacerlo de forma
    proporcionada, por ejemplo **no registrar** la posición fuera del horario **salvo que el vehículo salga de una zona
    amplia predefinida**.
- **OIT, Repertorio de recomendaciones prácticas sobre protección de datos personales de los trabajadores (1997)**
  `[F40]`:
  - recoger datos solo por razones directamente relacionadas con el empleo, y usarlos para el fin con el que se
    recogieron (5.1, 5.2);
  - los datos recogidos por monitoreo electrónico **no deberían ser el único factor** para evaluar a alguien (5.6), y
    ninguna decisión debería basarse **solo** en procesamiento automático (5.5);
  - **informar por adelantado** las razones, el horario, los métodos y técnicas, y los datos que se recogen (6.14.1);
  - el monitoreo **secreto** solo si lo permite la ley nacional o si hay **sospecha razonable de un delito** (6.14.2);
    el **continuo** solo si se requiere por salud y seguridad o **protección de la propiedad** (6.14.3);
  - informar y consultar a los representantes de los trabajadores **antes** de introducir monitoreo electrónico (12.2).
- **Equidad percibida:** Alder y Ambrose (2005) proponen que la justicia percibida del monitoreo depende mucho de la
  **retroalimentación** que produce: si es constructiva, de quién viene y cuánto control tiene la persona sobre ella
  `[F38]`. *(Es un modelo teórico; lo leí en su resumen.)*

**Resumen de condiciones de aceptabilidad** (síntesis de `[F33][F37][F39][F40]`):

| Condición | Qué pide la evidencia | Cómo se ve en Klima Onsite |
| --- | --- | --- |
| Transparencia | Informar por adelantado qué, para qué, cuándo y cómo | Pantalla propia antes del permiso; página «Qué registra la app» siempre a mano |
| Propósito limitado | Usar los datos solo para lo informado | Lista cerrada de usos; prohibido usarlos para evaluar desempeño |
| Valor para la persona | Sin valor, la transparencia puede empeorar la aceptación | Recordatorio de marcar, horas bien contadas, constancia propia |
| Voz y participación | Consultar a los trabajadores o sus representantes | Prueba 5 con trabajadores y contratistas; revisar la política con ellos |
| Proporcionalidad | Lo menos invasivo que logre el fin; prevenir antes que detectar | Solo en las minigranjas; sin rastros; controles en la minigranja |
| Minimización | Registrar y mostrar lo mínimo; plazo de conservación | Minigranja + entrada + salida; plazo corto; acceso restringido |
| Acceso a lo propio | Ver los datos propios | «Mis ingresos» en *Mis horas*, lo primero que se ve |

### C.3 Justicia procedimental: lo que se publica son las garantías

**Evidencia:** la OIT pide que el monitoreo no sea el único factor ni base de decisiones automáticas `[F40]`; Alder y
Ambrose ligan la justicia percibida a la retroalimentación y al control que tiene la persona `[F38]`; Thiel y colegas
recomiendan tratar a la gente con justicia para que conserve su sentido de responsabilidad `[F34]`.

**Recomendación:** publicar **cómo se trata a la persona si algo se revisa**, no las reglas de detección. Texto
propuesto (para la página «Qué registra la app»):

> «Un registro de ingreso, por sí solo, no prueba nada. Si alguna vez se revisa, lo hace una persona, con otras pruebas,
> y te escucha antes de cualquier decisión. Nunca se usa para medir tu rendimiento.»

### C.4 Decir qué se recoge frente a publicar las reglas de alerta (instrucción del dueño)

El dueño no quiere que los textos describan la lógica de detección (por ejemplo, «si alguien entra de noche, la empresa
lo sabe») para no enseñarle a un posible ladrón a dejar el celular. Hay que separar dos cosas:

| | **Esconder la recolección** | **No publicar los criterios internos de alerta** |
| --- | --- | --- |
| Qué es | Recoger datos sin que la persona sepa que se recogen, qué se recoge o para qué | Decir qué se recoge, para qué y cuándo, pero no publicar qué combinación de hora, lugar o persona dispara una revisión |
| Ley colombiana | Contra la ley: la autorización debe ser previa, expresa e informada `[F44]`; prohibido usar medios engañosos `[F48]` | Defendible en principio: la ley exige informar la finalidad y el tratamiento, no los umbrales internos `[F44][F45]` **[abogado]** |
| Tiendas | Prohibido: Play prohíbe esconder o disfrazar el rastreo `[F57]` | Play pide decir qué datos y cómo se usan «in the context of the core features» `[F55]`, no los umbrales |
| OIT / UE | Secreto solo con sospecha razonable de delito `[F40]` | La OIT pide informar «methods and techniques»; la UE, «the circumstances» `[F39][F40]`. Se cumple diciendo «el celular detecta la entrada al radio de la minigranja, a cualquier hora» |
| Práctica de seguridad | — | Común: un aviso dice «zona videovigilada», no qué cámara se mira ni a qué hora; la prevención situacional incluye no divulgar los métodos de los delitos `[F69]` *(analogía, no prueba)* |
| Lo que propone el dueño | **No** lo propone | **Sí** lo propone |

**Lo que dice la evidencia sobre el efecto en la confianza** *(evidencia + inferencia)*:
- La **transparencia sobre lo que se recoge** es lo que mejora la justicia percibida `[F33]`; el **propósito comunicado**
  pesó poco, porque la gente saca sus conclusiones `[F33]`. *(Inferencia:)* no publicar las reglas de alerta
  probablemente cuesta poco en confianza **si** la recolección está clara y la persona ve su propio registro.
- **El riesgo real** es que una regla oculta se vea, el día que se aplique, como una trampa. Por eso se publican las
  **garantías** (C.3) y se documenta internamente la regla (D.1.4).
- **El límite de la disuasión:** cualquiera que lea «registro de ingreso» entiende que el sensor es el celular. Quien
  planee un robo lo dejará en casa, se publiquen o no las reglas. Callar las reglas evita darle detalles a alguien que
  no lo había pensado; no detiene a quien sí lo pensó.

**Recomendación**
1. **Nunca esconder la recolección:** cada entrada y salida aparece en «Mis ingresos» de la propia persona, siempre,
   también las de la noche. Esa es la línea de honestidad.
2. **No publicar las reglas de alerta** en la app; sí documentarlas en el procedimiento interno.
3. **Declarar la finalidad de forma específica** sin describir la detección (redacción en D.1.4).
4. **Publicar las garantías** (C.3).

### C.5 Apps de campo que le devuelven valor al trabajador con los mismos datos

**Evidencia**

- **Horas propias:** el Departamento de Trabajo de EE. UU. ofrece una app gratuita (en inglés y español) para que
  empleados y empleadores **lleven su propio registro** de horas, pausas y horas extra, y calcula el pago `[F42]`.
  *(Ejemplo de un regulador que pone el registro de horas en manos del trabajador. No encontré estudios que midan si los
  registros visibles reducen las disputas.)*
- **Trabajo en solitario:** la autoridad británica de seguridad y salud (HSE) dice que el empleador «must monitor your
  lone workers and keep in touch with them», con contactos acordados, visitas, **dispositivos de alarma** manuales o
  automáticos y un sistema que **confirme el regreso** al terminar `[F43]`.
- **Constancia propia:** el control de acceso que registra quién estuvo y cuándo sirve para aclarar pérdidas `[F39]`;
  *(inferencia:)* el mismo registro, visible para la persona, le sirve de **constancia de que estaba trabajando** (o de
  que no estaba) cuando algo pasa.

**Recomendación: los tres valores de la misma señal** (en este orden, en la app y en la presentación a la gente):
1. **«Te recuerdo marcar»** al llegar y al salir de la minigranja (dentro del horario de la persona).
2. **«Tus horas, bien contadas»**: entradas, salidas y tiempo extra **estimado**, con quién lo aprueba (ver E).
3. **«Tu constancia»**: *Mis ingresos*, el registro propio de cuándo estuvo en cada minigranja, para reclamar horas o
   aclarar un incidente.
4. *(Para quien trabaja solo, v2)* **«¿Llegaste bien?»**: un aviso de llegada y de salida para técnicos de O&M que van
   solos a minigranjas remotas, con alerta a su líder si no confirman la salida. Es valor de seguridad real con la misma
   señal `[F43]`, pero solo si la persona lo activa.

### C.6 Patrones de diseño que transmiten respeto y no control

**Recomendación** *(inferencia sobre `[F3][F20][F33][F37][F39][F40]`)*

- **Palabras:** «registro de ingreso a las minigranjas», «tus horas», «tu constancia». Nunca «monitoreo», «rastreo»,
  «seguimiento», «vigilancia», «control» ni «geocerca».
- **Lo tuyo primero:** la primera pantalla de *Mis horas* muestra **tus** horas y **tus** ingresos; la oficina ve lo
  mismo, no más.
- **«Qué registra la app»**, una página con cuatro bloques cortos: **qué se guarda** (y qué **no**: «ni dónde estás, ni
  tus recorridos»), **para qué**, **quién lo ve y por cuánto tiempo**, y **tus derechos** (ver, corregir, pedir que se
  borre, retirar el permiso). Se llega desde la cabecera, desde *Mis horas* y desde cada pantalla de permiso.
- **Interruptores honestos:** si el permiso está negado, la app lo dice sin regañar («El registro automático está
  apagado. Puedes marcar a mano.») y explica cómo encenderlo.
- **Sin tono de amenaza ni de comparación:** nada de «la empresa sabrá», «quedará registrado si…», ni rankings.
- **Un cambio de reglas se avisa antes**, con fecha, y se pide de nuevo el permiso si cambia la finalidad.

---

## D. El registro de ingreso a las minigranjas: ley, plataformas y eficacia real

**Qué es, en una frase** (según el dueño): el celular de cada cuenta envía **solo** «entró / salió del radio de la
minigranja X a la hora T», a cualquier hora; **lejos de las minigranjas no se envía ni se guarda nada** (ni siquiera «no
está»); las alertas internas existen solo para presencia en una minigranja durante la franja de riesgo o de alguien sin
motivo para estar ahí.

### D.1 Colombia: lo que dice la ley que pude abrir

#### D.1.1 Las reglas generales que aplican

**Evidencia (textos legales)**

- **Ley 1581 de 2012** `[F44]`:
  - Art. 3: **Autorización** = «Consentimiento previo, expreso e informado del Titular»; **Responsable** = quien
    «decida sobre la base de datos y/o el Tratamiento»; **Encargado** = quien trata datos «por cuenta del Responsable».
  - Art. 4: principio de **finalidad** (legítima e informada al titular), de **libertad** (consentimiento previo,
    expreso e informado), de **transparencia** (derecho a saber, en cualquier momento, qué datos hay sobre uno) y de
    **acceso y circulación restringida**.
  - Art. 5: **datos sensibles** son los que afectan la intimidad o cuyo uso indebido puede discriminar; incluye los
    **biométricos**. Art. 6: su tratamiento está prohibido salvo excepciones (por ejemplo, autorización explícita).
  - Art. 8: derechos, entre ellos conocer, actualizar y rectificar; pedir prueba de la autorización; quejarse ante la
    SIC; acceder gratis a los propios datos. *(Revocar la autorización y pedir la supresión también figuran en ese
    artículo según conocimiento general; no lo verifiqué en la lectura de esta sesión **[abogado]**.)*
  - Art. 9: se requiere autorización previa e informada, que debe poder consultarse después.
  - Art. 12: al pedir la autorización, informar «de manera clara y expresa» el tratamiento y su finalidad, los derechos
    y los datos de contacto del responsable.
  - Art. 23: multas de hasta **2.000 salarios mínimos mensuales**, repetibles mientras siga la infracción.
- **Decreto 1377 de 2013** (compilado en el Decreto 1074 de 2015, salvo el art. 25) `[F45]`:
  - Art. 4 (hoy 2.2.2.25.2.1): recoger solo los datos **pertinentes y adecuados para la finalidad**.
  - Art. 5 (hoy 2.2.2.25.2.2): informar «**todas las finalidades específicas** del Tratamiento para las cuales se obtiene
    el consentimiento».
  - Art. 6: con datos sensibles, informar que la persona **no está obligada** a autorizar; «Ninguna actividad podrá
    condicionarse a que el Titular suministre datos personales sensibles».
  - Art. 7: la autorización puede ser escrita, oral o por conductas inequívocas; «En ningún caso el silencio podrá
    asimilarse a una conducta inequívoca».
  - Art. 11 (hoy 2.2.2.25.2.8): tratar los datos solo «durante el tiempo que sea razonable y necesario» y luego
    suprimirlos, salvo obligación legal o contractual.
  - Art. 13: política de tratamiento en lenguaje claro y sencillo, con el tratamiento y su finalidad.
  - Art. 25: el contrato entre responsable y encargado fija el alcance del tratamiento y obliga, entre otras cosas, a
    guardar confidencialidad.
- **Corte Constitucional, C-748 de 2011** (revisión de la ley): la autorización es «un consentimiento calificado»; ser
  informada implica que la persona esté «plenamente consciente de los efectos de su autorización»; le toca al
  responsable obtenerla y conservarla; cita a los empleadores frente a sus trabajadores como ejemplo de responsable
  `[F46]`. *(La sentencia es muy larga; no encontré en lo que alcancé a leer una frase de la Corte sobre qué tan precisa
  debe ser la finalidad.)*
- **SIC, Concepto 25-167843 (mayo de 2025)**, sobre software de propiedad horizontal: los datos de residentes,
  **visitantes y empleados** están sujetos a la Ley 1581; la SIC puede pedir «una explicación sobre la necesidad de
  recolectar los datos en cada caso»; «No se podrán utilizar medios engañosos o fraudulentos para recolectar»; y promueve
  la **privacidad desde el diseño y por defecto** `[F48]`. *(Los conceptos de la SIC son orientaciones, no actos
  obligatorios; el propio concepto lo aclara.)*
- **SIC, Concepto 121694 de 2013** (extracto visible): la Ley 1581 aplica a las bases de datos con la información que se
  pide a quienes **ingresan a un edificio** por seguridad, «en especial lo atinente a la obtención de autorización
  previa» `[F49]`.

**Qué significa** *(inferencia)*: no encontré una regla colombiana que prohíba registrar el ingreso a las instalaciones
propias, pero sí tres exigencias firmes: **autorización previa e informada de cada persona**, **finalidades específicas**
y **solo lo necesario**. La Ley 1581 se apoya en la autorización, con excepciones cerradas (art. 10) entre las que no
vi un «interés legítimo» general como el europeo; eso vuelve central la pregunta de si un trabajador puede autorizar
**libremente** frente a su empleador, algo que la UE duda `[F39]`, y si alguna obligación legal del empleador cubre
parte del tratamiento sin autorización. Ambas cosas debe resolverlas un abogado **[abogado]**.

#### D.1.2 Registro por celular frente a un lector de acceso en la puerta (instrucción del dueño)

**Evidencia:** el control de acceso que registra quién entra a un sitio sensible, para saber quién tuvo acceso si algo
falta, es legítimo si se informa y no se reutiliza para otra cosa (UE) `[F39]`; en Colombia, la información de quien
ingresa a un edificio está sujeta a la Ley 1581 y a la autorización previa `[F49]`; la OIT admite el monitoreo continuo
para **protección de la propiedad** `[F40]`.

| | Lector en la puerta (tarjeta, código, portero) | Registro de ingreso por celular (geocerca) |
| --- | --- | --- |
| Dato | Persona, sitio, hora de entrada / salida | Igual |
| Dónde está el sensor | En la minigranja | En el celular de la persona (a menudo personal) |
| Acto de la persona | Activo: pasa la tarjeta o se anota | Pasivo: ocurre sin hacer nada |
| Permiso del sistema | Ninguno | Ubicación «todo el tiempo»; el sistema avisa periódicamente que la app usa la ubicación |
| Qué podría saber la app | Solo lo que pasa en la puerta | Técnicamente podría pedir la ubicación en cualquier lugar; la garantía es el diseño y la palabra de la empresa |
| Fuera del horario | Solo registra si la persona va a la instalación | Igual en el dato, pero el celular evalúa la ubicación todo el día |
| Fiabilidad | Alta si se usa | Media o baja en campo sin señal (D.2.3) |
| Cómo se vive | «Control de acceso», conocido | Riesgo de leerse como «rastreo», aunque no lo sea |

**Conclusión** *(inferencia **[abogado]**)*: **en el dato**, el registro por celular se parece mucho a un registro de acceso, y es
defendible como tal **si y solo si** el diseño lo garantiza: evaluación en el teléfono, solo eventos de entrada y salida
en minigranjas de la empresa, ningún otro dato de ubicación enviado, ningún evento de «ausencia». **En la forma**
(sensor en el celular personal, pasivo, 24 horas, permiso «todo el tiempo»), es más intrusivo que un lector en la puerta,
y eso pesa en la proporcionalidad y en cómo lo vive la gente.

**Recomendación:** tratarlo y nombrarlo como **registro de ingreso** («como la planilla de la portería, pero automática»)
y ofrecer siempre la **alternativa activa**: marcar la llegada a mano en la app, o que la anote el almacenista o el
vigilante en la bitácora de la puerta (función 4). Así nadie queda obligado a dar la ubicación «todo el tiempo».

#### D.1.3 Fuera del horario laboral

**Evidencia**

- **Ley 2191 de 2022** (desconexión laboral): el derecho de los trabajadores a no tener contacto, por ningún medio,
  fuera de la jornada; exige una política interna de desconexión; exceptúa cargos de dirección, confianza y manejo y a
  quien deba tener disponibilidad permanente. **El texto no menciona rastreo ni geolocalización** `[F47]`.
- **Firma de abogados (ALL Abogados, 2026):** sostiene que «Está prohibido rastrear o monitorear al trabajador fuera de
  su jornada laboral pactada», que el consentimiento firmado «no funciona como un escudo legal absoluto», recomienda
  registros puntuales (inicio, fin, llegada a un sitio) en vez de seguimiento continuo y considera «muy cuestionable»
  imponer apps de rastreo en celulares personales `[F51]`. *(Es una opinión de una firma, no una norma ni una decisión.)*
- **UE (comparada):** es improbable que haya base para ubicar vehículos fuera del horario; si hay una necesidad real,
  registrar solo cuando se cruza una zona predefinida y mostrarlo solo cuando ocurre `[F39]`.

**Qué significa** *(inferencia **[abogado]**)*: el diseño del dueño (nada lejos de las minigranjas; solo «entró / salió» de una
instalación de la empresa) es justamente la versión proporcionada que describe la guía europea para vehículos. Aun así,
**que el registro funcione a las 2 a. m. en el celular de una persona que no está de turno** es el punto que más
probablemente discuta un abogado laboralista o la SIC.

**Recomendación**
- **De noche y fuera del turno, la app no contacta a nadie:** ningún aviso «¿Marcas entrada?» ni notificaciones.
  El evento queda en *Mis ingresos* de la persona (no se esconde) y sigue el procedimiento interno.
- **Desconexión real:** recordatorios de reporte y de marca solo dentro del horario de la persona.

#### D.1.4 Qué tan específica debe ser la finalidad (instrucción del dueño)

**Evidencia:** la ley exige finalidad legítima e **informada** `[F44]`, informar «todas las finalidades **específicas**»
`[F45]`, que la persona entienda «los efectos de su autorización» `[F46]` y prohíbe medios engañosos `[F48]`. **No
encontré** una decisión de la SIC ni de la Corte que diga si «seguridad de las instalaciones» basta o es demasiado
genérico.

**Inferencia **[abogado]**:** «seguridad de las instalaciones» **a secas** corre el riesgo de leerse como genérico, porque no dice
qué se hace con el dato. Lo que la ley pide es el **para qué** concreto, **no el cómo se detecta**. Se puede ser
específico sin describir la lógica de alerta:

| Nivel | Texto | Valoración |
| --- | --- | --- |
| Muy genérico | «Seguridad de las instalaciones.» | Riesgo de no cumplir «finalidad específica» **[abogado]** |
| **Recomendado** | «La seguridad de las minigranjas: **prevenir y aclarar pérdidas, robos o daños**.» | Dice el propósito y el uso, sin describir la detección |
| No recomendado | «Si alguien entra de noche, la empresa lo sabe.» | Describe la detección y suena a amenaza (lo retiró el dueño) |

**Texto propuesto para la pantalla previa al permiso** (corto; la política completa va aparte):

> **Registro de ingreso a las minigranjas**
>
> Klima Onsite registra cuándo tu celular **entra y sale** de las minigranjas de la empresa —en construcción y en
> operación—, **a cualquier hora**.
>
> **Solo guarda:** la minigranja, la hora de entrada y la hora de salida. **Lejos de las minigranjas no guarda ni envía
> nada:** ni dónde estás, ni tus recorridos.
>
> **Para qué:** recordarte marcar tu entrada y tu salida; que tus horas queden bien contadas; y la seguridad de las
> minigranjas: prevenir y aclarar pérdidas, robos o daños.
>
> **Lo ves tú** en *Mis horas → Mis ingresos*. Lo ven también [quién]. Se guarda [plazo].
>
> Para que funcione con la app cerrada, el celular te pedirá permitir la **ubicación «Todo el tiempo»**, aunque la app
> esté cerrada o no la estés usando. **Puedes decir que no** y seguir usando la app: marcas tu llegada a mano.
>
> [ PERMITIR ] [ AHORA NO ]

**Lo que debería añadir la autorización formal** (no la pantalla corta) **[abogado]**: que si ocurre una pérdida o un incidente, el
registro puede revisarse para aclararlo, y **entregarse a las autoridades** si la ley lo exige; las **garantías** de C.3;
el plazo de conservación; los derechos y cómo ejercerlos. *(Razón: la Corte pide que la persona entienda los efectos de
autorizar `[F46]`; una consecuencia disciplinaria o penal es un efecto.)*

**Lo que va en el procedimiento interno y no en la app:** la franja de riesgo, qué combinaciones disparan una revisión,
quién la recibe, cómo se verifica, qué pasa después. Debe estar **escrito y fechado**, porque la SIC puede pedir que se
explique la necesidad de lo que se recoge `[F48]`. **[abogado]** Evaluar compartirlo, con reserva, con representantes de los
trabajadores (OIT 12.2 `[F40]`).

#### D.1.5 Personal de contratistas

**Evidencia:** definiciones de responsable y encargado (Ley 1581, art. 3) y autorización del titular (art. 9) `[F44]`;
contrato de transmisión responsable–encargado (Decreto 1377, art. 25) `[F45]`; CST: la **subordinación** es elemento
esencial del contrato de trabajo (art. 23); quien contrata obras responde **solidariamente** por salarios y prestaciones
(art. 34); el «simple intermediario» que coordina trabajadores para otro responde con el empleador (art. 35) `[F52]`;
la UE advierte que monitorear desde el celular personal puede ser ilegal si capta la vida privada `[F39]`.

**Qué significa** *(inferencia **[abogado]**)*:
- **¿Quién es responsable?** Si la empresa recoge, por su propia app y para sus fines, el ingreso del personal del
  contratista, la empresa es **responsable** de ese tratamiento. El contratista **no puede autorizar por sus
  trabajadores**: cada persona debe dar su propia autorización.
- **Flujos de datos con el contratista** (por ejemplo, pasarle las horas de su cuadrilla para la nómina): deben estar
  previstos en la autorización y en el contrato, con su papel (responsable o encargado) definido.
- **Riesgo laboral:** que la empresa controle directamente la asistencia, las horas y la presencia del personal ajeno
  puede usarse como **indicio de subordinación**, sumado a la solidaridad del art. 34. Esto es para un laboralista.
- **Celulares personales:** el personal de contratistas casi siempre usará su propio celular; es el escenario más débil
  en proporcionalidad.

**Recomendación**
- **Para contratistas, el registro automático es voluntario de verdad** y la alternativa activa (marcar a mano o anotarse
  en la puerta) es igual de válida y sin consecuencias.
- **Cláusulas en el contrato con el contratista** **[abogado]**: informar a su personal, facilitar la autorización individual, no
  tomar represalias si alguien no autoriza, definir qué datos se comparten y para qué, seguridad, borrado al terminar la
  obra.
- **Lo que siempre puede exigirse** a cualquier persona que entra (como a un visitante): anotarse al entrar y al salir en
  la bitácora de la puerta. Eso es control de acceso clásico.

#### D.1.6 Conservación y derechos

**Recomendación** *(inferencia sobre `[F44][F45]`)*
- **Plazo corto y escrito** para los eventos de ingreso (por ejemplo, 90 días), salvo los ligados a un incidente
  abierto o a horas en disputa **[abogado]** (fijar el plazo con el abogado).
- **Acceso de la persona en la app**, sin trámite (cumple el derecho de acceso gratuito).
- **Corregir:** «¿Algo no cuadra? Avísale a tu líder» desde cada registro (ruta de rectificación).
- **Retirar el permiso** desde la propia app, con las consecuencias dichas en una línea (pasar a marcar a mano).

### D.2 Reglas de Google Play, Android, Apple y el comportamiento real del sistema

#### D.2.1 Google Play

**Evidencia**

- **Ubicación en segundo plano** `[F54]`: solo si es necesaria para la **función central** y aporta un **beneficio
  significativo al usuario** (dan como ejemplos seguridad física, sensación de seguridad, salud); el formulario de
  declaración evalúa **una sola función** a la vez; se pide un video del funcionamiento en segundo plano (idealmente de
  30 s o menos). Sobre la divulgación: debe aparecer en el uso normal de la app, no solo en la política de privacidad,
  incluir la palabra «ubicación» e indicar el uso «cuando la app está cerrada o no se está usando», y aparecer **antes**
  del permiso del sistema.
- **Divulgación destacada** `[F55]`: dentro de la app, justo antes del permiso; describir todos los tipos de datos y
  cómo se usan en el contexto de las funciones centrales; consentimiento con lenguaje claro y **dos opciones** (aceptar y
  declinar); legible para alguien de 13 años.
- **Apps de monitoreo** `[F56][F57]`: Play no permite apps que «monitor another individual» salvo las de control
  parental o las de **empresas para monitorear empleados**, que deben declarar la marca `isMonitoringTool` con el valor
  `enterprise_management`, mostrar una **notificación persistente** «at all times when the app is running», tener un
  ícono propio, no esconder ni disfrazar el rastreo y no presentarse como solución de espionaje.

**Qué significa** *(inferencia)*:
- **El riesgo de rechazo es real:** Google puede considerar que el registro de ingreso beneficia a la empresa, no al
  usuario. La función que se declara debe ser la del **trabajador**: «aviso al llegar y al salir para marcar tu
  asistencia y contar bien tus horas». El uso de seguridad debe estar también en la divulgación, porque Play exige
  describir **todos** los usos.
- **Es probable que la app caiga en «monitoreo de empleados»** y deba llevar la marca y una **notificación
  persistente** («Registro de ingreso a minigranjas activo»). Hay que verificarlo antes de publicar. *(Una notificación
  siempre visible encaja con la transparencia; el equipo debe redactarla bien desde el principio.)*

#### D.2.2 Android: el permiso «Permitir todo el tiempo»

**Evidencia** `[F59]`: desde Android 11, el diálogo del sistema **no ofrece** «Permitir todo el tiempo»: la persona
debe ir a una página de ajustes; la app debe mostrar antes una explicación con el nombre exacto de la opción y una forma
de declinar; **si declina, debe poder seguir usando la app**; el sistema muestra **notificaciones recordando** que la app
tiene acceso en segundo plano; si la persona solo da ubicación aproximada, también será aproximada en segundo plano.

**Recomendación:** un flujo de tres pasos con capturas de la pantalla real de ajustes del teléfono («toca *Permisos* →
*Ubicación* → *Permitir todo el tiempo*»), hecho **con acompañamiento** la primera vez (A.8). Esperar que una parte
importante **no lo active** y diseñar para eso.

#### D.2.3 Android: geocercas en la práctica

**Evidencia** `[F58]`:
- Límite de **100 geocercas por app** y por usuario del dispositivo; requiere `ACCESS_FINE_LOCATION` y
  `ACCESS_BACKGROUND_LOCATION`.
- **Radio mínimo recomendado: 100–150 m.** Con wifi la precisión suele ser de 20–50 m; **sin wifi (por ejemplo, en
  zonas rurales) puede ser de cientos de metros a varios kilómetros**.
- «On most devices, the geofence service uses only network location»; **sin conexión de datos confiable** dentro de la
  geocerca, las alertas **pueden no generarse**; con el **wifi apagado**, la app **podría no recibir nunca** alertas.
- **Latencia:** normalmente menos de 2 minutos; con los límites de segundo plano, 2–3 minutos en promedio; con el
  teléfono quieto mucho tiempo, hasta 6 minutos.
- Hay que **volver a registrar** las geocercas tras reiniciar el teléfono, reinstalar la app o borrar sus datos.
- Recomiendan el tipo «permanencia» (dwell) para no disparar alertas al pasar de largo.
- **Fabricantes:** DontKillMyApp califica entre los peores, por matar apps en segundo plano, a Huawei, Xiaomi, OnePlus y
  Samsung; luego Meizu, Asus, Oppo y otros; los mejores son Android puro (Pixel, Android One) y Nokia `[F61]`.
- **Precisión del GPS:** un smartphone con GPS suele tener unos **4,9 m** de precisión a cielo abierto, peor cerca de
  edificios, árboles o estructuras `[F67]`; pero, como dice Google, la geocerca suele usar la ubicación por red, no el GPS
  `[F58]`.

**Qué significa** *(inferencia)*: en una minigranja rural **sin señal**, con un teléfono Xiaomi o Samsung de gama baja,
la entrada puede registrarse tarde, mal o nunca; y cerca del borde de la geocerca habrá entradas y salidas falsas. Eso
tiene tres consecuencias de diseño:
1. **La falta de un evento nunca significa «no estuvo».**
2. **Un evento no es prueba:** es un indicio que se cruza con otras evidencias (cámara, bitácora, vigilante).
3. **El radio y la permanencia** deben calibrarse en cada minigranja con pruebas de campo antes de usar el dato para
   algo serio.

#### D.2.4 Apple (para cuando llegue iOS)

**Evidencia**
- **Máximo 20 condiciones (zonas) vigiladas a la vez por app** `[F62]`.
- «Always» permite que el sistema despierte la app para la vigilancia de zonas; Apple pide solicitarlo **solo cuando sea
  necesario** y solo se puede pedir **una vez**, después de «Al usarse» `[F63]`.
- **App Review** `[F64]`: 5.1.1(ii) pedir consentimiento y escribir textos de propósito que describan el uso de forma
  clara y completa, con forma fácil de retirar el consentimiento; 5.1.1(iv) ofrecer alternativas a quien no da el
  permiso; **5.1.2(i): la app no puede exigir activar servicios de ubicación para acceder a funciones, usar la app o
  recibir compensación**; 5.1.5: usar la ubicación solo cuando sea directamente relevante y explicar el propósito;
  2.5.4: segundo plano de ubicación solo para su fin.
- **Recordatorios del sistema:** iOS muestra periódicamente cuántas veces la app usó la ubicación en segundo plano, con
  un mapa y la opción «Cambiar a solo al usar»; no hay «no volver a preguntar» `[F65]`. Tras iOS 13, el acceso de
  terceros a la ubicación en segundo plano cayó un 68 % y las tasas de aceptación quedaron por debajo del 50 %, según
  estimaciones de terceros `[F66]`.

**Qué significa** *(inferencia)*: en iOS hay que limitarse a las 20 minigranjas más cercanas y renovar la lista según la
zona; y el sistema le recordará a la gente, con un mapa, que la app usa su ubicación. El texto de la app debe preparar
para ese recordatorio («El iPhone te recordará de vez en cuando que Klima Onsite usa tu ubicación; solo la usa para el
registro de ingreso a las minigranjas»).

### D.3 ¿Sirve para detectar robos? Límites y lo que debe ir al lado

#### D.3.1 Límites del celular como detector

**Evidencia + inferencia**
- **Se deja en casa o se apaga:** nada en el celular lo impide. *(Inferencia: un robo planeado lo hará.)*
- **Se puede falsear:** Android permite que apps entreguen ubicaciones simuladas; existe `isMock()` para detectarlas
  (desde API 31), y Google advierte que solo se rechacen cuando sea esencial `[F60]`. *(Inferencia: detecta lo burdo, no
  lo sofisticado.)*
- **Falla sin señal y en ciertos teléfonos** (D.2.3) `[F58][F61]`.
- **Puede dar falsos positivos** cerca del borde o en vías que pasan junto a la minigranja (D.2.3).

**Conclusión** *(inferencia, confianza media)*: el registro por celular sirve para **asistencia** (cuando funciona),
para **constancia** y para detectar presencias **no planeadas** o descuidadas. **No es un control antirrobo confiable**
contra alguien que planea un robo.

#### D.3.2 Lo que recomienda la práctica de seguridad para sitios remotos sin personal

**Evidencia**
- **Robo en granjas solares (Reino Unido, 2024; fuente de un proveedor de seguridad):** cerca de dos tercios de los
  delitos son robo de cable y casi uno de cada cinco, de paneles; bandas organizadas; sitios **atacados de nuevo** cuando
  se repone el cable; peor en noches largas. Recomiendan capas: **disuasión** visible, **control de acceso** y de
  vehículos, **detección de intrusos verificada visualmente**, CCTV sin puntos ciegos y auditado («Unmonitored CCTV can at
  best only help establish liability after the fact»), **marcado forense** del material y **tiempo de respuesta** corto
  `[F68]`. *(Las cifras de eficacia de sus productos son del proveedor.)*
- **Prevención situacional (POP Center):** controlar el acceso, revisar las salidas (documentos para sacar material),
  reforzar la vigilancia formal (alarmas, guardias), **marcar la propiedad**, apoyar a quien denuncia y premiar la
  vigilancia, fijar reglas y poner instrucciones visibles `[F69]`.
- **Robos en obras (EE. UU., más de 15.000 incidentes):** pérdida media de unos US$6.000 por incidente; **menos de 7 % de
  lo robado se recupera**; mencionan la vigilancia y el marcado y rastreo de equipos costosos `[F70]`.
- **UE:** «Prevention should be given much more weight than detection» `[F39]`.

**Recomendación** *(inferencia; las alarmas de inversores y SCADA no las investigué con fuentes abiertas)*: poner la
inversión antirrobo **en la minigranja**:
1. **Perímetro con detección** y cámaras con analítica nocturna (térmicas), verificadas por una central con respuesta.
2. **Alarmas técnicas** del propio sistema: pérdida de comunicación de inversores, trackers o SCADA de noche, y
   anomalías de producción al amanecer. *(Sin fuente abierta en esta sesión; validar con el equipo de O&M.)*
3. **Trazabilidad del material** (función 4 de la app): toda entrada y salida con foto de la remisión; nada sale sin
   registro; inventario de cable y paneles por obra.
4. **Control de acceso clásico:** bitácora de la puerta para todos, visitas solo con cita, llaves y candados con
   responsable, acceso nocturno con dos personas y aviso previo.
5. **Canal para avisar desconocidos o algo raro** (ya previsto: «¿Ves desconocidos?»), sin exponer a quien avisa.

#### D.3.3 Amenaza interna: disuadir sin dañar la confianza

**Evidencia:** el CERT propone combinar incentivos positivos con controles («forcing functions») `[F41]`; el
monitoreo invasivo se asocia con más conductas contraproducentes `[F33]` y, en el estudio de Thiel y colegas, con más
reglas rotas, incluido llevarse equipos `[F34]`.

**Recomendación** *(inferencia)*: los controles que **no apuntan a las personas** (perímetro, material, cámaras de la
minigranja, doble firma para sacar material) disuaden sin decirle a cada trabajador «sospecho de ti». El registro de
ingreso se presenta y se diseña como **valor y constancia**, con la seguridad como uno de sus propósitos declarados, no
como su razón de ser.

---

## E. Asistencia y horas extra como valor para el trabajador

### E.1 ¿Ver las propias horas reduce las disputas?

**Evidencia:** el Departamento de Trabajo de EE. UU. ofrece una app para que trabajadores y empleadores lleven su
propio registro de horas, pausas y horas extra `[F42]`; la UE y la OIT piden dar acceso a los propios datos `[F39][F40]`;
la transparencia se asocia con mejores percepciones de justicia `[F33]`. **No encontré estudios que midan directamente**
si los registros de horas visibles para el trabajador reducen los reclamos. La evidencia es **indirecta**.

**Inferencia:** que cada persona vea, el mismo día, su entrada, su salida y su tiempo extra estimado convierte la
asistencia de «control» en «mi cuenta». Es el valor más fuerte para quien no reporta, y el dueño lo pone como razón de la
asistencia (calcular horas extra).

### E.2 Reglas colombianas para mostrar estimados con responsabilidad

**Evidencia (Código Sustantivo del Trabajo, texto vigente con anotaciones de la Ley 2466 de 2025)** `[F52]`:

| Regla | Texto vigente (resumen fiel) |
| --- | --- |
| Trabajo diurno y nocturno (art. 160, mod. Ley 2466 de 2025) | Diurno desde las 6:00 a. m.; **nocturno de 7:00 p. m. a 6:00 a. m.** (rige seis meses después de expedida la ley) |
| Jornada máxima (art. 161, mod. Ley 2466) | **8 horas al día** y **42 horas a la semana**, distribuibles en 5 o 6 días |
| Límite de horas extra (art. 167A, mod. Ley 2466) | **Máximo 2 horas extra al día y 12 a la semana** (con excepciones sectoriales) |
| Recargos (art. 168) | **Nocturno 35 %**; **extra diurna 25 %**; **extra nocturna 75 %**; no se acumulan entre sí |
| Dominical y festivo (art. 179, mod. Ley 2466) | Recargo del 100 %, gradual: **80 % desde el 1 de julio de 2025, 90 % desde el 1 de julio de 2026**, 100 % desde el 1 de julio de 2027 |

- **Ley 2101 de 2021:** fijó las 42 horas semanales con reducción gradual: 47 h a los dos años, 46 h a los tres y dos
  horas menos cada año desde el cuarto, hasta 42 h; permite jornada diaria flexible de 4 a 9 horas dentro del promedio
  semanal `[F53]`. *(Fechas: la ley es del 15 de julio de 2021, así que las 42 h corren desde el 15 de julio de 2026.)*

**Qué significa** *(inferencia)*: las reglas cambiaron hace poco y seguirán cambiando hasta 2027 (dominicales). Además
hay casos que la app no conoce: acuerdos de jornada flexible, turnos, cargos excluidos, permisos. Por eso la app **no
debe mostrar dinero ni afirmar que algo «es» hora extra pagable**.

**Recomendación**
- **Mostrar horas, no pesos:** «Hoy: 9 h 40 min · Tiempo extra estimado: 1 h 40 min (incluye 40 min nocturnas)».
- **Siempre la palabra «estimado»** y quién decide: «Lo aprueba tu líder». Estado visible: *estimado → aprobado* (cuando
  exista la integración con nómina).
- **Las reglas en un solo lugar, con fecha de vigencia** (franja nocturna, recargos, límites), revisadas por quien lleva
  nómina **[abogado]** cada vez que cambia la ley. El 1 de julio de 2027 cambia el dominical.
- **Alertas útiles para la persona, no para castigarla:** «Llevas 11 h 30 min de extra esta semana; el máximo legal es 12
  h». Es protección para la persona y para la empresa.

### E.3 Asistencia biométrica: consentimiento, alternativas y equidad

**Evidencia**
- **Dato sensible:** los biométricos son datos sensibles (Ley 1581, art. 5) `[F44]`; con datos sensibles, informar que
  no hay obligación de autorizar y **no condicionar ninguna actividad** a darlos (Decreto 1377, art. 6) `[F45]`.
- **SIC, Resolución 52185 de 2025** (según El Tiempo, 2026), en un conjunto residencial: «ninguna persona está obligada a
  autorizar el tratamiento de sus datos biométricos»; quien no los entregue debe tener **otra forma de entrar**
  (tarjetas, códigos, personal de seguridad); se ordenó borrar los registros biométricos a quien lo pidiera `[F50]`.
  *(Es un caso de copropiedad, no laboral; la lógica es de referencia **[abogado]**.)*
- **Equidad del reconocimiento facial (NIST, 2019):** 189 algoritmos de 99 desarrolladores; en verificación uno a uno,
  los falsos positivos para rostros asiáticos y afroamericanos fueron a menudo **de 10 a 100 veces** mayores que para
  rostros caucásicos, según el algoritmo; un falso negativo en verificación uno a uno «might be merely an
  inconvenience», porque un segundo intento suele funcionar; los algoritmos más equitativos estaban entre los más
  precisos `[F71]`.

**Qué significa** *(inferencia)*: la app ya usa reconocimiento en el teléfono con consentimiento; bien. Faltan tres
cosas: (1) **una alternativa sin cara** igual de fácil y sin consecuencias; (2) **medir** si el reconocimiento falla más
con ciertas personas, luces o teléfonos (el algoritmo concreto no lo evaluó NIST, que yo sepa); (3) que una falla de
reconocimiento **nunca** cuente como ausencia ni como retraso.

**Recomendación**
- **Alternativas de marca** visibles desde el principio: código personal, o que el residente o el almacenista marque por
  la persona con una foto **sin** reconocimiento, o la bitácora de la puerta.
- **Tres intentos y salida digna:** «No te reconocí. ¿Marcas con tu código?», sin culpar a la persona.
- **Tablero interno de fallas** por obra, por hora del día (sol de frente, contraluz) y por modelo de teléfono; si una
  persona falla mucho, se le ofrece la alternativa por defecto.
- **Borrar la plantilla facial** cuando la persona lo pida o deje de trabajar con la empresa, con confirmación.

---

## F. Arquitectura de información recomendada para Klima Onsite

> Contexto: la enmienda de identidad y cuentas (`2026-12-02-identidad-cuentas-reporte.md`, R.4) ya eligió una «casa con
> tarjetas» sin barra de abajo, después de que el dueño viera ambas versiones. Esta sección no la descarta: compara las
> opciones con la evidencia, propone ajustes y fija una regla para cambiar si la prueba con gente real lo pide.

### F.1 La casa de cada persona

| Persona | Su casa (lo primero que ve) | Lo demás, a un toque |
| --- | --- | --- |
| Residente / líder con obra | **Reportar**: los cinco puntos a la vista + AUDIO grande abajo + FOTO / ENVIAR | Mis horas · Avisos · Mis datos |
| Almacenista | **ENTRA / SALE material** + LLEGARON VISITANTES | Mis horas · Avisos · Mis datos |
| Vigilante | **LLEGARON VISITANTES / HAY DESCONOCIDOS / REVISAR SALIDA** | Mis horas · Avisos · Mis datos |
| Técnico de O&M | **«Llegaste a [minigranja]: ¿abres la visita?»** (o la visita abierta) | Mis horas · Avisos · Mis datos |
| Trabajador (de la empresa o de un contratista) que solo marca | **Una sola pantalla:** MARCAR, horas de hoy, tiempo extra estimado, el último aviso y «Mis ingresos» | Nada más que navegar |
| Oficina | El tablero en la web | — |

**Inferencia que sostiene esto:** quien solo marca no necesita navegación; cada nivel o pestaña que no usa es una
oportunidad de perderse `[F1]`. Quien reporta tiene una acción dominante que debe estar fija en la zona del pulgar
`[F14]`, y dos o tres lugares de consulta.

### F.2 Tres opciones

**Opción A — Tres pestañas con texto: Reportar · Mis horas · Avisos** (la idea original del dueño, con nombres)
- A favor: siempre visibles y a un toque `[F4][F5]`; la persona siempre sabe dónde está `[F7]`; patrón conocido por
  WhatsApp `[F23]`; con tres destinos, Material muestra el texto siempre `[F9]`.
- En contra: quita 64–80 dp fijos a una pantalla que ya va justa; queda **junto a ENVIAR**, donde un toque con guantes
  saca a la persona de su reporte; da el mismo peso a cosas que no pesan igual; a quien solo marca le sobra.

**Opción B — Casa con tarjetas** (la elegida en R.4): acción principal fija abajo; arriba, tarjetas que muestran el
estado sin entrar (horas de hoy, avisos nuevos) y abren su pantalla con «volver».
- A favor: la acción principal domina; **el valor se ve sin tocar nada** (las horas en la tarjeta); nada pegado a
  ENVIAR; se adapta a cada rol.
- En contra: dentro de una pantalla, la orientación depende de la flecha o del gesto «atrás», un concepto que no todos
  dominan *(inferencia a partir de los problemas con jerarquías `[F1]`)*; las tarjetas pueden no leerse como botones; con
  la letra al 200 % habrá que desplazarse.

**Opción C — Una pantalla por rol, sin navegación** (solo una lista «Más» para lo ocasional)
- A favor: lo más simple posible `[F1][F6]`.
- En contra: para quien reporta, esconde *Mis horas* y *Avisos* detrás de «Más», justo lo que la evidencia desaconseja
  `[F5]`.

**Recomendada: C para quien solo marca (y el personal de contratistas); B para los demás, con la opción A como respaldo
medido.**
- **Regla de cambio a A:** si en la prueba 1 el primer toque acierta en menos del 80 % de las tareas, o si más de una
  de cada cinco personas pregunta «¿cómo vuelvo?» o se pierde, se pasa a tres pestañas con texto.
- **Ajustes a la casa de R.4** *(inferencia)*:
  - **Dos tarjetas, no tres:** *Mis horas* (horas, tiempo extra estimado, **Mis ingresos**) y *Avisos*. «Reportes a
    tiempo» vive en *Reportar*; «Mi cuenta» y «Qué registra la app», en **«Mis datos»**, un botón **con texto** en la
    cabecera.
  - **No usar «Mi registro» como nombre:** en Colombia «registro» también significa marcar o inscribirse, y se cruza con
    «registro de ingreso». Preferir **«Mis horas»** y **«Mis datos»**.
  - **Quitar «12 seguidos»** de la tarjeta de reportes (B.6).

### F.3 Dónde vive la transparencia del registro de ingreso

- **«Mis ingresos»**, dentro de *Mis horas*: lista simple por día («Lun 2 dic · Minigranja El Roble · entró 6:52 a. m. ·
  salió 4:10 p. m.»). Incluye **todos** los eventos, también los de fuera del turno. Es lo primero que se muestra sobre
  el tema, antes de cualquier explicación (valor primero `[F37]`).
- **«Qué registra la app»**, en *Mis datos* y enlazada desde cada pantalla de permiso y desde *Mis ingresos* (contenido en
  C.6 y D.1.4).
- **Estado del permiso** en *Mis datos*: «Registro automático: encendido / apagado», con cómo cambiarlo y qué pasa si se
  apaga, sin tono de reproche.
- **No aparece** en la casa ni en ningún aviso nocturno: no se recuerda la vigilancia a cada rato; se deja a mano.

### F.4 ¿Cuarta pestaña? No: tres áreas bastan

El dueño preguntó «¿qué otra necesitaría?». La respuesta de la evidencia *(inferencia sobre `[F1][F4][F5][F7][F9]`)*:
**ninguna**. Lo que parecía pedir una cuarta pestaña ya tiene sitio:
- **Visitantes y material** son la **acción principal** del almacenista y del vigilante, y un «＋ OTRO» para el residente;
  no una pestaña para todos.
- **Mis datos** (cuenta, permisos, qué registra la app) se usa poco: botón con texto en la cabecera.
- **La visita de O&M** es el reporte del técnico: su casa.
Una cuarta pestaña haría que, con la configuración por defecto de Material, los textos solo se vieran en la pestaña
seleccionada `[F9]`, algo que la evidencia sobre íconos desaconseja `[F3]`.

### F.5 Notificaciones: un canal, pocas y útiles

**Evidencia:** pedir el permiso de notificaciones después de que la persona vea el valor; decir de qué serán; mandar
menos y con sentido; agrupar más de cinco pendientes en una; dejar editarlas desde la app `[F24]`. Insignias solo para
lo crítico `[F7]`. Ley 2191: no contactar fuera de la jornada `[F47]`.

**Recomendación**
- **Un solo canal para el trabajador:** las notificaciones de la app más la lista de *Avisos*. No duplicar por SMS o
  WhatsApp lo mismo.
- **Solo cuatro tipos:**
  1. Recordatorio de marcar al llegar o salir (dentro del turno).
  2. Recordatorio de reporte a la hora fija, **solo si no se envió**.
  3. Aviso de la oficina marcado como importante.
  4. Respuesta a lo que la persona pidió («Tu pedido de cable está aprobado»).
- **Presupuesto** *(inferencia)*: normalmente **no más de tres por día por persona**; ninguna de noche ni en días de
  descanso.
- **Prohibidas:** «racha rota», comparaciones, recordatorios repetidos del mismo pendiente, nada que suene a «te estamos
  viendo».

### F.6 Pantallas vacías

| Pantalla | Texto propuesto |
| --- | --- |
| Avisos sin nada | «No hay avisos nuevos. Aquí llegan los mensajes de la oficina para tu obra.» |
| Mis ingresos sin eventos | «Todavía no hay ingresos. Cuando llegues a una minigranja, aquí verás la hora.» |
| Mis ingresos con permiso apagado | «El registro automático está apagado. Puedes marcar a mano. [Cómo encenderlo]» |
| Reportar, la primera vez | Un ejemplo de 30 s de un buen reporte (audio de un residente real, con permiso) y los cinco puntos |
| Sin señal | «Sin señal. Puedes grabar: se envía solo cuando vuelva la señal.» |
| Mis horas sin marcas hoy | «Hoy no has marcado. [MARCAR ENTRADA]» |

### F.7 Primera vez

1. **Entrar con Google o correo, acompañado** en la obra (A.8).
2. **Unirse a la obra** con su código; el rol lo asigna quien aprueba.
3. **Cara opcional**, con la alternativa visible desde ese mismo momento (E.3).
4. **Una acción real** (una marca o un reporte de práctica) con quien acompaña.
5. **Permisos cuando se necesitan:** micrófono al primer audio; notificaciones después del primer valor `[F24]`;
   **ubicación «todo el tiempo» como oferta de valor** tras la primera marca a mano: «¿Quieres que te recuerde marcar
   cuando llegues a la minigranja?» → pantalla de D.1.4 → ajustes del sistema (D.2.2).

### F.8 Cinco pruebas con trabajadores reales en una semana, sin construir todo

Condiciones para todas: en la obra, en el celular de la persona o en uno de gama baja parecido; **sin su jefe
presente**; tiempo pagado; consentimiento para grabar la sesión; 5–8 personas por grupo (residentes y almacenistas;
trabajadores; al menos tres de contratistas).

| # | Prueba | Cómo, sin construir todo | Tareas | Qué medir | Criterio de éxito |
| --- | --- | --- | --- | --- | --- |
| 1 | **Navegación: casa con tarjetas o tres pestañas** | Prototipo clicable en el teléfono, dos variantes, la mitad de la gente en cada una | «¿Cuánto tiempo extra llevas esta semana?»; «Lee el último aviso»; «¿A qué hora entraste ayer a la minigranja?»; «Vuelve a grabar el reporte» | Acierto del primer toque; tarea completa sin ayuda; tiempo; veces que se pierde o pregunta «¿cómo vuelvo?» | ≥ 80 % de acierto al primer toque y ≥ 90 % de tareas completas; si no, cambiar de variante (F.2) |
| 2 | **Reporte por voz, de mago de Oz** | El residente graba al mediodía con la lista de cinco puntos impresa o en el prototipo; el equipo pasa el audio por el motor real y devuelve «Esto entendí» en < 10 min | Grabar el reporte del día; corregir lo que no quedó bien | Puntos bien capturados (revisados por la oficina); error por palabra en una muestra; correcciones por reporte; tiempo de grabación; esfuerzo percibido (1–7) | ≥ 4 de 5 puntos bien en ≥ 80 % de los reportes; ≤ 1 corrección por reporte |
| 3 | **Sol, guantes y una mano** | Una pantalla de prueba con botones de 40, 48, 56 y 64 dp y textos de 14 a 22 sp con contrastes 4,5:1, 7:1 y 12:1, al mediodía, con sus guantes | Tocar objetivos en orden; leer en voz alta frases cortas | Toques fallidos por tamaño; errores de lectura por tamaño y contraste | Elegir el tamaño menor con < 2 % de fallos y el texto con ≥ 95 % de lectura correcta |
| 4 | **Sin señal: ¿se cree el estado?** | La app actual o el prototipo en modo avión | Enviar un reporte; después: «¿Ya le llegó a la oficina?»; volver a conectar | Respuesta correcta sobre el estado; reenvíos duplicados; intranquilidad (1–7); si buscan confirmar por WhatsApp | ≥ 90 % entiende el estado sin ayuda; cero duplicados |
| 5 | **Registro de ingreso: comprensión y confianza** | Las pantallas de D.1.4 y «Qué registra la app» en dos versiones de palabras («registro de ingreso» y «ubicación»; tú y usted) | Leer y decidir «Permitir» o «Ahora no» (la decisión no se guarda: es una prueba) | Cinco preguntas: qué se guarda, cuándo, qué pasa lejos de las minigranjas, quién lo ve, si se puede decir que no; confianza (1–7); decisión y por qué; palabras que alarman | ≥ 4 de 5 respuestas correctas en ≥ 80 %; anotar y cambiar toda palabra que genere alarma |

---

## G. Riesgos para la empresa si el registro de ingreso sale mal, y cómo reducirlos

| Riesgo | Por qué es real (evidencia) | Decisiones de diseño que lo reducen |
| --- | --- | --- |
| **Sanción de la SIC** | Multas de hasta 2.000 salarios mínimos mensuales, repetibles `[F44]`; autorización previa, expresa e informada con finalidades específicas `[F44][F45]`; prohibidos los medios engañosos `[F48]` | Autorización individual y guardada; finalidades específicas (D.1.4); solo los datos necesarios; plazo de conservación; política de tratamiento en lenguaje claro; procedimiento interno escrito **[abogado]** |
| **Reclamo laboral o acoso laboral** | La desconexión incumplida puede ser acoso laboral si es persistente y demostrable (Ley 2191, según el texto que resume la búsqueda) `[F47]`; opinión de firma: rastrear fuera de la jornada estaría prohibido `[F51]` | Nada lejos de las minigranjas; ningún contacto de noche ni en descanso; recordatorios solo en el turno **[abogado]** |
| **Personal de contratistas** | Autorización individual `[F44]`; indicios de subordinación y solidaridad (CST, arts. 23, 34 y 35) `[F52]`; celular personal `[F39][F51]` | Registro automático voluntario de verdad para contratistas; alternativa activa en la puerta; cláusulas con el contratista; no gestionar su personal más allá del acceso **[abogado]** |
| **Sindicato, representantes o rechazo colectivo** | La OIT pide informar y consultar a los representantes **antes** de introducir monitoreo electrónico `[F40]`; la UE, involucrar a una muestra de empleados `[F39]` | Presentar la política antes de activarla; prueba 5 con trabajadores y contratistas; ajustar según lo que digan; publicar las garantías (C.3) |
| **Rechazo en Google Play o en el App Store** | Ubicación en segundo plano solo como función central con beneficio para el usuario; una función por declaración; divulgación previa con la palabra «ubicación» `[F54][F55]`; marca de monitoreo y notificación persistente `[F56][F57]`; Apple no permite exigir la ubicación `[F64]` | Declarar el recordatorio de asistencia como función central; divulgación con todos los usos; verificar si aplica `isMonitoringTool` y diseñar la notificación persistente; app plenamente útil sin el permiso |
| **Daño reputacional** («la app que espía a los trabajadores») | La vigilancia invasiva se asocia con peor actitud y con conductas contraproducentes `[F33]`; la gente vigilada se siente menos valorada `[F36]` | Palabras de C.6; nada lejos de las minigranjas; lo tuyo primero; nunca la palabra «monitoreo» |
| **La gente niega el permiso, desinstala o deja el celular** | Aceptación de ubicación en segundo plano por debajo del 50 % tras iOS 13 (estimación de terceros) `[F66]`; recordatorios del sistema sin fin `[F65]`; recordatorios de Android `[F59]` | Valor antes del permiso (F.7); la app sirve igual sin el permiso; no castigar a quien dice que no; explicar los recordatorios del sistema antes de que aparezcan |
| **Decisiones injustas basadas en un dato falso** | Latencia, imprecisión rural y fallas sin señal `[F58]`; fabricantes que matan procesos `[F61]`; ubicaciones simuladas `[F60]` | La falta de evento no es ausencia; un evento no es prueba; revisión humana con otras evidencias y escuchando a la persona (C.3) `[F40]` |
| **Más desconfianza y más conductas contraproducentes** | Monitoreo invasivo ↔ más conductas contraproducentes `[F33]`; personas monitoreadas rompen más reglas, incluso se llevan equipos `[F34]` | Controles en la minigranja que no apuntan a personas (D.3.2); incentivos positivos `[F41]`; el registro como valor y constancia |
| **Filtración del registro** | *(Inferencia)* una base que dice quién está en qué minigranja remota y a qué hora es información valiosa para un ladrón | Acceso mínimo (dos o tres personas en la oficina), bitácora de quién consulta, plazo corto, cifrado; nada de ese dato en canales de chat |
| **Usar el dato para otra cosa** | La UE: los registros de acceso no se justifican si se usan, por ejemplo, para evaluar desempeño `[F39]`; la OIT: el monitoreo no debe ser el único factor de evaluación `[F40]` | Lista cerrada de usos por escrito; prohibido usarlo para evaluar rendimiento; cambio de finalidad = nueva autorización **[abogado]** |

---

## Tabla final: decisión de diseño → evidencia → confianza

| # | Decisión de diseño | Evidencia principal | Confianza |
| --- | --- | --- | --- |
| 1 | Máximo dos niveles; nada importante escondido en menús | `[F1][F5][F6]` | Alta |
| 2 | Tres áreas (Reportar, Mis horas, Avisos), sin cuarta pestaña; ícono + texto siempre | `[F3][F4][F7][F9]` | Alta |
| 3 | Casa con tarjetas para quien reporta, con cambio medido a tres pestañas | `[F4][F5][F7][F14]` + prueba 1 | Media (la evidencia no decide entre las dos; decide la prueba) |
| 4 | Una sola pantalla para quien solo marca, incluido el personal de contratistas | `[F1][F6]` | Media |
| 5 | Acción principal ≥ 64 dp abajo y fija; nada ≤ 48 dp; separación ≥ 8–16 dp | `[F8][F10][F11][F14][F15]` | Alta en mínimos; media en los valores elegidos |
| 6 | Texto ≥ 18 sp, contraste de texto ≥ 7:1, controles ≥ 4,5:1, modo claro por defecto | `[F8][F12][F13][F17]` | Media (falta evidencia directa de sol) |
| 7 | Estado por elemento: «Guardado en el celular» / «Enviado»; contador de pendientes | `[F18][F19][F20]` | Alta |
| 8 | Voz para el contenido, botones para navegar | `[F1][F2][F25]` | Media |
| 9 | Lista visible de cinco puntos, clips cortos, repreguntar solo lo que falta | `[F1]` + inferencia | Baja (validar en la prueba 2) |
| 10 | «Esto entendí» con confirmación explícita solo para lo crítico | `[F29]` | Media |
| 11 | Medir con audio propio por región y ruido antes de elegir motor | `[F26][F27][F28]` | Alta (en que hace falta medir) |
| 12 | Recordatorios atados a la llegada y a horas fijas; cuenta del mes, sin rachas | `[F30][F31][F32]` | Media |
| 13 | El registro de ingreso como valor primero (recordatorio, horas, constancia) | `[F33][F37][F42]` | Media |
| 14 | Nunca esconder la recolección; «Mis ingresos» con todos los eventos | `[F44][F48][F57][F40]` | Alta |
| 15 | No publicar los criterios de alerta; sí las garantías de debido proceso | `[F33][F39][F40][F69]` + inferencia **[abogado]** | Media |
| 16 | Finalidad específica: «prevenir y aclarar pérdidas, robos o daños» | `[F44][F45][F46]` **[abogado]** | Media |
| 17 | Sin contacto de noche ni en descanso; nada lejos de las minigranjas | `[F39][F47][F51]` **[abogado]** | Media |
| 18 | Registro automático voluntario para contratistas, con alternativa activa en la puerta | `[F39][F44][F51][F52]` **[abogado]** | Media |
| 19 | La falta de evento ≠ ausencia; un evento ≠ prueba; revisión humana | `[F40][F58][F60][F61]` | Alta |
| 20 | La defensa antirrobo principal en la minigranja (perímetro, cámaras, material, acceso) | `[F39][F68][F69][F70]` | Media (fuentes de proveedor y de práctica) |
| 21 | App plenamente útil si se niega «todo el tiempo» | `[F59][F64]` | Alta |
| 22 | Divulgación previa con la palabra «ubicación» y todos los usos; prever `isMonitoringTool` | `[F54][F55][F56][F57]` | Alta en la regla; media en si aplica la marca |
| 23 | Horas en tiempo, no en pesos; «estimado · lo aprueba tu líder»; reglas con fecha de vigencia | `[F52][F53]` | Alta |
| 24 | Alternativa sin cara para marcar, sin consecuencias; medir fallas del reconocimiento | `[F45][F50][F71]` | Alta |
| 25 | Primera vez acompañada, con una acción real; permisos cuando se necesitan | `[F1][F21][F24]` | Media |
| 26 | Un canal, máximo ~3 notificaciones al día, ninguna de noche | `[F24][F7][F47]` | Media |

---

## Lo que necesita abogado o abogada en Colombia

1. **Libertad de la autorización en la relación laboral:** si un trabajador puede autorizar «libremente» el registro de
   ingreso frente a su empleador, y qué pasa si la empresa lo pone como condición para entrar a las minigranjas.
2. **Finalidad específica:** si «seguridad de las instalaciones» basta o si hace falta la redacción de D.1.4 («prevenir y
   aclarar pérdidas, robos o daños»); y si basta informar la finalidad sin publicar los criterios internos de alerta.
3. **Fuera del horario:** si un registro que solo capta el ingreso a instalaciones de la empresa, activo 24 horas en el
   celular, choca con la Ley 2191 de 2022 o con la idea de no monitorear fuera de la jornada; qué debe decir la política
   de desconexión.
4. **Celulares personales:** si se puede pedir el registro en celulares personales; si la empresa debe ofrecer equipo
   propio o una alternativa; quién asume los costos (datos, batería).
5. **Contratistas:** quién es responsable y quién encargado en cada flujo; autorización individual; cláusulas del
   contrato con el contratista; si controlar la asistencia y el ingreso de su personal crea riesgo de subordinación o de
   solidaridad (CST, arts. 23, 34 y 35).
6. **Consecuencias:** cómo informar que el registro puede usarse en procesos disciplinarios o entregarse a autoridades;
   cómo debe ser el debido proceso interno; si un registro de presencia puede sustentar una sanción.
7. **Dato sensible o no:** si un registro de presencia nocturna podría considerarse dato que «afecta la intimidad»
   (definición del art. 5 de la Ley 1581) y qué cambia.
8. **Plazos de conservación** de eventos de ingreso, marcas de asistencia, audios y fotos de reportes, y plantillas
   faciales; cuándo borrar.
9. **Biometría para la asistencia:** confirmar el texto de autorización separado, la alternativa sin cara y el borrado,
   a la luz del Decreto 1377 (art. 6) y del criterio de la SIC sobre biometría (Resolución 52185 de 2025).
10. **Derechos de los titulares:** confirmar la redacción vigente del art. 8 de la Ley 1581 (revocatoria y supresión) y
    el procedimiento para consultas y reclamos.
11. **Representantes de los trabajadores:** si hay sindicato o comité, cómo y cuándo informar y consultar antes de
    activar el registro; si debe ir en el reglamento interno de trabajo.
12. **Registro Nacional de Bases de Datos y política de tratamiento:** si aplica la inscripción a esta empresa y cómo
    describir la base del registro de ingreso. *(No lo investigué en esta sesión.)*
13. **Horas extra:** validar con nómina y un laboralista las reglas de E.2 (franja nocturna desde las 7 p. m., 42 h,
    límites de 2 h diarias y 12 semanales, recargos y gradualidad del dominical) y los casos especiales (jornada
    flexible, cargos excluidos).
14. **Transferencias:** dónde se alojan los datos (por ejemplo, servidores fuera de Colombia) y qué exige eso.

---

## Fuentes

Todas abiertas y leídas en esta sesión (1 de diciembre de 2026), salvo que se indique lo contrario.

**A. Usabilidad**
- [F1] Medhi, I., Patnaik, S., Brunskill, E., Gautama, S. N. N., Thies, W. y Toyama, K. «Designing Mobile Interfaces for
  Novice and Low-Literacy Users». *ACM Transactions on Computer-Human Interaction* 18(1), 2011.
  https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ToCHI2711_Medhi.pdf
- [F2] Patel, N., Agarwal, S., Rajput, N., Nanavati, A., Dave, P. y Parikh, T. S. «A Comparative Study of Speech and
  Dialed Input Voice Interfaces in Rural India». CHI 2009. https://hci.stanford.edu/publications/2009/chi2009_patel.pdf
- [F3] Harley, A. «Icon Usability». Nielsen Norman Group, 2014. https://www.nngroup.com/articles/icon-usability/
- [F4] Budiu, R. «Basic Patterns for Mobile Navigation: A Primer». Nielsen Norman Group, 2015.
  https://www.nngroup.com/articles/mobile-navigation-patterns/
- [F5] Pernice, K. y Budiu, R. «How to Make Navigation (Even a Hamburger) Discoverable on Mobile». Nielsen Norman Group,
  2016. https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/
- [F6] Nielsen, J. «Lower-Literacy Users: Writing for a Broad Consumer Audience». Nielsen Norman Group, 2005.
  https://www.nngroup.com/articles/writing-for-lower-literacy-users/
- [F7] Apple. «Tab bars». Human Interface Guidelines (consultada en 2026).
  https://developer.apple.com/design/human-interface-guidelines/tab-bars
- [F8] Apple. «Accessibility». Human Interface Guidelines (consultada en 2026).
  https://developer.apple.com/design/human-interface-guidelines/accessibility
- [F9] Google / Material Components for Android. «Bottom navigation (Navigation bar)» (documentación del componente,
  consultada en 2026).
  https://github.com/material-components/material-components-android/blob/master/docs/components/BottomNavigation.md
- [F10] Google. «Touch target size». Ayuda de Accesibilidad de Android (consultada en 2026).
  https://support.google.com/accessibility/android/answer/7101858
- [F11] W3C. «Understanding SC 2.5.8: Target Size (Minimum)». WCAG 2.2, 2023.
  https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- [F12] W3C. «Understanding SC 1.4.3: Contrast (Minimum)». WCAG 2.2.
  https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- [F13] W3C. «Understanding SC 1.4.11: Non-text Contrast». WCAG 2.2.
  https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- [F14] Hoober, S. «How Do Users Really Hold Mobile Devices?». UXmatters, 2013.
  https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php
- [F15] Goncalves, J., Sarsenbayeva, Z., van Berkel, N., Luo, C., Hosio, S., Risanen, S., Rintamäki, H. y Kostakos, V.
  «Tapping Task Performance on Smartphones in Cold Temperature». *Interacting with Computers*, Oxford University Press,
  2016 (doi:10.1093/iwc/iww029). https://zenodo.org/record/1109625/files/article.pdf
- [F16] University of Technology Sydney (Johnston, A. y Pickrell, M.). «New guidelines for mobile application design».
  UTS News, 2016. https://www.uts.edu.au/news/2016/08/new-guidelines-mobile-application-design
- [F17] Budiu, R. «Dark Mode vs. Light Mode: Which Is Better?». Nielsen Norman Group, 2020.
  https://www.nngroup.com/articles/dark-mode/
- [F18] Kurtuldu, M. y Steiner, T. «Offline UX design guidelines». web.dev (Google), 2016.
  https://web.dev/articles/offline-ux-design-guidelines
- [F19] Google Design. «Offline design» (Simpson, R. I. y Yousefi, P.; sin año visible).
  https://design.google/library/offline-design
- [F20] Harley, A. «Visibility of System Status». Nielsen Norman Group, 2018.
  https://www.nngroup.com/articles/visibility-system-status/
- [F21] GSMA. «Mobile Internet Skills Training Toolkit (MISTT) 2020 — About the Toolkit». 2020.
  https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/wp-content/uploads/2020/10/GSMA-MISTT-2020-About-the-Toolkit.pdf
- [F22] Departamento Nacional de Planeación (DNP). «Guía de lenguaje claro para servidores públicos de Colombia». 2015
  (copia alojada por la SIC).
  https://sigi.sic.gov.co/SIGI/files/mod_documentos/anexos/221/GUIA%20DEL%20LENGUAJE%20CLARO.pdf
- [F23] Android Central. «WhatsApp redesigns few features for better aesthetic and navigation». 2024.
  https://www.androidcentral.com/apps-software/whatsapp-moves-navigation-tools-to-bottom
- [F24] Kendrick, A. «Push Notification». Nielsen Norman Group, 2018. https://www.nngroup.com/articles/push-notification/

**B. Voz y hábito**
- [F25] Ruan, S., Wobbrock, J. O., Liou, K., Ng, A. y Landay, J. «Comparing Speech and Keyboard Text Entry for Short
  Messages in Two Languages on Touchscreen Phones». arXiv 1608.07323, 2016 (versión de revista, 2017).
  https://arxiv.org/abs/1608.07323
- [F26] Radford, A., Kim, J. W., Xu, T., Brockman, G., McLeavey, C. y Sutskever, I. «Robust Speech Recognition via
  Large-Scale Weak Supervision» (Whisper). arXiv 2212.04356, 2022. https://arxiv.org/html/2212.04356v1
- [F27] Jimenez, I. D. y Kern, C. «Dialect and Gender Bias in YouTube's Spanish Captioning System». arXiv 2602.24002,
  2026. https://arxiv.org/html/2602.24002v1
- [F28] Google Research. «Dialect Bias in Speech Recognition Across 10 Spanish and French Varieties». Interspeech 2026
  (resumen). https://research.google/pubs/dialect-bias-in-speech-recognition-across-10-spanish-and-french-varieties/
- [F29] Google. «Confirmations». Conversation Design (actualizada en 2024).
  https://developers.google.com/assistant/conversation-design/confirmations
- [F30] Gardner, B. «Busting the 21 days habit formation myth» (sobre Lally et al., 2010, *European Journal of Social
  Psychology*). UCL Health Behaviour Research Centre blog, 2012.
  https://blogs.ucl.ac.uk/bsh/2012/06/29/busting-the-21-days-habit-formation-myth/
- [F31] INSEAD Knowledge. «Consumer Streaks Are Motivating: The Key Is Keeping Them Alive» (sobre Silverman, J. y
  Barasch, A., *Journal of Consumer Research*). 2022.
  https://knowledge.insead.edu/marketing/consumer-streaks-are-motivating-key-keeping-them-alive
- [F32] Knowledge at Wharton. «People Love Games. But Does Gamification Work?» (sobre Mollick, E. y Rothbard, N.,
  «Mandatory Fun»). 2016. https://knowledge.wharton.upenn.edu/article/people-love-games-but-does-gamification-work/

**C. Confianza y monitoreo**
- [F33] Ravid, D. M., White, J. C., Tomczak, D. L., Miles, A. F. y Behrend, T. S. «A meta-analysis of the effects of
  electronic performance monitoring on work outcomes». *Personnel Psychology* 76, 5–40, 2023 (doi:10.1111/peps.12514).
  Copia leída: https://www.gwern.net/doc/sociology/technology/2022-ravid.pdf
- [F34] Fortune. «Monitored employees are more likely to behave badly at work, according to Harvard Business Review»
  (sobre Thiel, C., Bonner, J., Bush, J., Welsh, D. y Garud, N., HBR, 2022). 2022.
  https://fortune.com/2022/07/04/harvard-business-review-monitored-employees-at-work-more-likely-to-behave-badly/
- [F35] ASU W. P. Carey School of Business. «Monitoring employees makes them more likely to break rules». 2022.
  https://news.wpcarey.asu.edu/20220627-monitoring-employees-makes-them-more-likely-break-rules
- [F36] American Psychological Association (vía Newswise). «Worries about artificial intelligence, surveillance at work
  may be connected to poor mental health». 2023.
  https://newswise.com/articles/worries-about-artificial-intelligence-surveillance-at-work-may-be-connected-to-poor-mental-health
- [F37] Jandl, C., Zafari, S., Taurer, F., Hartner-Tiefenthaler, M. y Schlund, S. «Location-based monitoring in
  production environments: does transparency help to increase the acceptance of monitoring?». *Production & Manufacturing
  Research* 11(1), Taylor & Francis, 2023 (doi:10.1080/21693277.2022.2160387).
  https://repositum.tuwien.at/bitstream/20.500.12708/148131/1/Jandl-2023-Production%20and%20Manufacturing%20Research-vor.pdf
- [F38] Alder, G. S. y Ambrose, M. L. «Towards Understanding Fairness Judgments Associated With Computer Performance
  Monitoring». *Human Resource Management Review* 15(1), 2005 (resumen). https://stars.library.ucf.edu/scopus2000/4571
- [F39] Article 29 Data Protection Working Party. «Opinion 2/2017 on data processing at work» (WP249). Comisión Europea,
  2017. https://ec.europa.eu/newsroom/article29/items/610169
- [F40] Organización Internacional del Trabajo. «Protection of workers' personal data. An ILO code of practice». 1997.
  https://webapps.ilo.org/public/libdoc/ilo/1997/97B09_118_engl.pdf
- [F41] Theis, M. C. y CERT Insider Threat Center. «A New Scientifically Supported Best Practice That Can Enhance Every
  Insider Threat Program». SEI, Carnegie Mellon University, 2019.
  https://www.sei.cmu.edu/blog/a-new-scientifically-supported-best-practice-that-can-enhance-every-insider-threat-program/
- [F42] U.S. Department of Labor, Wage and Hour Division. «Timesheet App» (consultada en 2026).
  https://www.dol.gov/agencies/whd/timesheet-app
- [F43] Health and Safety Executive (Reino Unido). «Protect lone workers» y «Training, supervision and monitoring».
  Actualizadas en 2025. https://www.hse.gov.uk/lone-working/employer/index.htm ;
  https://www.hse.gov.uk/lone-working/employer/training-supervision-monitoring.htm

**D. Ley colombiana**
- [F44] Congreso de Colombia. Ley 1581 de 2012 (protección de datos personales). Texto en el Régimen Legal de Bogotá.
  https://www.alcaldiabogota.gov.co/sisjur/normas/Norma1.jsp?i=49981
- [F45] Presidencia de la República. Decreto 1377 de 2013 (compilado en el Decreto 1074 de 2015). Textos en el Régimen
  Legal de Bogotá y en el normograma de la DIAN. https://www.alcaldiabogota.gov.co/sisjur/normas/Norma1.jsp?i=53646 ;
  https://normograma.dian.gov.co/dian/compilacion/docs/decreto_1377_2013.htm
- [F46] Corte Constitucional. Sentencia C-748 de 2011 (lectura parcial).
  https://www.corteconstitucional.gov.co/relatoria/2011/C-748-11.htm
- [F47] Congreso de Colombia. Ley 2191 de 2022 (desconexión laboral). Normograma de la DIAN.
  https://normograma.dian.gov.co/dian/compilacion/docs/ley_2191_2022.htm *(El dato sobre acoso laboral viene del resumen
  de la búsqueda de varias copias de la ley; en la lectura directa verifiqué el objeto, la definición, las excepciones y
  que no menciona rastreo.)*
- [F48] Superintendencia de Industria y Comercio. Concepto, radicado 25-167843, mayo de 2025.
  https://sedeelectronica.sic.gov.co/sites/default/files/publicaciones/Concepto%2025-167843.pdf
- [F49] Superintendencia de Industria y Comercio. Concepto 121694 de 2013 (extracto visible en vLex).
  https://vlex.com.co/vid/concepto-n-121694-superintendencia-1037695320
- [F50] El Tiempo. «La SIC prohíbe a las administraciones exigir datos biométricos para ingresar a conjuntos
  residenciales» (sobre la Resolución 52185 de 2025). 2026.
  https://www.eltiempo.com/justicia/servicios/la-sic-prohibe-a-las-administraciones-exigir-datos-biometricos-para-ingresar-a-conjuntos-residenciales-3575752
- [F51] Álvarez Liévano Laserna (ALL Abogados). «Implicaciones legales del uso de la geolocalización y monitoreo digital
  de los trabajadores en Colombia». 2026. https://allabogados.com/noticias/geolocalizacion-y-monitoreo-digital/
- [F52] Código Sustantivo del Trabajo, texto compilado con anotaciones (incluida la Ley 2466 de 2025). Normograma del
  MinTIC. https://normograma.mintic.gov.co/mintic/compilacion/docs/codigo_sustantivo_trabajo.htm
- [F53] Congreso de Colombia. Ley 2101 de 2021 (reducción de la jornada). Normograma del MinTIC.
  https://normograma.mintic.gov.co/mintic/compilacion/docs/ley_2101_2021.htm

**D. Plataformas**
- [F54] Google Play Console Help. «Understanding Google Play's Permissions policy: location in the background»
  (consultada en 2026). https://support.google.com/googleplay/android-developer/answer/9799150
- [F55] Google Play Console Help. «Best practices for prominent disclosure and consent» (consultada en 2026).
  https://support.google.com/googleplay/android-developer/answer/11150561
- [F56] Google Play Console Help. «Use of the isMonitoringTool flag» (consultada en 2026).
  https://support.google.com/googleplay/android-developer/answer/12955211
- [F57] Google Play Console Help. Política de stalkerware y apps de monitoreo (consultada en 2026).
  https://support.google.com/googleplay/android-developer/answer/10065487
- [F58] Android Developers. «Create and monitor geofences» (consultada en 2026).
  https://developer.android.com/develop/sensors-and-location/location/geofencing
- [F59] Android Developers. «Request background location» (consultada en 2026).
  https://developer.android.com/develop/sensors-and-location/location/permissions/background
- [F60] Android Developers. Referencia de `android.location.Location` (`isMock()`) (consultada en 2026).
  https://developer.android.com/reference/android/location/Location
- [F61] Urbandroid. «Don't kill my app!» (consultada en 2026). https://dontkillmyapp.com/
- [F62] Apple Developer. «Monitoring the user's proximity to geographic regions» (consultada en 2026).
  https://developer.apple.com/documentation/corelocation/monitoring-the-user-s-proximity-to-geographic-regions
- [F63] Apple Developer. «Requesting authorization to use location services» (consultada en 2026).
  https://developer.apple.com/documentation/corelocation/requesting-authorization-to-use-location-services
- [F64] Apple. «App Review Guidelines» (consultada en 2026). https://developer.apple.com/app-store/review/guidelines/
- [F65] Hoffman, C. «Why Your iPhone Keeps Asking You About Background Location Use». How-To Geek, 2020.
  https://www.howtogeek.com/563557/why-your-iphone-keeps-asking-you-about-background-location-use/
- [F66] MacRumors. «New Figures Suggest Apple's Location Privacy Controls in iOS 13 Are Working». 2020.
  https://www.macrumors.com/2020/01/24/apple-ios-13-location-privacy-controls-work/
- [F67] GPS.gov (archivo). «GPS Accuracy». Gobierno de EE. UU. https://archive.gps.gov/systems/gps/performance/accuracy/

**D. Seguridad de sitios remotos**
- [F68] Barnes, K. (DeterTech). «The power play disrupting organised crime against solar farms». PV Tech, 2025.
  https://www.pv-tech.org/the-power-play-disrupting-organised-crime-against-solar-farms
- [F69] Center for Problem-Oriented Policing (Clarke, R. V. y colegas). «Twenty Five Techniques of Situational
  Prevention» (cuadro). https://live-cpop.ws.asu.edu/sites/default/files/library/25%20techniques%20grid.pdf
- [F70] Shrestha, J. y Osborne, D. L. «An Exploratory Look at Thefts from Construction Sites». Associated Schools of
  Construction, 2019 (resumen). https://dc.etsu.edu/etsu-works/5471

**E. Biometría**
- [F71] NIST. «NIST Study Evaluates Effects of Race, Age, Sex on Face Recognition Software». 2019 (actualizada en 2025).
  https://www.nist.gov/news-events/news/2019/12/nist-study-evaluates-effects-race-age-sex-face-recognition-software

**Fuentes que intenté abrir y no pude (no se usan como evidencia):** la guía de la ICO británica sobre monitoreo de
trabajadores (2023) y su nota de prensa (403); el artículo original de HBR de Thiel y colegas (se usó la cobertura); el
resumen de «Mandatory Fun» en SSRN (403); la nota de UCL sobre Lally et al. (403); la página del informe de la APA (vacía;
se usó el comunicado); el sitio de Material 3 (no cargó; se usó la documentación del componente); la página de
PubMed sobre polaridad de pantalla (pidió cookies); la ficha de Springer de un estudio de 2010 sobre dispositivos de
ubicación y justicia percibida (redirección de acceso).

