/** A list the screen pages through, as it stands: what has come, whether more follows, and whether it is coming or failed. */
export interface Listing<T> {
  items: readonly T[];
  hasMore: boolean;
  loading: boolean;
  /** The last ask failed (no signal, a server that did not answer): a line says so, the list stays as it was. */
  failed: boolean;
}

export function emptyListing<T>(): Listing<T> {
  return { items: [], hasMore: false, loading: false, failed: false };
}
