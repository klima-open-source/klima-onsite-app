import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { RowOutcome } from '~/features/people/import'
import type { AppError } from '~/core/errors'
import { normalizeError } from '~/core/errors'
import {
  chunkRows,
  countOutcomes,
  emailFailures,
  failedOutcomes,
  outcomesOfChunk,
  parsePastedRows,
  previewRows,
  sendableRows,
} from '~/features/people/import'
import { PeopleService } from '~/features/people/services/people'
import type { ClaimableRole } from '~/features/people/types'

/**
 * The office's «Importar listado»: the rows pasted from a spreadsheet, what each would become, and the import in
 * calls of at most 300 rows. The cédulas live only in `text` while the form is open: they are never logged or stored,
 * and the text is cleared once the whole list went through. A call that fails stops the import there; importing the
 * same list again creates nothing twice, so it is safe to try again.
 */
export function useImportPeople(
  choices: ReturnType<typeof usePeopleProjects>,
  service: PeopleService = new PeopleService(),
) {
  const text = ref('')
  /** The role the office chose for a row, by its number: it wins over the one the job title maps to. */
  const overrides = ref(new Map<number, ClaimableRole>())
  const busy = ref(false)
  const error = shallowRef<AppError | null>(null)
  /** What the server answered for every row sent, by row number; null before any import. */
  const outcomes = shallowRef<RowOutcome[] | null>(null)
  /** Rows that were not sent: the ones with a problem the page already knew. */
  const skipped = ref(0)

  const rows = computed(() =>
    previewRows(parsePastedRows(text.value), choices.projects.data ?? [], overrides.value),
  )
  const sendable = computed(() => sendableRows(rows.value))
  const summary = computed(() =>
    outcomes.value === null
      ? null
      : {
          counts: countOutcomes(outcomes.value),
          failed: failedOutcomes(outcomes.value),
          emailFailed: emailFailures(outcomes.value),
          skipped: skipped.value,
        },
  )

  function chooseRole(number: number, role: ClaimableRole | null) {
    const next = new Map(overrides.value)
    if (role === null) next.delete(number)
    else next.set(number, role)
    overrides.value = next
  }

  async function submit() {
    if (busy.value || sendable.value.length === 0) return
    busy.value = true
    error.value = null
    outcomes.value = null
    skipped.value = rows.value.length - sendable.value.length
    const answered: RowOutcome[] = []
    try {
      for (const chunk of chunkRows(sendable.value)) {
        const report = await service.importPeople(chunk.map(({ row }) => row))
        answered.push(...outcomesOfChunk(chunk, report.results))
      }
      text.value = ''
      overrides.value = new Map()
    } catch (err) {
      error.value = normalizeError(err)
    } finally {
      outcomes.value = answered
      busy.value = false
    }
  }

  return reactive({ text, rows, sendable, busy, error, summary, chooseRole, submit })
}
