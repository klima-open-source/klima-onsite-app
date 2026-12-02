import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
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
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { CLAIM_ROLES, ClaimStage } from './claim-form';
import type { ClaimController } from './use-claim';
import { CLAIM_STAGE_TEXTS, CLAIM_TEXTS } from './texts';

const FIELD_HEIGHT = 56;
const ROW_HEIGHT = 56;
const BOX_SIZE = 32;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.lg,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  label: { marginTop: JORNADA_SPACE.xl, marginBottom: JORNADA_SPACE.xs },
  hint: { marginBottom: JORNADA_SPACE.xs },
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
  problem: { marginTop: JORNADA_SPACE.xs },
  who: { marginTop: JORNADA_SPACE.lg },
  option: {
    minHeight: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.divisor,
    borderRadius: JORNADA_RADIUS.campo,
    paddingHorizontal: JORNADA_SPACE.md,
    paddingVertical: JORNADA_SPACE.sm,
    marginTop: JORNADA_SPACE.sm,
  },
  optionChosen: {
    borderColor: JORNADA_COLORS.marca,
    backgroundColor: JORNADA_COLORS.fondoSuave,
  },
  optionTexts: { flex: 1, marginLeft: JORNADA_SPACE.md },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.marca,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: JORNADA_COLORS.marca,
  },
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
  submit: { marginTop: JORNADA_SPACE.xl },
  quiet: { marginTop: JORNADA_SPACE.md },
  stage: { paddingTop: JORNADA_SPACE.xl },
  stageBody: { marginTop: JORNADA_SPACE.md },
  stageAction: { marginTop: JORNADA_SPACE.xl },
  // The authorization may be long: it scrolls inside the sheet, whose close button stays in view.
  consentScroll: { maxHeight: 320 },
});

function Problem(props: { text: string }): React.JSX.Element {
  return (
    <View style={styles.problem}>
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

/**
 * «Activar mi cuenta»: the profile of attendance (name and the end of the
 * cédula, read-only), what the person does on the site, her company, the
 * site's code, the authorization with its version, and ENVIAR. It is only a
 * view of what `useClaim` holds; with nothing to link yet it says what is
 * missing and sends the person to attendance, which never waits for this.
 */
export function ClaimView(props: {
  controller: Pick<
    ClaimController,
    | 'stage'
    | 'profile'
    | 'consent'
    | 'form'
    | 'problems'
    | 'notice'
    | 'busy'
    | 'setCompany'
    | 'setRole'
    | 'setCode'
    | 'setConsent'
    | 'submit'
  >;
  onBack: () => void;
  onOpenAttendance: () => void;
  onOffice: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [reading, setReading] = useState(false);
  const { controller: c } = props;

  const stageNotice = (() => {
    switch (c.stage) {
      case ClaimStage.UNAVAILABLE:
        return {
          title: CLAIM_STAGE_TEXTS.unavailableTitle,
          body: CLAIM_STAGE_TEXTS.unavailableBody,
          action: CLAIM_TEXTS.markAttendance,
        };
      case ClaimStage.NO_PROFILE:
        return {
          title: CLAIM_STAGE_TEXTS.noProfileTitle,
          body: CLAIM_STAGE_TEXTS.noProfileBody,
          action: CLAIM_TEXTS.markAttendance,
        };
      case ClaimStage.BAD_CEDULA:
        return {
          title: CLAIM_STAGE_TEXTS.badCedulaTitle,
          body: CLAIM_STAGE_TEXTS.badCedulaBody,
          action: CLAIM_TEXTS.markAttendance,
        };
      case ClaimStage.NEEDS_MARK:
        return {
          title: CLAIM_STAGE_TEXTS.needsMarkTitle,
          body: CLAIM_STAGE_TEXTS.needsMarkBody,
          action: CLAIM_STAGE_TEXTS.needsMarkAction,
        };
      case ClaimStage.OFFLINE:
        return {
          title: CLAIM_STAGE_TEXTS.offlineTitle,
          body: CLAIM_STAGE_TEXTS.offlineBody,
          action: CLAIM_TEXTS.markAttendance,
        };
      case ClaimStage.CLOSED:
        return {
          title: CLAIM_STAGE_TEXTS.closedTitle,
          body: CLAIM_STAGE_TEXTS.closedBody,
          action: CLAIM_TEXTS.markAttendance,
        };
      case ClaimStage.READING:
      case ClaimStage.FORM:
        return null;
    }
  })();

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader
        title={CLAIM_TEXTS.title}
        back={{ label: CLAIM_TEXTS.back, onPress: props.onBack }}
      />
      {c.stage === ClaimStage.READING ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={JORNADA_COLORS.marca} />
          <View style={styles.stageBody}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {CLAIM_TEXTS.readingIdentity}
            </JText>
          </View>
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
          ]}
        >
          {stageNotice ? (
            <StageNotice
              title={stageNotice.title}
              body={stageNotice.body}
              action={stageNotice.action}
              onAction={props.onOpenAttendance}
            />
          ) : (
            <>
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {CLAIM_TEXTS.subtitle}
              </JText>
              {c.profile ? (
                <View style={styles.who}>
                  <Card variant={CardVariant.PLAIN}>
                    <JText role={TextRole.HEADING}>{c.profile.name}</JText>
                    <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                      {`${CLAIM_TEXTS.cedulaEnding} ${
                        c.profile.cedulaLast4 ?? ''
                      }`}
                    </JText>
                  </Card>
                  <BigActionButton
                    label={CLAIM_TEXTS.notYou}
                    variant={ButtonVariant.QUIET}
                    size={ButtonSize.L}
                    onPress={props.onOpenAttendance}
                  />
                </View>
              ) : null}

              <View style={styles.label}>
                <JText role={TextRole.LABEL}>{CLAIM_TEXTS.companyLabel}</JText>
              </View>
              <TextInput
                style={styles.field}
                value={c.form.company}
                onChangeText={c.setCompany}
                accessibilityLabel={CLAIM_TEXTS.companyLabel}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="next"
                editable={!c.busy}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              />
              {c.problems.company ? (
                <Problem text={c.problems.company} />
              ) : null}

              <View style={styles.label}>
                <JText role={TextRole.LABEL}>{CLAIM_TEXTS.roleLabel}</JText>
              </View>
              <View accessibilityRole="radiogroup">
                {CLAIM_ROLES.map(item => {
                  const chosen = c.form.role === item.role;
                  return (
                    <Pressable
                      key={item.role}
                      accessibilityRole="radio"
                      accessibilityLabel={`${item.label}. ${item.description}`}
                      accessibilityState={{ checked: chosen, disabled: c.busy }}
                      disabled={c.busy}
                      onPress={() => c.setRole(item.role)}
                      style={[styles.option, chosen && styles.optionChosen]}
                    >
                      <View style={styles.radio}>
                        {chosen ? <View style={styles.radioDot} /> : null}
                      </View>
                      <View style={styles.optionTexts}>
                        <JText role={TextRole.LABEL}>{item.label}</JText>
                        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                          {item.description}
                        </JText>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {c.problems.role ? <Problem text={c.problems.role} /> : null}

              <View style={styles.label}>
                <JText role={TextRole.LABEL}>{CLAIM_TEXTS.codeLabel}</JText>
              </View>
              <View style={styles.hint}>
                <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                  {CLAIM_TEXTS.codeHint}
                </JText>
              </View>
              <TextInput
                style={styles.field}
                value={c.form.code}
                onChangeText={c.setCode}
                accessibilityLabel={CLAIM_TEXTS.codeLabel}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="done"
                editable={!c.busy}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              />
              {c.problems.code ? <Problem text={c.problems.code} /> : null}

              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={CLAIM_TEXTS.consentCheck}
                accessibilityState={{
                  checked: c.form.consent,
                  disabled: c.busy,
                }}
                disabled={c.busy}
                onPress={() => c.setConsent(!c.form.consent)}
                style={styles.consentRow}
              >
                <View style={[styles.box, c.form.consent && styles.boxChecked]}>
                  {c.form.consent ? (
                    <Feather
                      name="check"
                      size={24}
                      color={JORNADA_COLORS.sobreMarca}
                    />
                  ) : null}
                </View>
                <View style={styles.consentText}>
                  <JText role={TextRole.BODY}>{CLAIM_TEXTS.consentCheck}</JText>
                </View>
              </Pressable>
              <BigActionButton
                label={CLAIM_TEXTS.consentRead}
                variant={ButtonVariant.QUIET}
                size={ButtonSize.L}
                onPress={() => setReading(true)}
              />
              {c.problems.consent ? (
                <Problem text={c.problems.consent} />
              ) : null}

              {c.notice ? (
                <View style={styles.notice}>
                  <Card variant={CardVariant.WARN}>
                    <JText
                      role={TextRole.BODY}
                      tone={TextTone.WARNING}
                      accessibilityLiveRegion="assertive"
                    >
                      {c.notice}
                    </JText>
                  </Card>
                </View>
              ) : null}

              <View style={styles.submit}>
                <BigActionButton
                  label={CLAIM_TEXTS.send}
                  variant={ButtonVariant.FILLED}
                  size={ButtonSize.XL}
                  busy={c.busy}
                  onPress={() => {
                    c.submit().catch(() => undefined);
                  }}
                />
              </View>
            </>
          )}
          <View style={styles.quiet}>
            <BigActionButton
              label={CLAIM_TEXTS.office}
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              onPress={props.onOffice}
            />
          </View>
        </ScrollView>
      )}
      <Sheet
        open={reading}
        onClose={() => setReading(false)}
        title={CLAIM_TEXTS.consentTitle}
        closeIsTheAction
      >
        <ScrollView style={styles.consentScroll}>
          <JText role={TextRole.BODY}>{c.consent.text}</JText>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {`${CLAIM_TEXTS.consentVersion} ${c.consent.version}`}
          </JText>
        </ScrollView>
      </Sheet>
    </KeyboardAvoidingView>
  );
}
