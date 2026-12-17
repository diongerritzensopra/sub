import type {
  SapProjectsModelData,
  TimesheetTarget,
} from '../../../shared/types';

export type HighlightContext = {
  month: number;
  year: number;
  targetType: TimesheetTarget['targetType'];
  targetCode: string;
};

export type HighlightLifecycleArgs =
  | { operation: 'begin'; expected: HighlightContext }
  | { operation: 'is-active'; token: string }
  | { operation: 'cancel'; token: string }
  | { operation: 'clear' };

export type HighlightLifecycleResult = {
  success: boolean;
  token?: string;
  stale?: boolean;
  error?: string;
};

export type HighlightLifecycleState = {
  token: string | null;
  validate: (token: string) => boolean;
  startNavigation: (token: string) => boolean;
  invalidate: () => void;
};

/**
 * Runs in the launchpad's MAIN world and keeps lifecycle state in that page,
 * independently of the extension popup.
 */
export function ui5MainWorldScheduleApplyLifecycle(
  args: HighlightLifecycleArgs,
): HighlightLifecycleResult {
  type PageWindow = Window & {
    __subHighlightLifecycle__?: HighlightLifecycleState;
    __subScheduleApplyResultHighlightState__?: { cleanup: () => void };
  };
  type Ui5Window = Window & {
    sap?: {
      ui?: {
        getCore?: () => {
          byId?: (id: string) =>
            | {
                getModel?: (name: string) => {
                  getData?: () => SapProjectsModelData;
                };
              }
            | undefined;
        };
      };
    };
  };
  type Route = { month: number; year: number; code: string | null };

  const pageWindow = window as PageWindow;
  const findFrame = (): HTMLIFrameElement | null =>
    document.querySelector<HTMLIFrameElement>(
      'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
    );
  const clearDocument = (
    target: Document,
    targetWindow: PageWindow | null = target.defaultView as PageWindow | null,
  ): void => {
    targetWindow?.__subScheduleApplyResultHighlightState__?.cleanup();
    target
      .querySelectorAll('[data-sub-schedule-apply-result]')
      .forEach((element) =>
        element.removeAttribute('data-sub-schedule-apply-result'),
      );
    target
      .querySelectorAll('[data-sub-schedule-apply-result-container]')
      .forEach((element) =>
        element.removeAttribute('data-sub-schedule-apply-result-container'),
      );
    target
      .querySelectorAll('[data-sub-schedule-apply-result-marker]')
      .forEach((element) => element.remove());
  };
  const parseRoute = (hash: string): Route | null => {
    if (!/^#timesheet-my(?:[?&]|$)/i.test(hash)) return null;
    const match = hash.match(
      /[?&]\/(1[0-2]|0?[1-9])\/(20\d{2})(?:\/project\/([^&#?]+))?(?:[&#?]|$)/i,
    );
    if (!match) return null;
    return {
      month: Number(match[1]),
      year: Number(match[2]),
      code: match[3] ? decodeURIComponent(match[3]) : null,
    };
  };
  const sameRoute = (a: Route | null, b: Route | null): boolean =>
    a !== null &&
    b !== null &&
    a.month === b.month &&
    a.year === b.year &&
    a.code === b.code;

  try {
    if (args.operation === 'clear') {
      pageWindow.__subHighlightLifecycle__?.invalidate();
      const target = findFrame()?.contentDocument;
      if (!target) {
        return {
          success: false,
          error: 'Het SAP timesheetvenster is niet beschikbaar.',
        };
      }
      clearDocument(target);
      return { success: true };
    }

    if (args.operation === 'is-active' || args.operation === 'cancel') {
      const state = pageWindow.__subHighlightLifecycle__;
      if (state?.token !== args.token) return { success: true, stale: true };
      if (args.operation === 'cancel') state.invalidate();
      return { success: true };
    }

    pageWindow.__subHighlightLifecycle__?.invalidate();
    const frame = findFrame();
    const targetDocument = frame?.contentDocument;
    const targetWindow = frame?.contentWindow as Ui5Window | null;
    const initialRoute = parseRoute(window.location.hash);
    if (!frame || !targetDocument || !targetWindow || !initialRoute) {
      return {
        success: false,
        error: 'De huidige SAP timesheetcontext kon niet worden bepaald.',
      };
    }
    clearDocument(targetDocument, targetWindow as PageWindow);

    const expectedRoute: Route = {
      month: args.expected.month,
      year: args.expected.year,
      code: args.expected.targetCode,
    };
    const token = crypto.randomUUID();
    let activeRoute = initialRoute;
    let transitionAllowed = false;
    let active = true;
    let observer: MutationObserver | undefined;

    const invalidate = (): void => {
      if (!active) return;
      active = false;
      state.token = null;
      observer?.disconnect();
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pagehide', invalidate);
      targetWindow.removeEventListener('pagehide', invalidate);
      frame.removeEventListener('load', onFrameLoad);
      clearDocument(targetDocument, targetWindow as PageWindow);
    };
    const onFrameLoad = (): void => {
      if (frame.contentDocument !== targetDocument) invalidate();
    };
    const onHashChange = (event: HashChangeEvent): void => {
      try {
        const next = parseRoute(new URL(event.newURL).hash);
        if (sameRoute(activeRoute, next)) return;
        if (transitionAllowed && sameRoute(next, expectedRoute)) {
          activeRoute = expectedRoute;
          transitionAllowed = false;
          return;
        }
      } catch {
        // An unparseable navigation is not a verified intended transition.
      }
      invalidate();
    };
    const validate = (candidate: string): boolean => {
      if (
        !active ||
        candidate !== token ||
        findFrame() !== frame ||
        frame.contentDocument !== targetDocument ||
        !sameRoute(parseRoute(window.location.hash), expectedRoute)
      ) {
        return false;
      }
      const core = targetWindow.sap?.ui?.getCore?.();
      const component =
        core?.byId?.('application-timesheet-my-component---idDetailTotals') ??
        core?.byId?.('application-timesheet-my-component---idDetail');
      const model = component?.getModel?.('projectsmodel')?.getData?.();
      const project = model?.oCurrentProject;
      const code =
        args.expected.targetType === 'project'
          ? project && 'WorkPackage' in project
            ? project.WorkPackage
            : undefined
          : project && 'TimeSheetTaskType' in project
            ? project.TimeSheetTaskType
            : undefined;
      return (
        model?.oMonth === args.expected.month - 1 &&
        model.oYear === args.expected.year &&
        code === args.expected.targetCode
      );
    };
    const startNavigation = (candidate: string): boolean => {
      if (!active || candidate !== token) return false;
      if (!sameRoute(parseRoute(window.location.hash), activeRoute)) {
        invalidate();
        return false;
      }
      transitionAllowed = !sameRoute(activeRoute, expectedRoute);
      return true;
    };
    const state: HighlightLifecycleState = {
      token,
      validate,
      startNavigation,
      invalidate,
    };
    pageWindow.__subHighlightLifecycle__ = state;
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pagehide', invalidate, { once: true });
    targetWindow.addEventListener('pagehide', invalidate, { once: true });
    frame.addEventListener('load', onFrameLoad);
    observer = new MutationObserver((records) => {
      const removedFrame = records.some((record) =>
        Array.from(record.removedNodes).some(
          (node) => node === frame || node.contains(frame),
        ),
      );
      if (
        removedFrame ||
        findFrame() !== frame ||
        frame.contentDocument !== targetDocument
      ) {
        invalidate();
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    return { success: true, token };
  } catch (error) {
    pageWindow.__subHighlightLifecycle__?.invalidate();
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'De levenscyclus van markeringen kon niet worden bijgehouden.',
    };
  }
}
