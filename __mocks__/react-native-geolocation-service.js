// react-native-geolocation-service in Jest: the calls the app makes, and none
// of them grants or gives anything. No permission, no position: a test that
// needs one mocks this module with a factory (`__tests__/platform/location.test.ts`).
// Plain functions, not `jest.fn`: another suite's `resetAllMocks` must not be
// able to turn a refusal into a silent `undefined`.
const PositionError = {
  PERMISSION_DENIED: 1,
  POSITION_UNAVAILABLE: 2,
  TIMEOUT: 3,
  PLAY_SERVICE_NOT_AVAILABLE: 4,
  SETTINGS_NOT_SATISFIED: 5,
  INTERNAL_ERROR: -1,
};

const Geolocation = {
  requestAuthorization: () => Promise.resolve('denied'),
  getCurrentPosition: (_success, error) =>
    error?.({
      code: PositionError.PERMISSION_DENIED,
      message: 'No position in Jest.',
    }),
  watchPosition: () => -1,
  clearWatch: () => undefined,
  stopObserving: () => undefined,
};

module.exports = { __esModule: true, default: Geolocation, PositionError };
