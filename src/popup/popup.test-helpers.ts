import { vi } from 'vitest';

import type { TimesheetSnapshot, WeeklySchedule } from '../shared/types';

export const mockChromeTabsQuery =
  vi.fn<(queryInfo: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>>();
export const mockChromeRuntimeSendMessage =
  vi.fn<
    (message: any, options?: chrome.runtime.MessageOptions) => Promise<any>
  >();
export const mockChromeTabsGet =
  vi.fn<(tabId: number) => Promise<chrome.tabs.Tab>>();
export const mockChromeTabsUpdate =
  vi.fn<
    (
      tabId: number,
      updateProperties: chrome.tabs.UpdateProperties,
    ) => Promise<chrome.tabs.Tab>
  >();
export const mockChromeScriptingExecuteScript =
  vi.fn<
    (
      injection: chrome.scripting.ScriptInjection<any[], any>,
    ) => Promise<chrome.scripting.InjectionResult[]>
  >();
export const mockChromeStorageLocalGet =
  vi.fn<
    (
      keys: string[],
      callback: (result: Record<string, unknown>) => void,
    ) => void
  >();
export const mockChromeStorageLocalSet =
  vi.fn<(values: Record<string, unknown>, callback: () => void) => void>();
export const mockChromeStorageLocalRemove =
  vi.fn<(key: string, callback: () => void) => void>();

function installChromeMockGlobal(): void {
  globalThis.chrome = {
    tabs: {
      query: mockChromeTabsQuery,
      get: mockChromeTabsGet,
      update: mockChromeTabsUpdate,
      onUpdated: { addListener: vi.fn() },
      onActivated: { addListener: vi.fn() },
    },
    scripting: {
      executeScript: mockChromeScriptingExecuteScript,
    },
    runtime: {
      sendMessage: mockChromeRuntimeSendMessage,
      onMessage: { addListener: vi.fn() },
      lastError: null,
    },
    storage: {
      local: {
        get: mockChromeStorageLocalGet,
        set: mockChromeStorageLocalSet,
        remove: mockChromeStorageLocalRemove,
      },
    },
    action: {
      setIcon: vi.fn(),
    },
  } as unknown as typeof chrome;
}

export async function flushAsyncWork(rounds: number = 20): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

export function setupPopupDom(): void {
  document.body.innerHTML = `
    <div id="app">
      <header>
        <div class="header-content">
          <h1>sub</h1>
        </div>
      </header>
      <main>
        <section id="summary-section">
          <div class="section-heading">
            <h2>Timesheet overzicht</h2>
            <button id="btn-scrape" type="button" aria-label="Timesheet vernieuwen" title="Timesheet vernieuwen">🔄</button>
          </div>
          <ul id="summary-list">
            <li><strong>Periode:</strong> <span id="period-value">-</span></li>
            <li><strong>Uren gewerkt:</strong> <span id="worked-hours-value">-</span></li>
            <li><strong>Uren uit te voeren:</strong> <span id="to-be-performed-hours-value">-</span></li>
          </ul>
          <p id="scrape-status" class="subtle-indicator" hidden></p>
          <p id="data-origin-indicator" class="subtle-indicator" hidden></p>
        </section>
        <section id="status-section">
          <div id="status-box" class="status-box status-box--info">
            <span id="status-icon" aria-hidden="true">ℹ️</span>
            <div id="status-message">Klik op het vernieuwingspictogram om te beginnen.</div>
            <button id="btn-status-dismiss" type="button" title="Sluiten" hidden>×</button>
          </div>
        </section>
        <section id="schedules-section">
          <h2>Schema's</h2>
          <p id="schedules-empty">Nog geen schema's opgeslagen.</p>
          <ul id="schedules-list" hidden aria-label="Selecteerbare schema's"></ul>
          <button id="btn-add-schedule" type="button" class="schedule-add-item" disabled><span class="schedule-title">Nieuw schema</span><span class="schedule-add-icon" aria-hidden="true">➕</span></button>
          <section id="schedule-form-section" hidden>
          <h2 id="schedule-form-title">Nieuw schema</h2>
          <form id="schedule-form">
            <div class="form-group">
              <label for="schedule-label">Naam</label>
              <input type="text" id="schedule-label" required>
            </div>
            <div class="form-group">
              <label for="schedule-project">Project of algemene uren</label>
              <select id="schedule-project" required>
                <option value="">-- Selecteer project of algemene uren --</option>
              </select>
            </div>
            <fieldset class="weekday-hours">
              <legend>Uren per dag</legend>
              <div class="weekday-inputs">
                <div class="weekday-input">
                  <label for="hours-monday">Maandag</label>
                  <input type="number" id="hours-monday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-tuesday">Dinsdag</label>
                  <input type="number" id="hours-tuesday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-wednesday">Woensdag</label>
                  <input type="number" id="hours-wednesday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-thursday">Donderdag</label>
                  <input type="number" id="hours-thursday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-friday">Vrijdag</label>
                  <input type="number" id="hours-friday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-saturday">Zaterdag</label>
                  <input type="number" id="hours-saturday" min="0" step="0.5" value="0">
                </div>
                <div class="weekday-input">
                  <label for="hours-sunday">Zondag</label>
                  <input type="number" id="hours-sunday" min="0" step="0.5" value="0">
                </div>
              </div>
            </fieldset>
            <div class="form-actions">
              <button type="submit">Opslaan</button>
              <button type="button" id="schedule-form-cancel">Annuleren</button>
            </div>
          </form>
          </section>
          <button id="btn-apply-schedule" type="button" disabled>Toepassen</button>
        </section>
      </main>
    </div>
  `;
}

export function resetPopupTestEnvironment(): void {
  setupPopupDom();

  vi.resetModules();
  vi.clearAllMocks();

  mockChromeTabsQuery.mockResolvedValue([]);
  mockChromeTabsGet.mockResolvedValue({
    id: 99,
    status: 'complete',
  } as chrome.tabs.Tab);
  mockChromeTabsUpdate.mockImplementation(
    async (tabId, updateProperties) =>
      ({
        id: tabId,
        status: 'complete',
        url: updateProperties.url,
      }) as chrome.tabs.Tab,
  );

  mockChromeScriptingExecuteScript.mockImplementation(async (injection) => {
    const funcName = injection.func?.name;
    if (funcName === 'ui5MainWorldScheduleApplyLifecycle') {
      return [
        {
          documentId: 'mock-id',
          frameId: 0,
          result: { success: true, token: 'test-token' },
        },
      ];
    }

    if (funcName === 'ui5MainWorldApplySchedule') {
      return [
        {
          documentId: 'mock-id',
          frameId: 0,
          result: {
            appliedDates: ['2026-08-03'],
            failedDates: [],
            submissionAttempted: true,
            submissionConfirmed: true,
          },
        },
      ];
    }

    if (funcName === 'ui5MainWorldRegisterAutofill') {
      return [
        {
          documentId: 'mock-id',
          frameId: 0,
          result: true,
        },
      ];
    }

    if (funcName === 'ui5MainWorldReadSnapshot') {
      return [
        {
          documentId: 'mock-id',
          frameId: 0,
          result: {
            success: false,
            error: 'not mocked',
          },
        },
      ];
    }

    if (funcName === 'ui5MainWorldRegisterHighlightRenderer') {
      return [
        {
          documentId: 'mock-id',
          frameId: 0,
          result: true,
        },
      ];
    }

    return [
      {
        documentId: 'mock-id',
        frameId: 0,
        result: undefined,
      },
    ];
  });

  mockChromeRuntimeSendMessage.mockImplementation(async (message) => {
    if (message.type === 'APPLY_SCHEDULE') {
      const { applyScheduleInPage } = await import('./schedule-apply');
      const { tabId, schedule, month, year } = message.payload;
      return {
        success: true,
        data: await applyScheduleInPage(tabId, schedule, month, year),
      };
    }
    return { success: true, data: { busy: false } };
  });

  mockChromeStorageLocalGet.mockImplementation((keys, callback) => {
    callback({ [keys[0]]: undefined });
  });

  mockChromeStorageLocalSet.mockImplementation((_values, callback) => {
    callback();
  });

  mockChromeStorageLocalRemove.mockImplementation((_key, callback) => {
    callback();
  });
}

// Test data factory helpers
export function createSnapshot(
  overrides: Partial<TimesheetSnapshot> = {},
): TimesheetSnapshot {
  return {
    month: 8,
    year: 2026,
    targets: [
      {
        targetType: 'project',
        targetCode: 'C001',
        targetLabel: 'Project Alpha',
      },
      {
        targetType: 'project',
        targetCode: 'C002',
        targetLabel: 'Onbekend project',
      },
      {
        targetType: 'general-hours',
        targetCode: 'MISC',
        targetLabel: 'Commercial hours',
      },
    ],
    totals: {
      worked: 12.5,
      toBePerformed: 30,
    },
    currentProjectCode: 'C001',
    sapStatus: 'editable',
    ...overrides,
  };
}

export function createSchedule(
  id: string,
  projectCode: string = 'C001',
  projectName: string = 'Project Alpha',
): WeeklySchedule {
  return {
    id,
    label: `Schema ${id}`,
    target: {
      targetType: 'project',
      targetCode: projectCode,
      targetLabel: projectName,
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
  };
}

export function createGeneralHoursSchedule(
  id: string,
  taskType: string = 'MISC',
  taskLabel: string = 'Commercial hours',
): WeeklySchedule {
  return {
    id,
    label: `Algemeen ${id}`,
    target: {
      targetType: 'general-hours',
      targetCode: taskType,
      targetLabel: taskLabel,
    },
    hoursPerWeekday: {
      monday: 2,
      tuesday: 2,
      wednesday: 2,
      thursday: 2,
      friday: 2,
      saturday: 0,
      sunday: 0,
    },
  };
}

installChromeMockGlobal();
