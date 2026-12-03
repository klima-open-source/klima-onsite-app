import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { RegisteredPerson } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { usePagedList } from '~/composables/usePagedList'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { PeopleService } from '~/features/people/services/people'

/**
 * «Personas»: who the caller sees and what she may do with each — restore her access (a new one-time key, shown
 * once and wiped by `dismissKey()`), retire, and, the office, reinstate, move her and join her to the email account she has. Each action goes through a
 * confirmation and the list is read again from the server once it has said yes; the actions offered are the ones
 * the server's flags allow.
 */
export function usePeopleOfProject(
  choices?: ReturnType<typeof usePeopleProjects>,
  service: PeopleService = new PeopleService(),
) {
  const people = usePagedList<RegisteredPerson>(
    (page) => service.listPeople(page),
    (person) => person.id,
  )
  const retirement = useConfirmation<RegisteredPerson>()
  const reinstatement = useConfirmation<RegisteredPerson>()
  const reset = useConfirmation<RegisteredPerson>()
  const move = useConfirmation<RegisteredPerson>()
  const link = useConfirmation<RegisteredPerson>()
  /** The email typed for a join: wiped when the question closes. */
  const linkEmail = ref('')
  const unlink = useConfirmation<RegisteredPerson>()
  const unlinkEmail = ref('')
  const unlinkReason = ref('')
  /** The project picked for a move; null until the office picks one. */
  const moveProjectId = ref<string | null>(null)
  const notice = ref<string | null>(null)
  /** The one-time key of a restored access; only while its dialog is open. */
  const key = ref<string | null>(null)
  const keyOwner = ref<string | null>(null)

  function askRetire(person: RegisteredPerson) {
    if (!person.canRetire) return
    notice.value = null
    retirement.ask(person)
  }

  function askReinstate(person: RegisteredPerson) {
    if (!person.canReinstate) return
    notice.value = null
    reinstatement.ask(person)
  }

  function askReset(person: RegisteredPerson) {
    if (!person.canReset) return
    notice.value = null
    reset.ask(person)
  }

  function askMove(person: RegisteredPerson) {
    if (!person.canMove) return
    notice.value = null
    moveProjectId.value = null
    move.ask(person)
  }

  function askLink(person: RegisteredPerson) {
    notice.value = null
    linkEmail.value = ''
    link.ask(person)
  }

  function askUnlink(person: RegisteredPerson) {
    notice.value = null
    unlinkEmail.value = ''
    unlinkReason.value = ''
    unlink.ask(person)
  }

  async function retire() {
    const person = retirement.target
    const accepted = await retirement.confirm((target) => service.retire(target.id))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.retiredNotice(person.name)
    await people.reload()
  }

  async function reinstate() {
    const person = reinstatement.target
    const accepted = await reinstatement.confirm((target) => service.reinstate(target.id))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.reinstatedNotice(person.name)
    await people.reload()
  }

  async function resetAccess() {
    const person = reset.target
    const accepted = await reset.confirm(async (target) => {
      const answer = await service.resetAccess(target.id)
      key.value = answer.activationKey
    })
    if (!accepted || person === null) return
    keyOwner.value = person.name
    await people.reload()
  }

  async function moveToProject() {
    const person = move.target
    const projectId = moveProjectId.value
    if (projectId === null) return
    const accepted = await move.confirm((target) => service.move(target.id, projectId))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.movedNotice(person.name)
    await people.reload()
  }

  async function linkAccount() {
    const person = link.target
    const email = linkEmail.value.trim()
    if (email === '') return
    const accepted = await link.confirm((target) => service.linkAccount(target.id, email))
    if (!accepted || person === null) return
    linkEmail.value = ''
    notice.value = PEOPLE_TEXTS.linkedNotice(person.name)
    await people.reload()
  }

  async function unlinkAccount() {
    const person = unlink.target
    const email = unlinkEmail.value.trim()
    const reason = unlinkReason.value.trim()
    if (email === '') return
    let ended = 0
    const accepted = await unlink.confirm(async (target) => {
      ended = (await service.unlinkAccount(target.id, email, reason || undefined)).endedAssignments
    })
    if (!accepted || person === null) return
    unlinkEmail.value = ''
    unlinkReason.value = ''
    notice.value = PEOPLE_TEXTS.unlinkedNotice(person.name, ended)
    await people.reload()
  }

  function dismissKey() {
    key.value = null
    keyOwner.value = null
  }

  return reactive({
    people,
    choices,
    retirement,
    reinstatement,
    reset,
    move,
    link,
    linkEmail,
    unlink,
    unlinkEmail,
    unlinkReason,
    moveProjectId,
    notice,
    key,
    keyOwner,
    askRetire,
    askReinstate,
    askReset,
    askMove,
    askLink,
    askUnlink,
    retire,
    reinstate,
    resetAccess,
    moveToProject,
    linkAccount,
    unlinkAccount,
    dismissKey,
  })
}
