# ADR-0001 — Stack de Klima Onsite

Fecha: 2026-11-28 · Estado: aceptado

## Contexto

Los residentes reportan hoy a mano en Discord, cada uno con su formato; solo algunos reportan a
diario y nadie a mediodía. Se necesita una app de teléfono que funcione sin señal, capture GPS,
fotos y audio, guarde en base de datos y publique en el hilo de Discord de cada proyecto.

## Decisión

- **Frontend:** Nuxt + TypeScript + Tailwind + shadcn, desde la plantilla oficial.
- **Backend:** rutas de Nuxt (`server/api/`) + Supabase. Aplica la segunda fila del árbol del
  ADR-0001 de calidad: hay un secreto (el token del bot de Discord) y una integración que no pueden vivir
  en el cliente, y no hay procesos largos, crons ni colas.
- **Publicación en Discord:** con la API de Discord, como el bot de la empresa (Edubot), usando su
  token y el id del hilo de cada proyecto.

## Alternativas descartadas

- **Django:** no hay nada que corra sin un usuario esperando. Se reevalúa cuando se pidan
  recordatorios o el resumen semanal automático, que sí son trabajo programado.
- **Supabase directo desde el navegador:** dejaría el token del bot en el cliente.
- **Publicar a través de la API HTTP de Edubot:** acepta un archivo por llamada y no había una
  llave válida para producción. Con el token del bot, texto, fotos y audio van en un solo mensaje.
- **Webhook por hilo:** los hilos de un foro no tienen webhooks propios.
- **App nativa:** más costo de distribución; la PWA cubre cámara, micrófono, GPS y uso sin red.

## Desviaciones y decisiones propias

1. **Dependencia nueva: `@vite-pwa/nuxt`.** La plantilla no trae nada para funcionar sin red.
2. **La autenticación de la plantilla apunta a Supabase Auth por REST**, editando solo
   `server/utils/auth-api.ts`, como prevé la plantilla. Se añadió renovación del token.
3. **Sin `@supabase/supabase-js`.** PostgREST y Storage se llaman con `$fetch` desde
   `server/utils/supabase.ts`, con el token del usuario. Menos dependencias y un solo punto.
4. **Inicio de sesión con Google deshabilitado.** El flujo de la plantilla no es el de Supabase;
   `signInWithGoogle` responde 501 y la bandera queda apagada.
5. **Las migraciones son SQL escrito a mano** en `supabase/migrations/`: Supabase no tiene
   `makemigrations`. Se prueban con `scripts/test-db.sh`.
6. **`crew` es `jsonb`.** El personal se lee entero y no se consulta por campo.
7. **Dos errores de tipos preexistentes** en `app/components/gandalf/` (importan
   `lucide-vue-next`, que la plantilla no instala). Es código vendido; no se tocó.

## Actualización 2026-11-29

- **Discord:** se publica con el token del bot de la empresa (Edubot) contra la API de Discord, un
  solo mensaje diario por residente y proyecto, con el cierre.
- **Solarverso:** integración de solo lectura con una cuenta de servidor. Hoy es la cuenta personal
  de quien administra el proyecto; debe reemplazarse por una cuenta de servicio.
- **Pendiente frente a los lineamientos de Unergy (L1, L2):** datos y autenticación viven en
  Supabase. El destino natural de los reportes es Solarverso (dueño del cronograma) o un servicio de
  Unergy, y el login debe pasar por el sistema de autenticación central. La app concentra el acceso a
  Supabase en `server/utils/auth-api.ts`, `supabase.ts` y `reports-repository.ts` para que la
  migración toque solo esos archivos.
