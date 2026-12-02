import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { runHermesChecks } from '../platform/hermes-checks';
import { JText } from '../ui/JText';
import { MenuRow, MenuRowRole } from '../ui/MenuRow';
import { ScreenHeader } from '../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../ui/tokens';
import { DIAGNOSTICS_TEXTS } from './texts';

const ROW_HEIGHT = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.md },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: ROW_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: JORNADA_COLORS.divisor,
  },
  check: { flex: 1, marginRight: JORNADA_SPACE.md },
});

/** Development builds only: what the shared Klima domain needs from this phone's engine. */
export function DiagnosticsScreen(props: {
  onBack: () => void;
  /** Development builds only: the signed-in screens with sample data. */
  onOpenGallery?: () => void;
}): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const results = useMemo(() => (__DEV__ ? runHermesChecks() : null), []);
  if (!results) return null;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={DIAGNOSTICS_TEXTS.title}
        back={{ label: DIAGNOSTICS_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.lg },
        ]}
      >
        {props.onOpenGallery ? (
          <MenuRow
            icon="layout"
            label={DIAGNOSTICS_TEXTS.gallery}
            detail={DIAGNOSTICS_TEXTS.galleryDetail}
            role={MenuRowRole.BUTTON}
            onPress={props.onOpenGallery}
          />
        ) : null}
        {Object.entries(results).map(([check, passed]) => (
          <View key={check} style={styles.row}>
            <View style={styles.check}>
              <JText role={TextRole.BODY}>{check}</JText>
            </View>
            <JText
              role={TextRole.LABEL}
              tone={passed ? TextTone.SUCCESS : TextTone.DANGER}
            >
              {passed ? DIAGNOSTICS_TEXTS.pass : DIAGNOSTICS_TEXTS.fail}
            </JText>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
