import type { AccessSwitch } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { useQuery } from '~/composables/useQuery'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { PeopleService } from '~/features/people/services/people'

/** The office's switch for access by cédula: the change asks first, and the screen shows what the server holds after it. */
export function useAccessSwitch(service: PeopleService = new PeopleService()) {
  const state = useQuery<AccessSwitch>()
  /** The value the office asked for, waiting for her confirmation. */
  const change = useConfirmation<boolean>()
  const notice = ref<string | null>(null)

  const load = () => state.run(() => service.loadAccessSwitch())

  function ask(enabled: boolean) {
    notice.value = null
    change.ask(enabled)
  }

  async function apply() {
    const accepted = await change.confirm((enabled) => service.saveAccessSwitch(enabled))
    if (!accepted) return
    notice.value = PEOPLE_TEXTS.switchSaved
    await load()
  }

  return reactive({ state, change, notice, load, ask, apply })
}
