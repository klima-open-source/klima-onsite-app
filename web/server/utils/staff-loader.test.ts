import { describe, expect, it } from 'vitest'
import { ImportOutcome, LinkOutcome } from '~/features/people/types'
import { digestOfCedula } from './cedula-digest'
import { parseStaffCsv } from './staff-csv'
import { planLoad, reportOf } from './staff-loader'

// What the loader decides before it touches a database: which rows go, which are left out and why (by place, never by
// content), and what goes to the database in place of a cédula. Invented people only.

const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
const SOLE = { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' }

const LIST = [
  'Nombre;Empresa;Cédula;Cargo;Ubicación;Código de obra;Correo',
  'Persona Prueba Uno;Empresa Falsa;1.000.000.001;Almacenista;Zona Falsa;sole;uno@prueba.test',
  'Persona Prueba Dos;Empresa Falsa;1000000002;Operario;;;',
  'Persona Prueba Tres;Empresa Falsa;abc;Residente;;;',
  'Pe;Empresa Falsa;1000000004;Residente;;;',
  'Persona Prueba Cinco;Empresa Falsa;1000000005;Profesional SST;;NOEXISTE;',
].join('\n')

describe('planLoad', () => {
  const plan = planLoad(parseStaffCsv(LIST).rows, [SOLE], PEPPER)

  it('sends the rows that can be people, with the digest of the cédula the routes would make, and no cédula', () => {
    expect(plan.send.map((row) => row.number)).toEqual([2, 6])
    expect(plan.send[0]?.payload).toEqual({
      cedula_hmac: digestOfCedula(PEPPER, '1000000001')?.digest,
      last4: '0001',
      name: 'Persona Prueba Uno',
      company: 'Empresa Falsa',
      role: 'almacenista',
      project_id: SOLE.id,
      email: 'uno@prueba.test',
    })
    expect(JSON.stringify(plan.send)).not.toMatch(/1\.000|1000000001/)
  })

  it('leaves out attendance-only titles, bad cédulas and incomplete rows, by place', () => {
    expect(plan.problems).toEqual({
      attendanceOnly: [3],
      invalidCedula: [4],
      incomplete: [5],
      unknownProject: [6],
    })
  })

  it('a row with an unknown project code is still sent, with no project', () => {
    expect(plan.send[1]?.payload).toMatchObject({ role: 'sst', project_id: null, email: null })
  })

  it('reads the job title with the same function the web import does', () => {
    const rows = parseStaffCsv(
      'Nombre,Empresa,Cédula,Cargo\nPersona Prueba,Empresa Falsa,1000000006,AUXILIAR ALMACENISTA DE OBRA\nPersona Prueba,Empresa Falsa,1000000007,Coordinador HSEQ',
    ).rows
    expect(planLoad(rows, [], PEPPER).send.map((row) => row.payload.role)).toEqual(['almacenista', 'sst'])
  })

  it('without a pepper (a dry run) nothing is digested and nothing is sent, but every row is still classified', () => {
    const dry = planLoad(parseStaffCsv(LIST).rows, [], undefined)
    expect(dry.send).toEqual([])
    expect(dry.problems.attendanceOnly).toEqual([3])
    expect(dry.problems.invalidCedula).toEqual([4])
    expect(dry.wouldSend).toBe(2)
  })
})

describe('reportOf', () => {
  it('says only counts and places: how many in each outcome and which rows did not become people', () => {
    const text = reportOf({
      read: 5,
      problems: { attendanceOnly: [2], invalidCedula: [3], incomplete: [4], unknownProject: [5] },
      outcomes: [
        { number: 1, outcome: ImportOutcome.CREATED, emailOutcome: LinkOutcome.UNKNOWN_ACCOUNT },
        { number: 5, outcome: ImportOutcome.ALREADY_REGISTERED },
      ],
    })

    expect(text).toContain('5 filas leídas')
    expect(text).toContain('creada: 1')
    expect(text).toContain('ya_registrada: 1')
    expect(text).toContain('Solo asistencia (no se cargan): filas 2')
    expect(text).toContain('Cédula inválida: filas 3')
    expect(text).toContain('Datos incompletos: filas 4')
    expect(text).toContain('Obra desconocida (se cargan sin obra): filas 5')
    expect(text).toContain('Correo no unido: filas 1')
    expect(text).not.toMatch(/Persona|Empresa|uno@|1000000/)
  })
})
