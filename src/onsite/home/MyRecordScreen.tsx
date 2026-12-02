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
import { CASA_TEXTS, MY_RECORD_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.sm },
  record: { marginBottom: JORNADA_SPACE.lg },
  line: { marginTop: JORNADA_SPACE.xs },
});

/**
 * «Mi registro»: the month's estimated overtime when there is one — the same
 * line as the home's card, then where it comes from and who approves it —
 * and the rows that exist: what the app records and the account. The other
 * numbers of the prototype (reports on time) appear only once they have a
 * source.
 */
export function MyRecordScreen(props: {
  /** «Tiempo extra estimado de … en …: ….» (`recordLine`); null without one. */
  record: string | null;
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
          icon="shield"
          label={MY_RECORD_TEXTS.whatWeRecord}
          role={MenuRowRole.BUTTON}
          onPress={props.onOpenWhatWeRecord}
        />
        <MenuRow
          icon="user"
          label={MY_RECORD_TEXTS.account}
          role={MenuRowRole.BUTTON}
          onPress={props.onOpenAccount}
        />
      </ScrollView>
    </View>
  );
}
