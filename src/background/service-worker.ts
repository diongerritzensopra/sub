/**
 * Background service worker — MV3 lifecycle, messaging hub, and icon state management.
 *
 * Icon states:
 * - status-no-match (periscope)    — active tab URL does not match SAP My Timesheet
 * - status-loading  (red submarine) — URL matches, SAP busy indicator is visible (data loading)
 * - status-ready    (blue submarine) — URL matches, SAP busy indicator is gone (data ready)
 */

import {
  SAP_TIMESHEET_URL_PATTERN,
  type ScheduleApplyCompletion,
  type ScheduleApplyOutcome,
} from '../shared/types';
import { initBusyStateListener } from '../shared/busy-state';
import {
  isScheduleApplyCompletion,
  isScheduleApplyRequest,
} from '../shared/apply-messages';
import { setCachedStatusMessage } from '../shared/storage';
import { expandWeeklyScheduleToMonthEntries } from '../shared/schedule-expansion';
import {
  applyScheduleInPage,
  buildScheduleApplyStatus,
} from '../popup/schedule-apply';

const busyStateByTabId = new Map<number, boolean>();

const ICON_SETS = {
  noMatch: {
    '16': 'src/assets/icons/status-no-match-16.png',
    '48': 'src/assets/icons/status-no-match-48.png',
    '128': 'src/assets/icons/status-no-match-128.png',
  },
  loading: {
    '16': 'src/assets/icons/status-loading-16.png',
    '48': 'src/assets/icons/status-loading-48.png',
    '128': 'src/assets/icons/status-loading-128.png',
  },
  loaded: {
    '16': 'src/assets/icons/status-ready-16.png',
    '48': 'src/assets/icons/status-ready-48.png',
    '128': 'src/assets/icons/status-ready-128.png',
  },
} as const;

chrome.runtime.onInstalled.addListener(() => {
  console.log('[service-worker] sub installed.');
});

// Initialize busy-state listener for icon management
initBusyStateListener((busy, tabId) => {
  if (tabId === undefined) {
    return;
  }
  busyStateByTabId.set(tabId, busy);
  applyIconForTab(tabId, busy ? ICON_SETS.loading : ICON_SETS.loaded);
});

// Reset icon when switching tabs or navigating away from SAP
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === undefined && changeInfo.url === undefined) {
    return;
  }
  const url = tab.url ?? '';
  if (!url.includes(SAP_TIMESHEET_URL_PATTERN)) {
    busyStateByTabId.delete(tabId);
    applyIconForTab(tabId, ICON_SETS.noMatch);
  } else {
    busyStateByTabId.set(tabId, true);
    // Show loading (red submarine) until SAP_BUSY_STATE_CHANGED says otherwise
    applyIconForTab(tabId, ICON_SETS.loading);
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) {
      return;
    }
    const url = tab.url ?? '';
    if (!url.includes(SAP_TIMESHEET_URL_PATTERN)) {
      busyStateByTabId.delete(tabId);
      applyIconForTab(tabId, ICON_SETS.noMatch);
    }
    // If it is the SAP URL, keep whatever icon the content script last set
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  busyStateByTabId.delete(tabId);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'GET_SAP_BUSY_STATE') {
    return;
  }

  const tabId = (message.payload as { tabId?: number } | undefined)?.tabId;
  if (tabId === undefined) {
    sendResponse({ success: false, error: 'tabId ontbreekt.' });
    return;
  }

  sendResponse({
    success: true,
    data: { busy: busyStateByTabId.get(tabId) ?? false },
  });
});

async function saveApplyCompletion(
  completion: ScheduleApplyCompletion,
): Promise<void> {
  const { schedule, month, year, outcome } = completion;
  const { message, level } = buildScheduleApplyStatus(
    schedule,
    month,
    year,
    outcome,
  );
  await setCachedStatusMessage({
    message,
    level,
    cachedAt: new Date().toISOString(),
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    message.type !== 'APPLY_SCHEDULE' &&
    message.type !== 'SCHEDULE_APPLY_COMPLETED'
  ) {
    return;
  }
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ success: false, error: 'Ongeldige afzender.' });
    return;
  }

  if (message.type === 'SCHEDULE_APPLY_COMPLETED') {
    if (!sender.tab?.id || !isScheduleApplyCompletion(message.payload)) {
      sendResponse({ success: false, error: 'Ongeldig toepassingsresultaat.' });
      return;
    }
    void saveApplyCompletion(message.payload).then(
      () => sendResponse({ success: true }),
      (error: unknown) =>
        sendResponse({
          success: false,
          error:
            error instanceof Error
              ? error.message
              : 'Samenvatting opslaan mislukt.',
        }),
    );
    return true;
  }

  if (!isScheduleApplyRequest(message.payload)) {
    sendResponse({
      success: false,
      error: 'Ongeldig verzoek om een schema toe te passen.',
    });
    return;
  }
  const { tabId, schedule, month, year } = message.payload;
  void (async () => {
    let outcome: ScheduleApplyOutcome;
    try {
      outcome = await applyScheduleInPage(tabId, schedule, month, year);
    } catch (error) {
      const entries = expandWeeklyScheduleToMonthEntries(schedule, month, year);
      outcome = {
        totalDaysCount: entries.length,
        appliedDates: [],
        failedDates: entries.map((entry) => entry.date),
        submissionAttempted: false,
        submissionConfirmed: false,
        error:
          error instanceof Error
            ? error.message
            : 'Het schema kon niet worden toegepast.',
      };
    }
    try {
      await saveApplyCompletion({ schedule, month, year, outcome });
    } catch (error) {
      console.error(
        '[sub] Toepassingsresultaat kon niet worden opgeslagen.',
        error,
      );
    }
    sendResponse({ success: true, data: outcome });
  })();
  return true;
});

function applyIconForTab(
  tabId: number,
  iconSet: (typeof ICON_SETS)[keyof typeof ICON_SETS],
): void {
  chrome.action.setIcon({ tabId, path: iconSet });
}
