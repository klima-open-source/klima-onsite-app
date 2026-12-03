import React, { createContext, useContext, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { EntryFailure } from '../auth/entry-failure';
import type { AccountConsent } from './consent';
import { EntryMode, noticeLine } from './entry-form';
import type { EntryNotice } from './entry-form';
import { ENTRY_FAILURE_TEXTS, ENTRY_TEXTS } from './texts';

const FIELD_HEIGHT = 56;
const ROW_HEIGHT = 56;
const BOX_SIZE = 32;

export const fieldStyles = StyleSheet.create({
  label: { marginTop: JORNADA_SPACE.xl, marginBottom: JORNADA_SPACE.xs },
  hint: { marginBottom: JORNADA_SPACE.xs },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  field: {
    minHeight: FIELD_HEIGHT,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tinta,
    // A box, not a pill: a pill reads as a button.
    borderRadius: JORNADA_RADIUS.campo,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    color: JORNADA_COLORS.tinta,
    fontSize: JORNADA_TYPE[TextRole.BODY_LG].fontSize,
  },
  grow: { flex: 1 },
  toggle: {
    minHeight: FIELD_HEIGHT,
    minWidth: FIELD_HEIGHT + JORNADA_SPACE.xl,
    paddingHorizontal: JORNADA_SPACE.md,
    flexShrink: 0,
    marginLeft: JORNADA_SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.marca,
    borderRadius: JORNADA_RADIUS.control,
  },
  problem: { marginTop: JORNADA_SPACE.xs },
  consentRow: {
    minHeight: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: JORNADA_SPACE.xl,
  },
  box: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    borderRadius: 8,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.marca,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: { backgroundColor: JORNADA_COLORS.marca },
  consentText: { flex: 1, marginLeft: JORNADA_SPACE.md },
  notice: { marginTop: JORNADA_SPACE.lg },
  noticeLine: { marginTop: JORNADA_SPACE.sm },
  // The authorization may be long: it scrolls inside the sheet, whose close button stays in view.
  consentScroll: { maxHeight: 320 },
});

/**
 * How a field, a notice and the primary action tell their frame where they sit (y in its scroll content), so that on a
 * short phone with the keyboard open the focused field, the full notice and the button stay reachable. Without a frame
 * (a sheet scrolls by itself) each does nothing.
 */
export interface Reveal {
  /** A field took the focus: bring it into view. */
  field(y: number): void;
  /** A notice appeared at `y`. */
  notice(y: number): void;
  /** The primary action's bottom edge, kept in view when it fits with the notice. */
  action(bottom: number): void;
}
export const RevealContext = createContext<Reveal>({
  field: () => undefined,
  notice: () => undefined,
  action: () => undefined,
});

export function Problem(props: { text: string }): React.JSX.Element {
  return (
    <View style={fieldStyles.problem}>
      <JText
        role={TextRole.BODY}
        tone={TextTone.DANGER}
        accessibilityLiveRegion="polite"
      >
        {props.text}
      </JText>
    </View>
  );
}

/**
 * A field of digits: the numeric keypad, and, for a PIN, masked with a «Mostrar»
 * toggle. A password manager or autofill has nothing to offer here and is told so.
 */
export function DigitsField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  secret?: boolean;
  /** How the digits are shown (the key in two groups of four); the field still hands back whatever was typed. */
  display?: (digits: string) => string;
  problem?: string;
  editable: boolean;
  onSubmit?: () => void;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const reveal = useContext(RevealContext);
  const top = useRef(0);
  return (
    <>
      <View
        style={fieldStyles.label}
        onLayout={event => {
          top.current = event.nativeEvent.layout.y;
        }}
      >
        <JText role={TextRole.LABEL}>{props.label}</JText>
      </View>
      <View style={fieldStyles.row}>
        <TextInput
          style={[fieldStyles.field, fieldStyles.grow]}
          value={props.display ? props.display(props.value) : props.value}
          onChangeText={props.onChange}
          accessibilityLabel={props.label}
          // A numeric keypad in both states: `inputMode` is what Android reads when the field is not masked, where
          // `keyboardType` alone falls back to a keyboard with punctuation.
          inputMode="numeric"
          keyboardType="number-pad"
          onFocus={() => reveal.field(top.current)}
          secureTextEntry={props.secret === true && !shown}
          maxLength={props.maxLength}
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="done"
          onSubmitEditing={props.onSubmit}
          editable={props.editable}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
        {props.secret ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${
              shown ? ENTRY_TEXTS.hide : ENTRY_TEXTS.show
            } ${props.label}`}
            onPress={() => setShown(current => !current)}
            style={fieldStyles.toggle}
          >
            <JText role={TextRole.LABEL}>
              {shown ? ENTRY_TEXTS.hide : ENTRY_TEXTS.show}
            </JText>
          </Pressable>
        ) : null}
      </View>
      {props.problem ? <Problem text={props.problem} /> : null}
    </>
  );
}

/** The authorization: an explicit tick, and its text and version one tap away. */
/** Opens the policy site where the phone can; a failure to open is not an error the person can use. */
function openPolicy(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}

export function ConsentBlock(props: {
  consent: AccountConsent;
  accepted: boolean;
  problem?: string;
  busy: boolean;
  onChange: (accepted: boolean) => void;
}): React.JSX.Element {
  const [reading, setReading] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={ENTRY_TEXTS.consentCheck}
        accessibilityState={{ checked: props.accepted, disabled: props.busy }}
        disabled={props.busy}
        onPress={() => props.onChange(!props.accepted)}
        style={fieldStyles.consentRow}
      >
        <View
          style={[fieldStyles.box, props.accepted && fieldStyles.boxChecked]}
        >
          {props.accepted ? (
            <Feather name="check" size={24} color={JORNADA_COLORS.sobreMarca} />
          ) : null}
        </View>
        <View style={fieldStyles.consentText}>
          <JText role={TextRole.BODY}>{ENTRY_TEXTS.consentCheck}</JText>
        </View>
      </Pressable>
      <BigActionButton
        label={ENTRY_TEXTS.consentRead}
        variant={ButtonVariant.QUIET}
        size={ButtonSize.L}
        onPress={() => setReading(true)}
      />
      {props.problem ? <Problem text={props.problem} /> : null}
      <Sheet
        open={reading}
        onClose={() => setReading(false)}
        title={ENTRY_TEXTS.consentTitle}
        closeIsTheAction
      >
        <ScrollView style={fieldStyles.consentScroll}>
          <JText role={TextRole.BODY}>{props.consent.text}</JText>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {`${ENTRY_TEXTS.consentVersion} ${props.consent.version}`}
          </JText>
        </ScrollView>
        {props.consent.policyUrl ? (
          <BigActionButton
            label={ENTRY_TEXTS.consentPolicy}
            variant={ButtonVariant.QUIET}
            size={ButtonSize.L}
            onPress={() => openPolicy(props.consent.policyUrl as string)}
          />
        ) : null}
      </Sheet>
    </>
  );
}

/** What the last attempt said, in a card; a lockout adds who can unlock it. */
export function NoticeCard(props: {
  mode: EntryMode;
  notice: EntryNotice;
  /** Only for «Actualiza la app»: where the update is. */
  onUpdate?: () => void;
}): React.JSX.Element {
  const reveal = useContext(RevealContext);
  // Brought into view once, when it appears: a layout that only moves (a field's own message above it) must not
  // pull the screen back while the person types elsewhere.
  const revealed = useRef(false);
  // A wait is redrawn as its minutes pass: that is read politely, a new refusal at once.
  const waits =
    props.notice.failure === EntryFailure.LOCKED ||
    props.notice.failure === EntryFailure.DEVICE_BUSY;
  return (
    <View
      style={fieldStyles.notice}
      onLayout={event => {
        if (revealed.current) return;
        revealed.current = true;
        reveal.notice(event.nativeEvent.layout.y);
      }}
    >
      <Card variant={CardVariant.WARN}>
        <JText
          role={TextRole.BODY}
          tone={TextTone.WARNING}
          accessibilityLiveRegion={waits ? 'polite' : 'assertive'}
        >
          {noticeLine(props.mode, props.notice)}
        </JText>
        {props.notice.failure === EntryFailure.LOCKED ? (
          <View style={fieldStyles.noticeLine}>
            <JText role={TextRole.BODY} tone={TextTone.WARNING}>
              {ENTRY_FAILURE_TEXTS.lockedHint}
            </JText>
          </View>
        ) : null}
      </Card>
      {props.notice.failure === EntryFailure.UPDATE_REQUIRED &&
      props.onUpdate ? (
        <BigActionButton
          label={ENTRY_FAILURE_TEXTS.update}
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.L}
          onPress={props.onUpdate}
        />
      ) : null}
    </View>
  );
}
