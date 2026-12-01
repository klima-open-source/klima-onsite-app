import type { NewNotice } from '~/features/notices/schemas'
import type { NoticeAudience, ResidentNotice, SentNotice } from '~/features/notices/types'
import { describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import {
  audienceSize,
  composerHoldsWork,
  discordPublication,
  isOfficeReportDay,
  missingOnDiscord,
  missingOnDiscordLine,
  noticeDiscordMessage,
  noticeMessage,
  noticePush,
  noticeTime,
  officeReportDue,
  owesOfficeReport,
  projectCount,
  readSummary,
  sendAcks,
  sendFailureMessage,
  sendsToAll,
  threadlessLine,
  visibleNotices,
} from '~/features/notices/notices'
import { NewNoticeSchema } from '~/features/notices/schemas'
import { NoticeKind } from '~/features/notices/types'
import { DISCORD_CONTENT_LIMIT } from '~/features/reports/discord-message'
import { PushMessageSchema } from '~/features/reports/schemas'
import { UserRole } from '~/types/user'

/** Monday 2026-11-30, 10:00 a. m. in Colombia. */
const NOW = new Date('2026-11-30T15:00:00Z')
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'

function notice(id: string, createdAt: string, readAt: string | null = null): ResidentNotice {
  return {
    id,
    kind: NoticeKind.NOTICE,
    authorName: 'Karol Domínguez',
    body: `Aviso ${id}`,
    createdAt,
    readAt,
    hasAudio: false,
  }
}

function sent(overrides: Partial<SentNotice> = {}): SentNotice {
  return {
    id: '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d',
    kind: NoticeKind.OFFICE_REPORT,
    authorName: 'Karol Domínguez',
    body: 'Se pagó el anticipo.',
    createdAt: '2026-11-30T13:00:00Z',
    recipients: 3,
    read: 0,
    hasAudio: false,
    unpostedProjects: 0,
    threadlessProjects: 0,
    mine: true,
    ...overrides,
  }
}

function draft(overrides: Partial<Record<keyof NewNotice, unknown>> = {}) {
  return NewNoticeSchema.safeParse({
    id: '3F2B1C0D-9E8F-4A7B-8C6D-5E4F3A2B1C0D',
    kind: NoticeKind.OFFICE_REPORT,
    body: 'Se pagó el anticipo del tracker.',
    projectIds: [MAGANGUE],
    hasAudio: false,
    ...overrides,
  })
}

describe('isOfficeReportDay', () => {
  it('is Monday, Wednesday and Friday, by the calendar day given', () => {
    expect(isOfficeReportDay('2026-11-30')).toBe(true) // lunes
    expect(isOfficeReportDay('2026-12-02')).toBe(true) // miércoles
    expect(isOfficeReportDay('2026-12-04')).toBe(true) // viernes
  })

  it('is not any other day', () => {
    expect(isOfficeReportDay('2026-12-01')).toBe(false) // martes
    expect(isOfficeReportDay('2026-11-29')).toBe(false) // domingo
    expect(isOfficeReportDay('2026-12-05')).toBe(false) // sábado
  })
})

describe('officeReportDue', () => {
  const monday = '2026-11-30'

  it('reminds a project engineer and a regional leader who sent none today', () => {
    expect(officeReportDue(UserRole.ADMIN, [], monday)).toBe(true)
    expect(officeReportDue(UserRole.REGIONAL_LEADER, [sent({ mine: false })], monday)).toBe(true)
    // Sent yesterday in Colombia (11 p. m. on Sunday is Monday in UTC).
    expect(
      officeReportDue(UserRole.ADMIN, [sent({ createdAt: '2026-11-30T04:00:00Z' })], monday),
    ).toBe(true)
    // An aviso is not the office report.
    expect(officeReportDue(UserRole.ADMIN, [sent({ kind: NoticeKind.NOTICE })], monday)).toBe(true)
  })

  it('says nothing once their own office report went out today', () => {
    expect(officeReportDue(UserRole.ADMIN, [sent()], monday)).toBe(false)
  })

  it('says nothing on other days, nor to quality, coordinators or residents', () => {
    expect(officeReportDue(UserRole.ADMIN, [], '2026-12-01')).toBe(false)
    for (const role of [UserRole.QUALITY, UserRole.COORDINATOR, UserRole.RESIDENT, undefined]) {
      expect(officeReportDue(role, [], monday)).toBe(false)
    }
  })
})

describe('owesOfficeReport', () => {
  it('is for the project engineers and the regional leaders, any day', () => {
    expect(owesOfficeReport(UserRole.ADMIN)).toBe(true)
    expect(owesOfficeReport(UserRole.REGIONAL_LEADER)).toBe(true)
    for (const role of [UserRole.QUALITY, UserRole.COORDINATOR, UserRole.RESIDENT, undefined]) {
      expect(owesOfficeReport(role)).toBe(false)
    }
  })
})

describe('composerHoldsWork', () => {
  const empty = { recording: false, sending: false, audioHeld: false, typed: '', confirming: false }

  it('holds nothing on an empty composer, or with only spaces typed', () => {
    expect(composerHoldsWork(empty)).toBe(false)
    expect(composerHoldsWork({ ...empty, typed: '   ' })).toBe(false)
  })

  it('holds an office report being recorded, recorded and not sent, typed, confirmed or sent', () => {
    expect(composerHoldsWork({ ...empty, recording: true })).toBe(true)
    expect(composerHoldsWork({ ...empty, audioHeld: true })).toBe(true)
    expect(composerHoldsWork({ ...empty, typed: 'Pagos al día' })).toBe(true)
    expect(composerHoldsWork({ ...empty, confirming: true })).toBe(true)
    expect(composerHoldsWork({ ...empty, sending: true })).toBe(true)
  })
})

describe('sendsToAll', () => {
  it('is for whoever reads every project; a regional leader sends to her region only', () => {
    expect(sendsToAll(UserRole.ADMIN)).toBe(true)
    expect(sendsToAll(UserRole.COORDINATOR)).toBe(true)
    expect(sendsToAll(UserRole.QUALITY)).toBe(true)
    expect(sendsToAll(UserRole.REGIONAL_LEADER)).toBe(false)
    expect(sendsToAll(UserRole.RESIDENT)).toBe(false)
    expect(sendsToAll(undefined)).toBe(false)
  })
})

describe('discordPublication', () => {
  const thread = '1384510618622758952'

  it('tells a project without a thread from a post that failed', () => {
    const publication = discordPublication([
      { threadId: thread, discordMessageId: '1600000000000000001' },
      { threadId: thread, discordMessageId: null },
      { threadId: null, discordMessageId: null },
      { threadId: null, discordMessageId: null },
    ])

    expect(publication).toEqual({ posted: 1, projects: 4, threadless: 2 })
    expect(missingOnDiscord(publication)).toBe(1)
  })

  it('counts a post that went out before the thread was taken away as out', () => {
    expect(
      discordPublication([{ threadId: null, discordMessageId: '1600000000000000001' }]),
    ).toEqual({ posted: 1, projects: 1, threadless: 0 })
  })

  it('has nothing to say of a notice that goes to no thread', () => {
    const publication = discordPublication([])
    expect(publication).toEqual({ posted: 0, projects: 0, threadless: 0 })
    expect(missingOnDiscord(publication)).toBe(0)
  })
})

describe('what the office is told about Discord', () => {
  it('says where a post failed, obra for one', () => {
    expect(missingOnDiscordLine(1)).toBe('No salió a Discord en 1 obra.')
    expect(missingOnDiscordLine(3)).toBe('No salió a Discord en 3 obras.')
  })

  it('says, apart, which projects have no thread', () => {
    expect(threadlessLine(1)).toBe('1 obra no tiene hilo de Discord.')
    expect(threadlessLine(2)).toBe('2 obras no tienen hilo de Discord.')
  })
})

describe('projectCount', () => {
  it('says obras, and obra for one', () => {
    expect(projectCount(1)).toBe('1 obra')
    expect(projectCount(3)).toBe('3 obras')
  })
})

describe('NewNoticeSchema', () => {
  it('takes an office report by text or by audio, its id written one way', () => {
    const typed = draft()
    expect(typed.success && typed.data.id).toBe('3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d')
    expect(draft({ body: '', hasAudio: true }).success).toBe(true)
    expect(draft({ body: 'x'.repeat(4000) }).success).toBe(true)
  })

  it('refuses an office report for «Todos»', () => {
    expect(draft({ projectIds: null }).success).toBe(false)
  })

  it('refuses an office report with neither text nor audio', () => {
    const parsed = draft({ body: '   ' })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe('Graba un audio o escribe el reporte.')
  })

  it('refuses an office report over 4000 characters', () => {
    expect(draft({ body: 'x'.repeat(4001) }).success).toBe(false)
  })

  it('keeps an aviso as it was: written, up to 500 characters, «Todos» allowed', () => {
    const aviso = { kind: NoticeKind.NOTICE, body: 'Mañana no hay ingreso.' }
    expect(draft({ ...aviso, projectIds: null }).success).toBe(true)
    expect(draft({ ...aviso, body: '' }).error?.issues[0]?.message).toBe('Escribe el aviso.')
    expect(draft({ ...aviso, body: 'x'.repeat(501) }).success).toBe(false)
    expect(draft({ ...aviso, hasAudio: true }).success).toBe(false)
  })

  it('refuses an id that is not one, an unknown kind and no project at all', () => {
    expect(draft({ id: 'abc' }).success).toBe(false)
    expect(draft({ kind: 'urgente' }).success).toBe(false)
    expect(draft({ projectIds: [] }).success).toBe(false)
  })
})

describe('noticeDiscordMessage', () => {
  const report = {
    kind: NoticeKind.OFFICE_REPORT,
    authorName: 'Karol Domínguez',
    body: 'Se pagó el anticipo.\nLlega el tracker el jueves.',
    createdAt: '2026-11-30T20:00:00Z',
  }

  it('heads an office report with who sent it and the day in Colombia, then the text', () => {
    expect(noticeDiscordMessage(report)).toEqual({
      content:
        '🏢 **Reporte de oficina** — Karol Domínguez · lunes 30 de noviembre\nSe pagó el anticipo. / Llega el tracker el jueves.',
      fullText: null,
    })
  })

  it('heads an aviso with who sent it', () => {
    expect(
      noticeDiscordMessage({ ...report, kind: NoticeKind.NOTICE, body: 'Mañana no hay ingreso.' })
        .content,
    ).toBe('📣 **Aviso de la oficina** — Karol Domínguez\nMañana no hay ingreso.')
  })

  it('never pings anyone nor formats what was written', () => {
    const { content } = noticeDiscordMessage({ ...report, body: '@everyone **pagado**' })
    expect(content).not.toContain('@everyone')
    expect(content).toContain('\\*\\*pagado\\*\\*')
  })

  it('cuts what does not fit in one message, and hands the whole text to attach', () => {
    const body = 'x'.repeat(4000)
    const message = noticeDiscordMessage({ ...report, body })

    expect(message.content.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(message.content.endsWith('… (completo en el archivo adjunto)')).toBe(true)
    expect(message.fullText).toBe(body)
  })
})

describe('noticePush', () => {
  it('names the sender by first name and cuts a long text to 140 characters', () => {
    const push = noticePush(NoticeKind.NOTICE, 'Karol Domínguez', 'x'.repeat(200))

    expect(push.title).toBe('Aviso de Karol')
    expect(push.body).toHaveLength(140)
    expect(push.body.endsWith('…')).toBe(true)
  })

  it('keeps a short text whole, on one line', () => {
    expect(
      noticePush(NoticeKind.NOTICE, '  Carla ', 'Mañana no hay ingreso.\n\nAvisen a su gente.'),
    ).toEqual({
      title: 'Aviso de Carla',
      body: 'Mañana no hay ingreso. Avisen a su gente.',
    })
  })

  it('never cuts a character in half', () => {
    const body = noticePush(NoticeKind.NOTICE, 'Carla', `${'x'.repeat(138)}👷👷👷`).body

    expect(body).toBe(`${'x'.repeat(138)}👷…`)
  })
})

describe('noticePush of an office report', () => {
  it('is titled as one, by the sender’s first name', () => {
    expect(noticePush(NoticeKind.OFFICE_REPORT, 'Karol Domínguez', 'Se pagó el anticipo.')).toEqual(
      { title: 'Reporte de oficina de Karol', body: 'Se pagó el anticipo.' },
    )
    expect(noticePush(NoticeKind.OFFICE_REPORT, '  ', 'Se pagó el anticipo.').title).toBe(
      'Reporte de oficina',
    )
  })
})

describe('noticeMessage', () => {
  it('is a notification the service worker accepts, opening the home screen', () => {
    const message = noticeMessage(
      '7f1c',
      NoticeKind.NOTICE,
      'Karol Domínguez',
      'Mañana no hay ingreso.',
    )

    expect(message).toEqual({
      title: 'Aviso de Karol',
      body: 'Mañana no hay ingreso.',
      url: '/',
      tag: 'notice:7f1c',
    })
    expect(PushMessageSchema.safeParse(message).success).toBe(true)
  })
})

describe('visibleNotices', () => {
  it('hides the read, the ones with an «Entendido» waiting to be sent and the week-old, newest first', () => {
    const notices = [
      notice('yesterday', '2026-11-29T12:00:00Z'),
      notice('read', '2026-11-30T13:00:00Z', '2026-11-30T13:05:00Z'),
      notice('almost-a-week', '2026-11-23T15:01:00Z'),
      notice('pending', '2026-11-30T14:00:00Z'),
      notice('today', '2026-11-30T12:00:00Z'),
      notice('a-week', '2026-11-23T14:59:00Z'),
    ]

    expect(visibleNotices(notices, ['pending'], NOW).map(({ id }) => id)).toEqual([
      'today',
      'yesterday',
      'almost-a-week',
    ])
  })

  it('shows nothing when nothing is stored', () => {
    expect(visibleNotices([], [], NOW)).toEqual([])
  })
})

describe('readSummary', () => {
  it('says how many read it, in words', () => {
    expect(readSummary(12, 15)).toBe('12 de 15 lo leyeron')
    expect(readSummary(15, 15)).toBe('Todos lo leyeron')
    expect(readSummary(0, 15)).toBe('Nadie lo ha leído')
  })
})

describe('audienceSize', () => {
  const audience: NoticeAudience[] = [
    { projectId: 'magangue', name: 'Magangué Occidente', inAll: true, residentIds: ['ana'] },
    { projectId: 'giron', name: 'Girón Occidente', inAll: true, residentIds: ['beto'] },
    { projectId: 'galapa', name: 'Galapa Oriente', inAll: true, residentIds: ['beto'] },
    { projectId: 'prueba', name: 'Proyecto de prueba', inAll: false, residentIds: ['fabio'] },
    { projectId: 'nuevo', name: 'Sin residentes', inAll: true, residentIds: [] },
  ]

  it('counts each person once, however many of the projects they are on', () => {
    expect(audienceSize(audience, null)).toBe(2)
    expect(audienceSize(audience, ['giron', 'galapa'])).toBe(1)
    expect(audienceSize(audience, ['magangue', 'giron', 'prueba'])).toBe(3)
  })

  it('leaves test projects out of «Todos», and counts nobody for no project', () => {
    expect(audienceSize(audience, ['prueba'])).toBe(1)
    expect(audienceSize(audience, ['nuevo'])).toBe(0)
    expect(audienceSize(audience, [])).toBe(0)
  })
})

describe('noticeTime', () => {
  it('says today and yesterday in words, as the day goes in Colombia', () => {
    expect(noticeTime('2026-11-30T12:42:00Z', NOW)).toBe('Hoy, 7:42 a. m.')
    // 11 p. m. on Sunday in Colombia is already Monday in UTC.
    expect(noticeTime('2026-11-30T04:00:00Z', NOW)).toBe('Ayer, 11:00 p. m.')
  })

  it('gives the date of anything older', () => {
    expect(noticeTime('2026-11-23T12:42:00Z', NOW)).toBe('23/11/2026, 7:42 a. m.')
  })
})

describe('sendFailureMessage', () => {
  it('passes on what was wrong with the notice itself', () => {
    expect(sendFailureMessage(new AppError('BAD_REQUEST', 'Escribe el aviso.'))).toBe(
      'Escribe el aviso.',
    )
  })

  it('never says a notice will be retried: nothing retries it', () => {
    const retry = new AppError(
      'SERVER_ERROR',
      'No pudimos guardar en este momento. Se reintentará.',
    )
    for (const err of [retry, new AppError('NETWORK'), new AppError('FORBIDDEN'), new Error('x')]) {
      expect(sendFailureMessage(err)).toBe(
        'No se pudo enviar el aviso. Revisa tu conexión e inténtalo de nuevo.',
      )
    }
  })
})

describe('sendAcks', () => {
  const owner = () => true

  it('sends each «Entendido», oldest first, and returns those the server took', async () => {
    const send = vi.fn<(id: string) => Promise<void>>().mockResolvedValue()

    await expect(sendAcks(['a', 'b'], send, owner)).resolves.toEqual(['a', 'b'])
    expect(send.mock.calls).toEqual([['a'], ['b']])
  })

  it('stops at a failure that may pass with signal, keeping that one and the rest', async () => {
    const send = vi
      .fn<(id: string) => Promise<void>>()
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new AppError('NETWORK'))

    await expect(sendAcks(['a', 'b', 'c'], send, owner)).resolves.toEqual(['a'])
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('keeps them all when the session ran out: they go after signing in again', async () => {
    const send = vi
      .fn<(id: string) => Promise<void>>()
      .mockRejectedValue(new AppError('UNAUTHORIZED'))

    await expect(sendAcks(['a', 'b'], send, owner)).resolves.toEqual([])
    expect(send).toHaveBeenCalledOnce()
  })

  it('lets go of one the server will never take, and goes on with the rest', async () => {
    const send = vi
      .fn<(id: string) => Promise<void>>()
      .mockRejectedValueOnce(new AppError('FORBIDDEN'))
      .mockResolvedValueOnce()

    await expect(sendAcks(['not-mine', 'b'], send, owner)).resolves.toEqual(['not-mine', 'b'])
  })

  it('sends nothing more once someone else is signed in on the phone', async () => {
    const send = vi.fn<(id: string) => Promise<void>>().mockResolvedValue()
    const stillOwner = vi.fn<() => boolean>().mockReturnValueOnce(true).mockReturnValue(false)

    await expect(sendAcks(['a', 'b'], send, stillOwner)).resolves.toEqual(['a'])
    expect(send.mock.calls).toEqual([['a']])
  })
})
