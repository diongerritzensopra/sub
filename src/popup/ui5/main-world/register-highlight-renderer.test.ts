import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ui5MainWorldRegisterHighlightRenderer,
  type Ui5HighlightArgs,
  type Ui5HighlightResult,
} from './register-highlight-renderer';
import {
  appendTimesheetRow,
  baseDay,
  createProject,
  createProjectsModelData,
  installReadSnapshotContext,
} from './main-world.test-helpers';

function ui5MainWorldHighlightResults(
  args: Ui5HighlightArgs,
): Ui5HighlightResult {
  ui5MainWorldRegisterHighlightRenderer();
  const page = window as Window & {
    __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
  };
  return page.__subHighlightRenderer__!(args);
}

beforeEach(() => {
  delete (window as Window & { sap?: unknown }).sap;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('ui5MainWorldHighlightResults', () => {
  const installMayTimesheet = (): void => {
    installReadSnapshotContext(
      createProjectsModelData({
        oMonth: 4,
        oYear: 2026,
        oCurrentProject: createProject([
          baseDay('2026-05-04'),
          baseDay('2026-05-05'),
          baseDay('2026-05-06'),
        ]),
      }),
    );
  };

  it('marks matching hour fields by result and adds non-color cues', () => {
    installMayTimesheet();
    const successRow = appendTimesheetRow(4, 3);
    const failedRow = appendTimesheetRow(5, 4);
    const untouchedRow = appendTimesheetRow(6, 5);

    const result = ui5MainWorldHighlightResults({
      appliedDates: ['2026-05-04'],
      failedDates: ['2026-05-05'],
    });

    expect(result).toEqual({
      success: true,
      highlightedDates: ['2026-05-04', '2026-05-05'],
      unmatchedDates: [],
    });
    expect(
      successRow.hoursInput.getAttribute('data-sub-schedule-apply-result'),
    ).toBe('success');
    expect(
      failedRow.hoursInput.getAttribute('data-sub-schedule-apply-result'),
    ).toBe('failure');
    expect(successRow.hoursInput.value).toBe('04:00');
    expect(failedRow.hoursInput.value).toBe('04:00');
    expect(
      successRow.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]')?.textContent,
    ).toBe('✅');
    expect(
      successRow.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]')
        ?.getAttribute('aria-label'),
    ).toBe('Uren bijgewerkt');
    expect(
      failedRow.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]')?.textContent,
    ).toBe('❌');
    expect(
      failedRow.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]')
        ?.getAttribute('aria-label'),
    ).toBe('Uren niet bijgewerkt');
    expect(
      successRow.otherInput.hasAttribute('data-sub-schedule-apply-result'),
    ).toBe(false);
    expect(
      failedRow.otherInput.hasAttribute('data-sub-schedule-apply-result'),
    ).toBe(false);
    expect(
      untouchedRow.hoursInput.hasAttribute('data-sub-schedule-apply-result'),
    ).toBe(false);
  });

  it('uses SAP theme variables without adding marker backgrounds', () => {
    installMayTimesheet();
    appendTimesheetRow(4, 3);
    appendTimesheetRow(5, 4);

    ui5MainWorldHighlightResults({
      appliedDates: ['2026-05-04'],
      failedDates: ['2026-05-05'],
    });

    const stylesheet = document.getElementById(
      'sub-schedule-apply-result-styles',
    )?.textContent;
    expect(stylesheet).toMatch(
      /input\[data-sub-schedule-apply-result="success"\]\s*\{[^}]*outline:\s*2px solid var\(--sapSuccessColor\)[^}]*background-color:\s*var\(--sapSuccessBackground\)/,
    );
    expect(stylesheet).toMatch(
      /input\[data-sub-schedule-apply-result="failure"\]\s*\{[^}]*outline:\s*2px solid var\(--sapErrorColor\)[^}]*background-color:\s*var\(--sapErrorBackground\)/,
    );
    expect(stylesheet).toMatch(
      /\[data-sub-schedule-apply-result-marker="success"\]\s*\{[^}]*color:\s*var\(--sapSuccessColor\)/,
    );
    expect(stylesheet).toMatch(
      /\[data-sub-schedule-apply-result-marker="failure"\]\s*\{[^}]*color:\s*var\(--sapErrorColor\)/,
    );
    expect(stylesheet).not.toMatch(
      /\[data-sub-schedule-apply-result-marker(?:="(?:success|failure)")?\]\s*\{[^}]*\bbackground(?:-color)?\s*:/,
    );
    expect(stylesheet).toMatch(
      /\[data-sub-schedule-apply-result-marker\]\s*\{[^}]*inset-inline-end:\s*-0\.5em/,
    );
    expect(stylesheet).not.toMatch(/#[\da-f]{3,8}\b/i);
  });

  it('replaces its previous markers and leaves unmatched fields alone', () => {
    installMayTimesheet();
    const firstRow = appendTimesheetRow(4, 3);
    const secondRow = appendTimesheetRow(5, 4);

    ui5MainWorldHighlightResults({
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });
    const result = ui5MainWorldHighlightResults({
      appliedDates: [],
      failedDates: ['2026-05-05', '2026-05-06'],
    });

    expect(
      firstRow.hoursInput.hasAttribute('data-sub-schedule-apply-result'),
    ).toBe(false);
    expect(
      firstRow.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]'),
    ).toBeNull();
    expect(
      secondRow.hoursInput.getAttribute('data-sub-schedule-apply-result'),
    ).toBe('failure');
    expect(result).toEqual({
      success: false,
      highlightedDates: ['2026-05-05'],
      unmatchedDates: ['2026-05-06'],
      error: 'Een of meer timesheetvelden konden niet worden gemarkeerd.',
    });
  });

  it('clears previous markers without requiring a model for an empty result', () => {
    const row = appendTimesheetRow(4, 3);
    row.hoursInput.setAttribute('data-sub-schedule-apply-result', 'success');
    row.hoursInput
      .closest('.sapMTimePicker')
      ?.setAttribute('data-sub-schedule-apply-result-container', 'success');
    row.hoursInput
      .closest('.sapMTimePicker')
      ?.insertAdjacentHTML(
        'beforeend',
        '<span data-sub-schedule-apply-result-marker="success">✅</span>',
      );

    const result = ui5MainWorldHighlightResults({
      appliedDates: [],
      failedDates: [],
    });

    expect(result).toEqual({
      success: true,
      highlightedDates: [],
      unmatchedDates: [],
    });
    expect(row.hoursInput.hasAttribute('data-sub-schedule-apply-result')).toBe(
      false,
    );
    expect(
      row.hoursInput
        .closest('.sapMTimePicker')
        ?.querySelector('[data-sub-schedule-apply-result-marker]'),
    ).toBeNull();
  });

  it('reapplies markers when SAP rerenders a timesheet row', async () => {
    installMayTimesheet();
    const firstRow = appendTimesheetRow(4, 3);
    ui5MainWorldHighlightResults({
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });

    firstRow.hoursInput.closest('tr')?.remove();
    const rerenderedRow = appendTimesheetRow(4, 7);

    await vi.waitFor(() => {
      expect(
        rerenderedRow.hoursInput.getAttribute('data-sub-schedule-apply-result'),
      ).toBe('success');
    });
    ui5MainWorldHighlightResults({ appliedDates: [], failedDates: [] });
  });

  it('reports an unavailable SAP model without marking unrelated fields', () => {
    const row = appendTimesheetRow(4, 3);

    const result = ui5MainWorldHighlightResults({
      appliedDates: ['2026-05-04'],
      failedDates: [],
    });

    expect(result.success).toBe(false);
    expect(result.unmatchedDates).toEqual(['2026-05-04']);
    expect(result.error).toBe(
      'SAP timesheetgegevens konden niet worden gelezen voor markering.',
    );
    expect(row.hoursInput.hasAttribute('data-sub-schedule-apply-result')).toBe(
      false,
    );
  });

  it('reports errors thrown while reading the SAP model', () => {
    installReadSnapshotContext(() => {
      throw new Error('SAP model unavailable');
    });

    expect(
      ui5MainWorldHighlightResults({
        appliedDates: ['2026-05-04'],
        failedDates: [],
      }),
    ).toEqual({
      success: false,
      highlightedDates: [],
      unmatchedDates: [],
      error: 'SAP model unavailable',
    });
  });

  it('cleans up the observer if starting it fails', () => {
    installMayTimesheet();
    appendTimesheetRow(4, 3);
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(() => {
      throw new Error('Observer unavailable');
    });

    expect(
      ui5MainWorldHighlightResults({
        appliedDates: ['2026-05-04'],
        failedDates: [],
      }),
    ).toEqual({
      success: false,
      highlightedDates: ['2026-05-04'],
      unmatchedDates: [],
      error: 'Observer unavailable',
    });
    expect(disconnect).toHaveBeenCalled();
    expect(
      (
        window as Window & {
          __subScheduleApplyResultHighlightState__?: unknown;
        }
      ).__subScheduleApplyResultHighlightState__,
    ).toBeUndefined();
  });
});
