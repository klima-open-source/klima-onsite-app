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

const setGenericPassword = jest.fn(async (username, password, options = {}) => {
  const service = options.service ?? DEFAULT_SERVICE;
  slots.set(service, { username, password, service, options });
  return { service, storage: 'mock' };
});

const getGenericPassword = jest.fn(async (options = {}) => {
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

const resetGenericPassword = jest.fn(async (options = {}) =>
  slots.delete(options.service ?? DEFAULT_SERVICE),
);

/** Test helper: empties the Keychain and the call history. */
function __reset() {
  slots.clear();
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
  __slot,
};
