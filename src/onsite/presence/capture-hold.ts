/**
 * Whether a capture (an audio being recorded, the camera open) is under way
 * in this JavaScript runtime: set by the home that runs it, through
 * `usePresenceHold`; read by a geofence transition's job, which runs in the
 * same runtime when the app is open, so that its arrival burst never starts
 * over a capture. A job in a process of its own (the app closed) has no
 * capture under way. A fact of the screen, not of the person: nothing in it
 * is anyone's data, and there is no server rendering here to share it.
 */
let underWay = false;

export function setCaptureUnderWay(value: boolean): void {
  underWay = value;
}

export function captureUnderWay(): boolean {
  return underWay;
}
