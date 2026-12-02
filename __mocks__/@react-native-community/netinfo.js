// NetInfo in Jest: the part the app uses — `configure`, `fetch` and
// `addEventListener` — over a connection state the test sets with
// `__setConnected(value)`, which tells every listener, as the phone does.
// Plain functions, not `jest.fn` (see the react-native-fs mock): another
// suite's `resetAllMocks` must not turn them into silent `undefined`s.
const INITIAL = {
  type: 'wifi',
  isConnected: true,
  isInternetReachable: null,
  details: null,
};

let state = INITIAL;
let configuration = null;
let failFetch = false;
let hangFetch = false;
const listeners = new Set();

module.exports = {
  configure(next) {
    configuration = next;
  },
  async fetch() {
    if (failFetch) throw new Error('NetInfo is not available.');
    // A native call that never answers (a busy bridge on a slow phone).
    if (hangFetch) return new Promise(() => undefined);
    return state;
  },
  addEventListener(listener) {
    listeners.add(listener);
    // As the library does: the current state soon after subscribing.
    Promise.resolve().then(() => {
      if (listeners.has(listener)) listener(state);
    });
    return () => {
      listeners.delete(listener);
    };
  },
  /** `true`, `false` or `null` (the phone cannot tell). */
  __setConnected(isConnected) {
    state = {
      ...state,
      type: isConnected === false ? 'none' : isConnected ? 'wifi' : 'unknown',
      isConnected,
    };
    listeners.forEach(listener => listener(state));
  },
  __failFetch(value) {
    failFetch = value;
  },
  __hangFetch(value) {
    hangFetch = value;
  },
  __configuration: () => configuration,
  __listeners: () => listeners.size,
  __reset() {
    state = INITIAL;
    configuration = null;
    failFetch = false;
    hangFetch = false;
    listeners.clear();
  },
};
