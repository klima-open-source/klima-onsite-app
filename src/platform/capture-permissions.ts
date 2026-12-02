/**
 * The camera and the microphone, asked for at the moment the person tapped
 * what needs them, with the system's own dialog (UX §4.11: no screen of our
 * own before it). Read and asked through vision-camera, as attendance already
 * does for its camera, with the same rules as `src/facial/hooks/useCameraAccess.ts`
 * (a second copy of that pattern, spec §5.2; the attendance hook stays as is):
 *
 * - iOS shows the dialog once; after a denial only Settings can change it.
 * - Android reports "denied" before anyone was asked, and asking still shows
 *   the dialog; after "don't ask again" the request answers "denied" at once.
 * - "restricted" (parental controls, a managed phone) is never asked.
 */
import { Platform } from 'react-native';
import { Camera } from 'react-native-vision-camera';
import type {
  CameraPermissionRequestResult,
  CameraPermissionStatus,
} from 'react-native-vision-camera';

export enum CaptureDevice {
  CAMERA = 'camera',
  MICROPHONE = 'microphone',
}

const STATUS: Record<CaptureDevice, () => CameraPermissionStatus> = {
  [CaptureDevice.CAMERA]: () => Camera.getCameraPermissionStatus(),
  [CaptureDevice.MICROPHONE]: () => Camera.getMicrophonePermissionStatus(),
};

const ASK: Record<CaptureDevice, () => Promise<CameraPermissionRequestResult>> =
  {
    [CaptureDevice.CAMERA]: () => Camera.requestCameraPermission(),
    [CaptureDevice.MICROPHONE]: () => Camera.requestMicrophonePermission(),
  };

/** Whether `device` may be used now, asking the system first when it still can. */
export async function mayUse(device: CaptureDevice): Promise<boolean> {
  const status = STATUS[device]();
  if (status === 'granted') return true;
  const canAsk =
    status === 'not-determined' ||
    (Platform.OS === 'android' && status === 'denied');
  if (!canAsk) return false;
  return (await ASK[device]()) === 'granted';
}
