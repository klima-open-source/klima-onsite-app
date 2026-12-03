import { APP_TIME_ZONE } from '~/config/app'
import { DictationField } from '~/features/inventory/rules'
import { NewDictationSchema } from '~/features/inventory/schemas'
import { baseMime, MAX_MEDIA_BYTES, mediaExtension } from '~/features/reports/media'
import { correctedCapturedAt } from '~/features/reports/moments'
import { MediaKind } from '~/features/reports/types'
import { todayIn } from '~/utils/date'
import { apiError } from '~~/server/utils/api-error'
import { createDictation, findDictation, findMyProject } from '~~/server/utils/inventory-repository'
import { readDictation } from '~~/server/utils/inventory-review'
import { listMyAccountIds } from '~~/server/utils/reports-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

/**
 * A dictation of stock movements, as the phone's outbox sends it: one voice note and the id the phone made for it, so
 * the same one sent again is the same dictation. The obra is the caller's own assignment, never the request's. The
 * recording is transcribed and read right here — the phone is waiting, and its outbox tries again when this says «not
 * now» — and what Claude proposes is saved for the person to confirm. The audio itself is not kept.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:record')

  const user = requireUser(event)
  const parts = (await readMultipartFormData(event)) ?? []
  const text = (name: DictationField) => parts.find((part) => part.name === name)?.data.toString('utf8')
  const file = parts.find((part) => part.name === DictationField.FILE)

  const dictation = parseOrRefuse(NewDictationSchema, {
    id: text(DictationField.ID),
    spokenAt: text(DictationField.SPOKEN_AT),
    clientNow: text(DictationField.CLIENT_NOW),
  })
  if (!file || file.data.length === 0) throw apiError('BAD_REQUEST', 'Falta la grabación.')
  if (file.data.length > MAX_MEDIA_BYTES) throw apiError('BAD_REQUEST', 'La grabación es demasiado grande.')
  // The type is checked against what a voice note may be, not trusted as sent.
  const mime = baseMime(file.type ?? '')
  if (!mediaExtension(MediaKind.AUDIO, mime)) {
    throw apiError('BAD_REQUEST', 'Este tipo de archivo no se puede adjuntar.')
  }

  const project = await findMyProject(event, user.id)
  if (!project) throw apiError('FORBIDDEN', 'No tienes una obra asignada.')

  // An id that is someone else's is refused as it would be if it did not exist: nothing says it is taken.
  const existing = await findDictation(event, dictation.id)
  if (existing && !(await listMyAccountIds(event)).includes(existing.createdBy)) {
    throw apiError('FORBIDDEN', 'No puedes enviar esta grabación.')
  }

  // The phone's clock may be wrong: the time it said moves by its error, as a report's capture time does.
  const spokenAt = correctedCapturedAt(dictation.spokenAt, dictation.clientNow ?? null, new Date())
  if (!existing) await createDictation(event, { id: dictation.id, projectId: project.projectId, spokenAt })

  await readDictation(
    event,
    { id: dictation.id, projectName: `${project.projectCode} ${project.projectName}`, spokenOn: todayIn(APP_TIME_ZONE, new Date(spokenAt)) },
    new Blob([new Uint8Array(file.data)], { type: mime }),
  )

  setResponseStatus(event, 204)
  return null
})
