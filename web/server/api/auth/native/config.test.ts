import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import config from './config.get'

const repository = vi.hoisted(() => ({ loadClaimAvailability: vi.fn() }))
vi.mock('~~/server/utils/people-repository', () => repository)

let responseHeaders: Record<string, string | number> = {}
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string | number) => {
  responseHeaders[name.toLowerCase()] = value
})

beforeEach(() => {
  repository.loadClaimAvailability.mockReset()
  responseHeaders = {}
})

describe('GET /api/auth/native/config', () => {
  it('answers the two booleans and nothing else, to anyone, with no session', async () => {
    repository.loadClaimAvailability.mockResolvedValue({
      claimsOpen: true,
      consentPublished: false,
    })

    const result = await config({ context: {} } as H3Event)

    expect(result).toEqual({ claimsOpen: true, consentPublished: false })
  })

  it('can be kept for a short while by the phone and the network', async () => {
    repository.loadClaimAvailability.mockResolvedValue({
      claimsOpen: false,
      consentPublished: false,
    })

    await config({ context: {} } as H3Event)

    expect(responseHeaders['cache-control']).toBe('public, max-age=30, s-maxage=30')
  })
})
