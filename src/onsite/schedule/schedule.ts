/**
 * «Cómo va la obra», pure: the obra against its schedule in words, for the card on the home and for its screen. The
 * words come first and the number is small; a milestone with no plan to compare is never said to be behind; the
 * date of the data is always said, plainly when it is old; and what is not known (no answer yet, nothing for this
 * obra) is not made up. The words describe the obra, never the person.
 */
import { APP_TIME_ZONE } from '~/config/app';
import {
  isCalendarDay,
  SCHEDULE_STALE_AFTER_DAYS,
} from '~/features/schedule/progress';
import { MilestoneStatus } from '~/features/schedule/types';
import type {
  MilestoneProgress,
  ProjectSchedule,
  ScheduleActivity,
  ScheduleSupply,
} from '~/features/schedule/types';
import { dayAndMonth } from '~/utils/date';
import { bogotaDay } from '../version';
import type { ScheduleCopy } from './schedule-store';
import { SCHEDULE_TEXTS } from './texts';

/** The card shows at most this many lines. */
export const CARD_MAX_LINES = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const PERCENT_FULL = 100;

export enum ScheduleCardState {
  /** Nothing at all on the home: no obra, or nothing known and nothing to say. */
  HIDDEN = 'hidden',
  /** The first answer has not come: the card is there, quiet. */
  LOADING = 'loading',
  /** The obra has no schedule yet. */
  EMPTY = 'empty',
  SHOWN = 'shown',
}

export interface ScheduleCardView {
  state: ScheduleCardState;
  /** The words of the card, at most three; the first one is the obra's most behind. */
  lines: string[];
  /** Whose date the data is: «Datos de ayer». Null when there are no data to date. */
  dateLine: string | null;
}

export interface ScheduleInput {
  /** The person has an obra and the schedule is asked for it. */
  enabled: boolean;
  /** The server's last answer for this obra, or its copy on the phone; null when there is none. */
  copy: ScheduleCopy | null;
  /** The ask for this session has ended, with an answer or without one. */
  settled: boolean;
  /** The Bogotá day on this phone now. */
  today: string;
  /** The home is the storekeeper's: the next supply with a date takes the place of the activity line. */
  showSupplies?: boolean;
}

const STATUS_WORDS: Record<MilestoneStatus, string> = {
  [MilestoneStatus.AHEAD]: SCHEDULE_TEXTS.ahead,
  [MilestoneStatus.ON_TRACK]: SCHEDULE_TEXTS.onTrack,
  [MilestoneStatus.BEHIND]: SCHEDULE_TEXTS.behind,
  [MilestoneStatus.NO_PLAN]: SCHEDULE_TEXTS.noPlan,
};

/** How a milestone stands, in words. */
export function statusWord(status: MilestoneStatus): string {
  return STATUS_WORDS[status];
}

/** `61 %`, whole. */
export function percentText(value: number): string {
  return `${Math.round(value)} %`;
}

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** «Datos de hoy», «Datos de ayer», «Datos del 30 de noviembre»; once stale, «Sin actualizar desde el 28 de noviembre». */
export function dataDateLine(syncedAt: string, today: string): string {
  const age = daysBetween(bogotaDay(new Date(syncedAt)), today);
  if (age <= 0) return SCHEDULE_TEXTS.today;
  if (age === 1) return SCHEDULE_TEXTS.yesterday;
  const day = dayAndMonth(syncedAt, APP_TIME_ZONE);
  return age > SCHEDULE_STALE_AFTER_DAYS
    ? SCHEDULE_TEXTS.staleSince(day)
    : SCHEDULE_TEXTS.on(day);
}

/** The schedule and the day it was read, when it has something to say: a read date and a progress, a milestone, an activity or a supply. */
function dataOf(
  copy: ScheduleCopy,
): { schedule: ProjectSchedule; syncedAt: string } | null {
  const { schedule } = copy;
  if (schedule.syncedAt === null) return null;
  if (
    schedule.progress === null &&
    schedule.milestones.length === 0 &&
    schedule.activities.length === 0 &&
    schedule.supplies.length === 0
  ) {
    return null;
  }
  return { schedule, syncedAt: schedule.syncedAt };
}

/**
 * How a milestone stands: Solarverso saying it is delayed makes it «va atrás» whatever the numbers; otherwise only the
 * delta rule (the server's status) can.
 */
export function effectiveStatus(milestone: MilestoneProgress): MilestoneStatus {
  return milestone.delayed ? MilestoneStatus.BEHIND : milestone.status;
}

/** The milestones that can be compared against a plan, in the server's order (most behind first). */
function comparable(
  milestones: readonly MilestoneProgress[],
): MilestoneProgress[] {
  return milestones.filter(
    milestone => effectiveStatus(milestone) !== MilestoneStatus.NO_PLAN,
  );
}

/** From 1 to 99 %: begun and not finished. */
const MOVING_FROM = 1;
const MOVING_UNTIL = 99;

/** The activity that is moving: the first, in the order of the breakdown, between 1 and 99 %. */
function movingLine(activities: readonly ScheduleActivity[]): string | null {
  const moving = activities.find(
    activity =>
      activity.progress >= MOVING_FROM && activity.progress <= MOVING_UNTIL,
  );
  return moving
    ? SCHEDULE_TEXTS.moving(moving.name, percentText(moving.progress))
    : null;
}

/** `2026-12-04` as «4 de diciembre», the day itself whatever the phone's zone; null for a day that does not exist. */
function dayText(day: string): string | null {
  return isCalendarDay(day)
    ? dayAndMonth(`${day}T12:00:00-05:00`, APP_TIME_ZONE)
    : null;
}

/** The date after «llegada» in the text: «llegada al proyecto 2026-12-04». Accents and case do not matter. */
const ARRIVAL_DAY = /llegada[^0-9]*(\d{4}-\d{2}-\d{2})/;

/**
 * The day a supply arrives: only the date that follows «llegada» counts (a dispatch or order date is not an arrival),
 * and only if it is a real day. Null when the text gives none.
 */
export function arrivalDayOf(text: string): string | null {
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const day = ARRIVAL_DAY.exec(plain)?.[1];
  return day !== undefined && isCalendarDay(day) ? day : null;
}

/** The nearest arrival from today on: «Llega: Paneles, 4 de diciembre». A supply with no date, or one past, is not it. */
function nextSupplyLine(
  supplies: readonly ScheduleSupply[],
  today: string,
): string | null {
  const dated = supplies
    .flatMap(supply => {
      const day = arrivalDayOf(supply.text);
      return day !== null && day >= today ? [{ name: supply.name, day }] : [];
    })
    .sort((a, b) => a.day.localeCompare(b.day));
  const next = dated[0];
  return next
    ? SCHEDULE_TEXTS.arrives(next.name, dayText(next.day) ?? next.day)
    : null;
}

const card = (
  state: ScheduleCardState,
  lines: string[] = [],
  dateLine: string | null = null,
): ScheduleCardView => ({ state, lines, dateLine });

export function scheduleCardOf(input: ScheduleInput): ScheduleCardView {
  if (!input.enabled) return card(ScheduleCardState.HIDDEN);
  const { copy } = input;
  // Nothing known and the ask is over (no signal on a first start): not «there is no schedule», so not there.
  if (copy === null) {
    return input.settled
      ? card(ScheduleCardState.HIDDEN)
      : card(ScheduleCardState.LOADING);
  }
  const data = dataOf(copy);
  if (data === null) return card(ScheduleCardState.EMPTY);
  const { schedule, syncedAt } = data;
  // The second line: the next supply on the storekeeper's home, when there is one; otherwise the activity moving.
  const second =
    (input.showSupplies
      ? nextSupplyLine(schedule.supplies, input.today)
      : null) ?? movingLine(schedule.activities);
  const lines = comparable(schedule.milestones)
    .slice(0, CARD_MAX_LINES - (second === null ? 0 : 1))
    .map(milestone =>
      SCHEDULE_TEXTS.milestoneLine(
        milestone.name,
        statusWord(effectiveStatus(milestone)),
      ),
    );
  if (second !== null) lines.push(second);
  if (lines.length === 0 && schedule.progress !== null) {
    lines.push(SCHEDULE_TEXTS.overall(percentText(schedule.progress)));
  }
  if (lines.length === 0) return card(ScheduleCardState.EMPTY);
  return card(
    ScheduleCardState.SHOWN,
    lines,
    dataDateLine(syncedAt, input.today),
  );
}

export interface MilestoneRow {
  name: string;
  status: MilestoneStatus;
  statusWord: string;
  /** Done and expected, 0 to 100 for the bar; null when Solarverso gave none. */
  done: number | null;
  expected: number | null;
  doneText: string | null;
  expectedText: string | null;
  /** «Fin planeado: 10 de diciembre» and «Fin proyectado: 5 de enero», the ones Solarverso gave. */
  dateLines: string[];
}

export enum ActivityState {
  DONE = 'done',
  MOVING = 'moving',
  NOT_STARTED = 'not_started',
}

export interface ActivityRow {
  name: string;
  state: ActivityState;
  /** 0 to 100, for the bar. */
  progress: number;
  /** `39 %`, or «Listo» for a done one. */
  label: string;
}

export interface ScheduleScreenView {
  state: ScheduleCardState;
  /** `Avance de la obra: 61 %`, small, under the words. */
  overall: string | null;
  /** `Operación estimada: 4 de marzo`, when Solarverso gave it. */
  operationLine: string | null;
  dateLine: string | null;
  /** Said when what is shown is the copy on the phone and not this session's answer. */
  savedLine: string | null;
  rows: MilestoneRow[];
  /** Every activity of the construction, in the order of its breakdown. */
  activities: ActivityRow[];
  /** The supplies as Solarverso says them, by name. */
  supplies: ScheduleSupply[];
  /** What to say when there is nothing to list. */
  emptyLine: string | null;
}

function clamp(value: number): number {
  return Math.min(PERCENT_FULL, Math.max(0, value));
}

/** The line of a date Solarverso gave, if it is a real day; otherwise nothing. */
function endLine(day: string | null, say: (day: string) => string): string[] {
  const text = day === null ? null : dayText(day);
  return text === null ? [] : [say(text)];
}

function rowOf(milestone: MilestoneProgress): MilestoneRow {
  const status = effectiveStatus(milestone);
  return {
    name: milestone.name,
    status,
    statusWord: statusWord(status),
    done: milestone.progress === null ? null : clamp(milestone.progress),
    expected: milestone.expected === null ? null : clamp(milestone.expected),
    doneText:
      milestone.progress === null
        ? null
        : SCHEDULE_TEXTS.done(percentText(milestone.progress)),
    expectedText:
      milestone.expected === null
        ? null
        : SCHEDULE_TEXTS.expected(percentText(milestone.expected)),
    dateLines: [
      ...endLine(milestone.plannedEnd, SCHEDULE_TEXTS.plannedEnd),
      ...endLine(milestone.projectedEnd, SCHEDULE_TEXTS.projectedEnd),
    ],
  };
}

function activityRowOf(activity: ScheduleActivity): ActivityRow {
  const progress = clamp(activity.progress);
  if (progress >= PERCENT_FULL) {
    return {
      name: activity.name,
      state: ActivityState.DONE,
      progress,
      label: SCHEDULE_TEXTS.activityDone,
    };
  }
  return {
    name: activity.name,
    state:
      progress < MOVING_FROM ? ActivityState.NOT_STARTED : ActivityState.MOVING,
    progress,
    label: percentText(progress),
  };
}

/** What the screen lists: every milestone, the activities of the construction and the supplies, as the server gave them. */
export function scheduleScreenOf(
  input: ScheduleInput & { fresh: boolean },
): ScheduleScreenView {
  const nothing: ScheduleScreenView = {
    state: ScheduleCardState.HIDDEN,
    overall: null,
    operationLine: null,
    dateLine: null,
    savedLine: null,
    rows: [],
    activities: [],
    supplies: [],
    emptyLine: null,
  };
  const { copy } = input;
  if (!input.enabled) return nothing;
  if (copy === null) {
    return {
      ...nothing,
      state: input.settled
        ? ScheduleCardState.HIDDEN
        : ScheduleCardState.LOADING,
    };
  }
  const data = dataOf(copy);
  if (data === null) {
    return {
      ...nothing,
      state: ScheduleCardState.EMPTY,
      emptyLine: SCHEDULE_TEXTS.empty,
    };
  }
  const { schedule, syncedAt } = data;
  return {
    state: ScheduleCardState.SHOWN,
    overall:
      schedule.progress === null
        ? null
        : SCHEDULE_TEXTS.overall(percentText(schedule.progress)),
    operationLine:
      endLine(schedule.plannedOperationDate, SCHEDULE_TEXTS.operation)[0] ??
      null,
    dateLine: dataDateLine(syncedAt, input.today),
    savedLine: input.fresh ? null : SCHEDULE_TEXTS.savedOnPhone,
    rows: schedule.milestones.map(rowOf),
    activities: schedule.activities.map(activityRowOf),
    supplies: schedule.supplies,
    emptyLine: null,
  };
}
