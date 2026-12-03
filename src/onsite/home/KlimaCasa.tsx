import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { logger } from '~/core/logger';
import { ReportType } from '~/features/reports/types';
import type { User } from '~/types/user';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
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
import { SessionKind, sessionKind } from '../auth/session-kind';
import { STORE_URL } from '../config/store';
import { menuItems, MenuDestination, MenuEntry } from '../menu/menu';
import { useMenuSelect } from '../menu/use-menu-select';
import { MenuScreen } from '../menu/MenuScreen';
import { MENU_TEXTS } from '../menu/texts';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { OnsiteScreen } from '../navigation/screens';
import type { KlimaStart } from '../navigation/types';
import { StoreHome } from '../store/StoreHome';
import {
  COPIED_TEXTS,
  SESSION_TEXTS,
  UPDATE_TEXTS,
  USE_WEB_TEXTS,
} from './texts';
import type { AttendanceSummary } from './casa';
import { homeReportOf } from './homes';
import type { HomeProject } from './my-project';
import { ReporterHome } from './ReporterHome';
import type { HomeNavigation } from './ReporterHome';
import { UpdateSheet } from './UpdateSheet';
import { NoProjectScreen } from './NoProjectScreen';
import { UseWebScreen } from './UseWebScreen';
import { useSignOutState } from './sign-out';
import { useHeldWhileReporting } from './use-my-project';
import { useUpdateSheet } from './use-update-sheet';

/** «Entrar con otra cuenta» appears by itself after this long on the restoring skeleton (or when asked). */
export const RESTORE_OTHER_ACCOUNT_AFTER_MS = 6_000;

export interface KlimaActions {
  openAttendance(
    entry: MenuEntry.MY_ATTENDANCE | MenuEntry.OTHER_ATTENDANCE,
  ): void;
  /** `email`: whose session ended, when known. */
  signIn(email: string | null): void;
  /**
   * «Activar mi cuenta»: the way back in for a field person whose session ended with no profile saved (nothing says
   * whose it was, so the email form alone would be a dead end for her).
   */
  activate?: () => void;
  /**
   * Asks again for what the person lacks (her project, the screens turned on for her): the way out of «Todavía no tienes
   * obra asignada», for a person who has no web to go to.
   */
  askAgain?: () => Promise<void>;
  signOut(): Promise<void>;
  /** Development builds only: the engine checks. */
  openDiagnostics?: () => void;
}

export interface KlimaCasaProps {
  start: KlimaStart;
  user: User | null;
  outdated: boolean;
  /** What the attendance bridge says; null when it did not answer. */
  attendance: AttendanceSummary | null;
  /** The signed-in person's one project, when the reporter's home needs it. */
  project: HomeProject | null;
  actions: KlimaActions;
  /** Where the reporter's home cards lead (the navigator's pushed screens). */
  homeNavigation: HomeNavigation;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  centered: {
    flex: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'center',
  },
  line: { marginTop: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
  scroll: { paddingHorizontal: SCREEN_GUTTER },
});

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
      {props.email === null && props.actions.activate ? (
        <BigActionButton
          label={SESSION_TEXTS.activate}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={props.actions.activate}
        />
      ) : null}
      <View style={styles.gap} />
      <MarkAttendanceButton
        onPress={() => props.actions.openAttendance(MenuEntry.MY_ATTENDANCE)}
      />
    </View>
  );
}

function NoAccessRoom(props: {
  actions: KlimaActions;
  signOut: ReturnType<typeof useSignOutState>;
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
  const { start, user, outdated, attendance, project, actions } = props;
  const insets = useSafeAreaInsets();
  const signOut = useSignOutState(actions.signOut);
  const [menuOpen, setMenuOpen] = useState(false);
  const sheet = useUpdateSheet(outdated && start.kind === LandingKind.SCREEN);
  // A role changed at a session refresh switches the home only once nothing is held on it.
  const homeReport = useHeldWhileReporting(homeReportOf(user?.role));

  const goUpdate = () => {
    if (STORE_URL === null) return;
    Linking.openURL(STORE_URL).catch(err => logger.error('update', err));
  };

  const { select, webFailed } = useMenuSelect({
    signingOut: signOut.signingOut,
    openAttendance: entry => {
      setMenuOpen(false);
      actions.openAttendance(entry);
    },
    signOut: signOut.run,
  });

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

  const updateSheet = (
    <UpdateSheet open={sheet.open} onClose={sheet.close} onUpdate={goUpdate} />
  );

  // The reporter's home (the resident's, the SST's) or the store's is a whole screen of its own,
  // with its own header — by role (`homeReportOf`); a role without one keeps the room below.
  if (
    start.kind === LandingKind.SCREEN &&
    start.screen === OnsiteScreen.HOY &&
    user &&
    project &&
    homeReport !== null
  ) {
    const home = {
      user,
      project,
      attendance,
      signingOut: signOut.signingOut,
      ...props.homeNavigation,
      notice: band,
    };
    return (
      <>
        {homeReport === ReportType.STORE ? (
          <StoreHome {...home} />
        ) : (
          <ReporterHome type={homeReport} {...home} />
        )}
        {updateSheet}
      </>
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
        ) : user && sessionKind({ user }) === SessionKind.DEVICE ? (
          // No web account to send her to: she asks, and asks again here.
          <NoProjectScreen
            attendanceDisabled={signOut.signingOut}
            onAskAgain={actions.askAgain ?? (async () => undefined)}
            onMarkAttendance={() =>
              actions.openAttendance(MenuEntry.MY_ATTENDANCE)
            }
          />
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
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <ScreenHeader
        title={COPIED_TEXTS.appName}
        trailing={
          hasMenuButton ? (
            <BigActionButton
              label={SESSION_TEXTS.menu}
              icon="menu"
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              onPress={() => setMenuOpen(true)}
              accessibilityHint={MENU_TEXTS.title}
            />
          ) : undefined
        }
      />
      {band}
      {room}
      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={MENU_TEXTS.title}
      >
        {menuList}
      </Sheet>
      {updateSheet}
    </View>
  );
}
