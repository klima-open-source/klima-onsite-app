import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { JORNADA_TEXTS } from '../day/texts';
import { LOOK_ICONS } from '../look/icons';
import { REQUESTS_TEXTS } from '../notices/texts';
import { ON_TIME_TEXTS } from '../on-time/texts';
import { CASA_TEXTS, MY_RECORD_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.sm },
  record: { marginBottom: JORNADA_SPACE.lg },
  line: { marginTop: JORNADA_SPACE.xs },
});

/**
 * «Mi registro»: the person's reports on time this month when there is a count
 * — the same line as the home's card, then how it is counted, and the date of
 * the copy when it is the phone's —; the month's estimated overtime when there
 * is one — the same line as the card, then where it comes from and who
 * approves it —; and the rows that exist: what the app records and the
 * account. Her own numbers only: nobody else's, and no comparison.
 */
export function MyRecordScreen(props: {
  /** «Tiempo extra estimado de … en …: ….» (`recordLine`); null without one. */
  record: string | null;
  /** «Reportes a tiempo en …: … de ….» and, when it is the copy on the phone, its date (`onTimeShown`); null without a count. */
  onTime: { line: string; copy: string | null } | null;
  onBack: () => void;
  onOpenWhatWeRecord: () => void;
  onOpenAccount: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={MY_RECORD_TEXTS.title}
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {props.onTime ? (
          <View style={styles.record}>
            <Card variant={CardVariant.PLAIN}>
              <JText role={TextRole.BODY_LG}>{props.onTime.line}</JText>
              <View style={styles.line}>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {ON_TIME_TEXTS.howCounted}
                </JText>
                {props.onTime.copy ? (
                  <>
                    <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                      {props.onTime.copy}
                    </JText>
                    <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                      {REQUESTS_TEXTS.updatesWithSignal}
                    </JText>
                  </>
                ) : null}
              </View>
            </Card>
          </View>
        ) : null}
        {props.record ? (
          <View style={styles.record}>
            <Card variant={CardVariant.PLAIN}>
              <JText role={TextRole.BODY_LG}>{props.record}</JText>
              <View style={styles.line}>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {JORNADA_TEXTS.fromThisPhone}
                </JText>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {JORNADA_TEXTS.approves}
                </JText>
              </View>
            </Card>
          </View>
        ) : null}
        <MenuRow
          image={LOOK_ICONS.shield}
          label={MY_RECORD_TEXTS.whatWeRecord}
          role={MenuRowRole.BUTTON}
          onPress={props.onOpenWhatWeRecord}
        />
        <MenuRow
          image={LOOK_ICONS.person}
          label={MY_RECORD_TEXTS.account}
          role={MenuRowRole.BUTTON}
          onPress={props.onOpenAccount}
        />
      </ScrollView>
    </View>
  );
}
