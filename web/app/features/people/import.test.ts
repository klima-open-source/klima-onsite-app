import { describe, expect, it } from 'vitest'
import {
  blocksImport,
  chunkRows,
  countOutcomes,
  emailFailures,
  failedOutcomes,
  IMPORT_CHUNK_SIZE,
  ImportProblem,
  outcomesOfChunk,
  parsePastedRows,
  previewRows,
  roleOfJobTitle,
  sendableRows,
} from '~/features/people/import'
import { ClaimableRole, ImportOutcome, LinkOutcome } from '~/features/people/types'

const SOLE = { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' }

describe('roleOfJobTitle', () => {
  it.each([
    ['Almacenista', ClaimableRole.STOREKEEPER],
    ['AUXILIAR ALMACENISTA DE OBRA', ClaimableRole.STOREKEEPER],
    ['Profesional SST', ClaimableRole.SAFETY_OFFICER],
    ['Coordinador HSEQ', ClaimableRole.SAFETY_OFFICER],
    ['Inspector hseq', ClaimableRole.SAFETY_OFFICER],
    ['Residente de obra', ClaimableRole.RESIDENT],
    ['  RESIDENTE  ', ClaimableRole.RESIDENT],
  ])('%s is %s', (title, role) => {
    expect(roleOfJobTitle(title)).toBe(role)
  })

  it('a resident who is also SST or HSEQ is SST', () => {
    expect(roleOfJobTitle('Residente SST')).toBe(ClaimableRole.SAFETY_OFFICER)
    expect(roleOfJobTitle('Residente de HSEQ')).toBe(ClaimableRole.SAFETY_OFFICER)
  })

  it('ignores case and accents', () => {
    expect(roleOfJobTitle('ALMACÉNISTA')).toBe(ClaimableRole.STOREKEEPER)
    expect(roleOfJobTitle('rÉsidente')).toBe(ClaimableRole.RESIDENT)
  })

  it('anything else maps to no role', () => {
    for (const title of ['Operario', 'Ayudante', 'Conductor', '']) {
      expect(roleOfJobTitle(title)).toBeNull()
    }
  })
})

describe('parsePastedRows', () => {
  it('reads tab-separated columns, trims cells and numbers the rows, skipping blank lines', () => {
    const rows = parsePastedRows(
      ' Persona Prueba \tEmpresa Falsa\t1000000001\tAlmacenista\tSOLE\r\n\r\nOtra Prueba\tEmpresa Falsa\t1000000002\tOperario\n',
    )
    expect(rows).toEqual([
      {
        number: 1,
        name: 'Persona Prueba',
        company: 'Empresa Falsa',
        cedula: '1000000001',
        jobTitle: 'Almacenista',
        projectCode: 'SOLE',
        email: '',
      },
      {
        number: 2,
        name: 'Otra Prueba',
        company: 'Empresa Falsa',
        cedula: '1000000002',
        jobTitle: 'Operario',
        projectCode: '',
        email: '',
      },
    ])
  })

  it('a short row leaves the missing cells empty', () => {
    expect(parsePastedRows('Persona Prueba')).toEqual([
      { number: 1, name: 'Persona Prueba', company: '', cedula: '', jobTitle: '', projectCode: '', email: '' },
    ])
  })

  it('nothing pasted, no rows', () => {
    expect(parsePastedRows('  \n\n')).toEqual([])
  })
})

describe('the email column', () => {
  it('the sixth cell is the email account she already has, and goes with the row only when there is one', () => {
    const rows = previewRows(
      parsePastedRows(
        'Persona Prueba\tEmpresa Falsa\t1000000001\tResidente\tSOLE\t persona@prueba.test \nOtra Prueba\tEmpresa Falsa\t1000000002\tResidente\tSOLE',
      ),
      [SOLE],
    )

    expect(rows[0]).toMatchObject({ email: 'persona@prueba.test' })
    expect(sendableRows(rows).map(({ row }) => row.email)).toEqual(['persona@prueba.test', undefined])
    expect('email' in sendableRows(rows)[1]!.row).toBe(false)
  })

  it('keeps what became of the email next to the row, and names the ones that were not joined', () => {
    const chunk = [10, 11, 12].map((number) => ({
      number,
      row: { cedula: '1000000001', name: 'Persona Prueba', company: 'Empresa Falsa', role: ClaimableRole.RESIDENT },
    }))
    const outcomes = outcomesOfChunk(chunk, [
      { index: 0, outcome: ImportOutcome.CREATED, emailOutcome: LinkOutcome.LINKED },
      { index: 1, outcome: ImportOutcome.CREATED, emailOutcome: LinkOutcome.UNKNOWN_ACCOUNT },
      { index: 2, outcome: ImportOutcome.CREATED },
    ])

    expect(outcomes[1]).toEqual({ number: 11, outcome: ImportOutcome.CREATED, emailOutcome: LinkOutcome.UNKNOWN_ACCOUNT })
    expect(outcomes[2]).toEqual({ number: 12, outcome: ImportOutcome.CREATED })
    expect(emailFailures(outcomes)).toEqual([outcomes[1]])
  })
})

describe('what the office chose belongs to the person, not to the line', () => {
  it('a role chosen for a person stays with her when the lines above change', () => {
    const chosen = new Map([['1000000002', ClaimableRole.SAFETY_OFFICER]])
    const before = previewRows(
      parsePastedRows('Uno Prueba\tEmpresa Falsa\t1000000001\tOperario\nDos Prueba\tEmpresa Falsa\t1.000.000.002\tOperario'),
      [SOLE],
      chosen,
    )
    const after = previewRows(
      parsePastedRows('Dos Prueba\tEmpresa Falsa\t1000000002\tOperario\nUno Prueba\tEmpresa Falsa\t1000000001\tOperario'),
      [SOLE],
      chosen,
    )

    expect(before.map((row) => row.role)).toEqual([null, ClaimableRole.SAFETY_OFFICER])
    expect(after.map((row) => [row.name, row.role])).toEqual([
      ['Dos Prueba', ClaimableRole.SAFETY_OFFICER],
      ['Uno Prueba', null],
    ])
    expect(before[1]?.key).toBe('1000000002')
  })

  it('a cédula that is none is keyed by what was typed', () => {
    const [row] = previewRows(parsePastedRows('Uno Prueba\tEmpresa Falsa\tabc\tOperario'), [SOLE])
    expect(row?.key).toBe('texto:abc')
  })
})

describe('pasted cells in quotes', () => {
  it('a cell a spreadsheet wrapped in quotes keeps its tab, its line break and its quotes', () => {
    const rows = parsePastedRows('"Persona\tPrueba"\t"Empresa ""Falsa"""\t1000000001\tAlmacenista\n"Otra\nPrueba"\tEmpresa Falsa\t1000000002\tResidente')

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ name: 'Persona\tPrueba', company: 'Empresa "Falsa"', cedula: '1000000001', jobTitle: 'Almacenista' })
    expect(rows[1]).toMatchObject({ name: 'Otra\nPrueba', cedula: '1000000002' })
  })

  it('a quote in the middle of a cell is only a quote', () => {
    expect(parsePastedRows('Persona "Prueba"\tEmpresa Falsa\t1000000001\tAlmacenista')[0]?.name).toBe('Persona "Prueba"')
  })

  it('a corrected name is not a failure', () => {
    expect(failedOutcomes([{ number: 1, outcome: ImportOutcome.UPDATED }])).toEqual([])
  })
})

describe('previewRows', () => {
  const preview = (text: string, overrides?: Map<string, ClaimableRole>) =>
    previewRows(parsePastedRows(text), [SOLE], overrides)

  it('maps the role and finds the project by its code, whatever its case', () => {
    const [row] = preview('Persona Prueba\tEmpresa Falsa\t1.000.000.001\tAlmacenista\tsole')
    expect(row).toMatchObject({ role: ClaimableRole.STOREKEEPER, project: SOLE, problem: null })
  })

  it('a job title with no role is attendance only, not imported', () => {
    const [row] = preview('Persona Prueba\tEmpresa Falsa\t1000000001\tOperario')
    expect(row).toMatchObject({ mappedRole: null, role: null, problem: ImportProblem.NOT_IMPORTED })
    expect(blocksImport(row!.problem)).toBe(true)
  })

  it('the office may choose the role of a row', () => {
    const [row] = preview(
      'Persona Prueba\tEmpresa Falsa\t1000000001\tOperario',
      new Map([['1000000001', ClaimableRole.RESIDENT]]),
    )
    expect(row).toMatchObject({ mappedRole: null, role: ClaimableRole.RESIDENT, problem: null })
  })

  it('an unknown project code flags the row but does not block it', () => {
    const [row] = preview('Persona Prueba\tEmpresa Falsa\t1000000001\tResidente\tNOEXISTE')
    expect(row).toMatchObject({ project: null, problem: ImportProblem.UNKNOWN_PROJECT })
    expect(blocksImport(row!.problem)).toBe(false)
  })

  it('flags a cédula that is none and a name or company out of range', () => {
    const rows = preview(
      [
        'Persona Prueba\tEmpresa Falsa\tabc\tResidente',
        'Pe\tEmpresa Falsa\t1000000001\tResidente',
        `Persona Prueba\t${'x'.repeat(81)}\t1000000001\tResidente`,
        'Persona Prueba\t\t1000000001\tResidente',
      ].join('\n'),
    )
    expect(rows.map((row) => row.problem)).toEqual([
      ImportProblem.INVALID_CEDULA,
      ImportProblem.INCOMPLETE,
      ImportProblem.INCOMPLETE,
      ImportProblem.INCOMPLETE,
    ])
  })
})

describe('sendableRows', () => {
  it('keeps what can be sent, with the cédula as digits and the project only when known', () => {
    const rows = previewRows(
      parsePastedRows(
        [
          'Persona Prueba\tEmpresa Falsa\t1.000.000.001\tAlmacenista\tSOLE',
          'Otra Prueba\tEmpresa Falsa\t1000000002\tOperario',
          'Tercera Prueba\tEmpresa Falsa\t1000000003\tSST\tNOEXISTE',
        ].join('\n'),
      ),
      [SOLE],
    )
    expect(sendableRows(rows)).toEqual([
      {
        number: 1,
        row: {
          cedula: '1000000001',
          name: 'Persona Prueba',
          company: 'Empresa Falsa',
          role: ClaimableRole.STOREKEEPER,
          projectId: SOLE.id,
        },
      },
      {
        number: 3,
        row: {
          cedula: '1000000003',
          name: 'Tercera Prueba',
          company: 'Empresa Falsa',
          role: ClaimableRole.SAFETY_OFFICER,
        },
      },
    ])
  })
})

describe('chunkRows', () => {
  it('splits at the size the server takes', () => {
    const rows = Array.from({ length: IMPORT_CHUNK_SIZE * 2 + 1 }, (_, index) => index)
    expect(chunkRows(rows).map((chunk) => chunk.length)).toEqual([IMPORT_CHUNK_SIZE, IMPORT_CHUNK_SIZE, 1])
    expect(IMPORT_CHUNK_SIZE).toBe(300)
  })

  it('an empty list is no call', () => {
    expect(chunkRows([])).toEqual([])
  })
})

describe('the answer', () => {
  const chunk = [10, 11, 12].map((number) => ({
    number,
    row: { cedula: '1000000001', name: 'Persona Prueba', company: 'Empresa Falsa', role: ClaimableRole.RESIDENT },
  }))
  const outcomes = outcomesOfChunk(chunk, [
    { index: 0, outcome: ImportOutcome.CREATED },
    { index: 1, outcome: ImportOutcome.ALREADY_REGISTERED },
    { index: 2, outcome: ImportOutcome.INVALID_CEDULA },
  ])

  it('pairs each result with the number of the row it answers', () => {
    expect(outcomes).toEqual([
      { number: 10, outcome: ImportOutcome.CREATED },
      { number: 11, outcome: ImportOutcome.ALREADY_REGISTERED },
      { number: 12, outcome: ImportOutcome.INVALID_CEDULA },
    ])
  })

  it('ignores a result for a place that was not sent', () => {
    expect(outcomesOfChunk(chunk, [{ index: 7, outcome: ImportOutcome.CREATED }])).toEqual([])
  })

  it('counts by outcome, skipping the ones that did not happen', () => {
    expect(countOutcomes(outcomes)).toEqual([
      { outcome: ImportOutcome.CREATED, count: 1 },
      { outcome: ImportOutcome.ALREADY_REGISTERED, count: 1 },
      { outcome: ImportOutcome.INVALID_CEDULA, count: 1 },
    ])
  })

  it('failed rows are those that are neither new nor already there', () => {
    expect(failedOutcomes(outcomes)).toEqual([{ number: 12, outcome: ImportOutcome.INVALID_CEDULA }])
  })
})
