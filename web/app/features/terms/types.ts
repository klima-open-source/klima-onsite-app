/** Where a decision on the terms was made: the phone's system, or the browser. */
export enum ClientPlatform {
  ANDROID = 'android',
  IOS = 'ios',
  WEB = 'web',
}

/** What someone decided on a version of the terms, as the server tells it back. */
export interface TermsDecision {
  version: string
  accepted: boolean
  /** The server's own time of the decision. */
  decidedAt: string
}

/** The terms as one person sees them: the text, whether she must decide, and what she decided. */
export interface TermsStatus {
  version: string
  required: boolean
  text: string
  /** Her last decision, on any version; null when she never decided. */
  decision: TermsDecision | null
}
