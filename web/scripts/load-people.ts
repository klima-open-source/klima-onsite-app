#!/usr/bin/env bun
/**
 * Loads the company's staff list as people «registradas», with NO key, from the database owner's own connection — for
 * the weeks before anyone is in the app. A CSV in, counts out.
 *
 *   export NUXT_CEDULA_PEPPER='…'          # the same pepper the server has (Vercel); at least 32 characters
 *   export KLIMA_DB_URL='postgresql://…'   # Supabase → Project Settings → Database → Connection string (the owner's)
 *   bun run load-people listado.csv --dry-run   # reads and reports; connects to nothing, needs neither variable
 *   bun run load-people listado.csv             # loads
 *
 * Columns (any order, any case, with or without accents): Nombre, Empresa, Cédula, Cargo; optional Ubicación (read, not
 * kept), Código de obra, Correo. A job title that is only for attendance is left out and counted. Each cédula is
 * normalised and digested by the very modules the routes use, the job title becomes a role by the very function the
 * web import uses, and the rows go through `maintenance_register_people` in batches of 300, one transaction each: it is
 * safe to run the same file twice. The output is counts per outcome and the numbers of rows (from 1, after the header):
 * never a name, a cédula or an email, and neither variable is ever printed or written.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import type { ProjectOption } from '../app/features/assignments/types'
import type { RowOutcome } from '../app/features/people/import'
import { chunkRows, IMPORT_CHUNK_SIZE } from '../app/features/people/import'
import type { ImportOutcome, LinkOutcome } from '../app/features/people/types'
import { MIN_CEDULA_PEPPER_LENGTH } from '../server/utils/cedula-digest'
import { parseStaffCsv } from '../server/utils/staff-csv'
import { planLoad, reportOf } from '../server/utils/staff-loader'

const MIGRATION = '20261203000000_cedula_accounts'
const DELIMITER = '|'
/** Marks a payload inside the SQL text: it must not appear in the data. */
const QUOTE_TAG = '$staff_rows_7f3a$'

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function psqlPath(): string {
  const found = spawnSync('sh', ['-c', 'command -v psql'], { encoding: 'utf8' }).stdout.trim()
  if (found !== '') return found
  const brew = '/opt/homebrew/opt/postgresql@17/bin/psql'
  return existsSync(brew) ? brew : fail('Falta psql.')
}

/**
 * What `psql` reads from its environment in place of an argument: the connection string is taken apart here, so that the
 * password is never in a command line (`ps` shows those) and the child sees nothing else of ours (not the pepper).
 */
function connectionEnv(url: string): NodeJS.ProcessEnv {
  // By hand: the URL class refuses «postgresql://user@/db?host=/socket», a form the owner may well use.
  const match = /^postgres(?:ql)?:\/\/(?:([^:@/]*)(?::([^@]*))?@)?([^/?:]*)(?::(\d+))?\/?([^?]*)(?:\?(.*))?$/.exec(url)
  if (match === null) throw new LoadFailure('KLIMA_DB_URL no tiene la forma postgresql://usuario:clave@servidor:puerto/base.')
  const [, user = '', password = '', host = '', port = '', database = '', query = ''] = match
  const params = new URLSearchParams(query)
  const decode = (value: string) => decodeURIComponent(value)
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    PGHOST: params.get('host') ?? decode(host),
    PGPORT: params.get('port') ?? (port || '5432'),
    PGUSER: decode(user),
    PGDATABASE: decode(database) || 'postgres',
  }
  if (password !== '') env.PGPASSWORD = decode(password)
  const sslmode = params.get('sslmode')
  if (sslmode !== null) env.PGSSLMODE = sslmode
  return env
}

/** What the database said, as a class and nothing else: its detail lines can carry a row of the file. */
function errorClass(stderr: string): string {
  const state = /ERROR:\s+([0-9A-Z]{5})/.exec(stderr)?.[1]
  if (state !== undefined) return `SQLSTATE ${state}`
  return /ERROR/.test(stderr) ? 'error de la base, sin clase' : 'sin conexión o sin respuesta'
}

/** Runs SQL read from stdin (so no row is ever in a command line) and gives back its rows, without headers. */
function query(url: string, sql: string, where: string): string[][] {
  const run = spawnSync(psqlPath(), ['-X', '-At', '-F', DELIMITER, '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate'], {
    input: sql,
    encoding: 'utf8',
    env: connectionEnv(url),
  })
  if (run.status !== 0) throw new LoadFailure(`La base respondió con un error (${errorClass(run.stderr)}) ${where}.`)
  return run.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(DELIMITER))
}

/** A failure to report with what already went through, and nothing of the database's own words. */
class LoadFailure extends Error {}

function preflight(url: string): ProjectOption[] {
  const [present] = query(
    url,
    `select to_regclass('public.people') is not null, to_regclass('public.access_settings') is not null,
            to_regprocedure('public.maintenance_register_people(jsonb)') is not null;`,
    'al comprobar las migraciones',
  )
  if (present === undefined || present.some((value) => value !== 't')) {
    fail(`Falta una migración: aplica ${MIGRATION} (crea las personas, el interruptor y esta carga) antes de cargar.`)
  }
  return query(url, `select id, code, name from public.projects where active;`, 'al leer las obras').map(([id = '', code = '', name = '']) => ({
    id,
    code,
    name,
  }))
}

function loadBatch(url: string, payloads: unknown[], where: string): { idx: number; outcome: ImportOutcome; emailOutcome: LinkOutcome | null }[] {
  const json = JSON.stringify(payloads)
  if (json.includes(QUOTE_TAG)) fail('El archivo trae un texto que no se puede enviar. Revísalo.')
  return query(
    url,
    `select idx, outcome, coalesce(email_outcome::text, '') from public.maintenance_register_people(${QUOTE_TAG}${json}${QUOTE_TAG}::jsonb);`,
    where,
  ).map(([idx = '', outcome = '', email = '']) => ({
    idx: Number(idx),
    outcome: outcome as ImportOutcome,
    emailOutcome: email === '' ? null : (email as LinkOutcome),
  }))
}

function main(): void {
  const [path, ...flags] = process.argv.slice(2)
  const dryRun = flags.includes('--dry-run')
  if (path === undefined || path.startsWith('--') || flags.some((flag) => flag !== '--dry-run')) {
    fail('Uso: bun run load-people <listado.csv> [--dry-run]')
  }
  if (!existsSync(path)) fail('No encuentro el archivo.')

  const list = parseStaffCsv(readFileSync(path, 'utf8'))
  if (list.problem !== null) fail(`Al archivo le faltan columnas: ${list.problem.missing.join(', ')}.`)
  if (list.rows.length === 0) fail('El archivo no trae filas.')

  if (dryRun) {
    const plan = planLoad(list.rows, [], undefined)
    console.log(`${reportOf({ read: list.rows.length, problems: plan.problems, outcomes: [] })}`)
    console.log(`Se cargarían ${plan.wouldSend} de ${list.rows.length} filas (las obras no se comprueban sin conexión).`)
    return
  }

  const pepper = process.env.NUXT_CEDULA_PEPPER
  const url = process.env.KLIMA_DB_URL
  if (pepper === undefined || pepper.length < MIN_CEDULA_PEPPER_LENGTH) {
    fail(`Falta NUXT_CEDULA_PEPPER (al menos ${MIN_CEDULA_PEPPER_LENGTH} caracteres): la misma que tiene el servidor.`)
  }
  if (url === undefined || url === '') fail('Falta KLIMA_DB_URL (expórtala en tu terminal; no la escribas en el chat).')

  const projects = preflight(url)
  const plan = planLoad(list.rows, projects, pepper)
  const outcomes: RowOutcome[] = []
  const batches = chunkRows(plan.send, IMPORT_CHUNK_SIZE)
  for (const [position, batch] of batches.entries()) {
    try {
      for (const answer of loadBatch(url, batch.map(({ payload }) => payload), `en el lote ${position + 1} de ${batches.length} (desde la fila ${batch[0]?.number})`)) {
        const sent = batch[answer.idx]
        if (sent !== undefined) {
          outcomes.push({
            number: sent.number,
            outcome: answer.outcome,
            ...(answer.emailOutcome === null ? {} : { emailOutcome: answer.emailOutcome }),
          })
        }
      }
    } catch (err) {
      // What was already confirmed is not lost: every batch is its own transaction, and loading again repeats nothing.
      console.log(reportOf({ read: list.rows.length, problems: plan.problems, outcomes }))
      fail(err instanceof LoadFailure ? err.message : 'La carga se interrumpió.')
    }
  }
  console.log(reportOf({ read: list.rows.length, problems: plan.problems, outcomes }))
}

try {
  main()
} catch (err) {
  fail(err instanceof LoadFailure ? err.message : 'La carga se interrumpió.')
}
