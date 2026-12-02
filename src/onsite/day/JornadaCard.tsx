/**
 * «Jornada» on the home: today's entry and how long so far — or the exit —
 * from this phone's marks, in the lime of a mark done; without marks today,
 * the line the card always had (`jornadaLine`: marks waiting, no face yet,
 * whose profile, or the neutral invitation). It opens «Jornada».
 */
import React from 'react';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import type { Jornada } from '../../day/month-overtime';
import { jornadaLine } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import { cardLine } from './jornada-lines';
import { JORNADA_TEXTS } from './texts';

export function JornadaCard(props: {
  attendance: AttendanceSummary | null;
  jornada: Jornada | null;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const marked = props.jornada ? cardLine(props.jornada.today) : null;
  return (
    <StatusCard
      variant={
        props.jornada?.today.entryAt ? CardVariant.LIME : CardVariant.PLAIN
      }
      title={JORNADA_TEXTS.title}
      line={marked ?? jornadaLine(props.attendance)}
      disabled={props.disabled}
      onPress={props.onPress}
    />
  );
}
