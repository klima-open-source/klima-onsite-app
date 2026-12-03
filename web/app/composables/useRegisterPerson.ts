import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { NewPerson, RegisteredPerson } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { registrationProblems, toNewPerson } from '~/features/people/registration'
import type { RegistrationForm } from '~/features/people/registration'
import { PeopleService } from '~/features/people/services/people'
import { ClaimableRole } from '~/features/people/types'

/**
 * «Registrar persona»: the form, the confirmation that restates who and what, and the one-time key the server
 * returns. The key lives only in `key` here — while the dialog that shows it is open; `dismiss()` (the dialog
 * closing, however it closes) wipes it and the form. It is not written to storage, the URL, `useState` or a log.
 *
 * A resident registers only storekeepers, on her own project (the project list holds just that one); the office
 * picks the role and the project. The server decides again.
 */
export function useRegisterPerson(
  isOffice: boolean,
  choices: ReturnType<typeof usePeopleProjects>,
  service: PeopleService = new PeopleService(),
) {
  const form = reactive<RegistrationForm>({
    cedula: '',
    name: '',
    company: '',
    role: ClaimableRole.STOREKEEPER,
    projectId: null,
  })
  const confirmation = useConfirmation<NewPerson>()
  /** The fields have been asked about once: only then are the problems shown. */
  const triedToContinue = ref(false)
  const key = ref<string | null>(null)
  const registered = shallowRef<RegisteredPerson | null>(null)

  /** The office picks the project; a resident's is the only one the list holds. */
  const effective = computed<RegistrationForm>(() => ({
    ...form,
    role: isOffice ? form.role : ClaimableRole.STOREKEEPER,
    projectId: isOffice ? form.projectId : (choices.projects.data?.[0]?.id ?? null),
  }))
  const problems = computed(() => (triedToContinue.value ? registrationProblems(effective.value) : []))
  const roleChoices = computed<ClaimableRole[]>(() =>
    isOffice ? Object.values(ClaimableRole) : [ClaimableRole.STOREKEEPER],
  )
  const projectName = computed(
    () => choices.projects.data?.find(({ id }) => id === confirmation.target?.projectId)?.name ?? '',
  )

  /** Opens the confirmation, or shows what is missing. Nothing reaches the server from here. */
  function ask() {
    triedToContinue.value = true
    const person = toNewPerson(effective.value)
    if (person !== null) confirmation.ask(person)
  }

  async function register() {
    const accepted = await confirmation.confirm(async (person) => {
      const answer = await service.register(person)
      key.value = answer.activationKey
      registered.value = answer.person
    })
    return accepted
  }

  function dismiss() {
    key.value = null
    registered.value = null
    form.cedula = ''
    form.name = ''
    form.company = ''
    form.projectId = null
    triedToContinue.value = false
  }

  return reactive({
    form,
    effective,
    problems,
    roleChoices,
    projectName,
    confirmation,
    key,
    registered,
    ask,
    register,
    dismiss,
  })
}
