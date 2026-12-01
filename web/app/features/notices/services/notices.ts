import type { RecordedAudio } from '~/composables/useRecorder'
import type { NewNotice } from '~/features/notices/schemas'
import type {
  NoticeAudience,
  NoticeDelivery,
  NoticePublication,
  ResidentNotice,
  SentNotice,
} from '~/features/notices/types'
import { BaseService } from '~/core/service'
import { NoticeBox, NoticeFormField } from '~/features/notices/types'
import { mediaExtension } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'

enum NoticesEndpoint {
  NOTICES = '/api/notices',
  AUDIENCE = '/api/notices/audience',
}

/** What can be done to one notice, as the last part of its route. */
enum NoticeAction {
  READ = 'read',
  RECIPIENTS = 'recipients',
  PUBLISH = 'publish',
  AUDIO = 'audio',
}

const noticePath = (noticeId: string, action: NoticeAction) =>
  `${NoticesEndpoint.NOTICES}/${encodeURIComponent(noticeId)}/${action}`

/** Sends, lists, plays and confirms notices. Same-origin, with the session cookie. */
export class NoticesService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  /** The caller's own notices of the last week, not yet confirmed — whatever their role. */
  listMine() {
    return this.api<ResidentNotice[]>(NoticesEndpoint.NOTICES, {
      query: { box: NoticeBox.RECEIVED },
    })
  }

  /** The notices the caller follows as a sender, with how many read each. */
  listSent() {
    return this.api<SentNotice[]>(NoticesEndpoint.NOTICES, { query: { box: NoticeBox.SENT } })
  }

  /** An aviso or an office report, by text or with its audio: the server writes the audio's text. */
  send(notice: NewNotice, audio: RecordedAudio | null) {
    const form = new FormData()
    form.append(NoticeFormField.ID, notice.id)
    form.append(NoticeFormField.KIND, notice.kind)
    form.append(NoticeFormField.BODY, audio ? '' : notice.body)
    form.append(NoticeFormField.PROJECT_IDS, JSON.stringify(notice.projectIds))
    if (audio) {
      // The recording's own type: on Firefox it is only on the audio, not on the recorder.
      form.append(
        NoticeFormField.AUDIO,
        new Blob([audio.blob], { type: audio.mime }),
        `${notice.id}.${mediaExtension(MediaKind.AUDIO, audio.mime) ?? 'bin'}`,
      )
    }
    return this.api<NoticeDelivery>(NoticesEndpoint.NOTICES, { method: 'POST', body: form })
  }

  /** «Reintentar»: posts a sent notice to the Discord threads that do not have it yet. */
  publish(noticeId: string) {
    return this.api<NoticePublication>(noticePath(noticeId, NoticeAction.PUBLISH), {
      method: 'POST',
    })
  }

  /** An office report's audio, to play on the phone. */
  loadAudio(noticeId: string) {
    return this.api<Blob>(noticePath(noticeId, NoticeAction.AUDIO), { responseType: 'blob' })
  }

  /** «Entendido». */
  acknowledge(noticeId: string) {
    return this.api<null>(noticePath(noticeId, NoticeAction.READ), { method: 'POST' })
  }

  /** The names of whoever has not confirmed it yet. */
  listUnread(noticeId: string) {
    return this.api<string[]>(noticePath(noticeId, NoticeAction.RECIPIENTS))
  }

  loadAudience() {
    return this.api<NoticeAudience[]>(NoticesEndpoint.AUDIENCE)
  }
}
