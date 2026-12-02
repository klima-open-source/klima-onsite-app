/**
 * The recorder of one screen. When the screen goes away while recording —
 * a navigation it did not hold back, a session that ended under it — the
 * recording is stopped, the microphone released and the screen held on no
 * more, and what was said goes to `onAbandoned` to be kept: the first law
 * says keep, not discard. A recording the screen already collected is never
 * handed over a second time.
 */
import { useEffect, useRef, useState } from 'react';
import { logger } from '~/core/logger';
import { createRecorder } from './recorder';
import type { RecordedAudioFile, Recorder, RecorderDeps } from './recorder';

const LOG_SCOPE = 'recorder';

export function useRecorder(
  onAbandoned: (audio: RecordedAudioFile) => void,
  /** Read once, when the recorder is made (tests give their own files). */
  deps?: Partial<RecorderDeps>,
): Recorder {
  const [recorder] = useState(() => createRecorder(deps));
  const handOver = useRef(onAbandoned);

  useEffect(() => {
    handOver.current = onAbandoned;
  }, [onAbandoned]);

  useEffect(
    () => () => {
      recorder
        .abandon()
        .then(audio => {
          if (audio) handOver.current(audio);
        })
        .catch(err => logger.error(LOG_SCOPE, err));
    },
    [recorder],
  );

  return recorder;
}
