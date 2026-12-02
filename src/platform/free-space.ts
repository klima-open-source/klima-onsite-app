/**
 * How much room the phone has left, to say "no space" before a capture is
 * made rather than after: a voice note that cannot be written is a moment the
 * person cannot say again. Null when the phone cannot tell, or does not
 * answer within `FREE_SPACE_DEADLINE_MS` — then the capture is tried.
 */
import RNFS from 'react-native-fs';

const FREE_SPACE_DEADLINE_MS = 2_000;

export async function freeBytes(): Promise<number | null> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => {
    deadline = setTimeout(() => resolve(null), FREE_SPACE_DEADLINE_MS);
  });
  try {
    const asked = RNFS.getFSInfo()
      .then(info => Number(info.freeSpace))
      .catch(() => null);
    const free = await Promise.race([asked, late]);
    return free !== null && Number.isFinite(free) ? free : null;
  } catch {
    return null;
  } finally {
    clearTimeout(deadline);
  }
}
