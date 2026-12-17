import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeeklySchedule } from '../../../shared/types';
import type { Ui5AutofillArgs, Ui5AutofillResult } from './register-autofill';
import type { HighlightLifecycleState } from './schedule-apply-lifecycle';
import {
  ui5MainWorldApplySchedule,
  type Ui5PageApplyArgs,
} from './schedule-apply';

type ApplyWindow = Window & {
  __subHighlightLifecycle__?: HighlightLifecycleState;
  __subScheduleAutofill__?: (
    args: Ui5AutofillArgs,
  ) => Promise<Ui5AutofillResult>;
};

const page = window as ApplyWindow;
const schedule: WeeklySchedule = {
  id: 'schedule',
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
const entries = [
  { date: '2026-05-04', hours: 8 },
  { date: '2026-05-05', hours: 0 },
];
const success: Ui5AutofillResult = {
  appliedDates: ['2026-05-04'],
  failedDates: ['2026-05-05'],
  submissionAttempted: true,
  submissionConfirmed: true,
};

let state: HighlightLifecycleState;
let autofill: ReturnType<
  typeof vi.fn<(args: Ui5AutofillArgs) => Promise<Ui5AutofillResult>>
>;
let indicator: HTMLElement;
let postMessage: ReturnType<typeof vi.spyOn>;

function args(): Ui5PageApplyArgs {
  return {
    token: 'token',
    destinationUrl: window.location.href,
    entries,
    scheduleContext: { schedule, month: 5, year: 2026 },
  };
}

function expectedFailure(error: string): Ui5AutofillResult {
  return {
    appliedDates: [],
    failedDates: entries.map((entry) => entry.date),
    submissionAttempted: false,
    submissionConfirmed: false,
    error,
  };
}

beforeEach(() => {
  history.replaceState(null, '', '/site?app=1#timesheet-my?/5/2026/project/P1');
  document.body.innerHTML = '';
  const frame = document.createElement('iframe');
  frame.setAttribute('data-sap-ushell-active', 'true');
  document.body.append(frame);
  frame.contentDocument!.body.innerHTML =
    '<div id="sapUiBusyIndicator" style="display:none"></div>';
  indicator = frame.contentDocument!.querySelector('#sapUiBusyIndicator')!;
  state = {
    token: 'token',
    validate: vi.fn().mockReturnValue(true),
    startNavigation: vi.fn().mockReturnValue(true),
    invalidate: vi.fn(),
  };
  autofill = vi
    .fn<(args: Ui5AutofillArgs) => Promise<Ui5AutofillResult>>()
    .mockResolvedValue(success);
  page.__subHighlightLifecycle__ = state;
  page.__subScheduleAutofill__ = autofill;
  postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
});

afterEach(() => {
  delete page.__subHighlightLifecycle__;
  delete page.__subScheduleAutofill__;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ui5MainWorldApplySchedule', () => {
  it('applies guarded entries and relays the result with its schedule context', async () => {
    await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(success);

    expect(state.startNavigation).toHaveBeenCalledWith('token');
    expect(state.validate).toHaveBeenCalledWith('token');
    expect(autofill).toHaveBeenCalledWith({
      entries,
      highlightToken: 'token',
    });
    expect(postMessage).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: 'SUB_SCHEDULE_APPLY_COMPLETED',
        payload: {
          schedule,
          month: 5,
          year: 2026,
          outcome: { totalDaysCount: 2, ...success, error: undefined },
        },
      },
      window.location.origin,
    );
  });

  it('navigates to the intended hash before autofill', async () => {
    const destinationUrl = new URL(
      '#timesheet-my?/5/2026/project/P2',
      window.location.href,
    ).href;

    await ui5MainWorldApplySchedule({ ...args(), destinationUrl });

    expect(window.location.hash).toBe('#timesheet-my?/5/2026/project/P2');
    expect(autofill).toHaveBeenCalledOnce();
  });

  it.each(['missing lifecycle', 'stale token', 'missing autofill'])(
    'fails closed for %s and relays the failure',
    async (condition) => {
      if (condition === 'missing lifecycle')
        delete page.__subHighlightLifecycle__;
      if (condition === 'stale token') state.token = 'other';
      if (condition === 'missing autofill') delete page.__subScheduleAutofill__;
      const error = 'De SAP timesheetcontext is niet meer beschikbaar.';

      await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(
        expectedFailure(error),
      );
      expect(autofill).not.toHaveBeenCalled();
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            schedule,
            month: 5,
            year: 2026,
            outcome: { totalDaysCount: 2, ...expectedFailure(error) },
          }),
        }),
        window.location.origin,
      );
    },
  );

  it.each([
    'https://other.example/site?app=1#timesheet-my',
    '/other?app=1#timesheet-my',
    '/site?app=other#timesheet-my',
  ])('rejects navigation outside the current page: %s', async (destination) => {
    const destinationUrl = new URL(destination, window.location.href).href;
    await expect(
      ui5MainWorldApplySchedule({ ...args(), destinationUrl }),
    ).resolves.toEqual(
      expectedFailure(
        'Navigatie naar een andere SAP pagina is niet toegestaan.',
      ),
    );
    expect(state.startNavigation).not.toHaveBeenCalled();
    expect(autofill).not.toHaveBeenCalled();
  });

  it('fails without navigating if the lifecycle denies the transition', async () => {
    vi.mocked(state.startNavigation).mockReturnValue(false);
    await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(
      expectedFailure(
        'De SAP timesheetcontext is gewijzigd tijdens het toepassen.',
      ),
    );
    expect(autofill).not.toHaveBeenCalled();
  });

  it('waits for readiness and a valid context before submitting', async () => {
    vi.useFakeTimers();
    indicator.style.display = 'block';
    vi.mocked(state.validate).mockReturnValueOnce(false).mockReturnValue(true);
    const result = ui5MainWorldApplySchedule(args());

    await vi.advanceTimersByTimeAsync(200);
    expect(autofill).not.toHaveBeenCalled();
    indicator.style.display = 'none';
    await vi.advanceTimersByTimeAsync(200);
    expect(autofill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await expect(result).resolves.toEqual(success);
    expect(autofill).toHaveBeenCalledOnce();
  });

  it.each(['token', 'state'])(
    'stops waiting when the active %s changes',
    async (condition) => {
      vi.useFakeTimers();
      indicator.style.display = 'block';
      const result = ui5MainWorldApplySchedule(args());
      if (condition === 'token') state.token = null;
      else page.__subHighlightLifecycle__ = { ...state };

      await vi.advanceTimersByTimeAsync(200);
      await expect(result).resolves.toEqual(
        expectedFailure(
          'De SAP timesheetcontext is gewijzigd tijdens het toepassen.',
        ),
      );
      expect(autofill).not.toHaveBeenCalled();
    },
  );

  it('fails after the navigation deadline when SAP stays busy', async () => {
    vi.useFakeTimers();
    indicator.style.display = 'block';
    const result = ui5MainWorldApplySchedule(args());

    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toEqual(
      expectedFailure('Navigatie naar projectpagina duurde te lang.'),
    );
    expect(autofill).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('Autofill failed'), 'Autofill failed'],
    ['failure', 'Toepassen van het schema is mislukt.'],
  ])(
    'converts an autofill rejection into a failure',
    async (rejection, error) => {
      autofill.mockRejectedValueOnce(rejection);
      await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(
        expectedFailure(error),
      );
    },
  );

  it('normalizes failed dates while preserving submission and highlighting details', async () => {
    const outcome: Ui5AutofillResult = {
      appliedDates: ['2026-05-04'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: false,
      error: 'SAP rejected submission',
      highlightError: 'Markering mislukt',
    };
    autofill.mockResolvedValueOnce(outcome);
    await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(outcome);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          outcome: {
            totalDaysCount: 2,
            appliedDates: [],
            failedDates: ['2026-05-04', '2026-05-05'],
            submissionAttempted: true,
            submissionConfirmed: false,
            error: 'SAP rejected submission',
            highlightError: 'Markering mislukt',
          },
        }),
      }),
      window.location.origin,
    );
  });

  it('relays an explanatory message for a schedule without applicable days', async () => {
    autofill.mockResolvedValueOnce({
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
    });
    await ui5MainWorldApplySchedule({ ...args(), entries: [] });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          outcome: expect.objectContaining({
            totalDaysCount: 0,
            error:
              'Geen toepasbare dagen gevonden voor schema Kantooruren in periode 5/2026.',
          }),
        }),
      }),
      window.location.origin,
    );
  });

  it('returns the apply result and logs an unsuccessful completion relay', async () => {
    const error = new Error('postMessage failed');
    postMessage.mockImplementation(() => {
      throw error;
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(ui5MainWorldApplySchedule(args())).resolves.toEqual(success);
    expect(log).toHaveBeenCalledWith(
      '[sub] Toepassingsresultaat kon niet worden doorgegeven.',
      error,
    );
  });
});
