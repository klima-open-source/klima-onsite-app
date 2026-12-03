/** How a frame was framed: from the point's own angle, or from another one when that was not possible. */
export enum PhotoFraming {
  SAME = 'same',
  DIFFERENT = 'different',
}

/** A point the caller is asked about today, in her own obra. */
export interface TodayPhotoPoint {
  id: string
  name: string
  hint: string | null
  /** A frame of this point has been accepted today (the Bogotá day). */
  covered: boolean
  /** The version of the reference photo: a phone that has this one does not fetch it again. */
  referenceKey: string
}

/** What «Foto del día» asks of the caller today. `today` is the server's Bogotá day. */
export interface TodayPhotoPoints {
  today: string
  /** The obra the points are of; null when the caller has none (so none to ask about). */
  projectId: string | null
  points: TodayPhotoPoint[]
}

/** A photo point, with the obra it belongs to, as the office reads it. */
export interface PhotoPoint {
  id: string
  projectId: string
  projectCode: string
  projectName: string
  name: string
  hint: string | null
  createdAt: string
  /** Null while the point is active. */
  retiredAt: string | null
}

/** One frame of a point: the photo itself is read apart, by its id. */
export interface PhotoFrame {
  id: string
  pointId: string
  /** The Bogotá day it counts for, `YYYY-MM-DD`. */
  takenOn: string
  takenAt: string
  takerName: string
  framing: PhotoFraming
  /** The first accepted of its day: the one that covers it. */
  firstOfDay: boolean
  /** When it was posted to the obra's thread; null if not yet, or if it is not the first of its day. */
  publishedAt: string | null
  /** It waited in the phone's outbox: its time is the phone's word, and it never counted as today's. */
  late: boolean
  /** Where the photo is read from: this server, which serves it without metadata. */
  imageUrl: string
  /** Set aside after failing to be posted (or too old to be posted): an admin may reopen it. */
  gaveUp: boolean
}

/** A page of frames, oldest first: `next` is where the following page begins (a cursor), null at the end. */
export interface FramePage {
  items: PhotoFrame[]
  hasMore: boolean
  next: string | null
}
