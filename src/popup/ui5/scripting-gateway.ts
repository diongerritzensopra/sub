/**
 * UI5 scripting bridges.
 *
 * Injects MAIN-world functions into the SAP page and coordinates their results.
 */

import type { TimesheetSnapshot } from '../../shared/types';
import type { Ui5AutofillResult } from './main-world/register-autofill';
import type { Ui5SnapshotReadResult } from './main-world/read-snapshot';
import { ui5MainWorldReadSnapshot } from './main-world/read-snapshot';
import { ui5MainWorldRegisterAutofill } from './main-world/register-autofill';
import { ui5MainWorldRegisterHighlightRenderer } from './main-world/register-highlight-renderer';
import {
  type HighlightLifecycleArgs,
  type HighlightLifecycleResult,
  ui5MainWorldScheduleApplyLifecycle,
} from './main-world/schedule-apply-lifecycle';
import {
  ui5MainWorldApplySchedule,
  type Ui5PageApplyArgs,
} from './main-world/schedule-apply';

export async function manageScheduleApplyLifecycleViaUi5(
  tabId: number,
  args: HighlightLifecycleArgs,
): Promise<HighlightLifecycleResult> {
  const invoke = async (
    operation: HighlightLifecycleArgs,
  ): Promise<HighlightLifecycleResult> => {
    const [result] = await chrome.scripting.executeScript<
      HighlightLifecycleArgs[],
      HighlightLifecycleResult
    >({
      target: { tabId },
      world: 'MAIN',
      func: ui5MainWorldScheduleApplyLifecycle,
      args: [operation],
    });
    return (
      result?.result ?? {
        success: false,
        error: 'Markeringen leverden geen levenscyclusresultaat op.',
      }
    );
  };
  let token: string | undefined;
  try {
    const initial = await invoke(args);
    if (args.operation !== 'begin' || !initial.success || !initial.token) {
      return initial;
    }
    token = initial.token;
    if (args.operation === 'begin') {
      const [autofillRegistration] = await chrome.scripting.executeScript<
        [],
        boolean
      >({
        target: { tabId },
        world: 'MAIN',
        func: ui5MainWorldRegisterAutofill,
        args: [],
      });
      if (autofillRegistration?.result !== true) {
        throw new Error('SAP autofill kon niet worden voorbereid.');
      }
      const [rendererRegistration] = await chrome.scripting.executeScript<
        [],
        boolean
      >({
        target: { tabId },
        world: 'MAIN',
        func: ui5MainWorldRegisterHighlightRenderer,
        args: [],
      });
      if (rendererRegistration?.result !== true) {
        throw new Error('Markeringen konden niet worden voorbereid.');
      }
    }
    const active = await invoke({ operation: 'is-active', token });
    return active.success && !active.stale ? initial : active;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Markeringen konden niet worden bijgehouden.';
    if (token) {
      try {
        const cancellation = await invoke({ operation: 'cancel', token });
        if (cancellation.stale) {
          return { success: true, stale: true };
        }
        if (!cancellation.success) {
          return {
            success: false,
            error: `${message} ${cancellation.error ?? 'Markeringen konden niet worden gestopt.'}`,
          };
        }
      } catch (cancelError) {
        return {
          success: false,
          error: `${message} ${cancelError instanceof Error ? cancelError.message : 'Markeringen konden niet worden gestopt.'}`,
        };
      }
    }
    return {
      success: false,
      error: message,
    };
  }
}

export async function applyScheduleInPageViaUi5(
  tabId: number,
  args: Ui5PageApplyArgs,
): Promise<Ui5AutofillResult> {
  const [result] = await chrome.scripting.executeScript<
    Ui5PageApplyArgs[],
    Promise<Ui5AutofillResult>
  >({
    target: { tabId },
    world: 'MAIN',
    func: ui5MainWorldApplySchedule,
    args: [args],
  });
  if (!result?.result) {
    throw new Error('SAP schema toepassen leverde geen resultaat op.');
  }
  return result.result;
}

export async function readTimesheetSnapshotViaUi5(
  tabId: number,
): Promise<TimesheetSnapshot> {
  const [result] = await chrome.scripting.executeScript<
    [],
    Ui5SnapshotReadResult
  >({
    target: { tabId },
    world: 'MAIN',
    func: ui5MainWorldReadSnapshot,
    args: [],
  });

  const payload = result?.result;
  if (!payload?.success || !payload.snapshot) {
    throw new Error(
      payload?.error ?? 'UI5 snapshot leverde geen resultaat op.',
    );
  }

  return payload.snapshot;
}
