/**
 * @jest-environment node
 */
import React from 'react';
import { HomeCards } from '../../../src/onsite/home/HomeCards';
import { RecorderPhase } from '../../../src/onsite/home/use-report';
import { InventoryCard } from '../../../src/onsite/inventory/InventoryCard';
import { InventoryHomeView } from '../../../src/onsite/inventory/InventoryHomeView';
import { EditMovementView } from '../../../src/onsite/inventory/EditMovementView';
import { ReviewView } from '../../../src/onsite/inventory/ReviewView';
import { SavedView } from '../../../src/onsite/inventory/SavedView';
import { DictationRefusal } from '../../../src/onsite/inventory/dictation-verdict';
import { editOf, EditProblem } from '../../../src/onsite/inventory/inventory-rows';
import { emptyListing } from '../../../src/onsite/inventory/listing';
import { INVENTORY_TEXTS } from '../../../src/onsite/inventory/texts';
import {
  LOADED_LISTING,
  QUIET_OUTBOX,
  SAMPLE_BALANCES,
  SAMPLE_INVENTORY_CARDS,
  SAMPLE_PHOTO_CARDS,
  SAMPLE_REVIEW_ROWS,
  SAMPLE_TODAY,
} from '../../../src/onsite/dev-gallery/samples';
import {
  buttonLabels,
  findButton,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const noop = () => undefined;

function cards(extra: Partial<React.ComponentProps<typeof HomeCards>> = {}) {
  return render(
    <HomeCards
      attendance={null}
      jornada={null}
      onTime={null}
      snapshot={QUIET_OUTBOX}
      resolved={[]}
      disabled={false}
      onOpenJornada={noop}
      onOpenAvisos={noop}
      onOpenRecord={noop}
      {...extra}
    />,
  );
}

describe('the card «Inventario» on the home', () => {
  it('goes after the existing cards and before «Foto del día», and the others stay where they were', () => {
    const renderer = cards({
      inventory: { card: SAMPLE_INVENTORY_CARDS.idle, onPress: noop },
      photoDay: { card: SAMPLE_PHOTO_CARDS.ask, onPress: noop },
    });

    expect(buttonLabels(renderer)).toEqual([
      expect.stringMatching(/^Jornada/),
      expect.stringMatching(/^Avisos/),
      expect.stringMatching(/^Mi registro/),
      'Dictar movimientos',
      'Tomar foto',
    ]);
  });

  it('is not on any other home: without it, nothing of it is there', () => {
    const renderer = cards({ photoDay: { card: SAMPLE_PHOTO_CARDS.ask, onPress: noop } });

    expect(hasButton(renderer, 'Dictar movimientos')).toBe(false);
    expect(textsOf(renderer)).not.toContain('Inventario');
  });

  it('has the one action «Dictar movimientos», and opens on it', () => {
    const open = jest.fn();
    const renderer = render(<InventoryCard card={SAMPLE_INVENTORY_CARDS.idle} onPress={open} />);

    expect(textsOf(renderer)).toEqual(expect.arrayContaining(['Inventario', 'Di lo que entró o salió del almacén.']));
    expect(buttonLabels(renderer)).toEqual(['Dictar movimientos']);
    press(renderer, 'Dictar movimientos');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('tells each state in one line', () => {
    const line = (card: (typeof SAMPLE_INVENTORY_CARDS)['idle']) =>
      textsOf(render(<InventoryCard card={card} onPress={noop} />));
    expect(line(SAMPLE_INVENTORY_CARDS.queued)).toContain('2 grabaciones esperando señal.');
    expect(line(SAMPLE_INVENTORY_CARDS.waiting)).toContain('Tienes 3 movimientos por confirmar.');
    expect(line(SAMPLE_INVENTORY_CARDS.refused)).toContain('Una grabación no se pudo enviar.');
  });
});

function home(changes: Partial<React.ComponentProps<typeof InventoryHomeView>> = {}) {
  return render(
    <InventoryHomeView
      projectLabel="0054 · Magangué Occidente"
      phase={RecorderPhase.IDLE}
      seconds={0}
      problem={null}
      queued={0}
      sending={false}
      refusal={null}
      waiting={0}
      unread={0}
      unreadable={0}
      nothingUnderstood={false}
      today={LOADED_LISTING(SAMPLE_TODAY)}
      balances={LOADED_LISTING(SAMPLE_BALANCES)}
      onToggleRecording={noop}
      onReview={noop}
      onDiscardRefused={noop}
      onMoreToday={noop}
      onMoreBalances={noop}
      onBack={noop}
      {...changes}
    />,
  );
}

describe('the screen of «Inventario»', () => {
  it('offers «Dictar movimientos» with an example of what to say', () => {
    const renderer = home();

    expect(findButton(renderer, 'Dictar movimientos').props.accessibilityLabel).toBe(
      'Dictar movimientos. Di, por ejemplo: llegaron 40 paneles, salieron 12 para la mesa 3.',
    );
  });

  it('says it is recording, with the time, and offers «Terminar»', () => {
    const renderer = home({ phase: RecorderPhase.RECORDING, seconds: 75 });

    expect(findButton(renderer, 'Terminar').props.accessibilityLabel).toBe('Terminar. Grabando… 1:15');
  });

  it('takes no tap while the microphone opens or the recording is saved', () => {
    for (const phase of [RecorderPhase.STARTING, RecorderPhase.STOPPING]) {
      const onToggle = jest.fn();
      const renderer = home({ phase, onToggleRecording: onToggle });
      press(renderer, 'Dictar movimientos');
      expect(onToggle).not.toHaveBeenCalled();
      expect(findButton(renderer, 'Dictar movimientos').props.accessibilityState.disabled).toBe(true);
    }
  });

  it('lists the day’s confirmed movements in words, and the stock of each item', () => {
    const words = textsOf(home());

    expect(words).toContain('Movimientos de hoy');
    expect(words).toContain('Entrada · 40 unidades · paneles');
    expect(words).toContain('Salida · 12 unidades · paneles · mesa 3');
    expect(words).toContain('Devolución · 2 rollos · cable');
    expect(words).toContain('Cuánto hay de cada cosa');
    expect(words).toContain('paneles · 28 unidades');
    expect(words).toContain('cable · 2 rollos');
  });

  it('says plainly when there is nothing yet, and invents no number', () => {
    const words = textsOf(home({ today: LOADED_LISTING([]), balances: LOADED_LISTING([]) }));

    expect(words).toContain('Hoy todavía no hay movimientos guardados.');
    expect(words).toContain('Todavía no hay nada contado.');
    // The only digits are the obra's code and the example of what to say: no count, no balance.
    expect(words.filter(word => /\d/.test(word))).toEqual([
      '0054 · Magangué Occidente',
      INVENTORY_TEXTS.example,
    ]);
  });

  it('pages each list: «Ver más» only while more follow, and a line when it could not load', () => {
    const more = jest.fn();
    const renderer = home({ today: LOADED_LISTING(SAMPLE_TODAY, true), onMoreToday: more });
    press(renderer, 'Ver más');
    expect(more).toHaveBeenCalledTimes(1);

    expect(hasButton(home(), 'Ver más')).toBe(false);
    expect(
      textsOf(home({ today: { ...emptyListing(), failed: true } })),
    ).toContain('No se pudo cargar. Mira si hay señal.');
  });

  it.each([
    ['a recording waiting for signal', { queued: 1 }, 'Grabación guardada. Se envía sola cuando haya señal.'],
    ['a recording being sent', { queued: 1, sending: true }, 'Enviando lo que dijiste…'],
    ['a recording not read yet', { unread: 1 }, 'Una grabación todavía no se pudo leer. Se intenta de nuevo sola.'],
    ['a recording given up for good', { unreadable: 1 }, 'No pudimos entender esta grabación. Díctala de nuevo.'],
    ['nothing understood', { nothingUnderstood: true }, 'No entendí ningún movimiento. Prueba otra vez, más cerca.'],
    ['a problem to say', { problem: 'Termina la grabación antes de salir.' }, 'Termina la grabación antes de salir.'],
  ])('says %s', (_name, changes, line) => {
    expect(textsOf(home(changes)).join(' ')).toContain(line);
  });

  it('offers to see what was understood when movements wait, with how many', () => {
    const review = jest.fn();
    const renderer = home({ waiting: 4, onReview: review });

    press(renderer, 'Ver los 4 movimientos que entendí');
    expect(review).toHaveBeenCalledTimes(1);
    expect(hasButton(home({ waiting: 0 }), 'Ver')).toBe(false);
  });

  it('says what the server refused, with the reason in plain words, and offers to let it go', () => {
    for (const refusal of Object.values(DictationRefusal)) {
      const discard = jest.fn();
      const renderer = home({ refusal, onDiscardRefused: discard });

      expect(textsOf(renderer)).toContain(INVENTORY_TEXTS.refusedLine(INVENTORY_TEXTS.refusals[refusal]));
      press(renderer, 'Descartar la grabación');
      expect(discard).toHaveBeenCalledTimes(1);
    }
  });
});

describe('«Esto fue lo que entendí»', () => {
  const base = {
    rows: SAMPLE_REVIEW_ROWS,
    discarded: 0,
    saving: false,
    problem: null,
    onSaveAll: noop,
    onEdit: noop,
    onDiscard: noop,
    onBack: noop,
  };

  it('shows each movement as a row: kind in words, quantity and unit, item, place', () => {
    const words = textsOf(render(<ReviewView {...base} rows={SAMPLE_REVIEW_ROWS.slice(0, 3)} />));

    expect(words).toEqual(
      expect.arrayContaining([
        'Esto fue lo que entendí',
        'Entrada', '40 unidades', 'paneles',
        'Salida', '12 unidades', 'mesa 3',
        'Devolución', '2 rollos', 'cable',
      ]),
    );
  });

  it('a row with no number says «Falta la cantidad» and holds «Guardar todo» back, with why', () => {
    const renderer = render(<ReviewView {...base} />);

    expect(textsOf(renderer)).toContain('Falta la cantidad');
    expect(textsOf(renderer)).toContain('Falta la cantidad en 1 movimiento. Toca Editar.');
    expect(findButton(renderer, 'Guardar todo').props.accessibilityState.disabled).toBe(true);
  });

  it('with every number there, «Guardar todo» saves', () => {
    const save = jest.fn();
    const renderer = render(<ReviewView {...base} rows={SAMPLE_REVIEW_ROWS.slice(0, 3)} onSaveAll={save} />);

    press(renderer, 'Guardar todo');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('each row can be edited or discarded', () => {
    const edit = jest.fn();
    const discard = jest.fn();
    const renderer = render(
      <ReviewView {...base} rows={SAMPLE_REVIEW_ROWS.slice(0, 1)} onEdit={edit} onDiscard={discard} />,
    );

    press(renderer, 'Editar');
    press(renderer, 'Descartar');
    expect(edit).toHaveBeenCalledWith(SAMPLE_REVIEW_ROWS[0]!.id);
    expect(discard).toHaveBeenCalledWith(SAMPLE_REVIEW_ROWS[0]!.id);
  });

  it('says it is saving, and takes no second tap', () => {
    const save = jest.fn();
    const renderer = render(<ReviewView {...base} rows={SAMPLE_REVIEW_ROWS.slice(0, 3)} saving onSaveAll={save} />);

    expect(hasButton(renderer, 'Guardando…')).toBe(true);
    press(renderer, 'Guardando…');
    expect(save).not.toHaveBeenCalled();
  });

  it('when everything was discarded, the one button closes the review; with nothing to do it is held', () => {
    expect(hasButton(render(<ReviewView {...base} rows={[]} discarded={2} />), 'Listo')).toBe(true);
    const empty = render(<ReviewView {...base} rows={[]} discarded={0} />);
    expect(findButton(empty, 'Listo').props.accessibilityState.disabled).toBe(true);
    expect(textsOf(empty)).toContain('No queda nada por confirmar.');
  });

  it('says what went wrong in words', () => {
    const words = textsOf(render(<ReviewView {...base} rows={[]} problem="Para guardar necesitas señal." />));
    expect(words).toContain('Para guardar necesitas señal.');
  });
});

describe('«Editar movimiento»', () => {
  const edit = editOf(SAMPLE_REVIEW_ROWS[3]!);

  it('has the quantity, the unit, the item, the kind and where', () => {
    const renderer = render(
      <EditMovementView edit={edit} problem={null} onChange={noop} onDone={noop} onCancel={noop} />,
    );
    const words = textsOf(renderer);

    expect(words).toEqual(
      expect.arrayContaining(['Tipo', 'Cantidad', 'Unidad', '¿Cuál unidad?', 'Artículo', 'A dónde o de dónde']),
    );
    const choices = renderer.root
      .findAll(node => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function')
      .map(node => String(node.props.accessibilityLabel));
    expect(choices).toEqual(
      expect.arrayContaining(['Entrada', 'Salida', 'Devolución', 'Ajuste', 'caja', 'rollo', 'otra']),
    );
  });

  it('shows what is missing, in words, once she tried to keep it', () => {
    const line = (problem: EditProblem) =>
      textsOf(render(<EditMovementView edit={edit} problem={problem} onChange={noop} onDone={noop} onCancel={noop} />));

    expect(line(EditProblem.NEEDS_QUANTITY)).toContain('Pon la cantidad: un número mayor que cero.');
    expect(line(EditProblem.NEEDS_ITEM)).toContain('Falta el artículo.');
    const asked = textsOf(
      render(
        <EditMovementView edit={{ ...edit, quantityText: '1.5' }} problem={EditProblem.AMBIGUOUS_QUANTITY} onChange={noop} onDone={noop} onCancel={noop} />,
      ),
    );
    expect(asked).toContain('¿1,5 o 1.500? Escríbelo con coma para los decimales: 1,5.');
    expect(line(EditProblem.NEEDS_UNIT)).toContain('Escribe cuál es la unidad.');
  });

  it('asks which way an adjustment goes, and only for an adjustment', () => {
    const adjust = textsOf(
      render(<EditMovementView edit={{ ...edit, kind: 'ajuste' as never }} problem={null} onChange={noop} onDone={noop} onCancel={noop} />),
    );
    expect(adjust).toContain('El ajuste');
    expect(textsOf(render(<EditMovementView edit={edit} problem={null} onChange={noop} onDone={noop} onCancel={noop} />))).not.toContain('El ajuste');
  });

  it('«Listo» keeps it and «Cancelar» leaves it', () => {
    const done = jest.fn();
    const cancel = jest.fn();
    const renderer = render(<EditMovementView edit={edit} problem={null} onChange={noop} onDone={done} onCancel={cancel} />);

    press(renderer, 'Listo');
    press(renderer, 'Cancelar');
    expect(done).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('«Guardado»', () => {
  it('says how many were saved and how many thrown away', () => {
    expect(textsOf(render(<SavedView kept={3} discarded={0} onDone={noop} />))).toEqual(
      expect.arrayContaining(['Guardado', 'Guardaste 3 movimientos.']),
    );
    expect(textsOf(render(<SavedView kept={1} discarded={2} onDone={noop} />))).toContain(
      'Guardaste 1 movimiento. Descartaste 2.',
    );
  });

  it('leaves with «Listo»', () => {
    const done = jest.fn();
    press(render(<SavedView kept={1} discarded={0} onDone={done} />), 'Listo');
    expect(done).toHaveBeenCalledTimes(1);
  });
});
