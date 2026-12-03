# Acceso por cédula: una sola entrada para la asistencia y los reportes

> ## Cambio del 3 de diciembre: cédula y PIN
>
> **Decisión del dueño, vinculante:** «Cédula es el usuario y se pone además contraseña», precisada después: **un PIN de 4
> caracteres, como un PIN** (acepta de 4 a 8 números). **Sin CAPTCHA y sin «la persona pide y espera aprobación».** Este
> recuadro manda sobre todo lo que sigue; el resto del documento queda como **historia** y **no se implementa**.
>
> **Qué reemplaza a qué**
>
> | Antes (este documento, §A, §B, §D, S1–S5) | Ahora |
> | --- | --- |
> | El teléfono **reclama** una cédula y espera que un aprobador la apruebe (`claim_account`, `approve_claim`, `reject_claim`, cola, ventana de 25, topes por obra y día, vencimiento, códigos de obra) | Una persona de confianza **registra** al trabajador (`register_person`) y le **entrega en persona una clave de un solo uso** (8 caracteres, vence a los 7 días). No hay cola |
> | `POST /api/auth/native/device` (cuenta anónima al abrir la app) + `claim` + `claim-status` + `claim/cancel` + `config` | La cuenta anónima del dispositivo se pide **antes** de intentar entrar (`POST /api/auth/native/device`, opcionalmente con CAPTCHA) y con **su sesión** se llama `POST /api/auth/native/activate` (cédula + clave + PIN nuevo + versión del texto) o `POST /api/auth/native/cedula-login` (cédula + PIN, teléfono nuevo o tras reinstalar); la respuesta trae `user` y `client` (el rol ya puesto), sin sesión nueva. `POST /api/auth/native/pin` cambia el PIN. La clave y el PIN llegan a la base solo como HMAC con la pimienta del servidor |
> | Quién aprueba: oficina (los tres roles) y residente (almacenistas de su obra) | Quien **registra** y **restablece**: la oficina (los tres cargos, cualquier obra) y el residente (**solo almacenistas de su obra**). Retirar: igual; reintegrar, mover y borrar a quien nunca activó: solo la oficina |
> | Interruptores `claims_open`, `claim_requires_code`, topes en `claim_settings` | **Un solo interruptor** en la base, `access_settings.cedula_access_enabled` (nace en falso, solo la oficina, con registro de cambios) |
> | CAPTCHA en el registro anónimo como defensa | **Ya no hace falta** (no se crea cuenta sin clave o PIN válidos); el servidor lo deja opcional (`NUXT_DEVICE_CAPTCHA_REQUIRED`, por defecto no) |
> | «Cédula terminada en 7890» en una tarjeta de aprobación | Lista de **personas de la obra** (`GET /api/people`) con su estado y el último aviso de seguridad («entró en otro teléfono el …», «bloqueada por intentos fallidos») y un toque para **restablecer** |
> | Contraseña | **PIN** (en rutas, tipos y textos en español: «PIN»), 4 a 8 números, hash `bcrypt` de `pgcrypto`, nunca guardado ni registrado |
>
> **Lo que sigue igual:** la cuenta del teléfono es una cuenta **anónima de Supabase sin rol**; el rol sale de `people` por
> `jwt_role()`/`account_role()` (no se escribe `auth.users` ni se usa `service_role`); la cédula solo llega a la base como HMAC
> con pimienta del servidor (`normalizeCedula`); retirar/reintegrar; sin texto de consentimiento publicado no se activa.
>
> **El PIN y el bloqueo:** 4 números son 10.000 combinaciones, así que la ruta rechaza los fáciles (todo igual, secuencias, bloques
> repetidos, años 1940–2030, los más comunes, los primeros o últimos cuatro de su cédula) y **3 fallos seguidos desde un
> dispositivo lo bloquean 15 minutos, doblando hasta 24 h** (la escalera no se olvida mientras haya bloqueo); **10 en total contra una
> cédula cierran el PIN (o la clave) hasta que un residente o la oficina restablezca a la persona**. Un desconocido que sabe una cédula
> se bloquea a sí mismo, no a ella. El hash no lo puede leer ningún rol y se calcula sobre un HMAC con pimienta.
>
> Operación y orden de encendido: `web/docs/operacion.md`, «Acceso por cédula y PIN: encendido». Diseño de la base:
> `web/supabase/migrations/20261203000000_cedula_accounts.sql`.

---

Diseño y plan, 2026-12-03. Rama `unified`. Reemplaza la entrada con Google, Apple y correo de
[`2026-12-02-identidad-cuentas-reporte.md`](./2026-12-02-identidad-cuentas-reporte.md) §2.2, §2.7 (flujo de ID token) y las tareas
TC.0, TC.2 y TC.8. **Todo lo demás de ese §2 sigue valiendo** (§2.5 roles y aprobación, §2.6 qué se guarda dónde, el modelo de
datos de §2.7, §2.9 autorización); aquí solo se dice qué cambia. Los números `path:línea` son del código de hoy.

## Resumen de una página

**Decisión del dueño (obligatoria):** «Mantengamos el acceso por cédula, dado que en campo igual la gente se hace la
validación biométrica. Esto permite un login incluso sin señal.» Sin Google, sin Apple, sin correo para la gente de campo.

### Qué cambia

1. **La persona no crea ninguna cuenta a mano.** El teléfono ya tiene su perfil de asistencia (cédula + cara, inscrito en el
   módulo congelado). Un toque, **una sola vez y con señal**, **liga** ese perfil a una cuenta del servidor.
2. **La cuenta del servidor es una cuenta anónima de Supabase** (`signInAnonymously`, o sea `POST /auth/v1/signup` sin correo),
   creada por una ruta nuestra. No tiene rol: **no puede nada**. Es la opción elegida en §A (la de correo falso cuesta más y
   abre más superficie).
3. **El control es la aprobación**, como ya diseñó §2.5: el residente de la obra aprueba con un toque (la oficina de
   respaldo). No hay lista de cédulas precargada. El rol entra al token por una función de base de datos (`approve_claim`),
   no por el panel de Supabase.
4. **La obra sale de la asistencia.** El lugar que la persona ya eligió en «Proyectos» (`Proyecto.remote_id`) es el
   `solarverso_id` de la obra de Klima: sin código de obra en el camino feliz (el código queda de respaldo y como bandera).
5. **Después del enlace todo funciona sin señal**: la sesión vive en el llavero, los reportes van a la bandeja y salen
   cuando hay señal. **La asistencia nunca espera**: sin enlace, o sin aprobar, se marca igual que hoy.
6. **El correo y la contraseña quedan solo para la oficina**, en un enlace pequeño al pie de Inicio («Soy de la oficina»);
   no estorba el flujo de campo.

### Qué necesita el dueño (todo antes del primer despliegue de esto)

| # | Qué | Dónde | Cuándo |
| --- | --- | --- | --- |
| 1 | **CORREGIDO (S1, ronda 1):** «Allow anonymous sign-ins» **se queda APAGADO** hasta que el CAPTCHA de registros anónimos (Turnstile/hCaptcha de Supabase) esté encendido y probado. Con el registro abierto cualquiera crea cuentas contra `/auth/v1/signup` directamente con la llave pública, sin pasar por Vercel | Supabase › Authentication › Sign In / Providers y › Attack Protection | Antes de probar S2 en producción: primero el CAPTCHA, después el interruptor |
| 2 | **CORREGIDO (S1, ronda 1): NO subir** el límite «Rate limit for anonymous users» a 300 por hora. Subirlo amplía lo que un atacante puede crear desde su propia IP (el límite es por IP de quien llama a GoTrue; el WAF de Vercel no lo acota porque el atacante no pasa por Vercel). Se deja el valor por defecto; si la cuadrilla compartiera IP y el límite estorbara, se resuelve con el CAPTCHA, no con más cupo | Supabase › Authentication › Rate Limits | — |
| 2b | El control real vive en la base y lo cambia solo un admin: `claim_settings` (`claims_open` nace en **falso**, `claim_requires_code` nace en **verdadero**), el código de cada obra (guardado como huella) y los topes (ventana del aprobador de 25, 100 pendientes por obra, 40 solicitudes por obra y día, 3 por cédula y día, vencimiento a 14 días, borrado a 30). Las banderas de las rutas del servidor (`NUXT_CLAIM_REQUIRES_CODE`) no se pueden hacer cumplir: PostgREST y GoTrue se llaman directo | Base de datos (`set_claim_settings`) | Abrir solo cuando el CAPTCHA esté puesto y jurídica haya publicado el texto |
| 3 | Crear la variable privada **`NUXT_CEDULA_PEPPER`** (≥ 32 bytes aleatorios, con respaldo en el gestor de secretos) | Vercel › Environment Variables | Antes de S3 |
| 4 | **No** poner caducidad por tiempo ni por inactividad de sesión (Pro: «Time-box user sessions», «Inactivity timeout») | Supabase › Authentication › Sessions | Nunca, o ≥ 90 días |
| 5 | Una regla de límite de tasa en el WAF de Vercel sobre `/api/auth/native/device` y `/api/auth/native/claim` | Vercel › Firewall | Antes de S2 |
| 6 | Aplicar las migraciones nuevas **después** del «Despliegue de diciembre de 2026» (`web/docs/operacion.md:282`) | SQL editor, una por una, con el `lock_timeout` de 3 s | Ver §H |
| 7 | Texto de autorización aprobado por jurídica (§G) | — | Antes de abrirlo a la gente (no frena construir) |
| 8 | Responder las decisiones de §I (tienen valor por defecto) | — | Cuando quiera |

### Primera rebanada vertical (S1–S5 + P1–P2)

Una persona nueva con un teléfono que ya tiene su perfil de cara y marcó su entrada de hoy toca «Activar mi cuenta»,
se manda su solicitud (cédula del perfil + obra del lugar elegido + el rol que dice tener), el residente de esa obra ve su
tarjeta en la **web `/personas`** (el residente ya usa la web hoy) y toca APROBAR; la persona toca «Preguntar otra vez»,
la app renueva la sesión, abre su casa y **envía un reporte** (por la bandeja, con o sin señal). Roles de la rebanada:
`almacenista` (lo aprueba el residente de su obra), `residente` y `sst` (los aprueba la oficina). El aviso del teléfono
del aprobador (P3) y los cambios de teléfono y de obra (P4) vienen después.

### Hallazgos que el dueño debe saber ya

- **«En revisión» no se puede mostrar**: la regla de palabras prohíbe `revis` (`test-support/forbidden-words.ts:29`) y
  «Vigilante» contiene `vigila` (`:27`). El estado se llama **«Esperando aprobación»** y el botón **«Preguntar otra vez»**.
  Si el dueño quiere «En revisión», hay que cambiar su propia regla. El rol Vigilante no está en la primera rebanada.
- **Hoy el rol solo lo puede poner el operador** en el panel de Supabase o con SQL (`web/docs/operacion.md:10,24`; la app
  «no lo permite desde ningún lado», `web/docs/ARCHITECTURE.md:418`). Este diseño agrega el mecanismo más pequeño y seguro (§A.6).
- **Hoy no existe «Personas por aprobar» ni en la web ni en el teléfono**, ni las tablas `people`, reclamos o códigos de obra
  (ninguna migración del `20261202…` las trae). Se construye primero en la web (S5): lo usan los residentes hoy.
- **La cédula no sale del módulo congelado** (`src/facial/bridge.ts:30-33`) y la regla de límites de módulos prohíbe que
  `src/shell` importe sus servicios (`__tests__/repo/module-boundaries.test.ts:132-137,223`). Para precargarla hace falta **una
  puerta nueva fuera de `src/facial/**` y una línea nueva en esa prueba** (§C.3). No toca el módulo.

---

## Flujos de la app actual que se conservan

La app actual es la de asistencia (`src/facial/**`, congelada). **El flujo unificado empieza en sus pantallas y las reutiliza tal
cual**; el Klima se enlaza encima. La navegación está en `src/facial/navigation/FacialNavigator.tsx:53-62`. Solo hay **dos**
llamadas al backend de la empresa (en `BackendService.ts`; no se leyó su configuración): la lista de proyectos y de sedes
(`fetchAndSyncProjects` / `fetchAndSyncBranches`, `:244-252`) y el envío de marcas pendientes (`publishPendingRegistros`,
`:286-294`). Todo lo demás es local (`zentrack.db`, AsyncStorage).

| Pantalla (`src/facial/screens/…`) | Qué hace | Llamada al backend | Cómo llega a ella la app unificada |
| --- | --- | --- | --- |
| `auth/LoginScreen.tsx` | Lista el perfil actual y entra con cara (`Onboarding` modo `verify`, `:54`); enlaces a «Cambiar de cuenta» (`:60,128`) y a inscribirse (`:137`) | Ninguna | Es la **primera pantalla de quien ya tiene perfiles** (`src/shell/entry.ts:23-26`). No cambia. La franja del shell se agrega debajo (`src/shell/strip.ts:41-45`) |
| `auth/OnboardingScreen.tsx` | Inscribir (cédula, nombre, autorización v5, fotos, vector) y verificar la cara. Al verificar fija el perfil actual (`setCurrentUser`, `:293`); al inscribir también (`:351`); toma el primer proyecto si no hay uno activo (`:296-297,335,353`) | Ninguna | Se llega por Login o por «Cambiar de cuenta». **Es el momento biométrico**: lo que el enlace reutiliza (§C) |
| `auth/SwitchAccountScreen.tsx` | «Cambiar de cuenta»: lista los perfiles del teléfono, verifica la cara del elegido (`:37`) y exige cara para editar (`:65-66`) | Ninguna | Desde Login y desde Perfil (`ProfileScreen.tsx:125`). Da el «qué perfil»: lo que se liga es el perfil que quedó como actual |
| `auth/EditarCuentaScreen.tsx` | Edita nombre y cédula (con cara previa); rechaza cédula repetida (`:28-29`); reescribe las marcas pendientes (`DatabaseService.ts:398-406`) | Ninguna | Sin cambios. Si la cédula cambia después del enlace, §B.7 |
| `home/DashboardScreen.tsx` | Elegir lugar (segmentos **Proyectos / Sedes**, `:466-478`), marcar entrada o salida, banner «Sincronización Pendiente» con «Sincronizar» (`:342-368`), publicación en segundo plano (`:124`) | Lista de proyectos y de sedes (`:95-99,247-248,439-444`); envío de marcas (`:125,351`) | Segunda pantalla de la asistencia. Se agrega **una franja** con «Activar mi cuenta» (§D). El lugar elegido (`setActiveProjectId`, `:190`) precarga la obra de Klima (§B.2) |
| `proyectos/ReconocimientoFacialScreen.tsx` | Cámara y reconocimiento al marcar | Ninguna | Sin cambios. Una marca de hoy es la prueba local de una cara de hoy (§C.2) |
| `proyectos/RegistroComentarioScreen.tsx` | Comentario de la marca (`:229`) | Ninguna | Sin cambios |
| `proyectos/ResultadoReconocimientoScreen.tsx` | Resultado; «Volver al Inicio» | Ninguna directa | Sin cambios; al volver, la franja puede ofrecer el enlace |
| `calendario/CalendarScreen.tsx` | Calendario de marcas | Ninguna | Sin cambios. Klima ya muestra la jornada por el puente (`src/onsite/day/**`) |
| `profile/ProfileScreen.tsx` | Perfil, atajo a «Cambiar de cuenta» | Ninguna | Sin cambios; «Mi cuenta» de Klima enlaza aquí y de vuelta |

**¿Lo que ya existe alcanza para el enlace? Sí, con una puerta de lectura.**

- **«Cambiar de cuenta» sí da el «cuál perfil»**: `getCurrentUser()` (`SessionService.ts:38`) queda en el perfil cuya cara se
  verificó o se inscribió por última vez (`OnboardingScreen.tsx:293,351`). Es la identidad que se liga.
- **La cédula está en el módulo** (`Persona.cedula`, `types/index.ts:4`; `databaseService.getPersonaById`, usado por
  `bridge.ts:92`) pero **no sale por el puente**. Se necesita la puerta nueva de §C.3 o teclearla.
- **El lugar elegido sí precarga la obra**: `Proyecto.remote_id` (`types/index.ts:15`) es el id de la lista de proyectos de la
  empresa y la columna `projects.solarverso_id` de Klima es ese mismo identificador (`20261130060000_solarverso_sync.sql:38,115`).
  Se precarga **solo si el lugar es `tipo_lugar = 'proyecto'` y existe en Klima**; con una sede o sin coincidencia se cae al
  código de obra (§B.2). Que la persona haya elegido un lugar no prueba que trabaje ahí: lo prueba quien aprueba.
- **Lo que no da**: no hay marca de tiempo de «cuándo se desbloqueó» el perfil actual (queda pegado). Por eso §C.2 usa la
  marca de hoy (`bridge.marks`, `bridge.ts:121-137`).

---

## A. La cuenta del servidor sin correo

### A.1 Las opciones, contra este código

| | (i) Anónima de Supabase | (ii) Correo sintético + contraseña guardada en el teléfono | (iii) Otras |
| --- | --- | --- | --- |
| Cómo | `POST /auth/v1/signup` con cuerpo vacío crea una fila real en `auth.users` con `is_anonymous = true` y devuelve la misma pareja de tokens que `grant_type=password` | `POST /auth/v1/signup {email: <uuid>@…, password: <azar>}` | Función propia que firma JWT con el secreto de Supabase; o Edge Function con `service_role` |
| Encaja con `requestTokens` (`auth-api.ts:123-138`) | Sí: misma respuesta (`ExternalSignInResponse`), mismo `refresh` (`:152-154`) | Sí | No: obliga a custodiar el secreto del JWT o la `service_role` (prohibida) |
| Qué enciende el dueño | Un interruptor | «Allow new users to sign up» y **apagar «Confirm email»**, lo que además deja **abierto el registro por correo para todo internet** | — |
| Efecto lateral | Ninguno con correos | Supabase intenta enviar correos a un dominio inexistente (rebotes que dañan al remitente) | — |
| Pérdida del token | Cuenta nueva (no hay forma de volver a entrar) | Igual: la contraseña está solo en el teléfono | — |
| Abuso | Cuentas basura (se limpian, §A.4) | Lo mismo, más correos | — |

**Elegida: (i).** Es lo más pequeño: una ruta nueva, un interruptor, sin tocar el correo real de la oficina. **Costo si nos
equivocamos:** las filas anónimas llevan `is_anonymous = true` para siempre aunque tengan rol; si Supabase cambia el
trato de las anónimas (límites, limpieza), hay que migrar a (ii) en una tarea (el contrato de la ruta no cambia). Se
dejan fuera a propósito la CAPTCHA (en una app nativa exige una vista web) y la atestación del dispositivo (Play
Integrity; es la mejora posible si hay abuso real, §I.5).

### A.2 La ruta y lo que hace

`POST /api/auth/native/device` (nueva, bajo `/api/auth`, sin permiso por diseño, `web/app/config/permissions.ts:191-209`):

1. `requireJson`, cuerpo vacío o `{ appVersion }` (esquema Zod; nunca confía en nada del cliente).
2. `auth-api.ts` gana `GrantType`-aparte: `signUpAnonymous(event)` → `POST /auth/v1/signup` con `{}` y la llave pública;
   respuesta mapeada con `toUser`/`toSession` como `native/login` (`login.post.ts:22-40`). **Nada fuera de `auth-api.ts`
   ve un campo crudo** (regla del archivo, `auth-api.ts:1-13`).
3. Responde `NativeSessionResponse` con `client.account = 'sin_reclamar'` y `no-store` (`native-client.ts:43-45`).
4. Errores: Supabase rechaza o limita → `503` «No hay conexión con el servidor. Intenta otra vez.» (el teléfono reintenta,
   nunca lo trata como «sin permiso»).
5. **Idempotencia**: el teléfono llama a esta ruta **una sola vez** (si ya tiene tokens en el llavero no la llama). Si la
   respuesta se pierde, la fila queda huérfana y el §A.4 la limpia.

Tokens en el teléfono: **el mismo llavero de hoy** (`src/onsite/auth/session-store.ts:12-62`, `ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`
en iOS y cifrado con la llave del Keystore en Android). El `refresh_token` es la «credencial de la persona»: quien lo
tiene es esa cuenta. No hay contraseña que recordar.

### A.3 Límites y abuso de un punto abierto

- **Qué ve Supabase**: las llamadas salen desde las IP de Vercel, no del teléfono, así que el límite por IP de Supabase se
  comparte entre toda la gente. Por eso el dueño sube el límite de anónimas (tabla del resumen, fila 2) y el límite
  fino se pone **delante**, en el WAF de Vercel: 20 llamadas por 10 minutos por IP a `/native/device`, 20 a `/native/claim`.
  Una cuadrilla en la misma antena comparte IP: 20 alcanza para una cuadrilla de obra; si no, se sube sin publicar versión.
- **Qué puede hacer una cuenta anónima sin reclamar: nada.** Sin rol, `ROLE_PERMISSIONS` no tiene entrada
  (`permissions.ts:131-189`, deny by default) y RLS no devuelve filas: `jwt_role()` da `''`
  (`20261128000000_site_reports.sql:23-28`) y `has_app_role()` es falso (`20261202060000_reporting_roles.sql:26-32`).
  Las dos funciones con `auth.uid() is not null` también exigen un rol (`may_choose_project`, `20261130050000_roles_assignments.sql:358-366`,
  pide `residente`; `can_report_visitors_at`, `20261202035000_oym_visitors.sql:341-351`, pide rol de la lista). Lo único con
  `using (true)` es `terms_versions` (texto público, `20261202000000_oym_role_terms.sql:65`). **Supabase da el rol de Postgres
  `authenticated` también a las anónimas** (con el claim `is_anonymous`), así que la garantía es «sin rol, sin filas», no
  «no es `authenticated`».
  **Qué cambia:** nada en las políticas existentes; **sí** una prueba nueva que lo demuestra (S1): «una sesión anónima
  sin rol no lee ni escribe en ninguna tabla de `public`, no ejecuta ninguna función de `public` salvo las tres de la
  cuenta, y no lee `storage.objects`», recorriendo `pg_tables`/`pg_proc` en vez de una lista a mano.
- **Reclamos basura**: tope de 5 reclamos por cuenta en 24 h, uno pendiente a la vez, **25 pendientes por obra** (el 26.º
  se rechaza con el mismo «Recibido» al teléfono pero el aprobador ve «Hay más solicitudes de las normales; la oficina las
  mira»), y 5 códigos de obra equivocados por cuenta en 24 h. Con 30 símbolos y 6 posiciones hay 7×10⁸ códigos: adivinar
  uno con 20 intentos por 10 minutos por IP no es práctico.

### A.4 Limpieza

Una cuenta anónima sin fila en `people` ni reclamo y con más de 14 días se borra: `purge_unlinked_devices()` (definer,
borra de `auth.users` solo `is_anonymous` sin `people`/`account_claims`). Se agenda con `pg_cron` si el dueño lo activa
(Database › Extensions › `pg_cron`); si no, queda como paso manual del instructivo. **Nunca** borra una cuenta con rol:
el borrado consulta `people` y el rol, no solo `is_anonymous`. No es parte de la primera rebanada.

### A.5 Vida de la sesión, token perdido, teléfono nuevo

- **Vida**: JWT de 1 h, refresco rotativo sin caducidad (hoy, `auth-service.ts:47-56`; la ventana de reuso de 10 s sigue
  igual). Sin señal, la sesión local sigue abriendo la casa desde `profile-cache.ts`. El token vence solo si alguien
  lo borra (retirar, cambio de teléfono) o si el dueño pusiera caducidad en Supabase (fila 4 del resumen: no se pone).
- **Token perdido** (reinstalar, borrar datos, teléfono nuevo): la cuenta anónima **no se puede recuperar** (no tiene
  correo ni contraseña). La persona crea una cuenta anónima nueva y **vuelve a ligar**: §B.5 «cambio de teléfono», con
  aprobación. Lo que no se pierde: sus reportes (siguen siendo de su `author_id` antiguo y de la persona), sus marcas (el
  perfil de cara se pierde con el teléfono, como hoy: eso es de la asistencia).
- **Reinstalar en el mismo teléfono**: Android borra el llavero con la app; iOS lo conserva y `forgetSessionAfterReinstall`
  (`profile-cache.ts`) ya lo maneja. Los dos casos terminan en el mismo flujo.

### A.6 Cómo entra el rol al token, sin `service_role`

Hoy: solo el operador, a mano, en el panel o con SQL (`web/docs/operacion.md:10,24,534-540`). `assign_project` **lee**
`auth.users` pero no la escribe (`20261130050000_roles_assignments.sql:24-27`) y ninguna función existente escribe
`raw_app_meta_data`.

**Mecanismo mínimo (elegido):** `approve_claim` es una función `security definer` (dueño `postgres`) que, tras comprobar quién
llama (`people:approve` y obra de su terreno) y qué rol pide, ejecuta
`update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', p_role, 'name', v_name) where id = v_user and coalesce(raw_app_meta_data->>'role','') = ''`
y, para los roles que llevan obra, llama a la lógica de `assign_project` (ya acepta `residente`, `sst` y `almacenista`,
`20261202060000_reporting_roles.sql:59-61`). Es el mismo SQL que el instructivo manda al operador, ahora detrás de dos
guardas (nunca sobrescribe un rol existente; nunca da `admin`, `coordinador`, `calidad` ni `lider_regional`). El token
nuevo trae el rol **en el siguiente refresco** (`jwt_role()` lee el JWT); `fetchMe` ya lee la fila viva
(`auth-api.ts:232-240`).

**Prueba obligatoria en S1, contra el proyecto de pruebas de Supabase, antes de fusionar:** que `postgres` dentro de una
función definer pueda actualizar `auth.users` en el servicio alojado. Si no puede, **Plan B** (ya previsto en §2.7): un
*custom access token hook* que lee el rol de `people`; el dueño lo enciende en Authentication › Hooks, y `toUser` sigue
leyendo del token. El Plan B cambia una migración, no el contrato.

**Qué no cambia:** los residentes de correo existentes conservan su `app_metadata` (§F). `has_app_role()` ya incluye
`residente`, `sst` y `almacenista`; **no se agregan `trabajador` ni `vigilante`** hasta que su consumidor exista (regla de
`permissions.ts:10-11`).

---

## B. El reclamo por cédula

Se reutiliza §2.6 y §2.7 (tablas `people`, `account_claims`, `project_join_codes`, `account_consent_versions`;
funciones `claim_account`, `pending_claims`, `approve_claim`, `reject_claim`, `cancel_my_claim`, `my_account_status`,
`join_code_for_my_project`, `rotate_join_code`). **Lo que cambia respecto de §2.7:**

| Cambio | Por qué |
| --- | --- |
| `claim_account` recibe `p_solarverso_id text` **o** `p_code text` (uno basta) | La obra sale del lugar elegido en la asistencia (§B.2) |
| `account_claims.requested_role text` con los valores `residente`, `sst`, `almacenista` (enum nuevo `claimable_role`) y `kind` (`nuevo`, `cambio_de_telefono`, `traslado`) | La persona dice qué hace; el aprobador puede cambiarlo. `trabajador` y `vigilante` entran con su consumidor (§E) |
| `people` solo se crea al aprobar; **sin** `import_people` ni lista de personal | Veredicto del dueño: no hay lista precargada |
| **Sin `site_crew`** en esta etapa | Solo lo usan `trabajador` y `vigilante`, que no se construyen todavía. La puerta queda abierta (§E.3) |
| `people.user_id` sigue `unique`: **una persona, un teléfono** | Cambio de teléfono = nuevo enlace aprobado |

### B.1 La cédula nunca en claro

La cédula viaja del teléfono al servidor por TLS en el cuerpo de `POST /api/auth/native/claim`; `server/utils/cedula.ts`
(único lugar que la ve) la normaliza con `normalizeCedula` (`web/app/features/auth/cedula.ts`, el mismo módulo compartido
que usa el teléfono para precargarla), calcula `HMAC-SHA256(NUXT_CEDULA_PEPPER, dígitos)` y los últimos 4. Solo el HMAC y los 4 dígitos llegan a la base. No se registra (ni en `logger.error`, ni en el cuerpo de
errores). Único por persona: `people.cedula_hmac unique`. Pimienta, costo de perderla y razones: §2.6, sin cambios.

**Regla de normalización (decidida; irreversible una vez que exista el primer reclamo real, porque solo se guarda la
huella y cambiarla equivale a perder la pimienta):** se quitan espacios (también el espacio duro), puntos, comas,
guiones y apóstrofes; se quitan los **ceros a la izquierda** (ninguna cédula de ciudadanía, tarjeta de identidad ni de
extranjería empieza en 0, así que no se fusionan dos personas); deben quedar de 5 a 12 dígitos ASCII (`00000` no es una
cédula). `0123456` y `123456` son la misma persona; `1.234.567` es `1234567`. **Cualquier letra la rechaza** con
«La cédula no es válida.» (sin repetir lo escrito): **un pasaporte alfanumérico no puede reclamar en la v1.**

### B.2 La obra

Camino feliz: el teléfono manda `solarversoId = Proyecto.remote_id` del lugar activo (`tipo_lugar = 'proyecto'`). El servidor
lo busca en `projects.solarverso_id`; si no hay coincidencia **no lo dice**: la pantalla pide el código de obra. Camino de
respaldo: `code` de 6 caracteres (§2.5), que el residente ve en `/personas`. **Costo si nos equivocamos:** con el id (que
no es secreto) cualquiera con la app puede apuntar un reclamo a una obra sin conocerla; los topes de §A.3 y el botón
«No es de aquí» lo contienen. Bandera `NUXT_CLAIM_REQUIRES_CODE=true` (privada, por entorno) obliga al código si se ve abuso, sin publicar versión.

### B.3 Qué ve quien aprueba

Una tarjeta por reclamo: **nombre** (el del perfil de cara), **«Cédula terminada en 7890»** (4 dígitos, no 3: con el nombre
distinguen a dos «Juan Pérez»; costo: cuatro dígitos de una cédula en pantalla del residente), la empresa, el **rol que
dice tener** (editable), «Hace 20 min», y una etiqueta si es `cambio_de_telefono` o `traslado`. Botones: APROBAR y «No es de aquí».
Nunca ve la cédula completa ni el HMAC. Quien aprueba no la necesita: **conoce a la persona**.

### B.4 Anti-enumeración

El teléfono recibe siempre `204` «Recibido» ante un reclamo bien formado, exista o no la cédula, esté ligada a otra
cuenta o no (`claim_account` hace las mismas consultas en los dos casos). Solo se dicen: obra/código que no existe (si
no, la persona espera para siempre) y los topes («Ya enviaste varias solicitudes hoy. Intenta mañana.»). Quien aprueba sí ve «Esta cédula ya tiene un teléfono ligado» (lo
necesita), y por eso la ve **solo** quien tiene `people:approve` sobre esa obra o la oficina, nunca el que reclama.

### B.5 Casos

- **Cédula mal puesta o repetida.** La cédula sale del perfil del teléfono, no se teclea; si el perfil la tiene mal, quien
  aprueba lo ve por el nombre y la rechaza; la persona corrige en `EditarCuenta` (con cara, `SwitchAccountScreen.tsx:65-66`)
  y reclama de nuevo. Una cédula ligada a otra cuenta crea el reclamo con `kind = cambio_de_telefono`.
- **Cambio de teléfono (o token perdido).** Cuenta anónima nueva + reclamo `cambio_de_telefono`. Al aprobarlo,
  `approve_claim` **mueve** `people.user_id` a la cuenta nueva, **vacía el rol de la vieja y borra sus sesiones**
  (`auth.sessions`); la vieja, si seguía viva, ve en su siguiente refresco «Tu cuenta se pasó a otro teléfono». El
  aprobador ve la etiqueta CAMBIO DE TELÉFONO y la confirma preguntando a la persona. **Límite honesto:** quien conoce una cédula
  (no es secreta) puede pedir el cambio; lo detiene el aprobador y lo delata que el teléfono verdadero pierde la sesión.
  Aprueba el mismo nivel que aprobó el rol; para `residente` y `sst`, la oficina.
- **Dos teléfonos de la misma persona.** No se soporta en v1 (una cuenta ↔ una persona ↔ un teléfono). Si el dueño
  lo quiere, `people.user_id` pasa a tabla de dispositivos (§I.4).
- **Teléfono compartido con varios perfiles de cara.** El Klima de un teléfono es **una** sesión. Se liga el perfil que
  quedó como actual tras verificar la cara (§C.3). Los demás perfiles siguen marcando como siempre. Para que otra persona
  use Klima en ese teléfono: «Salir de esta cuenta» (no borra perfiles ni marcas, `UX §7`) y ligar de nuevo (cambio de
  teléfono, con aprobación). **Si el perfil actual cambia con la sesión puesta, nada se bloquea**: la franja de Mi cuenta dice «Estás
  marcando como {otro nombre}». Quien reporta en obra tiene su propio teléfono; compartido es el caso de quien solo marca.
- **Cambio de obra.** Cuenta con rol que manda un reclamo `traslado` a la obra nueva; lo aprueba quien aprueba en la obra
  de **destino**; conserva su rol, cierra la asignación vieja y abre la nueva (`assign_project`). Para `residente` y `sst`, la oficina.
- **Cambio de cédula en el perfil.** El reclamo de otra cédula desde una cuenta ya ligada se queda en la oficina
  (`kind = nuevo` con cuenta ligada a otra persona: solo `admin` lo decide).
- **Persona retirada.** `retire_person` (§2.6) sin cambios; se construye en P4.

---

## C. La «validación biométrica», con honestidad

### C.1 Qué garantiza el enlace y qué no

La cara se reconoce **en el teléfono, dentro del módulo congelado**; el servidor no puede verificar una cara (no recibe
vectores ni fotos, §2.6). Lo que el servidor sabe cuando alguien queda aprobado:

**Sí garantiza:** (1) que un teléfono con esta app instalada tiene un perfil con esa cédula; (2) que **una persona del sitio
que la conoce dijo «es ella»** al aprobar; (3) que el enlace se puede deshacer (retirar, cambio de teléfono) y deja registro
de quién aprobó.

**No garantiza:** (a) que la cara inscrita sea la del dueño de esa cédula (la inscripción es propia; quien inscribe la
cara de otro con su cédula pasa la asistencia igual hoy); (b) que quien sostiene el teléfono hoy sea el inscrito, salvo
al activar (§C.2); (c) que un cliente modificado no mande otra cédula: el servidor no puede comprobarlo, **lo cubre la
aprobación humana**. La seguridad de fondo es la aprobación, no la cara. Así debe contárselo el dueño a quien pregunte.

### C.2 ¿Cuándo hace falta una cara nueva para abrir Klima?

**Recomendación (lo más liviano que aún significa algo):** *solo al activar*, y reutilizando la marca de hoy.

| Momento | Regla |
| --- | --- |
| **Activar (ligar)** | El botón «Activar mi cuenta» se habilita cuando el perfil actual **tiene una marca de hoy** (`bridge.marks(personaId, hoy, hoy)`, `bridge.ts:121-137`): marcar exige la cara. Sin marca de hoy, el botón dice «Marca tu entrada primero» y lleva a la asistencia |
| **Cada día / cada reporte** | **Nunca** una cara nueva. Con la sesión en el llavero, la casa abre y el reporte entra a la bandeja. No se bloquea un reporte sin señal |
| **Cambio de teléfono** | Igual que activar, en el teléfono nuevo (inscribir la cara ahí es una cara nueva, y marcar un día) |

Costo si nos equivocamos (por ser tan liviano): un teléfono prestado y desbloqueado reporta como su dueño; el reporte lleva
su nombre. Se acepta porque el reporte ya es de «quien tiene el teléfono» hoy (correo + contraseña guardada) y un reporte se puede
corregir al día siguiente; si el dueño quiere más, §I.3. **Nota de implementación:** el perfil actual queda pegado y no tiene hora
(`SessionService.ts:38-45`); por eso la prueba de «cara de hoy» es la marca, no el perfil.

### C.3 Cómo se obtiene la cédula para precargar

**Elegido: una puerta de lectura nueva fuera de `src/facial/**`, y no teclearla.**

- Archivo nuevo: `src/shell/attendance-identity.ts` con **una** función,
  `readLinkIdentity(): Promise<{ personaId: number; name: string; cedula: string; solarversoId: string | null } | null>`.
  Usa `databaseService.getPersonaById`, `getCurrentUser` y `getActiveProjectId` + el lugar activo (`getUbicaciones`),
  los mismos que ya usa el puente (`bridge.ts:92-93`). **No cambia una línea de `src/facial/**`.**
- Cambio en `__tests__/repo/module-boundaries.test.ts`: `reachesFacialThroughADoor` (`:139-148`) hoy solo deja pasar
  `FacialGate`, `FacialNavigator`, `bridge` y los tipos. Se agrega una excepción **por archivo** (`src/shell/attendance-identity.ts`,
  y solo hacia `facial/services/DatabaseService` y `facial/services/SessionService`) y una prueba nueva: «ese archivo exporta una
  sola función», «nadie más lo importa que `ClaimFlow`», «la cédula no sale en un `console.*`».
- La cédula **no se guarda** en estado de React ni en AsyncStorage: vive en una variable local mientras se manda el POST.
- **Por qué no teclearla:** una cédula tecleada no está atada al perfil cuya cara acaba de desbloquear; cualquiera
  escribiría la de otro. Precargada, el enlace queda atado al perfil verificado, que es lo único «biométrico» que se puede
  decir. **Costo si nos equivocamos:** el shell queda acoplado al esquema de `zentrack.db` en un archivo; si molesta, se
  vuelve a teclear (una pantalla, `ClaimScreen` ya tiene la caja) sin tocar el servidor.

---

## D. Primer arranque unificado (maquetas 360×760, aspecto de la asistencia)

Aspecto: el de la app de asistencia (navy de fondo claro, píldoras azul/lima, Montserrat, tarjetas blancas de radio 20,
mínimo 56 dp de alto en lo tocable). Colores y tipos se nombran por **rol del sistema de diseño `@klima-ds`**
(acción primaria = índigo con texto verde; secundaria = contorno; fondo suave; éxito; peligro), no por hexadecimal.
Todos los textos **cumplen la regla de palabras** (`test-support/forbidden-words.ts:14-35`): sin «revis…», «vigila…», «alerta»,
«seguimiento», etc. Estos textos son **N (nuevos)** y viven en `src/onsite/account/texts.ts`.

### D.1 Persona nueva, con teléfono nuevo

Entra por la asistencia: Inicio (I1) → «MARCAR ASISTENCIA» → inscripción (la pantalla existente, intacta) → primera marca.
**Klima aparece después, por la franja** (D.3). Nadie ve «cuenta» antes de poder marcar.

```
┌────────────────────────────────────────┐
│ Klima Onsite                           │ TITLE
│ Asistencia y reportes de obra, con o   │ BODY
│ sin señal.                             │
│ ╭────────────────────────────────────╮ │ 64 · primaria, flecha
│ │ [☀] MARCAR ASISTENCIA           ▸  │ │   «Con tu cara, sin cuenta»
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · secundaria (contorno)
│ │ Soy residente, almacenista o SST   │ │   → D.4 «Activar mi cuenta» (sin perfil: manda a inscribirse)
│ ╰────────────────────────────────────╯ │
│                                        │
│          Soy de la oficina             │ QUIET 56 · correo y contraseña (§F)
│            Una app de Solé             │
└────────────────────────────────────────┘
```

### D.2 La franja sobre el Dashboard de la asistencia (después de marcar)

La franja de 56 dp que ya existe bajo `Login` y `Dashboard` (`strip.ts:41-45`) cambia su texto sin sesión de
«¿Residente u oficina? Entra con tu cuenta» (`texts.ts:14`) a «¿Reportas en obra? Activa tu cuenta». **Nada bloquea marcar.**

```
┌────────────────────────────────────────┐
│ ‹ Hola, Juan                       ⚙  │  (Dashboard de la asistencia, intacto)
│ … lugar, MARCAR ENTRADA / SALIDA …     │
│ ╭────────────────────────────────────╮ │
│ │ ✓ Marcaste tu entrada · 7:02       │ │  (la marca de hoy)
├────────────────────────────────────────┤
│ ¿Reportas en obra? Activa tu cuenta  ▸ │ 56 · franja lima
└────────────────────────────────────────┘
```

Un teléfono **sin** perfiles de cara no ve franja: usa D.1. Quien solo marca (peón, contratista) puede ignorar la franja para siempre; no hay
fecha límite, ni pantalla obligatoria, ni hoja diaria (se retira la bandera `accountNudge` de §2.4: no hace falta cuando nada es obligatorio).

### D.3 Activar mi cuenta (A1) — con señal, una vez

```
┌────────────────────────────────────────┐
│ ‹                                      │ 56
│ Activar mi cuenta                      │ TITLE_XL 28/800
│ Así tu residente sabe que eres tú y    │ BODY
│ puedes enviar reportes.                │
│ ╭────────────────────────────────────╮ │ tarjeta blanca (solo lectura)
│ │ Juan Pérez                         │ │ HEADING · el perfil de cara actual
│ │ Cédula terminada en 7890           │ │ BODY tintaSuave
│ │ Obra: Parque Solar Lunas           │ │ BODY · el lugar elegido (o la caja del código)
│ │ ¿No es? Cambiar de cuenta          │ │ QUIET → SwitchAccount (módulo)
│ ╰────────────────────────────────────╯ │
│ ¿Qué haces en la obra?                 │ LABEL
│ ( Residente ) ( Almacenista ) ( SST )  │ 56 · chips, uno elegido
│ [✓] Autorizo el uso de mis datos para  │ 56 · casilla 32
│     darme la cuenta. Leer la           │
│     autorización                       │ QUIET → hoja con §G
│ ╭────────────────────────────────────╮ │ 64 · primaria con flecha, anclada
│ │          ACTIVAR MI CUENTA      ▸  │ │
│ ╰────────────────────────────────────╯ │
└────────────────────────────────────────┘
```

Variantes del bloque «Obra»: **sin lugar elegido, sede, o lugar que Klima no conoce** → una caja «Código de la obra» (6
letras y números, mayúsculas solas; «te lo da tu residente»). **Sin marca de hoy** → el botón primario dice «MARCA TU
ENTRADA PRIMERO» y lleva a la asistencia (§C.2). **Sin señal** → el botón se reemplaza por el aviso «Necesitas señal para
activar tu cuenta. Sin señal puedes marcar asistencia, como siempre.» y «MARCAR ASISTENCIA». Errores en el renglón de la caja:
«Ese código no es de ninguna obra. Pídeselo a tu residente.» · «Para activar tu cuenta tienes que autorizar el uso de tus
datos.» · «Ya enviaste varias solicitudes hoy. Intenta mañana.»

### D.4 Esperando aprobación (A2) — la pantalla de «negado por defecto»

Se llega con sesión anónima y reclamo pendiente. Es la que sustituye a «En revisión».

```
┌────────────────────────────────────────┐
│               ╭────────╮               │
│               │  [🕘]  │               │ insignia 96 fondo suave
│               ╰────────╯               │
│      Esperando aprobación              │ TITLE_XL 28/800 centrado
│   Juan Pérez · cédula terminada en     │ BODY
│   7890 · Parque Solar Lunas            │
│   Tu residente la aprueba con un       │ BODY tintaSuave
│   toque. Mientras tanto, marca como    │
│   siempre.                             │
│ ╭────────────────────────────────────╮ │ 64 · primaria
│ │ [☀] MARCAR ASISTENCIA           ▸  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │ 56 · secundaria
│ │        PREGUNTAR OTRA VEZ          │ │ → «Todavía no la aprueban.» o abre la casa
│ ╰────────────────────────────────────╯ │
│   Corregir mis datos                   │ QUIET → A1 (cancela el pendiente)
└────────────────────────────────────────┘
```

Sin señal: «Sin señal. Preguntamos cuando vuelva.» (reintenta solo al volver la señal y al volver a la app, como
`retryRestore`, `auth-service.ts` `RESTORE_AUTO_RETRY_MS`). **Rechazada:** «No aprobaron tu cuenta» / «Puede ser la obra o los datos. Habla con tu
residente y envía otra vez.» / ENVIAR DE NUEVO / MARCAR ASISTENCIA. **Retirada:** «Tu cuenta está desactivada» / «Si es un error, habla con la oficina.»

### D.5 Quien debe llegar a su casa (residente, SST, almacenista)

Al estar aprobado, `PREGUNTAR OTRA VEZ` (o abrir la app) llama a `my_account_status()`; si dice `activa`, la app **renueva la
sesión** (`/api/auth/native/refresh`, que trae el rol, `refresh.post.ts:23-30`), pide **una vez** los términos
(`terms:accept`, `20261202000000_oym_role_terms.sql:59-65`) y abre **la casa de su rol** exactamente como hoy
(`landingFor`, `src/onsite/auth/access.ts:96-124`). Un rol que el servidor no conoce sigue cayendo en «No tienes acceso.»

### D.6 Personas por aprobar

**Qué existe hoy: nada** (ni web ni teléfono). **Qué se construye primero: la web `/personas`** (S5), porque los
residentes usan la web hoy y es donde ya viven `/avisos` y `/oficina`; el teléfono (P3) después, como una fila en Avisos.

```
┌────────────────────────────────────────┐   (web, el mismo contenido en el teléfono)
│ Personas por aprobar · 2               │
│ Código de la obra: K7P-2QX   CAMBIAR   │ respaldo para quien no tiene lugar
├────────────────────────────────────────┤
│ ╭────────────────────────────────────╮ │
│ │ Juan Pérez                         │ │
│ │ Cédula terminada en 7890 · Solé    │ │
│ │ Dice ser: Almacenista              │ │
│ │ Hace 20 min                        │ │
│ │ ( Almacenista ▾ )                  │ │ el aprobador puede cambiarlo
│ │ ( APROBAR ▸ )   ( NO ES DE AQUÍ )  │ │
│ ╰────────────────────────────────────╯ │
│ ╭────────────────────────────────────╮ │
│ │ Luis Gómez · CAMBIO DE TELÉFONO    │ │ etiqueta lima; texto: «Ya tenía un teléfono.
│ │ Cédula terminada en 1204           │ │  Aprueba si Luis te lo confirmó.»
└────────────────────────────────────────┘
```

El residente solo ve las solicitudes de **su** obra y solo puede dar `almacenista`; la oficina (`admin`) ve todas, las más
viejas de 48 h primero, y da `residente` y `sst`. Cuando se aprueba: «Aprobado» y la tarjeta se va.

### D.7 Persona de oficina (con correo)

Inicio → «Soy de la oficina» → la pantalla de correo y contraseña de hoy (`src/onsite/auth/SignInScreen.tsx`), sin cambios;
«¿Olvidaste…?» sigue (`recover`). No aparece nada de esto en el flujo de campo ni en la franja.

### D.8 Enlace perdido o teléfono nuevo

Teléfono nuevo / reinstalado: la persona inscribe su cara (asistencia), marca, ve la franja y activa. Como la cédula ya tiene
cuenta, el reclamo se crea como `cambio_de_telefono` **sin que la persona lo note**; ve A2 «Esperando aprobación» y su
residente ve la etiqueta CAMBIO DE TELÉFONO (D.6). Teléfono viejo vivo: «Tu cuenta se pasó a otro teléfono. Puedes marcar
asistencia como siempre.»

### D.9 Sin señal en cada paso

| Paso | Con señal | Sin señal |
| --- | --- | --- |
| Marcar asistencia | Igual | Igual (sin cambios) |
| Activar mi cuenta (primera vez) | Sí | **No se puede**; la pantalla lo dice y deja marcar. No hay cola: el enlace exige un sí del servidor |
| Esperando aprobación | «Preguntar otra vez» | «Sin señal. Preguntamos cuando vuelva.» |
| Abrir la casa, grabar y guardar el reporte | Igual | **Funciona**: sesión en el llavero, casa desde caché, reporte a la bandeja |
| Enviar la bandeja | Sale sola | Espera, y el contador de la bandeja lo dice (hoy) |
| Renovar el token | Solo | Se aplaza; no cierra la sesión (`refresh.post.ts:31-35`: sin señal es 503, nunca 401) |
| Aprobar (el residente) | Sí | No; aprobar necesita el servidor |

---

## E. Roles

**Hoy en el código:** `UserRole` = `admin`, `coordinador`, `calidad`, `lider_regional`, `residente`, `tecnico_oym`,
`sst`, `almacenista` (`web/app/types/user.ts:1-18`); `has_app_role()` los reconoce todos
(`20261202060000_reporting_roles.sql:26-32`).

| | Rol | ¿Lo puede pedir el reclamo? | ¿Quién lo aprueba? |
| --- | --- | --- | --- |
| Primera etapa | `residente` | Sí | Oficina (`admin`) |
| | `sst` | Sí | Oficina (`admin`) |
| | `almacenista` | Sí | Residente de esa obra, o la oficina |
| | `lider_regional`, `coordinador`, `calidad`, `admin`, `tecnico_oym` | **No** | Los pone el operador, como hoy (correo) |
| Después, con su consumidor (TV) | `trabajador` («Operario»), `vigilante` | Sí | Residente de la obra |

**Quien solo marca asistencia: queda sin cuenta.** Decisión: no se liga, no se aprueba nada, no se crea ninguna fila.
Es la gran mayoría y su asistencia no tiene nada que ver con esto; se le deja la franja callada. **Costo:** cuando el
registro de ingreso a granjas pida cuenta para todos (`terms_versions.covers_site_presence`,
`20261202000000_oym_role_terms.sql:39-42`; `presence:write` lo tienen todos), habrá que ligarlos. **La puerta queda abierta sin
construirla:** `claimable_role` es un `enum` al que se le agrega `trabajador`; `people`, `claim_account` y la pantalla A1 no cambian; solo se agregan
el rol en `UserRole`, sus permisos (`presence:write`, `usage:write`, `terms:accept`) y la tabla `site_crew` (§2.7). El rol `trabajador` **no** se puede
poner en `project_assignments` (da lectura y escritura de reportes por RLS, §2.7), y por eso su obra viviría en `site_crew`.

---

## F. Migración de lo que existe

- **Residentes con correo en producción.** Siguen igual: su cuenta, su rol en `app_metadata` y su obra no se tocan. Entran por
  «Soy de la oficina» (D.7). **Después**, con cédula: un residente con correo abre la app, marca, activa y manda un reclamo
  con `kind = nuevo` desde una cuenta que ya tiene rol: **no hace falta ni se permite** (`claim_account` rechaza cuentas con
  rol, salvo `traslado`); su paso a cédula es opcional y lo hace la oficina con `link_account_to_person(p_user_id, p_cedula_hmac)`
  (admin, P4): liga su cuenta de correo a la persona, sin crear una anónima. Nadie queda sin acceso en ningún momento.
- **Pantalla de correo.** `SignInScreen` queda, pero sale del camino de campo: el botón grande «Soy residente, almacenista o SST: entrar a reportar»
  (`src/shell/texts.ts:9`) cambia a «Activar mi cuenta» (D.1) y el correo pasa a «Soy de la oficina».
- **`src/shell`**: `entry.ts` no cambia su regla (con perfiles y sin sesión → asistencia, `entry.ts:14-28`); gana el destino
  `ShellRoute.CUENTA` (A1, A2, rechazada, retirada) y `LandingKind.ACCOUNT` (rol vacío + estado) en `access.ts:96-124`; `strip.ts`/`texts.ts`
  cambian el texto de la franja; `RootNavigator` suma las rutas. Nada de `src/facial/**`.
- **Camino 1.4.0.** La versión del `package.json` es 1.4.0 (`android/app/build.gradle:119`). 1.3.3 → 1.4.0 ya conserva
  perfiles, marcas y las abre sin cuenta (TC.13/A11 del plan anterior). Este diseño se publica **dentro de 1.4.x** sin
  nueva instalación de librerías nativas (cero paquetes de Google/Apple): la actualización no pide nada a nadie. El servidor
  manda hacia atrás: una 1.4.0 sin esta función ignora la franja y sigue igual.
- **Compatibilidad del servidor**: `native/login`, `native/refresh`, `native/logout` no cambian; `NativeClientConfig` gana
  `account: AccountStatus` (opcional para los clientes viejos).

---

## G. Protección de datos (Ley 1581 de 2012; BORRADOR para jurídica, no es asesoría legal)

- **La cédula es dato personal** (de identificación). No es dato sensible por sí sola; **la cara sí es biométrica y
  sensible** y **no entra a este diseño**: sigue solo en el teléfono, bajo la autorización v5 ya vigente.
- **Finalidad:** reconocer a la persona para darle acceso a sus funciones de reporte y relacionar sus reportes con ella y su obra.
- **Cómo se guarda:** HMAC con pimienta de servidor (§B.1) más los 4 últimos dígitos; nadie puede leer la cédula completa
  en la base ni quien aprueba. Se pierde la pimienta, se pierde el reconocimiento (no los reportes).
- **Qué ve el aprobador:** nombre, 4 últimos dígitos, empresa, obra. **Quién lo ve:** solo quien aprueba esa obra y la oficina.
- **Derechos y retiro:** consultar, corregir, suprimir; eliminar la cuenta desde la app (exigencia de las tiendas cuando la
  app crea cuentas) borra la fila anónima y deja `people` sin `user_id`; los reportes quedan en la empresa.
- **Borrador del texto** (reemplaza el de §2.9 en lo del correo):

> Autorizo a SOLENIUM S.A.S. a tratar mi nombre, mi número de cédula y la empresa y la obra donde trabajo para activar mi
> cuenta en Klima Onsite, darme acceso a sus funciones y relacionarla con mis reportes y avisos. Mi cédula se guarda de
> forma que nadie la puede leer; solo sirve para reconocerme. Mi cara sigue solo en este teléfono, como autoricé en la
> asistencia. Puedo consultar, corregir o pedir que se borren mis datos en {CORREO_DATOS}, eliminar mi cuenta desde la app,
> y quejarme ante la Superintendencia de Industria y Comercio. Política de tratamiento de datos: {URL_POLITICA}.

La versión y el SHA-256 quedan en `account_consent_versions` y cada reclamo guarda la versión aceptada (§2.9). La autorización
va **antes** de mandar el reclamo (casilla de A1). Jurídica decide si la cédula en HMAC sigue siendo «dato personal» (para
efectos de la ley: sí, porque se puede reidentificar con la pimienta) y el plazo de conservación.

---

## H. Plan: diez tareas, servidor primero y aditivo

**Orden de despliegue frente al instructivo de diciembre** (`web/docs/operacion.md:282`, «Despliegue de diciembre de 2026»):
producción tiene migraciones hasta `20261201000000`; el despliegue de diciembre lleva `20261202000000`–`20261202090000`. Las
migraciones de abajo (`20261203…`) **dependen** de `has_app_role`, `terms_versions` y `project_assignments` de esa tanda, así que
**van después del paso 5 («Después del despliegue») y antes del paso 7 («la app en los teléfonos del piloto»)** del instructivo,
cada una sola, en su transacción con `lock_timeout` de 3 s, sin `supabase db push` ni `apply_migration`. Se agrega al
instructivo un paso «10. Acceso por cédula» (tarea S1). El servidor nuevo es aditivo: no cambia ninguna ruta existente.

Formato: cada tarea es pequeña, con pruebas primero (`bun run test`, y `./scripts/test-db.sh` en las de base), `bun run lint`
y `bun run typecheck` en verde, y un commit.

### S1 — `web/`: personas, reclamos y aprobación (base) — **reemplaza TC.1**

- Archivos: crear `web/supabase/migrations/20261203000000_cedula_accounts.sql` y `web/supabase/tests/cedula_accounts.sql`;
  modificar `web/docs/ARCHITECTURE.md` (Roles y RLS, Modelo de datos) y `web/docs/operacion.md` (paso 10).
- Contenido: `people`, `account_claims` (con `requested_role claimable_role`, `kind`, `solarverso_id`), `project_join_codes`,
  `account_consent_versions`; RLS por operación en la misma migración (§2.7); funciones `claim_account`, `cancel_my_claim`,
  `my_account_status`, `pending_claims`, `approve_claim`, `reject_claim`, `join_code_for_my_project`, `rotate_join_code`
  (firmas de §2.7 con los cambios de §B); `approve_claim` escribe `raw_app_meta_data` (§A.6).
- Pruebas (`test-db.sh`): `an anonymous session without a role reads and writes nothing in any public table, runs no public
  function but the account ones and reads no storage object` (recorre catálogos); `a claim with a wrong code says so and
  with a right one never says whether the cédula exists`; `one pending claim per account, five a day, 25 per project`;
  `a resident approves only almacenista at a project of her terrain`; `only admin approves residente and sst`; `approving
  never overwrites an existing role`; `a cédula linked to another account makes a cambio_de_telefono claim and approving
  moves the link, empties the old role and ends its sessions`; `another resident and a role-less session cannot read
  pending claims`; `approve writes the role into auth.users` (si falla: Plan B, hook, y su prueba).
- Commit: `feat(db): personas y reclamos por cédula, aprobados por la obra`.
- **Dueño antes:** nada. **Después:** aplicar la migración (paso 10) y anotar el resultado de la prueba de `auth.users`.

### S2 — `web/`: la cuenta anónima del teléfono — **reemplaza TC.2; reduce TC.3**

- Archivos: crear `web/server/api/auth/native/device.post.ts`; modificar `web/server/utils/auth-api.ts` (+`.test.ts`),
  `web/server/utils/native-client.ts` (`account` en la configuración), `web/app/features/auth/types.ts`,
  `web/server/api/auth/native/native.test.ts`.
- Interfaces: `signUpAnonymous(event): Promise<SignInResult>`; `AccountStatus` como `enum` (`sin_reclamar`, `pendiente`, `activa`,
  `rechazada`, `desactivada`); `NativeClientConfig.account`.
- Pruebas: `device returns a session with an empty role and account sin_reclamar`; `device never sets a cookie and answers no-store`;
  `a Supabase refusal or outage answers 503, never 401`; `toUser never takes the role from user_metadata`; `endpoints.guard.test.ts` sigue verde.
- Commit: `feat(auth): cuenta anónima para el teléfono, sin rol y sin permisos`.
- **Dueño antes:** encender «Allow anonymous sign-ins», subir el límite de anónimas, crear la regla del WAF (resumen, filas 1, 2, 5).
  **Después:** probar con `curl` un `POST /api/auth/native/device` y confirmar que `GET /auth/v1/user` dice `is_anonymous: true`.

### S3 — `web/`: reclamar con cédula — **reemplaza TC.4**

- Archivos: crear `web/server/api/auth/native/claim.post.ts`, `web/server/api/auth/native/claim-status.get.ts`,
  `web/server/utils/cedula.ts` (+`.test.ts`), `web/server/utils/people-repository.ts`; modificar `web/nuxt.config.ts`
  (`cedulaPepper`, `claimRequiresCode`), `web/.env.example`, `web/README.md`, `web/app/features/auth/schemas.ts` (`ClaimSchema`).
- Pruebas: `the cédula is normalised to digits and never logged`; `the same cédula gives the same HMAC and another pepper another`;
  `claim answers 204 whatever the database knows`; `a wrong code answers 400 with its message`; `a session with a role cannot claim
  but can transfer`; `without the consent version it is refused`; `with NUXT_CLAIM_REQUIRES_CODE a solarversoId alone is refused`; `without a pepper the route answers 503 and stores nothing`.
- Commit: `feat(auth): reclamar la cuenta con la cédula del perfil y la obra del lugar`.
- **Dueño antes:** `NUXT_CEDULA_PEPPER` en Vercel (resumen, fila 3), con respaldo. **Después:** nada.

### S4 — `web/`: roles, permiso y aprobar — **reemplaza TC.5**

- Archivos: crear `web/server/api/people/claims.get.ts`, `…/claims/[id]/approve.post.ts`, `…/claims/[id]/reject.post.ts`,
  `web/server/api/people/join-code.get.ts`, `join-code.post.ts` y sus pruebas; modificar `web/app/config/permissions.ts` (`people:approve`
  para `admin`, `lider_regional` y `residente`; ninguna otra), `web/app/config/permissions.test.ts`.
- Pruebas: `people:approve is held by admin, regional leader and resident only`; `every new handler calls requirePermission`
  (el guardia, `endpoints.guard.test.ts`); `approve answers 403 to a role-less session`; `approve refuses a role outside claimable_role` (400 por esquema).
- Commit: `feat(auth): aprobar personas por obra`.

### S5 — `web/`: «Personas por aprobar» — **reemplaza TC.7**

- Archivos: crear `web/app/pages/personas.vue`, `web/app/features/people/{components/PendingClaims.vue,services/people.ts,types.ts}` y pruebas;
  modificar `permissions.ts` (`'/personas': 'people:approve'`) y `FieldMenu.vue` (entrada «Personas por aprobar · n»).
- Pruebas: `a resident sees only her project's claims`; `approving removes the card and shows «Aprobado»`; `the page is denied without people:approve`.
- Commit: `feat(people): aprobar personas desde la web`.
- **Dueño después:** decirle a un residente de piloto que abra `/personas`.

### P1 — Teléfono: la sesión de cuenta y la puerta de identidad — **reemplaza TC.8; parte de TC.10**

- Archivos: crear `src/onsite/account/device-session.ts` (llama a `/device` una vez, guarda en el llavero con el almacén de `session-store.ts`),
  `src/onsite/account/claim-service.ts`, `src/shell/attendance-identity.ts` (§C.3), `src/onsite/account/texts.ts`, pruebas en
  `__tests__/onsite/` y `__tests__/shell/`; modificar `src/onsite/auth/auth-service.ts` (`signInAnonymous`, `account` en el perfil guardado),
  `__tests__/repo/module-boundaries.test.ts` (la excepción de un archivo), `__tests__/repo/forbidden-words.test.ts` (ninguna: los textos no deben necesitarla).
- Pruebas: `the device session is created once and stored in the Keychain`; `readLinkIdentity returns the current profile and never logs it`;
  `readLinkIdentity answers null without a mark of today when asked for a fresh face`; `module-boundaries allows exactly one file to reach the attendance services`; `no visible string trips the forbidden words`.
- Commit: `feat(onsite): sesión de cuenta anónima y puerta de lectura de la identidad de asistencia`.

### P2 — Teléfono: activar mi cuenta, esperar y abrir la casa — **reemplaza TC.9 y TC.10**

- Archivos: crear `src/onsite/account/{ClaimScreen.tsx,PendingScreen.tsx,claim.ts}`; modificar `src/shell/{entry.ts,strip.ts,texts.ts,EntryScreen.tsx,RootNavigator.tsx,types.ts}`,
  `src/onsite/auth/access.ts` (`LandingKind.ACCOUNT`), sus pruebas.
- Pruebas: `a phone with profiles and no session still opens on attendance`; `the strip says «¿Reportas en obra? Activa tu cuenta» only without a session`;
  `the claim screen needs a mark of today and says so`; `without signal the claim screen shows the offline notice and attendance stays reachable`;
  `a pending account lands on PendingScreen and can open attendance`; `an active account refreshes the session and lands on the home of its role`;
  `the office link «Soy de la oficina» opens the e-mail sign-in`.
- Commit: `feat(shell): activar la cuenta con la cédula del perfil, sin frenar nunca la asistencia`.
- **Primera rebanada completa aquí (S1–S5 + P1–P2).** **Dueño después:** probar con un teléfono real y un residente real (dos personas, un día).

### P3 — Teléfono: aprobar desde el teléfono — **reemplaza TC.11**

- Archivos: `src/onsite/people/{PendingClaimsScreen.tsx,people-service.ts}`, la fila en Avisos y el código en Mi cuenta, pruebas.
- Pruebas: `Avisos shows the pending count only to approvers`; `approving twice sends once`.
- Commit: `feat(onsite): aprobar personas desde el teléfono`.

### P4 — Cambios de teléfono y de obra, retirar y eliminar la cuenta — **reemplaza TC.6 y TC.12; completa el §B.5**

- Archivos: nueva migración `20261203010000_cedula_account_changes.sql` (`retire_person`, `delete_my_account`, `link_account_to_person`, `purge_unlinked_devices`),
  `web/server/api/people/[id]/retire.post.ts`, `web/server/api/auth/native/delete-account.post.ts`, `web/public/eliminar-cuenta.html`, `src/onsite/account/DeleteAccountSheet.tsx`.
- Pruebas: `retire ends role and sessions`; `delete-account removes the anonymous row and keeps the reports`; `a transfer moves the assignment and keeps the role`;
  `purge never deletes an account with a role or a person`.
- Commit: `feat(auth): cambio de teléfono, traslado, retirar y eliminar la cuenta`.

### P5 — La base instalada: actualizar sin perder nada — **reemplaza TC.13**

- Archivos: `docs/klima-onsite/2026-12-01-plan.md` Apéndice A (A11–A13), `__tests__/shell/upgrade.test.ts`.
- Pruebas/chequeo en teléfonos: 1.3.3 con 2 perfiles y 3 marcas sin enviar → 1.4.x: abre en el Login de la asistencia, las marcas salen solas, la franja
  aparece; activar → esperando aprobación → marcar sigue sin señal; aprobado → la casa; «Salir de esta cuenta» no borra perfiles ni marcas.
- Commit: `test(app): actualizar con el acceso por cédula sin perder perfiles ni marcas`.

### Qué tareas del plan anterior mueren o cambian

| Del plan anterior (§2.10) | Aquí |
| --- | --- |
| **TC.0** spike de Google y Apple | **Muere**: ninguna librería nativa nueva |
| **TC.2** entrar con Google o Apple | **Muere**; la ruta nueva es S2 (`/device`) |
| **TC.8** sesión con Google y Apple en el teléfono | **Muere**; lo cubre P1 |
| TC.1, TC.4, TC.5, TC.7 | S1, S3, S4, S5 (con los cambios de §B y §E) |
| TC.3 (configuración sin sesión, bandera `accountNudge`) | Se **reduce** a `account` en la configuración (S2); la bandera ya no hace falta |
| TC.6, TC.12 | P4 |
| TC.9, TC.10, TC.11, TC.13 | P2, P1+P2, P3, P5 |

---

## I. Riesgos y decisiones del dueño

| # | Riesgo / decisión | Recomendación |
| --- | --- | --- |
| I.1 | **«En revisión» choca con la regla de palabras** (`revis`, `forbidden-words.ts:29`); «Vigilante» (`vigila`) también | Usar «Esperando aprobación» / «Preguntar otra vez». Cambiar la regla solo si el dueño lo decide |
| I.2 | **Una cédula no es secreta**: quien la sabe puede pedir un enlace o un cambio de teléfono | La aprobación humana lo cubre; el aprobador debe conocer a la persona; el teléfono verdadero pierde la sesión y lo nota. Retirar es inmediato. No es seguridad biométrica y no se vende como tal (§C.1) |
| I.3 | Cara fresca al activar (marca de hoy) vs nunca vs cada día | **Al activar, con la marca de hoy**; nunca por reporte ni sin señal. Si el dueño quiere más, una cara nueva por día para ver la casa exige abrir el módulo y **retrasa el reporte**: no recomendado |
| I.4 | Una persona, un teléfono | Valor por defecto. Dos teléfonos = tabla de dispositivos (una tarea en S1 si se pide ahora) |
| I.5 | Abuso de la ruta abierta (cuentas basura, reclamos basura) | Límite en el WAF + topes de §A.3 + limpieza §A.4. Si hay abuso real, atestación de Play Integrity (una tarea nueva, no ahora) |
| I.6 | **El rol por función definer puede no poder escribir `auth.users` en el servicio alojado** | Se prueba en S1 antes de fusionar; Plan B es el *hook* de acceso (un interruptor del dueño en Authentication › Hooks) |
| I.7 | Obra por el lugar elegido, sin código: spam de reclamos a obras ajenas | Con topes y «No es de aquí»; `NUXT_CLAIM_REQUIRES_CODE=true` la cierra sin publicar versión |
| I.8 | Perder la pimienta | Respaldo en el gestor de secretos; costo: reenlazar a todos (reclamo nuevo) |
| I.9 | La excepción a los límites de módulos (shell lee la cédula del perfil) | Una función, un archivo, una prueba (§C.3). Si el dueño la rechaza, la cédula se teclea y se pierde el atado al perfil |
| I.10 | El teléfono compartido liga solo a una persona | Aceptado: quien reporta tiene su teléfono; los demás perfiles marcan igual |

### Lo que bloquea o limita este diseño en el código de hoy

1. `__tests__/repo/module-boundaries.test.ts:132-148,223` prohíbe que `src/shell` lea los servicios de la asistencia: precargar la cédula
   exige editar esa prueba (no el módulo).
2. Ninguna función escribe hoy `raw_app_meta_data`; el diseño depende de que una función definer pueda hacerlo en Supabase alojado (I.6).
3. `test-support/forbidden-words.ts:27,29` impide «En revisión» y «Vigilante».
4. No existen `people`, reclamos, códigos de obra ni «Personas por aprobar»: todo es nuevo (S1, S5).
5. El instructivo de diciembre aún no está aplicado en producción: las migraciones de aquí no pueden ir antes.
