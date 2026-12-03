import type { PersonOfProject } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { usePagedList } from '~/composables/usePagedList'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { PeopleService } from '~/features/people/services/people'
import { PersonStatus } from '~/features/people/types'

/**
 * «Personas de mi obra»: who the caller may see, and who she may retire or — the office — bring back. Each
 * goes through a confirmation; the list is read again from the server once it has said yes.
 */
export function usePeopleOfProject(service: PeopleService = new PeopleService()) {
  const people = usePagedList<PersonOfProject>((page) => service.listPeople(page), (person) => person.id)
  const retirement = useConfirmation<PersonOfProject>()
  const reinstatement = useConfirmation<PersonOfProject>()
  const notice = ref<string | null>(null)

  function askRetire(person: PersonOfProject) {
    if (person.status !== PersonStatus.ACTIVE || !person.canRetire) return
    notice.value = null
    retirement.ask(person)
  }

  function askReinstate(person: PersonOfProject) {
    if (person.status !== PersonStatus.RETIRED) return
    notice.value = null
    reinstatement.ask(person)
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

  return reactive({ people, retirement, reinstatement, notice, askRetire, askReinstate, retire, reinstate })
}
