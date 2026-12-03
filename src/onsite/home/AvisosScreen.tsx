import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { SyncBanner } from '../../ui/SyncBanner';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { useOutbox } from '../outbox/useOutbox';
import { logger } from '~/core/logger';
import { RequestsSection } from '../notices/RequestsSection';
import { useMyRequests } from '../notices/use-my-requests';
import type { RequestsView } from '../notices/use-my-requests';
import { CASA_COPIED_TEXTS, CASA_TEXTS } from './texts';

const LOG_SCOPE = 'outbox';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
});

/** The reports waiting on the phone: drawn as the attendance's «Sincronización pendiente» banner. */
const PENDING_KEY = 'pending';

interface Notice {
  key: string;
  variant: CardVariant;
  title: string;
  line: string | null;
}

/** What the outbox says, one card each, most urgent first; «Todo enviado» when nothing is waiting. */
function noticesOf(snapshot: OutboxSnapshot): Notice[] {
  const notices: Notice[] = [];
  if (snapshot.lastError?.kind === OutboxProblemKind.NEEDS_ATTENTION) {
    notices.push({
      key: 'attention',
      variant: CardVariant.WARN,
      title: CASA_COPIED_TEXTS.reportFailed,
      line: snapshot.lastError.message,
    });
  }
  if (snapshot.sendingNow) {
    notices.push({
      key: 'sending',
      variant: CardVariant.SKY,
      title: CASA_COPIED_TEXTS.sending,
      line: null,
    });
  }
  if (snapshot.pendingMine > 0) {
    notices.push({
      key: PENDING_KEY,
      variant: CardVariant.PLAIN,
      title: CASA_TEXTS.pendingTitle,
      line: CASA_TEXTS.reportsKept(snapshot.pendingMine),
    });
  }
  if (snapshot.lastError?.kind === OutboxProblemKind.RETRY_LATER) {
    notices.push({
      key: 'retry',
      variant: CardVariant.PLAIN,
      title: snapshot.lastError.message,
      line: null,
    });
  }
  if (snapshot.othersWaiting > 0) {
    notices.push({
      key: 'others',
      variant: CardVariant.PLAIN,
      title: CASA_TEXTS.othersTitle,
      line: CASA_TEXTS.othersWaiting(snapshot.othersWaiting),
    });
  }
  if (notices.length === 0) {
    // «Todo enviado» only from counts that were read.
    notices.push(
      snapshot.countsKnown
        ? {
            key: 'clear',
            variant: CardVariant.LIME,
            title: CASA_TEXTS.allSent,
            line: null,
          }
        : {
            key: 'unknown',
            variant: CardVariant.PLAIN,
            title: CASA_TEXTS.outboxUnknown,
            line: null,
          },
    );
  }
  return notices;
}

/**
 * «Avisos», only what is real: how the reports of this phone stand, read from
 * the outbox — and «Enviar ahora» while some wait — then «Lo que pediste»,
 * what became of what the person asked for in her reports (marked as seen as
 * it shows). No messages from the office yet.
 */
export function AvisosScreen(props: { onBack: () => void }): React.JSX.Element {
  const { snapshot, sendNow } = useOutbox();
  const requests = useMyRequests({ seeing: true });
  return (
    <AvisosView
      snapshot={snapshot}
      requests={requests}
      onSendNow={() => {
        sendNow().catch(err => logger.error(LOG_SCOPE, err));
      }}
      onBack={props.onBack}
    />
  );
}

/** How «Avisos» looks for a given outbox and requests. */
export function AvisosView(props: {
  snapshot: OutboxSnapshot;
  requests: RequestsView;
  onSendNow: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { snapshot } = props;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={CASA_TEXTS.avisosTitle}
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {noticesOf(snapshot).map(notice => (
          <View key={notice.key}>
            {notice.key === PENDING_KEY && notice.line ? (
              <SyncBanner title={notice.title} line={notice.line} />
            ) : (
              <Card variant={notice.variant} title={notice.title}>
                {notice.line ? (
                  <JText
                    role={TextRole.BODY}
                    tone={CARD_TEXT[notice.variant].body}
                  >
                    {notice.line}
                  </JText>
                ) : null}
              </Card>
            )}
            <View style={styles.gap} />
          </View>
        ))}
        {snapshot.pendingMine > 0 && !snapshot.sendingNow ? (
          <BigActionButton
            label={CASA_COPIED_TEXTS.sendNow.toUpperCase()}
            icon="upload-cloud"
            soft
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.XL}
            onPress={props.onSendNow}
          />
        ) : null}
        <RequestsSection view={props.requests} />
      </ScrollView>
    </View>
  );
}
