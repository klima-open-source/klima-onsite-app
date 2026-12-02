/**
 * @jest-environment node
 */
import { SyncStage } from '~/features/reports/outbox';
import { MediaKind, ReportMoment } from '~/features/reports/types';
import { PendingReason } from '../../../src/onsite/report/capture-keeper';
import {
  avisosLine,
  capturedLine,
  pendingChoices,
  guidePointsFor,
  jornadaLine,
  momentOnScreen,
  projectLabel,
  reportWindowLine,
  savedLine,
  SentState,
  sentStateOf,
} from '../../../src/onsite/home/casa';
import { GUIDE_POINTS } from '../../../src/onsite/home/texts';
import { OutboxProblemKind } from '../../../src/onsite/outbox/outbox-controller';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { entry } from '../../../test-support/outbox-rules';

const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
};

describe('the header of the reporter home', () => {
  it('names the project by code and name', () => {
    expect(
      projectLabel({ id: 'p1', code: '0054', name: 'Magangué Occidente' }),
    ).toBe('0054 · Magangué Occidente');
  });

  it('a report started at 10:58 is still the one in progress at 11:03: the morning', () => {
    const started = entry('r1', '2026-12-01T15:58:00.000Z'); // 10:58 in Bogotá
    const at1103 = new Date('2026-12-01T16:03:00.000Z');
    expect(momentOnScreen(started, at1103)).toBe(ReportMoment.MORNING);
    expect(momentOnScreen(undefined, at1103)).toBe(ReportMoment.MIDDAY);
  });

  it('says the report of the moment as a line', () => {
    expect(reportWindowLine(ReportMoment.MIDDAY)).toBe('Reporte del mediodía');
    expect(reportWindowLine(ReportMoment.MORNING)).toBe('Reporte de la mañana');
  });
});

describe('the five points', () => {
  it('are the approved copy, in order', () => {
    expect(GUIDE_POINTS).toEqual([
      {
        title: 'Qué se logró',
        detail: 'Desde el último reporte, con cantidades.',
      },
      { title: 'Qué sigue', detail: 'Las próximas 4 o 5 horas.' },
      { title: 'Personal', detail: 'Si está completo, y quién falta.' },
      { title: 'Materiales y equipos', detail: 'Qué falta y qué llegó.' },
      {
        title: 'Qué los frena',
        detail: 'Bloqueos y cualquier tema de seguridad.',
      },
    ]);
  });

  it('in the closing report of the day, «Qué sigue» is the plan of tomorrow', () => {
    expect(guidePointsFor(ReportMoment.AFTERNOON)[1]).toEqual({
      title: 'Qué sigue',
      detail: 'El plan de mañana.',
    });
    expect(guidePointsFor(ReportMoment.MORNING)).toBe(GUIDE_POINTS);
    expect(guidePointsFor(ReportMoment.MIDDAY)).toBe(GUIDE_POINTS);
    expect(
      guidePointsFor(ReportMoment.AFTERNOON).filter(
        (point, index) => point !== GUIDE_POINTS[index],
      ),
    ).toHaveLength(1);
  });
});

describe('what the report holds', () => {
  const audio = { kind: MediaKind.AUDIO };
  const photo = { kind: MediaKind.PHOTO };

  it('counts audios and photos in words', () => {
    expect(capturedLine([])).toBe('');
    expect(capturedLine([audio])).toBe('1 audio');
    expect(capturedLine([audio, audio])).toBe('2 audios');
    expect(capturedLine([photo])).toBe('1 foto');
    expect(capturedLine([audio, photo, photo])).toBe('1 audio y 2 fotos');
  });

  it('says it is saved on the phone, and nothing when there is nothing', () => {
    expect(savedLine([audio, photo])).toBe('Guardado: 1 audio y 1 foto');
    expect(savedLine([])).toBe('');
  });
});

describe('the Jornada card', () => {
  it('with nothing known, invites to mark, never a made-up time', () => {
    expect(jornadaLine(null)).toBe('Marca tu entrada y tu salida');
  });

  it('says what the attendance snapshot really holds', () => {
    expect(jornadaLine({ profiles: 0, ownerName: null, waiting: 0 })).toBe(
      'Inscribe tu cara para marcar',
    );
    expect(jornadaLine({ profiles: 1, ownerName: 'Ana', waiting: 0 })).toBe(
      'Perfil: Ana',
    );
    expect(jornadaLine({ profiles: 2, ownerName: null, waiting: 0 })).toBe(
      'Marca tu entrada y tu salida',
    );
    expect(jornadaLine({ profiles: 1, ownerName: 'Ana', waiting: 1 })).toBe(
      '1 marca por enviar',
    );
    expect(jornadaLine({ profiles: 1, ownerName: 'Ana', waiting: 3 })).toBe(
      '3 marcas por enviar',
    );
  });
});

describe('the Avisos card', () => {
  it('says the outbox: needs looking at, sending, kept, or all sent', () => {
    expect(avisosLine(QUIET)).toBe('Todo enviado');
    expect(avisosLine({ ...QUIET, pendingMine: 1 })).toBe(
      '1 reporte guardado. Sale solo cuando haya señal.',
    );
    expect(avisosLine({ ...QUIET, pendingMine: 2 })).toBe(
      '2 reportes guardados. Salen solos cuando haya señal.',
    );
    expect(avisosLine({ ...QUIET, pendingMine: 1, sendingNow: true })).toBe(
      'Enviando…',
    );
    expect(
      avisosLine({
        ...QUIET,
        pendingMine: 1,
        lastError: {
          kind: OutboxProblemKind.NEEDS_ATTENTION,
          message: 'No tienes acceso a esta obra.',
        },
      }),
    ).toBe('Un reporte no se pudo enviar.');
  });
});

describe('the report just sent', () => {
  it('is «Enviado» only once it went out', () => {
    const at = '2026-12-01T17:00:00.000Z';
    expect(sentStateOf(undefined, false)).toBeNull();
    expect(sentStateOf(entry('r', at, { stage: SyncStage.DONE }), false)).toBe(
      SentState.SENT,
    );
    expect(
      sentStateOf(entry('r', at, { stage: SyncStage.PENDING }), true),
    ).toBe(SentState.SENDING);
    expect(sentStateOf(entry('r', at, { stage: SyncStage.SAVED }), false)).toBe(
      SentState.WAITING,
    );
  });

  it('a report the server refused or held is never «Enviado»', () => {
    const at = '2026-12-01T17:00:00.000Z';
    expect(
      sentStateOf(entry('r', at, { stage: SyncStage.REJECTED }), false),
    ).toBe(SentState.ATTENTION);
    expect(
      sentStateOf(
        entry('r', at, { stage: SyncStage.SAVED, accessRefused: true }),
        true,
      ),
    ).toBe(SentState.ATTENTION);
  });
});

describe('a capture the phone could not keep', () => {
  it('offers what its reason allows', () => {
    expect(pendingChoices(PendingReason.NOT_KEPT, false)).toEqual({
      retry: true,
      discard: true,
      stillHere: true,
    });
    expect(pendingChoices(PendingReason.NO_SPACE, false)).toEqual({
      retry: true,
      discard: true,
      stillHere: true,
    });
    expect(pendingChoices(PendingReason.REFUSED, true)).toEqual({
      retry: false,
      discard: true,
      stillHere: true,
    });
    // Still growing: try again in a moment, nothing to throw away yet.
    expect(pendingChoices(PendingReason.STILL_WRITING, false)).toEqual({
      retry: true,
      discard: false,
      stillHere: true,
    });
    // Gone: only letting it go helps, and it is not «aquí».
    expect(pendingChoices(PendingReason.FILE_MISSING, false)).toEqual({
      retry: false,
      discard: true,
      stillHere: false,
    });
  });

  it('one without a reason is read by its failure', () => {
    expect(pendingChoices(undefined, true).retry).toBe(false);
    expect(pendingChoices(undefined, false).retry).toBe(true);
  });
});
