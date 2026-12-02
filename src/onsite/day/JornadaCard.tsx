/**
 * «Jornada» on the home: whose day it is («Jornada de Juan Pérez») and
 * today's entry and how long so far — or the exit — from this phone's marks,
 * in the lime of a mark done. The attendance's current profile may not be the
 * signed-in person, so hours are never shown without the name. Without marks
 * today (or nobody to name), the line the card always had (`jornadaLine`:
 * marks waiting, no face yet, whose profile, or the neutral invitation). It
 * opens «Jornada».
 */
import React from 'react';
import { CardVariant } from '../../ui/Card';
import { StatusCard } from '../../ui/StatusCard';
import type { Jornada } from '../../day/month-overtime';
import { jornadaLine } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import { cardLine, jornadaTitle } from './jornada-lines';
import { JORNADA_TEXTS } from './texts';

export function JornadaCard(props: {
  attendance: AttendanceSummary | null;
  jornada: Jornada | null;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const owner = props.attendance?.ownerName ?? null;
  const today = owner && props.jornada ? props.jornada.today : null;
  const marked = today ? cardLine(today) : null;
  return (
    <StatusCard
      variant={marked && today?.entryAt ? CardVariant.LIME : CardVariant.PLAIN}
      title={marked && owner ? jornadaTitle(owner) : JORNADA_TEXTS.title}
      line={marked ?? jornadaLine(props.attendance)}
      disabled={props.disabled}
      onPress={props.onPress}
    />
  );
}
