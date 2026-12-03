/** «Inventario hablado» in plain Spanish: the words the phone and the web use for a movement. */
import { AdjustDirection, ExternalSyncState, InventoryUnit, MovementKind, SyncFilter } from '~/features/inventory/types'

/** A movement's kind, as a person says it. */
export const KIND_LABELS: Record<MovementKind, string> = {
  [MovementKind.IN]: 'Entrada',
  [MovementKind.OUT]: 'Salida',
  [MovementKind.RETURN]: 'Devolución',
  [MovementKind.ADJUST]: 'Ajuste',
}

export const DIRECTION_LABELS: Record<AdjustDirection, string> = {
  [AdjustDirection.ADD]: 'suma',
  [AdjustDirection.SUBTRACT]: 'resta',
}

/** «Entrada», «Ajuste que resta». */
export function kindLine(kind: MovementKind, direction: AdjustDirection | null): string {
  if (kind === MovementKind.ADJUST && direction) {
    return `Ajuste que ${DIRECTION_LABELS[direction]}`
  }
  return KIND_LABELS[kind]
}

/** Each unit, in the singular and in the plural. */
const UNIT_WORDS: Record<Exclude<InventoryUnit, InventoryUnit.OTHER>, readonly [string, string]> = {
  [InventoryUnit.UNIT]: ['unidad', 'unidades'],
  [InventoryUnit.BOX]: ['caja', 'cajas'],
  [InventoryUnit.ROLL]: ['rollo', 'rollos'],
  [InventoryUnit.METER]: ['metro', 'metros'],
  [InventoryUnit.KILO]: ['kilo', 'kilos'],
  [InventoryUnit.LITER]: ['litro', 'litros'],
  [InventoryUnit.BAG]: ['bolsa', 'bolsas'],
  [InventoryUnit.PACK]: ['paquete', 'paquetes'],
  [InventoryUnit.PAIR]: ['par', 'pares'],
}

/** The unit as a name, for a list to choose from: «caja», or the words said for `otro`. */
export function unitName(unit: InventoryUnit, unitOther: string | null): string {
  return unit === InventoryUnit.OTHER ? (unitOther ?? 'otra unidad') : UNIT_WORDS[unit][0]
}

/** A number as a Colombian reads it: comma for decimals, dot for thousands. */
export function formatQuantity(quantity: number): string {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 }).format(quantity)
}

/** How many, in a person's words: «40 unidades», «1 caja», «0,5 cajas», «6 cuñete». Never a number nobody said: null reads «Falta la cantidad». */
export function quantityLabel(quantity: number | null, unit: InventoryUnit, unitOther: string | null): string {
  if (quantity === null) return 'Falta la cantidad'
  const number = formatQuantity(quantity)
  if (unit === InventoryUnit.OTHER) return `${number} ${unitOther ?? ''}`.trim()
  return `${number} ${UNIT_WORDS[unit][quantity === 1 ? 0 : 1]}`
}

/** What became of a movement's hand-off to the external platform, for the office. */
export const SYNC_LABELS: Record<ExternalSyncState, string> = {
  [ExternalSyncState.PENDING]: 'Pendiente',
  [ExternalSyncState.SENT]: 'Enviado',
  [ExternalSyncState.FAILED]: 'Falló',
  [ExternalSyncState.NOT_CONFIGURED]: 'Sin conectar',
}

export const SYNC_FILTER_LABELS: Record<SyncFilter, string> = {
  [SyncFilter.ALL]: 'Todos',
  [SyncFilter.UNSENT]: 'Sin enviar',
}
