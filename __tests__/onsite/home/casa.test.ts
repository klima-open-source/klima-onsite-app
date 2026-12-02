/**
 * @jest-environment node
 */
import { SyncStage } from '~/features/reports/outbox';
import { MediaKind, ReportMoment } from '~/features/reports/types';
import { PendingReason } from '../../../src/onsite/report/capture-keeper';
import { ROUND_LINE_CHARS } from '../../../src/ui/RecordButton';
import { CASA_COPIED_TEXTS, CASA_TEXTS } from '../../../src/onsite/home/texts';
import { ChecklistItem } from '~/features/reports/checklist';
import { audioHint, PrimaryAction } from '~/features/reports/report-screen';
import { ReviewStatus } from '~/features/reports/review';
import {
  avisosLine,
  capturedLine,
  pendingChoices,
  guideFor,
  heardOf,
  jornadaLine,
  momentOnScreen,
  projectLabel,
  reportWindowLine,
  SentState,
  sentStateOf,
} from '../../../src/onsite/home/casa';
import { OutboxProblemKind } from '../../../src/onsite/outbox/outbox-controller';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { entry } from '../../../test-support/outbox-rules';

const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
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
  it('have the shared titles, in order, with the words of the moment', () => {
    expect(guideFor(ReportMoment.MIDDAY)).toEqual([
      {
        title: 'Qué se logró',
        label: 'Qué lograron en la mañana',
        help: 'Con cantidades: hincas, mesas, módulos, metros.',
      },
      {
        title: 'Qué sigue',
        label: 'Qué harán en la tarde',
        help: 'Frentes, cuadrillas y cuánto esperan avanzar.',
      },
      {
        title: 'Personal',
        label: 'Si sigue toda la gente',
        help: 'Quién llegó tarde o se fue.',
      },
      {
        title: 'Materiales y equipos',
        label: 'Qué material llegó y qué falta',
        help: 'Si llegó algo, la remisión en una foto.',
      },
      {
        title: 'Qué los frena',
        label: 'Qué los frena y si hubo accidentes',
        help: 'Lluvia, permisos, comunidad, daños; también casi accidentes.',
      },
    ]);
  });

  it('in the closing report of the day, «Qué sigue» is tomorrow', () => {
    expect(guideFor(ReportMoment.AFTERNOON)[1]).toMatchObject({
      title: 'Qué sigue',
      label: 'Qué harán mañana',
    });
    expect(guideFor(ReportMoment.MORNING)[0].label).toBe(
      'Cómo encontraron la obra',
    );
  });
});

describe('what the review heard, after sending', () => {
  const at = '2026-12-01T17:00:00.000Z'; // 12:00 in Bogotá: midday
  const review = {
    status: ReviewStatus.REVIEWED,
    covered: [ChecklistItem.PEOPLE, ChecklistItem.DONE],
    missing: [ChecklistItem.SUPPLIES],
    inaudible: false,
    prompt: null,
    summary: [],
    plan: [],
    tomorrowPlan: [],
    unusablePhotoIds: [],
  };

  it('heard with gaps: the points told and only the titles of what was missing — no sentence asking to record again', () => {
    expect(heardOf(entry('r', at, { review, needsReview: false }))).toEqual({
      told: ['Qué se logró', 'Personal'],
      missing: ['Materiales y equipos'],
      complete: false,
    });
    const many = heardOf(
      entry('r', at, {
        review: {
          ...review,
          missing: [ChecklistItem.PLAN, ChecklistItem.SUPPLIES],
        },
        needsReview: false,
      }),
    );
    expect(many?.missing).toEqual(['Qué sigue', 'Materiales y equipos']);
  });

  it('heard complete: every point told, and it says so', () => {
    expect(
      heardOf(
        entry('r', at, {
          review: {
            ...review,
            covered: [
              ChecklistItem.DONE,
              ChecklistItem.PLAN,
              ChecklistItem.PEOPLE,
              ChecklistItem.SUPPLIES,
              ChecklistItem.BLOCKERS,
            ],
            missing: [],
          },
          needsReview: false,
        }),
      ),
    ).toEqual({
      told: [
        'Qué se logró',
        'Qué sigue',
        'Personal',
        'Materiales y equipos',
        'Qué los frena',
      ],
      missing: [],
      complete: true,
    });
  });

  it('nothing heard (an inaudible note with nothing covered): nothing at all, never «5 cosas»', () => {
    expect(
      heardOf(
        entry('r', at, {
          review: {
            ...review,
            covered: [],
            missing: [
              ChecklistItem.DONE,
              ChecklistItem.PLAN,
              ChecklistItem.PEOPLE,
              ChecklistItem.SUPPLIES,
              ChecklistItem.BLOCKERS,
            ],
            inaudible: true,
          },
          needsReview: false,
        }),
      ),
    ).toBeNull();
  });

  it('nothing while no review covers what was captured, or none could be done', () => {
    expect(heardOf(entry('r', at, { review: null }))).toBeNull();
    expect(heardOf(entry('r', at, { review, needsReview: true }))).toBeNull();
    expect(
      heardOf(
        entry('r', at, {
          review: { ...review, status: ReviewStatus.UNAVAILABLE },
          needsReview: false,
        }),
      ),
    ).toBeNull();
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
  it('never says «Todo enviado» before the counts were read: a neutral line instead', () => {
    expect(avisosLine({ ...QUIET, countsKnown: false })).toBe(
      'Mirando lo guardado en este teléfono…',
    );
  });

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

describe('the lines of the round button', () => {
  /** How a line breaks at spaces, filling each line up to `width` characters. */
  function wrap(text: string, width: number): string[] {
    return text.split(' ').reduce<string[]>((lines, word) => {
      const last = lines.at(-1);
      if (last !== undefined && `${last} ${word}`.length <= width) {
        return [...lines.slice(0, -1), `${last} ${word}`];
      }
      return [...lines, word];
    }, []);
  }

  it('every line the home can put under AUDIO fits in two lines of the circle', () => {
    const lines = [
      ...[
        PrimaryAction.RECORD,
        PrimaryAction.SEND,
        PrimaryAction.RECORD_MISSING,
      ].flatMap(primary =>
        [0, 1, 2].flatMap(audios =>
          [false, true].map(listingToday =>
            audioHint({ primary, audios, listingToday }),
          ),
        ),
      ),
      CASA_TEXTS.stopHint,
      CASA_COPIED_TEXTS.openingMicrophone,
      CASA_COPIED_TEXTS.savingAudio,
    ];
    const tooLong = [...new Set(lines)].filter(
      line =>
        wrap(line, ROUND_LINE_CHARS).length > 2 ||
        wrap(line, ROUND_LINE_CHARS).some(
          part => part.length > ROUND_LINE_CHARS,
        ),
    );
    expect(tooLong).toEqual([]);
  });
});
