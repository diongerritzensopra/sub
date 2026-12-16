/**
 * UI5 main-world injected functions.
 *
 * These functions are serialised and injected into the SAP page's main-world
 * context via chrome.scripting.executeScript. They MUST be self-contained: no
 * imports from the extension runtime are available when they execute inside the page.
 * Type imports below are erased at compile time and do not affect the injected code.
 */

import type {
  SapGeneralHours,
  SapProject,
  SapProjectsModelData,
  SapTimesheetDayEntry,
  SapTimesheetRecordedEntry,
  SapUserDetail,
  TimesheetSnapshot,
} from '../shared/types';
import type { HighlightLifecycleState } from './ui5-schedule-apply-lifecycle';

export type Ui5AutofillArgs = {
  entries: Array<{ date: string; hours: number }>;
  highlightToken?: string;
};

export type Ui5AutofillResult = {
  appliedDates: string[];
  failedDates: string[];
  submissionAttempted: boolean;
  submissionConfirmed: boolean;
  error?: string;
  highlightError?: string;
};

export type Ui5SnapshotReadResult = {
  success: boolean;
  snapshot?: TimesheetSnapshot;
  error?: string;
};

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

export function ui5MainWorldReadSnapshot(): Ui5SnapshotReadResult {
  const mapSapStatus = (
    status: string | undefined | null,
  ): TimesheetSnapshot['sapStatus'] => {
    return (status ?? '').trim().toUpperCase() === 'U' ? 'editable' : 'locked';
  };

  type Ui5ProjectsDataModelLike = { getData?: () => SapProjectsModelData };
  type Ui5TimesheetComponentLike = {
    getModel?: (name?: string) => Ui5ProjectsDataModelLike | undefined;
  };
  type Ui5Core = {
    byId?: (id: string) => Ui5TimesheetComponentLike | undefined;
  };

  const parseTimeValue = (
    timeStr: string | null | undefined,
  ): number | null => {
    const match = (timeStr ?? '').match(/^(-?\d+):(\d{2})$/);
    if (!match) {
      return null;
    }

    const hours = Number.parseInt(match[1], 10);
    const minutes = Number.parseInt(match[2], 10);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      return null;
    }

    return hours + minutes / 60;
  };
  const getUi5Core = (targetWindow: Window): Ui5Core | null => {
    const uiWindow = targetWindow as Window & {
      sap?: { ui?: { getCore?: () => Ui5Core } };
    };
    return uiWindow.sap?.ui?.getCore?.() ?? null;
  };
  const resolveTimesheetComponent = (
    sapCore: Ui5Core,
  ): Ui5TimesheetComponentLike | undefined => {
    const totalsComponent = sapCore.byId?.(
      'application-timesheet-my-component---idDetailTotals',
    );
    if (totalsComponent?.getModel) {
      return totalsComponent;
    }

    return sapCore.byId?.('application-timesheet-my-component---idDetail');
  };
  const getProjectsModel = (
    targetWindow: Window,
  ): SapProjectsModelData | null => {
    const sapCore = getUi5Core(targetWindow);
    if (!sapCore?.byId) {
      return null;
    }

    const timesheetComponent = resolveTimesheetComponent(sapCore);
    const projectsModel = timesheetComponent?.getModel?.('projectsmodel');
    return projectsModel?.getData?.() ?? null;
  };

  try {
    const preferredFrame = document.querySelector<HTMLIFrameElement>(
      'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
    );
    const timesheetWindow = preferredFrame?.contentWindow ?? window;
    const modelData = getProjectsModel(timesheetWindow);
    if (!modelData || !Array.isArray(modelData.oProjects)) {
      return {
        success: false,
        error:
          'SAP projectsmodel kon niet worden gelezen via de UI5 pagina-context.',
      };
    }

    if (
      !Array.isArray(modelData.oGeneralHours) ||
      modelData.oGeneralHours.length === 0
    ) {
      return {
        success: false,
        error: 'SAP projectsmodel bevat geen geldige algemene uren.',
      };
    }

    const month =
      typeof modelData.oMonth === 'number' &&
      modelData.oMonth >= 0 &&
      modelData.oMonth <= 11
        ? modelData.oMonth + 1
        : null;
    const year = typeof modelData.oYear === 'number' ? modelData.oYear : null;

    const targets: TimesheetSnapshot['targets'] = [];
    modelData.oGeneralHours.forEach((option) => {
      const targetCode = option.TimeSheetTaskType.trim().toUpperCase();
      if (!targetCode) {
        return;
      }

      const rawTargetLabel = (option.TimeSheetTaskTypeText ?? '').trim();
      const targetLabel = rawTargetLabel || 'Onbekende algemene uren';
      const existingTarget = targets.find(
        (target) =>
          target.targetType === 'general-hours' &&
          target.targetCode === targetCode,
      );
      if (!existingTarget) {
        targets.push({
          targetType: 'general-hours',
          targetCode,
          targetLabel,
        });
        return;
      }

      if (
        existingTarget.targetLabel === 'Onbekende algemene uren' &&
        rawTargetLabel
      ) {
        existingTarget.targetLabel = rawTargetLabel;
      }
    });

    if (targets.length === 0) {
      return {
        success: false,
        error: 'SAP projectsmodel bevat geen geldige algemene uren.',
      };
    }

    modelData.oProjects.forEach((project) => {
      const targetCode = project.WorkPackage.trim().toUpperCase();
      if (!targetCode) {
        return;
      }

      const rawTargetLabel = (project.WorkPackageName ?? '').trim();
      const targetLabel = rawTargetLabel || 'Onbekend project';
      const existingTarget = targets.find(
        (target) =>
          target.targetType === 'project' && target.targetCode === targetCode,
      );
      if (!existingTarget) {
        targets.push({
          targetType: 'project',
          targetCode,
          targetLabel,
        });
        return;
      }

      if (existingTarget.targetLabel === 'Onbekend project' && rawTargetLabel) {
        existingTarget.targetLabel = rawTargetLabel;
      }
    });

    targets.sort((left, right) => {
      const byLabel = left.targetLabel.localeCompare(
        right.targetLabel,
        'nl-NL',
        {
          sensitivity: 'base',
        },
      );
      if (byLabel !== 0) {
        return byLabel;
      }

      return left.targetCode.localeCompare(right.targetCode);
    });

    const currentProjectCode = modelData.oCurrentProject?.hasOwnProperty(
      'WorkPackage',
    )
      ? (
          modelData.oCurrentProject as SapProject
        ).WorkPackage.trim().toUpperCase()
      : modelData.oCurrentProject?.hasOwnProperty('TimeSheetTaskType')
        ? (
            modelData.oCurrentProject as SapGeneralHours
          ).TimeSheetTaskType.trim().toUpperCase()
        : null;

    return {
      success: true,
      snapshot: {
        month,
        year,
        targets,
        currentProjectCode,
        sapStatus: mapSapStatus(modelData.oTotals.oStatus),
        totals: {
          worked: parseTimeValue(
            modelData.oTotals?.oTotals?.totalActualWorkHours,
          ),
          toBePerformed: parseTimeValue(
            modelData.oTotals?.oTotals?.hoursToBePerformed,
          ),
        },
      },
    };
  } catch {
    return {
      success: false,
      error:
        'SAP projectsmodel kon niet worden gelezen via de UI5 pagina-context.',
    };
  }
}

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

export function ui5MainWorldRegisterAutofill(): boolean {
  type LifecycleWindow = Window & {
    __subHighlightLifecycle__?: HighlightLifecycleState;
    __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
    __subScheduleAutofill__?: (
      args: Ui5AutofillArgs,
    ) => Promise<Ui5AutofillResult>;
  };
  const lifecycleWindow = window as LifecycleWindow;
  async function ui5MainWorldAutofill(
    args: Ui5AutofillArgs,
  ): Promise<Ui5AutofillResult> {
    if (
      args.highlightToken &&
      !lifecycleWindow.__subHighlightLifecycle__?.validate(args.highlightToken)
    ) {
      return {
        appliedDates: [],
        failedDates: args.entries.map((entry) => entry.date),
        submissionAttempted: false,
        submissionConfirmed: false,
        error: 'De SAP timesheetcontext is gewijzigd tijdens het toepassen.',
      };
    }

    const runAutofill = async (): Promise<Ui5AutofillResult> => {
      const parseIsoDate = (
        isoDate: string,
      ): { year: number; month: number; day: number } => {
        const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) {
          throw new Error(`Ongeldige ISO datum: ${isoDate}.`);
        }

        return {
          year: Number.parseInt(match[1], 10),
          month: Number.parseInt(match[2], 10),
          day: Number.parseInt(match[3], 10),
        };
      };

      const getUi5Core = (targetWindow: Window): Ui5Core | null => {
        const uiWindow = targetWindow as Window & {
          sap?: { ui?: { getCore?: () => Ui5Core } };
        };
        return uiWindow.sap?.ui?.getCore?.() ?? null;
      };

      const getModelDataForDate = (
        isoDate: string,
      ): SapTimesheetDayEntry | null => {
        const dateParts = parseIsoDate(isoDate);
        const dateObj = new Date(
          Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day),
        );
        const timestamp = dateObj.getTime();

        // SAP model dates can be serialized around local midnight, so exact UTC timestamp
        // equality is unreliable. Use a wide tolerance around midnight to still map the
        // intended calendar day and keep AvailabilityInHours guards effective.
        const MODEL_DATE_MATCH_TOLERANCE_MS = 18 * 60 * 60 * 1000;
        return (
          monthData.find(
            (entry) =>
              Math.abs(entry.Date - timestamp) <= MODEL_DATE_MATCH_TOLERANCE_MS,
          ) ?? null
        );
      };

      const isNonWritableDayRow = (
        isoDate: string,
        requestedHours: number,
      ): boolean => {
        const modelEntry = getModelDataForDate(isoDate);
        if (!modelEntry) {
          return true;
        }

        const requestedMinutes = Math.round(requestedHours * 60);
        return requestedMinutes > modelEntry.AvailabilityInHours;
      };

      const normalizeNumberString = (value: number): string => {
        const rounded = Math.round(value * 1000) / 1000;
        return Number.isInteger(rounded) ? String(rounded) : rounded.toString();
      };

      type ODataCallFunctionParameters = {
        method: 'POST';
        urlParameters: Record<string, string>;
        success?: () => void;
        error?: (error: unknown) => void;
      };

      type ODataModelLike = {
        callFunction?: (
          path: string,
          parameters: ODataCallFunctionParameters,
        ) => void;
      };

      type TotalsRefreshControllerLike = {
        _refreshTotalsModels?: () => void;
      };

      type Ui5ProjectsDataModelLike = { getData?: () => SapProjectsModelData };
      type Ui5TimesheetComponentLike = {
        getModel?: (name?: string) => Ui5ProjectsDataModelLike | undefined;
        getController?: () => TotalsRefreshControllerLike;
      };
      type Ui5Core = {
        byId?: (id: string) => Ui5TimesheetComponentLike | undefined;
      };

      type PostTimeSheetGeneralCreateOrUpdate = {
        TimeSheetDataFields: {
          ControllingArea: string;
          SenderCostCenter: string;
          ReceiverCostCenter?: string;
          ActivityType: string;
          WBSElement: string;
          TimeSheetTaskType: string;
          TimeSheetTaskLevel: string;
          TimeSheetTaskComponent: string;
          TimeSheetNote: string;
          RecordedHours: string;
          PurchaseOrder?: string;
          PurchaseOrderItem?: string;
          RecordedQuantity: string;
          HoursUnitOfMeasure: string;
          TimeSheetOvertimeCategory: string;
          BillingControlCategory?: string;
        };
        CompanyCode: string;
        TimeSheetOperation: 'C' | 'U';
        PersonWorkAgreement: string;
        TimeSheetDate: string;
        TimeSheetStatus: string;
        TimeSheetIsExecutedInTestRun: false;
        TimeSheetIsReleasedOnSave: true;
        TimeSheetRecord?: string;
      };

      type PostTimeSheetGeneralDelete = {
        TimeSheetOperation: 'D';
        TimeSheetRecord: string;
        PersonWorkAgreement: string;
        TimeSheetIsReleasedOnSave: true;
      };

      type PostTimeSheetGeneralRow =
        PostTimeSheetGeneralCreateOrUpdate | PostTimeSheetGeneralDelete;

      const resolveTimesheetComponent = (
        sapCore: Ui5Core,
      ): Ui5TimesheetComponentLike | undefined => {
        const totalsComponent = sapCore.byId?.(
          'application-timesheet-my-component---idDetailTotals',
        );
        if (totalsComponent?.getModel) {
          return totalsComponent;
        }

        return sapCore.byId?.('application-timesheet-my-component---idDetail');
      };

      const getUi5ProjectsModelData = (
        targetWindow: Window,
      ): SapProjectsModelData | null => {
        const sapCore = getUi5Core(targetWindow);
        if (!sapCore?.byId) {
          return null;
        }

        const timesheetComponent = resolveTimesheetComponent(sapCore);
        const projectsModel = timesheetComponent?.getModel?.('projectsmodel');
        return projectsModel?.getData?.() ?? null;
      };

      const getMonthData = (): SapTimesheetDayEntry[] => {
        const preferredFrame = document.querySelector<HTMLIFrameElement>(
          'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
        );
        const timesheetWindow = preferredFrame?.contentWindow ?? window;
        const modelData = getUi5ProjectsModelData(timesheetWindow);
        const currentProject = modelData?.oCurrentProject ?? null;
        return Array.isArray(currentProject?.oTimeSheet)
          ? currentProject.oTimeSheet
          : [];
      };

      const monthData = getMonthData();

      const resolveTimesheetDateValue = (
        isoDate: string,
        modelEntry: SapTimesheetDayEntry,
      ): string => {
        if (Number.isFinite(modelEntry.Date)) {
          return `/Date(${Math.trunc(modelEntry.Date)})/`;
        }

        const dateParts = parseIsoDate(isoDate);
        return `/Date(${Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day)})/`;
      };

      const callPostTimesheet = (
        postModel: ODataModelLike,
        urlParameters: Record<string, string>,
      ): Promise<void> =>
        new Promise((resolve, reject) => {
          postModel.callFunction?.('/postTimeSheet', {
            method: 'POST',
            urlParameters,
            success: () => resolve(),
            error: (error) => reject(error),
          });
        });

      const refreshTotalsModels = (
        controller: TotalsRefreshControllerLike | null,
      ): void => {
        try {
          controller?._refreshTotalsModels?.();
        } catch {
          // Keep submission success intact if SAP refresh hook is unavailable or throws.
        }
      };

      const extractErrorMessage = (error: unknown): string => {
        let errorMessage = '';
        if (error instanceof Error && error.message) {
          errorMessage += error.message;
        }

        if (typeof error === 'object' && error !== null) {
          const responseText = (error as { responseText?: unknown })
            .responseText;
          if (typeof responseText === 'string' && responseText.length > 0) {
            errorMessage += '' + responseText;
          }

          const body = (error as { body?: unknown }).body;
          if (typeof body === 'string' && body.length > 0) {
            errorMessage += '' + body;
          }
        }

        return errorMessage.trim() || 'Posten van timesheet uren is mislukt.';
      };

      const isSapGeneralHours = (
        target: SapProject | SapGeneralHours,
      ): target is SapGeneralHours => {
        return Object.prototype.hasOwnProperty.call(
          target,
          'TimeSheetTaskType',
        );
      };

      try {
        const preferredFrame = document.querySelector<HTMLIFrameElement>(
          'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
        );
        const timesheetWindow = preferredFrame?.contentWindow ?? window;
        const sapCore = getUi5Core(timesheetWindow);
        if (!sapCore?.byId) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error: 'sap.ui.getCore is niet beschikbaar in de pagina-context.',
          };
        }

        const timesheetComponent = resolveTimesheetComponent(sapCore);
        const projectsModel = timesheetComponent?.getModel?.(
          'projectsmodel',
        ) as Ui5ProjectsDataModelLike | null;
        const projectsModelData = projectsModel?.getData?.() ?? null;
        if (!projectsModelData) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error: 'ProjectsModel data kon niet worden gelezen via UI5.',
          };
        }

        const currentProject: SapProject | SapGeneralHours | null =
          projectsModelData.oCurrentProject ?? null;
        if (!currentProject) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error: 'Geen actief project geselecteerd in SAP.',
          };
        }

        const monthData = Array.isArray(currentProject.oTimeSheet)
          ? currentProject.oTimeSheet
          : [];
        if (monthData.length === 0) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error: 'Geen maandgegevens beschikbaar voor autofill in SAP.',
          };
        }

        const postModel =
          timesheetComponent?.getModel?.() as ODataModelLike | null;
        if (!postModel?.callFunction) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error:
              'SAP OData model ondersteunt postTimeSheet niet in deze context.',
          };
        }

        const userDetail: SapUserDetail | undefined =
          projectsModelData.UserDetail;
        const personWorkAgreement = (
          userDetail?.PersonWorkAgreement ?? ''
        ).trim();
        const personWorkAgreementExternalID =
          (userDetail?.PersonWorkAgreementExternalID ?? '').trim() ||
          (userDetail?.PersonExternalID ?? '').trim();
        const companyCode = (userDetail?.CompanyCode ?? '').trim();
        const controllingArea = (userDetail?.ControllingArea ?? '').trim();
        const costCenter = (userDetail?.CostCenter ?? '').trim();

        if (
          !personWorkAgreement ||
          !personWorkAgreementExternalID ||
          !companyCode
        ) {
          return {
            appliedDates: [],
            failedDates: args.entries.map((entry) => entry.date),
            submissionAttempted: false,
            submissionConfirmed: false,
            error:
              'Kan vereiste SAP identificatievelden niet bepalen voor postTimeSheet.',
          };
        }

        const isGeneralHours = isSapGeneralHours(currentProject);
        const projectDefaults = isGeneralHours
          ? null
          : {
              activityType: (
                currentProject.EngagementProjectResource ?? ''
              ).trim(),
              wbsElement: (currentProject.WorkPackage ?? '').trim(),
              purchaseOrder:
                (currentProject.PurchaseOrderCalculated ?? '').trim() ||
                (currentProject.PurchaseOrder ?? '').trim(),
              purchaseOrderItem:
                (currentProject.PurchaseOrderItemCalculated ?? '').trim() ||
                (currentProject.PurchaseOrderItem ?? '').trim() ||
                '00000',
              billingControlCategory: (
                currentProject.BillingControlCategory ?? ''
              ).trim(),
            };
        const generalHoursTaskType = isGeneralHours
          ? (currentProject.TimeSheetTaskType ?? '').trim()
          : '';

        const failedDates: string[] = [];
        const appliedDates: string[] = [];
        const generalRows: PostTimeSheetGeneralRow[] = [];

        for (const entry of args.entries) {
          if (!Number.isFinite(entry.hours) || entry.hours < 0) {
            failedDates.push(entry.date);
            continue;
          }

          if (isNonWritableDayRow(entry.date, entry.hours)) {
            failedDates.push(entry.date);
            continue;
          }

          const dayEntry = getModelDataForDate(entry.date);
          if (!dayEntry) {
            failedDates.push(entry.date);
            continue;
          }

          const existingFullTimeEntry: SapTimesheetRecordedEntry | undefined =
            dayEntry.FullTime_Entries[0];
          const isDeleteOperation = entry.hours === 0;

          if (isDeleteOperation) {
            if (!existingFullTimeEntry) {
              // Zero hours on an empty day is a no-op.
              continue;
            }

            if (!existingFullTimeEntry.TimeSheetRecord?.trim()) {
              failedDates.push(entry.date);
              continue;
            }

            generalRows.push({
              TimeSheetOperation: 'D',
              TimeSheetRecord: existingFullTimeEntry.TimeSheetRecord,
              PersonWorkAgreement: (
                existingFullTimeEntry.PersonWorkAgreement ?? personWorkAgreement
              ).trim(),
              TimeSheetIsReleasedOnSave: true,
            });
            appliedDates.push(entry.date);
            continue;
          }

          const operation: 'C' | 'U' = existingFullTimeEntry ? 'U' : 'C';
          if (
            operation === 'U' &&
            !existingFullTimeEntry?.TimeSheetRecord?.trim()
          ) {
            failedDates.push(entry.date);
            continue;
          }

          const timeSheetDataFields: PostTimeSheetGeneralCreateOrUpdate['TimeSheetDataFields'] =
            isGeneralHours
              ? {
                  ControllingArea: controllingArea || 'A000',
                  SenderCostCenter: '',
                  ReceiverCostCenter:
                    operation === 'U' ? costCenter : undefined,
                  ActivityType: '',
                  WBSElement: '',
                  TimeSheetTaskType: generalHoursTaskType,
                  TimeSheetTaskLevel: 'NONE',
                  TimeSheetTaskComponent: 'WORK',
                  TimeSheetNote: (
                    existingFullTimeEntry?.TimeSheetDataFields?.TimeSheetNote ??
                    ''
                  ).trim(),
                  RecordedHours: normalizeNumberString(entry.hours),
                  RecordedQuantity: normalizeNumberString(entry.hours),
                  HoursUnitOfMeasure:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.HoursUnitOfMeasure ?? ''
                    ).trim() || 'H',
                  TimeSheetOvertimeCategory: (
                    existingFullTimeEntry?.TimeSheetDataFields
                      ?.TimeSheetOvertimeCategory ?? ''
                  ).trim(),
                }
              : {
                  ControllingArea:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.ControllingArea ?? ''
                    ).trim() ||
                    controllingArea ||
                    'A000',
                  SenderCostCenter:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.SenderCostCenter ?? ''
                    ).trim() || costCenter,
                  ReceiverCostCenter: (
                    existingFullTimeEntry?.TimeSheetDataFields
                      ?.ReceiverCostCenter ?? ''
                  ).trim(),
                  ActivityType:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.ActivityType ?? ''
                    ).trim() ||
                    projectDefaults?.activityType ||
                    '',
                  WBSElement:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields?.WBSElement ??
                      ''
                    ).trim() ||
                    projectDefaults?.wbsElement ||
                    '',
                  TimeSheetTaskType: '',
                  TimeSheetTaskLevel: '',
                  TimeSheetTaskComponent: '',
                  TimeSheetNote: (
                    existingFullTimeEntry?.TimeSheetDataFields?.TimeSheetNote ??
                    ''
                  ).trim(),
                  RecordedHours: normalizeNumberString(entry.hours),
                  PurchaseOrder:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.PurchaseOrder ?? ''
                    ).trim() || projectDefaults?.purchaseOrder,
                  PurchaseOrderItem:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.PurchaseOrderItem ?? ''
                    ).trim() || projectDefaults?.purchaseOrderItem,
                  RecordedQuantity: normalizeNumberString(entry.hours),
                  HoursUnitOfMeasure:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.HoursUnitOfMeasure ?? ''
                    ).trim() || 'H',
                  TimeSheetOvertimeCategory: (
                    existingFullTimeEntry?.TimeSheetDataFields
                      ?.TimeSheetOvertimeCategory ?? ''
                  ).trim(),
                  BillingControlCategory:
                    (
                      existingFullTimeEntry?.TimeSheetDataFields
                        ?.BillingControlCategory ?? ''
                    ).trim() || projectDefaults?.billingControlCategory,
                };

          const row: PostTimeSheetGeneralCreateOrUpdate = {
            TimeSheetDataFields: timeSheetDataFields,
            CompanyCode: companyCode,
            TimeSheetOperation: operation,
            PersonWorkAgreement:
              operation === 'U'
                ? (existingFullTimeEntry?.PersonWorkAgreement ?? '').trim()
                : '',
            TimeSheetDate: resolveTimesheetDateValue(entry.date, dayEntry),
            TimeSheetStatus:
              (existingFullTimeEntry?.TimeSheetStatus ?? '').trim() || '20',
            TimeSheetIsExecutedInTestRun: false,
            TimeSheetIsReleasedOnSave: true,
          };

          if (operation === 'U') {
            row.TimeSheetRecord = existingFullTimeEntry?.TimeSheetRecord;
          }

          generalRows.push(row);
          appliedDates.push(entry.date);
        }

        const submissionAttempted = generalRows.length > 0;
        if (generalRows.length > 0) {
          try {
            await callPostTimesheet(postModel, {
              CompanyCode: companyCode,
              PersonWorkAgreement: personWorkAgreement,
              PersonWorkAgreementExternalID: personWorkAgreementExternalID,
              payload: JSON.stringify({
                v_General: generalRows,
                v_StandBy: [],
                v_reversal: { type: 'internal', documents: [] },
              }),
            });
            // SAP exposes this private hook on the controller to refresh model totals/month data in-page.
            const timesheetController =
              timesheetComponent?.getController?.() ?? null;
            refreshTotalsModels(timesheetController);
          } catch (error) {
            return {
              appliedDates: [],
              failedDates: args.entries.map((entry) => entry.date),
              submissionAttempted,
              submissionConfirmed: false,
              error: extractErrorMessage(error),
            };
          }
        }

        return {
          appliedDates,
          failedDates,
          submissionAttempted,
          submissionConfirmed: submissionAttempted,
        };
      } catch (error) {
        return {
          appliedDates: [],
          failedDates: args.entries.map((entry) => entry.date),
          submissionAttempted: false,
          submissionConfirmed: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    };

    let result: Ui5AutofillResult;
    try {
      result = await runAutofill();
    } catch (error) {
      result = {
        appliedDates: [],
        failedDates: args.entries.map((entry) => entry.date),
        submissionAttempted: false,
        submissionConfirmed: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    if (args.highlightToken) {
      try {
        const render = lifecycleWindow.__subHighlightRenderer__;
        if (!render) {
          return {
            ...result,
            highlightError: 'Timesheetmarkeringen zijn niet beschikbaar.',
          };
        }
        const highlighted = render({
          token: args.highlightToken,
          appliedDates: result.error ? [] : result.appliedDates,
          failedDates: result.error
            ? args.entries.map((entry) => entry.date)
            : result.failedDates,
        });
        if (!highlighted.success) {
          return {
            ...result,
            highlightError:
              highlighted.error ??
              'Timesheetmarkeringen konden niet worden toegepast.',
          };
        }
      } catch (error) {
        return {
          ...result,
          highlightError:
            error instanceof Error
              ? error.message
              : 'Timesheetmarkeringen konden niet worden toegepast.',
        };
      }
    }
    return result;
  }
  lifecycleWindow.__subScheduleAutofill__ = ui5MainWorldAutofill;
  return true;
}
