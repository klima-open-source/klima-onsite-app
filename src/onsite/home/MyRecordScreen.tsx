import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { JORNADA_COLORS, JORNADA_SPACE, SCREEN_GUTTER } from '../../ui/tokens';
import { CASA_TEXTS, MY_RECORD_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.sm },
});

/**
 * «Mi registro»: for now, the rows that exist — what the app records and the
 * account. The numbers of the prototype (reports on time, overtime) appear
 * only once they have a source.
 */
export function MyRecordScreen(props: {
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
