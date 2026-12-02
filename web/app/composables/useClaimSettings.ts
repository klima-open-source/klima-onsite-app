import type { ClaimLimitsDraft, ClaimSettings, ClaimSwitchChange } from '~/features/people/types'
import { useConfirmation } from '~/composables/useConfirmation'
import { useQuery } from '~/composables/useQuery'
import { AppError } from '~/core/errors'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { limitsOutOfRange, validLimits } from '~/features/people/limits'
import { PeopleService } from '~/features/people/services/people'
import { ClaimSwitch } from '~/features/people/types'

function sameLimits(a: ClaimSettings['limits'], b: ClaimSettings['limits']): boolean {
  return (Object.keys(a) as (keyof ClaimSettings['limits'])[]).every((name) => a[name] === b[name])
}

/**
 * The office's settings: the switches (each with a confirmation) and the limits form. Before saving it reads the
 * settings again: if another office account changed them since this screen loaded them, nothing is saved, the
 * screen shows them as they are now and says so — a stale snapshot never overwrites someone else's change.
 */
export function useClaimSettings(service: PeopleService = new PeopleService()) {
  const settings = useQuery<ClaimSettings>()
  const change = useConfirmation<ClaimSwitchChange>()
  const limitsSave = useConfirmation<ClaimSettings['limits']>()
  const limitsDraft = ref<ClaimLimitsDraft | null>(null)
  const notice = ref<string | null>(null)

  async function load() {
    await settings.run(() => service.loadSettings())
    limitsDraft.value = settings.data ? { ...settings.data.limits } : null
  }

  /** The settings now, or the refusal to save over a change nobody here has seen. */
  async function freshSince(shown: ClaimSettings): Promise<ClaimSettings> {
    const fresh = await service.loadSettings()
    const unchanged =
      fresh.claimsOpen === shown.claimsOpen &&
      fresh.claimRequiresCode === shown.claimRequiresCode &&
      fresh.updatedAt === shown.updatedAt &&
      sameLimits(fresh.limits, shown.limits)
    if (!unchanged) {
      await load()
      throw new AppError('CONFLICT', PEOPLE_TEXTS.settingsChanged)
    }
    return fresh
  }

  function askSwitch(name: ClaimSwitch, value: boolean) {
    notice.value = null
    change.ask({ name, value })
  }

  async function applySwitch() {
    const shown = settings.data
    const accepted = await change.confirm(async ({ name, value }) => {
      if (shown === null) throw new Error(PEOPLE_TEXTS.settingsLoadError)
      const fresh = await freshSince(shown)
      await service.saveSwitches({
        claimsOpen: name === ClaimSwitch.CLAIMS_OPEN ? value : fresh.claimsOpen,
        claimRequiresCode: name === ClaimSwitch.REQUIRES_CODE ? value : fresh.claimRequiresCode,
      })
    })
    if (!accepted) return
    notice.value = PEOPLE_TEXTS.switchesSaved
    await load()
  }

  const outOfRange = computed(() =>
    limitsDraft.value && settings.data ? limitsOutOfRange(limitsDraft.value, settings.data.ranges) : [],
  )

  /** Saves the form once every limit is inside its range; the database checks the ranges again. */
  async function saveLimits() {
    const shown = settings.data
    const limits =
      limitsDraft.value && shown ? validLimits(limitsDraft.value, shown.ranges) : null
    if (limits === null) return
    notice.value = null
    limitsSave.ask(limits)
    const accepted = await limitsSave.confirm(async (toSave) => {
      if (shown === null) throw new Error(PEOPLE_TEXTS.settingsLoadError)
      await freshSince(shown)
      await service.saveLimits(toSave)
    })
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
