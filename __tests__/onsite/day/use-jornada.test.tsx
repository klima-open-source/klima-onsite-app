/**
 * @jest-environment node
 */
import React from 'react';
import { Text } from 'react-native';
import { act } from 'react-test-renderer';
import { MarkKind } from '../../../src/day/types';
import { flush, render, rerender, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const mockMarks = jest.fn();
jest.mock('../../../src/facial/bridge', () => ({
  ATTENDANCE_BRIDGE_TIMEOUT_MS: 1_500,
  createAttendanceBridge: () => ({
    marks: (...args: unknown[]) => mockMarks(...args),
  }),
}));

import { JornadaProvider, useJornada } from '../../../src/onsite/day/use-jornada';

const NOW = new Date('2026-12-02T15:10:00-05:00');

function Probe(): React.JSX.Element {
  const { jornada, today } = useJornada();
  return (
    <Text>
      {jornada === null
        ? `nada ${today}`
        : `${today} ${jornada.today.minutes ?? '-'} ${jornada.month.completeDays}`}
    </Text>
  );
}

function tree(owner: number | null) {
  return (
    <JornadaProvider ownerPersonaId={owner}>
      <Probe />
    </JornadaProvider>
  );
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
  mockMarks.mockReset();
  mockMarks.mockResolvedValue([
    { kind: MarkKind.ENTRADA, at: '2026-12-01T07:00:00-05:00', sent: true },
    { kind: MarkKind.SALIDA, at: '2026-12-01T17:30:00-05:00', sent: true },
    { kind: MarkKind.ENTRADA, at: '2026-12-02T07:00:00-05:00', sent: false },
  ]);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the hours of this phone, for the whole Klima stack', () => {
  it('reads the owner’s marks from the start of the week or the month, whichever is first', async () => {
    const renderer = render(tree(7));
    await flush();
    expect(mockMarks).toHaveBeenCalledWith(7, '2026-11-30', '2026-12-02');
    expect(textsOf(renderer)).toEqual(['2026-12-02 490 1']);
  });

  it('with nobody to read for, reads nothing and knows nothing', async () => {
    const renderer = render(tree(null));
    await flush();
    expect(mockMarks).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toEqual(['nada 2026-12-02']);
  });

  it('the running hours move with the clock, without reading again', async () => {
    const renderer = render(tree(7));
    await flush();
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(textsOf(renderer)).toEqual(['2026-12-02 491 1']);
    expect(mockMarks).toHaveBeenCalledTimes(1);
  });

  it('another owner: the other person’s marks, never the first one’s', async () => {
    const renderer = render(tree(7));
    await flush();
    mockMarks.mockResolvedValue([]);
    rerender(renderer, tree(8));
    expect(textsOf(renderer)).toEqual(['nada 2026-12-02']);
    await flush();
    expect(mockMarks).toHaveBeenLastCalledWith(8, '2026-11-30', '2026-12-02');
    expect(textsOf(renderer)).toEqual(['2026-12-02 - 0']);
  });

  it('a national holiday has no estimated extra, as a Sunday: 8 December, ten hours, nothing over', async () => {
    jest.setSystemTime(new Date('2026-12-09T15:10:00-05:00'));
    mockMarks.mockResolvedValue([
      { kind: MarkKind.ENTRADA, at: '2026-12-07T07:00:00-05:00', sent: true },
      { kind: MarkKind.SALIDA, at: '2026-12-07T17:30:00-05:00', sent: true },
      { kind: MarkKind.ENTRADA, at: '2026-12-08T07:00:00-05:00', sent: true },
      { kind: MarkKind.SALIDA, at: '2026-12-08T17:30:00-05:00', sent: true },
    ]);
    function Extra(): React.JSX.Element {
      const { jornada } = useJornada();
      return (
        <Text>{`${jornada?.month.completeDays ?? '-'} ${
          jornada?.month.extraMinutes ?? '-'
        }`}</Text>
      );
    }
    const renderer = render(
      <JornadaProvider ownerPersonaId={7}>
        <Extra />
      </JornadaProvider>,
    );
    await flush();
    // Two complete days; only Monday the 7th adds its 2 h 30 min.
    expect(textsOf(renderer)).toEqual(['2 150']);
  });

  it('outside a provider: nothing, and nothing is read', () => {
    const renderer = render(<Probe />);
    expect(textsOf(renderer)).toEqual([expect.stringMatching(/^nada /)]);
    expect(mockMarks).not.toHaveBeenCalled();
  });
});
