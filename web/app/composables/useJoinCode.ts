import { useConfirmation } from '~/composables/useConfirmation'
import { useQuery } from '~/composables/useQuery'
import { PeopleService } from '~/features/people/services/people'
import type { JoinCodeStatus } from '~/features/people/types'

/**
 * The project's join code. The server hands the code over once, when it is put: it lives here only while the
 * dialog that shows it is open — `dismiss()` (the dialog closing, however it closes) wipes it. It is never
 * written to storage, the URL or a log, and rotating again replaces it.
 */
export function useJoinCode(service: PeopleService = new PeopleService()) {
  const status = useQuery<JoinCodeStatus>()
  const rotation = useConfirmation<true>()
  /** The code on screen; null whenever the dialog is closed. */
  const code = ref<string | null>(null)

  async function rotate() {
    const accepted = await rotation.confirm(async () => {
      const rotated = await service.rotateJoinCode()
      code.value = rotated.code
    })
    if (accepted) await status.run(() => service.joinCodeStatus())
  }

  function dismiss() {
    code.value = null
  }

  return reactive({
    status,
    rotation,
    code,
    load: () => status.run(() => service.joinCodeStatus()),
    askRotate: () => rotation.ask(true),
    rotate,
    dismiss,
  })
}
