/**
 * «Nuevo punto de foto», as the resident sees it: a name (40 letters at most), an optional hint to find the place
 * (80 at most), and the reference photo — taken from where every later photo of the day will be taken. Only what
 * it is given: `PhotoDayFlow` wires it. Creating needs signal; the resident is told so when there is none.
 */
import React from 'react';
import { Image, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  PHOTO_POINT_HINT_MAX,
  PHOTO_POINT_NAME_MAX,
} from '~/features/fotograma/rules';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { PHOTO_TEXTS } from './texts';

const FIELD_HEIGHT = 56;
const PICTURE_ASPECT = 3 / 4;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER },
  label: { marginTop: JORNADA_SPACE.xl, marginBottom: JORNADA_SPACE.xs },
  field: {
    minHeight: FIELD_HEIGHT,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tinta,
    borderRadius: JORNADA_RADIUS.campo,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    color: JORNADA_COLORS.tinta,
    fontSize: JORNADA_TYPE[TextRole.BODY_LG].fontSize,
  },
  picture: {
    width: '60%',
    aspectRatio: PICTURE_ASPECT,
    borderRadius: JORNADA_RADIUS.campo,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    marginTop: JORNADA_SPACE.md,
  },
  problem: { marginTop: JORNADA_SPACE.lg },
  action: { marginTop: JORNADA_SPACE.lg },
});

export const REFERENCE_PICTURE_TEST_ID = 'new-point-reference';

export interface CreatePointViewProps {
  name: string;
  hint: string;
  /** The reference photo taken, as an address an `Image` reads; null before it is taken. */
  photoUri: string | null;
  busy: boolean;
  /** What is wrong, in words; null when nothing is. */
  problem: string | null;
  onName: (name: string) => void;
  onHint: (hint: string) => void;
  onTakePhoto: () => void;
  onSave: () => void;
  onBack: () => void;
}

export function CreatePointView(props: CreatePointViewProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={PHOTO_TEXTS.createTitle}
        back={{ label: PHOTO_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{PHOTO_TEXTS.nameLabel}</JText>
        </View>
        <TextInput
          accessibilityLabel={PHOTO_TEXTS.nameLabel}
          value={props.name}
          onChangeText={props.onName}
          placeholder={PHOTO_TEXTS.namePlaceholder}
          placeholderTextColor={JORNADA_COLORS.tintaSuave}
          maxLength={PHOTO_POINT_NAME_MAX}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          editable={!props.busy}
          style={styles.field}
        />
        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{PHOTO_TEXTS.hintLabel}</JText>
        </View>
        <TextInput
          accessibilityLabel={PHOTO_TEXTS.hintLabel}
          value={props.hint}
          onChangeText={props.onHint}
          placeholder={PHOTO_TEXTS.hintPlaceholder}
          placeholderTextColor={JORNADA_COLORS.tintaSuave}
          maxLength={PHOTO_POINT_HINT_MAX}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          editable={!props.busy}
          style={styles.field}
        />
        {props.photoUri ? (
          <>
            <Image
              testID={REFERENCE_PICTURE_TEST_ID}
              source={{ uri: props.photoUri }}
              style={styles.picture}
              resizeMode="cover"
            />
            <JText role={TextRole.BODY} tone={TextTone.SUCCESS}>
              {PHOTO_TEXTS.referenceTaken}
            </JText>
          </>
        ) : null}
        <View style={styles.action}>
          <BigActionButton
            label={
              props.photoUri
                ? PHOTO_TEXTS.retakeReference
                : PHOTO_TEXTS.takeReference
            }
            icon="camera"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            soft
            disabled={props.busy}
            onPress={props.onTakePhoto}
          />
        </View>
        {props.problem ? (
          <View style={styles.problem}>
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
            label={props.busy ? PHOTO_TEXTS.savingPoint : PHOTO_TEXTS.savePoint}
            icon="check"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            soft
            busy={props.busy}
            disabled={props.busy}
            onPress={props.onSave}
          />
        </View>
      </ScrollView>
    </View>
  );
}
