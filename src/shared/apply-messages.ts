import type {
  ScheduleApplyCompletion,
  ScheduleApplyRequest,
  WeeklySchedule,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSchedule(value: unknown): value is WeeklySchedule {
  if (
    !isRecord(value) ||
    !isRecord(value.target) ||
    !isRecord(value.hoursPerWeekday)
  ) {
    return false;
  }
  const target = value.target;
  const hours = value.hoursPerWeekday;
  return (
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    (target.targetType === 'project' ||
      target.targetType === 'general-hours') &&
    typeof target.targetCode === 'string' &&
    typeof target.targetLabel === 'string' &&
    [
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
      'sunday',
    ].every(
      (day) => typeof hours[day] === 'number' && Number.isFinite(hours[day]),
    )
  );
}

function hasScheduleAndPeriod(value: unknown): value is {
  schedule: WeeklySchedule;
  month: number;
  year: number;
} {
  return (
    isRecord(value) &&
    isSchedule(value.schedule) &&
    typeof value.month === 'number' &&
    Number.isInteger(value.month) &&
    value.month >= 1 &&
    value.month <= 12 &&
    typeof value.year === 'number' &&
    Number.isInteger(value.year) &&
    value.year >= 1970 &&
    value.year <= 9999
  );
}

export function isScheduleApplyRequest(
  value: unknown,
): value is ScheduleApplyRequest {
  return (
    hasScheduleAndPeriod(value) &&
    'tabId' in value &&
    typeof value.tabId === 'number' &&
    Number.isInteger(value.tabId) &&
    value.tabId > 0
  );
}

export function isScheduleApplyCompletion(
  value: unknown,
): value is ScheduleApplyCompletion {
  if (
    !hasScheduleAndPeriod(value) ||
    !('outcome' in value) ||
    !isRecord(value.outcome)
  ) {
    return false;
  }
  const outcome = value.outcome;
  const isDates = (dates: unknown): dates is string[] =>
    Array.isArray(dates) &&
    dates.length <= 31 &&
    dates.every(
      (date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date),
    );
  return (
    typeof outcome.totalDaysCount === 'number' &&
    Number.isInteger(outcome.totalDaysCount) &&
    outcome.totalDaysCount >= 0 &&
    outcome.totalDaysCount <= 31 &&
    isDates(outcome.appliedDates) &&
    isDates(outcome.failedDates) &&
    typeof outcome.submissionAttempted === 'boolean' &&
    typeof outcome.submissionConfirmed === 'boolean' &&
    (outcome.error === undefined || typeof outcome.error === 'string') &&
    (outcome.highlightError === undefined ||
      typeof outcome.highlightError === 'string')
  );
}
