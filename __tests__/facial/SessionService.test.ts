import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getRegisteredIds,
  addRegisteredId,
  removeRegisteredId,
  getCurrentUser,
  setCurrentUser,
  clearCurrentUser,
  getActiveProjectId,
  setActiveProjectId,
  getActiveLugarTipo,
  setActiveLugarTipo,
  clearActiveLugarTipo,
  isDemoMode,
  setDemoMode,
} from '../../src/facial/services/SessionService';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

beforeEach(() => {
  setDemoMode(false);
  return AsyncStorage.clear();
});

test('getRegisteredIds returns [] when empty', async () => {
  expect(await getRegisteredIds()).toEqual([]);
});

test('addRegisteredId adds and deduplicates', async () => {
  await addRegisteredId(1);
  await addRegisteredId(2);
  await addRegisteredId(1);
  expect(await getRegisteredIds()).toEqual([1, 2]);
});

test('removeRegisteredId removes correctly', async () => {
  await addRegisteredId(1);
  await addRegisteredId(2);
  await removeRegisteredId(1);
  expect(await getRegisteredIds()).toEqual([2]);
});

test('getCurrentUser returns null when not set', async () => {
  expect(await getCurrentUser()).toBeNull();
});

test('setCurrentUser and clearCurrentUser', async () => {
  await setCurrentUser(42);
  expect(await getCurrentUser()).toBe(42);
  await clearCurrentUser();
  expect(await getCurrentUser()).toBeNull();
});

test('getActiveProjectId returns null when not set', async () => {
  expect(await getActiveProjectId()).toBeNull();
});

test('setActiveProjectId persists', async () => {
  await setActiveProjectId(7);
  expect(await getActiveProjectId()).toBe(7);
});

test('getActiveLugarTipo defaults to proyecto when not set', async () => {
  expect(await getActiveLugarTipo()).toBe('proyecto');
});

test('setActiveLugarTipo persists and clearActiveLugarTipo resets', async () => {
  await setActiveLugarTipo('sede');
  expect(await getActiveLugarTipo()).toBe('sede');
  await clearActiveLugarTipo();
  expect(await getActiveLugarTipo()).toBe('proyecto');
});

test('demo mode is runtime-only and explicitly controlled', () => {
  expect(isDemoMode()).toBe(false);
  setDemoMode(true);
  expect(isDemoMode()).toBe(true);
  setDemoMode(false);
  expect(isDemoMode()).toBe(false);
});
