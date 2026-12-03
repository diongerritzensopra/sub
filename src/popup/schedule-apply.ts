/**
 * Schedule apply — navigation, autofill orchestration, and status message building.
 *
 * Contains all infrastructure for the apply flow:
 * - Tab URL-based project navigation
 * - Per-schedule autofill execution via ui5-scripting
 * - Status message composition for the popup UI
 */

import type { StatusSection, WeeklySchedule } from '../shared/types';
import { getSAPBusyStateForTab } from '../shared/busy-state';
import { expandWeeklyScheduleToMonthEntries } from '../shared/schedule-expansion';
import type { Ui5AutofillResult } from './ui5-main-world';
import {
  autofillEntriesViaUi5,
  highlightTimesheetResultsViaUi5,
} from './ui5-scripting';

const ROUTE_PROJECT_SEGMENT_PATTERN =
  /([?&])\/(1[0-2]|0?[1-9])\/(20\d{2})(?:\/project\/[^&#?]*)?/i;
const PROJECT_NAVIGATION_TIMEOUT_MS = 10_000;
const PROJECT_NAVIGATION_POLL_INTERVAL_MS = 200;

export type ScheduleAutofillSummary = {
  totalDaysCount: number;
  appliedDates: string[];
  failedDates: string[];
  submissionAttempted: boolean;
  submissionConfirmed: boolean;
  error?: string;
  highlightError?: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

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

async function waitForTabReady(tabId: number): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < PROJECT_NAVIGATION_TIMEOUT_MS) {
    const tab = await chrome.tabs.get(tabId);
    const busy = await getSAPBusyStateForTab(tabId);
    if (tab.status === 'complete' && !busy) {
      return;
    }

    await sleep(PROJECT_NAVIGATION_POLL_INTERVAL_MS);
  }

  throw new Error('Navigatie naar projectpagina duurde te lang.');
}

export async function navigateToProject(
  tabId: number,
  month: number,
  year: number,
  projectCode: string,
): Promise<void> {
  const currentTab = await chrome.tabs.get(tabId);
  const tabUrl = currentTab.url;
  if (!tabUrl) {
    throw new Error('Kan niet navigeren zonder huidige tab-URL.');
  }

  const targetUrl = buildTimesheetUrlForProject(
    tabUrl,
    month,
    year,
    projectCode,
  );
  if (targetUrl === tabUrl) {
    return;
  }

  await chrome.tabs.update(tabId, { url: targetUrl });
  await waitForTabReady(tabId);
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

async function updateTimesheetApplyHighlights(
  tabId: number,
  appliedDates: string[],
  failedDates: string[],
): Promise<string | undefined> {
  try {
    const result = await highlightTimesheetResultsViaUi5(tabId, {
      appliedDates,
      failedDates,
    });
    return result.success
      ? undefined
      : (result.error ??
          'Markeringen op de timesheet konden niet worden toegepast.');
  } catch (error) {
    return error instanceof Error
      ? error.message
      : 'Markeringen op de timesheet konden niet worden toegepast.';
  }
}

export async function clearScheduleApplyHighlights(
  tabId: number,
): Promise<string | undefined> {
  return updateTimesheetApplyHighlights(tabId, [], []);
}

export async function autofillScheduleEntries(
  tabId: number,
  schedule: WeeklySchedule,
  month: number,
  year: number,
): Promise<ScheduleAutofillSummary> {
  const entries = expandWeeklyScheduleToMonthEntries(schedule, month, year);
  const totalDaysCount = entries.length;
  if (totalDaysCount === 0) {
    const highlightError = await clearScheduleApplyHighlights(tabId);
    return {
      totalDaysCount,
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: `Geen toepasbare dagen gevonden voor schema ${schedule.label} in periode ${month}/${year}.`,
      ...(highlightError ? { highlightError } : {}),
    };
  }

  let result: Ui5AutofillResult;
  try {
    result = await autofillEntriesViaUi5(
      tabId,
      entries.map((entry) => ({ date: entry.date, hours: entry.hours })),
    );
  } catch (error) {
    result = {
      appliedDates: [],
      failedDates: entries.map((entry) => entry.date),
      submissionAttempted: false,
      submissionConfirmed: false,
      error:
        error instanceof Error
          ? error.message
          : 'UI5 autofill kon niet worden uitgevoerd.',
    };
  }

  const appliedDates = result.error ? [] : result.appliedDates;
  const failedDates = result.error
    ? entries.map((entry) => entry.date)
    : result.failedDates;
  const highlightError = await updateTimesheetApplyHighlights(
    tabId,
    appliedDates,
    failedDates,
  );

  return {
    totalDaysCount,
    appliedDates,
    failedDates,
    submissionAttempted: result.submissionAttempted,
    submissionConfirmed: result.submissionConfirmed,
    error: result.error,
    ...(highlightError ? { highlightError } : {}),
  };
}
