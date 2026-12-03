/**
 * The small card of «Foto del día» on a home, after the others: «Foto del día · Entrada» with «Tomar foto», «Lista
 * por hoy» when every point is covered, the line of a photo waiting for signal, and — for the resident of an obra
 * with no point — «Crear un punto de foto». It never blocks anything: it is one card, with no weight over the home's
 * primary action and none of its own colour except the lime of a done thing.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { PhotoCardState } from './photo-day';
import type { PhotoCard } from './photo-day';
import { PHOTO_TEXTS } from './texts';

const styles = StyleSheet.create({
  line: { marginTop: JORNADA_SPACE.xs },
  action: { marginTop: JORNADA_SPACE.md },
});

/** What a home is given to show the card: its state, and what its action opens. */
export interface PhotoDayView {
  card: PhotoCard;
  onPress: () => void;
}

/** The card's own words for its state: title, line and the action's label (none when there is no action). */
export function photoCardWords(card: PhotoCard): {
  title: string;
  line: string;
  action: string | null;
} {
  const pointName = card.point?.name;
  switch (card.state) {
    case PhotoCardState.CREATE:
      return {
        title: PHOTO_TEXTS.cardTitle,
        line: PHOTO_TEXTS.createLine,
        action: PHOTO_TEXTS.createPoint,
      };
    case PhotoCardState.ASK:
      return {
        title: pointName
          ? PHOTO_TEXTS.cardTitleOf(pointName)
          : PHOTO_TEXTS.cardTitle,
        line: card.point?.hint ?? PHOTO_TEXTS.askLine,
        action: PHOTO_TEXTS.takePhoto,
      };
    case PhotoCardState.QUEUED:
      return {
        title: pointName
          ? PHOTO_TEXTS.cardTitleOf(pointName)
          : PHOTO_TEXTS.cardTitle,
        line: PHOTO_TEXTS.queued,
        // Offline it keeps offering: a second frame is fine.
        action: PHOTO_TEXTS.takePhoto,
      };
    case PhotoCardState.COVERED:
      return {
        title: PHOTO_TEXTS.cardTitle,
        line: PHOTO_TEXTS.covered,
        action: null,
      };
    case PhotoCardState.REFUSED:
      return {
        title: PHOTO_TEXTS.cardTitle,
        line: PHOTO_TEXTS.refusedLine(
          card.refusal ? PHOTO_TEXTS.refusals[card.refusal] : '',
        ).trim(),
        action: PHOTO_TEXTS.discard,
      };
    case PhotoCardState.HIDDEN:
      return { title: '', line: '', action: null };
  }
}

export function PhotoDayCard(props: {
  card: PhotoCard;
  disabled?: boolean;
  onPress: () => void;
}): React.JSX.Element | null {
  const { card } = props;
  if (card.state === PhotoCardState.HIDDEN) return null;
  const words = photoCardWords(card);
  return (
    <Card
      variant={
        card.state === PhotoCardState.COVERED
          ? CardVariant.LIME
          : card.state === PhotoCardState.REFUSED
          ? CardVariant.WARN
          : CardVariant.PLAIN
      }
      title={words.title}
    >
      <View style={styles.line}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {words.line}
        </JText>
      </View>
      {words.action ? (
        <View style={styles.action}>
          <BigActionButton
            label={words.action}
            icon={card.state === PhotoCardState.REFUSED ? 'trash-2' : 'camera'}
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            soft
            disabled={props.disabled}
            onPress={props.onPress}
          />
        </View>
      ) : null}
    </Card>
  );
}
