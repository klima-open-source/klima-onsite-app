// @sayem314/react-native-keep-awake in Jest: whether the screen is held on,
// and every call, with one failure the test can set (`__failNext`): the
// native module missing, as on a build made before `pod install`/Gradle.
// Plain functions, not `jest.fn` (see the react-native-fs mock).
let on = false;
let calls = [];
let failNext = false;

function call(name, next) {
  calls.push(name);
  if (failNext) {
    failNext = false;
    throw new Error(
      "TurboModuleRegistry: 'ReactNativeKCKeepAwake' could not be found.",
    );
  }
  on = next;
}

module.exports = {
  activateKeepAwake: () => call('activate', true),
  deactivateKeepAwake: () => call('deactivate', false),
  useKeepAwake() {},
  __isOn: () => on,
  __calls: () => calls,
  __failNext() {
    failNext = true;
  },
  __reset() {
    on = false;
    calls = [];
    failNext = false;
  },
};
