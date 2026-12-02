// react-native-vision-camera in Jest: the permission statics, the back
// camera, and a <Camera> whose `takePhoto` writes a real file (Node's fs), with
// the ways a phone fails, set by the test:
//
// - `__setPermission(kind, status, afterAsking)`: what the phone says before
//   and after the system dialog ('granted' | 'not-determined' | 'denied' |
//   'restricted'); a request also counts as asked (`__asked(kind)`);
// - `__setDevice(null)`: a phone with no back camera;
// - `__failTakePhoto(error)`: the capture fails (the camera taken by another
//   screen, a full disk);
// - `__ignorePath(true)`: the photo lands in the library's own cache folder
//   (`__cacheDir()`), whatever `path` asked — what the app must move it out of.
//
// The rendered <Camera> is a host element named `Camera` carrying its props,
// so a test can read `isActive`, `device` or `enableLocation`; it reports
// `onInitialized` when made active, and counts how many are mounted.
// Plain functions, not `jest.fn` (see the react-native-fs mock).
const fs = require('fs');
const os = require('os');
const path = require('path');
const React = require('react');

const BACK = { id: 'back-0', position: 'back', hasFlash: true };

let permissions;
let asked;
let device;
let takeFailure;
let ignorePath;
let cacheDir;
let shots;
let photos;
let mountedCameras = 0;
let holdInit = false;

function reset() {
  permissions = {
    camera: { status: 'granted', afterAsking: 'granted' },
    microphone: { status: 'granted', afterAsking: 'granted' },
  };
  asked = { camera: 0, microphone: 0 };
  device = BACK;
  takeFailure = null;
  ignorePath = false;
  holdInit = false;
  cacheDir = null;
  shots = 0;
  photos = [];
}
reset();

function request(kind) {
  asked[kind] += 1;
  permissions[kind].status = permissions[kind].afterAsking;
  return Promise.resolve(
    permissions[kind].afterAsking === 'granted' ? 'granted' : 'denied',
  );
}

function cache() {
  if (!cacheDir) {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-camera-cache-'));
  }
  return cacheDir;
}

async function takePhoto(options) {
  photos.push(options);
  if (takeFailure) throw takeFailure;
  shots += 1;
  const dir = options && options.path && !ignorePath ? options.path : cache();
  const file = path.join(dir, `mrousavy${shots}.jpg`);
  fs.writeFileSync(file, `full-size jpeg ${shots}`);
  return {
    path: file,
    width: 4000,
    height: 3000,
    isRawPhoto: false,
    orientation: 'portrait',
    isMirrored: false,
  };
}

const Camera = React.forwardRef(function Camera(props, ref) {
  React.useImperativeHandle(ref, () => ({ takePhoto }), []);
  React.useEffect(() => {
    mountedCameras += 1;
    return () => {
      mountedCameras -= 1;
    };
  }, []);
  const { isActive, onInitialized } = props;
  // The session starts when the camera is made active, as on a phone.
  React.useEffect(() => {
    if (isActive && onInitialized && !holdInit) onInitialized();
  }, [isActive, onInitialized]);
  return React.createElement('Camera', props);
});
Camera.getCameraPermissionStatus = () => permissions.camera.status;
Camera.getMicrophonePermissionStatus = () => permissions.microphone.status;
Camera.requestCameraPermission = () => request('camera');
Camera.requestMicrophonePermission = () => request('microphone');

module.exports = {
  Camera,
  useCameraDevice: () => device,
  __setPermission(kind, status, afterAsking = status) {
    permissions[kind] = { status, afterAsking };
  },
  __asked: kind => asked[kind],
  __setDevice(next) {
    device = next;
  },
  __failTakePhoto(error) {
    takeFailure = error;
  },
  __ignorePath(value) {
    ignorePath = value;
  },
  /** A session that is slow to start again: `onInitialized` waits until released. */
  __holdInit(value) {
    holdInit = value;
  },
  __cacheDir: cache,
  __photos: () => photos,
  /** How many <Camera> are mounted: 0 once the screen let the camera go. */
  __mountedCameras: () => mountedCameras,
  __reset: reset,
};
