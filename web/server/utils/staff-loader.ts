/**
 * What the owner's staff loader decides before it touches a database, and how it reports afterwards. Pure: the rows are
 * read by the same functions the web import uses (`previewRows`, `sendableRows`, `roleOfJobTitle`), the cédula goes to
 * the database as the digest the routes make (`digestOfCedula`), and the report says only counts and places — never a
 * name, a cédula, an email or a company.
 */
import type { StaffRow } from '~~/server/utils/staff-csv'
import type { ProjectOption } from '~/features/assignments/types'
import type { RowOutcome } from '~/features/people/import'
import { countOutcomes, emailFailures, ImportProblem, previewRows, sendableRows } from '~/features/people/import'
import { digestOfCedula } from '~~/server/utils/cedula-digest'

/** What goes to `maintenance_register_people` for a row: the digest in place of the cédula. */
export interface LoadPayload {
  cedula_hmac: string
  last4: string
  name: string
  company: string
  role: string
  project_id: string | null
  email: string | null
}

export interface LoadProblems {
  /** The job title maps to no role: attendance only, not loaded. */
  attendanceOnly: number[]
  invalidCedula: number[]
  /** The name or the company is missing or out of range. */
  incomplete: number[]
  /** The project code is none the database knows: the row is loaded without a project. */
  unknownProject: number[]
}

export interface LoadPlan {
  /** The rows to send, in order, each with its place in the file. */
  send: { number: number; payload: LoadPayload }[]
  /** How many rows would be sent (also when no pepper was given and none was digested). */
  wouldSend: number
  problems: LoadProblems
}

/**
 * Which rows can be people and which cannot, and why. With no `pepper` (a dry run) nothing is digested and `send` is
 * empty: the classification is the same.
 */
export function planLoad(rows: StaffRow[], projects: ProjectOption[], pepper: string | undefined): LoadPlan {
  const preview = previewRows(rows, projects)
  const problems: LoadProblems = { attendanceOnly: [], invalidCedula: [], incomplete: [], unknownProject: [] }
  for (const row of preview) {
    if (row.problem === ImportProblem.NOT_IMPORTED) problems.attendanceOnly.push(row.number)
    else if (row.problem === ImportProblem.INVALID_CEDULA) problems.invalidCedula.push(row.number)
    else if (row.problem === ImportProblem.INCOMPLETE) problems.incomplete.push(row.number)
    else if (row.problem === ImportProblem.UNKNOWN_PROJECT) problems.unknownProject.push(row.number)
  }

  const sendable = sendableRows(preview)
  const send = sendable.flatMap(({ number, row }) => {
    const digest = pepper === undefined ? null : digestOfCedula(pepper, row.cedula)
    if (digest === null) return []
    return [
      {
        number,
        payload: {
          cedula_hmac: digest.digest,
          last4: digest.last4,
          name: row.name,
          company: row.company,
          role: row.role,
          project_id: row.projectId ?? null,
          email: row.email ?? null,
        },
      },
    ]
  })
  return { send, wouldSend: sendable.length, problems }
}

const PLACES = (numbers: number[]) => `filas ${numbers.join(', ')}`

/** The report of a run: counts and places, nothing of what a row says. */
export function reportOf(run: { read: number; problems: LoadProblems; outcomes: RowOutcome[] }): string {
  const lines = [`${run.read} filas leídas.`]
  for (const { outcome, count } of countOutcomes(run.outcomes)) lines.push(`  ${outcome}: ${count}`)
  const named: [string, number[]][] = [
    ['Solo asistencia (no se cargan)', run.problems.attendanceOnly],
    ['Cédula inválida', run.problems.invalidCedula],
    ['Datos incompletos', run.problems.incomplete],
    ['Obra desconocida (se cargan sin obra)', run.problems.unknownProject],
    ['Correo no unido', emailFailures(run.outcomes).map((row) => row.number)],
  ]
  for (const [label, numbers] of named) if (numbers.length > 0) lines.push(`${label}: ${PLACES(numbers)}`)
  return lines.join('\n')
}
