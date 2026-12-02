import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { logger } from '~/core/logger';
import { JText } from '../ui/JText';
import { Sheet } from '../ui/Sheet';
import { JORNADA_SPACE, TextRole } from '../ui/tokens';
import {
  RENAME_NOTICE_SEEN_KEY,
  RenameNoticeStep,
  renameNoticeStep,
} from './rename-notice';
import { RENAME_TEXTS } from './texts';

const LOG_SCOPE = 'rename-notice';
const SEEN = '1';

const styles = StyleSheet.create({
  lines: { gap: JORNADA_SPACE.sm },
});

export interface RenameNotice {
  /** The sheet is owed to this phone: it shows where the shell puts it. */
  due: boolean;
  /** Puts it away for good: the mark is written on the phone, no signal needed. */
  dismiss: () => void;
}

/**
 * Whether this phone is owed the notice of the new name (`renameNoticeStep`),
 * from the face profiles the shell already read. The mark is read once; until
 * it answers, or if it cannot be read, nothing shows and nothing is settled.
 */
export function useRenameNotice(faceProfiles: number | null): RenameNotice {
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(RENAME_NOTICE_SEEN_KEY)
      .then(mark => {
        if (!cancelled) setSeen(mark !== null);
      })
      .catch(err => logger.error(LOG_SCOPE, err));
    return () => {
      cancelled = true;
    };
  }, []);
  const markSeen = useCallback(() => {
    setSeen(true);
    AsyncStorage.setItem(RENAME_NOTICE_SEEN_KEY, SEEN).catch(err =>
      logger.error(LOG_SCOPE, err),
    );
  }, []);
  const step = renameNoticeStep({ faceProfiles, seen });
  useEffect(() => {
    if (step === RenameNoticeStep.SETTLE) markSeen();
  }, [step, markSeen]);
  const due = step === RenameNoticeStep.SHOW;
  return useMemo(() => ({ due, dismiss: markSeen }), [due, markSeen]);
}

/** «Solé Face ID ahora se llama Klima Onsite»: a sheet with one action, ENTENDIDO. */
export function RenameNoticeSheet(props: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={RENAME_TEXTS.title}
      closeLabel={RENAME_TEXTS.ok}
      closeIsTheAction
    >
      <View style={styles.lines}>
        <JText role={TextRole.BODY}>{RENAME_TEXTS.body}</JText>
        <JText role={TextRole.BODY}>{RENAME_TEXTS.data}</JText>
      </View>
    </Sheet>
  );
}
