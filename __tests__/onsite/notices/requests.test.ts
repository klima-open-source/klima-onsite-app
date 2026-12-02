/**
 * @jest-environment node
 */
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { OutboxProblemKind } from '../../../src/onsite/outbox/outbox-controller';
import {
  avisosCardLine,
  changedSince,
  copyLine,
  requestLines,
  seenOf,
} from '../../../src/onsite/notices/requests';

const OPEN: MyBlocker = {
  id: 'b1',
  description: 'Prensaestopas BT',
  category: VarianceReason.MATERIALS,
  status: BlockerStatus.OPEN,
  openedAt: '2026-12-01T12:10:00.000Z',
  closedAt: null,
  closedByName: null,
};
const CLOSED: MyBlocker = {
  id: 'b2',
  description: 'Permiso del predio 3',
  category: VarianceReason.PERMITS,
  status: BlockerStatus.CLOSED,
  openedAt: '2026-11-30T12:10:00.000Z',
  closedAt: '2026-12-02T15:20:00.000Z',
  closedByName: 'Alejandro Ruiz',
};
const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};

describe('what changed since the person last looked', () => {
  it('a closing she has not seen is new; one she saw closed, or an open one, is not', () => {
    const later: MyBlocker = { ...CLOSED, id: 'b3', description: 'Cable 4 mm' };
    expect(
      changedSince([OPEN, later, CLOSED], {
        b1: BlockerStatus.OPEN,
        b2: BlockerStatus.CLOSED,
        b3: BlockerStatus.OPEN,
      }),
    ).toEqual([later]);
  });

  it('never looked: every closing is new to her, never an open one', () => {
    expect(changedSince([OPEN, CLOSED], null)).toEqual([CLOSED]);
  });

  it('a request opened and closed between two looks is new too', () => {
    expect(changedSince([CLOSED], { b1: BlockerStatus.OPEN })).toEqual([
      CLOSED,
    ]);
  });

  it('what she sees now is what she has seen', () => {
    expect(seenOf([OPEN, CLOSED])).toEqual({
      b1: BlockerStatus.OPEN,
      b2: BlockerStatus.CLOSED,
    });
  });
});

describe('each request, in words', () => {
  it('an open one: what it is about and since when', () => {
    expect(requestLines(OPEN)).toEqual({
      title: 'Prensaestopas BT',
      detail: 'Materiales o suministros',
      state: 'Abierto desde el 1 de diciembre',
    });
  });

  it('a closed one: when, and by whom', () => {
    expect(requestLines(CLOSED).state).toBe(
      'Resuelto el 2 de diciembre por Alejandro Ruiz',
    );
  });

  it('a closed one whose closer cannot be named: when, and nobody invented', () => {
    expect(requestLines({ ...CLOSED, closedByName: null }).state).toBe(
      'Resuelto el 2 de diciembre',
    );
  });
});

describe('the copy on the phone says when it is from', () => {
  it('«Copia del 2 de diciembre, 10:20 a. m.»', () => {
    expect(copyLine('2026-12-02T15:20:00.000Z')).toBe(
      'Copia del 2 de diciembre, 10:20 a. m.',
    );
  });
});

describe('the Avisos card', () => {
  it('what waits to be sent comes first', () => {
    expect(
      avisosCardLine({ ...QUIET, pendingMine: 1 }, [CLOSED]),
    ).toBe('1 reporte guardado. Sale solo cuando haya señal.');
    expect(
      avisosCardLine(
        {
          ...QUIET,
          lastError: {
            kind: OutboxProblemKind.NEEDS_ATTENTION,
            message: 'x',
          },
        },
        [CLOSED],
      ),
    ).toBe('Un reporte no se pudo enviar.');
  });

  it('then the newest request resolved since she last looked', () => {
    expect(avisosCardLine(QUIET, [CLOSED])).toBe(
      'Resuelto: Permiso del predio 3',
    );
  });

  it('nothing new: what the outbox says', () => {
    expect(avisosCardLine(QUIET, [])).toBe('Todo enviado');
  });
});
