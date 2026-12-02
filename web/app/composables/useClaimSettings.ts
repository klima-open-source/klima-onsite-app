import type { ClaimLimits, ClaimSettings, ClaimSwitches } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { useQuery } from '~/composables/useQuery'
import { limitsOutOfRange, validLimits } from '~/features/people/limits'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { PeopleService } from '~/features/people/services/people'

/** The two switches that open and close the claims; each asks first, with what changing it means. */
type Switch = keyof ClaimSwitches

interface SwitchChange {
  name: Switch
  value: boolean
}

/** The office's settings: the switches (each with a confirmation) and the limits form. Reads again after each save. */
export function useClaimSettings(service: PeopleService = new PeopleService()) {
  const settings = useQuery<ClaimSettings>()
  const change = useConfirmation<SwitchChange>()
  const limitsDraft = ref<Record<keyof ClaimLimits, number | null> | null>(null)
  const limitsSave = useConfirmation<ClaimLimits>()
  const notice = ref<string | null>(null)

  async function load() {
    await settings.run(() => service.loadSettings())
    limitsDraft.value = settings.data ? { ...settings.data.limits } : null
  }

  function askSwitch(name: Switch, value: boolean) {
    notice.value = null
    change.ask({ name, value })
  }

  async function applySwitch() {
    const current = settings.data
    const accepted = await change.confirm(({ name, value }) => {
      if (current === null) throw new Error(PEOPLE_TEXTS.settingsLoadError)
      return service.saveSwitches({ claimsOpen: current.claimsOpen, claimRequiresCode: current.claimRequiresCode, [name]: value })
    })
    if (!accepted) return
    notice.value = PEOPLE_TEXTS.switchesSaved
    await load()
  }

  const outOfRange = computed(() => (limitsDraft.value ? limitsOutOfRange(limitsDraft.value) : []))

  /** Saves the form once every limit is inside its range; the database checks the ranges again. */
  async function saveLimits() {
    const limits = limitsDraft.value ? validLimits(limitsDraft.value) : null
    if (limits === null) return
    notice.value = null
    limitsSave.ask(limits)
    const accepted = await limitsSave.confirm((limits) => service.saveLimits(limits))
    if (!accepted) return
    notice.value = PEOPLE_TEXTS.limitsSaved
    await load()
  }

  return reactive({
    settings,
    change,
    limitsSave,
    limitsDraft,
    outOfRange,
    notice,
    load,
    askSwitch,
    applySwitch,
    saveLimits,
  })
}
