/**
 * What the admin changes of a point from the page, as the server takes it: only the fields that differ, checked by
 * the same schema the server checks them with. Pure; the page and its tests share it.
 */
import type { PhotoPointEdit } from '~/features/fotograma/schemas'
import type { PhotoPoint } from '~/features/fotograma/types'
import { PhotoPointEditSchema } from '~/features/fotograma/schemas'

export type PointEditResult = { edit: PhotoPointEdit } | { problem: string }

/** The edit that turns `point` into what the form says; nothing to change, or a field out of limits, is a problem in words. */
export function pointEditOf(point: Pick<PhotoPoint, 'name' | 'hint'>, form: { name: string; hint: string }): PointEditResult {
  const name = form.name.trim()
  const hint = form.hint.trim()
  const changes: Record<string, unknown> = {}
  if (name !== point.name) changes.name = name
  if (hint !== (point.hint ?? '')) changes.hint = hint
  const parsed = PhotoPointEditSchema.safeParse(changes)
  if (!parsed.success) return { problem: parsed.error.issues[0]?.message ?? 'Datos inválidos.' }
  return { edit: parsed.data }
}

/** Retiring an active point, or bringing a retired one back. */
export function retirementOf(point: Pick<PhotoPoint, 'retiredAt'>): PhotoPointEdit {
  return { retired: point.retiredAt === null }
}
