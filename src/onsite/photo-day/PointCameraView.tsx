/**
 * The camera screen of «Foto del día» as it looks — everything but the camera itself — so it can be shown anywhere
 * (the development gallery shows it over a plain stand-in): the live preview in a slot, the point's reference
 * photo as a semi-transparent ghost over it, a thirds grid, the line of guidance, the control to hide or show
 * the ghost and, apart, «Otro encuadre». It imports no camera, no permission and no file: nothing here touches
 * the phone.
 */
import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PhotoFraming } from '~/features/fotograma/types';
import { JText } from '../../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { PHOTO_TEXTS } from './texts';

/** UX §6.4: camera shutters are 80 dp; every other target at least 56. */
export const SHUTTER_DP = 80;
export const TARGET_DP = 56;
const RING = 4;
const DISABLED_OPACITY = 0.4;
/** How much of the reference shows through: enough to line up with, never enough to hide the live scene. */
export const GHOST_OPACITY = 0.4;
/** How much of the camera's ink the lines of the thirds grid keep: seen, never in the way. */
const GRID_LINE_OPACITY = 0.35;
const THIRD = `${100 / 3}%` as const;
const TWO_THIRDS = `${(100 / 3) * 2}%` as const;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.camaraFondo },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN_GUTTER,
  },
  control: {
    minHeight: TARGET_DP,
    minWidth: TARGET_DP,
    justifyContent: 'center',
  },
  middle: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SCREEN_GUTTER,
  },
  bottom: { alignItems: 'center', paddingHorizontal: SCREEN_GUTTER },
  line: { minHeight: 48, justifyContent: 'center', marginBottom: JORNADA_SPACE.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  side: { flex: 1, alignItems: 'flex-start' },
  sideEnd: { flex: 1, alignItems: 'flex-end' },
  shutter: {
    width: SHUTTER_DP,
    height: SHUTTER_DP,
    borderRadius: SHUTTER_DP / 2,
    borderWidth: RING,
    borderColor: JORNADA_COLORS.camaraTinta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInside: {
    width: SHUTTER_DP - RING * 4,
    height: SHUTTER_DP - RING * 4,
    borderRadius: (SHUTTER_DP - RING * 4) / 2,
    backgroundColor: JORNADA_COLORS.camaraAcento,
  },
  off: { opacity: DISABLED_OPACITY },
  vertical: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: JORNADA_COLORS.camaraTinta, opacity: GRID_LINE_OPACITY },
  horizontal: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: JORNADA_COLORS.camaraTinta, opacity: GRID_LINE_OPACITY },
});

/** Two vertical and two horizontal lines over the preview: the thirds, to keep the horizon level. */
export function ThirdsGrid(): React.JSX.Element {
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      testID="thirds-grid"
    >
      <View style={[styles.vertical, { left: THIRD }]} />
      <View style={[styles.vertical, { left: TWO_THIRDS }]} />
      <View style={[styles.horizontal, { top: THIRD }]} />
      <View style={[styles.horizontal, { top: TWO_THIRDS }]} />
    </View>
  );
}

export const GHOST_TEST_ID = 'reference-ghost';


/** What the view of the camera screen is given: the live preview (or a stand-in), and the state around it. */
export interface PointCameraViewProps {
  /** The live camera, or what stands in for it where there is none (the gallery). */
  preview: React.ReactNode;
  ghostUri: string | null;
  framing: PhotoFraming;
  ghostShown: boolean;
  guidance: string;
  hint?: string | null;
  /** What stops the camera (permission, no camera), in words; null when nothing does. */
  blocked: string | null;
  /** What went wrong with the last shot; null when nothing did. */
  problem: string | null;
  busy: boolean;
  canShoot: boolean;
  /** Whether the preview and the grid are there. */
  showsPreview: boolean;
  onToggleGhost: () => void;
  onChangeFraming?: (framing: PhotoFraming) => void;
  onShoot: () => void;
  onCancel: () => void;
}

/** The camera screen as it looks: everything but the camera itself, so it can be shown anywhere. */
export function PointCameraView(props: PointCameraViewProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { framing, ghostUri, problem, busy } = props;
  const ghostOn = ghostUri !== null && framing === PhotoFraming.SAME && props.ghostShown;
  const guidance =
    framing === PhotoFraming.DIFFERENT ? PHOTO_TEXTS.otherFramingLine : props.guidance;
  const line = problem ?? (busy ? PHOTO_TEXTS.savingPhoto : guidance);
  return (
    <View style={styles.screen}>
      {props.preview}
      {ghostOn ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image
            testID={GHOST_TEST_ID}
            source={{ uri: ghostUri }}
            style={[StyleSheet.absoluteFill, { opacity: GHOST_OPACITY }]}
            resizeMode="cover"
            accessible={false}
          />
        </View>
      ) : null}
      {props.showsPreview ? <ThirdsGrid /> : null}
      <View style={[styles.top, { paddingTop: insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={PHOTO_TEXTS.cancel}
          onPress={props.onCancel}
          style={styles.control}
        >
          <JText role={TextRole.LABEL} tone={TextTone.ON_CAMERA}>
            {PHOTO_TEXTS.cancel}
          </JText>
        </Pressable>
        {ghostUri !== null && framing === PhotoFraming.SAME ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              props.ghostShown ? PHOTO_TEXTS.hideGhost : PHOTO_TEXTS.showGhost
            }
            accessibilityState={{ selected: props.ghostShown }}
            onPress={props.onToggleGhost}
            style={styles.control}
          >
            <JText role={TextRole.LABEL} tone={TextTone.ON_CAMERA}>
              {props.ghostShown ? PHOTO_TEXTS.hideGhost : PHOTO_TEXTS.showGhost}
            </JText>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.middle}>
        {props.blocked ? (
          <JText
            role={TextRole.BODY_LG}
            tone={TextTone.ON_CAMERA}
            accessibilityLiveRegion="polite"
          >
            {props.blocked}
          </JText>
        ) : null}
      </View>
      <View
        style={[
          styles.bottom,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <View style={styles.line}>
          <JText
            role={TextRole.BODY}
            tone={TextTone.ON_CAMERA}
            accessibilityLiveRegion="polite"
          >
            {line}
          </JText>
          {props.hint && !problem && framing === PhotoFraming.SAME ? (
            <JText role={TextRole.BODY} tone={TextTone.ON_CAMERA}>
              {props.hint}
            </JText>
          ) : null}
        </View>
        <View style={styles.row}>
          <View style={styles.side} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={PHOTO_TEXTS.shutter}
            accessibilityState={{ disabled: !props.canShoot, busy }}
            disabled={!props.canShoot}
            onPress={props.onShoot}
            style={[styles.shutter, !props.canShoot && styles.off]}
          >
            {busy ? (
              <ActivityIndicator color={JORNADA_COLORS.camaraTinta} />
            ) : (
              <View style={styles.shutterInside} />
            )}
          </Pressable>
          <View style={styles.sideEnd}>
            {props.onChangeFraming ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  framing === PhotoFraming.SAME
                    ? PHOTO_TEXTS.otherFraming
                    : PHOTO_TEXTS.sameFraming
                }
                onPress={() =>
                  props.onChangeFraming?.(
                    framing === PhotoFraming.SAME
                      ? PhotoFraming.DIFFERENT
                      : PhotoFraming.SAME,
                  )
                }
                style={styles.control}
              >
                <JText role={TextRole.LABEL} tone={TextTone.ON_CAMERA}>
                  {framing === PhotoFraming.SAME
                    ? PHOTO_TEXTS.otherFraming
                    : PHOTO_TEXTS.sameFraming}
                </JText>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

