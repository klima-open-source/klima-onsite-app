import type { usePeopleProjects } from '~/composables/usePeopleProjects'
import type { ClaimableRole, KeyQuota, PeopleFilter, RegisteredPerson } from '~/features/people/types'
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
  /** What narrows the list; changing it starts from the first page, an action on a person does not. */
  const filter = reactive<PeopleFilter>({})
  const people = usePagedList<RegisteredPerson>(
    (page) => service.listPeople(page, { ...filter }),
    (person) => person.id,
  )
  const quota = shallowRef<KeyQuota | null>(null)
  const eraser = useConfirmation<RegisteredPerson>()
  const roleChange = useConfirmation<RegisteredPerson>()
  const newRole = ref<ClaimableRole | null>(null)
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
    await people.refresh()
  }

  async function reinstate() {
    const person = reinstatement.target
    const accepted = await reinstatement.confirm((target) => service.reinstate(target.id))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.reinstatedNotice(person.name)
    await people.refresh()
  }

  async function resetAccess() {
    const person = reset.target
    const accepted = await reset.confirm(async (target) => {
      const answer = await service.resetAccess(target.id)
      key.value = answer.activationKey
    })
    if (!accepted || person === null) return
    keyOwner.value = person.name
    await people.refresh()
    void loadQuota()
  }

  async function moveToProject() {
    const person = move.target
    const projectId = moveProjectId.value
    if (projectId === null) return
    const accepted = await move.confirm((target) => service.move(target.id, projectId))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.movedNotice(person.name)
    await people.refresh()
  }

  async function linkAccount() {
    const person = link.target
    const email = linkEmail.value.trim()
    if (email === '') return
    const accepted = await link.confirm((target) => service.linkAccount(target.id, email))
    if (!accepted || person === null) return
    linkEmail.value = ''
    notice.value = PEOPLE_TEXTS.linkedNotice(person.name)
    await people.refresh()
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
    await people.refresh()
  }

  async function loadQuota() {
    try {
      quota.value = await service.loadKeyQuota()
    } catch {
      // The count is a courtesy: without it the screen simply does not warn.
      quota.value = null
    }
  }

  /** Narrows the list (or clears it) and starts from the first page. */
  function applyFilter(next: PeopleFilter) {
    filter.q = next.q?.trim() || undefined
    filter.status = next.status
    filter.role = next.role
    filter.projectId = next.projectId
    return people.reload()
  }

  function askErase(person: RegisteredPerson) {
    notice.value = null
    eraser.ask(person)
  }

  async function erase() {
    const person = eraser.target
    const accepted = await eraser.confirm((target) => service.erase(target.id))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.erasedNotice(person.name)
    await people.refresh()
  }

  function askRoleChange(person: RegisteredPerson) {
    notice.value = null
    newRole.value = person.role
    roleChange.ask(person)
  }

  async function changeRole() {
    const person = roleChange.target
    const role = newRole.value
    if (role === null) return
    const accepted = await roleChange.confirm((target) => service.changeRole(target.id, role))
    if (!accepted || person === null) return
    notice.value = PEOPLE_TEXTS.roleChangedNotice(person.name)
    await people.refresh()
  }

  function dismissKey() {
    key.value = null
    keyOwner.value = null
  }

  return reactive({
    people,
    filter,
    quota,
    eraser,
    roleChange,
    newRole,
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
    loadQuota,
    applyFilter,
    askErase,
    erase,
    askRoleChange,
    changeRole,
  })
}
