import React, { useEffect, useRef, useState } from 'react';
import {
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
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  MAX_FONT_SCALE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
  JORNADA_TYPE,
} from '../../ui/tokens';
import { SIGN_IN_TEXTS } from '../home/texts';
import { useSession } from './SessionProvider';
import { signInFailureLine, signInProblem } from './sign-in';

const FIELD_HEIGHT = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingBottom: JORNADA_SPACE.xl,
  },
  bar: { marginBottom: JORNADA_SPACE.md },
  label: { marginTop: JORNADA_SPACE.lg, marginBottom: JORNADA_SPACE.xs },
  field: {
    minHeight: FIELD_HEIGHT,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tinta,
    borderRadius: JORNADA_RADIUS.control,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    color: JORNADA_COLORS.tinta,
    fontSize: JORNADA_TYPE[TextRole.BODY_LG].fontSize,
  },
  passwordRow: { flexDirection: 'row', alignItems: 'stretch' },
  passwordField: { flex: 1 },
  toggle: {
    minHeight: FIELD_HEIGHT,
    minWidth: FIELD_HEIGHT + JORNADA_SPACE.xl,
    marginLeft: JORNADA_SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tinta,
    borderRadius: JORNADA_RADIUS.control,
  },
  error: { marginTop: JORNADA_SPACE.md },
  submit: { marginTop: JORNADA_SPACE.lg },
  forgot: { marginTop: JORNADA_SPACE.lg },
});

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
}): React.JSX.Element {
  const { signIn } = useSession();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState(props.initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const submit = async () => {
    // One attempt at a time: the IME's «go» and the button must not both send.
    if (attempting.current) return;
    const problem = signInProblem({ email, password });
    if (problem) {
      setError(problem);
      return;
    }
    attempting.current = true;
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      if (mounted.current) setPassword('');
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
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + JORNADA_SPACE.sm },
        ]}
      >
        <View style={styles.bar}>
          <BigActionButton
            label={SIGN_IN_TEXTS.back}
            icon="chevron-left"
            variant={ButtonVariant.QUIET}
            size={ButtonSize.L}
            onPress={props.onBack}
          />
        </View>
        <JText role={TextRole.TITLE_XL} accessibilityRole="header">
          {SIGN_IN_TEXTS.title}
        </JText>

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{SIGN_IN_TEXTS.email}</JText>
        </View>
        <TextInput
          style={styles.field}
          value={email}
          onChangeText={setEmail}
          accessibilityLabel={SIGN_IN_TEXTS.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          importantForAutofill="yes"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => passwordInput.current?.focus()}
          editable={!busy}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{SIGN_IN_TEXTS.password}</JText>
        </View>
        <View style={styles.passwordRow}>
          <TextInput
            ref={passwordInput}
            style={[styles.field, styles.passwordField]}
            value={password}
            onChangeText={setPassword}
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
            accessibilityState={{ expanded: showPassword }}
            onPress={() => setShowPassword(shown => !shown)}
            style={styles.toggle}
          >
            <JText role={TextRole.LABEL}>
              {showPassword ? SIGN_IN_TEXTS.hide : SIGN_IN_TEXTS.show}
            </JText>
          </Pressable>
        </View>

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
