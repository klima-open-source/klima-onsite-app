import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pepperCanary } from './cedula-digest'

// The canary of the pepper: a server whose pepper is not the one the people were registered with fails closed, says so
// as an operational error, and never shows the pepper. The database is a stand-in.

const repository = vi.hoisted(() => ({ checkPepper: vi.fn() }))
vi.mock('~~/server/utils/access-repository', () => repository)
const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
const event = {} as H3Event

async function load() {
  vi.resetModules()
  vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: PEPPER }))
  return (await import('./pepper-canary')).requirePepperCanary
}

beforeEach(() => {
  repository.checkPepper.mockReset()
  logged.error.mockClear()
})

describe('requirePepperCanary', () => {
  it('sends the canary of the pepper, never the pepper, and lets the request go on when the database agrees', async () => {
    repository.checkPepper.mockResolvedValue('ok')
    const requirePepperCanary = await load()

    await expect(requirePepperCanary(event)).resolves.toBeUndefined()
    expect(repository.checkPepper).toHaveBeenCalledExactlyOnceWith(event, pepperCanary(PEPPER))
    expect(JSON.stringify(repository.checkPepper.mock.calls)).not.toContain(PEPPER)
  })

  it('asks the database once while it keeps agreeing', async () => {
    repository.checkPepper.mockResolvedValue('ok')
    const requirePepperCanary = await load()

    await requirePepperCanary(event)
    await requirePepperCanary(event)
    expect(repository.checkPepper).toHaveBeenCalledTimes(1)
  })

  it('with no canary yet it fails closed, says it in the log and asks again next time (an administrator or the loader writes it)', async () => {
    repository.checkPepper.mockResolvedValue('sin_canario')
    const requirePepperCanary = await load()

    const error = await requirePepperCanary(event).catch((err: unknown) => err)
    expect(error).toMatchObject({ statusCode: 500, data: { status: 'SERVER_ERROR' } })
    expect(logged.error).toHaveBeenCalledTimes(1)
    repository.checkPepper.mockResolvedValue('ok')
    await expect(requirePepperCanary(event)).resolves.toBeUndefined()
    expect(repository.checkPepper).toHaveBeenCalledTimes(2)
  })

  it('fails closed with an operational error when the pepper is another one, and says nothing of it', async () => {
    repository.checkPepper.mockResolvedValue('mismatch')
    const requirePepperCanary = await load()

    const error = await requirePepperCanary(event).catch((err: unknown) => err)
    expect(error).toMatchObject({ statusCode: 500, data: { status: 'SERVER_ERROR' } })
    expect(JSON.stringify(error)).not.toContain(PEPPER)
    expect(JSON.stringify(logged.error.mock.calls)).not.toContain(PEPPER)
    expect(logged.error).toHaveBeenCalledTimes(1)
    // And it keeps asking: a fixed pepper is noticed at once.
    repository.checkPepper.mockResolvedValue('ok')
    await expect(requirePepperCanary(event)).resolves.toBeUndefined()
  })

  it('the canary is a digest of a public string: the same pepper gives the same, another pepper another', () => {
    expect(pepperCanary(PEPPER)).toBe(pepperCanary(PEPPER))
    expect(pepperCanary(PEPPER)).not.toBe(pepperCanary(`${PEPPER}x`))
    expect(pepperCanary(PEPPER)).toMatch(/^[0-9a-f]{64}$/)
  })
})
