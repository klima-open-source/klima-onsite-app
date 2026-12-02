/**
 * «Lo que pediste», the part of «Avisos» under what waits to be sent: each
 * request she made in her reports, newest first — open since when, or
 * resolved when and by whom. Without signal, the last copy with its date;
 * never an error. Nothing at all for nobody's requests.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { BlockerStatus } from '~/features/reports/types';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { copyLine, requestLines } from './requests';
import { REQUESTS_TEXTS } from './texts';
import type { RequestsView } from './use-my-requests';

const styles = StyleSheet.create({
  section: { marginTop: JORNADA_SPACE.xl },
  gap: { height: JORNADA_SPACE.md },
  line: { marginTop: JORNADA_SPACE.sm },
});

/** The line under the heading while there is no list to show, or no list yet. */
function waitingLine(view: RequestsView): string | null {
  if (view.copy === null) {
    return view.failed ? REQUESTS_TEXTS.noCopyYet : REQUESTS_TEXTS.looking;
  }
  return view.copy.items.length === 0 ? REQUESTS_TEXTS.none : null;
}

export function RequestsSection(props: {
  view: RequestsView;
}): React.JSX.Element | null {
  const { view } = props;
  if (!view.available) return null;
  const waiting = waitingLine(view);
  return (
    <View style={styles.section}>
      <JText role={TextRole.HEADING} accessibilityRole="header">
        {REQUESTS_TEXTS.title}
      </JText>
      {view.copy && !view.fresh ? (
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {copyLine(view.copy.fetchedAt)}
          </JText>
          {view.failed ? (
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {REQUESTS_TEXTS.updatesWithSignal}
            </JText>
          ) : null}
        </View>
      ) : null}
      {waiting ? (
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {waiting}
          </JText>
        </View>
      ) : null}
      {view.copy?.items.map(item => {
        const lines = requestLines(item);
        const variant =
          item.status === BlockerStatus.CLOSED
            ? CardVariant.LIME
            : CardVariant.PLAIN;
        return (
          <View key={item.id}>
            <View style={styles.gap} />
            <Card variant={variant} title={lines.title}>
              <JText role={TextRole.BODY} tone={CARD_TEXT[variant].body}>
                {lines.detail}
              </JText>
              <JText role={TextRole.BODY}>{lines.state}</JText>
            </Card>
          </View>
        );
      })}
    </View>
  );
}
