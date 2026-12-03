import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { RowOutcome } from '~/features/people/import'
import type { AppError } from '~/core/errors'
import { normalizeError } from '~/core/errors'
import {
  chunkRows,
  countOutcomes,
  ImportProblem,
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
  /** The role the office chose for a person, by her `rowKey` (never the line, which moves when the text is edited): it wins over the job title's. */
  const overrides = ref(new Map<string, ClaimableRole>())
  /** The office said, for this very list, that people whose project code did not resolve are imported with no project. */
  const withoutProject = ref(false)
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
  /** Rows that name a project code the database did not resolve (or could not, while the projects were not loaded). */
  const unresolved = computed(() => rows.value.filter((row) => row.problem === ImportProblem.UNKNOWN_PROJECT).length)
  const needsProjects = computed(() => rows.value.some((row) => row.projectCode !== ''))
  /** The projects are there, or no row asks for one: an import never goes out blind to what a code means. */
  const projectsReady = computed(() => !needsProjects.value || (choices.projects.data !== null && !choices.projects.error))
  const canSubmit = computed(
    () => !busy.value && sendable.value.length > 0 && projectsReady.value && (unresolved.value === 0 || withoutProject.value),
  )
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

  function chooseRole(key: string, role: ClaimableRole | null) {
    const next = new Map(overrides.value)
    if (role === null) next.delete(key)
    else next.set(key, role)
    overrides.value = next
  }

  /** Reads the projects again after a failure. */
  function retryProjects() {
    return choices.load()
  }

  async function submit() {
    if (!canSubmit.value) return
    busy.value = true
    error.value = null
    outcomes.value = null
    skipped.value = rows.value.length - sendable.value.length
    const answered: RowOutcome[] = []
    try {
      for (const chunk of chunkRows(sendable.value)) {
        const report = await service.importPeople(chunk.map(({ row }) => row))
        // An answer for fewer rows than were sent would make the count look complete.
        if (report.results.length !== chunk.length) throw new Error('El servidor respondió de menos: repite la importación, no duplica a nadie.')
        answered.push(...outcomesOfChunk(chunk, report.results))
      }
      text.value = ''
      overrides.value = new Map()
      withoutProject.value = false
    } catch (err) {
      error.value = normalizeError(err)
    } finally {
      outcomes.value = answered
      busy.value = false
    }
  }

  return reactive({
    text,
    rows,
    sendable,
    unresolved,
    withoutProject,
    projectsReady,
    canSubmit,
    busy,
    error,
    summary,
    chooseRole,
    retryProjects,
    submit,
  })
}
