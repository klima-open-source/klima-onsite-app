/** The shape of what travels to the server for «Inventario hablado», validated on both sides. */
import { z } from 'zod'
import {
  INVENTORY_PAGE_SIZE,
  ITEM_NAME_MAX,
  MAX_MOVEMENTS_PER_DICTATION,
  PLACE_MAX,
  QUANTITY_MAX,
  UNIT_OTHER_MAX,
} from '~/features/inventory/rules'
import { AdjustDirection, InventoryUnit, MovementKind } from '~/features/inventory/types'

const ID = z.guid('Identificador inválido.')

/** The dictation's own fields: its id (made by the phone) and when it was recorded. */
export const NewDictationSchema = z.object({
  id: ID,
  spokenAt: z.iso.datetime({ offset: true, error: 'Fecha inválida.' }),
  clientNow: z.iso.datetime({ offset: true }).optional(),
})

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value))

/**
 * One proposal as the person leaves it: the whole movement, so what is confirmed is exactly what she saw. A quantity
 * is required here — a proposal with no number cannot be confirmed — and an adjustment has its direction, and nothing
 * else has one.
 */
export const ConfirmedMovementSchema = z
  .object({
    id: ID,
    kind: z.enum(MovementKind),
    adjustDirection: z.enum(AdjustDirection).nullable(),
    itemName: z
      .string()
      .trim()
      .min(1, 'Falta el artículo.')
      .max(ITEM_NAME_MAX, `El artículo admite hasta ${ITEM_NAME_MAX} letras.`),
    quantity: z
      .number('Falta la cantidad.')
      .positive('La cantidad debe ser mayor que cero.')
      .max(QUANTITY_MAX, 'La cantidad es demasiado grande.')
      // Three decimals, as the database keeps them.
      .refine((value) => Math.round(value * 1000) / 1000 === value, 'La cantidad admite hasta tres decimales.'),
    unit: z.enum(InventoryUnit),
    unitOther: optionalText(UNIT_OTHER_MAX, `La unidad admite hasta ${UNIT_OTHER_MAX} letras.`),
    place: optionalText(PLACE_MAX, `El lugar admite hasta ${PLACE_MAX} letras.`),
  })
  .refine((movement) => (movement.kind === MovementKind.ADJUST) === (movement.adjustDirection !== null), {
    message: 'Un ajuste dice si suma o resta.',
  })
  .refine((movement) => (movement.unit === InventoryUnit.OTHER) === (movement.unitOther !== null), {
    message: 'Falta decir cuál es la unidad.',
  })

export type ConfirmedMovement = z.infer<typeof ConfirmedMovementSchema>

/** «Guardar»: what the person keeps (with her edits) and what she throws away. */
export const ConfirmationSchema = z
  .object({
    confirm: z.array(ConfirmedMovementSchema).max(MAX_MOVEMENTS_PER_DICTATION).default([]),
    discard: z.array(ID).max(MAX_MOVEMENTS_PER_DICTATION).default([]),
  })
  .refine((request) => request.confirm.length + request.discard.length > 0, {
    message: 'No hay nada que guardar.',
  })

export type Confirmation = z.infer<typeof ConfirmationSchema>

export const InventoryPageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(INVENTORY_PAGE_SIZE).default(INVENTORY_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
})

/** The office's list: all of it, or only what has not reached the platform. */
export const SyncQuerySchema = InventoryPageQuerySchema.extend({
  unsent: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
})
