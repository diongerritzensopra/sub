import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimesheetSnapshot } from '../shared/types';
import {
  autofillEntriesViaUi5,
  highlightTimesheetResultsViaUi5,
  readTimesheetSnapshotViaUi5,
} from './ui5-scripting';

const mockExecuteScript = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();

  globalThis.chrome = {
    scripting: {
      executeScript: mockExecuteScript,
    },
  } as unknown as typeof chrome;
});

describe('autofillEntriesViaUi5', () => {
  it('returns the injected autofill result when available', async () => {
    mockExecuteScript.mockResolvedValueOnce([
      {
        documentId: 'doc',
        frameId: 0,
        result: {
          appliedDates: ['2026-05-11'],
          failedDates: ['2026-05-10'],
          submissionAttempted: true,
          submissionConfirmed: false,
        },
      },
    ]);

    const result = await autofillEntriesViaUi5(99, [
      { date: '2026-05-10', hours: 8 },
      { date: '2026-05-11', hours: 8 },
    ]);

    expect(result).toEqual({
      appliedDates: ['2026-05-11'],
      failedDates: ['2026-05-10'],
      submissionAttempted: true,
      submissionConfirmed: false,
    });
  });

  it('returns fallback autofill result with all entry dates when script result is missing', async () => {
    mockExecuteScript.mockResolvedValueOnce([]);

    const result = await autofillEntriesViaUi5(99, [
      { date: '2026-05-10', hours: 8 },
      { date: '2026-05-11', hours: 0 },
    ]);

    expect(result).toEqual({
      appliedDates: [],
      failedDates: ['2026-05-10', '2026-05-11'],
      submissionAttempted: false,
      submissionConfirmed: false,
      error: 'UI5 autofill leverde geen resultaat op.',
    });
  });

  it('returns updated dates reported by the injected autofill function', async () => {
    mockExecuteScript.mockResolvedValueOnce([
      {
        documentId: 'doc',
        frameId: 0,
        result: {
          appliedDates: ['2026-05-11'],
          failedDates: ['2026-05-10'],
          submissionAttempted: true,
          submissionConfirmed: true,
        },
      },
    ]);

    const result = await autofillEntriesViaUi5(99, [
      { date: '2026-05-10', hours: 8 },
      { date: '2026-05-11', hours: 8 },
    ]);

    expect(result.appliedDates).toEqual(['2026-05-11']);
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

describe('highlightTimesheetResultsViaUi5', () => {
  it('passes applied and failed dates to the MAIN-world highlighter', async () => {
    mockExecuteScript.mockResolvedValueOnce([
      {
        documentId: 'doc',
        frameId: 0,
        result: {
          success: true,
          highlightedDates: ['2026-05-11', '2026-05-10'],
          unmatchedDates: [],
        },
      },
    ]);

    const args = {
      appliedDates: ['2026-05-11'],
      failedDates: ['2026-05-10'],
    };
    const result = await highlightTimesheetResultsViaUi5(99, args);

    expect(mockExecuteScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 99 },
        world: 'MAIN',
        args: [args],
      }),
    );
    expect(result).toEqual({
      success: true,
      highlightedDates: ['2026-05-11', '2026-05-10'],
      unmatchedDates: [],
    });
  });

  it('reports all dates unmatched when the injected result is missing', async () => {
    mockExecuteScript.mockResolvedValueOnce([]);

    const result = await highlightTimesheetResultsViaUi5(99, {
      appliedDates: ['2026-05-11'],
      failedDates: ['2026-05-10', '2026-05-11'],
    });

    expect(result).toEqual({
      success: false,
      highlightedDates: [],
      unmatchedDates: ['2026-05-11', '2026-05-10'],
      error: 'UI5 markering leverde geen resultaat op.',
    });
  });

  it('returns an explicit failure when script injection rejects', async () => {
    mockExecuteScript.mockRejectedValueOnce(new Error('Tab unavailable'));

    const result = await highlightTimesheetResultsViaUi5(99, {
      appliedDates: ['2026-05-11'],
      failedDates: ['2026-05-10'],
    });

    expect(result).toEqual({
      success: false,
      highlightedDates: [],
      unmatchedDates: ['2026-05-11', '2026-05-10'],
      error: 'Tab unavailable',
    });
  });
});
