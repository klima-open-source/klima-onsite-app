import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { useImportPeople } from '~/composables/useImportPeople'
import { ClaimableRole, ImportOutcome } from '~/features/people/types'

const SOLE = { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' }
const choices = { projects: { data: [SOLE], error: null }, load: vi.fn() } as unknown as Parameters<typeof useImportPeople>[0]

function line(index: number, jobTitle = 'Almacenista') {
  return `Persona Prueba ${index}\tEmpresa Falsa\t${1000000000 + index}\t${jobTitle}\tSOLE`
}

function serviceAnswering(outcome: ImportOutcome = ImportOutcome.CREATED) {
  const importPeople = vi.fn(async (rows: unknown[]) => ({
    results: rows.map((_, index) => ({ index, outcome })),
  }))
  return { importPeople, typed: { importPeople } as unknown as PeopleService }
}

describe('useImportPeople', () => {
  it('previews what each row would become before anything is sent', () => {
    const { importPeople, typed } = serviceAnswering()
    const flow = useImportPeople(choices, typed)
    flow.text = `${line(1)}\n${line(2, 'Operario')}`

    expect(flow.rows.map((row) => row.role)).toEqual([ClaimableRole.STOREKEEPER, null])
    expect(flow.sendable).toHaveLength(1)
    expect(importPeople).not.toHaveBeenCalled()
  })

  it('a role chosen for a row makes it importable, and choosing none takes it back', () => {
    const flow = useImportPeople(choices, serviceAnswering().typed)
    flow.text = line(1, 'Operario')

    flow.chooseRole('1000000001', ClaimableRole.RESIDENT)
    expect(flow.sendable.map(({ row }) => row.role)).toEqual([ClaimableRole.RESIDENT])

    flow.chooseRole('1000000001', null)
    expect(flow.sendable).toEqual([])
  })

  it('sends in calls of 300, summarises by outcome and clears the text', async () => {
    const { importPeople, typed } = serviceAnswering()
    const flow = useImportPeople(choices, typed)
    flow.text = Array.from({ length: 301 }, (_, index) => line(index + 1)).join('\n')

    await flow.submit()

    expect(importPeople.mock.calls.map(([rows]) => rows.length)).toEqual([300, 1])
    expect(flow.summary).toEqual({
      counts: [{ outcome: ImportOutcome.CREATED, count: 301 }],
      failed: [],
      emailFailed: [],
      skipped: 0,
    })
    expect(flow.text).toBe('')
  })

  it('lists the rows that failed by their number on the page, and counts the ones not sent', async () => {
    const importPeople = vi.fn(async () => ({
      results: [
        { index: 0, outcome: ImportOutcome.CREATED },
        { index: 1, outcome: ImportOutcome.DUPLICATE_IN_FILE },
      ],
    }))
    const flow = useImportPeople(choices, { importPeople } as unknown as PeopleService)
    flow.text = `${line(1)}\n${line(2, 'Operario')}\n${line(3)}`

    await flow.submit()

    expect(flow.summary?.failed).toEqual([{ number: 3, outcome: ImportOutcome.DUPLICATE_IN_FILE }])
    expect(flow.summary?.skipped).toBe(1)
  })

  it('stops at the call that fails, keeps the text and says what had gone through', async () => {
    const importPeople = vi
      .fn()
      .mockResolvedValueOnce({
        results: Array.from({ length: 300 }, (_, index) => ({ index, outcome: ImportOutcome.CREATED })),
      })
      .mockRejectedValueOnce(new Error('Sin conexión.'))
    const flow = useImportPeople(choices, { importPeople } as unknown as PeopleService)
    const text = Array.from({ length: 301 }, (_, index) => line(index + 1)).join('\n')
    flow.text = text

    await flow.submit()

    expect(flow.error?.message).toBe('Sin conexión.')
    expect(flow.text).toBe(text)
    expect(flow.summary?.counts).toEqual([{ outcome: ImportOutcome.CREATED, count: 300 }])
  })

  it('sends nothing when no row can be sent', async () => {
    const { importPeople, typed } = serviceAnswering()
    const flow = useImportPeople(choices, typed)
    flow.text = line(1, 'Operario')

    await flow.submit()

    expect(importPeople).not.toHaveBeenCalled()
  })

  it('a role chosen for a person stays with her when a line above is deleted', () => {
    const flow = useImportPeople(choices, serviceAnswering().typed)
    flow.text = `${line(1, 'Operario')}\n${line(2, 'Operario')}`
    flow.chooseRole(String(1000000002), ClaimableRole.SAFETY_OFFICER)

    flow.text = line(2, 'Operario')

    expect(flow.sendable.map(({ row }) => row.role)).toEqual([ClaimableRole.SAFETY_OFFICER])
  })

  it('never imports blind: with the projects not loaded, or failed, a row that names one cannot go', async () => {
    const { importPeople, typed } = serviceAnswering()
    const loading = { projects: { data: null, error: null }, load: vi.fn() } as unknown as Parameters<typeof useImportPeople>[0]
    const flow = useImportPeople(loading, typed)
    flow.text = line(1)

    expect(flow.projectsReady).toBe(false)
    expect(flow.canSubmit).toBe(false)
    await flow.submit()
    expect(importPeople).not.toHaveBeenCalled()

    const failed = { projects: { data: null, error: new Error('Sin conexión.') }, load: vi.fn() } as unknown as Parameters<typeof useImportPeople>[0]
    const retrying = useImportPeople(failed, typed)
    retrying.text = line(1)
    expect(retrying.canSubmit).toBe(false)
    retrying.retryProjects()
    expect(failed.load).toHaveBeenCalledTimes(1)
  })

  it('a list with no project codes does not wait for the projects', () => {
    const loading = { projects: { data: null, error: null }, load: vi.fn() } as unknown as Parameters<typeof useImportPeople>[0]
    const flow = useImportPeople(loading, serviceAnswering().typed)
    flow.text = 'Persona Prueba\tEmpresa Falsa\t1000000001\tAlmacenista'

    expect(flow.canSubmit).toBe(true)
  })

  it('people whose project code did not resolve need an explicit confirmation for the whole list', async () => {
    const { importPeople, typed } = serviceAnswering()
    const flow = useImportPeople(choices, typed)
    flow.text = `${line(1)}\nPersona Prueba 2\tEmpresa Falsa\t1000000002\tAlmacenista\tNOEXISTE`

    expect(flow.unresolved).toBe(1)
    expect(flow.canSubmit).toBe(false)
    await flow.submit()
    expect(importPeople).not.toHaveBeenCalled()

    flow.withoutProject = true
    expect(flow.canSubmit).toBe(true)
    await flow.submit()
    expect(importPeople).toHaveBeenCalledTimes(1)
    expect(flow.withoutProject).toBe(false)
  })

  it('an answer for fewer rows than were sent is an interruption, never a complete count', async () => {
    const importPeople = vi.fn(async () => ({ results: [{ index: 0, outcome: ImportOutcome.CREATED }] }))
    const flow = useImportPeople(choices, { importPeople } as unknown as PeopleService)
    flow.text = `${line(1)}\n${line(2)}`

    await flow.submit()

    expect(flow.error?.message).toContain('respondió de menos')
    expect(flow.text).not.toBe('')
  })
})
