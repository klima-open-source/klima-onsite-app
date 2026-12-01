import type { ExclusiveLocks } from './sync-lock'
import { describe, expect, it } from 'vitest'
import { createCoalescingRunner, runExclusive } from './sync-lock'

/** A Web Locks stand-in: one holder at a time, and `ifAvailable` never waits. */
function fakeLocks(): ExclusiveLocks {
  const held = new Set<string>()
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null)
      held.add(name)
      try {
        return await callback({ name })
      } finally {
        held.delete(name)
      }
    },
  }
}

describe('runExclusive', () => {
  it('lets only one of two simultaneous senders run', async () => {
    const locks = fakeLocks()
    let runs = 0
    let release: () => void = () => {}
    const slow = () =>
      new Promise<string>((resolve) => {
        runs += 1
        release = () => resolve('sent')
      })

    const first = runExclusive(locks, slow)
    const second = await runExclusive(locks, slow)
    release()

    expect(second).toBeNull()
    expect(await first).toBe('sent')
    expect(runs).toBe(1)
  })

  it('runs again once the previous sender is done', async () => {
    const locks = fakeLocks()

    await runExclusive(locks, async () => 'first')

    expect(await runExclusive(locks, async () => 'second')).toBe('second')
  })

  it('still runs where the browser has no Web Locks', async () => {
    expect(await runExclusive(undefined, async () => 'sent')).toBe('sent')
  })
})

/** Lets pending promise callbacks run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A run that only ends when the test says so, and records how many were at it at once. */
function controlledRun() {
  const state = { runs: 0, active: 0, mostAtOnce: 0 }
  const finish: Array<() => void> = []

  const run = () => {
    state.runs += 1
    state.active += 1
    state.mostAtOnce = Math.max(state.mostAtOnce, state.active)
    const number = state.runs
    return new Promise<number>((resolve) => {
      finish.push(() => {
        state.active -= 1
        resolve(number)
      })
    })
  }

  return { run, state, finish }
}

describe('createCoalescingRunner', () => {
  it('runs once more when asked during a run, never twice at once', async () => {
    // Two captures in a row while a sync is under way: the second one must be
    // reviewed too, so one more run follows — one, however many asked.
    const { run, state, finish } = controlledRun()
    const sync = createCoalescingRunner(run)

    const first = sync()
    const during = [sync(), sync(), sync()]
    await settle()
    expect(state.runs).toBe(1)

    finish[0]?.()
    await settle()
    expect(state.runs).toBe(2)

    finish[1]?.()
    // Everyone who asked is answered once the run that covers them is over.
    expect(await Promise.all([first, ...during])).toEqual([2, 2, 2, 2])
    expect(state.runs).toBe(2)
    expect(state.mostAtOnce).toBe(1)
  })

  it('starts a new run when asked after the last one ended', async () => {
    const { run, state, finish } = controlledRun()
    const sync = createCoalescingRunner(run)

    const first = sync()
    await settle()
    finish[0]?.()
    expect(await first).toBe(1)

    const second = sync()
    await settle()
    finish[1]?.()

    expect(await second).toBe(2)
    expect(state.runs).toBe(2)
  })

  it('still runs the run asked for meanwhile when the one in progress fails', async () => {
    const outcomes: Array<'fail' | 'ok'> = ['fail', 'ok']
    const finish: Array<() => void> = []
    let runs = 0
    const sync = createCoalescingRunner(
      () =>
        new Promise<number>((resolve, reject) => {
          const number = (runs += 1)
          const outcome = outcomes[number - 1]
          finish.push(() => (outcome === 'fail' ? reject(new Error('boom')) : resolve(number)))
        }),
    )

    const first = sync()
    const second = sync()
    const settled = Promise.allSettled([first, second])
    await settle()

    finish[0]?.()
    await settle()
    expect(runs).toBe(2)

    finish[1]?.()
    expect(await settled).toEqual([
      { status: 'fulfilled', value: 2 },
      { status: 'fulfilled', value: 2 },
    ])
  })

  it('passes the failure on to the caller when the last run fails, and recovers after', async () => {
    let attempt = 0
    const sync = createCoalescingRunner(async () => {
      attempt += 1
      if (attempt === 1) throw new Error('boom')
      return attempt
    })

    await expect(sync()).rejects.toThrow('boom')
    expect(await sync()).toBe(2)
  })
})
