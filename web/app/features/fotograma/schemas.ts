/** The shape of what travels to the server for «Foto del día», validated on both sides. */
import { z } from 'zod'
import { PhotoFraming } from '~/features/fotograma/types'
import {
  PHOTO_POINT_HINT_MAX,
  PHOTO_POINT_NAME_MAX,
  PHOTOS_PAGE_SIZE,
} from '~/features/fotograma/rules'

const name = z
  .string()
  .trim()
  .min(1, 'Ponle un nombre al punto.')
  .max(PHOTO_POINT_NAME_MAX, `El nombre admite hasta ${PHOTO_POINT_NAME_MAX} letras.`)

/** Empty counts as no hint. */
const hint = z
  .string()
  .trim()
  .max(PHOTO_POINT_HINT_MAX, `La pista admite hasta ${PHOTO_POINT_HINT_MAX} letras.`)
  .transform((value) => (value === '' ? null : value))
  .nullable()

export const NewPhotoPointSchema = z.object({
  id: z.guid('Identificador inválido.'),
  projectId: z.guid('Identificador inválido.'),
  name,
  hint: hint.default(null),
})

export type NewPhotoPoint = z.infer<typeof NewPhotoPointSchema>

export const NewPhotoFrameSchema = z.object({
  id: z.guid('Identificador inválido.'),
  framing: z.enum(PhotoFraming),
  capturedAt: z.iso.datetime({ offset: true, error: 'Fecha inválida.' }),
  clientNow: z.iso.datetime({ offset: true }).optional(),
  useAsReference: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
})

/** Renaming, changing the hint, retiring: at least one of them. */
export const PhotoPointEditSchema = z
  .object({
    name: name.optional(),
    hint: hint.optional(),
    retired: z.boolean().optional(),
  })
  .refine((edit) => Object.values(edit).some((value) => value !== undefined), 'No hay nada que cambiar.')

export type PhotoPointEdit = z.infer<typeof PhotoPointEditSchema>

export const PhotoReferenceChangeSchema = z.object({ frameId: z.guid('Identificador inválido.') })

export const PhotosPageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(PHOTOS_PAGE_SIZE).default(PHOTOS_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
})

/** Where a page of frames begins: the capture time and id of the last frame read, as the server gave it. */
const FRAME_CURSOR = /^[0-9TZ:.+-]{10,40}\|[0-9a-fA-F-]{36}$/

export const FramesPageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(PHOTOS_PAGE_SIZE).default(PHOTOS_PAGE_SIZE),
  after: z.string().regex(FRAME_CURSOR, 'Posición inválida.').optional(),
})
