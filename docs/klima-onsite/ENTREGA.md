# Entrega al equipo de desarrollo de Solé — Klima Onsite

**Fecha:** 3 de diciembre de 2026 · **Rama:** `entrega` · **Repositorio:** `klima-open-source/klima-onsite-app`

Este documento es lo primero que hay que leer. Dice qué está construido, qué está probado y con qué, qué no, y por
dónde empezar. Nada de esta rama está desplegado en producción.

## Lo esencial, en un minuto

- **Qué es:** una app nativa para la gente de obra (asistencia por rostro + reportes por audio + foto del día), su servidor y la
  web de la oficina. Entra con cédula y PIN.
- **Qué tan lista está:** todas las pruebas automáticas pasan y cada pieza nueva tuvo revisión independiente con sus arreglos.
  **Nunca corrió en un teléfono real, contra un Supabase alojado, en un navegador ni en iOS.** Eso es lo que falta para producción.
- **Las revisiones las hizo un modelo, no una persona.** La identidad (cédula y PIN) necesita una revisión humana de seguridad
  antes de encenderse. Va apagada por defecto.
- **Lo que bloquea hoy a un usuario nuevo:** el texto de consentimiento tiene dos valores del área legal sin llenar; mientras
  falten, «Primera vez» está cerrada a propósito.

**La primera mañana, en este orden:**

1. Los cuatro comandos de «Cómo correrlo» y ver «verify-all: todo en verde».
2. Leer «Por dónde empezar: identidad» y `src/onsite/auth/README.md`.
3. Levantar un Supabase de pruebas, aplicar todas las migraciones y abrir «Personas» en un navegador (lista de comprobación en
   «Lo que nunca se abrió en un navegador»).
3b. **Antes de abrir el interruptor** (en pruebas y en producción): un administrador registra a una persona de prueba, o se corre el cargador: eso escribe el canario de la pimienta (`select count(*) from public.access_pepper_canary;` debe dar 1). Hasta que exista, registrar o restablecer por un residente y activar o entrar desde un teléfono responden con el error de configuración (fallan cerrados).
4. Instalar la app en un teléfono Android contra ese Supabase y recorrer: primera vez, entrar, PIN equivocado, teléfono nuevo,
   sin señal, foto del día.
5. Lo que salga de ahí, antes que cualquier pulido visual.

## En una frase

Una sola app nativa (React Native) para la gente de obra: marca asistencia con el rostro (el módulo que ya existía,
sin tocar) y envía los reportes diarios por audio. Entra con cédula y PIN. La oficina administra desde la web.

## Qué hay en la rama

| Pieza | Dónde | Estado |
| --- | --- | --- |
| Asistencia por rostro | `src/facial/**` | Sin cambios. Congelado: solo arreglos de errores |
| Reportes, casas por rol, jornada, avisos, mi registro | `src/onsite/**`, `src/shell/**`, `src/ui/**` | Construido y revisado; unido en `main` desde el 2 de diciembre |
| Aspecto visual (tokens de `@klima-ds/tokens`) | `src/ui/**` | Construido; revisión visual solo en emulador |
| Entrar con cédula y PIN (app) | `src/onsite/auth/**` (leer su `README.md`) | Construido el 2 de diciembre; una revisión independiente (0 críticos, 7 importantes, todos atendidos) |
| Entrar con cédula y PIN (servidor) | `web/supabase/migrations/20261203000000_cedula_accounts.sql`, `web/server/utils/people-repository.ts`, `web/server/api/people/**`, `web/server/api/auth/native/**` | Construido el 2 de diciembre; cinco rondas de revisión de seguridad con sus arreglos — ver «Revisión» y «Límites conocidos» |
| Página «Personas» e «Importar listado» | `web/app/features/people/**` | Construido el 2 de diciembre; una revisión independiente con sus arreglos; lógica probada, **la página no se ha abierto en un navegador** |
| Registro de llegada a la minigranja | `src/onsite/presence/**`, servidor `site_presence` | Construido y revisado. La parte con la app cerrada va apagada en release |
| Servidor de O&M, SST y almacenista, cinco puntos del audio | `web/**` | Construido y revisado |
| Foto del día (una foto al día por punto de la obra, fotograma en la web) | `src/onsite/photo-day/**`, `web/app/features/fotograma/**`, `web/server/api/photo-points/**`, `photo-frames/**`, migraciones `20261203020000`/`021000` | Construido; dos rondas de revisión, especificación aprobada. Ver «Foto del día» |

No está en la rama: la ráfaga de ubicación al llegar (rama `geo-rafaga`, con una ronda de arreglos pendiente).

## Cómo correrlo

```sh
npm ci
cp src/facial/constants/backend.example.ts src/facial/constants/backend.ts   # no va en git; sin él no pasan los tipos
(cd web && bun install)
npm run verify -- --db      # lint, tipos y pruebas de la app y del servidor, más las pruebas de acceso contra un Postgres local
npm start                   # Metro
npm run android             # compilación debug
```

- Probado el 3 de diciembre desde un clon limpio de GitHub con exactamente esos pasos: termina en «verify-all: todo en verde».
  Hacen falta Node, `bun` y un Postgres 17 local (`initdb`, `pg_ctl`, `psql` en el PATH o en `PG_BIN`). Si falta algo de lo que
  un clon no trae, `verify` lo dice con el comando para resolverlo.
- Android: hacen falta `android/keystore.properties` (valores de relleno para debug) y `src/facial/constants/backend.ts`
  copiado de `backend.example.ts`. Los modelos de rostro no están en git (ver el `README.md` de la raíz).
- La galería de desarrollo muestra cada pantalla en cada estado con datos de prueba. Solo existe en debug.
- Servidor: `web/README.md`. Las pruebas de base de datos (`web/scripts/test-db.sh`) solo necesitan un Postgres 17 local.
- iOS: **nunca se compiló** en este trabajo.

## Con qué se probó, y con qué no

- **Sí:** pruebas unitarias de la app y del servidor; pruebas de acceso (RLS) contra un Postgres local con todas las
  migraciones; emulador de Android en debug, mirando las pantallas en la galería.
- **No:** un teléfono real; el Supabase alojado; el servidor desplegado; iOS; la cámara y el rostro de verdad; el GPS; la
  compilación release.

El 3 de diciembre, sobre el commit `8d261aa`, `npm run verify -- --db` terminó en
«verify-all: todo en verde»: 2318 pruebas de la app (1 omitida), 138 archivos de pruebas de la web y el servidor (1 omitido) y
todas las comprobaciones de acceso contra el Postgres local.

**El emulador, tres pasadas** (informes fuera del repositorio; se entregan aparte): sin cierres ni errores de JavaScript, y nada de
lo que se escribe (cédula, clave, PIN) aparece en el registro del teléfono; los botones miden al menos 48 dp y tienen etiqueta;
letra a 1.3 y 360×640 dp sin recortes. Las dos últimas rondas de arreglos de la app (la cubierta que reemplaza al desmontaje en
la comprobación de quién usa el teléfono, los tres textos de red, el texto de «Eliminar mi cuenta») **no se vieron en el emulador**.
Menores que quedan a la vista: con «Mostrar» el teclado del PIN ofrece `-`, coma y punto (solo acepta números); en horizontal con
el teclado, Android abre su editor de pantalla completa; en la cámara, con «Otro encuadre», un texto toca el botón de disparo.

## Por dónde empezar: identidad

Es lo más nuevo, lo más delicado y lo menos revisado. Antes de desplegarlo necesita una revisión propia de ustedes.

**El modelo.** El teléfono crea una cuenta anónima de Supabase, sin rol. El rol sale de la tabla `people`, nunca de lo
que mande el cliente. La cédula solo existe en el servidor como huella (HMAC con una clave secreta,
`NUXT_CEDULA_PEPPER`). Un residente (a sus almacenistas) o la oficina registra a la persona y le da una clave temporal de
un solo uso; la persona entra con cédula y clave y elige un PIN de 4 a 8 números. En el día a día entra con el rostro; el
PIN solo se pide en un teléfono nuevo. Todo está detrás del interruptor `cedula_access_enabled`, apagado por defecto.

**Revisión.** Una revisión de seguridad (hecha por un modelo, no por una persona) encontró cinco problemas importantes y
ninguno crítico. **Ya están arreglados en el código de esta rama** (el commit «ronda 1» de identidad y los que le siguen),
y se leyó otras cinco veces. **Las seis lecturas las hizo un modelo, ninguna una persona: antes de encender el interruptor hace falta una revisión humana de seguridad de la identidad** (migración `20261203000000`, repositorio de personas, rutas, `src/onsite/auth/**`). Qué cerró cada ronda:

- **Ronda 1:** cinco problemas importantes (escalera de bloqueo, carreras de registro/retiro, contadores por credencial, funciones abiertas a `anon`, HMAC con pimienta).
- **Ronda 2:** un fallo importante y menores (la escalera se olvidaba tras su último paso, tope por dispositivo, contador de la persona sin olvido, hash con la huella, solo cuentas anónimas, términos v2, cargador, historial por persona).
- **Ronda 3:** tres importantes (una cuenta de teléfono reemplazada seguía leyendo, unión de cuentas sin límites ni forma de quitarla, el historial seguía a la persona también en ubicación y presencia) y menores (cargador sin la conexión en un argumento).
- **Ronda 4:** tres importantes alrededor de la cuenta de correo unida: se vuelve a comprobar (confirmada, no anónima, el mismo cargo) cada vez que cuenta, al leer y al heredar obras; retirar a la persona termina también las obras de esa cuenta de correo; quitarla termina las obras que heredó.

- **Ronda 5 (última):** tres importantes en el código de la última tanda: borrar a una persona ahora hace todo lo que hace
  retirarla (incluida su cuenta de correo unida) y quita su nombre de su ficha, sus eventos y sus asignaciones; el canario de la
  clave secreta solo lo escribe un administrador o el dueño de la base, y tiene una vía de reparación. Una sexta lectura
  la confirmó y encontró un caso más (el nombre de un residente borrado seguía en los eventos de quienes él registró), ya
  arreglado; **ese último arreglo no tuvo relectura.**

Qué se hizo en las dos primeras:

1. El bloqueo por teléfono escala (15 min, doblando hasta 24 h) y la escalera no se olvida mientras haya un bloqueo vigente.
2. Retirar o restablecer a una persona toma el mismo candado que entrar o activar, así que no quedan carreras que dejen obra
   o una clave vieja viva.
3. Contadores separados para la clave y para el PIN; el PIN se cierra tras 10 fallos contra una misma cédula (403
   `reset_required`) hasta que el residente o la oficina restablezca el acceso.
4. Las funciones `precheck_*` ya no las llama `anon`; los controles baratos responden sin gastar un bcrypt.
5. La ruta calcula un HMAC con la clave secreta del servidor antes del bcrypt, para la clave y para el PIN.

**Segunda ronda** (una segunda lectura, también hecha por un modelo, encontró un fallo importante y varios menores; **ya
están arreglados en el código y no se afirma que hayan pasado una tercera lectura**):

6. La escalera de bloqueo no se olvidaba justo después de su último paso (la limpieza usaba la hora del último fallo y no la
   del fin del bloqueo): ahora cuenta desde el FIN del bloqueo, y la prueba reproduce la geometría real del fallo.
7. Tope **por dispositivo**, sea cual sea la cédula: 6 fallos en 24 horas lo ponen en la escalera y 20 en total lo cierran para
   siempre (403 `device_closed`); se comprueba antes de cualquier `crypt` y de cualquier escritura (en `activate` y `cedula-login` después del candado de la huella de esa cédula, que se toma primero).
8. El contador de una persona conocida **no se olvida por tiempo** (solo un acierto suyo o un restablecimiento lo borra); la clave
   de 8 números tiene su propio tope (30) y activar también limpia el del PIN.
9. La base guarda `bcrypt(huella-de-cédula : huella-del-secreto)`; solo entran cuentas de dispositivo (anónimas); una cuenta que ya
   sirvió a otra persona se cierra (`device_closed`) en vez de contar un fallo; el orden de los candados de registrar y restablecer
   es el mismo y la importación toma los suyos ordenados.
10. `POST /api/auth/native/device` no crea cuentas mientras el interruptor esté apagado.

**El requisito de despliegue: el límite de inicios de sesión anónimos de Supabase (y su CAPTCHA).** La llave pública de Supabase está en la
app: cualquiera puede llamar directo al registro anónimo de GoTrue, con el interruptor apagado o encendido. **Lo único que acota
cuántas cuentas anónimas se crean es la configuración de Supabase** (límite por IP y CAPTCHA): fijarla es el requisito. La ruta
`/api/auth/native/device` no tiene límite propio (un contador en memoria no sirve en Vercel) y se niega (503) a crear cuentas con el
interruptor apagado, lo que solo cierra esa ruta. Como por ella quien llama a GoTrue es el servidor, hay **una sola cuota para todos
los teléfonos** y un tercero puede agotarla: ningún teléfono nuevo podría activarse ni entrar mientras dure. Para repartirla: **A)** una
regla de límite de tasa del WAF de Vercel sobre las rutas de entrada (20 por 10 minutos por IP, el número de `operacion.md`), o **B)**
que el teléfono cree su cuenta anónima directo contra Supabase (`signInAnonymously`): es un cambio en la app, y entonces `/device`,
el interruptor y su CAPTCHA dejan de proteger la creación de cuentas (queda solo el CAPTCHA de Supabase). Detalle en
`web/docs/operacion.md`, «Acceso por cédula y PIN: encendido», punto 3.

Contrato con el teléfono, tal como queda: el teléfono pide primero su cuenta (`/api/auth/native/device`); `activate` y
`cedula-login` exigen esa sesión y responden `{ user, client }` sin sesión nueva; un fallo de credenciales es 403
`invalid_credentials` (nunca 401), un 429 es ese teléfono bloqueado, una credencial cerrada es 403 `reset_required`, un dispositivo cerrado (20 fallos en total, o una cuenta que ya
sirvió a otra persona) es 403 `device_closed` —el teléfono descarta esa cuenta y pide una nueva, una sola vez por intento (`auth-service.ts`)—, y la clave temporal son 8 números.

**Límites conocidos** (verificados leyendo el código, no resueltos):

- **El historial sigue a la persona, no al teléfono, para lo que ella lee de lo suyo.** Sus reportes (y sus archivos), «Mi mes»
  y el conteo de reportes a tiempo, «Lo que pediste», sus visitantes y la tabla de la semana
  se leen por **todas las cuentas que alguna vez fueron suyas** (`person_accounts`, `my_accounts()`): un teléfono nuevo ve lo del
  anterior; la persona que use después ese mismo teléfono **no** (esa cuenta se cierra para ella y recibe una propia); una persona
  retirada no ve nada, ni lo que escribió (ni ninguna de sus cuentas de teléfono: solo una cuenta de correo que la oficina unió y que sigue siendo su acceso por correo conserva lo suyo). **Los eventos de presencia y la ubicación NO siguen a la persona:** son por cuenta, a propósito (adivinar un PIN no da el rastro de dónde estuvo). Lo que se **escribe** sigue a nombre de la cuenta que lo escribió (no se reescribe
  historia). **Lo que sigue siendo por cuenta:** publicar o revisar un reporte solo lo hace la cuenta que lo escribió (un reporte que
  quedó sin publicar en un teléfono viejo no se publica desde el nuevo); los avisos se envían a la cuenta que tenía la asignación en
  ese momento; los términos de presencia se aceptan por cuenta; y la tabla de la semana muestra **una fila por persona** (la del teléfono que tiene ahora); quien entra por la cuenta de correo de una persona
  unida no aparece como «yo» en esa tabla. Los reportes sin enviar que queden en el teléfono viejo no salen de
  ahí mientras su cuenta esté sin rol. Una cuenta de correo que la oficina une a una persona («Unir con cuenta de correo» en
  «Personas», o la columna de correo del listado) solo se acepta si tiene el correo **confirmado**, no es anónima y su cargo es **el mismo** que
  el de la persona (residente, SST o almacenista: nunca administrador, líder, oficina, robot ni técnico); se puede quitar («Quitar cuenta de correo»,
  sola mientras la persona no haya activado; con un motivo escrito si ya activó). Aporta sus filas a lo «mío» de la persona y sigue funcionando igual; no hereda lo
  que la persona hace desde el teléfono, y la persona sin obra propia toma las obras activas y reales de esa cuenta al activar (con la oficina como quien las asignó y su origen anotado). Al quitar la cuenta terminan las obras que la persona heredó de ella (el aviso dice cuántas); las que la oficina le dio directamente se quedan. Si el correo de esa cuenta deja de coincidir (se desconfirma o pasa a otro cargo, p. ej. administrador), se ignora al leer y al heredar y la lista de personas lo dice («la cuenta de correo unida ya no coincide»). **Retirar** a la persona termina también las obras de su cuenta de correo unida (queda en el evento) y **reintegrarla no las devuelve**: la oficina las asigna de nuevo; su rol en Supabase sigue siendo del dueño. **Restablecer** el acceso (`reset_access`) no toca la cuenta de correo: es un asunto del teléfono.
- **Términos de presencia.** Quien entra con cédula no tiene dónde aceptar los términos del registro de llegada (solo se
  aceptan en la web con correo). El servidor responde `sin_terminos` y el teléfono pausa ese registro hasta el próximo
  arranque en frío, sin error y sin reintentos. Decidir con jurídica dónde se aceptan es del dueño.
- **Lo que no se pudo arreglar sin decisión:** quien conozca una cédula puede forzar un restablecimiento gastando sus 10
  intentos; los residentes que solo tienen cédula (sin correo) no pueden usar «Personas»; la empresa es texto libre.

La app de identidad (`src/onsite/auth/**`) tuvo una revisión independiente al final (sin fugas de cédula, clave o PIN, y sin envíos a nombre de otra persona; sus siete hallazgos importantes se atendieron y esos arreglos no tuvieron relectura). **Límites conocidos que quedan en el servidor:** una credencial buena que termina en «consentimiento requerido» cuesta un `crypt` sin sumar al tope del dispositivo (CPU de alguien con una clave vigente); dos personas distintas que entran a la vez desde una cuenta libre ven un 503 en lugar de `device_closed` (la invariante se mantiene); la oficina puede enumerar qué correos existen al unir; `people_maintenance_loads` no cuenta las uniones de correo; la comprobación de «no anónima» lee `raw_app_meta_data` y no la columna `is_anonymous`.

**Lo que no se pudo comprobar sin el Supabase alojado:** que `pgcrypto` esté en el esquema `extensions`; el inicio de
sesión anónimo y sus códigos de error; el límite de creación de cuentas anónimas; renovar y cerrar una sesión anónima
real.

**Pendiente de diseño:** la transición de los residentes que hoy entran a la web con correo y contraseña. Hay una herramienta
(la oficina los une con su cuenta de correo: uno a uno en «Personas», o con la columna de correo del listado y el cargador), pero
falta decidir **cuándo** y **en qué orden** se les pasa a cédula, quién les entrega la clave, y si la web deja de ofrecerles el
correo. Los residentes que solo tienen cédula (sin correo) siguen sin poder usar «Personas»: no se resolvió.

## Foto del día

**Qué es.** Cada día se le pide a la gente de una obra (residente, SST, almacenista) **una** foto desde el mismo lugar, para que con las
semanas los cuadros armen un fotograma de la construcción. Cada obra tiene hasta 3 puntos con nombre; el residente crea el punto desde
el teléfono (nombre, pista y foto de referencia) y la oficina lo renombra o retira desde `/fotograma`. En la cámara la referencia se ve
en transparencia sobre la vista en vivo para encuadrar igual; hay «Otro encuadre» cuando no se puede. El primer cuadro del día de cada
punto se publica en el hilo de Discord de la obra. Es opcional y callada: una tarjeta pequeña al final de la casa; nunca frena un reporte
ni la asistencia.

**Dónde está.** Teléfono: `src/onsite/photo-day/**` (la cola de cuadros vive en `onsite.db` y sale con la bandeja de salida, por
**persona**, con la misma regla que los reportes). Servidor: `web/server/api/photo-points/**` y `photo-frames/**`,
`web/server/utils/photos-repository.ts`, `publish-photo-frame.ts`. Web: `web/app/features/fotograma/**` y `web/app/pages/fotograma.vue`.
Base: `20261203020000_photo_of_the_day` y `20261203021000_photo_of_the_day_storage` (después de la de cédula y la de términos; cada una sola,
en su transacción). Detalle en `web/docs/operacion.md` §11 y `web/docs/ARCHITECTURE.md`.

**Estado de revisión.** Dos rondas de revisión independiente; la especificación quedó aprobada. Límites que quedan, dichos sin adorno:
la base no puede leer bytes (quien se salte el servidor puede dejar un archivo propio sin limpiar en la carpeta de su obra; nada sale
crudo del servidor); un post a Discord que salió y cuya marca no se escribió puede repetirse pasados 5 minutos; no hay prueba de
concurrencia real contra Postgres del tope de 3 ni del primero del día; no se arregló que una tarjeta de «no se pudo enviar» reemplace la
petición del día (el descarte es de un toque) ni que la hora de captura de una foto tardía sea palabra del teléfono (igual que en los
reportes).

**Prueba de humo obligatoria tras desplegar:** subir un archivo al depósito `photo-day` con el token de un usuario y leer
`storage.objects.owner_id`: debe ser el uid de la sesión. Si viniera nulo, crear un punto y mandar un cuadro fallarían.

**Nunca se probó** en un teléfono real ni en un Supabase o Discord alojados: la cámara con la referencia en transparencia, la descarga
de la referencia con `RNFS.downloadFile` (cabecera de autorización), el orden de las políticas del depósito en Storage real, el
reproductor en un navegador.

## Inventario hablado

**Rama aparte `inventario-hablado`, no incluida en la entrega; la conexión con la plataforma de inventarios queda señalada para que
Edgar y Camilo la conecten.**

**Qué es.** El almacenista dice los movimientos del almacén («llegaron 40 paneles, salieron 12 para la mesa 3, devolvieron 2 rollos de
cable»); la app los convierte en movimientos, se los muestra en «Esto fue lo que entendí» para editar, descartar o confirmar, y los
guarda. Una tarjeta «Inventario» al final de la casa del almacenista (antes de «Foto del día») con la acción «Dictar movimientos»;
«Movimientos de hoy» y el saldo por artículo, solo de lo confirmado. El camino es el de un reporte (teléfono → bandeja de salida →
transcripción → lectura con Claude → guardado), con un esquema tipado propio: el modelo **no confirma nada** y **no inventa cantidades**
(«unos paneles» sale sin número y la persona lo escribe).

**La plataforma de inventarios no está conectada.** Todo funciona dentro de esta app y su base; el paso a la plataforma externa es **una
sola costura** con instrucciones para Edgar y Camilo: `web/server/utils/inventory-connector.ts` (bloque de comentarios en español, un
`NotConfiguredConnector` que marca `no_configurado`, y un esqueleto `PlatformConnector` con marcas `TODO(edgar-camilo)`) y
[`web/docs/inventario-conector.md`](../../web/docs/inventario-conector.md). La oficina ve lo que espera en `/inventario`.

**Dónde está.** Teléfono: `src/onsite/inventory/**`. Servidor: `web/server/api/inventory/**`, `web/server/utils/inventory-*.ts`. Web:
`web/app/features/inventory/**` y `web/app/pages/inventario.vue`. Detalle en `web/docs/ARCHITECTURE.md`.

**Base de datos: requisitos y orden.** `20261203040000_inventory` va **sola**, en su propia transacción, y **después** de: la de cédula
(`20261203000000_cedula_accounts`: `my_accounts()` y el rol de la persona), la de términos (`20261203010000_terms_v2`), la de foto del día
(`20261203020000_photo_of_the_day`: `is_assigned_to_project`) y `report_clock()` (`20261129020000_hardening`). **No depende** de la rama de
cronograma (`cronograma-avance`, que usa `20261203030000`) y puede aplicarse antes o después de ella; el sello `040000` existe para que no
choquen. No está en `apply-december.sh`. **Qué guarda:** la transcripción de lo dictado vive solo hasta que se lee (se borra en la misma
transacción que guarda las propuestas, y hasta entonces solo la ven quien dictó y un admin); el audio nunca se guarda.
**Prueba de humo tras aplicarla:** con el token de un almacenista, `update inventory_movements set external_sync_state = 'enviado'` debe
dar «permission denied» (nadie escribe el estado del envío salvo el robot y un admin).
**Antes de dar el inventario a Edgar y Camilo:** el robot de recordatorios debe poder iniciar sesión (ya lo usa todo lo programado).

**Nunca se probó** con audio real de obra (ruido, nombres de materiales), en un teléfono real, ni contra Groq, Claude o Supabase alojados;
y la plataforma externa no existe todavía.

## Base de datos y despliegue

- Producción tiene las migraciones hasta `20261201000000_site_groups` (comprobado el 2 de diciembre, 8:11 p. m.).
- `web/docs/operacion.md`, sección «Despliegue de diciembre de 2026», es el único instructivo. `web/scripts/apply-december.sh`
  aplica sus 14 migraciones una por una; está ensayado contra una copia local, no contra producción. Al escribir esto no se había corrido contra producción.
- `20261203000000_cedula_accounts` y `20261203010000_terms_v2` **no** hacen parte de ese despliegue. Van después de la revisión de identidad.
- Tras ellas, y cada una sola: `20261203020000_photo_of_the_day` y `20261203021000_photo_of_the_day_storage` (foto del día; usan `my_accounts()`).
- `20261130130000_drop_legacy` no se aplica todavía.
- Nunca `service_role`. Nunca `supabase db push` ni `apply_migration` (no ponen el tiempo de espera de candados).

## Decisiones tomadas que conviene conocer

- El flujo y el orden de las pantallas los aprobó el dueño: casa con tarjetas, la acción principal arriba, sin barra
  inferior. Lo que se puede pulir es el aspecto, no el flujo.
- Los datos biométricos nunca salen del teléfono. El servidor nunca recibe coordenadas de una persona: solo el hecho de
  la llegada o la salida.
- Los textos visibles no hablan de vigilancia, alertas ni de qué dispara una revisión; una prueba (`__tests__/repo/forbidden-words.test.ts`) lo vigila, con una lista corta de excepciones justificadas.
- Trabajador de obra, conductor y vigilante no reportan: solo asistencia.

## Lo que falta, en orden sugerido

1. Revisar identidad (migración `20261203…`, repositorio de personas, rutas, `src/onsite/auth/**`).
2. Probar en un teléfono Android real contra un Supabase de pruebas: primera vez, entrar, PIN equivocado, bloqueo,
   teléfono nuevo, sin señal.
3. Texto de consentimiento de datos (`account_consent_versions`) del área legal. Mientras no esté publicado, «Primera vez»
   muestra «Se abre pronto». (Los términos de O&M versión 2 son otra cosa: ya no traen valores pendientes.)
4. Fuente Montserrat (no está empaquetada) y comparar contra el Figma «app Solé», al que este trabajo no tuvo acceso.
   `@klima-ds/icons-react` es SVG para web; no sirve en React Native tal cual.
5. Compilar iOS por primera vez.
6. Decidir la transición de los residentes actuales a cédula.
7. Terminar o descartar `geo-rafaga`.

## Lo que el dueño todavía debe decidir o hacer

- Activar el inicio de sesión anónimo en Supabase y fijar su límite; crear y custodiar `NUXT_CEDULA_PEPPER`; y antes de encender el interruptor, **decidir cómo se limitan las ráfagas de `/device`**: regla de límite de tasa en el WAF de Vercel (A) o que el teléfono cree su cuenta anónima directo contra Supabase (B) — ver «`/device` y las ráfagas» arriba.
- **El área legal debe confirmar la versión 2 del texto de O&M (`2026-12-03`, `web/app/features/terms/text.ts`) antes de encender O&M — y `20261203010000_terms_v2` NO se aplica hasta que lo confirme:** esa migración publica una fila que vuelve inmutable un texto que jurídica todavía no ha confirmado (si cambia una palabra después, hay que hacer una versión 3). Fuera de eso la migración es independiente del resto (solo inserta una fila en `terms_versions`, y no hace nada si la tabla no existe). El texto no trae NIT, correo de datos ni dirección de la política: si los quiere, es una versión 3 con su propia migración.
- **El área legal debe confirmar que conservar el nombre en los reportes ya enviados es correcto frente a una solicitud de eliminación.** «Borrar a esta persona» quita su nombre de su ficha, de sus eventos y de las asignaciones de su teléfono, pero conserva el de los reportes y las fotos ya enviados (es el registro de quién hizo el trabajo) y no toca lo ya publicado en Discord; el detalle exacto está en `web/docs/operacion.md`. El plazo de respuesta a una solicitud también lo define el área legal.
- **Cuántos números debe tener el PIN para entrar en un teléfono nuevo (decisión del dueño).** Hoy son 4 a 8 y quien lo adivina recibe el rol y la historia de la persona (reportes, visitantes, mes). La cuenta de la revisión: 10 intentos por persona en total, sin olvido por tiempo; para un PIN de 4 números elegido por una persona (los fáciles ya se rechazan) la probabilidad de acierto es del orden de **1 a 3 %** por persona, y rociando una nómina de 300 cédulas se esperan de 3 a 9 cuentas tomadas (cada una cuesta una cuenta anónima). Opciones: exigir **6 números** al menos para entrar en un teléfono nuevo, o poner **una espera o un aviso** (a la persona y a la oficina) antes de que la cuenta nueva reciba la historia. Mientras no se decida, queda como está.
- Agregar al listado de personal el código de obra de cada persona, y decidir si los ingenieros de proyectos reportan.
- Confirmar el festivo del 9 de julio en el conteo de reportes a tiempo y los 15 días de gracia de `can_report_in`.
- Las condiciones previas de los cinco puntos del audio (instructivo, paso 1.1).
- Dónde acepta los términos del registro de llegada quien entra solo con cédula (jurídica), y la transición de los residentes a cédula (ver «Pendiente de diseño»).

## Lo que nunca se abrió en un navegador

**«Personas», «Importar listado» y el reproductor del fotograma nunca se han abierto en un navegador.** Todo lo de ellos está probado en lógica (composables, servicios, rutas y base), no en pantalla. La primera sesión en un navegador debe comprobar:

- **Pegar desde Excel y desde Google Sheets** en «Importar listado»: que llegue con tabuladores, que las celdas con comillas o saltos de línea no corran las columnas y que una cédula con formato de número (`1.065.834.187` o con decimales) se lea como se espera (con decimales debe salir «cédula no válida»).
- **Más de 300 filas:** que la importación parta en llamadas de 300, que el resumen cuente todas y que repetir no duplique.
- **360 px de ancho:** la lista de personas, sus filtros y botones, los diálogos y la vista previa de la importación.
- **El cuadro de la clave temporal:** que un clic fuera o Esc **no** lo cierre (solo «Ya la entregué»), que copiar funcione en el teléfono y que la clave no quede en ningún lado.
- **El reproductor con una imagen que falta:** que salte el cuadro, lo marque en la barra, siga reproduciendo y, en pausa, diga «No se pudo cargar esta foto» con «Reintentar»; y que «Publicar de nuevo» no devuelva al primer día.
- Tampoco se verificó con lector de pantalla (foco en los diálogos, avisos de error de los campos).

**Claves al día:** quien registra o restablece puede entregar 100 claves temporales al día (la pantalla avisa desde 80); entregar un listado grande exige varios días o varias personas, y cada clave vence a los 7 días.

**Eliminar la cuenta (Foto del día incluida):** la persona la pide desde la app (`POST /api/auth/native/delete-request`); la oficina la ve en «Personas» y borra su ficha (hace todo lo que hace retirar, incluida su cuenta de correo unida, y luego borra; una persona nueva con la misma cédula no hereda nada). El plazo de respuesta lo define el área legal. Qué se borra y qué se conserva está en `web/docs/operacion.md`.

**Cuadros de «Foto del día» en cola de un teléfono reemplazado:** si la persona entró en otro teléfono, el teléfono viejo ya no es suyo y el servidor rechaza sus cuadros pendientes (no los lee ni los escribe); el teléfono los marca como rechazados con un texto que habla de la obra, y solo se pueden descartar. Si la persona vuelve a entrar en ese mismo teléfono, sus cuadros pendientes pasan a su cuenta nueva y salen. Un cuadro que sí se guardó pero cuya respuesta se perdió se reconoce como «ya guardado» solo desde la cuenta que ella tiene hoy.

## Dónde está cada cosa

- Diseño y decisiones: `docs/klima-onsite/` (el plan con su «Estado al 2 de diciembre», el acceso por cédula, la
  investigación de usabilidad).
- Arquitectura del servidor: `web/docs/ARCHITECTURE.md`. Operación: `web/docs/operacion.md`.
- Antes de compilar una versión para tiendas: `npm run check:release` (falla nombrando los dos valores del texto de
  consentimiento que debe dar el área legal).
