import type { H3Event } from 'h3'
import type * as Discord from '~~/server/utils/discord'
import type * as Photos from '~~/server/utils/photos-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import {
  FramePublishOutcome,
  frameMessage,
  publishFrame,
  publishFrameAndCatchUp,
} from '~~/server/utils/publish-photo-frame'

// The first frame of a day goes to the obra's thread once: one line with the point and the day, who took it, and
// the photo. A frame that does not go out is left unpublished, and the next one tries it again.

const photos = vi.hoisted(() => ({
  claimPublication: vi.fn<typeof Photos.claimPublication>(),
  releasePublication: vi.fn<typeof Photos.releasePublication>(),
  downloadPhoto: vi.fn<typeof Photos.downloadPhoto>(),
  findUnpublished: vi.fn<typeof Photos.findUnpublished>(),
  markFramePublished: vi.fn<typeof Photos.markFramePublished>(),
}))
vi.mock('~~/server/utils/photos-repository', () => photos)

const discord = vi.hoisted(() => ({
  isDiscordConfigured: vi.fn<typeof Discord.isDiscordConfigured>(),
  postToThread: vi.fn<typeof Discord.postToThread>(),
}))
vi.mock('~~/server/utils/discord', () => discord)

const event = {} as H3Event
const THREAD = '1384510618622758952'

function frame(changes: Partial<Photos.PublishableFrame> = {}): Photos.PublishableFrame {
  return {
    id: 'frame-1',
    projectId: 'project-1',
    takenAt: '2026-12-03T12:00:00.000Z',
    takerName: 'Ana Residente',
    pointName: 'Entrada',
    storagePath: 'project-1/photo-points/point-1/frame-1.jpg',
    threadId: THREAD,
    firstOfDay: true,
    published: false,
    gaveUp: false,
    ...changes,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(logger, 'error').mockImplementation(() => '')
  discord.isDiscordConfigured.mockReturnValue(true)
  discord.postToThread.mockResolvedValue({ id: '1700000000000000001', content: '' })
  photos.downloadPhoto.mockResolvedValue(new Blob(['jpg']))
  photos.findUnpublished.mockResolvedValue([])
  photos.claimPublication.mockResolvedValue(true)
  photos.releasePublication.mockResolvedValue()
})

describe('the message', () => {
  it('is one line with the point and the day, then who took it', () => {
    expect(frameMessage(frame())).toBe('Foto del día · Entrada · 3 de diciembre\nAna Residente')
  })

  it('cannot ping anyone or break the line', () => {
    expect(frameMessage(frame({ takerName: '@everyone\nX', pointName: '*Entrada*' }))).not.toMatch(/@everyone|\n.*\n/)
  })
})

describe('publishing a frame', () => {
  it('posts the first of the day with its photo and marks it', async () => {
    expect(await publishFrame(event, frame())).toBe(FramePublishOutcome.PUBLISHED)

    const [, thread, content, files, key] = discord.postToThread.mock.calls[0] ?? []
    expect(thread).toBe(THREAD)
    expect(content).toContain('Foto del día · Entrada')
    expect(files).toHaveLength(1)
    // The same frame is the same message: a retry gets back what Discord already has.
    expect(key).toBe('photo-frame:frame-1')
    expect(photos.markFramePublished).toHaveBeenCalledWith(event, 'frame-1', '1700000000000000001')
  })

  it('never posts one twice, nor one that does not cover its day, nor one set aside', async () => {
    expect(await publishFrame(event, frame({ published: true }))).toBe(FramePublishOutcome.ALREADY_PUBLISHED)
    expect(await publishFrame(event, frame({ firstOfDay: false }))).toBe(FramePublishOutcome.NOT_COVERING)
    expect(await publishFrame(event, frame({ gaveUp: true }))).toBe(FramePublishOutcome.NOT_COVERING)
    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(photos.claimPublication).not.toHaveBeenCalled()
  })

  it('claims before posting, and posts nothing when someone else holds the claim', async () => {
    photos.claimPublication.mockResolvedValue(false)

    expect(await publishFrame(event, frame())).toBe(FramePublishOutcome.NOT_CLAIMED)
    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(photos.markFramePublished).not.toHaveBeenCalled()
  })

  it('two publishers of the same frame at once make one post', async () => {
    // The database's claim, as one atomic step: the first caller gets it, the others do not.
    const held = new Set<string>()
    photos.claimPublication.mockImplementation(async (_event, id) => {
      if (held.has(id)) return false
      held.add(id)
      return true
    })
    discord.postToThread.mockImplementation(async () => {
      // A slow Discord: the second publisher arrives while the first is still posting.
      await new Promise((resolve) => setTimeout(resolve, 10))
      return { id: '1700000000000000001', content: '' }
    })

    const outcomes = await Promise.all([publishFrame(event, frame()), publishFrame(event, frame())])

    expect(outcomes.toSorted()).toEqual([FramePublishOutcome.NOT_CLAIMED, FramePublishOutcome.PUBLISHED])
    expect(discord.postToThread).toHaveBeenCalledTimes(1)
    expect(photos.markFramePublished).toHaveBeenCalledTimes(1)
  })

  it('has nowhere to post without a thread or a bot', async () => {
    expect(await publishFrame(event, frame({ threadId: null }))).toBe(FramePublishOutcome.NO_CHANNEL)
    discord.isDiscordConfigured.mockReturnValue(false)
    expect(await publishFrame(event, frame())).toBe(FramePublishOutcome.NO_CHANNEL)
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('a Discord that fails leaves the frame unpublished and gives its claim back', async () => {
    discord.postToThread.mockRejectedValue(new Error('discord down'))

    await expect(publishFrame(event, frame())).rejects.toThrow('discord down')
    expect(photos.markFramePublished).not.toHaveBeenCalled()
    expect(photos.releasePublication).toHaveBeenCalledWith(event, 'frame-1')
  })

  it('a post that went out but could not be marked keeps its claim: nobody posts it again', async () => {
    photos.markFramePublished.mockRejectedValue(new Error('database down'))

    await expect(publishFrame(event, frame())).rejects.toThrow('database down')
    expect(discord.postToThread).toHaveBeenCalledTimes(1)
    expect(photos.releasePublication).not.toHaveBeenCalled()
  })

  it('a claim that cannot be given back never hides why the post failed', async () => {
    discord.postToThread.mockRejectedValue(new Error('discord down'))
    photos.releasePublication.mockRejectedValue(new Error('database down'))

    await expect(publishFrame(event, frame())).rejects.toThrow('discord down')
  })
})

describe('catching up', () => {
  it('tries the earlier unpublished ones of the obra after the new one, and one failing stops no other', async () => {
    photos.findUnpublished.mockResolvedValue([
      frame({ id: 'frame-0a' }),
      frame({ id: 'frame-1' }),
      frame({ id: 'frame-0b' }),
    ])
    discord.postToThread.mockImplementation(async (_e, _t, _c, _f, key) => {
      if (key === 'photo-frame:frame-0a') throw new Error('discord down')
      return { id: key, content: '' }
    })

    await publishFrameAndCatchUp(event, frame())

    expect(discord.postToThread.mock.calls.map((call) => call[4])).toEqual([
      'photo-frame:frame-1',
      'photo-frame:frame-0a',
      'photo-frame:frame-0b',
    ])
    expect(photos.markFramePublished).toHaveBeenCalledTimes(2)
  })

  it('a failure of the frame itself is the caller\'s, and the earlier ones are tried all the same', async () => {
    photos.findUnpublished.mockResolvedValue([frame({ id: 'frame-0a' })])
    discord.postToThread.mockImplementation(async (_e, _t, _c, _f, key) => {
      if (key === 'photo-frame:frame-1') throw new Error('discord down')
      return { id: '1700000000000000009', content: '' }
    })

    await expect(publishFrameAndCatchUp(event, frame())).rejects.toThrow('discord down')
    expect(photos.markFramePublished).toHaveBeenCalledWith(event, 'frame-0a', '1700000000000000009')
  })

  it('a catch-up that cannot even list the pending ones never fails the frame', async () => {
    photos.findUnpublished.mockRejectedValue(new Error('database down'))

    await expect(publishFrameAndCatchUp(event, frame())).resolves.toBeUndefined()
  })
})
