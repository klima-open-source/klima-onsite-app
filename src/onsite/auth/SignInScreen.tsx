import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_FONT,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  MAX_FONT_SCALE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
  JORNADA_TYPE,
} from '../../ui/tokens';
import { SIGN_IN_TEXTS } from '../home/texts';
import { LOOK_ICONS } from '../look/icons';
import { useSession } from './SessionProvider';
import { signInFailureLine, signInProblems } from './sign-in';
import type { SignInProblems } from './sign-in';

const FIELD_HEIGHT = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.sm,
    paddingBottom: JORNADA_SPACE.xl,
  },
  logo: { width: 78, height: 29, resizeMode: 'contain', marginTop: JORNADA_SPACE.sm },
  label: { marginTop: JORNADA_SPACE.lg, marginBottom: JORNADA_SPACE.xs },
  field: {
    minHeight: FIELD_HEIGHT,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tintaSuave,
    // A box, not a pill: a pill reads as a button.
    borderRadius: JORNADA_RADIUS.campo,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    color: JORNADA_COLORS.tinta,
    fontFamily: JORNADA_FONT.fontFamily,
    fontSize: JORNADA_TYPE[TextRole.BODY_LG].fontSize,
  },
  passwordRow: { flexDirection: 'row', alignItems: 'stretch' },
  passwordField: { flex: 1 },
  // Sized by its text (plus padding), never by a fixed width: «Ocultar» at the largest font scale must fit.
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
  error: { marginTop: JORNADA_SPACE.md },
  submit: { marginTop: JORNADA_SPACE.lg },
  forgot: { marginTop: JORNADA_SPACE.lg },
});

function FieldProblem(props: { text: string }): React.JSX.Element {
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

/**
 * Email and password to the native endpoint, through the session service.
 * What was typed stays when the attempt fails (the person fixes one letter,
 * not both fields); the password lives only in this field and is dropped as
 * soon as the attempt succeeds. Where the person goes next is the shell's
 * decision on the new session, never this screen's.
 */
export function SignInScreen(props: {
  initialEmail?: string;
  onBack: () => void;
  /** After a sign-in that worked, so the shell routes explicitly instead of inferring it from the session. */
  onSignedIn?: () => void;
  /** True while a field has the focus or something was typed: the shell must not move the person then. */
  onEditingChange?: (editing: boolean) => void;
}): React.JSX.Element {
  const { signIn } = useSession();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState(props.initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [problems, setProblems] = useState<SignInProblems>({});
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const passwordInput = useRef<TextInput>(null);
  const attempting = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { onEditingChange } = props;
  const touched = email !== (props.initialEmail ?? '') || password.length > 0;
  const editing = focused || touched;
  useEffect(() => {
    onEditingChange?.(editing);
    // Leaving the screen is not editing it any more.
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);

  const editEmail = (value: string) => {
    setEmail(value);
    setProblems(current => ({ ...current, email: undefined }));
    setError(null);
  };
  const editPassword = (value: string) => {
    setPassword(value);
    setProblems(current => ({ ...current, password: undefined }));
    setError(null);
  };

  const submit = async () => {
    // One attempt at a time: the IME's «go» and the button must not both send.
    if (attempting.current) return;
    const found = signInProblems({ email, password });
    setProblems(found);
    if (found.email || found.password) {
      setError(null);
      return;
    }
    attempting.current = true;
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      if (mounted.current) {
        setPassword('');
        props.onSignedIn?.();
      }
    } catch (err) {
      if (mounted.current) setError(signInFailureLine(err));
    } finally {
      attempting.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader
        title={SIGN_IN_TEXTS.title}
        back={{ label: SIGN_IN_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <Image
          source={LOOK_ICONS.logo}
          style={styles.logo}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{SIGN_IN_TEXTS.email}</JText>
        </View>
        <TextInput
          style={styles.field}
          value={email}
          onChangeText={editEmail}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={SIGN_IN_TEXTS.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          importantForAutofill="yes"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordInput.current?.focus()}
          editable={!busy}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
        {problems.email ? <FieldProblem text={problems.email} /> : null}

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{SIGN_IN_TEXTS.password}</JText>
        </View>
        <View style={styles.passwordRow}>
          <TextInput
            ref={passwordInput}
            style={[styles.field, styles.passwordField]}
            value={password}
            onChangeText={editPassword}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            accessibilityLabel={SIGN_IN_TEXTS.password}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            importantForAutofill="yes"
            returnKeyType="go"
            onSubmitEditing={submit}
            editable={!busy}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              showPassword ? SIGN_IN_TEXTS.hide : SIGN_IN_TEXTS.show
            }
            onPress={() => setShowPassword(shown => !shown)}
            style={styles.toggle}
          >
            <JText role={TextRole.LABEL}>
              {showPassword ? SIGN_IN_TEXTS.hide : SIGN_IN_TEXTS.show}
            </JText>
          </Pressable>
        </View>
        {problems.password ? <FieldProblem text={problems.password} /> : null}

        {error ? (
          <View style={styles.error}>
            <JText
              role={TextRole.BODY}
              tone={TextTone.DANGER}
              accessibilityLiveRegion="assertive"
            >
              {error}
            </JText>
          </View>
        ) : null}

        <View style={styles.submit}>
          <BigActionButton
            label={SIGN_IN_TEXTS.submit}
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            soft
            busy={busy}
            onPress={submit}
          />
        </View>
        <View style={styles.forgot}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {SIGN_IN_TEXTS.forgot}
          </JText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
