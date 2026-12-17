import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ui5MainWorldScheduleApplyLifecycle,
  type HighlightContext,
  type HighlightLifecycleState,
} from './schedule-apply-lifecycle';
import {
  ui5MainWorldRegisterAutofill,
  type Ui5AutofillArgs,
  type Ui5AutofillResult,
} from './register-autofill';
import {
  ui5MainWorldRegisterHighlightRenderer,
  type Ui5HighlightArgs,
  type Ui5HighlightResult,
} from './register-highlight-renderer';
import { ui5MainWorldApplySchedule } from './schedule-apply';
import type { WeeklySchedule } from '../../../shared/types';

const expected: HighlightContext = {
  month: 5,
  year: 2026,
  targetType: 'project',
  targetCode: 'P1',
};
const overview = '#timesheet-my?app=timesheet&/5/2026';
const project = `${overview}/project/P1`;
const other = `${overview}/project/P2`;
const schedule: WeeklySchedule = {
  id: 's1',
  label: 'Schema',
  target: { targetType: 'project', targetCode: 'P1', targetLabel: 'P1' },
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
const scheduleContext = { schedule, month: 5, year: 2026 };

let frame: HTMLIFrameElement;
let model: {
  oMonth: number;
  oYear: number;
  oCurrentProject: Record<string, unknown> | null;
  UserDetail: Record<string, string>;
};
let postSuccess: (() => void) | undefined;

function route(hash: string): void {
  const oldURL = window.location.href;
  history.replaceState(null, '', hash);
  window.dispatchEvent(
    new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }),
  );
}

function selectProject(code: string): void {
  model.oCurrentProject = {
    WorkPackage: code,
    oTimeSheet: [
      {
        Date: Date.UTC(2026, 4, 4),
        AvailabilityInHours: 480,
        FullTime_Entries: [],
        Others_Entries: [],
      },
    ],
  };
}

function addRow(): HTMLInputElement {
  const target = frame.contentDocument!;
  target.body.insertAdjacentHTML(
    'beforeend',
    `<table><tbody><tr id="idMonthTable-4" data-sap-ui="row" role="row">
       <td aria-colindex="1">4</td><td aria-colindex="4">
       <div class="sapMTimePicker"><input aria-roledescription="Time Input"></div>
     </td></tr></tbody></table>`,
  );
  return target.querySelector<HTMLInputElement>(
    'input[aria-roledescription="Time Input"]',
  )!;
}

function begin(): string {
  const result = ui5MainWorldScheduleApplyLifecycle({
    operation: 'begin',
    expected,
  });
  expect(result.success).toBe(true);
  return result.token!;
}

function startNavigation(token: string): void {
  const state = (
    window as Window & { __subHighlightLifecycle__?: HighlightLifecycleState }
  ).__subHighlightLifecycle__;
  expect(state?.startNavigation(token)).toBe(true);
}

function validate(token: string): boolean {
  const state = (
    window as Window & { __subHighlightLifecycle__?: HighlightLifecycleState }
  ).__subHighlightLifecycle__;
  return state?.validate(token) ?? false;
}

function ui5MainWorldHighlightResults(
  args: Ui5HighlightArgs,
): Ui5HighlightResult {
  const page = window as Window & {
    __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
  };
  return page.__subHighlightRenderer__!(args);
}

beforeEach(() => {
  history.replaceState(null, '', overview);
  document.body.innerHTML = '';
  frame = document.createElement('iframe');
  frame.setAttribute('data-sap-ushell-active', 'true');
  document.body.append(frame);
  frame.contentDocument!.body.innerHTML =
    '<div id="sapUiBusyIndicator" style="display:none"></div>';
  model = {
    oMonth: 4,
    oYear: 2026,
    oCurrentProject: null,
    UserDetail: {
      PersonWorkAgreement: '123',
      PersonWorkAgreementExternalID: '456',
      CompanyCode: '1000',
    },
  };
  postSuccess = undefined;
  (frame.contentWindow as Window & { sap?: unknown }).sap = {
    ui: {
      getCore: () => ({
        byId: () => ({
          getModel: (name?: string) =>
            name === 'projectsmodel'
              ? { getData: () => model }
              : {
                  callFunction: (
                    _path: string,
                    params: { success: () => void },
                  ) => {
                    postSuccess = params.success;
                  },
                },
        }),
      }),
    },
  };
  ui5MainWorldRegisterHighlightRenderer();
  ui5MainWorldRegisterAutofill();
});

afterEach(() => {
  ui5MainWorldScheduleApplyLifecycle({ operation: 'clear' });
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('highlight lifecycle', () => {
  it('invalidates a user transition to the intended destination before launch', () => {
    const token = begin();
    selectProject('P1');
    route(project);
    expect(
      ui5MainWorldScheduleApplyLifecycle({ operation: 'is-active', token }),
    ).toEqual({
      success: true,
      stale: true,
    });
  });

  it('allows the intended route and checks the model target and period', () => {
    const token = begin();
    selectProject('P1');
    startNavigation(token);
    route(project);
    expect(validate(token)).toBe(true);
    model.oMonth = 3;
    expect(validate(token)).toBe(false);
  });

  it('clears markers on navigation and never restores them after returning', () => {
    const token = begin();
    selectProject('P1');
    startNavigation(token);
    route(project);
    const input = addRow();
    ui5MainWorldHighlightResults({
      token,
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });
    expect(input.getAttribute('data-sub-schedule-apply-result')).toBe(
      'success',
    );

    route(other);
    route(project);
    expect(input.hasAttribute('data-sub-schedule-apply-result')).toBe(false);
    expect(
      ui5MainWorldHighlightResults({
        token,
        appliedDates: ['2026-05-04'],
        failedDates: [],
      }).stale,
    ).toBe(true);
    expect(input.hasAttribute('data-sub-schedule-apply-result')).toBe(false);
  });

  it('does not let a stale empty result erase a newer apply', () => {
    const old = begin();
    selectProject('P1');
    startNavigation(old);
    route(project);
    const current = begin();
    const input = addRow();
    ui5MainWorldHighlightResults({
      token: current,
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });
    ui5MainWorldHighlightResults({
      token: old,
      appliedDates: [],
      failedDates: [],
    });
    expect(input.getAttribute('data-sub-schedule-apply-result')).toBe(
      'success',
    );
  });

  it('distinguishes general hours from a project with the same route code', () => {
    const token = ui5MainWorldScheduleApplyLifecycle({
      operation: 'begin',
      expected: { ...expected, targetType: 'general-hours' },
    }).token!;
    selectProject('P1');
    startNavigation(token);
    route(project);
    expect(validate(token)).toBe(false);
    model.oCurrentProject = { TimeSheetTaskType: 'P1', oTimeSheet: [] };
    expect(validate(token)).toBe(true);
  });

  it('preserves highlights through a same-context rerender', async () => {
    selectProject('P1');
    route(project);
    const token = begin();
    const input = addRow();
    ui5MainWorldHighlightResults({
      token,
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });
    input.closest('table')!.remove();
    const replacement = addRow();
    await vi.waitFor(() =>
      expect(replacement.getAttribute('data-sub-schedule-apply-result')).toBe(
        'success',
      ),
    );
  });

  it('invalidates when the active iframe is replaced', async () => {
    const token = begin();
    const replacement = document.createElement('iframe');
    replacement.setAttribute('data-sap-ushell-active', 'true');
    frame.replaceWith(replacement);
    await vi.waitFor(() => expect(validate(token)).toBe(false));
  });

  it('waits for SAP to become ready before submitting', async () => {
    vi.useFakeTimers();
    selectProject('P1');
    route(project);
    const token = begin();
    const indicator = frame.contentDocument!.querySelector<HTMLElement>(
      '#sapUiBusyIndicator',
    )!;
    indicator.style.display = 'block';
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(postSuccess).toBeUndefined();
    indicator.style.display = 'none';
    await vi.advanceTimersByTimeAsync(200);
    expect(postSuccess).toBeDefined();
    postSuccess!();
    expect((await completion).submissionConfirmed).toBe(true);
  });

  it('returns a failure without submitting if SAP stays busy', async () => {
    vi.useFakeTimers();
    selectProject('P1');
    route(project);
    const token = begin();
    const postMessage = vi
      .spyOn(window, 'postMessage')
      .mockImplementation(() => {});
    frame.contentDocument!.querySelector<HTMLElement>(
      '#sapUiBusyIndicator',
    )!.style.display = 'block';
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(await completion).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-04'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'Navigatie naar projectpagina duurde te lang.',
    });
    expect(postSuccess).toBeUndefined();
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: 'SUB_SCHEDULE_APPLY_COMPLETED',
        payload: {
          ...scheduleContext,
          outcome: {
            totalDaysCount: 1,
            appliedDates: [],
            failedDates: ['2026-05-04'],
            submissionAttempted: false,
            submissionConfirmed: false,
            error: 'Navigatie naar projectpagina duurde te lang.',
          },
        },
      },
      window.location.origin,
    );
    postMessage.mockRestore();
  });

  it('clears prior marks and does not submit for an empty apply', async () => {
    selectProject('P1');
    route(project);
    const input = addRow();
    const oldToken = begin();
    ui5MainWorldHighlightResults({
      token: oldToken,
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });
    expect(input.getAttribute('data-sub-schedule-apply-result')).toBe(
      'success',
    );
    const token = begin();
    const postMessage = vi
      .spyOn(window, 'postMessage')
      .mockImplementation(() => {});

    const result = await ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [],
      scheduleContext,
    });
    expect(result.submissionAttempted).toBe(false);
    expect(postSuccess).toBeUndefined();
    expect(input.hasAttribute('data-sub-schedule-apply-result')).toBe(false);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          outcome: expect.objectContaining({
            totalDaysCount: 0,
            appliedDates: [],
            failedDates: [],
            error:
              'Geen toepasbare dagen gevonden voor schema Schema in periode 5/2026.',
          }),
        }),
      }),
      window.location.origin,
    );
    postMessage.mockRestore();
  });

  it('marks target dates as failed when SAP cannot apply them', async () => {
    selectProject('P1');
    route(project);
    model.UserDetail = {};
    const input = addRow();
    const token = begin();

    const result = await ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    expect(result).toMatchObject({
      appliedDates: [],
      failedDates: ['2026-05-04'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: expect.any(String),
    });
    expect(input.getAttribute('data-sub-schedule-apply-result')).toBe(
      'failure',
    );
  });

  it('keeps a successful submission when highlighting fails', async () => {
    selectProject('P1');
    route(project);
    const token = begin();
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    await vi.waitFor(() => expect(postSuccess).toBeDefined());
    postSuccess!();

    expect(await completion).toMatchObject({
      appliedDates: ['2026-05-04'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
      highlightError: expect.any(String),
    });
  });

  it('finishes in the page after the caller stops awaiting, but respects refresh', async () => {
    selectProject('P1');
    route(project);
    const input = addRow();
    const token = begin();
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    await vi.waitFor(() => expect(postSuccess).toBeDefined());
    ui5MainWorldScheduleApplyLifecycle({ operation: 'clear' });
    postSuccess!();
    const result = await completion;
    expect(result.submissionConfirmed).toBe(true);
    expect(input.hasAttribute('data-sub-schedule-apply-result')).toBe(false);
  });

  it('renders a pending apply in the page without a popup continuation', async () => {
    selectProject('P1');
    route(project);
    const input = addRow();
    const token = begin();
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    await vi.waitFor(() => expect(postSuccess).toBeDefined());
    postSuccess!();
    expect((await completion).submissionConfirmed).toBe(true);
    expect(input.getAttribute('data-sub-schedule-apply-result')).toBe(
      'success',
    );
  });

  it('relays the normalized result even when the popup is absent', async () => {
    selectProject('P1');
    route(project);
    addRow();
    const token = begin();
    const postMessage = vi
      .spyOn(window, 'postMessage')
      .mockImplementation(() => {});
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    await vi.waitFor(() => expect(postSuccess).toBeDefined());
    postSuccess!();
    await completion;
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: 'SUB_SCHEDULE_APPLY_COMPLETED',
        payload: {
          schedule,
          month: 5,
          year: 2026,
          outcome: {
            totalDaysCount: 1,
            appliedDates: ['2026-05-04'],
            failedDates: [],
            submissionAttempted: true,
            submissionConfirmed: true,
            error: undefined,
          },
        },
      },
      window.location.origin,
    );
    postMessage.mockRestore();
  });

  it('relays normalized failures and highlighting errors independently', async () => {
    selectProject('P1');
    route(project);
    const token = begin();
    const page = window as Window & {
      __subScheduleAutofill__?: (
        args: Ui5AutofillArgs,
      ) => Promise<Ui5AutofillResult>;
    };
    const autofill = vi
      .spyOn(page, '__subScheduleAutofill__')
      .mockResolvedValue({
        appliedDates: ['2026-05-04'],
        failedDates: [],
        submissionAttempted: true,
        submissionConfirmed: false,
        error: 'submit failed',
        highlightError: 'markering mislukt',
      });
    const postMessage = vi
      .spyOn(window, 'postMessage')
      .mockImplementation(() => {});
    await ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    expect(autofill).toHaveBeenCalledWith({
      entries: [{ date: '2026-05-04', hours: 8 }],
      highlightToken: token,
    });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          outcome: {
            totalDaysCount: 1,
            appliedDates: [],
            failedDates: ['2026-05-04'],
            submissionAttempted: true,
            submissionConfirmed: false,
            error: 'submit failed',
            highlightError: 'markering mislukt',
          },
        }),
      }),
      window.location.origin,
    );
    autofill.mockRestore();
    postMessage.mockRestore();
  });

  it('returns failed dates if page-side autofill rejects', async () => {
    selectProject('P1');
    route(project);
    const token = begin();
    const page = window as Window & {
      __subScheduleAutofill__?: (
        args: Ui5AutofillArgs,
      ) => Promise<Ui5AutofillResult>;
    };
    const autofill = vi
      .spyOn(page, '__subScheduleAutofill__')
      .mockRejectedValue(new Error('Autofill failed'));

    await expect(
      ui5MainWorldApplySchedule({
        token,
        destinationUrl: window.location.href,
        entries: [{ date: '2026-05-04', hours: 8 }],
        scheduleContext,
      }),
    ).resolves.toEqual({
      appliedDates: [],
      failedDates: ['2026-05-04'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'Autofill failed',
    });
    autofill.mockRestore();
  });

  it('does not submit after refresh invalidates an intended navigation', async () => {
    const token = begin();
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: new URL(project, window.location.href).href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    ui5MainWorldScheduleApplyLifecycle({ operation: 'clear' });
    selectProject('P1');
    const result = await completion;
    expect(result.submissionAttempted).toBe(false);
    expect(result.error).toContain('context is gewijzigd');
    expect(postSuccess).toBeUndefined();
  });

  it('retains the apply result when navigation occurs during submission', async () => {
    selectProject('P1');
    route(project);
    const input = addRow();
    const token = begin();
    const completion = ui5MainWorldApplySchedule({
      token,
      destinationUrl: window.location.href,
      entries: [{ date: '2026-05-04', hours: 8 }],
      scheduleContext,
    });
    await vi.waitFor(() => expect(postSuccess).toBeDefined());
    route(other);
    route(project);
    postSuccess!();
    const result = await completion;
    expect(result.appliedDates).toEqual(['2026-05-04']);
    expect(result.submissionConfirmed).toBe(true);
    expect(result.highlightError).toBeUndefined();
    expect(input.hasAttribute('data-sub-schedule-apply-result')).toBe(false);
  });
});
