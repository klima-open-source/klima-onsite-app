import type { MultiPartData } from 'h3'
import type { NoticeDelivery } from '~/features/notices/types'
import type { NoticeAudio } from '~~/server/utils/send-notice'
import { randomUUID } from 'node:crypto'
import { NewNoticeSchema } from '~/features/notices/schemas'
import { NoticeFormField, NoticeKind } from '~/features/notices/types'
import { baseMime, MAX_MEDIA_BYTES, mediaExtension } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { parseOrRefuse } from '~~/server/utils/request'
import { sendNotice } from '~~/server/utils/send-notice'

/** A form field that carries JSON; anything unreadable is left for the schema to refuse. */
function parseJson(raw: string | undefined): unknown {
  if (raw === undefined) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/** The audio of an office report, held to what a voice note may be: the type is checked, not trusted. */
function readAudio(part: MultiPartData): NoticeAudio {
  if (part.data.length === 0) throw apiError('BAD_REQUEST', 'El audio salió vacío. Graba otra vez.')
  if (part.data.length > MAX_MEDIA_BYTES) {
    throw apiError('BAD_REQUEST', 'El audio pesa demasiado. Graba uno más corto.')
  }
  const mime = baseMime(part.type ?? '')
  const extension = mediaExtension(MediaKind.AUDIO, mime)
  if (!extension) throw apiError('BAD_REQUEST', 'Este tipo de audio no se puede enviar.')

  return { data: new Blob([new Uint8Array(part.data)], { type: mime }), mime, extension }
}

/**
 * The app from before office reports, still open on some phones and office
 * browsers until they update: a JSON aviso with neither id nor kind. It goes
 * out as it always did; the id is the server's, as it always was.
 */
function oldAppNotice(raw: unknown) {
  const sent: Record<string, unknown> = typeof raw === 'object' && raw !== null ? { ...raw } : {}
  return parseOrRefuse(NewNoticeSchema, {
    id: randomUUID(),
    kind: NoticeKind.NOTICE,
    body: sent.body,
    projectIds: sent.projectIds,
    hasAudio: false,
  })
}

/**
 * Sends an aviso or an office report — by text, or by audio, which the server
 * stores, transcribes and attaches — to the people of the chosen projects (or
 * everyone), rings their phones and posts it to each project's Discord thread.
 * A notification or a Discord post that fails never fails the notice: the
 * answer counts what went out. The same id again sends nothing twice.
 */
export default defineEventHandler(async (event): Promise<NoticeDelivery> => {
  event.context.requirePermission('notices:send')

  const type = getRequestHeader(event, 'content-type') ?? ''
  if (type.toLowerCase().startsWith('application/json')) {
    return sendNotice(event, oldAppNotice(await readBody(event)), null)
  }

  const parts = (await readMultipartFormData(event)) ?? []
  const text = (name: NoticeFormField) =>
    parts.find((part) => part.name === name)?.data.toString('utf8')
  const audio = parts.find((part) => part.name === NoticeFormField.AUDIO)

  const notice = parseOrRefuse(NewNoticeSchema, {
    id: text(NoticeFormField.ID),
    kind: text(NoticeFormField.KIND),
    body: text(NoticeFormField.BODY) ?? '',
    projectIds: parseJson(text(NoticeFormField.PROJECT_IDS)),
    hasAudio: audio !== undefined,
  })

  return sendNotice(event, notice, audio ? readAudio(audio) : null)
})
