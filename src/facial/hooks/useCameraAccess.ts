import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import {
  Camera,
  type CameraPermissionStatus,
} from 'react-native-vision-camera';

/**
 * Keeps the complete native camera permission status available to the UI.
 *
 * iOS reports "not-determined" until the first prompt. After a denial the
 * prompt cannot be shown again, so the app sends the user to Settings.
 *
 * Android's checkSelfPermission is DENIED before anyone is asked, and
 * shouldShowRequestPermissionRationale is also false in that case. Vision
 * Camera therefore reports "denied" on a fresh install. Asking the system
 * still shows the dialog; Settings is only for a denial that will not prompt.
 */
export function useCameraAccess() {
  const [status, setStatus] = useState<CameraPermissionStatus>(() =>
    Camera.getCameraPermissionStatus(),
  );
  const [isRequesting, setIsRequesting] = useState(false);
  const [androidPromptExhausted, setAndroidPromptExhausted] = useState(false);

  const refreshStatus = useCallback(() => {
    const next = Camera.getCameraPermissionStatus();
    setStatus(next);
    if (next === 'granted' || next === 'not-determined') {
      setAndroidPromptExhausted(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') refreshStatus();
    });
    return () => subscription.remove();
  }, [refreshStatus]);

  const requestAccess = useCallback(async () => {
    const currentStatus = Camera.getCameraPermissionStatus();
    const canPrompt = currentStatus === 'not-determined'
      || (Platform.OS === 'android' && currentStatus === 'denied' && !androidPromptExhausted);
    if (!canPrompt) {
      setStatus(currentStatus);
      return currentStatus;
    }

    setIsRequesting(true);
    try {
      await Camera.requestCameraPermission();
      const refreshed = Camera.getCameraPermissionStatus();
      setStatus(refreshed);
      if (Platform.OS === 'android' && refreshed === 'denied') {
        setAndroidPromptExhausted(true);
      }
      return refreshed;
    } finally {
      setIsRequesting(false);
    }
  }, [androidPromptExhausted]);

  const openSettings = useCallback(async () => {
    await Linking.openSettings();
  }, []);

  return {
    status,
    hasPermission: status === 'granted',
    isRequesting,
    requestAccess,
    openSettings,
    refreshStatus,
    mustUseSettings: status === 'restricted'
      || (Platform.OS === 'android' ? androidPromptExhausted && status === 'denied' : status === 'denied'),
  };
}

