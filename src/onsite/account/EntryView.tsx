import React, { useContext, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  ACTIVATION_KEY_DIGITS,
  formatActivationKey,
} from '~/features/auth/activation-key';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { Sheet } from '../../ui/Sheet';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import {
  ConsentBlock,
  DigitsField,
  NoticeCard,
  RevealContext,
} from './EntryFields';
import type { Reveal } from './EntryFields';
import { EntryMode, EntryStage } from './entry-form';
import { MAX_PIN_DIGITS } from './pin-rules';
import { ENTRY_STAGE_TEXTS, ENTRY_TEXTS } from './texts';
import type { EntryController } from './use-cedula-entry';

const MAX_CEDULA_CHARS = 16;

/** Where to scroll so a field that took the focus has air above it. */
export function revealField(y: number): number {
  return Math.max(0, y - JORNADA_SPACE.lg);
}

/**
 * Where to scroll when a notice appears: far enough that the primary action's bottom edge is in view, but never past the
 * top of the notice — the whole notice is read before anything. When both fit in the visible part (keyboard open, a
 * short phone), both are seen; when they cannot, the notice is first and the action is one scroll away.
 */
export function revealNotice(input: {
  notice: number;
  action: number | null;
  viewport: number;
}): number {
  const noticeTop = Math.max(0, input.notice - JORNADA_SPACE.lg);
  if (input.action === null || input.viewport <= 0) return noticeTop;
  const actionInView = Math.max(
    0,
    input.action - input.viewport + JORNADA_SPACE.lg,
  );
  return Math.min(actionInView, noticeTop);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  who: { marginTop: JORNADA_SPACE.lg },
  notice: { marginBottom: JORNADA_SPACE.lg },
  submit: { marginTop: JORNADA_SPACE.xl },
  quiet: { marginTop: JORNADA_SPACE.md },
  stage: { paddingTop: JORNADA_SPACE.xl },
  stageBody: { marginTop: JORNADA_SPACE.md },
  stageAction: { marginTop: JORNADA_SPACE.xl },
  section: { marginTop: JORNADA_SPACE.xl },
  sheetGap: { height: JORNADA_SPACE.md },
});

/** The primary action's place, which tells the frame where its bottom edge is. */
function ActionSlot(props: { children: React.ReactNode }): React.JSX.Element {
  const reveal = useContext(RevealContext);
  return (
    <View
      style={styles.submit}
      onLayout={event => {
        const { y, height } = event.nativeEvent.layout;
        reveal.action(y + height);
      }}
    >
      {props.children}
    </View>
  );
}

/** What both entry screens are driven by: only the state of `useCedulaEntry` and where each link goes. */
export interface EntryViewProps {
  controller: Pick<
    EntryController,
    | 'stage'
    | 'profile'
    | 'cedulaEditable'
    | 'consentNeeded'
    | 'consent'
    | 'form'
    | 'problems'
    | 'notice'
    | 'busy'
    | 'waiting'
    | 'resetRequired'
    | 'setCedula'
    | 'setKey'
    | 'setPin'
    | 'setPinRepeat'
    | 'setConsent'
    | 'submit'
  >;
  onBack: () => void;
  onOpenAttendance: () => void;
  onOffice: () => void;
  /** «ACTUALIZAR», when the server asks for an authorization this app does not hold. */
  onUpdate?: () => void;
}

/** Why the form is not there yet, and the one thing to do about it (attendance works whatever the answer). */
function StageNotice(props: {
  title: string;
  body: string;
  action: string;
  onAction: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.stage}>
      <JText role={TextRole.TITLE_XL} accessibilityRole="header">
        {props.title}
      </JText>
      <View style={styles.stageBody}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {props.body}
        </JText>
      </View>
      <View style={styles.stageAction}>
        <BigActionButton
          label={props.action}
          icon="log-in"
          variant={ButtonVariant.FILLED}
          size={ButtonSize.XL}
          onPress={props.onAction}
        />
      </View>
    </View>
  );
}

function stageNotice(
  stage: EntryStage,
): { title: string; body: string; action: string } | null {
  switch (stage) {
    case EntryStage.NO_PROFILE:
      return {
        title: ENTRY_STAGE_TEXTS.noProfileTitle,
        body: ENTRY_STAGE_TEXTS.noProfileBody,
        action: ENTRY_TEXTS.markAttendance,
      };
    case EntryStage.NEEDS_MARK:
      return {
        title: ENTRY_STAGE_TEXTS.needsMarkTitle,
        body: ENTRY_STAGE_TEXTS.needsMarkBody,
        action: ENTRY_STAGE_TEXTS.needsMarkAction,
      };
    case EntryStage.UNAVAILABLE:
      return {
        title: ENTRY_STAGE_TEXTS.unavailableTitle,
        body: ENTRY_STAGE_TEXTS.unavailableBody,
        action: ENTRY_TEXTS.markAttendance,
      };
    case EntryStage.READING:
    case EntryStage.FORM:
      return null;
  }
}

/** The shell of both screens: header, the way to the office, and, until the form can show, why it cannot. */
function EntryFrame(props: {
  title: string;
  mode: EntryMode;
  view: EntryViewProps;
  /** Above everything: why this phone is here (an account ended elsewhere). */
  banner?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { controller: c } = props.view;
  const notice = stageNotice(c.stage);
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef(0);
  const actionBottom = useRef<number | null>(null);
  const reveal = useMemo<Reveal>(
    () => ({
      field: y =>
        scroll.current?.scrollTo({ y: revealField(y), animated: true }),
      action: bottom => {
        actionBottom.current = bottom;
      },
      // After the layout settles (the notice and the button measure in the same pass).
      notice: y => {
        setTimeout(() => {
          scroll.current?.scrollTo({
            y: revealNotice({
              notice: y,
              action: actionBottom.current,
              viewport: viewport.current,
            }),
            animated: true,
          });
        }, 0);
      },
    }),
    [],
  );
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader
        title={props.title}
        back={{ label: ENTRY_TEXTS.back, onPress: props.view.onBack }}
      />
      {c.stage === EntryStage.READING ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={JORNADA_COLORS.marca} />
          <View style={styles.stageBody}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {ENTRY_TEXTS.readingIdentity}
            </JText>
          </View>
        </View>
      ) : (
        <ScrollView
          ref={scroll}
          onLayout={event => {
            viewport.current = event.nativeEvent.layout.height;
          }}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
          ]}
        >
          {props.banner ? (
            <View style={styles.notice}>
              <Card variant={CardVariant.WARN}>
                <JText role={TextRole.BODY} tone={TextTone.WARNING}>
                  {props.banner}
                </JText>
              </Card>
            </View>
          ) : null}
          <RevealContext.Provider value={reveal}>
            {notice ? (
              <StageNotice
                title={notice.title}
                body={notice.body}
                action={notice.action}
                onAction={props.view.onOpenAttendance}
              />
            ) : (
              props.children
            )}
          </RevealContext.Provider>
          <View style={styles.quiet}>
            <BigActionButton
              label={ENTRY_TEXTS.office}
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              onPress={props.view.onOffice}
            />
          </View>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

/** The cédula of the attendance profile (read-only, masked) or, when it has none readable, a field for it. */
function CedulaBlock(props: EntryViewProps): React.JSX.Element | null {
  const { controller: c } = props;
  if (!c.profile) return null;
  if (c.cedulaEditable) {
    return (
      <DigitsField
        label={ENTRY_TEXTS.cedulaLabel}
        value={c.form.cedula}
        onChange={c.setCedula}
        maxLength={MAX_CEDULA_CHARS}
        problem={c.problems.cedula}
        editable={!c.busy}
      />
    );
  }
  return (
    <View style={styles.who}>
      <Card variant={CardVariant.PLAIN}>
        <JText role={TextRole.HEADING}>{c.profile.name}</JText>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {`${ENTRY_TEXTS.cedulaEnding} ${c.profile.cedulaLast4 ?? ''}`}
        </JText>
      </Card>
      <BigActionButton
        label={ENTRY_TEXTS.notYou}
        variant={ButtonVariant.QUIET}
        size={ButtonSize.L}
        onPress={props.onOpenAttendance}
      />
    </View>
  );
}

/**
 * «Entrar a reportar»: the cédula of the attendance profile (read-only), the
 * PIN, ENTRAR; the way to «Primera vez», to «Olvidé mi PIN» and to the
 * office. When the server says the authorization changed, it is here to
 * accept. `replaced` says this phone's account ended elsewhere.
 */
export function LoginView(
  props: EntryViewProps & {
    /** This phone's account ended: what to say above the form (`endedLine`); null when it did not. */
    ended: string | null;
    onFirstTime: () => void;
  },
): React.JSX.Element {
  const { controller: c } = props;
  const [forgot, setForgot] = useState(false);
  return (
    <EntryFrame
      title={ENTRY_TEXTS.loginTitle}
      mode={EntryMode.LOGIN}
      view={props}
      banner={props.ended ?? undefined}
    >
      <JText role={TextRole.BODY} tone={TextTone.SOFT}>
        {ENTRY_TEXTS.loginSubtitle}
      </JText>
      <CedulaBlock {...props} />
      <DigitsField
        label={ENTRY_TEXTS.pinLabel}
        value={c.form.pin}
        onChange={c.setPin}
        maxLength={MAX_PIN_DIGITS}
        secret
        problem={c.problems.pin}
        editable={!c.busy}
        onSubmit={() => {
          c.submit().catch(() => undefined);
        }}
      />
      {c.consentNeeded ? (
        <ConsentBlock
          consent={c.consent}
          accepted={c.form.consent}
          problem={c.problems.consent}
          busy={c.busy}
          onChange={c.setConsent}
        />
      ) : null}
      {c.notice ? (
        <NoticeCard mode={EntryMode.LOGIN} notice={c.notice} />
      ) : null}
      {c.resetRequired ? null : (
        <ActionSlot>
          <BigActionButton
            label={ENTRY_TEXTS.enter}
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            busy={c.busy}
            disabled={c.waiting}
            onPress={() => {
              c.submit().catch(() => undefined);
            }}
          />
        </ActionSlot>
      )}
      <View style={styles.quiet}>
        <BigActionButton
          label={ENTRY_TEXTS.firstTime}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={props.onFirstTime}
        />
        <BigActionButton
          label={ENTRY_TEXTS.forgot}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={() => setForgot(true)}
        />
      </View>
      <Sheet
        open={forgot}
        onClose={() => setForgot(false)}
        title={ENTRY_TEXTS.forgotTitle}
        closeIsTheAction
      >
        <JText role={TextRole.BODY}>{ENTRY_TEXTS.forgotBody}</JText>
        <View style={styles.sheetGap} />
      </Sheet>
    </EntryFrame>
  );
}

/**
 * «Primera vez»: the cédula, the temporary key someone of the site or the
 * office gave, the PIN chosen now (twice, masked), the authorization with its
 * version, and ACTIVAR. The PIN is the one the person will be asked for on a
 * new phone; here her face opens it.
 */
export function FirstTimeView(props: EntryViewProps): React.JSX.Element {
  const { controller: c } = props;
  return (
    <EntryFrame
      title={ENTRY_TEXTS.firstTitle}
      mode={EntryMode.FIRST_TIME}
      view={props}
    >
      <JText role={TextRole.BODY} tone={TextTone.SOFT}>
        {ENTRY_TEXTS.firstSubtitle}
      </JText>
      <CedulaBlock {...props} />
      <DigitsField
        label={ENTRY_TEXTS.keyLabel}
        value={c.form.key}
        onChange={c.setKey}
        maxLength={ACTIVATION_KEY_DIGITS + 1}
        display={formatActivationKey}
        problem={c.problems.key}
        editable={!c.busy}
      />
      <View style={styles.section}>
        <JText role={TextRole.HEADING} accessibilityRole="header">
          {ENTRY_TEXTS.choosePin}
        </JText>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {ENTRY_TEXTS.choosePinHint}
        </JText>
      </View>
      <DigitsField
        label={ENTRY_TEXTS.pinLabel}
        value={c.form.pin}
        onChange={c.setPin}
        maxLength={MAX_PIN_DIGITS}
        secret
        problem={c.problems.pin}
        editable={!c.busy}
      />
      <DigitsField
        label={ENTRY_TEXTS.repeatPinLabel}
        value={c.form.pinRepeat}
        onChange={c.setPinRepeat}
        maxLength={MAX_PIN_DIGITS}
        secret
        problem={c.problems.pinRepeat}
        editable={!c.busy}
      />
      <ConsentBlock
        consent={c.consent}
        accepted={c.form.consent}
        problem={c.problems.consent}
        busy={c.busy}
        onChange={c.setConsent}
      />
      {c.notice ? (
        <NoticeCard
          mode={EntryMode.FIRST_TIME}
          notice={c.notice}
          onUpdate={props.onUpdate}
        />
      ) : null}
      {c.resetRequired ? null : (
        <ActionSlot>
          <BigActionButton
            label={ENTRY_TEXTS.activate}
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            busy={c.busy}
            disabled={c.waiting}
            onPress={() => {
              c.submit().catch(() => undefined);
            }}
          />
        </ActionSlot>
      )}
    </EntryFrame>
  );
}
