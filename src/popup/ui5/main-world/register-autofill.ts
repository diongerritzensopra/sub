import type {
  SapGeneralHours,
  SapProject,
  SapProjectsModelData,
  SapTimesheetDayEntry,
  SapTimesheetRecordedEntry,
  SapUserDetail,
} from '../../../shared/types';
import type { HighlightLifecycleState } from './schedule-apply-lifecycle';
import type {
  Ui5HighlightArgs,
  Ui5HighlightResult,
} from './register-highlight-renderer';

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
