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

/** What a header says, once plain: the column it names. An alias must be the whole header («Nombre de la empresa» is not «Nombre»). */
const HEADERS: ReadonlyArray<[StaffColumn, readonly string[]]> = [
  [StaffColumn.NAME, ['nombre', 'nombres', 'nombre completo', 'nombres y apellidos', 'name']],
  [StaffColumn.COMPANY, ['empresa', 'contratista', 'company']],
  [StaffColumn.CEDULA, ['cedula', 'cedula de ciudadania', 'documento', 'numero de documento', 'numero de cedula', 'identificacion', 'cc']],
  [StaffColumn.JOB_TITLE, ['cargo', 'job title', 'jobtitle', 'puesto']],
  [StaffColumn.LOCATION, ['ubicacion', 'location', 'sede']],
  [StaffColumn.PROJECT_CODE, ['codigo de obra', 'codigo obra', 'codigo del proyecto', 'obra', 'project code', 'proyecto']],
  [StaffColumn.EMAIL, ['correo', 'correo electronico', 'e-mail', 'email', 'mail']],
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
    if (aliases.includes(text)) return column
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

/** The cells of every record, quotes and separators and line breaks honoured; blank lines are dropped. Each record knows the line of the file it starts on (the first is 1). */
function cellsOf(text: string, separator: string): { cells: string[]; line: number }[] {
  const lines: { cells: string[]; line: number }[] = []
  let line = 1
  let startLine = 1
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
      else {
        if (char === '\n') line += 1
        cell += char
      }
    } else if (char === '"') quoted = true
    else if (char === separator) {
      cells.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      cells.push(cell)
      lines.push({ cells, line: startLine })
      cells = []
      cell = ''
      line += 1
      startLine = line
    } else cell += char
  }
  cells.push(cell)
  lines.push({ cells, line: startLine })
  return lines.filter((record) => record.cells.some((value) => value.trim() !== ''))
}

/** What separates the cells, read from the header line: whichever of tab, semicolon and comma it has most of. */
function separatorOf(text: string): string {
  const header = text.split(/\r\n|\r|\n/).find((line) => line.trim() !== '') ?? ''
  const count = (separator: string) => header.split(separator).length - 1
  const best = ['\t', ';', ','].reduce((chosen, separator) => (count(separator) > count(chosen) ? separator : chosen), ',')
  return best
}

export function parseStaffCsv(source: string): StaffList {
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source
  const [first, ...body] = cellsOf(text, separatorOf(text))
  const header = first?.cells ?? []
  const columns = new Map<StaffColumn, number>()
  header.forEach((name, index) => {
    const column = headerKey(name)
    if (column !== null && !columns.has(column)) columns.set(column, index)
  })

  const missing = REQUIRED.filter((column) => !columns.has(column))
  if (missing.length > 0) return { rows: [], problem: { missing } }

  const cell = (record: string[], column: StaffColumn) => {
    const index = columns.get(column)
    return index === undefined ? '' : (record[index] ?? '').trim()
  }
  return {
    rows: body.map(({ cells: line, line: number }) => ({
      number,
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

/** What the file was read as, and the text. */
export interface DecodedStaffFile {
  text: string
  /** `utf-8` (with or without a BOM) or `windows-1252` when the bytes were no valid UTF-8 (Excel's «CSV» in Windows). */
  encoding: 'utf-8' | 'windows-1252'
}

/**
 * The text of a file the owner saved from a spreadsheet: UTF-8 (a BOM is dropped) when the bytes are valid UTF-8, and
 * Windows-1252 otherwise — what a spreadsheet in Windows calls «CSV». A file that still has U+FFFD (a character already
 * lost, or saved so before) is refused: loading it would put «G\uFFFDmez» in a name.
 */
export function decodeStaffFile(bytes: Uint8Array): DecodedStaffFile {
  let text: string
  let encoding: DecodedStaffFile['encoding'] = 'utf-8'
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
    encoding = 'windows-1252'
  }
  if (text.includes('\uFFFD')) {
    throw new Error('El archivo trae caracteres dañados (�): vuelve a guardarlo como CSV UTF-8 desde la hoja.')
  }
  return { text: text.startsWith('\uFEFF') ? text.slice(1) : text, encoding }
}
