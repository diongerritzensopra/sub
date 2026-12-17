import { describe, expect, it } from 'vitest';
import {
  isScheduleApplyCompletion,
  isScheduleApplyRequest,
} from './apply-messages';
import type {
  ScheduleApplyCompletion,
  ScheduleApplyRequest,
  WeeklySchedule,
} from './types';

const schedule: WeeklySchedule = {
  id: 'schedule-1',
  label: 'Kantooruren',
  target: {
    targetType: 'project',
    targetCode: 'P1',
    targetLabel: 'Project',
  },
  hoursPerWeekday: {
    monday: 8,
    tuesday: 8,
    wednesday: 8,
    thursday: 8,
    friday: 8,
    saturday: 0,
    sunday: 0,
  },
};

const request: ScheduleApplyRequest = {
  tabId: 1,
  schedule,
  month: 5,
  year: 2026,
};

const completion: ScheduleApplyCompletion = {
  schedule,
  month: 5,
  year: 2026,
  outcome: {
    totalDaysCount: 2,
    appliedDates: ['2026-05-04'],
    failedDates: ['2026-05-05'],
    submissionAttempted: true,
    submissionConfirmed: false,
  },
};

describe.each([
  ['request', isScheduleApplyRequest, request],
  ['completion', isScheduleApplyCompletion, completion],
])('%s schedule and period validation', (_name, validate, valid) => {
  it('accepts project and general-hours targets', () => {
    expect(validate(valid)).toBe(true);
    expect(
      validate({
        ...valid,
        schedule: {
          ...schedule,
          target: { ...schedule.target, targetType: 'general-hours' },
        },
      }),
    ).toBe(true);
  });

  it.each([
    ['null', null],
    ['string', 'request'],
    ['missing schedule', { ...valid, schedule: undefined }],
    ['null schedule', { ...valid, schedule: null }],
    ['missing target', { ...valid, schedule: { ...schedule, target: null } }],
    [
      'missing hours',
      { ...valid, schedule: { ...schedule, hoursPerWeekday: null } },
    ],
    ['non-string id', { ...valid, schedule: { ...schedule, id: 1 } }],
    ['non-string label', { ...valid, schedule: { ...schedule, label: null } }],
    [
      'invalid target type',
      {
        ...valid,
        schedule: {
          ...schedule,
          target: { ...schedule.target, targetType: 'unknown' },
        },
      },
    ],
    [
      'non-string target code',
      {
        ...valid,
        schedule: {
          ...schedule,
          target: { ...schedule.target, targetCode: 1 },
        },
      },
    ],
    [
      'non-string target label',
      {
        ...valid,
        schedule: {
          ...schedule,
          target: { ...schedule.target, targetLabel: null },
        },
      },
    ],
    ...(
      [
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
        'sunday',
      ] as const
    ).map<[string, unknown]>((day) => [
      `missing ${day} hours`,
      {
        ...valid,
        schedule: {
          ...schedule,
          hoursPerWeekday: { ...schedule.hoursPerWeekday, [day]: undefined },
        },
      },
    ]),
    ...[NaN, Infinity, -Infinity, '8'].map<[string, unknown]>((hours) => [
      `invalid hours ${String(hours)}`,
      {
        ...valid,
        schedule: {
          ...schedule,
          hoursPerWeekday: { ...schedule.hoursPerWeekday, monday: hours },
        },
      },
    ]),
  ])('rejects %s', (_description, value) => {
    expect(validate(value)).toBe(false);
  });

  it.each([
    ['month', '5'],
    ['month', 0],
    ['month', 13],
    ['month', 1.5],
    ['month', NaN],
    ['year', '2026'],
    ['year', 1969],
    ['year', 10000],
    ['year', 2026.5],
    ['year', Infinity],
  ])('rejects invalid %s: %s', (field, value) => {
    expect(validate({ ...valid, [field]: value })).toBe(false);
  });

  it.each([
    [1, 1970],
    [12, 9999],
  ])(
    'accepts month %i and year %i at the allowed boundaries',
    (month, year) => {
      expect(validate({ ...valid, month, year })).toBe(true);
    },
  );
});

describe('isScheduleApplyRequest', () => {
  it.each([undefined, null, '1', 0, -1, 1.5, NaN, Infinity])(
    'rejects invalid tab id %s',
    (tabId) => {
      expect(isScheduleApplyRequest({ ...request, tabId })).toBe(false);
    },
  );

  it('rejects a missing tab id', () => {
    const { tabId: _tabId, ...withoutTabId } = request;
    expect(isScheduleApplyRequest(withoutTabId)).toBe(false);
  });
});

describe('isScheduleApplyCompletion', () => {
  it('accepts empty results and optional error messages', () => {
    expect(
      isScheduleApplyCompletion({
        ...completion,
        outcome: {
          totalDaysCount: 0,
          appliedDates: [],
          failedDates: [],
          submissionAttempted: false,
          submissionConfirmed: false,
          error: 'SAP error',
          highlightError: 'Highlight error',
        },
      }),
    ).toBe(true);
  });

  it('accepts the maximum count and array lengths', () => {
    const dates = Array.from(
      { length: 31 },
      (_, index) => `2026-05-${String(index + 1).padStart(2, '0')}`,
    );
    expect(
      isScheduleApplyCompletion({
        ...completion,
        outcome: {
          ...completion.outcome,
          totalDaysCount: 31,
          appliedDates: dates,
          failedDates: dates,
        },
      }),
    ).toBe(true);
  });

  it.each([undefined, null, 'result', 1])(
    'rejects a missing or non-object outcome: %s',
    (outcome) => {
      expect(isScheduleApplyCompletion({ ...completion, outcome })).toBe(false);
    },
  );

  it.each([undefined, null, '2', -1, 1.5, 32, NaN, Infinity])(
    'rejects an invalid totalDaysCount: %s',
    (totalDaysCount) => {
      expect(
        isScheduleApplyCompletion({
          ...completion,
          outcome: { ...completion.outcome, totalDaysCount },
        }),
      ).toBe(false);
    },
  );

  it.each(['appliedDates', 'failedDates'])(
    'rejects invalid %s arrays',
    (field) => {
      const invalid = [
        undefined,
        null,
        '2026-05-04',
        Array(32).fill('2026-05-04'),
        ['2026-5-04'],
        ['2026-05-04T00:00:00Z'],
        [123],
      ];
      for (const dates of invalid) {
        expect(
          isScheduleApplyCompletion({
            ...completion,
            outcome: { ...completion.outcome, [field]: dates },
          }),
        ).toBe(false);
      }
    },
  );

  it.each([
    ['submissionAttempted', undefined],
    ['submissionAttempted', 1],
    ['submissionConfirmed', undefined],
    ['submissionConfirmed', 'false'],
    ['error', null],
    ['error', 123],
    ['highlightError', null],
    ['highlightError', false],
  ])('rejects an invalid %s: %s', (field, value) => {
    expect(
      isScheduleApplyCompletion({
        ...completion,
        outcome: { ...completion.outcome, [field]: value },
      }),
    ).toBe(false);
  });
});
