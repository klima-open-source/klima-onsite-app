# Inventario hablado: conectar la plataforma de inventarios

Para **Edgar y Camilo**. Rama aparte `inventario-hablado`, no incluida en la entrega. Todo «Inventario hablado» funciona de punta a
punta dentro de esta app y su base; lo único que falta es **avisarle a la plataforma de inventarios de la empresa**, que todavía no
está conectada. Esa conexión es **una sola costura**: un archivo.

> `web/server/utils/inventory-connector.ts` — lleva arriba un bloque de comentarios escrito para ustedes, con todo esto en detalle.
> Para ver cada punto que les toca: `grep -rn "TODO(edgar-camilo)"`.

## Cómo funciona hoy

1. El almacenista toca **Dictar movimientos** y habla: «llegaron 40 paneles, salieron 12 para la mesa 3, devolvieron 2 rollos de cable».
2. La grabación sale con la bandeja de salida del teléfono (sin señal espera; es de **la persona**, nunca de otra) a
   `POST /api/inventory/dictations`. El servidor la **reclama** (una petición a la vez, hasta 3 intentos), la transcribe (Groq, el mismo paso de los reportes) y Claude la lee con **su propio
   esquema tipado** (`web/app/features/inventory/extraction.ts`): movimientos de cuatro tipos, unidades de un conjunto cerrado, y una
   cantidad solo si **alguien la dijo** (un número que el modelo ponga y que no esté en lo dictado se descarta: «unos paneles» queda
   sin cantidad). Eso se guarda como **propuestas** y **la transcripción se borra en la misma transacción** (mientras no se lee, solo la
   ve su autora y un admin; el audio nunca se guarda). Si tras 3 intentos no se pudo leer, la grabación se da por leída sin propuestas
   (`unreadable_reason`), sale de la cola del teléfono y este dice «No pudimos entender esta grabación. Díctala de nuevo.». El modelo no confirma nada.
3. En «Esto fue lo que entendí» la persona edita, descarta y **confirma** (`POST /api/inventory/confirmations`). Lo confirmado no se
   edita nunca: una corrección es un `ajuste` nuevo. El saldo (`inventory_balances`) cuenta solo lo confirmado.
4. **Después de responderle**, un barrido entrega a la plataforma **toda la cola** que siga sin enviar (de todas las obras y de todas las
   personas). Eso es lo que van a conectar.

## Qué hay que hacer (en este orden)

1. **Implementar `InventoryConnector`** en `web/server/utils/inventory-connector.ts` (hay un esqueleto comentado, `PlatformConnector`):
   - `pushMovement(movement: MovementToPush): Promise<PushResult>`: manda un movimiento **confirmado**.
   - `findItem?(query)`: opcional, para proponer el SKU de un artículo nuestro.
2. **Cambiar lo que devuelve `inventoryConnector(event)`**: si hay credenciales, `new PlatformConnector(...)`; si no, el
   `NotConfiguredConnector` de hoy. Es la única función que se toca para conectar.
3. **Credenciales** en `runtimeConfig` **privado** (nunca `public`): descomentar `inventoryPlatformUrl` e `inventoryPlatformApiKey` en
   `web/nuxt.config.ts` y `NUXT_INVENTORY_PLATFORM_URL`, `NUXT_INVENTORY_PLATFORM_API_KEY` en `web/.env.example`; los valores reales,
   en el gestor de secretos del despliegue. Agreguen las dos (vacías) a `web/vitest.setup.ts`.
4. **Vincular los artículos**: llenar `inventory_item_links` (`project_id`, `item_key`, `platform_sku`), hoy vacía, solo admin. El
   barrido ya entrega el SKU de cada movimiento en `platformSku` (lo trae `inventory_pending_pushes`, que no deja salir nada más).
5. **Probar** con un doble (ver «Cómo se prueba») y, solo después, con la plataforma real en un entorno de prueba.

## Lo que recibe `pushMovement`

| Campo | Significado |
| --- | --- |
| `id` | uuid del movimiento. **Es la llave de idempotencia.** |
| `kind` | `entrada`, `salida`, `devolucion` (volvió al almacén: **suma**) o `ajuste`. |
| `adjustDirection` | `suma` / `resta`; solo un `ajuste` la trae. |
| `quantity` | Número **> 0**, hasta 3 decimales («media caja» = 0.5). El signo lo dan `kind` y `adjustDirection`. |
| `unit` / `unitOther` | `unidad`, `caja`, `rollo`, `metro`, `kilo`, `litro`, `bolsa`, `paquete`, `par` u `otro` (con las palabras dichas en `unitOther`). |
| `itemName` / `itemKey` | Lo dicho («paneles») y nuestra llave normalizada («panel»: minúsculas, sin tildes, singular). |
| `platformSku` | SKU de la plataforma para `itemKey` si está vinculado; `null` si no. |
| `place` / `note` | A dónde fue o de dónde vino («mesa 3»), y una nota. Pueden ser `null`. |
| `projectCode` / `projectName` | La obra. |
| `spokenAt` / `confirmedAt` | Cuándo se dictó y cuándo se confirmó (ISO 8601). |

## Lo que devuelve

| Resultado | Cuándo | Qué pasa |
| --- | --- | --- |
| `{ outcome: SENT, externalRef }` | La plataforma lo tiene. | `enviado`; la referencia queda en `external_ref`. No vuelve a pendiente. |
| `{ outcome: RETRY_LATER, error }` | Sin red, timeout, 5xx, 429. | `fallido`; se reintenta en la siguiente confirmación, hasta **5** intentos (`MAX_PUSH_ATTEMPTS`). |
| `{ outcome: REJECTED, error }` | La plataforma dijo que no y repetir no ayuda (4xx). | `fallido` con el tope ya cumplido: no se reintenta; lo ve la oficina en `/inventario`. |
| `{ outcome: NOT_CONFIGURED }` | Solo el conector de hoy. | `no_configurado`; no gasta intentos. |

`error` es corto y **seguro** (hasta 300 caracteres): se guarda y lo ve la oficina. Sin secretos, sin tokens, sin nombres de personas.
Si `pushMovement` lanza, se trata como `RETRY_LATER` y se registra: nunca rompe nada.

## Idempotencia

Un envío puede llegar a la plataforma y perderse la respuesta; el siguiente intento manda **el mismo `id`**. Mándenlo como llave de
idempotencia (cabecera `Idempotency-Key` o el campo de id externo de la plataforma) y traten «ya existe con ese id» como **éxito**
(`SENT` con la referencia que ya tenía). Si la plataforma no ofrece idempotencia, busquen por `id` antes de crear. Un reintento **no
debe duplicar** el movimiento.

## Cuándo se dispara

La cola es **de todos**, no de quien confirma (`pushPendingMovements`, `web/server/utils/inventory-sync.ts`):

- **Qué toma:** cada movimiento `confirmado` en `pendiente`, `fallido` o `no_configurado` con menos de 5 intentos (`MAX_PUSH_ATTEMPTS`), de
  cualquier obra y de cualquier persona (también de quien ya no confirma, fue retirada o se movió), del más viejo al más nuevo, en tandas
  de 20 (`PUSH_BATCH_SIZE`) y con un presupuesto total de 60 s (`PUSH_SWEEP_BUDGET_MS`); lo que no alcance espera al siguiente barrido.
- **Con qué sesión:** la del **robot de recordatorios** (como las publicaciones y los barridos que ya hay), nunca `service_role`. La base
  solo deja escribir el estado del envío (`external_*`) al robot y a un admin, por `record_inventory_push`; **ninguna persona** puede
  marcar su propio movimiento como enviado ni gastar sus intentos.
- **Cuándo corre:** después de la respuesta de **cualquier confirmación** (`afterResponse`, el patrón de Discord). **No hay un cron diario**:
  el repo no tiene ninguna ruta programada que le corresponda (`oym-sweep` es de las visitas O&M). Si lo quieren, es una ruta nueva en
  `server/routes/cron/` con `isScheduler` y una línea en `vercel.json` que llame a `pushPendingMovements(event)`.
- **Sin plataforma conectada** (`configured = false`, hoy): el barrido **no hace nada y no marca nada**; lo confirmado queda `pendiente`.
  En el momento en que la fábrica devuelva un conector real (`configured = true`), el siguiente barrido recoge **todo** lo
  `pendiente`, `fallido` o `no_configurado` bajo el tope. No hay nada que migrar a mano.
- **Reabrir un fallo final:** un `fallido` con 5 intentos (o un rechazo final) no se reintenta solo. Un admin lo reabre con **«Reintentar»**
  en `/inventario` (`reopen_inventory_push`): vuelve a `pendiente` con los intentos en cero y queda anotado en `inventory_push_events`
  (quién y cuándo). Solo un admin, y solo un `fallido`.

## Cómo se prueba

Con un doble, **nunca** contra la plataforma real. `fakeConnector` en `web/server/utils/inventory-sync.test.ts` devuelve el
`PushResult` que le digan y guarda lo que recibió: cópienlo. Para su clase, una prueba con `fetch` simulado (`vi.stubGlobal`) que
compruebe la cabecera de idempotencia y que cada código HTTP lleve al resultado correcto (éxito, reintentable, final, ya existe).

## Qué no hacer

- **Nunca** bloquear la confirmación del almacenista por la plataforma: el envío va después de la respuesta y un fallo allí no cambia lo
  que la persona confirmó. No hagan `await` del envío dentro del handler.
- **Nunca** usar la `service_role` de Supabase. El conector no habla con la base: solo con la plataforma; lo que se guarda lo guarda
  `inventory-sync.ts`, con la sesión del robot.
- **Nunca** reintentar sin tope ni pausa dentro de `pushMovement`: un intento, un resultado.
- **Nunca** escribir en el registro lo que la persona dijo.
- **Nunca** editar un movimiento confirmado (la base lo impide): una corrección es un `ajuste` nuevo.

## Lo que queda abierto, para ustedes

- **Un barrido diario aparte**, si quieren uno (ver «Cuándo se dispara»): hoy el barrido corre tras cada confirmación de cualquiera.
- **Con un conector real de 10 s de plazo**, una tanda de 20 en serie puede tardar 200 s dentro de una función ya respondida: miren el
  límite de `waitUntil` de Vercel al conectar y ajusten `PUSH_BATCH_SIZE` / `PUSH_SWEEP_BUDGET_MS`.
- **Quién ve qué en `/inventario`:** hoy solo el administrador; el filtro «sin enviar» muestra lo `pendiente`, `fallido` y `no_configurado`.
- **Sentido de `devolucion`:** hoy es «volvió al almacén» (suma). Si la plataforma la entiende como devolución a proveedor, se traduce
  en `pushMovement`, no en nuestros datos.

## Dónde está cada cosa

| Qué | Dónde |
| --- | --- |
| La costura | `web/server/utils/inventory-connector.ts` |
| Quien llama al conector y guarda su respuesta | `web/server/utils/inventory-sync.ts` |
| Datos, RLS, saldo, la cola del envío | `web/supabase/migrations/20261203040000_inventory.sql` |
| Lectura tipada de lo dictado | `web/app/features/inventory/extraction.ts`, `web/server/utils/inventory-review.ts` |
| Rutas | `web/server/api/inventory/` |
| Consultas | `web/server/utils/inventory-repository.ts` |
| Lista de la oficina | `web/app/pages/inventario.vue` (`/inventario`, permiso `inventory:sync`) |
| Teléfono | `src/onsite/inventory/` (la cola de grabaciones vive en `onsite.db`, por persona) |
