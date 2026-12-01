import { Buffer } from 'buffer';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { APP_VERSION } from '../constants/app';
import { BACKEND } from '../constants/backend';
import { NETWORK } from '../constants/network';
import { databaseService } from './DatabaseService';

export interface PublishResult {
  published: number;
  attempted: number;
  errors: string[];
}

interface RemoteProject {
  id?: unknown;
  pk?: unknown;
  name?: string;
  nombre?: string;
  lat?: number;
  latitude?: number;
  latitud?: number;
  lon?: number;
  lng?: number;
  longitude?: number;
  longitud?: number;
  radius?: number;
  radio?: number;
  radio_metros?: number;
}

// Two guarantees are needed here, and each mechanism only provides one:
//
//   abort()      cancels the request for real, so it cannot land on the backend
//                after the caller already saw a "timeout" (ghost duplicates +
//                local state out of sync with the server).
//   Promise.race settles this promise on schedule even if the platform never
//                acknowledges the abort.
//
// The second one is not theoretical. `fetch` is OkHttp on Android but
// NSURLSession on iOS, and on iOS a multipart upload whose body stream is stuck
// does not always reject when cancelled — leaving `await fetch(...)` pending
// forever. Relying on abort alone hangs the publish loop, and because
// publishPendingRegistros() caches the in-flight promise, that hang latches: every
// later call gets the same promise that will never settle.
async function fetchWithTimeout(url: string, options: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Timeout after ${ms}ms`));
    }, ms);
  });
  try {
    return await Promise.race([fetch(url, { ...options, signal: controller.signal }), timeout]);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error(`Timeout after ${ms}ms`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}


/**
 * Pending rows survive an app update. Older builds may have stored `foto_path`
 * as either an absolute path or a `file://` URI, while React Native's multipart
 * uploader expects exactly one file scheme. On iOS, the sandbox UUID embedded in
 * an absolute Documents path can also change after an update even though the file
 * itself survives. Normalize the scheme and recover the file under the current
 * Documents container when necessary.
 */
async function resolvePhotoPath(
  storedPath: string,
  registroId: number
): Promise<{ localPath: string; uri: string; relocated: boolean }> {
  let localPath = storedPath.trim();
  while (localPath.startsWith('file:')) {
    localPath = localPath.replace(/^file:\/\/+/, '/');
  }

  if (!localPath.startsWith('/')) {
    throw new Error('La ruta de la foto pendiente no es un archivo local válido.');
  }

  if (await RNFS.exists(localPath)) {
    return { localPath, uri: `file://${localPath}`, relocated: false };
  }

  const storedName = localPath.split('/').pop();
  const currentDir = `${RNFS.DocumentDirectoryPath}/registros`;
  const candidates = [
    storedName ? `${currentDir}/${storedName}` : '',
    `${currentDir}/registro_${registroId}.jpg`,
  ].filter((candidate, index, all) => candidate && all.indexOf(candidate) === index);

  for (const candidate of candidates) {
    if (await RNFS.exists(candidate)) {
      return { localPath: candidate, uri: `file://${candidate}`, relocated: true };
    }
  }

  return { localPath, uri: `file://${localPath}`, relocated: false };
}

async function assertJpegFile(localPath: string, photoSize: number): Promise<void> {
  const name = localPath.split('/').pop();
  if (!Number.isFinite(photoSize) || photoSize <= 0) {
    throw new Error(`La foto pendiente está vacía (${name}).`);
  }
  // RNFS.read(path, length, position) types length as NSInteger*. The iOS new
  // architecture cannot convert that argument, so the upload dies before the POST.
  // readFile only takes strings. Three JPEG bytes are four base64 characters.
  const header = (await RNFS.readFile(localPath, 'base64')).slice(0, 4);
  const bytes = Buffer.from(header, 'base64');
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isJpeg) {
    throw new Error(`La foto pendiente no es un JPEG válido (${name}).`);
  }
}

function flattenApiError(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flattenApiError).filter(Boolean).join(', ');
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => {
        const text = flattenApiError(item);
        if (!text) return '';
        return key === 'detail' || key === 'error' ? text : `${key}: ${text}`;
      })
      .filter(Boolean)
      .join('; ');
  }
  return '';
}

function rejectionDetail(status: number, bodyText: string): string {
  const trimmed = bodyText.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.startsWith('<')) return String(status);
  try {
    const flat = flattenApiError(JSON.parse(bodyText));
    if (flat) return `${status} ${flat}`.slice(0, 400);
  } catch {
    // Cuerpo de texto plano.
  }
  return `${status} ${trimmed}`.slice(0, 400);
}

function photoFileName(
  cedula: string | null,
  fecha: string,
  hora: string,
  tipo: 'in' | 'out'
): string {
  // Must be a legal local filename (no `:`) AND the multipart filename. Android's
  // OkHttp uploader often uses the URI basename and ignores FormData `name`.
  // Include in/out so a checkout cannot overwrite the check-in S3 key if the
  // backend derives the object name from this filename.
  const safeHora = hora.replace(/:/g, '-');
  return `${cedula ?? 'foto'}-${fecha}T${safeHora}-${tipo}.jpg`;
}

async function alignPhotoFilename(
  localPath: string,
  uploadedName: string,
  registroId: number
): Promise<{ localPath: string; uri: string }> {
  const slash = localPath.lastIndexOf('/');
  const dir = slash >= 0 ? localPath.slice(0, slash) : localPath;
  const namedPath = `${dir}/${uploadedName}`;
  if (localPath === namedPath) {
    return { localPath, uri: `file://${localPath}` };
  }
  if (await RNFS.exists(namedPath)) {
    await RNFS.unlink(namedPath);
  }
  await RNFS.copyFile(localPath, namedPath);
  try { await RNFS.unlink(localPath); } catch { /* replaced by the named copy */ }
  databaseService.updateRegistroFotoPath(registroId, namedPath);
  return { localPath: namedPath, uri: `file://${namedPath}` };
}

// Las claves de sedes viven en backend.ts, que está gitignoreado: una copia
// local vieja puede no tenerlas y llegarían como undefined sin que TypeScript
// falle. Se leen con acceso opcional y nunca se asume su presencia.
function branchConfig(): { endpoint: string; authorization: string } | null {
  const cfg = BACKEND as { BRANCH_LIST_ENDPOINT?: unknown; BRANCH_LIST_AUTHORIZATION?: unknown };
  const endpoint = typeof cfg.BRANCH_LIST_ENDPOINT === 'string' ? cfg.BRANCH_LIST_ENDPOINT.trim() : '';
  const authorization =
    typeof cfg.BRANCH_LIST_AUTHORIZATION === 'string' ? cfg.BRANCH_LIST_AUTHORIZATION.trim() : '';
  if (!endpoint || !authorization) return null;
  return { endpoint, authorization };
}

export function sedesEnabled(): boolean {
  return branchConfig() !== null;
}

async function syncUbicaciones(
  endpoint: string,
  authorization: string,
  tipo: 'proyecto' | 'sede'
): Promise<{ synced: number }> {
  const response = await fetchWithTimeout(
    endpoint,
    { headers: { Authorization: authorization } },
    NETWORK.TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`${tipo === 'sede' ? 'Branch' : 'Project'} list fetch failed: ${response.status}`);
  }

  const raw = await response.json();
  const list: RemoteProject[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>).results)
    ? ((raw as Record<string, unknown>).results as RemoteProject[])
    : [];

  let synced = 0;
  for (const p of list) {
    const remoteId = String(p.id ?? p.pk ?? '');
    if (!remoteId) continue;

    const nombre = String(p.name ?? p.nombre ?? remoteId);
    const lat = (p.lat ?? p.latitude ?? p.latitud ?? null) as number | null;
    const lng = (p.lon ?? p.lng ?? p.longitude ?? p.longitud ?? null) as number | null;
    const radio = (p.radio_metros ?? p.radius ?? p.radio ?? null) as number | null;

    databaseService.upsertUbicacionFromBackend(tipo, remoteId, nombre, lat, lng, radio);
    synced++;
  }

  if (synced > 0) {
    databaseService.deleteLocalOnlyUbicaciones(tipo);
  }

  return { synced };
}

export async function fetchAndSyncProjects(): Promise<{ synced: number }> {
  return syncUbicaciones(
    BACKEND.PROJECT_LIST_ENDPOINT,
    BACKEND.PROJECT_LIST_AUTHORIZATION,
    'proyecto'
  );
}

export async function fetchAndSyncBranches(): Promise<{ synced: number }> {
  const config = branchConfig();
  if (!config) {
    // Sin endpoint real la app no muestra sedes. En desarrollo se siembran tres
    // sedes fijas para poder probar el selector de lugar — se elimina cuando el
    // endpoint real exista. En producción (__DEV__ false) NO se siembra nada.
    if (__DEV__) {
      const devSedes = [
        { remoteId: 'dev-sede-1', nombre: 'Sede Medellín', lat: 6.2442, lon: -75.5812, radio: 150 },
        { remoteId: 'dev-sede-2', nombre: 'Sede Bogotá', lat: 4.7110, lon: -74.0721, radio: 150 },
        { remoteId: 'dev-sede-3', nombre: 'Sede Cali', lat: 3.4516, lon: -76.5320, radio: 150 },
      ];
      for (const sede of devSedes) {
        databaseService.upsertUbicacionFromBackend(
          'sede',
          sede.remoteId,
          sede.nombre,
          sede.lat,
          sede.lon,
          sede.radio
        );
      }
      return { synced: devSedes.length };
    }
    return { synced: 0 };
  }
  return syncUbicaciones(config.endpoint, config.authorization, 'sede');
}

// Single-flight guard: the fire-and-forget publish after a check-in and the
// manual "Sincronizar" button can overlap; without this both read the same
// enviado=0 rows and double-post them.
let publishInFlight: Promise<PublishResult> | null = null;

export function publishPendingRegistros(): Promise<PublishResult> {
  if (publishInFlight) return publishInFlight;
  publishInFlight = doPublishPendingRegistros().finally(() => {
    publishInFlight = null;
  });
  return publishInFlight;
}

async function doPublishPendingRegistros(): Promise<PublishResult> {
  const pending = databaseService.getUnpublishedRegistros(NETWORK.BATCH_SIZE);
  if (pending.length === 0) return { published: 0, attempted: 0, errors: [] };

  const token = `Token ${BACKEND.PUBLISH_TOKEN}`;

  let published = 0;
  const errors: string[] = [];

  for (const registro of pending) {
    let localPhotoPath: string | null = null;
    try {
      const tipo = registro.tipo === 'Entrada' ? 'in' : 'out';
      const proyecto = databaseService.getProyectoById(registro.proyecto_id);
      // El snapshot se congeló al capturar (ver insertRegistro). Si viene null es
      // una fila legacy pre-v17: caer al lugar local para resolver el remote id.
      const lugarRemoteId = registro.lugar_remote_id_snapshot ?? proyecto?.remote_id ?? null;
      const payload = { id: registro.cedula_snapshot ?? '', name: registro.nombre_snapshot ?? '', type: tipo };
      const formData = new FormData();
      formData.append('id', String(payload.id));
      formData.append('name', String(payload.name));
      // Phone-clock time (spoofable) — the primary `date`, shown to humans. The
      // tamper signals ride along so the backend renders the verdict. Each record
      // (Entrada or Salida — see `type`) namespaces these fields by its type:
      //   in_elapsed_ms / out_elapsed_ms and in_boot_count / out_boot_count —
      //     monotonic clock + reboot id at this moment.
      //     Backend compares the elapsed delta against the wall-clock delta across
      //     the Entrada/Salida pair to verify the real duration; a reboot
      //     (boot_count change) invalidates the comparison.
      //   in_auto_time / out_auto_time — OS "automatic date & time" enabled;
      //     false = clock set by hand (suspicious). Stored locally with the opposite
      //     sign (auto_time_off).
      const timeFieldPrefix = tipo === 'in' ? 'in' : 'out';
      formData.append('date', `${registro.fecha}T${registro.hora}-05:00`);
      if (registro.elapsed_ms != null) {
        // iOS mach_continuous_time converts to fractional milliseconds, while
        // the backend contract requires an integer. Round only at the API
        // boundary so existing pending rows are also repaired on retry.
        formData.append(`${timeFieldPrefix}_elapsed_ms`, String(Math.round(registro.elapsed_ms)));
      }
      // Preserve the iOS sentinel (-1); the backend interprets it using os_name.
      if (registro.boot_count != null) {
        formData.append(`${timeFieldPrefix}_boot_count`, String(registro.boot_count));
      }
      formData.append(`${timeFieldPrefix}_auto_time`, registro.auto_time_off ? 'false' : 'true');
      formData.append('type', String(payload.type));
      // Versión de la app al momento del ENVÍO (no de la captura): un registro
      // hecho offline puede publicarse después de actualizar la app.
      formData.append('app_version', APP_VERSION);
      const osName = Platform.OS === 'ios' ? 'iOS' : 'android';
      formData.append('os_name', osName);
      if (registro.latitud != null && registro.longitud != null) {
        formData.append('location', `${registro.latitud},${registro.longitud}`);
      }
      // Siempre presente: los registros sin comentario viajan con el campo vacío
      // para que el backend lo persista como null.
      formData.append('observation', registro.observacion ?? '');
      // NUNCA mandar project_id y branch_id juntos: para una sede el backend
      // espera branch_id; para un proyecto, project_id. El tipo congelado en el
      // snapshot decide cuál viaja.
      const esSede = registro.lugar_tipo_snapshot === 'sede';
      if (lugarRemoteId) {
        formData.append(esSede ? 'branch_id' : 'project_id', lugarRemoteId);
      }
      if (proyecto?.latitud != null && proyecto?.longitud != null) {
        formData.append(
          esSede ? 'branch_location' : 'project_location',
          `${proyecto.latitud},${proyecto.longitud}`
        );
      }
      const persona = databaseService.getPersonaById(registro.persona_id);
      if (persona?.consent_accepted_at) {
        formData.append('biometric_authorization', 'true');
        formData.append('biometric_consent_at', persona.consent_accepted_at);
        formData.append('biometric_consent_version', persona.consent_version ?? '');
      }

      // Never POST without the JPEG. A 2xx without `file` used to mark the row
      // enviado and delete any remaining local copy — the photo was then gone.
      if (!registro.foto_path) {
        throw new Error('El registro no tiene foto local; no se publica hasta conservarla.');
      }

      const resolvedPhoto = await resolvePhotoPath(registro.foto_path, registro.id);
      localPhotoPath = resolvedPhoto.localPath;
      const photoName = localPhotoPath.split('/').pop() || 'foto.jpg';
      const photoExists = await RNFS.exists(localPhotoPath);
      if (!photoExists) {
        throw new Error(`La foto pendiente no existe (${photoName}).`);
      }

      if (resolvedPhoto.relocated) {
        databaseService.updateRegistroFotoPath(registro.id, localPhotoPath);
      }

      const photoSize = Number((await RNFS.stat(localPhotoPath)).size);
      await assertJpegFile(localPhotoPath, photoSize);

      const uploadedName = photoFileName(
        registro.cedula_snapshot,
        registro.fecha,
        registro.hora,
        tipo
      );
      const aligned = await alignPhotoFilename(localPhotoPath, uploadedName, registro.id);
      localPhotoPath = aligned.localPath;

      formData.append('file', {
        uri: aligned.uri,
        type: 'image/jpeg',
        name: uploadedName,
      } as unknown as Blob);

      console.log(
        `[publish] registro=${registro.id} type=${tipo} app_version=${APP_VERSION} os_name=${osName} file=${uploadedName} bytes=${photoSize} uri=${aligned.uri}`
      );

      const res = await fetchWithTimeout(
        BACKEND.PUBLISH_ENDPOINT,
        {
          method: 'POST',
          headers: { Authorization: token },
          body: formData,
        },
        NETWORK.UPLOAD_TIMEOUT_MS
      );

      if (!res.ok) {
        const detail = rejectionDetail(res.status, await res.text());
        console.log(`[publish] registro=${registro.id} rejected ${detail}`);
        errors.push(`Registro ${registro.id}: ${detail}`);
        continue;
      }

      console.log(`[publish] registro=${registro.id} ok status=${res.status} bytes=${photoSize}`);

      // A 2xx is the acknowledgement that permits removal. Persist it first:
      // deleting the photo before this update leaves a pending row that points to
      // a missing file if iOS terminates the app between the two operations.
      databaseService.markRegistroEnviado(registro.id);
      if (localPhotoPath) {
        try { await RNFS.unlink(localPhotoPath); } catch { /* non-fatal cleanup */ }
      }
      published++;
    } catch (e) {
      errors.push(`Registro ${registro.id}: ${(e as Error).message}`);
    }
  }

  return { published, attempted: pending.length, errors: errors.slice(0, 20) };
}
