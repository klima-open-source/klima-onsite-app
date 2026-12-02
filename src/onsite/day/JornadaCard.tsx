/**
 * «Jornada» on the home, as the attendance's pair of registry cards: «Entrada»
 * (the sun) and «Salida» (the moon), each with the time marked today from this
 * phone's marks, or «Marcar» while pending, under «Jornada de Juan Pérez» —
 * the attendance's current profile may not be the signed-in person, so hours
 * are never shown without the name. Under the pair, how long so far when the
 * day runs, and the marks waiting to be sent. Either card opens «Jornada».
 * Without a name to show (no profile, or none chosen), the neutral card the
 * home always had (`jornadaLine`: no face yet, marks waiting, or the neutral
 * invitation).
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { RegistryCard, RegistryTone } from '../../ui/RegistryCard';
import { StatusCard } from '../../ui/StatusCard';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import type { Jornada } from '../../day/month-overtime';
import { jornadaLine } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import { CASA_TEXTS } from '../home/texts';
import { LOOK_ICONS } from '../look/icons';
import { jornadaTitle, markTime, todayLines } from './jornada-lines';
import { JORNADA_TEXTS } from './texts';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginTop: JORNADA_SPACE.sm },
  between: { width: JORNADA_SPACE.md },
  line: { marginTop: JORNADA_SPACE.sm },
});

export function JornadaCard(props: {
  attendance: AttendanceSummary | null;
  jornada: Jornada | null;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const { attendance, disabled, onPress } = props;
  const owner = attendance?.ownerName ?? null;
  if (!owner) {
    return (
      <StatusCard
        variant={CardVariant.PLAIN}
        title={JORNADA_TEXTS.title}
        line={jornadaLine(attendance)}
        icon="clock"
        disabled={disabled}
        onPress={onPress}
      />
    );
  }
  const today = props.jornada?.today ?? null;
  const hours = today ? todayLines(today, owner).hours : null;
  const waiting = attendance?.waiting ?? 0;
  return (
    <View>
      <JText role={TextRole.LABEL} tone={TextTone.SOFT}>
        {jornadaTitle(owner)}
      </JText>
      <View style={styles.row}>
        <RegistryCard
          tone={RegistryTone.ENTRY}
          title={JORNADA_TEXTS.entry}
          icon={LOOK_ICONS.entry}
          doneAt={today?.entryAt ? markTime(today.entryAt) : null}
          pendingLabel={JORNADA_TEXTS.markChip}
          disabled={disabled}
          onPress={onPress}
        />
        <View style={styles.between} />
        <RegistryCard
          tone={RegistryTone.EXIT}
          title={JORNADA_TEXTS.exit}
          icon={LOOK_ICONS.exit}
          doneAt={today?.exitAt ? markTime(today.exitAt) : null}
          pendingLabel={JORNADA_TEXTS.markChip}
          disabled={disabled}
          onPress={onPress}
        />
      </View>
      {hours ? (
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {hours}
          </JText>
        </View>
      ) : null}
      {waiting > 0 ? (
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {CASA_TEXTS.marksWaiting(waiting)}
          </JText>
        </View>
      ) : null}
    </View>
  );
}
