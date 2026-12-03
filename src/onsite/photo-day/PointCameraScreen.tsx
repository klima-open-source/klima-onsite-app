/**
 * The camera of «Foto del día»: the back camera full screen, with the point's reference photo as a semi-transparent
 * ghost over the live preview so the person lines up the shot, a thirds grid, a short line of guidance, a control
 * to hide or show the ghost and, apart, «Otro encuadre» for a photo that cannot be taken from the same place (no
 * ghost then; it still counts for the day).
 *
 * The same stack as the reports' camera (`report/PhotoCaptureScreen.tsx`): vision-camera, the system's dialog at
 * first use, a fresh media id for the shot, moved out of the camera's place at once and shrunk without metadata
 * (`keepShot`); no location is asked of the camera. The camera runs only while the app is on screen, and Android's
 * back closes it, except while a photo is being saved. It never loads attendance's face model.
 *
 * Render it as a full screen of its own (not inside a `Modal`, whose own back handling would skip this one's).
 */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet } from 'react-native';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import type { CameraRuntimeError } from 'react-native-vision-camera';
import { logger } from '~/core/logger';
import type { PhotoFraming } from '~/features/fotograma/types';
import { CaptureDevice, mayUse } from '../../platform/capture-permissions';
import { freeBytes } from '../../platform/free-space';
import { randomUuid } from '../../platform/polyfills';
import { createOnsiteFiles } from '../outbox/files';
import { keepShot, PHOTO_NEEDS_BYTES, PhotoError } from '../report/photo';
import type { CapturedPhoto } from '../report/photo';
import { CAPTURE_TEXTS } from '../report/texts';
import { PointCameraView } from './PointCameraView';
import { PHOTO_TEXTS } from './texts';

const LOG_SCOPE = 'photo-day';
const CAMERA_IN_USE: ReadonlySet<string> = new Set([
  'device/camera-already-in-use',
  'system/max-cameras-in-use',
]);

enum CameraAccess {
  ASKING = 'asking',
  GRANTED = 'granted',
  DENIED = 'denied',
}

export interface PointCameraProps {
  /** The reference photo as an address an `Image` reads; null when there is none (the point's first photo) or it did not come. */
  ghostUri: string | null;
  /** The framing the next photo will count as. `DIFFERENT` has no ghost. */
  framing: PhotoFraming;
  /** What the screen tells the person under the preview; the first reference has no ghost to match. */
  guidance: string;
  /** A hint to find the place, shown under the guidance when there is one. */
  hint?: string | null;
  /** «Otro encuadre» / back to the same one: only where there is a reference to differ from. */
  onChangeFraming?: (framing: PhotoFraming) => void;
  /** A photo is in the capture folder, shrunk: the screen that opened this one keeps it. */
  onPhoto: (photo: CapturedPhoto) => void;
  /** «Cancelar», or Android's back. */
  onClose: () => void;
}

export function PointCameraScreen(props: PointCameraProps): React.JSX.Element {
  const { onClose, framing } = props;
  const device = useCameraDevice('back');
  const camera = useRef<Camera>(null);
  const [files] = useState(() => createOnsiteFiles());
  const [access, setAccess] = useState(CameraAccess.ASKING);
  const [onScreen, setOnScreen] = useState(AppState.currentState === 'active');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [ghostShown, setGhostShown] = useState(true);
  const shooting = useRef(false);
  const mounted = useRef(true);
  const handOver = useRef(props.onPhoto);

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
    const subscription = AppState.addEventListener('change', next => {
      setOnScreen(next === 'active');
      if (next !== 'active') setReady(false);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (shooting.current) setProblem(PHOTO_TEXTS.notSaved);
      else onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const active = access === CameraAccess.GRANTED && onScreen && device != null;
  const canShoot = active && ready && !busy;

  async function shoot(): Promise<void> {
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
      const shot = await camera.current.takePhoto({
        path: dir,
        flash: 'off',
        enableShutterSound: false,
      });
      const photo = await keepShot(shot.path, randomUuid(), { files });
      handOver.current(photo);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      if (mounted.current) {
        setProblem(
          err instanceof PhotoError ? err.message : CAPTURE_TEXTS.photoNotTaken,
        );
      }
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
  const showsPreview = access === CameraAccess.GRANTED && device != null;

  return (
    <PointCameraView
      preview={
        showsPreview ? (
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
        ) : null
      }
      ghostUri={props.ghostUri}
      framing={framing}
      ghostShown={ghostShown}
      guidance={props.guidance}
      hint={props.hint}
      blocked={blocked}
      problem={problem}
      busy={busy}
      canShoot={canShoot}
      showsPreview={showsPreview}
      onToggleGhost={() => setGhostShown(shown => !shown)}
      onChangeFraming={props.onChangeFraming}
      onShoot={shoot}
      onCancel={() => {
        if (shooting.current) setProblem(PHOTO_TEXTS.notSaved);
        else onClose();
      }}
    />
  );
}

