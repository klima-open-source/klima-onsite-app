/**
 * @jest-environment node
 */
import React from 'react';
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import { AvisosView } from '../../../src/onsite/home/AvisosScreen';
import type { RequestsView } from '../../../src/onsite/notices/use-my-requests';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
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
const FRESH: RequestsView = {
  available: true,
  copy: { items: [OPEN, CLOSED], fetchedAt: '2026-12-02T15:20:00.000Z' },
  changed: [],
  fresh: true,
  failed: false,
};

function texts(
  requests: RequestsView,
  snapshot: OutboxSnapshot = QUIET,
): string[] {
  return textsOf(
    render(
      <AvisosView
        snapshot={snapshot}
        requests={requests}
        onSendNow={jest.fn()}
        onBack={jest.fn()}
      />,
    ),
  );
}

describe('«Avisos»: what waits to be sent, then «Lo que pediste»', () => {
  it('what waits to be sent comes first, then what she asked for', () => {
    const shown = texts(FRESH, { ...QUIET, pendingMine: 1 });
    expect(shown.indexOf('Por enviar')).toBeGreaterThan(-1);
    expect(shown.indexOf('Por enviar')).toBeLessThan(
      shown.indexOf('Lo que pediste'),
    );
  });

  it('an open request: what, about what, since when; a closed one: when and by whom', () => {
    expect(texts(FRESH)).toEqual(
      expect.arrayContaining([
        'Lo que pediste',
        'Prensaestopas BT',
        'Materiales o suministros',
        'Abierto desde el 1 de diciembre',
        'Permiso del predio 3',
        'Permisos o trámites',
        'Resuelto el 2 de diciembre por Alejandro Ruiz',
      ]),
    );
  });

  it('without signal: the last copy, with its date — never an error', () => {
    const shown = texts({ ...FRESH, fresh: false, failed: true });
    expect(shown).toEqual(
      expect.arrayContaining([
        'Prensaestopas BT',
        'Copia del 2 de diciembre, 10:20 a. m.',
        'Se actualiza cuando haya señal.',
      ]),
    );
    expect(shown.join(' ')).not.toMatch(/error|falló|no se pudo/i);
  });

  it('no copy yet: looking, or «Se ve cuando haya señal.» without signal', () => {
    expect(texts({ ...FRESH, copy: null, fresh: false })).toContain(
      'Buscando lo que pediste…',
    );
    expect(
      texts({ ...FRESH, copy: null, fresh: false, failed: true }),
    ).toContain('Se ve cuando haya señal.');
  });

  it('nothing asked yet: says where it will show', () => {
    expect(
      texts({ ...FRESH, copy: { items: [], fetchedAt: FRESH.copy!.fetchedAt } }),
    ).toContain('Cuando pidas algo en un reporte, aquí ves en qué va.');
  });

  it('nobody whose requests these could be: no section at all', () => {
    const shown = texts({ ...FRESH, available: false, copy: null });
    expect(shown).not.toContain('Lo que pediste');
    expect(shown).toContain('Todo enviado');
  });
});
