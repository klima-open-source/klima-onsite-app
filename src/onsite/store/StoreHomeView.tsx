/**
 * How the storekeeper's home looks (H5 of the approved prototype, in the
 * attendance's light look: avatar, logo and role; the place pill; the soft
 * cards), with only
 * what has a real source today: «REPORTE DE AUDIO», the store's report by
 * voice one tap away, as the one filled action, with a capture the phone could
 * not keep right under it («Reintentar», «Descartar»); after ENVIAR, how that
 * report stands and what the review heard; then «Jornada», «Avisos» and «Mi
 * registro».
 *
 * Layout for what comes next (no placeholder is drawn before it exists):
 * ENTRA / SALE material (TV.5) go above the report as a row of two, and
 * LLEGARON VISITANTES (TV.1/TV.4) as a full-width row under them; the report
 * then steps back to an outlined button, so there is still one filled thing,
 * and «Hoy en el almacén» (the material log) sits between the actions and the
 * cards. Until then nothing here counts movements or visitors.
 *
 * Only what it is given: `StoreHome` wires the outbox, the report and the
 * person. Nothing here is sample data.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { savedLine } from '~/features/reports/report-screen';
import type { User } from '~/types/user';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JORNADA_COLORS, JORNADA_SPACE, SCREEN_GUTTER } from '../../ui/tokens';
import { projectLabel } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import { HomeCards } from '../home/HomeCards';
import { HomeTop } from '../home/HomeTop';
import type { HomeProject } from '../home/my-project';
import {
  PendingCards,
  ReportBands,
  SentCards,
} from '../home/ReportPanel';
import type { ReportView } from '../home/use-report';
import type { MonthOnTime } from '~/features/ranking/types';
import type { MyBlocker } from '~/features/reports/types';
import type { Jornada } from '../../day/month-overtime';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import type { InventoryView } from '../inventory/InventoryCard';
import type { PhotoDayView } from '../photo-day/PhotoDayCard';
import { STORE_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
});

/**
 * The line under «REPORTE DE AUDIO»: what the last thing done ended in (a
 * «Descartar» that could not, a capture already kept), what the report on the
 * phone already holds, or what the report is for. A capture the phone could
 * not keep says so in its own card, right under it.
 */
function reportLine(report: ReportView): string {
  return (
    report.problem ??
    (savedLine(report.inProgress?.media ?? []) || STORE_TEXTS.reportHint)
  );
}

interface StoreHomeViewProps {
  /** Whose home it is: the avatar's letters and the role under the logo. */
  user: User;
  project: HomeProject;
  attendance: AttendanceSummary | null;
  /** The hours of this phone's marks, for the Jornada and «Mi registro» cards. */
  jornada: Jornada | null;
  /** The person's own count of reports on time this month, for «Mi registro»'s card; null without one. */
  onTime: MonthOnTime | null;
  snapshot: OutboxSnapshot;
  /** The requests resolved since the person last opened «Avisos», for its card. */
  resolved: readonly MyBlocker[];
  report: ReportView;
  /** Signing out: «Cerrando sesión…», and nothing on the home takes a tap. */
  signingOut: boolean;
  /** A band of the room around it (a newer version), under the header. */
  notice?: React.ReactNode;
  /** «Inventario», after the cards and before «Foto del día»; null or absent where the spoken inventory is not there. */
  inventory?: InventoryView | null;
  /** «Foto del día», the last card; null or absent where the person is not asked for it. */
  photoDay?: PhotoDayView | null;
  onOpenReport: () => void;
  onSendNow: () => void;
  onOpenJornada: () => void;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
}

export function StoreHomeView(props: StoreHomeViewProps): React.JSX.Element {
  const { project, report, signingOut } = props;
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <HomeTop
        user={props.user}
        project={project}
        caption={STORE_TEXTS.reportTitle}
      />
      <ReportBands
        snapshot={props.snapshot}
        signingOut={signingOut}
        recording={false}
        notice={props.notice}
        onOpenAvisos={props.onOpenAvisos}
        onSendNow={props.onSendNow}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {report.sent?.state && !report.inProgress ? (
          <SentCards
            sent={report.sent}
            state={report.sent.state}
            project={projectLabel(project)}
          />
        ) : null}
        <BigActionButton
          label={STORE_TEXTS.reportAction}
          sublabel={reportLine(report)}
          icon="mic"
          variant={ButtonVariant.FILLED}
          size={ButtonSize.DOOR}
          soft
          disabled={signingOut}
          onPress={props.onOpenReport}
        />
        {report.pendings.length > 0 ? (
          <>
            <View style={styles.gap} />
            <PendingCards report={report} signingOut={signingOut} />
          </>
        ) : null}
        <HomeCards
          attendance={props.attendance}
          jornada={props.jornada}
          onTime={props.onTime}
          snapshot={props.snapshot}
          resolved={props.resolved}
          disabled={signingOut}
          inventory={props.inventory}
          photoDay={props.photoDay}
          onOpenJornada={props.onOpenJornada}
          onOpenAvisos={props.onOpenAvisos}
          onOpenRecord={props.onOpenRecord}
        />
      </ScrollView>
    </View>
  );
}
