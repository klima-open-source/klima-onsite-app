# Sesión y acceso por cédula y PIN

Para el equipo que sigue. Qué hay, dónde vive y qué no está comprobado.

## El modelo de acceso

La **cédula es el usuario** y hay un **PIN de 4 a 8 dígitos**. Una persona del sitio o la oficina **registra** a la gente en la web y le da una
**clave temporal de un solo uso**. La persona entra la primera vez con cédula + clave y elige su PIN (`/api/auth/native/activate`); después **la cara
desbloquea cada día** y el PIN solo se pide en un teléfono nuevo o tras reinstalar (`/api/auth/native/cedula-login`). Cambiar el PIN:
`/api/auth/native/pin`. No hay aprobación ni código de obra, y el teléfono no manda CAPTCHA (solo se pasaría si el servidor lo exigiera, hoy
no). La asistencia (`src/facial/**`, congelada) nunca espera nada de esto.

**Primero la cuenta del teléfono.** Al entrar, el teléfono pide su cuenta (`POST /api/auth/native/device`; el teléfono manda `{}` porque el servidor exige `content-type: application/json`) y **con esa sesión como
Bearer** manda `activate` o `cedula-login`; estos responden `{ user, client }` **sin sesión nueva**: el servidor ata la cuenta a la persona. La
sesión del teléfono sobrevive a un intento fallido, se reutiliza en el siguiente (un PIN equivocado es exactamente una petición) y se renueva
como cualquiera; si el servidor la da por muerta (401) se pide una nueva una sola vez. Una cuenta recién creada, sin rol ni dueño, es
«inactiva» (`isIdleDevice`): el teléfono la trata como sin sesión.

## Tipos de sesión (`auth-service.ts`, `session-kind.ts`)

Una sola maquinaria de sesión (`createAuthService`): Keychain, época (`generation`), cola de escrituras, marca de salida (`SIGNED_OUT`),
renovación. Lo que cambia es el origen:

| Tipo | Se crea con | Cómo se reconoce |
| --- | --- | --- |
| `SessionKind.EMAIL` (la oficina) | `signIn(email, password)` → `/login` | el usuario trae correo |
| `SessionKind.DEVICE` (gente de campo, «cuenta del teléfono») | `enterWithCedula(...)` → `/activate` o `/cedula-login` | el usuario **no** trae correo (el tipo se deriva, no se guarda: un perfil guardado por una versión anterior se lee igual) |

`enterWithCedula` nunca reemplaza una sesión de correo (abierta, restaurándose o vencida) ni una cuenta viva. Una cuenta del teléfono que el
servidor dejó sin persona (`account: desactivada`, con `endReason`: `other_phone`, `access_restored`, `no_longer_active`; otro valor se lee
como «no se sabe») sigue con su sesión, pero la app abre «Entrar a reportar» y dice el motivo (`isEndedDevice`, `endReasonOf`); entrar de
nuevo usa **la misma sesión** y vuelve a ligar a la persona. Una renovación que contesta `account: null` conserva el estado conocido.

**Salir de la cuenta** (`signOut`) hace lo mismo que el servidor: `POST /logout` revoca **solo esa sesión** y siempre responde 204; el teléfono
borra Keychain y perfil aunque no llegue. La persona sigue ligada en el servidor a esa cuenta hasta que entre otra vez (entonces el vínculo se
mueve a la cuenta nueva).

**Llave de los datos personales.** Lo que es de la persona en el teléfono (cola de reportes, obra, casa de reportes) se guarda por **persona**
(`ownerKeyOf`: `user.personId` que manda el servidor), no por cuenta: así una cuenta nueva de la misma persona ve su cola. Lo guardado antes
por el id de cuenta se pasa una vez a la persona (`adoptOwner`); un reporte solo sale con el token de la cuenta que sostiene a esa persona
(`TokenSource.ownerOf`). Nunca bajo otra persona.

## Dónde viven las cosas

- **Tokens**: Keychain (`session-store.ts`), solo `{accessToken, refreshToken}`.
- **Perfil guardado** (no secreto): AsyncStorage (`profile-cache.ts`): usuario, `client` (incluye `account`) y, solo en cuentas del teléfono,
  **`claimantPersonaId`**: el id de persona del perfil de asistencia con cuya cédula se entró (opaco; nunca la cédula). Se escribe junto con la
  sesión, la renovación lo conserva y la salida lo borra.
- **Nunca se guardan ni se registran**: la cédula, la clave temporal y el PIN. Viven en una variable mientras se mandan; los campos se vacían
  después de cada intento; `scrubError` quita la petición de todo error. `__tests__/onsite/account/link-flow.test.tsx` vuelca AsyncStorage, el
  Keychain, `logger` y `console` tras el flujo completo y tras cada rechazo, y busca los tres.

## El candado por perfil (`claimant-lock.ts`, `src/shell/ClaimantGate.tsx`)

La casa de Klima de una cuenta del teléfono abre solo con el perfil de asistencia atado a ella. Con otro perfil como actual muestra «Esta cuenta es
de …»; si la asistencia no se puede leer, **falla cerrado**; si el perfil dueño ya no está, o la cuenta no tiene dueño conocido (se perdió el perfil
guardado y el Keychain sigue vivo: `UNBOUND`), queda cerrada para todos hasta salir y volver a entrar con cédula y PIN. La asistencia nunca se bloquea.
Salir de una cuenta del teléfono pide confirmar (`DeviceSignOutSheet.tsx`): es recuperable con cédula y PIN, pero avisa cuántos reportes siguen sin
enviar y ofrece «Enviar primero».

## La puerta de lectura de la identidad (`src/shell/attendance-identity.ts`)

**Un solo archivo fuera de `src/facial`** que lee, solo lectura, el perfil actual de la asistencia (nombre, cédula, si hay marca de hoy) por
`DatabaseService` y `SessionService` del módulo congelado. En un teléfono sin perfil no abre `zentrack.db`. Es la única excepción de
`__tests__/repo/module-boundaries.test.ts` (por archivo y solo hacia esos dos servicios); solo `RootNavigator` la importa y entrega la función a las
pantallas. Entrar exige una marca de hoy: marcar necesita la cara.

## Pantallas (`src/onsite/account/`)

- **Entrar a reportar** (`LoginView`): cédula del perfil enmascarada (editable solo si no se lee), PIN con «Mostrar», ENTRAR; enlaces a «Primera vez»,
  «Olvidé mi PIN» y «Soy de la oficina» (el correo).
- **Primera vez** (`FirstTimeView`): cédula, clave temporal, PIN dos veces, autorización con su versión, ACTIVAR.
- **Cambiar mi PIN**: hoja bajo Mi registro → Mi cuenta (`ChangePinSheet`), solo para cuentas del teléfono.
- **Estados** (`entry-failure.ts`, `texts.ts`): credenciales incorrectas (403 `invalid_credentials`; una sola frase, nunca cuál), **acceso
  bloqueado** (403 `reset_required`: pedir que lo restablezcan, sin temporizador; también en «Primera vez» y «Cambiar mi PIN»), **este teléfono
  bloqueado** (429 con `payload.retryAfterSeconds`; el acceso de la persona sigue igual), muchos teléfonos entrando / activación no disponible
  (fallos de `/device`, cada uno con su frase), servicio sin responder (503 del servidor, que no es la señal), sin señal, autorización cambiada
  (409 con `payload.requiredConsent`; si no es la versión que trae esta app, «Actualiza la app»), cuenta terminada con su motivo, sin perfil o sin
  marca de hoy. «Todavía no tienes obra asignada» (`NoProjectScreen`) cuando la persona está ligada pero sin asignación.
- **La clave temporal** son 8 números (se muestran en dos grupos de 4 y se envían sin separador).
- La autorización (`consent.ts`, versión `2026-12-03`) ya trae el correo de datos (`info@sole.tech`) y la política (`sole.tech`, que se abre en `https://sole.tech`); si algún día queda algo sin terminar (una llave, un corchete, un marcador), «Primera vez» dice «Se abre
  pronto» y no deja aceptar nada. Al publicar el texto, cambiar la versión y la expectativa de `consent.test.ts`.

## Sin comprobar

- **Supabase alojado y el servidor real**: los contratos se codificaron contra el informe del servidor (`task-cedula-clave-server-report.md`); los
  nombres de los errores (`payload.retryAfterSeconds`, `payload.reason`, el 409 con `payload.requiredConsent` —el cuerpo del login manda
  `consentVersion`—, la frase «menos fácil de adivinar») se comprobaron leyendo los manejadores del servidor en esta rama, no con el servidor en
  vivo. El informe del servidor (`task-cedula-clave-server-report.md`) vive en el repositorio de trabajo, no en este.
- **Términos de presencia:** quien entra por cédula no acepta los términos del registro de llegada; el servidor responde `sin_terminos` y el
  teléfono pausa ese registro hasta el próximo arranque en frío (sin error ni reintentos).
- **Datos por cuenta en el servidor:** los reportes y los conteos de una persona cuelgan de la cuenta, no de la persona; tras entrar en otro
  teléfono no se ven los anteriores (ver «Límites conocidos» en `docs/klima-onsite/ENTREGA.md`).
- **Un teléfono real**: teclado numérico, hojas con teclado abierto, 56 dp y 18 sp medidos, NetInfo, `readLinkIdentity` con una asistencia real,
  reinstalar con una sesión viva en el Keychain (iOS).
- «Primera vez» rechaza en el teléfono los PIN fáciles y los extremos de la cédula (`isEasyPin`); «Cambiar mi PIN» solo los PIN que todo el mundo prueba: el resto lo dice el servidor.

## Ver la galería de pantallas

Solo en compilaciones de desarrollo: en la app, mantén pulsado el logo de Inicio → Diagnóstico → «Galería de pantallas». Cada estado nuevo está ahí
con datos de prueba y el aviso «DATOS DE PRUEBA». La galería no entra al paquete de producción (se pide con `require` tras `__DEV__`).

**Cuenta de dispositivo cerrada.** Un 403 con `payload.reason: device_closed` (20 fallos en total desde esa cuenta, o una cuenta que ya
sirvió a otra persona) hace que el teléfono pida una cuenta nueva (`/device`) y repita la entrada **una sola vez**; un segundo cierre es la
respuesta del intento.

## Ronda final (revisión del teléfono)

- **«Como quién» se dice de una sola manera** (`sentAsOf(user)` en `session-kind.ts`): la llave de dueño, no el id de la cuenta. Todo
  llamador la usa (la casa, «Lo que pediste», el conteo a tiempo, la presencia, la foto del día), y `request()` y `download()` aplican la
  misma regla (`checkSentAs`, que traduce con `ownerOf`). `__tests__/repo/sent-as-guard.test.ts` falla si alguien pasa un `user.id` crudo.
- **El candado por perfil falla cerrado de verdad**: la relectura de asistencia es `AttendanceRead.READING | OK | FAILED`; mientras se relee, o si
  falló, ninguna cuenta del teléfono se abre con la respuesta anterior (`ClaimantGate`, `claimantLockOf({ read })`).
- **Una renovación sin `personId` es «sin cambios»**: la llave de dueño no salta de la persona a la cuenta; solo suelta a la persona cuando el
  servidor dice que el vínculo terminó (`account: desactivada` con su motivo).
- **Renovación de sesión**: 8 s por intento, 2 intentos con 0,5 s entre ellos (el segundo sale dentro de los 10 s de la «reuse interval» de
  Supabase), un solo vuelo compartido, un plazo vencido deja la sesión como estaba, y la negativa de un token cuya respuesta anterior se perdió se
  dice una vez como «inténtalo luego» (el servidor pudo rotarlo) antes de tomarse como el fin.
- **«Eliminar mi cuenta»** (Mi cuenta, al final, solo cuenta del teléfono): explica qué pasa, pide confirmar y manda
  `POST /api/auth/native/delete-request` (sin cuerpo; 200 `{ requestedAt }`, idempotente; 403 si la cuenta no está ligada). Solo se guarda el día,
  por persona (`delete-request-store.ts`), y desde ahí la fila se cambia por «Solicitud enviada el …»; el teléfono no la cancela, la oficina se encarga.
- **Texto de autorización**: completo desde el 3 de diciembre (el dueño dio `info@sole.tech` y `sole.tech`); el área legal aún debe leerlo entero. La compuerta que cierra «Primera vez» ante un texto con llaves sigue y se prueba con un texto de ejemplo.
  `consentMissingValues` los nombra y una corrida de salida con `KLIMA_REQUIRE_CONSENT=1` falla diciendo cuáles faltan.

## Ronda de relectura

- **Antes de cualquier compilación de release: `npm run check:release`.** Sale con error, nombrando lo que falte (`{CORREO_DATOS}`, `{URL_POLITICA}`…), si el texto de
  autorización de `consent.ts` no está completo; hoy está completo y sale en 0. **No está en `npm run verify`**.
- **El candado nunca desmonta la casa por una relectura**: la deja montada bajo una cubierta opaca (el estado, la navegación y una grabación sobreviven) y solo
  la desmonta una lectura que SALIÓ BIEN y dice que el perfil es de otra persona o ya no está. Una lectura que falla muestra «No pudimos comprobar quién usa este
  teléfono» con «Reintentar» y se reintenta sola con retroceso (2, 5, 15 y luego 30 s), sin rendirse. Volver al primer plano no relee antes de
  `ATTENDANCE_FOREGROUND_MIN_GAP_MS` (10 s) tras una lectura buena, y mientras hay una captura en curso las relecturas esperan a que termine.
- **Tres textos de red**: sin interfaz → «Sin señal»; con interfaz y la llamada no contestó → «No pudimos conectar. Puede ser la señal o el servicio»; el
  servidor contestó 5xx → «El servicio no responde». NetInfo corre sin verificación de alcance, así que «conectado» solo quiere decir que hay interfaz.
- **La renovación con la respuesta perdida es un retraso, no una recuperación**: un token realmente perdido se dice una vez «luego» y la siguiente negativa ya
  termina la sesión; es deliberado.
- La tarea de presencia en segundo plano traduce cuenta → persona con la misma regla de dueño (`backgroundTokens`).
