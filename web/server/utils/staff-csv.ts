/**
 * The staff list the owner loads, as a spreadsheet saved as CSV: which header is which column and what each row says.
 * Pure — nothing here connects, logs or keeps: the cédulas live in the memory of the one run.
 *
 * The headers are matched without case and without accents, so «Cédula», «CEDULA» and «cédula de ciudadanía» are the
 * same column. Comma or semicolon (a spreadsheet in Spanish saves with semicolons), a BOM, any line break, quotes with
 * separators and line breaks inside them.
 */
import type { PastedRow } from '~/features/people/import'

export enum StaffColumn {
  NAME = 'name',
  COMPANY = 'company',
  CEDULA = 'cedula',
  JOB_TITLE = 'jobTitle',
  LOCATION = 'location',
  PROJECT_CODE = 'projectCode',
  EMAIL = 'email',
}

/** What a header says, once plain: the column it names. The first alias that starts the header wins. */
const HEADERS: ReadonlyArray<[StaffColumn, readonly string[]]> = [
  [StaffColumn.NAME, ['nombre', 'name']],
  [StaffColumn.COMPANY, ['empresa', 'contratista', 'company']],
  [StaffColumn.CEDULA, ['cedula', 'documento', 'numero de documento', 'identificacion', 'cc']],
  [StaffColumn.JOB_TITLE, ['cargo', 'job title', 'jobtitle', 'puesto']],
  [StaffColumn.LOCATION, ['ubicacion', 'location', 'sede']],
  [StaffColumn.PROJECT_CODE, ['codigo de obra', 'codigo obra', 'codigo del proyecto', 'obra', 'project code', 'proyecto']],
  [StaffColumn.EMAIL, ['correo', 'e-mail', 'email', 'mail']],
]

/** The columns every list must have: without one of these nobody can be registered. */
const REQUIRED: readonly StaffColumn[] = [
  StaffColumn.NAME,
  StaffColumn.COMPANY,
  StaffColumn.CEDULA,
  StaffColumn.JOB_TITLE,
]

const DIACRITICS = /\p{Diacritic}/gu

function plain(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toLowerCase().trim().replace(/\s+/g, ' ')
}

/** The column a header names, or null when it names none of ours (it is then ignored). */
export function headerKey(header: string): StaffColumn | null {
  const text = plain(header)
  if (text === '') return null
  for (const [column, aliases] of HEADERS) {
    if (aliases.some((alias) => text === alias || text.startsWith(`${alias} `))) return column
  }
  return null
}

/** A row of the list: the pasted row of the web import (so the same rules read it) and its location, which is only read. */
export interface StaffRow extends PastedRow {
  location: string
}

export interface StaffList {
  rows: StaffRow[]
  /** Set when a required column is missing: no row is then read. */
  problem: { missing: StaffColumn[] } | null
}

/** The cells of every line, quotes and separators and line breaks honoured; blank lines are dropped. */
function cellsOf(text: string, separator: string): string[][] {
  const lines: string[][] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === separator) {
      cells.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      cells.push(cell)
      lines.push(cells)
      cells = []
      cell = ''
    } else cell += char
  }
  cells.push(cell)
  lines.push(cells)
  return lines.filter((line) => line.some((value) => value.trim() !== ''))
}

/** Whether the header line is separated by semicolons rather than commas: whichever it has more of. */
function separatorOf(text: string): string {
  const header = text.split(/\r\n|\r|\n/)[0] ?? ''
  return header.split(';').length > header.split(',').length ? ';' : ','
}

export function parseStaffCsv(source: string): StaffList {
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source
  const [header = [], ...body] = cellsOf(text, separatorOf(text))
  const columns = new Map<StaffColumn, number>()
  header.forEach((name, index) => {
    const column = headerKey(name)
    if (column !== null && !columns.has(column)) columns.set(column, index)
  })

  const missing = REQUIRED.filter((column) => !columns.has(column))
  if (missing.length > 0) return { rows: [], problem: { missing } }

  const cell = (line: string[], column: StaffColumn) => {
    const index = columns.get(column)
    return index === undefined ? '' : (line[index] ?? '').trim()
  }
  return {
    rows: body.map((line, index) => ({
      number: index + 1,
      name: cell(line, StaffColumn.NAME),
      company: cell(line, StaffColumn.COMPANY),
      cedula: cell(line, StaffColumn.CEDULA),
      jobTitle: cell(line, StaffColumn.JOB_TITLE),
      projectCode: cell(line, StaffColumn.PROJECT_CODE),
      email: cell(line, StaffColumn.EMAIL),
      location: cell(line, StaffColumn.LOCATION),
    })),
    problem: null,
  }
}
