import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimesheetSnapshot } from '../../shared/types';
import {
  applyScheduleInPageViaUi5,
  manageScheduleApplyLifecycleViaUi5,
  readTimesheetSnapshotViaUi5,
} from './scripting-gateway';

const mockExecuteScript = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();

  globalThis.chrome = {
    scripting: {
      executeScript: mockExecuteScript,
    },
  } as unknown as typeof chrome;
});

describe('manageScheduleApplyLifecycleViaUi5', () => {
  const expected = {
    month: 5,
    year: 2026,
    targetType: 'project' as const,
    targetCode: 'P1',
  };

  it('registers the token before installing callbacks and checks it afterward', async () => {
    mockExecuteScript
      .mockResolvedValueOnce([{ result: { success: true, token: 'token' } }])
      .mockResolvedValueOnce([{ result: true }])
      .mockResolvedValueOnce([{ result: true }])
      .mockResolvedValueOnce([{ result: { success: true } }]);

    await expect(
      manageScheduleApplyLifecycleViaUi5(99, { operation: 'begin', expected }),
    ).resolves.toEqual({ success: true, token: 'token' });
    expect(
      mockExecuteScript.mock.calls.map(([call]) => call.func.name),
    ).toEqual([
      'ui5MainWorldScheduleApplyLifecycle',
      'ui5MainWorldRegisterAutofill',
      'ui5MainWorldRegisterHighlightRenderer',
      'ui5MainWorldScheduleApplyLifecycle',
    ]);
    expect(mockExecuteScript.mock.calls[3][0].args).toEqual([
      { operation: 'is-active', token: 'token' },
    ]);
    expect(mockExecuteScript.mock.calls[1][0]).toMatchObject({
      target: { tabId: 99 },
      world: 'MAIN',
      args: [],
    });
    expect(mockExecuteScript.mock.calls[2][0]).toMatchObject({
      target: { tabId: 99 },
      world: 'MAIN',
      args: [],
    });
  });

  it('does not restart an apply invalidated while callbacks are being installed', async () => {
    mockExecuteScript
      .mockResolvedValueOnce([{ result: { success: true, token: 'token' } }])
      .mockResolvedValueOnce([{ result: true }])
      .mockResolvedValueOnce([{ result: true }])
      .mockResolvedValueOnce([{ result: { success: true, stale: true } }]);

    await expect(
      manageScheduleApplyLifecycleViaUi5(99, { operation: 'begin', expected }),
    ).resolves.toEqual({ success: true, stale: true });
  });

  it.each([
    ['autofill', [], 'SAP autofill kon niet worden voorbereid.'],
    [
      'renderer',
      [{ result: true }],
      'Markeringen konden niet worden voorbereid.',
    ],
  ])(
    'cancels the token if %s registration returns no result',
    async (_name, firstResults, error) => {
      mockExecuteScript.mockResolvedValueOnce([
        { result: { success: true, token: 'token' } },
      ]);
      if (firstResults.length > 0) {
        mockExecuteScript.mockResolvedValueOnce(firstResults);
      }
      mockExecuteScript
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ result: { success: true } }]);

      await expect(
        manageScheduleApplyLifecycleViaUi5(99, {
          operation: 'begin',
          expected,
        }),
      ).resolves.toEqual({ success: false, error });
      expect(mockExecuteScript.mock.calls.at(-1)?.[0].args).toEqual([
        { operation: 'cancel', token: 'token' },
      ]);
    },
  );

  it('cancels the token and reports a registration injection failure', async () => {
    mockExecuteScript
      .mockResolvedValueOnce([{ result: { success: true, token: 'token' } }])
      .mockResolvedValueOnce([{ result: true }])
      .mockRejectedValueOnce(new Error('Tab unavailable'))
      .mockResolvedValueOnce([{ result: { success: true } }]);

    await expect(
      manageScheduleApplyLifecycleViaUi5(99, { operation: 'begin', expected }),
    ).resolves.toEqual({ success: false, error: 'Tab unavailable' });
    expect(mockExecuteScript.mock.calls.at(-1)?.[0].args).toEqual([
      { operation: 'cancel', token: 'token' },
    ]);
  });
});

describe('applyScheduleInPageViaUi5', () => {
  const args = {
    token: 'token',
    destinationUrl: 'https://example.test/site#timesheet-my?/5/2026/project/P1',
    entries: [
      { date: '2026-05-10', hours: 0 },
      { date: '2026-05-11', hours: 8 },
    ],
    scheduleContext: {
      schedule: {
        id: 's1',
        label: 'Schema',
        target: {
          targetType: 'project' as const,
          targetCode: 'P1',
          targetLabel: 'P1',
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
      },
      month: 5,
      year: 2026,
    },
  };

  it('injects the guarded page apply and returns its result', async () => {
    const outcome = {
      appliedDates: ['2026-05-11'],
      failedDates: ['2026-05-10'],
      submissionAttempted: true,
      submissionConfirmed: false,
    };
    mockExecuteScript.mockResolvedValueOnce([{ result: outcome }]);

    await expect(applyScheduleInPageViaUi5(99, args)).resolves.toEqual(outcome);
    expect(mockExecuteScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 99 },
        world: 'MAIN',
        func: expect.objectContaining({ name: 'ui5MainWorldApplySchedule' }),
        args: [args],
      }),
    );
  });

  it('throws when the injected page apply returns no result', async () => {
    mockExecuteScript.mockResolvedValueOnce([]);
    await expect(applyScheduleInPageViaUi5(99, args)).rejects.toThrow(
      'SAP schema toepassen leverde geen resultaat op.',
    );
  });
});

describe('readTimesheetSnapshotViaUi5', () => {
  it('returns snapshot when payload is successful', async () => {
    const snapshot: TimesheetSnapshot = {
      month: 5,
      year: 2026,
      targets: [
        {
          targetType: 'project',
          targetCode: 'ZMOCK_001.1.1',
          targetLabel: 'Mockproject',
        },
      ],
      currentProjectCode: 'ZMOCK_001.1.1',
      totals: { worked: 120, toBePerformed: 160 },
      sapStatus: 'editable',
    };
    mockExecuteScript.mockResolvedValueOnce([
      {
        documentId: 'doc',
        frameId: 0,
        result: {
          success: true,
          snapshot,
        },
      },
    ]);

    const result = await readTimesheetSnapshotViaUi5(99);

    expect(result).toEqual(snapshot);
  });

  it('throws payload error when snapshot read is unsuccessful', async () => {
    mockExecuteScript.mockResolvedValueOnce([
      {
        documentId: 'doc',
        frameId: 0,
        result: {
          success: false,
          error: 'UI5 snapshot faalde',
        },
      },
    ]);

    await expect(readTimesheetSnapshotViaUi5(99)).rejects.toThrow(
      'UI5 snapshot faalde',
    );
  });

  it('throws default error when payload is missing', async () => {
    mockExecuteScript.mockResolvedValueOnce([]);

    await expect(readTimesheetSnapshotViaUi5(99)).rejects.toThrow(
      'UI5 snapshot leverde geen resultaat op.',
    );
  });
});
