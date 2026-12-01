import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { logger } from '~/core/logger';
import type { User } from '~/types/user';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import { BandTone, StatusBand } from '../../ui/StatusBand';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { LandingKind } from '../auth/access';
import { STORE_URL } from '../config/store';
import { menuItems, MenuDestination, MenuEntry } from '../menu/menu';
import type { MenuItem } from '../menu/menu';
import { MenuScreen } from '../menu/MenuScreen';
import { MENU_TEXTS } from '../menu/texts';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { OnsiteScreen } from '../navigation/screens';
import type { KlimaStart } from '../navigation/types';
import { openWebFor } from '../web-fallback';
import {
  COPIED_TEXTS,
  SESSION_TEXTS,
  UPDATE_TEXTS,
  USE_WEB_TEXTS,
} from './texts';
import { UpdateSheet } from './UpdateSheet';
import { UseWebScreen } from './UseWebScreen';
import { useUpdateSheet } from './use-update-sheet';

/** «Entrar con otra cuenta» appears by itself after this long on the restoring skeleton (or when asked). */
export const RESTORE_OTHER_ACCOUNT_AFTER_MS = 6_000;
/**
 * Sign-out is bounded by the session service (~16 s); this is the screen's own
 * net, so a service that never answers can never leave the button spinning.
 */
export const SIGN_OUT_SCREEN_DEADLINE_MS = 20_000;

export interface KlimaActions {
  openAttendance(
    entry: MenuEntry.MY_ATTENDANCE | MenuEntry.OTHER_ATTENDANCE,
  ): void;
  /** `email`: whose session ended, when known. */
  signIn(email: string | null): void;
  signOut(): Promise<void>;
}

export interface KlimaCasaProps {
  start: KlimaStart;
  user: User | null;
  outdated: boolean;
  /** What the attendance bridge says; null when it did not answer. */
  attendance: { profiles: number; ownerName: string | null } | null;
  actions: KlimaActions;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN_GUTTER,
    paddingBottom: JORNADA_SPACE.sm,
  },
  centered: {
    flex: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'center',
  },
  line: { marginTop: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
  scroll: { paddingHorizontal: SCREEN_GUTTER },
});

/** Sign-out with progress: it can take ~16 s, and the screen is never left stuck whatever happens. */
function useSignOut(signOut: () => Promise<void>) {
  const [signingOut, setSigningOut] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setSigningOut(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        signOut(),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, SIGN_OUT_SCREEN_DEADLINE_MS);
        }),
      ]);
    } catch (err) {
      logger.error('sign-out', err);
    } finally {
      clearTimeout(timer);
      running.current = false;
      if (mounted.current) setSigningOut(false);
    }
  };
  return { signingOut, run };
}

function MarkAttendanceButton(props: {
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <BigActionButton
      label={SESSION_TEXTS.markAttendance.toUpperCase()}
      icon="log-in"
      variant={props.variant ?? ButtonVariant.OUTLINE}
      size={ButtonSize.XL}
      disabled={props.disabled}
      onPress={props.onPress}
    />
  );
}

function RestoringRoom(props: { actions: KlimaActions }): React.JSX.Element {
  const [asked, setAsked] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setWaited(true),
      RESTORE_OTHER_ACCOUNT_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  const offerOther = asked || waited;
  return (
    <View style={styles.centered}>
      <ActivityIndicator size="large" color={JORNADA_COLORS.marca} />
      <View style={styles.line}>
        <JText role={TextRole.TITLE} accessibilityLiveRegion="polite">
          {SESSION_TEXTS.restoringTitle}
        </JText>
      </View>
      <View style={styles.line}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {SESSION_TEXTS.restoringHint}
        </JText>
      </View>
      <View style={styles.gap} />
      <MarkAttendanceButton
        onPress={() => props.actions.openAttendance(MenuEntry.MY_ATTENDANCE)}
      />
      <View style={styles.gap} />
      {offerOther ? (
        <BigActionButton
          label={SESSION_TEXTS.otherAccount}
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.L}
          onPress={() => props.actions.signIn(null)}
        />
      ) : (
        <BigActionButton
          label={SESSION_TEXTS.restoringSlow}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={() => setAsked(true)}
        />
      )}
    </View>
  );
}

function ExpiredRoom(props: {
  email: string | null;
  actions: KlimaActions;
}): React.JSX.Element {
  return (
    <View style={styles.centered}>
      <JText role={TextRole.TITLE_XL} accessibilityRole="header">
        {SESSION_TEXTS.expiredTitle}
      </JText>
      <View style={styles.gap} />
      <BigActionButton
        label={SESSION_TEXTS.signInAction.toUpperCase()}
        variant={ButtonVariant.FILLED}
        size={ButtonSize.XL}
        onPress={() => props.actions.signIn(props.email)}
      />
      <View style={styles.gap} />
      <MarkAttendanceButton
        onPress={() => props.actions.openAttendance(MenuEntry.MY_ATTENDANCE)}
      />
    </View>
  );
}

function NoAccessRoom(props: {
  actions: KlimaActions;
  signOut: ReturnType<typeof useSignOut>;
}): React.JSX.Element {
  return (
    <View style={styles.centered}>
      <JText role={TextRole.TITLE_XL} accessibilityRole="header">
        {SESSION_TEXTS.noAccess}
      </JText>
      <View style={styles.gap} />
      <MarkAttendanceButton
        disabled={props.signOut.signingOut}
        onPress={() => props.actions.openAttendance(MenuEntry.MY_ATTENDANCE)}
      />
      <View style={styles.gap} />
      <BigActionButton
        label={
          props.signOut.signingOut
            ? SESSION_TEXTS.signingOut
            : SESSION_TEXTS.signOut
        }
        variant={ButtonVariant.OUTLINE}
        size={ButtonSize.L}
        busy={props.signOut.signingOut}
        onPress={props.signOut.run}
      />
    </View>
  );
}

/**
 * Klima's first room: whatever the session decides, always with a way to
 * attendance and a way to sign in or out. Restoring, expired and «sin acceso»
 * are rooms of their own — never a role screen, never an empty menu.
 */
export function KlimaCasa(props: KlimaCasaProps): React.JSX.Element {
  const { start, user, outdated, attendance, actions } = props;
  const insets = useSafeAreaInsets();
  const signOut = useSignOut(actions.signOut);
  const [menuOpen, setMenuOpen] = useState(false);
  const [webFailed, setWebFailed] = useState(false);
  const sheet = useUpdateSheet(outdated && start.kind === LandingKind.SCREEN);

  const goUpdate = () => {
    if (STORE_URL === null) return;
    Linking.openURL(STORE_URL).catch(err => logger.error('update', err));
  };

  const select = (item: MenuItem) => {
    if (signOut.signingOut) return;
    switch (item.destination) {
      case MenuDestination.ATTENDANCE:
        setMenuOpen(false);
        if (
          item.entry === MenuEntry.MY_ATTENDANCE ||
          item.entry === MenuEntry.OTHER_ATTENDANCE
        ) {
          actions.openAttendance(item.entry);
        }
        break;
      case MenuDestination.WEB:
        if (item.screen) {
          setWebFailed(false);
          openWebFor(item.screen).then(opened => setWebFailed(!opened));
        }
        break;
      case MenuDestination.ACTION:
        signOut.run();
        break;
      case MenuDestination.NATIVE:
        break;
    }
  };

  const items =
    start.kind === LandingKind.SCREEN && user
      ? menuItems({ user, nativeScreens: NATIVE_SCREENS, attendance })
      : [];
  const hasAttendanceRows = items.some(
    item => item.destination === MenuDestination.ATTENDANCE,
  );
  const menuList = (
    <>
      <MenuScreen
        items={items}
        signingOut={signOut.signingOut}
        onSelect={select}
      />
      {webFailed ? (
        <View style={styles.line}>
          <JText
            role={TextRole.BODY}
            tone={TextTone.DANGER}
            accessibilityLiveRegion="polite"
          >
            {USE_WEB_TEXTS.openFailed}
          </JText>
        </View>
      ) : null}
    </>
  );

  let band: React.JSX.Element | null = null;
  if (signOut.signingOut) {
    // Always on screen while it runs, whether or not the sheet or the row that started it is.
    band = (
      <StatusBand
        text={SESSION_TEXTS.signingOut}
        tone={BandTone.NEUTRAL}
        actions={[]}
      />
    );
  } else if (start.kind === LandingKind.EXPIRED) {
    band = (
      <StatusBand
        text={COPIED_TEXTS.sessionEnded}
        tone={BandTone.WARNING}
        actions={[]}
      />
    );
  } else if (outdated && start.kind === LandingKind.SCREEN) {
    band = (
      <StatusBand
        text={UPDATE_TEXTS.band}
        tone={BandTone.NEUTRAL}
        actions={
          STORE_URL === null
            ? []
            : [{ label: UPDATE_TEXTS.bandAction, onPress: goUpdate }]
        }
      />
    );
  }

  let room: React.JSX.Element;
  switch (start.kind) {
    case LandingKind.RESTORING:
      room = <RestoringRoom actions={actions} />;
      break;
    case LandingKind.EXPIRED:
      room = <ExpiredRoom email={start.email} actions={actions} />;
      break;
    case LandingKind.NO_ACCESS:
      room = <NoAccessRoom actions={actions} signOut={signOut} />;
      break;
    case LandingKind.SCREEN:
      room =
        start.screen === OnsiteScreen.MENU ? (
          <ScrollView contentContainerStyle={styles.scroll}>
            {menuList}
            {hasAttendanceRows ? null : (
              // The bridge did not answer: the menu lists no attendance, and attendance is still one tap away.
              <View style={styles.line}>
                <MarkAttendanceButton
                  disabled={signOut.signingOut}
                  onPress={() =>
                    actions.openAttendance(MenuEntry.MY_ATTENDANCE)
                  }
                />
              </View>
            )}
          </ScrollView>
        ) : (
          <UseWebScreen
            attendanceDisabled={signOut.signingOut}
            onMarkAttendance={() =>
              actions.openAttendance(MenuEntry.MY_ATTENDANCE)
            }
          />
        );
      break;
  }

  const hasMenuButton =
    start.kind === LandingKind.SCREEN && start.screen !== OnsiteScreen.MENU;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <JText role={TextRole.HEADING} accessibilityRole="header">
          {COPIED_TEXTS.appName}
        </JText>
        {hasMenuButton ? (
          <BigActionButton
            label={SESSION_TEXTS.menu}
            icon="menu"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            onPress={() => setMenuOpen(true)}
            accessibilityHint={MENU_TEXTS.title}
          />
        ) : null}
      </View>
      {band}
      {room}
      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={MENU_TEXTS.title}
      >
        {menuList}
      </Sheet>
      <UpdateSheet
        open={sheet.open}
        onClose={sheet.close}
        onUpdate={goUpdate}
      />
    </View>
  );
}
