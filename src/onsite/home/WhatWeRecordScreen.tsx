import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { PresenceChoiceRow } from '../presence/PresenceChoiceRow';
import type { PresenceChoiceRowProps } from '../presence/PresenceChoiceRow';
import { CASA_TEXTS, WHAT_WE_RECORD_TEXTS as T } from './texts';

const DOT = 10;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  item: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: JORNADA_SPACE.xs,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    marginRight: JORNADA_SPACE.sm,
  },
  yes: { backgroundColor: JORNADA_COLORS.exito },
  no: { backgroundColor: JORNADA_COLORS.peligro },
  itemText: { flex: 1 },
});

function List(props: {
  items: readonly string[];
  yes: boolean;
}): React.JSX.Element {
  return (
    <>
      {props.items.map(item => (
        <View key={item} style={styles.item}>
          <View style={[styles.dot, props.yes ? styles.yes : styles.no]} />
          <View style={styles.itemText}>
            <JText role={TextRole.BODY}>{item}</JText>
          </View>
        </View>
      ))}
    </>
  );
}

/**
 * «Qué registra la app», without small print: what it records, what it does
 * not, and why — static. Under the lists, for a person the farm-entry record
 * is for, the row that turns it on or off (`presence`).
 */
export function WhatWeRecordScreen(props: {
  onBack: () => void;
  presence?: PresenceChoiceRowProps;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={T.title}
        subtitle={T.subtitle}
        back={{ label: CASA_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <Card variant={CardVariant.PLAIN} title={T.yesTitle}>
          <List items={T.yes} yes />
        </Card>
        <View style={styles.gap} />
        <Card variant={CardVariant.PLAIN} title={T.noTitle}>
          <List items={T.no} yes={false} />
        </Card>
        <View style={styles.gap} />
        {props.presence ? <PresenceChoiceRow {...props.presence} /> : null}
        <Card variant={CardVariant.SKY} title={T.whyTitle}>
          <JText role={TextRole.BODY} tone={CARD_TEXT[CardVariant.SKY].body}>
            {T.why}
          </JText>
        </Card>
      </ScrollView>
    </View>
  );
}
