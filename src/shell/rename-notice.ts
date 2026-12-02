/** Written when the notice is closed, and at once on a phone that had no face profiles at its first read. */
export const RENAME_NOTICE_SEEN_KEY = 'klima-onsite:rename-notice-seen';

export enum RenameNoticeStep {
  /** The attendance read or the mark has not answered yet: nothing is shown or written. */
  WAIT = 'wait',
  /** The phone had face profiles before it first ran Klima Onsite: the sheet, until it is closed. */
  SHOW = 'show',
  /** No face profiles at this install's first read: nobody here knew the old name. The mark is written, nothing shown. */
  SETTLE = 'settle',
  /** Seen, or settled: never again. */
  DONE = 'done',
}

/**
 * Once, to a phone that already had face profiles: those people knew the app
 * by its old name. The profiles are the attendance snapshot the shell already
 * reads (the bridge), so a phone that never marked attendance learns nothing
 * new and has nothing created for this. A phone whose first read finds none
 * settles it there and then: whoever enrolls a face afterwards met the app as
 * Klima Onsite.
 */
export function renameNoticeStep(state: {
  faceProfiles: number | null;
  seen: boolean | null;
}): RenameNoticeStep {
  if (state.seen === true) return RenameNoticeStep.DONE;
  if (state.seen === null || state.faceProfiles === null) {
    return RenameNoticeStep.WAIT;
  }
  return state.faceProfiles > 0
    ? RenameNoticeStep.SHOW
    : RenameNoticeStep.SETTLE;
}
