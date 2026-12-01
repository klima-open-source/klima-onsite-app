import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  registeredIds: 'solenium_registered_ids',
  currentUser: 'solenium_current_user',
  activeProject: 'solenium_active_project_id',
  activeLugarTipo: 'solenium_active_lugar_tipo',
} as const;

// Deliberately runtime-only: a demo session never survives an app restart.
let demoMode = false;

export function isDemoMode(): boolean {
  return demoMode;
}

export function setDemoMode(enabled: boolean): void {
  demoMode = enabled;
}

export async function getRegisteredIds(): Promise<number[]> {
  const raw = await AsyncStorage.getItem(KEYS.registeredIds);
  return raw ? JSON.parse(raw) : [];
}

export async function addRegisteredId(id: number): Promise<void> {
  const ids = await getRegisteredIds();
  if (!ids.includes(id)) {
    await AsyncStorage.setItem(KEYS.registeredIds, JSON.stringify([...ids, id]));
  }
}

export async function removeRegisteredId(id: number): Promise<void> {
  const ids = await getRegisteredIds();
  await AsyncStorage.setItem(KEYS.registeredIds, JSON.stringify(ids.filter(i => i !== id)));
}

export async function getCurrentUser(): Promise<number | null> {
  const raw = await AsyncStorage.getItem(KEYS.currentUser);
  return raw ? JSON.parse(raw) : null;
}

export async function setCurrentUser(id: number): Promise<void> {
  await AsyncStorage.setItem(KEYS.currentUser, JSON.stringify(id));
}

export async function clearCurrentUser(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.currentUser);
}

export async function getActiveProjectId(): Promise<number | null> {
  const raw = await AsyncStorage.getItem(KEYS.activeProject);
  return raw ? JSON.parse(raw) : null;
}

export async function setActiveProjectId(id: number): Promise<void> {
  await AsyncStorage.setItem(KEYS.activeProject, JSON.stringify(id));
}

export async function clearActiveProjectId(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.activeProject);
}

// Tipo del lugar activo: decide si el check-in viaja como project_id o branch_id.
// Sin valor guardado se asume 'proyecto' (comportamiento previo a sedes).
export async function getActiveLugarTipo(): Promise<'proyecto' | 'sede'> {
  const raw = await AsyncStorage.getItem(KEYS.activeLugarTipo);
  return raw === 'sede' ? 'sede' : 'proyecto';
}

export async function setActiveLugarTipo(tipo: 'proyecto' | 'sede'): Promise<void> {
  await AsyncStorage.setItem(KEYS.activeLugarTipo, tipo);
}

export async function clearActiveLugarTipo(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.activeLugarTipo);
}
