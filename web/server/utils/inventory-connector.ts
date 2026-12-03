/**
 * ╔══════════════════════════════════════════════════════════════════════════════════════════════════════════════╗
 * ║  LA COSTURA CON LA PLATAFORMA DE INVENTARIOS — para Edgar y Camilo                                           ║
 * ╚══════════════════════════════════════════════════════════════════════════════════════════════════════════════╝
 *
 * Todo «Inventario hablado» funciona de punta a punta dentro de esta app y su base: el almacenista dicta, el
 * servidor propone movimientos, él confirma, y lo confirmado queda guardado (`inventory_movements`). Lo ÚNICO que
 * falta es avisarle a la plataforma de inventarios de la empresa, que todavía no está conectada. Esa conexión es ESTE
 * archivo y nada más: hoy `inventoryConnector(event)` devuelve un `NotConfiguredConnector` que marca cada movimiento
 * `no_configurado` y no hace ninguna llamada. Cuando conecten la plataforma, se cambia lo que devuelve esa función.
 * Buscar `TODO(edgar-camilo)` en todo el repo para ver cada punto que les toca.
 * (La versión corta y el paso a paso están en `web/docs/inventario-conector.md`.)
 *
 * QUÉ HAY QUE IMPLEMENTAR
 *   Una clase que cumpla `InventoryConnector`: `pushMovement(movement)`, y si la plataforma lo permite, `findItem(query)`.
 *   Al final de este archivo hay un esqueleto comentado (`PlatformConnector`) listo para completar.
 *
 * QUÉ RECIBE `pushMovement` — `MovementToPush`, un movimiento YA CONFIRMADO por la persona (nunca una propuesta):
 *   - `id`            el id del movimiento (uuid). ES LA LLAVE DE IDEMPOTENCIA (ver abajo).
 *   - `kind`          `entrada` (llegó), `salida` (se sacó), `devolucion` (volvió al almacén: SUMA al stock) o
 *                     `ajuste` (corrección; ver `adjustDirection`).
 *   - `adjustDirection` `suma` | `resta`; solo un `ajuste` la trae, los demás null.
 *   - `quantity`      número > 0, hasta 3 decimales («media caja» = 0.5). La cantidad es SIEMPRE positiva: el signo
 *                     lo dan `kind` y `adjustDirection`, nunca un número negativo.
 *   - `unit`          `unidad|caja|rollo|metro|kilo|litro|bolsa|paquete|par|otro`; con `otro`, `unitOther` trae las
 *                     palabras dichas («cuñete»).
 *   - `itemName`      el artículo tal como se dijo («paneles»). Para humanos; no lo usen para buscar.
 *   - `itemKey`       el artículo normalizado («panel»): minúsculas, sin tildes, en singular. NUESTRA llave.
 *   - `platformSku`   el SKU de la plataforma para ese `itemKey`, si alguien ya lo vinculó (ver «DÓNDE VA EL MAPEO»);
 *                     null si no hay vínculo todavía: decidan si ahí se rechaza o se busca con `findItem`.
 *   - `place`         a dónde fue o de dónde vino, en las palabras dichas («mesa 3»); null si no se dijo.
 *   - `note`          nota libre; null casi siempre.
 *   - `projectCode` / `projectName`  la obra («0054», «Magangué Occidente»).
 *   - `spokenAt`      cuándo se dictó (ISO 8601). `confirmedAt`: cuándo la persona lo confirmó.
 *
 * QUÉ DEVUELVE `pushMovement` — `PushResult`. NUNCA debe lanzar para un fallo esperado; devuelva uno de estos:
 *   - ÉXITO              `{ outcome: PushOutcome.SENT, externalRef }`: la plataforma lo tiene. `externalRef` es su
 *                        identificador (se guarda en `external_ref`; sirve para auditar). Un movimiento enviado no
 *                        vuelve a pendiente: la base lo impide.
 *   - FALLO REINTENTABLE `{ outcome: PushOutcome.RETRY_LATER, error }`: sin red, timeout, 5xx, 429. Se vuelve a
 *                        intentar en la siguiente confirmación de la persona, hasta `MAX_PUSH_ATTEMPTS` (5) intentos.
 *   - FALLO FINAL        `{ outcome: PushOutcome.REJECTED, error }`: la plataforma dijo que NO y repetir no ayuda
 *                        (4xx: artículo desconocido, cantidad inválida). No se reintenta; queda `fallido` en la
 *                        lista de la oficina (`/inventario`, filtro «sin enviar») para que una persona lo mire.
 *   - SIN CONECTAR       `{ outcome: PushOutcome.NOT_CONFIGURED }`: solo para `NotConfiguredConnector`.
 *   `error` es un texto corto y SEGURO (hasta 300 caracteres): se guarda en `external_error` y lo ve la oficina. Sin
 *   secretos, sin tokens, sin URL con credenciales, sin nombres de personas.
 *   Si de todos modos `pushMovement` lanza, el servidor lo trata como `RETRY_LATER` y lo registra (nunca rompe nada).
 *
 * IDEMPOTENCIA — el id del movimiento es la llave
 *   Un reintento NO debe duplicar el movimiento en la plataforma. Un envío puede llegar a la plataforma y aun así
 *   perderse la respuesta; el siguiente intento manda el MISMO `id`. Mándenlo como llave de idempotencia (cabecera
 *   `Idempotency-Key`, o el campo `external_id` de la plataforma, según lo que ella ofrezca) y traten «ya existe con
 *   ese id» como ÉXITO (`SENT`, con la referencia que ya tenía). Si la plataforma no ofrece idempotencia, busquen
 *   primero por `id` (con `findItem` o su propia consulta) antes de crear.
 *
 * DÓNDE VAN LAS CREDENCIALES
 *   En `runtimeConfig` PRIVADO (nunca en `public`, nunca en el navegador), leídas con `useRuntimeConfig(event)` dentro
 *   de `inventoryConnector(event)`. Nombres propuestos (hoy comentados, descoméntenlos):
 *     - `nuxt.config.ts` → `runtimeConfig`:  `inventoryPlatformUrl: ''`  e  `inventoryPlatformApiKey: ''`
 *     - `.env.example`                       →  `NUXT_INVENTORY_PLATFORM_URL=`  y  `NUXT_INVENTORY_PLATFORM_API_KEY=`
 *   Valores vacíos = sin conectar (la fábrica devuelve `NotConfiguredConnector`). Los valores reales van en el
 *   gestor de secretos del despliegue, no en git. Agreguen también las dos claves a `vitest.setup.ts` (vacías).
 *
 * DÓNDE VA EL MAPEO ENTRE NUESTRA LLAVE Y EL SKU DE LA PLATAFORMA
 *   En la tabla `inventory_item_links` (project_id, item_key, platform_sku): hoy vacía, con RLS, solo la lee y la
 *   escribe un admin. El servidor ya resuelve el SKU de cada movimiento y lo entrega en `platformSku` (lo lee con
 *   la función `inventory_platform_skus`, que no deja salir nada más de la tabla). Poblar los vínculos es trabajo de
 *   ustedes: una pantalla de admin, o un script que use `findItem` para proponer el SKU de cada `itemKey`.
 *
 * CÓMO SE DISPARA EL ENVÍO (`server/utils/inventory-sync.ts`)
 *   - Después de CONFIRMAR: `POST /api/inventory/confirmations` responde a la persona y, DESPUÉS de la respuesta
 *     (`afterResponse`, el mismo patrón de la publicación en Discord), manda a la plataforma los movimientos
 *     confirmados de esa persona que sigan `pendiente`, `fallido` o `no_configurado`, con menos de
 *     `MAX_PUSH_ATTEMPTS` intentos, hasta `MAX_PUSHES_PER_CONFIRMATION` por vez, del más viejo al más nuevo.
 *   - Reintentos: el de lo `pendiente`/`fallido` ocurre en la SIGUIENTE confirmación (no hay cron). Si quieren un
 *     barrido propio, que sea una ruta de `server/routes/cron/` con su secreto, como las demás.
 *   - Lo que ya estaba `no_configurado` se reenvía solo cuando la fábrica devuelva un conector real: no hay nada que
 *     migrar a mano.
 *
 * CÓMO SE PRUEBA
 *   Con un doble de prueba, nunca contra la plataforma real: copien `fakeConnector` de
 *   `server/utils/inventory-sync.test.ts` (devuelve el `PushResult` que le digan y guarda lo que recibió) y escriban
 *   las pruebas de su clase igual: éxito, reintentable, final, idempotencia (el mismo `id` dos veces no duplica).
 *   Para la clase misma, una prueba con `fetch` simulado (`vi.stubGlobal`) que compruebe la cabecera de idempotencia.
 *
 * QUÉ NO HACER
 *   - NUNCA bloquear la confirmación del almacenista por la plataforma: el envío va después de la respuesta, y un fallo
 *     aquí jamás cambia lo que la persona ya confirmó. No hagan `await` del envío dentro del handler.
 *   - NUNCA usar la `service_role` de Supabase. El envío corre con el token de la propia persona; el conector no
 *     habla con la base: solo con la plataforma. Todo lo que se guarda lo guarda `inventory-sync.ts`.
 *   - NUNCA reintentar sin tope ni sin pausa dentro del propio `pushMovement`: un intento, un resultado.
 *   - NUNCA escribir en el registro (`logger`) lo que la persona dijo, ni cantidades junto a nombres de personas.
 *   - NUNCA editar un movimiento confirmado: una corrección es un `ajuste` nuevo.
 */
import type { H3Event } from 'h3'
import type {
  AdjustDirection,
  InventoryUnit,
  MovementKind,
} from '~/features/inventory/types'
import { logger } from '~/core/logger'

/** Lo que pasó con un envío. */
export enum PushOutcome {
  /** La plataforma lo tiene (también si ya lo tenía por este mismo `id`). */
  SENT = 'sent',
  /** Falló por algo pasajero: se vuelve a intentar en la siguiente confirmación, hasta el tope. */
  RETRY_LATER = 'retry_later',
  /** La plataforma lo rechazó y repetir no ayuda: no se reintenta; una persona lo mira. */
  REJECTED = 'rejected',
  /** No hay plataforma conectada todavía. */
  NOT_CONFIGURED = 'not_configured',
}

/** Un movimiento CONFIRMADO, tal como se lo entrega el servidor al conector. Los campos se explican arriba. */
export interface MovementToPush {
  /** La llave de idempotencia: el mismo `id` dos veces es el mismo movimiento. */
  id: string
  kind: MovementKind
  adjustDirection: AdjustDirection | null
  /** Siempre > 0: el signo lo dan `kind` y `adjustDirection`. */
  quantity: number
  unit: InventoryUnit
  unitOther: string | null
  itemName: string
  /** Nuestra llave normalizada del artículo. */
  itemKey: string
  /** El SKU de la plataforma para `itemKey`, si está vinculado en `inventory_item_links`. */
  platformSku: string | null
  place: string | null
  note: string | null
  projectCode: string
  projectName: string
  spokenAt: string
  confirmedAt: string
}

export type PushResult =
  | { outcome: PushOutcome.SENT; externalRef: string }
  | { outcome: PushOutcome.RETRY_LATER; error: string }
  | { outcome: PushOutcome.REJECTED; error: string }
  | { outcome: PushOutcome.NOT_CONFIGURED }

/** Qué se busca en la plataforma, para proponer el SKU de un artículo nuestro. */
export interface ItemQuery {
  itemKey: string
  itemName: string
}

/** Un artículo de la plataforma. */
export interface PlatformItem {
  sku: string
  name: string
}

export interface InventoryConnector {
  /** Manda un movimiento confirmado. Ver «QUÉ DEVUELVE» arriba. Un intento, un resultado, sin lanzar por fallos esperados. */
  pushMovement: (movement: MovementToPush) => Promise<PushResult>
  /** Opcional: busca un artículo de la plataforma por lo que nosotros sabemos de él. Null si no hay. */
  findItem?: (query: ItemQuery) => Promise<PlatformItem | null>
}

/** El conector de hoy: no hay plataforma. Marca `no_configurado`, nunca lanza y avisa una sola vez en el registro. */
class NotConfiguredConnector implements InventoryConnector {
  private static told = false

  async pushMovement(): Promise<PushResult> {
    if (!NotConfiguredConnector.told) {
      NotConfiguredConnector.told = true
      logger.error(
        'inventory-connector',
        new Error('La plataforma de inventarios no está conectada: los movimientos quedan sin enviar.'),
      )
    }
    return { outcome: PushOutcome.NOT_CONFIGURED }
  }
}

/**
 * LA ÚNICA FUNCIÓN QUE SE CAMBIA al conectar la plataforma.
 *
 * TODO(edgar-camilo): leer las credenciales de `useRuntimeConfig(event)` (ver «DÓNDE VAN LAS CREDENCIALES») y, si están,
 * devolver `new PlatformConnector(...)`; si no, seguir devolviendo el `NotConfiguredConnector`.
 */
export function inventoryConnector(_event: H3Event): InventoryConnector {
  return new NotConfiguredConnector()
}

/*
 * ESQUELETO DE UNA IMPLEMENTACIÓN REAL — descoméntenlo y complétenlo. Ajusten a la API real de la plataforma.
 *
 * // class PlatformConnector implements InventoryConnector {
 * //   constructor(
 * //     private readonly baseUrl: string,   // TODO(edgar-camilo): de `runtimeConfig.inventoryPlatformUrl`
 * //     private readonly apiKey: string,    // TODO(edgar-camilo): de `runtimeConfig.inventoryPlatformApiKey`
 * //   ) {}
 * //
 * //   async pushMovement(movement: MovementToPush): Promise<PushResult> {
 * //     // TODO(edgar-camilo): sin SKU vinculado no hay a qué artículo mandarlo. Decidan: rechazar (REJECTED, «Falta vincular
 * //     // el artículo») o buscarlo con `findItem` y mandarlo igual.
 * //     if (movement.platformSku === null) {
 * //       return { outcome: PushOutcome.REJECTED, error: 'El artículo no está vinculado a la plataforma.' }
 * //     }
 * //     try {
 * //       const response = await fetch(`${this.baseUrl}/TODO-ruta-de-movimientos`, {   // TODO(edgar-camilo): la ruta real
 * //         method: 'POST',
 * //         headers: {
 * //           'Content-Type': 'application/json',
 * //           Authorization: `Bearer ${this.apiKey}`,                                  // TODO(edgar-camilo): el esquema real de autenticación
 * //           'Idempotency-Key': movement.id,                                          // TODO(edgar-camilo): o el campo que use la plataforma
 * //         },
 * //         // TODO(edgar-camilo): el cuerpo que pide la plataforma. `kind`/`adjustDirection` dan el signo; `quantity` es > 0.
 * //         body: JSON.stringify({ externalId: movement.id, sku: movement.platformSku, quantity: movement.quantity }),
 * //         signal: AbortSignal.timeout(10_000),
 * //       })
 * //       if (response.ok) {
 * //         const body: unknown = await response.json()
 * //         // TODO(edgar-camilo): leer la referencia que devuelve la plataforma (validada, nunca `as`).
 * //         return { outcome: PushOutcome.SENT, externalRef: 'TODO-referencia' }
 * //       }
 * //       // TODO(edgar-camilo): «ya existe con ese id» (409 en muchas APIs) es ÉXITO: devolver SENT con la referencia existente.
 * //       if (response.status === 429 || response.status >= 500) {
 * //         return { outcome: PushOutcome.RETRY_LATER, error: `La plataforma respondió ${response.status}.` }
 * //       }
 * //       return { outcome: PushOutcome.REJECTED, error: `La plataforma rechazó el movimiento (${response.status}).` }
 * //     } catch {
 * //       return { outcome: PushOutcome.RETRY_LATER, error: 'No hubo respuesta de la plataforma.' }
 * //     }
 * //   }
 * //
 * //   async findItem(query: ItemQuery): Promise<PlatformItem | null> {
 * //     // TODO(edgar-camilo): opcional. Buscar por `query.itemName` en el catálogo de la plataforma.
 * //     return null
 * //   }
 * // }
 */
