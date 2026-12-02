import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ReportMoment, ReportType } from '~/features/reports/types';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { guideFor, reportWindowLine } from './casa';
import { CASA_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
});

/**
 * «Qué contar»: the points of a report of `type` at `moment` — the
 * resident's five, the SST's five or the storekeeper's four — one card each,
 * in the order the office reads them: the fixed title, then what to tell now
 * and what counts, in the shared checklist's words for that moment.
 */
export function GuideScreen(props: {
  moment: ReportMoment;
  type: ReportType;
  onBack: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={CASA_TEXTS.guideTitle}
        subtitle={reportWindowLine(props.type, props.moment)}
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {guideFor(props.type, props.moment).map((point, index) => (
          <View key={point.title}>
            {index > 0 ? <View style={styles.gap} /> : null}
            <Card
              variant={CardVariant.PLAIN}
              title={`${index + 1} · ${point.title}`}
            >
              <JText role={TextRole.BODY}>{point.label}</JText>
              <JText
                role={TextRole.BODY}
                tone={CARD_TEXT[CardVariant.PLAIN].body}
              >
                {point.help}
              </JText>
            </Card>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
