import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeeklySchedule } from '../shared/types';
import {
  applyScheduleInPage,
  buildApplyStatusMessage,
  buildScheduleApplyStatus,
  clearScheduleApplyHighlights,
  formatStatusDate,
  buildTimesheetUrlForProject,
} from './schedule-apply';

const {
  mockExpandWeeklyScheduleToMonthEntries,
  mockManageHighlightLifecycleViaUi5,
  mockApplyScheduleInPageViaUi5,
} = vi.hoisted(() => ({
  mockExpandWeeklyScheduleToMonthEntries: vi.fn(),
  mockManageHighlightLifecycleViaUi5: vi.fn(),
  mockApplyScheduleInPageViaUi5: vi.fn(),
}));

vi.mock('../shared/schedule-expansion', () => ({
  expandWeeklyScheduleToMonthEntries: mockExpandWeeklyScheduleToMonthEntries,
}));

vi.mock('./ui5/scripting-gateway', () => ({
  manageScheduleApplyLifecycleViaUi5: mockManageHighlightLifecycleViaUi5,
  applyScheduleInPageViaUi5: mockApplyScheduleInPageViaUi5,
}));

const mockChromeTabsGet = vi.fn<(tabId: number) => Promise<chrome.tabs.Tab>>();

const BASE_URL =
  'https://p10mq7ma.launchpad.cfapps.eu10.hana.ondemand.com/site#timesheet-my?sap-ui-app-id-hint=saas_approuter_mytimesheet';

const BASE_SCHEDULE: WeeklySchedule = {
  id: 'schedule-1',
  label: 'Kantooruren',
  target: {
    targetType: 'project',
    targetCode: 'ZMOCK_001.1.1',
    targetLabel: 'Mockproject',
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();

  globalThis.chrome = {
    tabs: {
      get: mockChromeTabsGet,
    },
  } as unknown as typeof chrome;

  mockChromeTabsGet.mockResolvedValue({
    id: 99,
    status: 'complete',
    url: BASE_URL,
  } as chrome.tabs.Tab);
  mockManageHighlightLifecycleViaUi5.mockResolvedValue({ success: true });
});

describe('buildTimesheetUrlForProject', () => {
  it('replaces existing month/year/project route segment in URL', () => {
    const nextUrl = buildTimesheetUrlForProject(
      'https://p10mq7ma.launchpad.cfapps.eu10.hana.ondemand.com/site#timesheet-my?sap-ui-app-id-hint=saas_approuter_mytimesheet&/4/2026/project/OLD',
      5,
      2026,
      'ZMOCK_001.1.1',
    );

    expect(nextUrl).toContain('&/5/2026/project/ZMOCK_001.1.1');
    expect(nextUrl).not.toContain('/4/2026/project/OLD');
  });

  it('appends a route segment when no month/year/project segment exists yet', () => {
    const nextUrl = buildTimesheetUrlForProject(
      'https://p10mq7ma.launchpad.cfapps.eu10.hana.ondemand.com/site#timesheet-my?sap-ui-app-id-hint=saas_approuter_mytimesheet',
      5,
      2026,
      'ZTEST_42',
    );

    expect(nextUrl).toContain('&/5/2026/project/ZTEST_42');
  });

  it('appends route via hash query separator when URL has #timesheet-my without query', () => {
    const nextUrl = buildTimesheetUrlForProject(
      'https://p10mq7ma.launchpad.cfapps.eu10.hana.ondemand.com/site#timesheet-my',
      5,
      2026,
      'ZTEST_42',
    );

    expect(nextUrl).toBe(
      'https://p10mq7ma.launchpad.cfapps.eu10.hana.ondemand.com/site#timesheet-my?/5/2026/project/ZTEST_42',
    );
  });

  it('falls back to ? or & when URL has no #timesheet-my route', () => {
    const withQuery = buildTimesheetUrlForProject(
      'https://example.test/path?foo=1',
      5,
      2026,
      'P1',
    );
    const withoutQuery = buildTimesheetUrlForProject(
      'https://example.test/path',
      5,
      2026,
      'P1',
    );

    expect(withQuery).toBe(
      'https://example.test/path?foo=1&/5/2026/project/P1',
    );
    expect(withoutQuery).toBe('https://example.test/path?/5/2026/project/P1');
  });

  it('URL-encodes project code safely', () => {
    const nextUrl = buildTimesheetUrlForProject(BASE_URL, 5, 2026, 'Z TEST/42');
    expect(nextUrl).toContain('project/Z%20TEST%2F42');
  });
});

describe('formatStatusDate', () => {
  it('formats ISO dates with a weekday and without a year in the requested locale', () => {
    expect(formatStatusDate('2026-10-05', 'en-US')).toBe('Mon, Oct 5');
    expect(formatStatusDate('2026-10-05', 'nl-NL')).toBe('ma 5 okt');
  });

  it('rejects invalid ISO calendar dates', () => {
    expect(() => formatStatusDate('2026-02-30', 'en-US')).toThrow(
      'Invalid ISO date: 2026-02-30',
    );
  });
});

describe('buildApplyStatusMessage', () => {
  it('builds status for one schedule without submit attempt', () => {
    const message = buildApplyStatusMessage(
      BASE_SCHEDULE,
      ['2026-05-01', '2026-05-02'],
      [],
      ['2026-05-01', '2026-05-02', '2026-05-03'],
      false,
      false,
    );

    expect(message).toEqual([
      { label: 'Toegepast schema:', items: ['Kantooruren'] },
      {
        label: 'Bijgewerkte dagen:',
        text: '2/3',
        items: [formatStatusDate('2026-05-01'), formatStatusDate('2026-05-02')],
      },
      {
        label: 'Verwerkt door SAP:',
        text: '0/0 (niets ingediend)',
      },
    ]);
  });

  it('lists applied and failed dates in sorted order without target grouping', () => {
    const message = buildApplyStatusMessage(
      BASE_SCHEDULE,
      ['2026-05-03', '2026-05-01'],
      ['2026-05-05', '2026-05-02', '2026-05-04'],
      ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05'],
      true,
      true,
    );

    expect(message).toEqual([
      { label: 'Toegepast schema:', items: ['Kantooruren'] },
      {
        label: 'Bijgewerkte dagen:',
        text: '2/5',
        items: [formatStatusDate('2026-05-01'), formatStatusDate('2026-05-03')],
      },
      {
        label: 'Mislukte dagen:',
        text: '3/5',
        items: [
          formatStatusDate('2026-05-02'),
          formatStatusDate('2026-05-04'),
          formatStatusDate('2026-05-05'),
        ],
      },
      {
        label: 'Verwerkt door SAP:',
        text: '1/1 (alles ingediend)',
      },
    ]);
  });

  it('lists failed dates directly when only some dates failed', () => {
    const message = buildApplyStatusMessage(
      BASE_SCHEDULE,
      [],
      ['2026-05-01', '2026-05-02', '2026-05-04'],
      ['2026-05-01', '2026-05-02', '2026-05-04', '2026-05-05'],
      false,
      false,
    );

    expect(message[2]).toEqual({
      label: 'Mislukte dagen:',
      text: '3/4',
      items: [
        formatStatusDate('2026-05-01'),
        formatStatusDate('2026-05-02'),
        formatStatusDate('2026-05-04'),
      ],
    });
  });

  it('shows a general message when all dates failed', () => {
    const message = buildApplyStatusMessage(
      BASE_SCHEDULE,
      [],
      ['2026-05-01', '2026-05-02', '2026-05-04'],
      ['2026-05-01', '2026-05-02', '2026-05-04'],
      false,
      false,
    );

    expect(message[2]).toEqual({
      label: 'Mislukte dagen:',
      text: '3/3',
      items: ['Alle dagen mislukt'],
    });
  });

  it('distinguishes attempted but unconfirmed submission', () => {
    const message = buildApplyStatusMessage(
      BASE_SCHEDULE,
      [],
      [],
      [],
      true,
      false,
    );
    expect(message.at(-1)).toEqual({
      label: 'Verwerkt door SAP:',
      text: '0/1 (gedeeltelijk ingediend)',
    });
  });
});

describe('clearScheduleApplyHighlights', () => {
  it('invalidates and clears prior marks and returns failures', async () => {
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: false,
      error: 'Markering niet beschikbaar',
    });

    await expect(clearScheduleApplyHighlights(99)).resolves.toBe(
      'Markering niet beschikbaar',
    );
    expect(mockManageHighlightLifecycleViaUi5).toHaveBeenCalledWith(99, {
      operation: 'clear',
    });
  });
});

describe('applyScheduleInPage', () => {
  it('rejects a tab without a URL before starting lifecycle tracking', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([]);
    mockChromeTabsGet.mockResolvedValueOnce({ id: 99 } as chrome.tabs.Tab);

    await expect(
      applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026),
    ).rejects.toThrow('Kan niet navigeren zonder huidige tab-URL.');
    expect(mockManageHighlightLifecycleViaUi5).not.toHaveBeenCalled();
    expect(mockApplyScheduleInPageViaUi5).not.toHaveBeenCalled();
  });

  it('starts a guarded page apply for the selected target', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([
      { date: '2026-05-01', hours: 8 },
    ]);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: true,
      token: 'token',
    });
    mockApplyScheduleInPageViaUi5.mockResolvedValue({
      appliedDates: ['2026-05-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
    });

    const result = await applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026);
    expect(mockManageHighlightLifecycleViaUi5).toHaveBeenCalledWith(99, {
      operation: 'begin',
      expected: {
        month: 5,
        year: 2026,
        targetType: 'project',
        targetCode: 'ZMOCK_001.1.1',
      },
    });
    expect(mockApplyScheduleInPageViaUi5).toHaveBeenCalledWith(99, {
      token: 'token',
      destinationUrl: expect.stringContaining('/5/2026/project/ZMOCK_001.1.1'),
      entries: [{ date: '2026-05-01', hours: 8 }],
      scheduleContext: { schedule: BASE_SCHEDULE, month: 5, year: 2026 },
    });
    expect(result.appliedDates).toEqual(['2026-05-01']);
    expect(result.submissionConfirmed).toBe(true);
  });

  it('does not navigate or submit if refresh invalidated setup', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([
      { date: '2026-05-01', hours: 8 },
    ]);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: true,
      stale: true,
    });

    const result = await applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026);
    expect(result.submissionAttempted).toBe(false);
    expect(result.highlightError).toBeUndefined();
    expect(mockApplyScheduleInPageViaUi5).not.toHaveBeenCalled();
  });

  it('does not submit without lifecycle tracking', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([
      { date: '2026-05-01', hours: 8 },
    ]);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: false,
      error: 'Levenscyclus niet beschikbaar.',
    });

    const result = await applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026);
    expect(result).toMatchObject({
      submissionAttempted: false,
      error: 'Het schema kon niet veilig worden toegepast.',
      highlightError: 'Levenscyclus niet beschikbaar.',
    });
    expect(mockApplyScheduleInPageViaUi5).not.toHaveBeenCalled();
  });

  it('preserves partial results and reports highlighting errors separately', async () => {
    const entries = [
      { date: '2026-05-01', hours: 8 },
      { date: '2026-05-02', hours: 0 },
    ];
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue(entries);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: true,
      token: 'token',
    });
    mockApplyScheduleInPageViaUi5.mockResolvedValue({
      appliedDates: ['2026-05-01'],
      failedDates: ['2026-05-02'],
      submissionAttempted: true,
      submissionConfirmed: true,
      highlightError: 'Timesheetveld niet gevonden.',
    });

    await expect(
      applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026),
    ).resolves.toEqual({
      totalDaysCount: 2,
      appliedDates: ['2026-05-01'],
      failedDates: ['2026-05-02'],
      submissionAttempted: true,
      submissionConfirmed: true,
      error: undefined,
      highlightError: 'Timesheetveld niet gevonden.',
    });
    expect(mockApplyScheduleInPageViaUi5).toHaveBeenCalledWith(
      99,
      expect.objectContaining({ entries }),
    );
  });

  it('normalizes an apply error to failure for every target date', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([
      { date: '2026-05-01', hours: 8 },
      { date: '2026-05-02', hours: 0 },
    ]);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: true,
      token: 'token',
    });
    mockApplyScheduleInPageViaUi5.mockResolvedValue({
      appliedDates: ['2026-05-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: false,
      error: 'submit failed',
    });

    await expect(
      applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026),
    ).resolves.toEqual({
      totalDaysCount: 2,
      appliedDates: [],
      failedDates: ['2026-05-01', '2026-05-02'],
      submissionAttempted: true,
      submissionConfirmed: false,
      error: 'submit failed',
    });
  });

  it('reports an empty period after the guarded page apply', async () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([]);
    mockManageHighlightLifecycleViaUi5.mockResolvedValue({
      success: true,
      token: 'token',
    });
    mockApplyScheduleInPageViaUi5.mockResolvedValue({
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
    });

    await expect(
      applyScheduleInPage(99, BASE_SCHEDULE, 5, 2026),
    ).resolves.toEqual({
      totalDaysCount: 0,
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
      error:
        'Geen toepasbare dagen gevonden voor schema Kantooruren in periode 5/2026.',
    });
    expect(mockApplyScheduleInPageViaUi5).toHaveBeenCalledWith(
      99,
      expect.objectContaining({ token: 'token', entries: [] }),
    );
  });

  it('builds the same persisted status with a separate highlighting warning', () => {
    mockExpandWeeklyScheduleToMonthEntries.mockReturnValue([
      { date: '2026-05-01', hours: 8 },
    ]);
    const status = buildScheduleApplyStatus(BASE_SCHEDULE, 5, 2026, {
      totalDaysCount: 1,
      appliedDates: ['2026-05-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
      highlightError: 'Markering mislukt',
    });
    expect(status.level).toBe('warning');
    expect(status.message).toContainEqual({
      label: 'Markering op pagina:',
      items: ['Markering mislukt'],
    });
  });
});
