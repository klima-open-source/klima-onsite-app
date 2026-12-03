/**
 * @jest-environment node
 */
import type { TodayPhotoPoints } from '~/features/fotograma/types';
import {
  PhotoCardState,
  photoCardOf,
} from '../../../src/onsite/photo-day/photo-day';

// What the card of «Foto del día» says, from what the phone knows. The rules are the owner's: the server's word
// that a point is covered stops the asking; without it the card keeps asking; no points means nothing, except to
// the resident, who is offered to create one.

const TODAY = '2026-12-03';
const ENTRADA = { id: 'p1', name: 'Entrada', hint: null, covered: false };
const NORTE = { id: 'p2', name: 'Esquina norte', hint: 'Mirando al río', covered: false };

function answer(
  points: TodayPhotoPoints['points'],
  today = TODAY,
): TodayPhotoPoints {
  return { today, projectId: 'obra', points };
}

const input = (changes: Partial<Parameters<typeof photoCardOf>[0]> = {}) => ({
  canCreate: false,
  answer: answer([ENTRADA]),
  today: TODAY,
  queuedPointIds: [],
  ...changes,
});

describe('an obra with no points', () => {
  it('shows nothing to whoever is not its resident', () => {
    expect(photoCardOf(input({ answer: answer([]) }))).toEqual({
      state: PhotoCardState.HIDDEN,
      point: null,
    });
    expect(photoCardOf(input({ answer: null }))).toEqual({
      state: PhotoCardState.HIDDEN,
      point: null,
    });
  });

  it('offers the resident to create one, also while nothing is known yet', () => {
    expect(
      photoCardOf(input({ canCreate: true, answer: answer([]) })).state,
    ).toBe(PhotoCardState.CREATE);
    expect(photoCardOf(input({ canCreate: true, answer: null })).state).toBe(
      PhotoCardState.CREATE,
    );
  });

  it('a resident whose obra has points is not offered to create another', () => {
    expect(photoCardOf(input({ canCreate: true })).state).toBe(PhotoCardState.ASK);
  });
});

describe('an obra with points', () => {
  it('asks for the point still to be photographed today', () => {
    expect(photoCardOf(input())).toEqual({
      state: PhotoCardState.ASK,
      point: ENTRADA,
    });
  });

  it('asks for the first of several that is not covered', () => {
    const card = photoCardOf(
      input({ answer: answer([{ ...ENTRADA, covered: true }, NORTE]) }),
    );
    expect(card).toEqual({ state: PhotoCardState.ASK, point: NORTE });
  });

  it('stops asking once the server says every point is covered today', () => {
    const card = photoCardOf(
      input({
        answer: answer([
          { ...ENTRADA, covered: true },
          { ...NORTE, covered: true },
        ]),
      }),
    );
    expect(card).toEqual({ state: PhotoCardState.COVERED, point: null });
  });

  it('keeps asking when what it knows is from another day: nothing is known to be covered', () => {
    const card = photoCardOf(
      input({ answer: answer([{ ...ENTRADA, covered: true }], '2026-12-02') }),
    );
    expect(card.state).toBe(PhotoCardState.ASK);
  });

  it('keeps asking while offline: nothing says it is covered, and a duplicate is fine', () => {
    expect(photoCardOf(input({ answer: answer([ENTRADA]) })).state).toBe(
      PhotoCardState.ASK,
    );
  });
});

describe('a frame the person took and is still on the phone', () => {
  it('is said, with the point it is for', () => {
    expect(photoCardOf(input({ queuedPointIds: ['p1'] }))).toEqual({
      state: PhotoCardState.QUEUED,
      point: ENTRADA,
    });
  });

  it('asks for the next point first when one is still untouched', () => {
    const card = photoCardOf(
      input({ answer: answer([ENTRADA, NORTE]), queuedPointIds: ['p1'] }),
    );
    expect(card).toEqual({ state: PhotoCardState.ASK, point: NORTE });
  });

  it('a queued frame of a point the server already covers changes nothing: covered', () => {
    const card = photoCardOf(
      input({
        answer: answer([{ ...ENTRADA, covered: true }]),
        queuedPointIds: ['p1'],
      }),
    );
    expect(card.state).toBe(PhotoCardState.COVERED);
  });
});
