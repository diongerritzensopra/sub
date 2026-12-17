import { describe, expect, it } from 'vitest';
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

describe('MAIN-world registration', () => {
  it('installs both functions without executing them', () => {
    const page = window as Window & {
      __subScheduleAutofill__?: (
        args: Ui5AutofillArgs,
      ) => Promise<Ui5AutofillResult>;
      __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
    };
    const before = document.body.innerHTML;

    expect(ui5MainWorldRegisterAutofill()).toBe(true);
    expect(ui5MainWorldRegisterHighlightRenderer()).toBe(true);
    expect(page.__subScheduleAutofill__).toEqual(expect.any(Function));
    expect(page.__subHighlightRenderer__).toEqual(expect.any(Function));
    expect(document.body.innerHTML).toBe(before);
  });

  it('installs callable operations when each entry point is serialized separately', async () => {
    const page = window as Window & {
      __subScheduleAutofill__?: (
        args: Ui5AutofillArgs,
      ) => Promise<Ui5AutofillResult>;
      __subHighlightRenderer__?: (args: Ui5HighlightArgs) => Ui5HighlightResult;
    };
    expect(
      new Function(
        'window',
        'document',
        `return (${ui5MainWorldRegisterAutofill.toString()})();`,
      )(window, document),
    ).toBe(true);
    expect(
      new Function(
        'window',
        'document',
        `return (${ui5MainWorldRegisterHighlightRenderer.toString()})();`,
      )(window, document),
    ).toBe(true);

    await expect(
      page.__subScheduleAutofill__!({
        entries: [{ date: '2026-05-01', hours: 8 }],
      }),
    ).resolves.toMatchObject({
      failedDates: ['2026-05-01'],
      error: 'sap.ui.getCore is niet beschikbaar in de pagina-context.',
    });
    expect(
      page.__subHighlightRenderer__!({
        appliedDates: ['2026-05-01'],
        failedDates: [],
      }),
    ).toMatchObject({
      success: false,
      unmatchedDates: ['2026-05-01'],
      error: 'SAP timesheetgegevens konden niet worden gelezen voor markering.',
    });
  });
});
