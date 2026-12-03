/**
 * The reference cache over the phone's real parts: react-native-fs for the files and the Klima client for the
 * download (`OnsiteApi.download`, which carries the person's token and nobody else's).
 */
import RNFS from 'react-native-fs';
import { photoPointReferencePath } from '~/features/fotograma/rules';
import type { OnsiteApi } from '../net/api';
import { createReferenceCache } from './reference-cache';
import type { ReferenceCache } from './reference-cache';

const DOWNLOAD_TIMEOUT_MS = 30_000;

export function openReferenceCache(api: OnsiteApi, userId: string): ReferenceCache {
  return createReferenceCache({
    fs: RNFS,
    documents: () => RNFS.DocumentDirectoryPath,
    download: (pointId, toFile) =>
      api.download(photoPointReferencePath(pointId), toFile, {
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
        sentAs: userId,
      }),
  });
}
