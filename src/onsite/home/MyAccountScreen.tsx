import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { User } from '~/types/user';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { StatusBand, BandTone } from '../../ui/StatusBand';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { ChangePinSheet } from '../account/ChangePinSheet';
import { DeleteAccountSheet } from '../account/DeleteAccountSheet';
import { createDeleteRequestGateway } from '../account/delete-request-gateway';
import { deleteRequestStore } from '../account/delete-request-store';
import { useDeleteRequest } from '../account/use-delete-request';
import { createPinGateway } from '../account/pin-gateway';
import { CHANGE_PIN_TEXTS, DELETE_ACCOUNT_TEXTS } from '../account/texts';
import { useChangePin } from '../account/use-change-pin';
import { SessionStatus } from '../auth/auth-service';
import { ownerKeyOf, SessionKind, sessionKind } from '../auth/session-kind';
import { useSession } from '../auth/SessionProvider';
import { menuItems } from '../menu/menu';
import type { MenuItem } from '../menu/menu';
import { MenuScreen } from '../menu/MenuScreen';
import { useMenuSelect } from '../menu/use-menu-select';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { NATIVE_APP_VERSION } from '../version';
import { projectLabel } from './casa';
import type { AttendanceSummary } from './casa';
import type { HomeProject } from './my-project';
import type { KlimaActions } from './KlimaCasa';
import {
  CASA_TEXTS,
  MY_RECORD_TEXTS,
  SESSION_TEXTS,
  USE_WEB_TEXTS,
} from './texts';
import { useSignOutState } from './sign-out';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  line: { marginTop: JORNADA_SPACE.md },
});

/**
 * «Mi cuenta»: who is signed in, the rows the ☰ menu had (attendance, the
 * pages that still open in the browser, sign out) — the same rows, not
 * copies — the diagnostics in development builds, and the version.
 */
export function MyAccountScreen(props: {
  user: User;
  attendance: AttendanceSummary | null;
  /** The person's project, when one is known. */
  project: HomeProject | null;
  actions: KlimaActions;
  onBack: () => void;
}): React.JSX.Element {
  const { user, attendance, project, actions } = props;
  const { state, api } = useSession();
  // Only the phone's own account has a PIN to change; the office's email sessions have a password, on the web.
  const hasPin =
    state.status === SessionStatus.SIGNED_IN &&
    sessionKind(state.profile) === SessionKind.DEVICE;
  const [changingPin, setChangingPin] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const personKey =
    hasPin && state.status === SessionStatus.SIGNED_IN
      ? ownerKeyOf(state.profile)
      : null;
  const deleteRequest = useDeleteRequest({
    gateway: useMemo(() => createDeleteRequestGateway(api), [api]),
    store: deleteRequestStore,
    ownerKey: personKey,
  });
  const pin = useChangePin(useMemo(() => createPinGateway(api), [api]));
  const signOut = useSignOutState(actions.signOut);
  const { select, webFailed } = useMenuSelect({
    signingOut: signOut.signingOut,
    openAttendance: actions.openAttendance,
    signOut: signOut.run,
  });
  const items = menuItems({
    user,
    nativeScreens: NATIVE_SCREENS,
    attendance: attendance
      ? { profiles: attendance.profiles, ownerName: attendance.ownerName }
      : null,
  });
  return (
    <>
      <MyAccountView
        user={user}
        project={project}
        items={items}
        signingOut={signOut.signingOut}
        webFailed={webFailed}
        onSelect={select}
        onChangePin={hasPin ? () => setChangingPin(true) : undefined}
        // Only an account that holds a person can ask: with none there is nothing to erase and nothing to say.
        deleteAccount={
          personKey !== null
            ? {
                requestedOn: deleteRequest.requestedOn,
                onOpen: () => setDeleting(true),
              }
            : undefined
        }
        onOpenDiagnostics={actions.openDiagnostics}
        onBack={props.onBack}
      />
      <DeleteAccountSheet
        open={deleting}
        onClose={() => setDeleting(false)}
        controller={deleteRequest}
      />
      <ChangePinSheet
        open={changingPin}
        onClose={() => setChangingPin(false)}
        controller={pin}
      />
    </>
  );
}

/** How «Mi cuenta» looks: who, the project, the menu's rows, the diagnostics (development) and the version. */
export function MyAccountView(props: {
  user: User;
  project: HomeProject | null;
  items: readonly MenuItem[];
  signingOut: boolean;
  /** The browser did not open for a web row. */
  webFailed: boolean;
  onSelect: (item: MenuItem) => void;
  /** «Cambiar mi PIN»: only for the phone's own account. */
  onChangePin?: () => void;
  /** «Eliminar mi cuenta», at the bottom: only for the phone's own account. Once asked, the day replaces the button. */
  deleteAccount?: { requestedOn: string | null; onOpen: () => void };
  onOpenDiagnostics?: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const { user, project, signingOut } = props;
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={MY_RECORD_TEXTS.accountTitle}
        back={
          signingOut
            ? undefined
            : { label: CASA_TEXTS.back, onPress: props.onBack }
        }
      />
      {signingOut ? (
        <StatusBand
          text={SESSION_TEXTS.signingOut}
          tone={BandTone.NEUTRAL}
          actions={[]}
        />
      ) : null}
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {user.name ?? (user.email || null) ? (
          <>
            <Card variant={CardVariant.PLAIN} title={user.name ?? user.email}>
              {user.name && user.email ? (
                <JText
                  role={TextRole.BODY}
                  tone={CARD_TEXT[CardVariant.PLAIN].body}
                >
                  {user.email}
                </JText>
              ) : null}
            </Card>
            <View style={styles.gap} />
          </>
        ) : null}
        {project ? (
          <>
            <Card variant={CardVariant.PLAIN} title={MY_RECORD_TEXTS.project}>
              <JText
                role={TextRole.BODY}
                tone={CARD_TEXT[CardVariant.PLAIN].body}
              >
                {projectLabel(project)}
              </JText>
            </Card>
            <View style={styles.gap} />
          </>
        ) : null}
        <MenuScreen
          items={props.items}
          signingOut={signingOut}
          onSelect={props.onSelect}
        />
        {props.webFailed ? (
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
        {props.onChangePin ? (
          <MenuRow
            icon="lock"
            label={CHANGE_PIN_TEXTS.row}
            role={MenuRowRole.BUTTON}
            disabled={signingOut}
            onPress={props.onChangePin}
          />
        ) : null}
        {props.onOpenDiagnostics ? (
          <MenuRow
            icon="activity"
            label={MY_RECORD_TEXTS.diagnostics}
            role={MenuRowRole.BUTTON}
            disabled={signingOut}
            onPress={props.onOpenDiagnostics}
          />
        ) : null}
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {MY_RECORD_TEXTS.version(NATIVE_APP_VERSION)}
          </JText>
        </View>
        {props.deleteAccount ? (
          <View style={styles.line}>
            {props.deleteAccount.requestedOn !== null ? (
              <JText
                role={TextRole.BODY}
                tone={TextTone.SOFT}
                accessibilityRole="text"
              >
                {DELETE_ACCOUNT_TEXTS.sent(props.deleteAccount.requestedOn)}
              </JText>
            ) : (
              <BigActionButton
                label={DELETE_ACCOUNT_TEXTS.row}
                variant={ButtonVariant.QUIET}
                size={ButtonSize.L}
                disabled={signingOut}
                onPress={props.deleteAccount.onOpen}
              />
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
