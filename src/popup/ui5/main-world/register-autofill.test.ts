import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ui5MainWorldRegisterAutofill,
  type Ui5AutofillArgs,
  type Ui5AutofillResult,
} from './register-autofill';
import {
  baseDay,
  createGeneralHours,
  createProject,
  createProjectsModelData,
  installAutofillContext,
} from './main-world.test-helpers';

function ui5MainWorldAutofill(
  args: Ui5AutofillArgs,
): Promise<Ui5AutofillResult> {
  ui5MainWorldRegisterAutofill();
  const page = window as Window & {
    __subScheduleAutofill__?: (
      args: Ui5AutofillArgs,
    ) => Promise<Ui5AutofillResult>;
  };
  return page.__subScheduleAutofill__!(args);
}

beforeEach(() => {
  delete (window as Window & { sap?: unknown }).sap;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('ui5MainWorldAutofill', () => {
  it('returns a clear error when sap.ui.getCore is unavailable', async () => {
    delete (window as Window & { sap?: unknown }).sap;

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'sap.ui.getCore is niet beschikbaar in de pagina-context.',
    });
  });
});

describe('ui5MainWorldAutofill', () => {
  it('returns a clear error when month data is unavailable', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([]),
      }),
      vi.fn(),
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'Geen maandgegevens beschikbaar voor autofill in SAP.',
    });
  });

  it('returns an error when no current project is selected in SAP', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: null,
      }),
      vi.fn(),
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'Geen actief project geselecteerd in SAP.',
    });
  });

  it('returns an error when projectsModel data cannot be read', async () => {
    installAutofillContext(null, vi.fn());

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'ProjectsModel data kon niet worden gelezen via UI5.',
    });
  });

  it('creates a postTimeSheet row for a valid create operation', async () => {
    const callFunctionSpy = vi.fn((path: string, params: any) => {
      expect(path).toBe('/postTimeSheet');
      params.success?.();
    });
    const refreshSpy = vi.fn();

    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([baseDay('2026-05-01')], {
          BillingControlCategory: 'BC01',
        }),
      }),
      callFunctionSpy,
      refreshSpy,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: ['2026-05-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
    });

    const payload = JSON.parse(
      callFunctionSpy.mock.calls[0][1].urlParameters.payload,
    ) as { v_General: Array<any> };
    expect(payload.v_General[0]).toMatchObject({
      CompanyCode: '1000',
      TimeSheetOperation: 'C',
      PersonWorkAgreement: '',
      TimeSheetDate: `/Date(${new Date('2026-05-01').getTime()})/`,
      TimeSheetStatus: '20',
      TimeSheetIsExecutedInTestRun: false,
      TimeSheetIsReleasedOnSave: true,
      TimeSheetDataFields: {
        ControllingArea: 'A000',
        SenderCostCenter: '90392131',
        ReceiverCostCenter: '',
        ActivityType: 'T001',
        WBSElement: 'ZMOCK_001.1.1',
        TimeSheetTaskType: '',
        TimeSheetTaskLevel: '',
        TimeSheetTaskComponent: '',
        TimeSheetNote: '',
        RecordedHours: '8',
        PurchaseOrder: '',
        PurchaseOrderItem: '00000',
        RecordedQuantity: '8',
        HoursUnitOfMeasure: 'H',
        TimeSheetOvertimeCategory: '',
        BillingControlCategory: 'BC01',
      },
    });
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it('returns detailed error context when postTimeSheet fails', async () => {
    const callFunctionSpy = vi.fn((_path: string, params: any) => {
      const err = new Error('Network failed') as Error & {
        responseText?: string;
        body?: string;
      };
      err.responseText = ' SAP backend';
      err.body = ' body payload';
      params.error?.(err);
    });

    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([baseDay('2026-05-01')]),
      }),
      callFunctionSpy,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: true,
      submissionConfirmed: false,
      error: 'Network failed SAP backend body payload',
    });
  });

  it('treats zero hours on an empty day as a no-op', async () => {
    const callFunctionSpy = vi.fn();
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([baseDay('2026-05-02')]),
      }),
      callFunctionSpy,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-02', hours: 0 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: [],
      submissionAttempted: false,
      submissionConfirmed: false,
    });
    expect(callFunctionSpy).not.toHaveBeenCalled();
  });

  it('fails a day where the requested hours exceed day availability', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([
          baseDay('2026-05-01', { AvailabilityInHours: 480 }),
        ]),
      }),
      vi.fn(),
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 9 }],
    });

    expect(result.failedDates).toEqual(['2026-05-01']);
    expect(result.appliedDates).toEqual([]);
    expect(result.submissionAttempted).toBe(false);
  });

  it('fails a day with negative or non-finite hours', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([
          baseDay('2026-05-01'),
          baseDay('2026-05-02'),
        ]),
      }),
      vi.fn(),
    );

    const negativeResult = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: -1 }],
    });
    expect(negativeResult.failedDates).toEqual(['2026-05-01']);

    const nanResult = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-02', hours: Number.NaN }],
    });
    expect(nanResult.failedDates).toEqual(['2026-05-02']);
  });

  it('returns an error when required SAP identification fields are missing', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        UserDetail: {
          PersonWorkAgreement: '',
          PersonWorkAgreementExternalID: '',
          CompanyCode: '',
        },
        oCurrentProject: createProject([baseDay('2026-05-01')]),
      }),
      vi.fn(),
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error:
        'Kan vereiste SAP identificatievelden niet bepalen voor postTimeSheet.',
    });
  });

  it('returns an error when the OData model does not support postTimeSheet', async () => {
    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createProject([baseDay('2026-05-01')]),
      }),
      undefined,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-01'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'SAP OData model ondersteunt postTimeSheet niet in deze context.',
    });
  });

  it('populates TimeSheetTaskType for general-hours entries', async () => {
    const callFunctionSpy = vi.fn((path: string, params: any) => {
      expect(path).toBe('/postTimeSheet');
      params.success?.();
    });

    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createGeneralHours([baseDay('2026-05-01')]),
      }),
      callFunctionSpy,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-05-01', hours: 8 }],
    });

    expect(result).toEqual({
      appliedDates: ['2026-05-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
    });

    // Verify that the general-hours task type is populated in the posting
    const payload = JSON.parse(
      callFunctionSpy.mock.calls[0][1].urlParameters.payload,
    ) as { v_General: Array<any> };
    expect(payload.v_General[0]).toMatchObject({
      CompanyCode: '1000',
      TimeSheetOperation: 'C',
      PersonWorkAgreement: '',
      TimeSheetDate: `/Date(${new Date('2026-05-01').getTime()})/`,
      TimeSheetStatus: '20',
      TimeSheetIsExecutedInTestRun: false,
      TimeSheetIsReleasedOnSave: true,
      TimeSheetDataFields: {
        ControllingArea: 'A000',
        SenderCostCenter: '',
        ActivityType: '',
        WBSElement: '',
        TimeSheetTaskType: 'MISC',
        TimeSheetTaskLevel: 'NONE',
        TimeSheetTaskComponent: 'WORK',
        TimeSheetNote: '',
        RecordedHours: '8',
        RecordedQuantity: '8',
        HoursUnitOfMeasure: 'H',
        TimeSheetOvertimeCategory: '',
      },
    });
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'ReceiverCostCenter',
    );
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'PurchaseOrder',
    );
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'PurchaseOrderItem',
    );
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'BillingControlCategory',
    );
  });

  it('handles general-hours update with existing task type preservation', async () => {
    const callFunctionSpy = vi.fn((path: string, params: any) => {
      expect(path).toBe('/postTimeSheet');
      params.success?.();
    });
    const existingEntry = baseDay('2026-04-01', {
      AvailabilityInHours: 480,
      FullTime_Entries: [
        {
          TimeSheetRecord: 'RECORD-001',
          PersonWorkAgreement: 'PWA-001',
          TimeSheetDataFields: {
            TimeSheetTaskType: 'MISC',
            ControllingArea: 'A000',
            SenderCostCenter: 'CC001',
            ReceiverCostCenter: '',
            ActivityType: '',
            WBSElement: '',
            TimeSheetTaskLevel: '',
            TimeSheetTaskComponent: '',
            TimeSheetNote: '',
            PurchaseOrder: '',
            PurchaseOrderItem: '00000',
            RecordedHours: '8.00',
            RecordedQuantity: '8.000',
            HoursUnitOfMeasure: 'H',
            TimeSheetOvertimeCategory: '',
            BillingControlCategory: '',
          },
          TimeSheetStatus: '',
        },
      ],
    });

    installAutofillContext(
      createProjectsModelData({
        oMonth: 4,
        oCurrentProject: createGeneralHours([existingEntry]),
      }),
      callFunctionSpy,
    );

    const result = await ui5MainWorldAutofill({
      entries: [{ date: '2026-04-01', hours: 6 }],
    });

    expect(result).toEqual({
      appliedDates: ['2026-04-01'],
      failedDates: [],
      submissionAttempted: true,
      submissionConfirmed: true,
    });

    // Verify the update operation with the general-hours field shape.
    const payload = JSON.parse(
      callFunctionSpy.mock.calls[0][1].urlParameters.payload,
    ) as { v_General: Array<any> };
    expect(payload.v_General[0]).toMatchObject({
      CompanyCode: '1000',
      TimeSheetOperation: 'U',
      PersonWorkAgreement: 'PWA-001',
      TimeSheetDate: `/Date(${Date.UTC(2026, 3, 1)})/`,
      TimeSheetStatus: '20',
      TimeSheetIsExecutedInTestRun: false,
      TimeSheetIsReleasedOnSave: true,
      TimeSheetRecord: 'RECORD-001',
      TimeSheetDataFields: {
        ControllingArea: 'A000',
        SenderCostCenter: '',
        ReceiverCostCenter: '90392131',
        ActivityType: '',
        WBSElement: '',
        TimeSheetTaskType: 'MISC',
        TimeSheetTaskLevel: 'NONE',
        TimeSheetTaskComponent: 'WORK',
        TimeSheetNote: '',
        RecordedHours: '6',
        RecordedQuantity: '6',
        HoursUnitOfMeasure: 'H',
        TimeSheetOvertimeCategory: '',
      },
    });
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'PurchaseOrder',
    );
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'PurchaseOrderItem',
    );
    expect(payload.v_General[0].TimeSheetDataFields).not.toHaveProperty(
      'BillingControlCategory',
    );
  });
});
