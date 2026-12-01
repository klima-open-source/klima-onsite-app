import { useEffect } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';

// Local native module (Android only, see android/.../ScreenBrightnessModule.kt).
// Forces the app window's screen brightness so the screen-flash fill light emits
// real light — painting the overlay white is not enough when Android auto-brightness
// has dimmed the panel in a dark room.
const native = NativeModules.ScreenBrightness as
  | { setBrightness: (level: number) => void; reset: () => void }
  | undefined;

// Max out the panel for the fill light. No-op on iOS / if the module is absent, so
// callers don't need platform guards.
export function setMaxBrightness(): void {
  if (Platform.OS === 'android' && native) native.setBrightness(1.0);
}

// Return brightness control to the OS. Safe to call unconditionally.
export function restoreBrightness(): void {
  if (Platform.OS === 'android' && native) native.reset();
}

// Drives panel brightness from whether the fill light is actually visible. Pass
// `active = flashOn && cameraVisible` (NOT the bare toggle): max while active and
// in the foreground; restored whenever the flash stops showing, the app
// backgrounds, or the screen unmounts — so the panel is never left pinned at max
// behind a timeout/consent/error screen or after navigating away.
export function useFillLightBrightness(active: boolean): void {
  useEffect(() => {
    if (!active) {
      restoreBrightness();
      return;
    }
    setMaxBrightness();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') setMaxBrightness();
      else restoreBrightness();
    });
    return () => {
      sub.remove();
      restoreBrightness();
    };
  }, [active]);
}
