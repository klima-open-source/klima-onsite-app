/**
 * After the shot: the photo beside the reference, so the person sees whether they line up, with «Enviar foto» and
 * «Repetir». A photo of another framing is shown alone. Nothing is sent from here: the screen that opened it keeps
 * the frame on the phone and the outbox sends it when there is signal.
 */
import React from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PhotoFraming } from '~/features/fotograma/types';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { PHOTO_TEXTS } from './texts';

const PICTURE_ASPECT = 3 / 4;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  pair: { flexDirection: 'row' },
  half: { flex: 1 },
  gap: { width: JORNADA_SPACE.md },
  picture: {
    width: '100%',
    aspectRatio: PICTURE_ASPECT,
    borderRadius: JORNADA_RADIUS.campo,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    marginTop: JORNADA_SPACE.xs,
  },
  line: { marginTop: JORNADA_SPACE.lg },
  action: { marginTop: JORNADA_SPACE.md },
});

export const CONFIRM_TAKEN_TEST_ID = 'confirm-taken';
export const CONFIRM_REFERENCE_TEST_ID = 'confirm-reference';

export function FrameConfirmScreen(props: {
  /** The shot, as an address an `Image` reads. */
  photoUri: string;
  /** The point's reference, when there is one and the framing is the same. */
  referenceUri: string | null;
  framing: PhotoFraming;
  busy: boolean;
  /** What went wrong keeping it, in words; null when nothing did. */
  problem: string | null;
  onSend: () => void;
  onRetake: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const sideBySide =
    props.referenceUri !== null && props.framing === PhotoFraming.SAME;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={PHOTO_TEXTS.confirmTitle}
        back={{ label: PHOTO_TEXTS.retake, onPress: props.onRetake }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <View style={styles.pair}>
          {sideBySide ? (
            <>
              <View style={styles.half}>
                <JText role={TextRole.LABEL} tone={TextTone.SOFT}>
                  {PHOTO_TEXTS.reference}
                </JText>
                <Image
                  testID={CONFIRM_REFERENCE_TEST_ID}
                  source={{ uri: props.referenceUri ?? undefined }}
                  style={styles.picture}
                  resizeMode="cover"
                />
              </View>
              <View style={styles.gap} />
            </>
          ) : null}
          <View style={styles.half}>
            <JText role={TextRole.LABEL} tone={TextTone.SOFT}>
              {PHOTO_TEXTS.today}
            </JText>
            <Image
              testID={CONFIRM_TAKEN_TEST_ID}
              source={{ uri: props.photoUri }}
              style={styles.picture}
              resizeMode="cover"
            />
          </View>
        </View>
        {props.problem ? (
          <View style={styles.line}>
            <JText
              role={TextRole.BODY}
              tone={TextTone.DANGER}
              accessibilityLiveRegion="polite"
            >
              {props.problem}
            </JText>
          </View>
        ) : null}
        <View style={styles.action}>
          <BigActionButton
            label={PHOTO_TEXTS.send}
            icon="check"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            soft
            busy={props.busy}
            disabled={props.busy}
            onPress={props.onSend}
          />
        </View>
        <View style={styles.action}>
          <BigActionButton
            label={PHOTO_TEXTS.retake}
            icon="rotate-ccw"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            soft
            disabled={props.busy}
            onPress={props.onRetake}
          />
        </View>
      </ScrollView>
    </View>
  );
}
