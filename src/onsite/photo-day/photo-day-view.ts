import { PhotoCardState, PhotoFlowMode } from './photo-day';
import type { PhotoDayView } from './PhotoDayCard';
import type { PhotoDayState } from './use-photo-day';

/**
 * What a home is given to show the card, from what the stack knows: the card, and where its action leads — the
 * creation of a point for the resident of an obra with none, letting go of a refused photo once it has been read,
 * the camera for everyone else.
 */
export function photoDayViewOf(
  state: PhotoDayState,
  open: (mode: PhotoFlowMode) => void,
): PhotoDayView | null {
  const { card } = state;
  if (card.state === PhotoCardState.HIDDEN) return null;
  if (card.state === PhotoCardState.REFUSED) {
    return { card, onPress: state.discardRefused };
  }
  const mode =
    card.state === PhotoCardState.CREATE
      ? PhotoFlowMode.CREATE
      : PhotoFlowMode.CAPTURE;
  return { card, onPress: () => open(mode) };
}
