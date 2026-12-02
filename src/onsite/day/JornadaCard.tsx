/**
 * «Jornada» on the home: whose day it is («Jornada de Juan Pérez») and today's
 * entry and how long so far — or the exit — from this phone's marks, drawn as
 * the attendance's pair, the sun with «Entrada» and the moon with «Salida»,
 * each with its time or pending, side by side inside this one card, in the
 * lime of a mark done. The attendance's current profile may not be the
 * signed-in person, so hours are never shown without the name. Without marks
 * today (or nobody to name), the line the card always had (`jornadaLine`:
 * marks waiting, no face yet, whose profile, or the neutral invitation). One
 * card, one tap: it opens «Jornada».
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CARD_BASE, CARD_STYLE, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { RegistryCard, RegistryTone } from '../../ui/RegistryCard';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { formatDuration } from '../../day/month-overtime';
import type { Jornada } from '../../day/month-overtime';
import { jornadaLine } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import { LOOK_ICONS } from '../look/icons';
import { cardLine, jornadaTitle, markTime } from './jornada-lines';
import { JORNADA_TEXTS } from './texts';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginTop: JORNADA_SPACE.sm },
  between: { width: JORNADA_SPACE.md },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.85 },
});

export function JornadaCard(props: {
  attendance: AttendanceSummary | null;
  jornada: Jornada | null;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const owner = props.attendance?.ownerName ?? null;
  const today = owner && props.jornada ? props.jornada.today : null;
  const marked = today ? cardLine(today) : null;
  if (!today || !owner || !marked) {
    return (
      <StatusCard
        variant={CardVariant.PLAIN}
        title={JORNADA_TEXTS.title}
        line={jornadaLine(props.attendance)}
        icon="clock"
        disabled={props.disabled}
        onPress={props.onPress}
      />
    );
  }
  const title = jornadaTitle(owner);
  const variant = today.entryAt ? CardVariant.LIME : CardVariant.PLAIN;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${marked}`}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        CARD_BASE,
        CARD_STYLE[variant],
        props.disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <JText role={TextRole.LABEL}>{title}</JText>
      <View style={styles.row}>
        <RegistryCard
          inside
          tone={RegistryTone.ENTRY}
          title={JORNADA_TEXTS.entry}
          icon={LOOK_ICONS.entry}
          doneAt={today.entryAt ? markTime(today.entryAt) : null}
          pendingLabel={JORNADA_TEXTS.pending}
        />
        <View style={styles.between} />
        <RegistryCard
          inside
          tone={RegistryTone.EXIT}
          title={JORNADA_TEXTS.exit}
          icon={LOOK_ICONS.exit}
          doneAt={today.exitAt ? markTime(today.exitAt) : null}
          pendingLabel={JORNADA_TEXTS.pending}
        />
      </View>
      {today.entryAt && today.exitAt === null && today.minutes !== null ? (
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {JORNADA_TEXTS.cardRunning(formatDuration(today.minutes))}
        </JText>
      ) : null}
    </Pressable>
  );
}
