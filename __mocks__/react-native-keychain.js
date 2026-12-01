// In-memory Keychain, one slot per `service`, as the real one behaves.
const slots = new Map();

const ACCESSIBLE = {
  WHEN_UNLOCKED: 'AccessibleWhenUnlocked',
  AFTER_FIRST_UNLOCK: 'AccessibleAfterFirstUnlock',
  ALWAYS: 'AccessibleAlways',
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'AccessibleWhenPasscodeSetThisDeviceOnly',
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly',
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY:
    'AccessibleAfterFirstUnlockThisDeviceOnly',
};

const DEFAULT_SERVICE = 'default';

// Failure injection: `__failNext(method)` fails one call, `__failAlways(method)` all of them.
let deleteBeforeAdd = false;
const failNext = new Set();
const failAlways = new Set();
function maybeFail(method, service) {
  if (failAlways.has(method) || failNext.delete(method)) {
    // iOS replaces an item by deleting it and adding it again: a failed add leaves nothing.
    if (deleteBeforeAdd && method === 'setGenericPassword')
      slots.delete(service);
    throw new Error(`keychain ${method} failed`);
  }
}

const setGenericPassword = jest.fn(async (username, password, options = {}) => {
  maybeFail('setGenericPassword', options.service ?? DEFAULT_SERVICE);
  const service = options.service ?? DEFAULT_SERVICE;
  slots.set(service, { username, password, service, options });
  return { service, storage: 'mock' };
});

const getGenericPassword = jest.fn(async (options = {}) => {
  maybeFail('getGenericPassword');
  const slot = slots.get(options.service ?? DEFAULT_SERVICE);
  return slot
    ? {
        username: slot.username,
        password: slot.password,
        service: slot.service,
        storage: 'mock',
      }
    : false;
});

const resetGenericPassword = jest.fn(async (options = {}) => {
  maybeFail('resetGenericPassword');
  return slots.delete(options.service ?? DEFAULT_SERVICE);
});

/** Test helper: empties the Keychain and the call history. */
/** Models iOS: a failed write also removes the item that was there. */
function __iosDeleteBeforeAdd() {
  deleteBeforeAdd = true;
}
function __failNext(method) {
  failNext.add(method);
}
function __failAlways(method) {
  failAlways.add(method);
}

function __reset() {
  slots.clear();
  failNext.clear();
  failAlways.clear();
  deleteBeforeAdd = false;
  setGenericPassword.mockClear();
  getGenericPassword.mockClear();
  resetGenericPassword.mockClear();
}

/** Test helper: what is stored under a service, as the OS would hold it. */
function __slot(service) {
  return slots.get(service);
}

module.exports = {
  ACCESSIBLE,
  setGenericPassword,
  getGenericPassword,
  resetGenericPassword,
  __reset,
  __failNext,
  __iosDeleteBeforeAdd,
  __failAlways,
  __slot,
};
