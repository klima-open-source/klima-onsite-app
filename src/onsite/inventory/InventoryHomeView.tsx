/**
 * The screen of «Inventario»: «Dictar movimientos» as the one filled action, what became of the recordings (waiting for
 * signal, being read, not understood, one the server refused), the way into «Esto fue lo que entendí» when movements wait
 * for her word, then «Movimientos de hoy» and the stock of each item, a page at a time. Only what it is given:
 * `InventoryFlow` wires it. Nothing here is sample data, and no number appears that the person did not say or confirm.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kindLine, quantityLabel } from '~/features/inventory/labels';
import type { InventoryMovement, ItemBalance } from '~/features/inventory/types';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_SPACE,
  JORNADA_COLORS,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { RecorderPhase } from '../home/use-report';
import { DictationRefusal } from './dictation-verdict';
import type { Listing } from './listing';
import { INVENTORY_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  big: { height: JORNADA_SPACE.xl },
  row: { marginTop: JORNADA_SPACE.sm },
});

export interface InventoryHomeViewProps {
  /** The obra, under the title. */
  projectLabel: string;
  phase: RecorderPhase;
  /** Seconds since the recording started. */
  seconds: number;
  /** What went wrong, or what to do; null when all is well. */
  problem: string | null;
  /** Recordings on the phone that have not been read yet. */
  queued: number;
  /** The outbox is sending right now: what waits is on its way, not waiting for signal. */
  sending: boolean;
  /** Why the first refused recording was refused; null when none was. */
  refusal: DictationRefusal | null;
  /** Movements waiting for her word. */
  waiting: number;
  /** Recordings the server has not been able to read yet. */
  unread: number;
  /** Recordings the server gave up after three tries: said once, and she dictates them again. */
  unreadable: number;
  /** A recording was sent and the server proposed nothing from it. */
  nothingUnderstood: boolean;
  today: Listing<InventoryMovement>;
  balances: Listing<ItemBalance>;
  onToggleRecording: () => void;
  onReview: () => void;
  onDiscardRefused: () => void;
  onMoreToday: () => void;
  onMoreBalances: () => void;
  onBack: () => void;
}

/** The line under the recording button for each phase of the recorder. */
function dictationLine(phase: RecorderPhase, seconds: number): string {
  switch (phase) {
    case RecorderPhase.STARTING:
      return INVENTORY_TEXTS.starting;
    case RecorderPhase.RECORDING: {
      const minutes = Math.floor(seconds / 60);
      const rest = String(seconds % 60).padStart(2, '0');
      return `${INVENTORY_TEXTS.recording} ${minutes}:${rest}`;
    }
    case RecorderPhase.STOPPING:
      return INVENTORY_TEXTS.saving;
    case RecorderPhase.IDLE:
      return INVENTORY_TEXTS.example;
  }
}

function MoreButton(props: {
  listing: Listing<unknown>;
  onPress: () => void;
}): React.JSX.Element | null {
  const { listing } = props;
  if (listing.failed) {
    return (
      <View style={styles.row}>
        <JText role={TextRole.BODY} tone={TextTone.WARNING}>
          {INVENTORY_TEXTS.loadFailed}
        </JText>
      </View>
    );
  }
  if (!listing.hasMore) return null;
  return (
    <View style={styles.row}>
      <BigActionButton
        label={INVENTORY_TEXTS.more}
        variant={ButtonVariant.OUTLINE}
        size={ButtonSize.L}
        busy={listing.loading}
        disabled={listing.loading}
        onPress={props.onPress}
      />
    </View>
  );
}

/** One confirmed movement, in a line: «Salida · 12 unidades · paneles · mesa 3». */
export function movementLine(movement: InventoryMovement): string {
  return [
    kindLine(movement.kind, movement.adjustDirection),
    quantityLabel(movement.quantity, movement.unit, movement.unitOther),
    movement.itemName,
    movement.place,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function InventoryHomeView(
  props: InventoryHomeViewProps,
): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const recording = props.phase === RecorderPhase.RECORDING;
  const busy =
    props.phase === RecorderPhase.STARTING ||
    props.phase === RecorderPhase.STOPPING;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={INVENTORY_TEXTS.title}
        subtitle={props.projectLabel}
        back={{ label: INVENTORY_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <BigActionButton
          label={recording ? INVENTORY_TEXTS.stop : INVENTORY_TEXTS.dictate}
          sublabel={dictationLine(props.phase, props.seconds)}
          icon={recording ? 'square' : 'mic'}
          variant={ButtonVariant.FILLED}
          size={ButtonSize.DOOR}
          soft
          busy={busy}
          disabled={busy}
          onPress={props.onToggleRecording}
        />
        {props.problem ? (
          <View style={styles.row}>
            <JText role={TextRole.BODY} tone={TextTone.WARNING}>
              {props.problem}
            </JText>
          </View>
        ) : null}

        {props.refusal !== null ? (
          <>
            <View style={styles.gap} />
            <Card variant={CardVariant.WARN}>
              <JText role={TextRole.BODY} tone={TextTone.WARNING}>
                {INVENTORY_TEXTS.refusedLine(
                  INVENTORY_TEXTS.refusals[props.refusal],
                )}
              </JText>
              <View style={styles.row}>
                <BigActionButton
                  label={INVENTORY_TEXTS.discardRefused}
                  icon="trash-2"
                  variant={ButtonVariant.OUTLINE}
                  size={ButtonSize.L}
                  onPress={props.onDiscardRefused}
                />
              </View>
            </Card>
          </>
        ) : null}

        {props.queued > 0 ? (
          <View style={styles.row}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {props.sending
                ? INVENTORY_TEXTS.sending
                : `${INVENTORY_TEXTS.cardQueued(props.queued)} ${
                    INVENTORY_TEXTS.recordedQueued
                  }`}
            </JText>
          </View>
        ) : null}
        {props.unread > 0 ? (
          <View style={styles.row}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {INVENTORY_TEXTS.unread}
            </JText>
          </View>
        ) : null}
        {props.unreadable > 0 ? (
          <View style={styles.row}>
            <JText role={TextRole.BODY} tone={TextTone.WARNING}>
              {INVENTORY_TEXTS.unreadable}
            </JText>
          </View>
        ) : null}
        {props.nothingUnderstood && props.waiting === 0 ? (
          <View style={styles.row}>
            <JText role={TextRole.BODY} tone={TextTone.WARNING}>
              {INVENTORY_TEXTS.nothingUnderstood}
            </JText>
          </View>
        ) : null}

        {props.waiting > 0 ? (
          <View style={styles.row}>
            <BigActionButton
              label={INVENTORY_TEXTS.reviewOpen(props.waiting)}
              icon="list"
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.XL}
              onPress={props.onReview}
            />
          </View>
        ) : null}

        <View style={styles.big} />
        <Card variant={CardVariant.PLAIN} title={INVENTORY_TEXTS.todayTitle}>
          {props.today.items.length === 0 && !props.today.failed ? (
            <View style={styles.row}>
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {props.today.loading
                  ? INVENTORY_TEXTS.loading
                  : INVENTORY_TEXTS.todayEmpty}
              </JText>
            </View>
          ) : (
            props.today.items.map(movement => (
              <View key={movement.id} style={styles.row}>
                <JText role={TextRole.BODY_LG}>{movementLine(movement)}</JText>
              </View>
            ))
          )}
          <MoreButton listing={props.today} onPress={props.onMoreToday} />
        </Card>

        <View style={styles.gap} />
        <Card variant={CardVariant.PLAIN} title={INVENTORY_TEXTS.balancesTitle}>
          {props.balances.items.length === 0 && !props.balances.failed ? (
            <View style={styles.row}>
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {props.balances.loading
                  ? INVENTORY_TEXTS.loading
                  : INVENTORY_TEXTS.balancesEmpty}
              </JText>
            </View>
          ) : (
            props.balances.items.map(balance => (
              <View
                key={`${balance.itemKey}/${balance.unit}/${balance.unitOther ?? ''}`}
                style={styles.row}
              >
                <JText role={TextRole.BODY_LG}>
                  {`${balance.itemName} · ${quantityLabel(
                    balance.balance,
                    balance.unit,
                    balance.unitOther,
                  )}`}
                </JText>
              </View>
            ))
          )}
          <MoreButton listing={props.balances} onPress={props.onMoreBalances} />
        </Card>
      </ScrollView>
    </View>
  );
}
