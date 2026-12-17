import type { HighlightLifecycleState } from './schedule-apply-lifecycle';
import type { Ui5AutofillArgs, Ui5AutofillResult } from './register-autofill';
import type { WeeklySchedule } from '../../../shared/types';

export type Ui5PageApplyArgs = {
  token: string;
  destinationUrl: string;
  entries: Ui5AutofillArgs['entries'];
  scheduleContext: {
    schedule: WeeklySchedule;
    month: number;
    year: number;
  };
};

/** Continues navigation and submission in the SAP page if the popup closes. */
export async function ui5MainWorldApplySchedule(
  args: Ui5PageApplyArgs,
): Promise<Ui5AutofillResult> {
  type PageWindow = Window & {
    __subHighlightLifecycle__?: HighlightLifecycleState;
    __subScheduleAutofill__?: (
      args: Ui5AutofillArgs,
    ) => Promise<Ui5AutofillResult>;
  };
  const page = window as PageWindow;
  const fail = (error: string): Ui5AutofillResult => ({
    appliedDates: [],
    failedDates: args.entries.map((entry) => entry.date),
    submissionAttempted: false,
    submissionConfirmed: false,
    error,
  });

  const run = async (): Promise<Ui5AutofillResult> => {
    const PROJECT_NAVIGATION_TIMEOUT_MS = 10_000;
    const PROJECT_NAVIGATION_POLL_INTERVAL_MS = 200;

    try {
      const state = page.__subHighlightLifecycle__;
      const autofill = page.__subScheduleAutofill__;
      if (!state || state.token !== args.token || !autofill) {
        return fail('De SAP timesheetcontext is niet meer beschikbaar.');
      }

      const current = new URL(window.location.href);
      const destination = new URL(args.destinationUrl);
      if (
        destination.origin !== current.origin ||
        destination.pathname !== current.pathname ||
        destination.search !== current.search
      ) {
        return fail('Navigatie naar een andere SAP pagina is niet toegestaan.');
      }
      if (!state.startNavigation(args.token)) {
        return fail(
          'De SAP timesheetcontext is gewijzigd tijdens het toepassen.',
        );
      }
      if (destination.hash !== current.hash) {
        window.location.hash = destination.hash;
      }

      const deadline = Date.now() + PROJECT_NAVIGATION_TIMEOUT_MS;
      while (Date.now() < deadline) {
        if (
          state.token !== args.token ||
          page.__subHighlightLifecycle__ !== state
        ) {
          return fail(
            'De SAP timesheetcontext is gewijzigd tijdens het toepassen.',
          );
        }

        const frame = document.querySelector<HTMLIFrameElement>(
          'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
        );
        const frameDocument = frame?.contentDocument;
        const indicator = frameDocument?.querySelector<HTMLElement>(
          '#sapUiBusyIndicator',
        );
        const style =
          indicator && frame?.contentWindow?.getComputedStyle(indicator);
        const ready =
          frameDocument?.readyState === 'complete' &&
          !!indicator &&
          (style?.display === 'none' ||
            style?.visibility === 'hidden' ||
            style?.opacity === '0' ||
            indicator.style.display === 'none' ||
            indicator.style.visibility === 'hidden');
        if (ready && state.validate(args.token)) {
          return await autofill({
            entries: args.entries,
            highlightToken: args.token,
          });
        }
        await new Promise<void>((resolve) =>
          window.setTimeout(resolve, PROJECT_NAVIGATION_POLL_INTERVAL_MS),
        );
      }
      return fail('Navigatie naar projectpagina duurde te lang.');
    } catch (error) {
      return fail(
        error instanceof Error
          ? error.message
          : 'Toepassen van het schema is mislukt.',
      );
    }
  };
  const result = await run();
  const { schedule, month, year } = args.scheduleContext;
  try {
    window.postMessage(
      {
        type: 'SUB_SCHEDULE_APPLY_COMPLETED',
        payload: {
          schedule,
          month,
          year,
          outcome: {
            totalDaysCount: args.entries.length,
            appliedDates: result.error ? [] : result.appliedDates,
            failedDates: result.error
              ? args.entries.map((entry) => entry.date)
              : result.failedDates,
            submissionAttempted: result.submissionAttempted,
            submissionConfirmed: result.submissionConfirmed,
            error:
              args.entries.length === 0
                ? `Geen toepasbare dagen gevonden voor schema ${schedule.label} in periode ${month}/${year}.`
                : result.error,
            ...(result.highlightError
              ? { highlightError: result.highlightError }
              : {}),
          },
        },
      },
      window.location.origin,
    );
  } catch (error) {
    console.error(
      '[sub] Toepassingsresultaat kon niet worden doorgegeven.',
      error,
    );
  }
  return result;
}
