# Rediseño simple de Klima Onsite

Aprobado por Eduardo el 2026-11-30 sobre la maqueta
`.superpowers/sdd/2026-11-29-reporte-por-voz/redesign/mockup.html` y las tres revisiones de esa
carpeta (`product-review.md`, `ux-audit.md`, `engineering-review.md`). Este documento manda sobre
ellas y sobre `2026-11-29-reporte-por-voz-design.md` donde se contradigan.

## Para qué

La versión por voz quedó cargada. Eduardo: «hazla minimalista, sencilla… un botón de audio en el
centro y ya… una foto y listo». La oficina necesita saber qué pasa en cada obra tres veces al día y
si el residente estaba en obra; el residente necesita reportar en segundos, con guantes y al sol.

## Metas

- Una sola pantalla para reportar: obra, AUDIO, FOTO, ENVIAR y cuatro renglones de qué contar.
- Tres reportes al día por residente: mañana, mediodía y tarde.
- Cada residente ligado a una sola obra, por configuración; cada reporte con trazabilidad.
- La oficina (ingenieros de proyectos y líderes regionales) también reporta: lunes, miércoles y
  viernes, los avances de la semana hacia las obras.
- Que ser cumplido se note: una racha y una tabla semanal sencillas.

## No metas

- App nativa. Rastrear la ubicación con la app cerrada.
- Cargar las cédulas del Excel de personal. Asistencia por nombre (queda para después).
- Editar o borrar reportes.

## Antimetas

- Que la app hable, pregunte por la ubicación o muestre algo de ubicación al residente.
- Que el GPS decida a qué obra va un reporte.
- Perder un reporte grabado, por mala señal o por un cambio de asignación.

## Decisiones de Eduardo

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

## Lo que decide quien construye

- Nombres de tablas, columnas y funciones; cómo migrar los reportes existentes (inicio → mañana,
  cierre → tarde).
- El mensaje de Discord: uno por obra y día, que se va completando con cada reporte, en este orden:
  obra, residente, hora y sello de ubicación; qué van a hacer y qué hicieron; problemas y logros;
  gente, faltas y horas extra; fotos.
- El tablero: una fila por obra con los tres momentos del día, el sello y lo que frena; primero las
  que no han reportado.
- Qué se borra del código al quitar inicio/cierre, el selector de obra y el ranking viejo. No se
  toca lo que protege un reporte sin señal (bandeja en el teléfono, guardas de doble toque, audio
  retenido).

## Primero, antes del rediseño

Los tres riesgos de producción de `engineering-review.md`: un audio que sube más de 24 horas
después se rechaza sin reintento (ventana de 15 días y «Reintentar»); quitar a un residente de una
obra rechaza lo que tenga sin enviar; `/api/projects` espera a Solarverso sin límite.

## Pendiente de datos (no frena la construcción)

- Correos de Leidi García y Breiner Choles, y de los 12 ingenieros del Excel sin cuenta.
- Regional de las obras de Bolívar, Magdalena, Meta y Boyacá.
- La obra única de los 19 residentes que hoy tienen varias: la eligen al entrar o la asigna un
  administrador.
