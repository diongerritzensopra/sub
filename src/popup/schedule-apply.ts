/**
 * Schedule apply — page-side apply orchestration and status message building.
 *
 * Contains all infrastructure for the apply flow:
 * - Target URL construction and guarded page-side apply
 * - Status message composition for the popup UI
 */

import type {
  ScheduleApplyOutcome,
  StatusLevel,
  StatusSection,
  WeeklySchedule,
} from '../shared/types';
import { expandWeeklyScheduleToMonthEntries } from '../shared/schedule-expansion';
import {
  manageScheduleApplyLifecycleViaUi5,
  applyScheduleInPageViaUi5,
} from './ui5/scripting-gateway';
import type { HighlightContext } from './ui5/main-world/schedule-apply-lifecycle';
import { getScheduleTargetDisplayName } from './schedule-target';

const ROUTE_PROJECT_SEGMENT_PATTERN =
  /([?&])\/(1[0-2]|0?[1-9])\/(20\d{2})(?:\/project\/[^&#?]*)?/i;
export type ScheduleAutofillSummary = ScheduleApplyOutcome;

export function buildTimesheetUrlForProject(
  url: string,
  month: number,
  year: number,
  projectCode: string,
): string {
  const routeValue = `/${month}/${year}/project/${encodeURIComponent(projectCode)}`;
  if (ROUTE_PROJECT_SEGMENT_PATTERN.test(url)) {
    return url.replace(ROUTE_PROJECT_SEGMENT_PATTERN, `$1${routeValue}`);
  }

  if (url.includes('#timesheet-my?')) {
    return `${url}&${routeValue}`;
  }

  if (url.includes('#timesheet-my')) {
    return `${url}?${routeValue}`;
  }

  return `${url}${url.includes('?') ? '&' : '?'}${routeValue}`;
}

export function formatStatusDate(
  isoDate: string,
  locale: string | undefined = navigator.language,
): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== isoDate
  ) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    weekday: 'short',
  }).format(date);
}

function sortedDates(dates: string[], locale?: string): string[] {
  return [...dates]
    .sort((a, b) => a.localeCompare(b))
    .map((date) => formatStatusDate(date, locale));
}

function buildAppliedScheduleSection(schedule: WeeklySchedule): StatusSection {
  return {
    label: 'Toegepast schema:',
    items: [schedule.label],
  };
}

function buildFailedDatesSection(
  failedDates: string[],
  targetDates: string[],
): StatusSection | undefined {
  if (failedDates.length === 0) {
    return undefined;
  }

  const allDatesFailed = failedDates.length === targetDates.length;

  return {
    label: 'Mislukte dagen:',
    text: `${failedDates.length}/${targetDates.length}`,
    items: allDatesFailed ? ['Alle dagen mislukt'] : sortedDates(failedDates),
  };
}

function buildSubmissionSection(
  submissionAttempted: boolean,
  submissionConfirmed: boolean,
): StatusSection {
  const submissionAttemptedCount = Number(submissionAttempted);
  const submissionConfirmedCount = Number(submissionConfirmed);
  const counts = `${submissionConfirmedCount}/${submissionAttemptedCount}`;
  let text: string;
  if (submissionAttemptedCount === 0) {
    text = `${counts} (niets ingediend)`;
  } else if (submissionConfirmedCount === submissionAttemptedCount) {
    text = `${counts} (alles ingediend)`;
  } else {
    text = `${counts} (gedeeltelijk ingediend)`;
  }

  return {
    label: 'Verwerkt door SAP:',
    text,
  };
}

export function buildApplyStatusMessage(
  schedule: WeeklySchedule,
  appliedDates: string[],
  failedDates: string[],
  targetDates: string[],
  submissionAttempted: boolean,
  submissionConfirmed: boolean,
): StatusSection[] {
  const sections: StatusSection[] = [
    buildAppliedScheduleSection(schedule),
    {
      label: 'Bijgewerkte dagen:',
      text: `${appliedDates.length}/${targetDates.length}`,
      items:
        appliedDates.length > 0
          ? sortedDates(appliedDates)
          : ['Geen dagen bijgewerkt.'],
    },
  ];

  const failedDatesSection = buildFailedDatesSection(failedDates, targetDates);
  if (failedDatesSection) {
    sections.push(failedDatesSection);
  }

  sections.push(
    buildSubmissionSection(submissionAttempted, submissionConfirmed),
  );
  return sections;
}

export function getApplyStatusLevel(
  scheduleErrorCount: number,
  failedTargetCount: number,
  submissionAttemptedCount: number,
  submissionConfirmedCount: number,
): StatusLevel {
  if (scheduleErrorCount > 0) return 'error';
  if (
    failedTargetCount > 0 ||
    submissionAttemptedCount === 0 ||
    submissionConfirmedCount < submissionAttemptedCount
  ) {
    return 'warning';
  }
  return 'success';
}

export function buildScheduleApplyStatus(
  schedule: WeeklySchedule,
  month: number,
  year: number,
  outcome: ScheduleApplyOutcome,
): { message: StatusSection[]; level: StatusLevel } {
  const targetDates = expandWeeklyScheduleToMonthEntries(
    schedule,
    month,
    year,
  ).map((entry) => entry.date);
  const message = buildApplyStatusMessage(
    schedule,
    outcome.appliedDates,
    outcome.failedDates,
    targetDates,
    outcome.submissionAttempted,
    outcome.submissionConfirmed,
  );
  if (outcome.error) {
    message.push({
      label: 'Fouten:',
      items: [
        `${getScheduleTargetDisplayName(schedule.target)}: ${outcome.error}`,
      ],
    });
  }
  if (outcome.highlightError) {
    message.push({
      label: 'Markering op pagina:',
      items: [outcome.highlightError],
    });
  }
  const level = getApplyStatusLevel(
    outcome.error ? 1 : 0,
    outcome.failedDates.length > 0 ? 1 : 0,
    Number(outcome.submissionAttempted),
    Number(outcome.submissionConfirmed),
  );
  return {
    message,
    level: outcome.highlightError && level === 'success' ? 'warning' : level,
  };
}

export async function clearScheduleApplyHighlights(
  tabId: number,
): Promise<string | undefined> {
  const result = await manageScheduleApplyLifecycleViaUi5(tabId, {
    operation: 'clear',
  });
  return result.success
    ? undefined
    : (result.error ?? 'Markeringen konden niet worden verwijderd.');
}

export async function beginScheduleApplyHighlights(
  tabId: number,
  expected: HighlightContext,
): Promise<{ token?: string; error?: string; stale?: boolean }> {
  const result = await manageScheduleApplyLifecycleViaUi5(tabId, {
    operation: 'begin',
    expected,
  });
  if (result.stale) return { stale: true };
  if (!result.success || !result.token) {
    return {
      error: result.error ?? 'Markeringen konden niet worden voorbereid.',
    };
  }
  return { token: result.token };
}

export async function applyScheduleInPage(
  tabId: number,
  schedule: WeeklySchedule,
  month: number,
  year: number,
): Promise<ScheduleAutofillSummary> {
  const entries = expandWeeklyScheduleToMonthEntries(schedule, month, year);
  const currentTab = await chrome.tabs.get(tabId);
  if (!currentTab.url) {
    throw new Error('Kan niet navigeren zonder huidige tab-URL.');
  }
  const destinationUrl = buildTimesheetUrlForProject(
    currentTab.url,
    month,
    year,
    schedule.target.targetCode,
  );
  const lifecycle = await beginScheduleApplyHighlights(tabId, {
    month,
    year,
    targetType: schedule.target.targetType,
    targetCode: schedule.target.targetCode,
  });
  if (lifecycle.stale) {
    return {
      totalDaysCount: entries.length,
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
    };
  }
  if (!lifecycle.token) {
    return {
      totalDaysCount: entries.length,
      appliedDates: [],
      failedDates: entries.map((entry) => entry.date),
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'Het schema kon niet veilig worden toegepast.',
      highlightError: lifecycle.error,
    };
  }

  const result = await applyScheduleInPageViaUi5(tabId, {
    token: lifecycle.token,
    destinationUrl,
    entries: entries.map((entry) => ({ date: entry.date, hours: entry.hours })),
    scheduleContext: { schedule, month, year },
  });
  return {
    totalDaysCount: entries.length,
    appliedDates: result.error ? [] : result.appliedDates,
    failedDates: result.error
      ? entries.map((entry) => entry.date)
      : result.failedDates,
    submissionAttempted: result.submissionAttempted,
    submissionConfirmed: result.submissionConfirmed,
    error:
      entries.length === 0
        ? `Geen toepasbare dagen gevonden voor schema ${schedule.label} in periode ${month}/${year}.`
        : result.error,
    ...(result.highlightError ? { highlightError: result.highlightError } : {}),
  };
}
