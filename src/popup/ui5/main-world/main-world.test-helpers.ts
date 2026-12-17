import type {
  SapGeneralHours,
  SapProject,
  SapProjectsModelData,
  SapTimesheetDayEntry,
} from '../../../shared/types';

export function baseDay(
  date: string,
  overrides?: Partial<SapTimesheetDayEntry>,
): SapTimesheetDayEntry {
  return {
    Date: new Date(date).getTime(),
    ProjectCode: 'ZMOCK_001.1.1',
    Comment: '',
    FullTime: '00:00',
    Others: '00:00',
    IsWorkingDay: true,
    IsOnLeave: false,
    IsHoliday: false,
    IsWeekEnd: false,
    AvailabilityInHours: 480,
    FullTime_Entries: [],
    Others_Entries: [],
    ...overrides,
  };
}

export function createProject(
  monthData: SapTimesheetDayEntry[] = [],
  overrides: Partial<SapProject> = {},
): SapProject {
  return {
    WorkPackage: 'ZMOCK_001.1.1',
    WorkPackageName: 'Mockproject',
    oTimeSheet: monthData,
    EngagementProjectResource: 'T001',
    CompanyCode: '1000',
    EmploymentInternalID: '40001234',
    BillingControlCategory: '',
    PurchaseOrder: '',
    PurchaseOrderItem: '00000',
    PurchaseOrderCalculated: '',
    PurchaseOrderItemCalculated: '00000',
    ...overrides,
  };
}

export function createGeneralHours(
  monthData: SapTimesheetDayEntry[] = [],
  overrides: Partial<SapGeneralHours> = {},
): SapGeneralHours {
  return {
    TimeSheetTaskType: 'MISC',
    TimeSheetTaskTypeText: 'Commercial hours',
    oTimeSheet: monthData,
    ...overrides,
  };
}

export function createProjectsModelData(
  overrides: Partial<SapProjectsModelData> = {},
): SapProjectsModelData {
  return {
    oMonth: 6,
    oYear: 2026,
    UserDetail: {
      PersonWorkAgreement: '40001234',
      PersonWorkAgreementExternalID: '00045678',
      CompanyCode: '1000',
      ControllingArea: 'A000',
      CostCenter: '90392131',
    },
    oCurrentProject: createProject(),
    oProjects: [createProject()],
    oGeneralHours: [createGeneralHours()],
    oTotals: {
      oStatus: 'U',
      oTotals: {
        totalActualWorkHours: '08:00',
        hoursToBePerformed: '160:00',
        leaveHours: null,
      },
    },
    ...overrides,
  };
}

export function installReadSnapshotContext(
  modelDataOrFactory: unknown | (() => unknown),
): void {
  (window as Window & { sap?: unknown }).sap = {
    ui: {
      getCore: () => ({
        byId: (id: string) => {
          if (id !== 'application-timesheet-my-component---idDetail') {
            return null;
          }

          return {
            getModel: (name?: string) => {
              if (name !== 'projectsmodel') {
                return undefined;
              }

              return {
                getData: () =>
                  typeof modelDataOrFactory === 'function'
                    ? (modelDataOrFactory as () => unknown)()
                    : modelDataOrFactory,
              };
            },
          };
        },
      }),
    },
  };
}

export function installAutofillContext(
  modelData: SapProjectsModelData | null,
  callFunctionSpy?: (path: string, params: any) => void,
  refreshTotalsModelsSpy?: () => void,
): void {
  (window as Window & { sap?: unknown }).sap = {
    ui: {
      getCore: () => ({
        byId: (id: string) => {
          if (id === 'application-timesheet-my-component---idDetailTotals') {
            return null;
          }
          if (id !== 'application-timesheet-my-component---idDetail') {
            return null;
          }

          return {
            getController: () => ({
              _refreshTotalsModels: refreshTotalsModelsSpy,
            }),
            getModel: (name?: string) => {
              if (name === 'projectsmodel') {
                return { getData: () => modelData };
              }

              return callFunctionSpy ? { callFunction: callFunctionSpy } : {};
            },
          };
        },
      }),
    },
  };
}

export function appendTimesheetRow(
  day: number,
  rowIndex: number,
): { hoursInput: HTMLInputElement; otherInput: HTMLInputElement } {
  const row = document.createElement('tr');
  row.id = `__item${rowIndex}-application-timesheet-my-component---idDetail--idMonthTable-${rowIndex}`;
  row.setAttribute('data-sap-ui', row.id);
  row.setAttribute('role', 'row');
  row.innerHTML = `
    <td role="none"></td>
    <td aria-colindex="1"><span class="sapMLabel"><bdi>Wed ${day}</bdi></span></td>
    <td aria-colindex="2"></td>
    <td aria-colindex="3"></td>
    <td aria-colindex="4">
      <div class="sapMTimePicker" id="__picker0-${rowIndex}">
        <input aria-roledescription="Time Input" value="04:00">
      </div>
    </td>
    <td aria-colindex="5">
      <div class="sapMTimePicker" id="__picker1-${rowIndex}">
        <input aria-roledescription="Time Input" value="00:00">
      </div>
    </td>
  `;
  document.body.append(row);

  return {
    hoursInput: row.querySelector<HTMLInputElement>(
      'td[aria-colindex="4"] input',
    )!,
    otherInput: row.querySelector<HTMLInputElement>(
      'td[aria-colindex="5"] input',
    )!,
  };
}
