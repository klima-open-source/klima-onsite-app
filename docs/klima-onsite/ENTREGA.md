# Entrega al equipo de desarrollo de Solé — Klima Onsite

**Fecha:** 2 de diciembre de 2026 · **Rama:** `entrega` · **Repositorio:** `klima-open-source/klima-onsite-app`

Este documento es lo primero que hay que leer. Dice qué está construido, qué está probado y con qué, qué no, y por
dónde empezar. Nada de esta rama está desplegado en producción.

## En una frase

Una sola app nativa (React Native) para la gente de obra: marca asistencia con el rostro (el módulo que ya existía,
sin tocar) y envía los reportes diarios por audio. Entra con cédula y PIN. La oficina administra desde la web.

## Qué hay en la rama

| Pieza | Dónde | Estado |
| --- | --- | --- |
| Asistencia por rostro | `src/facial/**` | Sin cambios. Congelado: solo arreglos de errores |
| Reportes, casas por rol, jornada, avisos, mi registro | `src/onsite/**`, `src/shell/**`, `src/ui/**` | Construido y revisado; unido en `main` desde el 2 de diciembre |
| Aspecto visual (tokens de `@klima-ds/tokens`) | `src/ui/**` | Construido; revisión visual solo en emulador |
| Entrar con cédula y PIN (app) | `src/onsite/auth/**` (leer su `README.md`) | Construido esta noche; **sin revisión independiente** |
| Entrar con cédula y PIN (servidor) | `web/supabase/migrations/20261203000000_cedula_accounts.sql`, `web/server/utils/people-repository.ts`, `web/server/api/people/**`, `web/server/api/auth/native/**` | Construido esta noche; una revisión de seguridad con cinco hallazgos importantes **aún abiertos en esta rama** — ver «Revisión» |
| Página «Personas» e «Importar listado» | `web/app/features/people/**` | Construido esta noche; lógica probada, la página no se ha abierto en un navegador |
| Registro de llegada a la minigranja | `src/onsite/presence/**`, servidor `site_presence` | Construido y revisado. La parte con la app cerrada va apagada en release |
| Servidor de O&M, SST y almacenista, cinco puntos del audio | `web/**` | Construido y revisado |

No está en la rama: la ráfaga de ubicación al llegar (rama `geo-rafaga`, con una ronda de arreglos pendiente).

## Cómo correrlo

```sh
npm ci
npm run verify -- --db      # lint, tipos y pruebas de la app y del servidor, más las pruebas de acceso contra un Postgres local
npm start                   # Metro
npm run android             # compilación debug
```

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

El 2 de diciembre, sobre el commit `f20c476`, `npm run verify -- --db` terminó en verde: 1901 pruebas de la app, las del
servidor y la web (125 archivos), y las comprobaciones de acceso contra el Postgres local.

## Por dónde empezar: identidad

Es lo más nuevo, lo más delicado y lo menos revisado. Antes de desplegarlo necesita una revisión propia de ustedes.

**El modelo.** El teléfono crea una cuenta anónima de Supabase, sin rol. El rol sale de la tabla `people`, nunca de lo
que mande el cliente. La cédula solo existe en el servidor como huella (HMAC con una clave secreta,
`NUXT_CEDULA_PEPPER`). Un residente (a sus almacenistas) o la oficina registra a la persona y le da una clave temporal de
un solo uso; la persona entra con cédula y clave y elige un PIN de 4 a 8 números. En el día a día entra con el rostro; el
PIN solo se pide en un teléfono nuevo. Todo está detrás del interruptor `cedula_access_enabled`, apagado por defecto.

**Revisión.** Una revisión de seguridad (hecha por un modelo, no por una persona) encontró cinco problemas importantes y
ninguno crítico. **Esta rama todavía los tiene.** Los arreglos se están haciendo en la rama `cedula` y llegan aquí en un
commit posterior; si no ven un commit «ronda 1» de identidad en el historial, siguen abiertos:

1. El bloqueo por intentos se reinicia solo después del bloqueo de 24 horas (unos 11 intentos diarios en vez de 3).
2. Carreras: retirar o restablecer a una persona mientras entra o activa en paralelo puede dejarla con obra, o dejar
   viva una clave temporal vieja.
3. Quien sepa una cédula puede bloquear a esa persona fallando a propósito; la clave temporal y el PIN comparten contador.
4. Las funciones `precheck_*` las puede llamar `anon` y hacen un bcrypt por llamada: se puede saturar la base.
5. Un PIN de 4 números con la cédula conocida no tiene un tope total de intentos, y `pin_hash` no mezcla la clave
   secreta del servidor.

La decisión para arreglarlos: bloquear primero al teléfono que falla (3 intentos), un tope total de 10 fallos por
persona hasta que le restablezcan el acceso, contadores separados para clave y PIN, quitar `anon`, y calcular en la ruta
un HMAC con la clave secreta antes del bcrypt. Límite que queda: quien sepa una cédula puede obligar a esa persona a
pedir que le restablezcan el acceso.

La app de identidad (`src/onsite/auth/**`) no tuvo revisión independiente.

**Lo que no se pudo comprobar sin el Supabase alojado:** que `pgcrypto` esté en el esquema `extensions`; el inicio de
sesión anónimo y sus códigos de error; el límite de creación de cuentas anónimas; renovar y cerrar una sesión anónima
real.

**Pendiente de diseño, sin construir:** unir la cédula de los residentes que hoy entran a la web con correo y contraseña
con su cuenta actual, para que conserven obra e historial. La importación crea personas nuevas; no las une.

## Base de datos y despliegue

- Producción tiene las migraciones hasta `20261201000000_site_groups` (comprobado el 2 de diciembre, 8:11 p. m.).
- `web/docs/operacion.md`, sección «Despliegue de diciembre de 2026», es el único instructivo. `web/scripts/apply-december.sh`
  aplica sus 14 migraciones una por una; está ensayado contra una copia local, no contra producción. Al escribir esto no se había corrido contra producción.
- `20261203000000_cedula_accounts` **no** hace parte de ese despliegue. Va después de la revisión de identidad.
- `20261130130000_drop_legacy` no se aplica todavía.
- Nunca `service_role`. Nunca `supabase db push` ni `apply_migration` (no ponen el tiempo de espera de candados).

## Decisiones tomadas que conviene conocer

- El flujo y el orden de las pantallas los aprobó el dueño: casa con tarjetas, la acción principal arriba, sin barra
  inferior. Lo que se puede pulir es el aspecto, no el flujo.
- Los datos biométricos nunca salen del teléfono. El servidor nunca recibe coordenadas de una persona: solo el hecho de
  la llegada o la salida.
- Ningún texto visible habla de vigilancia, alertas ni de qué dispara una revisión.
- Trabajador de obra, conductor y vigilante no reportan: solo asistencia.

## Lo que falta, en orden sugerido

1. Revisar identidad (migración `20261203…`, repositorio de personas, rutas, `src/onsite/auth/**`).
2. Probar en un teléfono Android real contra un Supabase de pruebas: primera vez, entrar, PIN equivocado, bloqueo,
   teléfono nuevo, sin señal.
3. Texto de consentimiento del área legal: faltan `{CORREO_DATOS}` y `{URL_POLITICA}`. Mientras falten, «Primera vez»
   muestra «Se abre pronto».
4. Fuente Montserrat (no está empaquetada) y comparar contra el Figma «app Solé», al que este trabajo no tuvo acceso.
   `@klima-ds/icons-react` es SVG para web; no sirve en React Native tal cual.
5. Compilar iOS por primera vez.
6. Decidir la transición de los residentes actuales a cédula.
7. Terminar o descartar `geo-rafaga`.

## Lo que el dueño todavía debe decidir o hacer

- Activar el inicio de sesión anónimo en Supabase y fijar su límite; crear y custodiar `NUXT_CEDULA_PEPPER`.
- Agregar al listado de personal el código de obra de cada persona, y decidir si los ingenieros de proyectos reportan.
- Confirmar el festivo del 9 de julio en el conteo de reportes a tiempo y los 15 días de gracia de `can_report_in`.
- Las condiciones previas de los cinco puntos del audio (instructivo, paso 1.1).

## Dónde está cada cosa

- Diseño y decisiones: `docs/klima-onsite/` (el plan con su «Estado al 2 de diciembre», el acceso por cédula, la
  investigación de usabilidad).
- Arquitectura del servidor: `web/docs/ARCHITECTURE.md`. Operación: `web/docs/operacion.md`.
- Las capturas del emulador de las pantallas nuevas no estaban listas al escribir esto.
