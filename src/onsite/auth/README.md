# Sesión y acceso por cédula y PIN

Para el equipo que sigue. Qué hay, dónde vive y qué no está comprobado.

## El modelo de acceso

La **cédula es el usuario** y hay un **PIN de 4 a 8 dígitos**. Una persona del sitio o la oficina **registra** a la gente en la web y le da una
**clave temporal de un solo uso**. La persona entra la primera vez con cédula + clave y elige su PIN (`/api/auth/native/activate`); después **la cara
desbloquea cada día** y el PIN solo se pide en un teléfono nuevo o tras reinstalar (`/api/auth/native/cedula-login`). Cambiar el PIN:
`/api/auth/native/pin`. No hay aprobación, ni código de obra, ni CAPTCHA. La asistencia (`src/facial/**`, congelada) nunca espera nada de esto.

## Tipos de sesión (`auth-service.ts`, `session-kind.ts`)

Una sola maquinaria de sesión (`createAuthService`): Keychain, época (`generation`), cola de escrituras, marca de salida (`SIGNED_OUT`),
renovación. Lo que cambia es el origen:

| Tipo | Se crea con | Cómo se reconoce |
| --- | --- | --- |
| `SessionKind.EMAIL` (la oficina) | `signIn(email, password)` → `/login` | el usuario trae correo |
| `SessionKind.DEVICE` (gente de campo, «cuenta del teléfono») | `enterWithCedula(...)` → `/activate` o `/cedula-login` | el usuario **no** trae correo (el tipo se deriva, no se guarda: un perfil guardado por una versión anterior se lee igual) |

`enterWithCedula` nunca reemplaza una sesión de correo (abierta, restaurándose o vencida) ni una cuenta viva. Una sesión del teléfono que el
servidor terminó (entraste en otro teléfono, o te retiraron) queda `EXPIRED`: la app abre «Entrar a reportar», que lo dice (`endedAccountOf`).
Una renovación que contesta `account: null` conserva el estado conocido.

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
- **Estados**: credenciales incorrectas (una sola frase, nunca cuál), bloqueado (`retry-after`), todavía no disponible, sin señal, autorización
  cambiada (login), entraste en otro teléfono / retirada, sin perfil o sin marca de hoy. Los textos están en `texts.ts`.
- La autorización (`consent.ts`) trae `{CORREO_DATOS}` y `{URL_POLITICA}` sin llenar: mientras quede algo sin terminar, «Primera vez» dice «Se abre
  pronto» y no deja aceptar nada. Al publicar el texto, cambiar la versión y la expectativa de `consent.test.ts`.

## Sin comprobar

- **Supabase alojado y el servidor real**: los contratos se codificaron contra el informe del servidor (`task-cedula-clave-server-report.md`); los
  nombres exactos de los errores (`payload.retryAfterSeconds`, el 409 con `payload.consentVersion`, la frase «menos fácil de adivinar») están en
  `entry-failure.ts` y conviene compararlos con el servidor en vivo.
- **Un teléfono real**: teclado numérico, hojas con teclado abierto, 56 dp y 18 sp medidos, NetInfo, `readLinkIdentity` con una asistencia real,
  reinstalar con una sesión viva en el Keychain (iOS).
- El PIN no se valida contra una lista de PIN fáciles en el teléfono: lo dice el servidor.

## Ver la galería de pantallas

Solo en compilaciones de desarrollo: en la app, mantén pulsado el logo de Inicio → Diagnóstico → «Galería de pantallas». Cada estado nuevo está ahí
con datos de prueba y el aviso «DATOS DE PRUEBA». La galería no entra al paquete de producción (se pide con `require` tras `__DEV__`).
