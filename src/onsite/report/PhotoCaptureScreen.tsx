/**
 * FOTO's camera (UX §4.5): the back camera full screen, «Cancelar» and the
 * count at the top, one large shutter at the bottom, in the camera palette
 * (`camaraFondo`/`camaraTinta`/`camaraAcento`). Nothing else on it.
 *
 * - The camera is asked for at this first use, with the system's dialog;
 *   denied, the line says where to turn it on and «Cancelar» goes back — the
 *   report goes on with audio or text.
 * - Each shot gets a fresh media id, is written into the capture folder,
 *   moved out of the camera's place at once and shrunk (`keepShot`); the photo
 *   goes back with the time the camera opened (the report's time if it is the
 *   first capture) and the screen that opened this one keeps it and closes it.
 * - The 13th photo is refused before the shutter: the line is the web's
 *   (`PHOTOS_FULL_LINE`).
 * - The camera runs only while the app is on screen and lets go of it when
 *   this unmounts; Android's back closes it, except while a photo is being
 *   saved. It never loads attendance's face model: nothing here imports it.
 *
 * Render it as a full screen of its own (not inside a `Modal`, whose own back
 * handling would skip this one's).
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import type { CameraRuntimeError } from 'react-native-vision-camera';
import { logger } from '~/core/logger';
import {
  MAX_PHOTOS_PER_REPORT,
  PHOTOS_FULL_LINE,
} from '~/features/reports/media';
import { JText } from '../../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { CaptureDevice, mayUse } from '../../platform/capture-permissions';
import { freeBytes } from '../../platform/free-space';
import { randomUuid } from '../../platform/polyfills';
import { createOnsiteFiles } from '../outbox/files';
import { keepShot, PHOTO_NEEDS_BYTES, PhotoError } from './photo';
import type { CapturedPhoto } from './photo';
import { CAPTURE_COPIED_TEXTS, CAPTURE_TEXTS } from './texts';

const LOG_SCOPE = 'photo';

/** UX §6.4: camera shutters are 80 dp; every other target at least 56. */
export const SHUTTER_DP = 80;
export const TARGET_DP = 56;
const ICON_SIZE = 28;
const RING = 4;
const DISABLED_OPACITY = 0.4;

/** vision-camera's codes for a camera another screen or app holds (typed: a rename in the library fails typecheck). */
const CAMERA_IN_USE: ReadonlySet<CameraRuntimeError['code']> = new Set<
  CameraRuntimeError['code']
>(['device/camera-already-in-use', 'system/max-cameras-in-use']);

/** Whether a code read off any error is one of `CAMERA_IN_USE`. */
function isCameraInUse(code: string): boolean {
  return (CAMERA_IN_USE as ReadonlySet<string>).has(code);
}

enum CameraAccess {
  ASKING = 'asking',
  GRANTED = 'granted',
  DENIED = 'denied',
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.camaraFondo },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN_GUTTER,
  },
  cancel: {
    minHeight: TARGET_DP,
    minWidth: TARGET_DP,
    justifyContent: 'center',
    paddingRight: JORNADA_SPACE.md,
  },
  count: {
    minHeight: TARGET_DP,
    flexDirection: 'row',
    alignItems: 'center',
  },
  countIcon: { marginRight: JORNADA_SPACE.xs },
  middle: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SCREEN_GUTTER,
  },
  bottom: {
    alignItems: 'center',
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.md,
  },
  line: {
    minHeight: 48,
    justifyContent: 'center',
    marginBottom: JORNADA_SPACE.md,
  },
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
});

export interface PhotoCaptureScreenProps {
  /** Photos already in the report: from `MAX_PHOTOS_PER_REPORT` on, the shutter is off. */
  photosSoFar: number;
  /** A photo is in the capture folder: keep it (`createCaptureKeeper`) and close this screen. */
  onPhoto: (photo: CapturedPhoto, openedAt: Date) => void;
  /** «Cancelar», or Android's back. */
  onClose: () => void;
}

export function PhotoCaptureScreen(
  props: PhotoCaptureScreenProps,
): React.JSX.Element {
  const { photosSoFar, onClose } = props;
  const insets = useSafeAreaInsets();
  const device = useCameraDevice('back');
  const camera = useRef<Camera>(null);
  const [openedAt] = useState(() => new Date());
  const [files] = useState(() => createOnsiteFiles());
  const [access, setAccess] = useState(CameraAccess.ASKING);
  const [onScreen, setOnScreen] = useState(AppState.currentState === 'active');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shooting = useRef(false);
  const mounted = useRef(true);
  const handOver = useRef(props.onPhoto);
  const full = photosSoFar >= MAX_PHOTOS_PER_REPORT;

  useEffect(() => {
    handOver.current = props.onPhoto;
  }, [props.onPhoto]);

  useEffect(() => {
    mounted.current = true;
    mayUse(CaptureDevice.CAMERA)
      .then(granted => {
        if (mounted.current) {
          setAccess(granted ? CameraAccess.GRANTED : CameraAccess.DENIED);
        }
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (mounted.current) setAccess(CameraAccess.DENIED);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // The camera runs only with the app on screen; in the background it lets go.
    const subscription = AppState.addEventListener('change', next => {
      setOnScreen(next === 'active');
      // Back on screen, the session starts again: no shot until it says so.
      if (next !== 'active') setReady(false);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (shooting.current) setProblem(CAPTURE_COPIED_TEXTS.waitForPhoto);
        else onClose();
        return true;
      },
    );
    return () => subscription.remove();
  }, [onClose]);

  const active = access === CameraAccess.GRANTED && onScreen && device != null;
  const canShoot = active && ready && !busy && !full;

  function failed(err: unknown): string {
    logger.error(LOG_SCOPE, err);
    if (err instanceof PhotoError) return err.message;
    const code = (err as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && isCameraInUse(code)) {
      return CAPTURE_TEXTS.cameraInUse;
    }
    return CAPTURE_TEXTS.photoNotTaken;
  }

  async function shoot(): Promise<void> {
    // A second tap of a glove lands while the first is still being saved.
    if (shooting.current || !canShoot || !camera.current) return;
    shooting.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const free = await freeBytes();
      if (free !== null && free < PHOTO_NEEDS_BYTES) {
        setProblem(CAPTURE_TEXTS.noSpaceForPhoto);
        return;
      }
      const dir = await files.prepareTmpDir();
      // Into the capture folder, never the camera's cache; no flash, no click.
      const shot = await camera.current.takePhoto({
        path: dir,
        flash: 'off',
        enableShutterSound: false,
      });
      const photo = await keepShot(shot.path, randomUuid(), { files });
      // Handed over even if this screen is gone by now: the photo is on disk.
      handOver.current(photo, openedAt);
    } catch (err) {
      if (mounted.current) setProblem(failed(err));
    } finally {
      shooting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function onCameraError(error: CameraRuntimeError): void {
    logger.error(LOG_SCOPE, error);
    setProblem(
      CAMERA_IN_USE.has(error.code)
        ? CAPTURE_TEXTS.cameraInUse
        : CAPTURE_TEXTS.cameraFailed,
    );
  }

  const blocked =
    access === CameraAccess.ASKING
      ? CAPTURE_TEXTS.openingCamera
      : access === CameraAccess.DENIED
      ? CAPTURE_TEXTS.cameraDenied
      : device == null
      ? CAPTURE_TEXTS.noCamera
      : null;
  const line =
    problem ??
    (full ? PHOTOS_FULL_LINE : busy ? CAPTURE_TEXTS.savingPhoto : null);
  const countLabel = `${photosSoFar} ${
    photosSoFar === 1
      ? CAPTURE_COPIED_TEXTS.photoSaved
      : CAPTURE_COPIED_TEXTS.photosSaved
  }`;

  return (
    <View style={styles.screen}>
      {access === CameraAccess.GRANTED && device != null ? (
        <Camera
          ref={camera}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={active}
          photo
          enableLocation={false}
          onInitialized={() => setReady(true)}
          onError={onCameraError}
        />
      ) : null}
      <View style={[styles.top, { paddingTop: insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={CAPTURE_TEXTS.cancel}
          onPress={() => {
            if (shooting.current) {
              setProblem(CAPTURE_COPIED_TEXTS.waitForPhoto);
              return;
            }
            onClose();
          }}
          style={styles.cancel}
        >
          <JText role={TextRole.LABEL} tone={TextTone.ON_CAMERA}>
            {CAPTURE_TEXTS.cancel}
          </JText>
        </Pressable>
        {photosSoFar > 0 ? (
          <View style={styles.count} accessible accessibilityLabel={countLabel}>
            <Feather
              name="check"
              size={ICON_SIZE}
              color={JORNADA_COLORS.camaraTinta}
              style={styles.countIcon}
            />
            <JText role={TextRole.TITLE} tone={TextTone.ON_CAMERA}>
              {String(photosSoFar)}
            </JText>
          </View>
        ) : null}
      </View>
      <View style={styles.middle}>
        {blocked ? (
          <JText
            role={TextRole.BODY_LG}
            tone={TextTone.ON_CAMERA}
            accessibilityLiveRegion="polite"
          >
            {blocked}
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
          {line ? (
            <JText
              role={TextRole.BODY}
              tone={TextTone.ON_CAMERA}
              accessibilityLiveRegion="polite"
            >
              {line}
            </JText>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={CAPTURE_TEXTS.shutter}
          accessibilityState={{ disabled: !canShoot, busy }}
          disabled={!canShoot}
          onPress={shoot}
          style={[styles.shutter, !canShoot && styles.off]}
        >
          {busy ? (
            <ActivityIndicator color={JORNADA_COLORS.camaraTinta} />
          ) : (
            <View style={styles.shutterInside} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
