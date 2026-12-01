/**
 * Leaving the report screen while something there would be lost. The report
 * says why it cannot be left (`reason`, from `leaveBlockReason`); whatever
 * leaves — a link, the menu, signing out — asks `mayLeave()` first. When it
 * may not, the one line why is shown (`notice`) instead of nothing happening.
 */

/** One time the screen could not be left: a new one each time, even with the same words. */
export interface LeaveNotice {
  text: string
  at: number
}

export function useReportGuard() {
  const reason = useState<string | null>('report-guard:reason', () => null)
  const notice = useState<LeaveNotice | null>('report-guard:notice', () => null)
  /**
   * What only the screen holds, that reloading the page would lose although
   * leaving by the menu would not (the tap saves it first): on the report
   * screen, text typed in the last seconds or a photo on its way back from the
   * camera; in the office composer (`NoticeComposer`), an office report being
   * recorded, kept, typed, confirmed or sent. A new version of the app waits
   * for it as it waits for `reason` (`plugins/app-update.client.ts`).
   */
  const unsaved = useState('report-guard:unsaved', () => false)

  /** True when leaving is fine now; otherwise shows why, and is false. */
  function mayLeave(): boolean {
    if (reason.value === null) return true
    notice.value = { text: reason.value, at: Date.now() }
    return false
  }

  return { reason, notice, unsaved, mayLeave }
}
