/**
 * @jest-environment node
 */
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { PhotoFraming } from '~/features/fotograma/types';
import { HomeCards } from '../../../src/onsite/home/HomeCards';
import { CreatePointView } from '../../../src/onsite/photo-day/CreatePointView';
import {
  CONFIRM_REFERENCE_TEST_ID,
  CONFIRM_TAKEN_TEST_ID,
  FrameConfirmScreen,
} from '../../../src/onsite/photo-day/FrameConfirmScreen';
import { PhotoDayCard } from '../../../src/onsite/photo-day/PhotoDayCard';
import { PhotoRefusal } from '~/features/fotograma/rules';
import { PhotoCardState, ReferenceStep } from '../../../src/onsite/photo-day/photo-day';
import type { PhotoCard } from '../../../src/onsite/photo-day/photo-day';
import {
  GHOST_OPACITY,
  GHOST_TEST_ID,
  PointCameraView,
} from '../../../src/onsite/photo-day/PointCameraView';
import { PHOTO_TEXTS } from '../../../src/onsite/photo-day/texts';
import {
  SAMPLE_PHOTO_CARDS,
  SAMPLE_PHOTO_POINT,
  SAMPLE_PHOTO_URI,
} from '../../../src/onsite/dev-gallery/samples';
import { QUIET_OUTBOX } from '../../../src/onsite/dev-gallery/samples';
import {
  buttonLabels,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const noop = () => undefined;

describe('the card of «Foto del día»', () => {
  it('asks with the point’s name and the action «Tomar foto»', () => {
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.ask} onPress={noop} />);

    expect(textsOf(screen)).toContain('Foto del día · Entrada');
    expect(hasButton(screen, PHOTO_TEXTS.takePhoto)).toBe(true);
  });

  it('says «Lista por hoy» when covered, and offers nothing', () => {
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.covered} onPress={noop} />);

    expect(textsOf(screen)).toContain('Lista por hoy');
    expect(buttonLabels(screen)).toEqual([]);
  });

  it('says the photo waits for signal, and keeps the action: offline it keeps offering', () => {
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.queued} onPress={noop} />);

    expect(textsOf(screen)).toContain(PHOTO_TEXTS.queued);
    expect(hasButton(screen, PHOTO_TEXTS.takePhoto)).toBe(true);
  });

  it('offers the resident of an obra with no point to create one', () => {
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.create} onPress={noop} />);

    expect(hasButton(screen, PHOTO_TEXTS.createPoint)).toBe(true);
  });

  it('shows the hint of the point as its line', () => {
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.ask} onPress={noop} />);

    expect(textsOf(screen)).toContain(SAMPLE_PHOTO_POINT.hint);
  });

  it('says a photo could not be sent, with the reason in plain words, and offers to let it go', () => {
    const reasons = Object.values(PhotoRefusal);
    for (const refusal of reasons) {
      const open = jest.fn();
      const screen = render(
        <PhotoDayCard card={{ state: PhotoCardState.REFUSED, point: null, refusal }} onPress={open} />,
      );

      expect(textsOf(screen)).toContain(`No se pudo enviar una foto. ${PHOTO_TEXTS.refusals[refusal]}`);
      press(screen, PHOTO_TEXTS.discard);
      expect(open).toHaveBeenCalledTimes(1);
    }
    expect(reasons.length).toBe(6);
  });

  it('is nothing at all when hidden', () => {
    const screen = render(
      <PhotoDayCard card={{ state: PhotoCardState.HIDDEN, point: null, refusal: null }} onPress={noop} />,
    );

    expect(textsOf(screen)).toEqual([]);
  });

  it('its action opens what it was given', () => {
    const open = jest.fn();
    const screen = render(<PhotoDayCard card={SAMPLE_PHOTO_CARDS.ask} onPress={open} />);

    press(screen, PHOTO_TEXTS.takePhoto);

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('never says anything about who looks at what', () => {
    for (const card of Object.values(SAMPLE_PHOTO_CARDS)) {
      const screen = render(<PhotoDayCard card={card} onPress={noop} />);
      expect(textsOf(screen).join(' ')).not.toMatch(/vigil|monitor|rastre|alerta|noche/i);
    }
  });
});

/** The home's cards as a person sees them, in order, by the title each one has. */
function homeCardsOf(photoDay: { card: PhotoCard; onPress: () => void } | null | undefined) {
  return render(
    <ScrollView>
      <HomeCards
        attendance={null}
        jornada={null}
        onTime={null}
        snapshot={QUIET_OUTBOX}
        resolved={[]}
        disabled={false}
        photoDay={photoDay}
        onOpenJornada={noop}
        onOpenAvisos={noop}
        onOpenRecord={noop}
      />
    </ScrollView>,
  );
}

describe('the home’s cards', () => {
  it('put «Foto del día» after the others, and leave their order as it was', () => {
    const without = textsOf(homeCardsOf(null));
    const withCard = textsOf(homeCardsOf({ card: SAMPLE_PHOTO_CARDS.ask, onPress: noop }));

    expect(withCard.slice(0, without.length)).toEqual(without);
    expect(withCard.slice(without.length)).toContain('Foto del día · Entrada');
  });

  it('show nothing of it where the person is not asked, or the card is hidden', () => {
    const without = textsOf(homeCardsOf(undefined));

    expect(textsOf(homeCardsOf(null))).toEqual(without);
    expect(
      textsOf(homeCardsOf({ card: { state: PhotoCardState.HIDDEN, point: null, refusal: null }, onPress: noop })),
    ).toEqual(without);
  });
});

describe('the camera of «Foto del día»', () => {
  const view = (changes: Partial<React.ComponentProps<typeof PointCameraView>> = {}) =>
    render(
      <PointCameraView
        preview={null}
        ghostUri={SAMPLE_PHOTO_URI}
        framing={PhotoFraming.SAME}
        ghostShown
        guidance={PHOTO_TEXTS.matchGuide}
        hint={SAMPLE_PHOTO_POINT.hint}
        blocked={null}
        problem={null}
        busy={false}
        canShoot
        showsPreview
        onToggleGhost={noop}
        onChangeFraming={noop}
        onShoot={noop}
        onCancel={noop}
        {...changes}
      />,
    );
  const ghostsOf = (screen: ReturnType<typeof view>) =>
    screen.root.findAll(node => node.props.testID === GHOST_TEST_ID && typeof node.type !== 'string');

  it('shows the reference as a semi-transparent ghost over the preview, with the guidance and the hint', () => {
    const screen = view();

    const [ghost] = ghostsOf(screen);
    expect(ghost).toBeDefined();
    const style = StyleSheet.flatten(ghost?.props.style as object) as { opacity: number };
    expect(style.opacity).toBe(GHOST_OPACITY);
    expect(GHOST_OPACITY).toBeGreaterThan(0.2);
    expect(GHOST_OPACITY).toBeLessThan(0.6);
    expect(textsOf(screen)).toEqual(
      expect.arrayContaining([PHOTO_TEXTS.matchGuide, SAMPLE_PHOTO_POINT.hint]),
    );
  });

  it('draws the thirds grid over the live preview', () => {
    const screen = view();

    expect(screen.root.findAll(node => node.props.testID === 'thirds-grid').length).toBeGreaterThan(0);
  });

  it('hides the ghost on demand, and offers to show it again', () => {
    const toggle = jest.fn();
    const hidden = view({ ghostShown: false, onToggleGhost: toggle });

    expect(ghostsOf(hidden)).toHaveLength(0);
    press(hidden, PHOTO_TEXTS.showGhost);
    expect(toggle).toHaveBeenCalled();
    expect(hasButton(view(), PHOTO_TEXTS.hideGhost)).toBe(true);
  });

  it('«Otro encuadre» is a clear secondary action, and it has no ghost and says it still counts', () => {
    const change = jest.fn();
    const same = view({ onChangeFraming: change });
    press(same, PHOTO_TEXTS.otherFraming);
    expect(change).toHaveBeenCalledWith(PhotoFraming.DIFFERENT);

    const different = view({ framing: PhotoFraming.DIFFERENT });
    expect(ghostsOf(different)).toHaveLength(0);
    expect(textsOf(different)).toContain(PHOTO_TEXTS.otherFramingLine);
    expect(hasButton(different, PHOTO_TEXTS.sameFraming)).toBe(true);
  });

  it('with no reference yet (the first photo of a point) there is no ghost to hide or show', () => {
    const screen = view({ ghostUri: null, onChangeFraming: undefined });

    expect(ghostsOf(screen)).toHaveLength(0);
    expect(hasButton(screen, PHOTO_TEXTS.hideGhost)).toBe(false);
    expect(hasButton(screen, PHOTO_TEXTS.otherFraming)).toBe(false);
  });

  it('with no reference on the phone it says so, and does not ask to match a silhouette that is not there', () => {
    const screen = view({ ghostUri: null, guidance: PHOTO_TEXTS.noReference });

    expect(textsOf(screen)).toContain(PHOTO_TEXTS.noReference);
    expect(textsOf(screen).join(' ')).not.toContain('silueta');
    expect(ghostsOf(screen)).toHaveLength(0);
  });

  it('the shutter is off while it cannot shoot', () => {
    const screen = view({ canShoot: false });

    const shutter = screen.root.findAll(
      node => node.props.accessibilityLabel === PHOTO_TEXTS.shutter && typeof node.props.onPress === 'function',
    )[0];
    expect(shutter?.props.disabled).toBe(true);
  });
});

describe('the confirmation', () => {
  const confirm = (changes: Partial<React.ComponentProps<typeof FrameConfirmScreen>> = {}) =>
    render(
      <FrameConfirmScreen
        photoUri={SAMPLE_PHOTO_URI}
        referenceUri={SAMPLE_PHOTO_URI}
        framing={PhotoFraming.SAME}
        busy={false}
        problem={null}
        onSend={noop}
        onRetake={noop}
        {...changes}
      />,
    );
  const has = (screen: ReturnType<typeof confirm>, id: string) =>
    screen.root.findAll(node => node.props.testID === id && typeof node.type !== 'string').length > 0;

  it('puts the photo beside the reference', () => {
    const screen = confirm();

    expect(has(screen, CONFIRM_REFERENCE_TEST_ID)).toBe(true);
    expect(has(screen, CONFIRM_TAKEN_TEST_ID)).toBe(true);
  });

  it('shows a photo of another framing alone', () => {
    const screen = confirm({ framing: PhotoFraming.DIFFERENT });

    expect(has(screen, CONFIRM_REFERENCE_TEST_ID)).toBe(false);
    expect(has(screen, CONFIRM_TAKEN_TEST_ID)).toBe(true);
  });

  describe('the resident’s option to make the photo the reference', () => {
    const withStep = (step: ReferenceStep) => {
      const handlers = { onAsk: jest.fn(), onConfirm: jest.fn(), onCancel: jest.fn() };
      return { screen: confirm({ reference: { step, ...handlers } }), handlers };
    };

    it('is offered first, and asks twice before it changes anything', () => {
      const { screen, handlers } = withStep(ReferenceStep.OFFERED);
      press(screen, PHOTO_TEXTS.useAsReference);
      expect(handlers.onAsk).toHaveBeenCalledTimes(1);
      expect(handlers.onConfirm).not.toHaveBeenCalled();

      const asking = withStep(ReferenceStep.ASKING);
      expect(textsOf(asking.screen)).toContain(PHOTO_TEXTS.askReference);
      press(asking.screen, PHOTO_TEXTS.confirmReference);
      expect(asking.handlers.onConfirm).toHaveBeenCalledTimes(1);
    });

    it('can be left as it was at either step', () => {
      const asking = withStep(ReferenceStep.ASKING);
      press(asking.screen, PHOTO_TEXTS.keepReference);
      expect(asking.handlers.onCancel).toHaveBeenCalledTimes(1);

      const chosen = withStep(ReferenceStep.CHOSEN);
      expect(textsOf(chosen.screen)).toContain(PHOTO_TEXTS.referenceChosen);
      press(chosen.screen, PHOTO_TEXTS.undoReference);
      expect(chosen.handlers.onCancel).toHaveBeenCalledTimes(1);
    });

    it('is not there for anyone else', () => {
      const screen = confirm();

      expect(hasButton(screen, PHOTO_TEXTS.useAsReference)).toBe(false);
    });
  });

  it('sends or repeats', () => {
    const send = jest.fn();
    const retake = jest.fn();
    const screen = confirm({ onSend: send, onRetake: retake });

    press(screen, PHOTO_TEXTS.send);
    press(screen, PHOTO_TEXTS.retake);

    expect(send).toHaveBeenCalledTimes(1);
    expect(retake).toHaveBeenCalled();
  });
});

describe('creating a point', () => {
  const create = (changes: Partial<React.ComponentProps<typeof CreatePointView>> = {}) =>
    render(
      <CreatePointView
        name=""
        hint=""
        photoUri={null}
        busy={false}
        problem={null}
        onName={noop}
        onHint={noop}
        onTakePhoto={noop}
        onSave={noop}
        onBack={noop}
        {...changes}
      />,
    );

  it('limits the name to 40 letters and the hint to 80', () => {
    const screen = create();

    const inputs = screen.root.findAll(node => node.props.maxLength !== undefined && typeof node.type !== 'string');
    expect(inputs.map(node => node.props.maxLength).sort()).toEqual([40, 80]);
  });

  it('asks for the reference photo, then lets it be taken again', () => {
    expect(hasButton(create(), PHOTO_TEXTS.takeReference)).toBe(true);
    expect(hasButton(create({ photoUri: SAMPLE_PHOTO_URI }), PHOTO_TEXTS.retakeReference)).toBe(true);
  });

  it('says why a point could not be saved', () => {
    const screen = create({ problem: PHOTO_TEXTS.needSignal });

    expect(textsOf(screen)).toContain(PHOTO_TEXTS.needSignal);
  });

  it('saves from its button', () => {
    const save = jest.fn();
    const screen = create({ onSave: save, name: 'Entrada', photoUri: SAMPLE_PHOTO_URI });

    press(screen, PHOTO_TEXTS.savePoint);

    expect(save).toHaveBeenCalledTimes(1);
  });
});
