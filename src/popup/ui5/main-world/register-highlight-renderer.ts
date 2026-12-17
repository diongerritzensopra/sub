import type {
  SapProjectsModelData,
  SapTimesheetDayEntry,
} from '../../../shared/types';
import type { HighlightLifecycleState } from './schedule-apply-lifecycle';

export type Ui5HighlightArgs = {
  appliedDates: string[];
  failedDates: string[];
  token?: string;
};

export type Ui5HighlightResult = {
  success: boolean;
  highlightedDates: string[];
  unmatchedDates: string[];
  error?: string;
  stale?: boolean;
};

export function ui5MainWorldRegisterHighlightRenderer(): boolean {
  type LifecycleWindow = Window & {
    __subHighlightLifecycle__?: HighlightLifecycleState;
    __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
  };
  const lifecycleWindow = window as LifecycleWindow;
  function ui5MainWorldHighlightResults(
    args: Ui5HighlightArgs,
  ): Ui5HighlightResult {
    if (
      args.token &&
      !lifecycleWindow.__subHighlightLifecycle__?.validate(args.token)
    ) {
      return {
        success: true,
        stale: true,
        highlightedDates: [],
        unmatchedDates: [],
      };
    }
    const markerAttribute = 'data-sub-schedule-apply-result';
    const containerAttribute = 'data-sub-schedule-apply-result-container';
    const markerElementAttribute = 'data-sub-schedule-apply-result-marker';
    const styleElementId = 'sub-schedule-apply-result-styles';
    let highlightedDates: string[] = [];
    let cleanupObserver: (() => void) | undefined;

    type HighlightObserverState = {
      observer: MutationObserver;
      cleanup: () => void;
    };
    type HighlightPageWindow = Window & {
      __subScheduleApplyResultHighlightState__?: HighlightObserverState;
    };
    type Ui5ProjectsDataModelLike = {
      getData?: () => SapProjectsModelData;
    };
    type Ui5TimesheetComponentLike = {
      getModel?: (name?: string) => Ui5ProjectsDataModelLike | undefined;
    };
    type Ui5Core = {
      byId?: (id: string) => Ui5TimesheetComponentLike | undefined;
    };

    const dateForDay = (
      day: number,
      year: number,
      month: number,
      monthData: SapTimesheetDayEntry[],
    ): string | null => {
      const timestamp = Date.UTC(year, month, day);
      const date = new Date(timestamp);
      if (date.getUTCDate() !== day) {
        return null;
      }

      const hasModelEntry = monthData.some(
        (entry) =>
          typeof entry.Date === 'number' &&
          Math.abs(entry.Date - timestamp) <= 18 * 60 * 60 * 1000,
      );
      if (!hasModelEntry) {
        return null;
      }

      return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    };

    const applyResultMarkers = (
      targetDocument: Document,
      statusByDate: Map<string, 'success' | 'failure'>,
      requestedDates: string[],
      year: number,
      month: number,
      monthData: SapTimesheetDayEntry[],
    ): { highlightedDates: string[]; unmatchedDates: string[] } => {
      const inputByDate = new Map<string, HTMLInputElement[]>();
      targetDocument
        .querySelectorAll<HTMLTableRowElement>(
          'tr[id*="idMonthTable"][data-sap-ui][role="row"]',
        )
        .forEach((row) => {
          const dateLabel = row
            .querySelector('td[aria-colindex="1"]')
            ?.textContent?.trim();
          const dayMatch = dateLabel?.match(/(\d{1,2})\s*$/);
          const isoDate = dayMatch
            ? dateForDay(
                Number.parseInt(dayMatch[1], 10),
                year,
                month,
                monthData,
              )
            : null;
          if (!isoDate || !statusByDate.has(isoDate)) {
            return;
          }

          const hourInput = row.querySelector<HTMLInputElement>(
            'td[aria-colindex="4"] .sapMTimePicker input[aria-roledescription="Time Input"]',
          );
          if (!hourInput) {
            return;
          }

          const inputs = inputByDate.get(isoDate) ?? [];
          inputs.push(hourInput);
          inputByDate.set(isoDate, inputs);
        });

      const currentHighlightedDates: string[] = [];
      const unmatchedDates: string[] = [];
      requestedDates.forEach((date) => {
        const inputs = inputByDate.get(date);
        const status = statusByDate.get(date);
        if (!inputs?.length || !status) {
          unmatchedDates.push(date);
          return;
        }

        inputs.forEach((input) => {
          const container = input.closest<HTMLElement>('.sapMTimePicker');
          if (!container) {
            return;
          }

          if (input.getAttribute(markerAttribute) !== status) {
            input.setAttribute(markerAttribute, status);
          }
          if (container.getAttribute(containerAttribute) !== status) {
            container.setAttribute(containerAttribute, status);
          }

          const existingMarker = container.querySelector<HTMLElement>(
            `[${markerElementAttribute}]`,
          );
          if (existingMarker?.getAttribute(markerElementAttribute) === status) {
            return;
          }
          existingMarker?.remove();

          const marker = targetDocument.createElement('span');
          marker.setAttribute(markerElementAttribute, status);
          marker.setAttribute('role', 'img');
          marker.setAttribute(
            'aria-label',
            status === 'success' ? 'Uren bijgewerkt' : 'Uren niet bijgewerkt',
          );
          marker.textContent = status === 'success' ? '✅' : '❌';
          container.append(marker);
        });

        if (
          inputs.some((input) => input.getAttribute(markerAttribute) === status)
        ) {
          currentHighlightedDates.push(date);
        } else {
          unmatchedDates.push(date);
        }
      });

      return { highlightedDates: currentHighlightedDates, unmatchedDates };
    };

    try {
      const preferredFrame = document.querySelector<HTMLIFrameElement>(
        'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
      );
      const targetWindow = preferredFrame?.contentWindow ?? window;
      const pageWindow = targetWindow as HighlightPageWindow;
      pageWindow.__subScheduleApplyResultHighlightState__?.cleanup();
      const targetDocument = preferredFrame?.contentDocument ?? document;

      targetDocument
        .querySelectorAll<HTMLElement>(`[${markerAttribute}]`)
        .forEach((element) => element.removeAttribute(markerAttribute));
      targetDocument
        .querySelectorAll<HTMLElement>(`[${containerAttribute}]`)
        .forEach((element) => element.removeAttribute(containerAttribute));
      targetDocument
        .querySelectorAll<HTMLElement>(`[${markerElementAttribute}]`)
        .forEach((element) => element.remove());

      if (
        !Array.isArray(args?.appliedDates) ||
        !Array.isArray(args?.failedDates)
      ) {
        return {
          success: false,
          highlightedDates,
          unmatchedDates: [],
          error: 'Ongeldig timesheetresultaat voor markering.',
        };
      }

      const statusByDate = new Map<string, 'success' | 'failure'>();
      args.appliedDates.forEach((date) => statusByDate.set(date, 'success'));
      args.failedDates.forEach((date) => statusByDate.set(date, 'failure'));
      const requestedDates = [...statusByDate.keys()];
      if (requestedDates.length === 0) {
        return {
          success: true,
          highlightedDates,
          unmatchedDates: [],
        };
      }

      const uiWindow = targetWindow as Window & {
        sap?: { ui?: { getCore?: () => Ui5Core } };
      };
      const sapCore = uiWindow.sap?.ui?.getCore?.();
      const timesheetComponent =
        sapCore?.byId?.(
          'application-timesheet-my-component---idDetailTotals',
        ) ?? sapCore?.byId?.('application-timesheet-my-component---idDetail');
      const modelData = timesheetComponent
        ?.getModel?.('projectsmodel')
        ?.getData?.();
      const month = modelData?.oMonth;
      const year = modelData?.oYear;
      const monthData = modelData?.oCurrentProject?.oTimeSheet;

      if (
        !Number.isInteger(month) ||
        month === undefined ||
        month < 0 ||
        month > 11 ||
        !Number.isInteger(year) ||
        year === undefined ||
        !Array.isArray(monthData)
      ) {
        return {
          success: false,
          highlightedDates,
          unmatchedDates: requestedDates,
          error:
            'SAP timesheetgegevens konden niet worden gelezen voor markering.',
        };
      }

      const styleElement = targetDocument.getElementById(styleElementId);
      if (!styleElement) {
        const styleTarget =
          targetDocument.head ?? targetDocument.documentElement;
        if (!styleTarget) {
          return {
            success: false,
            highlightedDates,
            unmatchedDates: requestedDates,
            error: 'Timesheetmarkeringen konden niet worden weergegeven.',
          };
        }

        const newStyleElement = targetDocument.createElement('style');
        newStyleElement.id = styleElementId;
        newStyleElement.textContent = `
        input[${markerAttribute}="success"] {
          outline: 2px solid var(--sapSuccessColor) !important;
          outline-offset: 1px !important;
          background-color: var(--sapSuccessBackground) !important;
        }
        input[${markerAttribute}="failure"] {
          outline: 2px solid var(--sapErrorColor) !important;
          outline-offset: 1px !important;
          background-color: var(--sapErrorBackground) !important;
        }
        [${containerAttribute}] {
          position: relative;
        }
        [${markerElementAttribute}] {
          position: absolute;
          top: -0.5em;
          inset-inline-end: -0.5em;
          z-index: 1;
          padding: 0 0.2em;
          border-radius: 0.2em;
          font: 700 0.75rem/1.2 sans-serif;
          pointer-events: none;
        }
        [${markerElementAttribute}="success"] {
          color: var(--sapSuccessColor);
        }
        [${markerElementAttribute}="failure"] {
          color: var(--sapErrorColor);
        }
      `;
        styleTarget.append(newStyleElement);
      }

      const initialResult = applyResultMarkers(
        targetDocument,
        statusByDate,
        requestedDates,
        year,
        month,
        monthData,
      );
      highlightedDates = initialResult.highlightedDates;

      const observationTarget =
        targetDocument.body ?? targetDocument.documentElement;
      if (observationTarget) {
        const observer = new MutationObserver(() => {
          if (
            args.token &&
            !lifecycleWindow.__subHighlightLifecycle__?.validate(args.token)
          ) {
            return;
          }
          applyResultMarkers(
            targetDocument,
            statusByDate,
            requestedDates,
            year,
            month,
            monthData,
          );
        });
        const cleanup = (): void => {
          observer.disconnect();
          pageWindow.removeEventListener('beforeunload', cleanup);
          if (
            pageWindow.__subScheduleApplyResultHighlightState__?.observer ===
            observer
          ) {
            delete pageWindow.__subScheduleApplyResultHighlightState__;
          }
        };
        cleanupObserver = cleanup;
        pageWindow.__subScheduleApplyResultHighlightState__ = {
          observer,
          cleanup,
        };
        pageWindow.addEventListener('beforeunload', cleanup, { once: true });
        observer.observe(observationTarget, { childList: true, subtree: true });
      }

      return {
        success: initialResult.unmatchedDates.length === 0,
        highlightedDates: initialResult.highlightedDates,
        unmatchedDates: initialResult.unmatchedDates,
        ...(initialResult.unmatchedDates.length > 0
          ? {
              error:
                'Een of meer timesheetvelden konden niet worden gemarkeerd.',
            }
          : {}),
      };
    } catch (error) {
      cleanupObserver?.();
      return {
        success: false,
        highlightedDates,
        unmatchedDates: [],
        error:
          error instanceof Error
            ? error.message
            : 'Timesheetmarkeringen konden niet worden toegepast.',
      };
    }
  }
  lifecycleWindow.__subHighlightRenderer__ = ui5MainWorldHighlightResults;
  return true;
}
