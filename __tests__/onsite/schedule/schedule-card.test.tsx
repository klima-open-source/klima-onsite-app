/**
 * @jest-environment node
 */
import React from 'react';
import { ScrollView } from 'react-native';
import {
  QUIET_OUTBOX,
  SAMPLE_PHOTO_CARDS,
  SAMPLE_SCHEDULE_NONE,
  sampleScheduleCopy,
} from '../../../src/onsite/dev-gallery/samples';
import { HomeCards } from '../../../src/onsite/home/HomeCards';
import {
  SCHEDULE_CARD_ROW_TEST_ID,
  ScheduleCard,
} from '../../../src/onsite/schedule/ScheduleCard';
import {
  ACTIVITY_BAR_TEST_ID,
  SCHEDULE_BAR_TEST_ID,
  ScheduleScreenBody,
} from '../../../src/onsite/schedule/ScheduleScreen';
import { scheduleScreenOf } from '../../../src/onsite/schedule/schedule';
import { scheduleHomeViewOf } from '../../../src/onsite/schedule/schedule-view';
import type { ScheduleView } from '../../../src/onsite/schedule/use-my-schedule';
import { bogotaDay } from '../../../src/onsite/version';
import {
  buttonLabels,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const noop = () => undefined;

function view(over: Partial<ScheduleView> = {}): ScheduleView {
  return {
    enabled: true,
    copy: sampleScheduleCopy(1),
    fresh: true,
    settled: true,
    ...over,
  };
}

function cards(schedule: ReturnType<typeof scheduleHomeViewOf>, photo = true) {
  return render(
    <ScrollView>
      <HomeCards
        attendance={null}
        jornada={null}
        onTime={null}
        snapshot={QUIET_OUTBOX}
        resolved={[]}
        disabled={false}
        schedule={schedule}
        photoDay={
          photo ? { card: SAMPLE_PHOTO_CARDS.ask, onPress: noop } : null
        }
        onOpenJornada={noop}
        onOpenAvisos={noop}
        onOpenRecord={noop}
      />
    </ScrollView>,
  );
}

describe('the card «Cómo va la obra» on the home', () => {
  it('comes after the existing cards and before «Foto del día», leaving their order as it was', () => {
    const without = textsOf(cards(null));
    const withCard = textsOf(cards(scheduleHomeViewOf(view(), noop)));

    const card = withCard.indexOf('Cómo va la obra');
    expect(card).toBeGreaterThan(-1);
    const photo = withCard.indexOf('Foto del día · Entrada');
    expect(card).toBeLessThan(photo);
    expect(
      withCard.slice(0, without.indexOf('Foto del día · Entrada')),
    ).toEqual(without.slice(0, without.indexOf('Foto del día · Entrada')));
    expect(withCard.indexOf('Mi registro')).toBeLessThan(card);
  });

  it('says its lines in words, the most behind first, and the date of the data', () => {
    const texts = textsOf(cards(scheduleHomeViewOf(view(), noop), false));
    expect(texts).toEqual(
      expect.arrayContaining([
        'Cableado',
        'va atrás',
        'Montaje',
        'al día',
        'En marcha: Cimentaciones',
        '39 %',
        'Datos de ayer',
      ]),
    );
  });

  it('shows nothing for a person without an obra, and nothing when nothing is known and the ask is over', () => {
    const without = textsOf(cards(null));
    expect(
      textsOf(cards(scheduleHomeViewOf(view({ enabled: false }), noop))),
    ).toEqual(without);
    expect(
      textsOf(cards(scheduleHomeViewOf(view({ copy: null }), noop))),
    ).toEqual(without);
  });

  it('is quiet while the first answer has not come', () => {
    const texts = textsOf(
      cards(
        scheduleHomeViewOf(view({ copy: null, settled: false }), noop),
        false,
      ),
    );
    expect(texts).toContain('Un momento…');
  });

  it('says «Todavía no hay cronograma de esta obra.» for an obra without one', () => {
    const texts = textsOf(
      cards(
        scheduleHomeViewOf(view({ copy: SAMPLE_SCHEDULE_NONE }), noop),
        false,
      ),
    );
    expect(texts).toContain('Todavía no hay cronograma de esta obra.');
  });

  it('says the date of old data plainly', () => {
    const texts = textsOf(
      cards(
        scheduleHomeViewOf(view({ copy: sampleScheduleCopy(6) }), noop),
        false,
      ),
    ).join(' ');
    expect(texts).toMatch(/Sin actualizar desde el \d+ de \w+/);
  });

  it('opens its screen when tapped', () => {
    const open = jest.fn();
    const screen = render(
      <ScheduleCard
        view={{ card: scheduleHomeViewOf(view(), open)!.card, onPress: open }}
      />,
    );
    press(screen, 'Cómo va la obra');
    expect(open).toHaveBeenCalledTimes(1);
    expect(buttonLabels(screen)[0]).toContain('Cómo va la obra');
  });

  it('never says a word of watching or alerts, nor speaks to the person', () => {
    const all = [
      sampleScheduleCopy(0),
      sampleScheduleCopy(6),
      SAMPLE_SCHEDULE_NONE,
    ].flatMap(copy => {
      const home = scheduleHomeViewOf(view({ copy }), noop);
      return home ? textsOf(render(<ScheduleCard view={home} />)) : [];
    });
    expect(all.join(' ')).not.toMatch(
      /vigil|monitor|rastre|alerta|atrasad|culpa|\btu\b|\btú\b/i,
    );
  });
});

describe('the screen «Cómo va la obra»', () => {
  function screenOf(over: Partial<ScheduleView> = {}) {
    const schedule = view(over);
    return render(
      <ScheduleScreenBody
        view={scheduleScreenOf({
          enabled: schedule.enabled,
          copy: schedule.copy,
          settled: schedule.settled,
          fresh: schedule.fresh,
          today: bogotaDay(),
        })}
        onBack={noop}
      />,
    );
  }

  it('lists every milestone with its bar and its words', () => {
    const screen = screenOf();
    const texts = textsOf(screen);
    for (const name of ['Cableado', 'Montaje', 'Hincado', 'Puesta a tierra']) {
      expect(texts).toContain(name);
    }
    expect(texts).toContain('va atrás');
    expect(texts).toContain('va adelante');
    expect(texts).toContain('sin plan para comparar');
    expect(
      screen.root.findAllByProps({ testID: SCHEDULE_BAR_TEST_ID }).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('says the copy is the phone’s when there is no answer of this session', () => {
    expect(textsOf(screenOf({ fresh: false }))).toContain(
      'Guardado en el teléfono. Se actualiza cuando haya señal.',
    );
    expect(textsOf(screenOf())).not.toContain(
      'Guardado en el teléfono. Se actualiza cuando haya señal.',
    );
  });

  it('answers an obra without a schedule in words, and loading quietly', () => {
    expect(textsOf(screenOf({ copy: SAMPLE_SCHEDULE_NONE }))).toContain(
      'Todavía no hay cronograma de esta obra.',
    );
    expect(textsOf(screenOf({ copy: null, settled: false }))).toContain(
      'Un momento…',
    );
  });

  it('after the milestone, a «Construcción» section with every activity and its bar, and «Lo que viene llegando» with the supplies as Solarverso says them', () => {
    const screen = screenOf();
    const texts = textsOf(screen);
    expect(texts.indexOf('Hincado')).toBeLessThan(
      texts.indexOf('Construcción'),
    );
    expect(texts.indexOf('Construcción')).toBeLessThan(
      texts.indexOf('Lo que viene llegando'),
    );
    for (const text of [
      'Obra civil',
      'Listo',
      'Cimentaciones',
      '39 %',
      'Instalación DC',
      '0 %',
      'Paneles',
      'En zona franca · llega el 4 de diciembre de 2999',
      'Shelter',
      'Booking, sin fecha de llegada definida',
    ]) {
      expect(texts).toContain(text);
    }
    expect(
      screen.root.findAllByProps({ testID: ACTIVITY_BAR_TEST_ID }).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('shows neither section when the report has not been read', () => {
    const texts = textsOf(
      screenOf({ copy: sampleScheduleCopy(1, undefined, false) }),
    );
    expect(texts).not.toContain('Construcción');
    expect(texts).not.toContain('Lo que viene llegando');
  });
});

describe('the card’s structure', () => {
  const LONG = [
    {
      name: 'Adecuación de terreno y vía de acceso',
      edt: '6.1.1',
      progress: 39,
    },
  ];
  function rowsOf(over: Parameters<typeof scheduleHomeViewOf>[2] = false) {
    const base = sampleScheduleCopy(1);
    const home = scheduleHomeViewOf(
      view({
        copy: {
          ...base,
          schedule: { ...base.schedule, activities: LONG },
        },
      }),
      noop,
      over,
    )!;
    const screen = render(<ScheduleCard view={home} />);
    return {
      screen,
      rows: screen.root.findAll(
        node =>
          node.props.testID === SCHEDULE_CARD_ROW_TEST_ID &&
          typeof node.type === 'string',
      ),
    };
  }

  it('has at most three items and the date, each one row', () => {
    const { rows } = rowsOf();
    // Two milestones and the activity moving, then the date of the data.
    expect(rows).toHaveLength(4);
  });

  it('every text of a row is one line: it is cut with an ellipsis, never wrapped', () => {
    const { rows } = rowsOf();
    for (const row of rows) {
      const texts = row.findAll(node => node.props.numberOfLines !== undefined);
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) expect(text.props.numberOfLines).toBe(1);
    }
  });

  it('the name gives way and the value never does', () => {
    const { rows } = rowsOf();
    const activity = rows[2]!;
    const [label, value] = activity.children as Array<{
      props: { style: { flexShrink: number } };
    }>;
    expect(label?.props.style.flexShrink).toBe(1);
    expect(value?.props.style.flexShrink).toBe(0);
  });

  it('the long name and the value are both there, and a screen reader gets the whole line', () => {
    const { screen } = rowsOf();
    const texts = textsOf(screen);
    expect(texts).toContain('En marcha: Adecuación de terreno y vía de acceso');
    expect(texts).toContain('39 %');
    const button = screen.root.findByProps({ accessibilityRole: 'button' });
    expect(button.props.accessibilityLabel).toContain(
      'En marcha: Adecuación de terreno y vía de acceso (39 %)',
    );
  });

  it('on the storekeeper’s card the supply is a name and a date, one row', () => {
    const { rows } = rowsOf(true);
    expect(rows).toHaveLength(4);
    const texts = rows.flatMap(row =>
      row
        .findAll(node => typeof node.children[0] === 'string')
        .map(node => node.children[0] as string),
    );
    expect(texts).toContain('Llega: Paneles');
    expect(texts).toContain('4 de diciembre de 2999');
  });
});
