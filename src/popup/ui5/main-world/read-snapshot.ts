import type {
  SapGeneralHours,
  SapProject,
  SapProjectsModelData,
  TimesheetSnapshot,
} from '../../../shared/types';

export type Ui5SnapshotReadResult = {
  success: boolean;
  snapshot?: TimesheetSnapshot;
  error?: string;
};

export function ui5MainWorldReadSnapshot(): Ui5SnapshotReadResult {
  const mapSapStatus = (
    status: string | undefined | null,
  ): TimesheetSnapshot['sapStatus'] => {
    return (status ?? '').trim().toUpperCase() === 'U' ? 'editable' : 'locked';
  };

  type Ui5ProjectsDataModelLike = { getData?: () => SapProjectsModelData };
  type Ui5TimesheetComponentLike = {
    getModel?: (name?: string) => Ui5ProjectsDataModelLike | undefined;
  };
  type Ui5Core = {
    byId?: (id: string) => Ui5TimesheetComponentLike | undefined;
  };

  const parseTimeValue = (
    timeStr: string | null | undefined,
  ): number | null => {
    const match = (timeStr ?? '').match(/^(-?\d+):(\d{2})$/);
    if (!match) {
      return null;
    }

    const hours = Number.parseInt(match[1], 10);
    const minutes = Number.parseInt(match[2], 10);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      return null;
    }

    return hours + minutes / 60;
  };
  const getUi5Core = (targetWindow: Window): Ui5Core | null => {
    const uiWindow = targetWindow as Window & {
      sap?: { ui?: { getCore?: () => Ui5Core } };
    };
    return uiWindow.sap?.ui?.getCore?.() ?? null;
  };
  const resolveTimesheetComponent = (
    sapCore: Ui5Core,
  ): Ui5TimesheetComponentLike | undefined => {
    const totalsComponent = sapCore.byId?.(
      'application-timesheet-my-component---idDetailTotals',
    );
    if (totalsComponent?.getModel) {
      return totalsComponent;
    }

    return sapCore.byId?.('application-timesheet-my-component---idDetail');
  };
  const getProjectsModel = (
    targetWindow: Window,
  ): SapProjectsModelData | null => {
    const sapCore = getUi5Core(targetWindow);
    if (!sapCore?.byId) {
      return null;
    }

    const timesheetComponent = resolveTimesheetComponent(sapCore);
    const projectsModel = timesheetComponent?.getModel?.('projectsmodel');
    return projectsModel?.getData?.() ?? null;
  };

  try {
    const preferredFrame = document.querySelector<HTMLIFrameElement>(
      'iframe[data-sap-ushell-active="true"], iframe[src*="ui5appruntime.html"], iframe[src*="#timesheet-my"]',
    );
    const timesheetWindow = preferredFrame?.contentWindow ?? window;
    const modelData = getProjectsModel(timesheetWindow);
    if (!modelData || !Array.isArray(modelData.oProjects)) {
      return {
        success: false,
        error:
          'SAP projectsmodel kon niet worden gelezen via de UI5 pagina-context.',
      };
    }

    if (
      !Array.isArray(modelData.oGeneralHours) ||
      modelData.oGeneralHours.length === 0
    ) {
      return {
        success: false,
        error: 'SAP projectsmodel bevat geen geldige algemene uren.',
      };
    }

    const month =
      typeof modelData.oMonth === 'number' &&
      modelData.oMonth >= 0 &&
      modelData.oMonth <= 11
        ? modelData.oMonth + 1
        : null;
    const year = typeof modelData.oYear === 'number' ? modelData.oYear : null;

    const targets: TimesheetSnapshot['targets'] = [];
    modelData.oGeneralHours.forEach((option) => {
      const targetCode = option.TimeSheetTaskType.trim().toUpperCase();
      if (!targetCode) {
        return;
      }

      const rawTargetLabel = (option.TimeSheetTaskTypeText ?? '').trim();
      const targetLabel = rawTargetLabel || 'Onbekende algemene uren';
      const existingTarget = targets.find(
        (target) =>
          target.targetType === 'general-hours' &&
          target.targetCode === targetCode,
      );
      if (!existingTarget) {
        targets.push({
          targetType: 'general-hours',
          targetCode,
          targetLabel,
        });
        return;
      }

      if (
        existingTarget.targetLabel === 'Onbekende algemene uren' &&
        rawTargetLabel
      ) {
        existingTarget.targetLabel = rawTargetLabel;
      }
    });

    if (targets.length === 0) {
      return {
        success: false,
        error: 'SAP projectsmodel bevat geen geldige algemene uren.',
      };
    }

    modelData.oProjects.forEach((project) => {
      const targetCode = project.WorkPackage.trim().toUpperCase();
      if (!targetCode) {
        return;
      }

      const rawTargetLabel = (project.WorkPackageName ?? '').trim();
      const targetLabel = rawTargetLabel || 'Onbekend project';
      const existingTarget = targets.find(
        (target) =>
          target.targetType === 'project' && target.targetCode === targetCode,
      );
      if (!existingTarget) {
        targets.push({
          targetType: 'project',
          targetCode,
          targetLabel,
        });
        return;
      }

      if (existingTarget.targetLabel === 'Onbekend project' && rawTargetLabel) {
        existingTarget.targetLabel = rawTargetLabel;
      }
    });

    targets.sort((left, right) => {
      const byLabel = left.targetLabel.localeCompare(
        right.targetLabel,
        'nl-NL',
        {
          sensitivity: 'base',
        },
      );
      if (byLabel !== 0) {
        return byLabel;
      }

      return left.targetCode.localeCompare(right.targetCode);
    });

    const currentProjectCode = modelData.oCurrentProject?.hasOwnProperty(
      'WorkPackage',
    )
      ? (
          modelData.oCurrentProject as SapProject
        ).WorkPackage.trim().toUpperCase()
      : modelData.oCurrentProject?.hasOwnProperty('TimeSheetTaskType')
        ? (
            modelData.oCurrentProject as SapGeneralHours
          ).TimeSheetTaskType.trim().toUpperCase()
        : null;

    return {
      success: true,
      snapshot: {
        month,
        year,
        targets,
        currentProjectCode,
        sapStatus: mapSapStatus(modelData.oTotals.oStatus),
        totals: {
          worked: parseTimeValue(
            modelData.oTotals?.oTotals?.totalActualWorkHours,
          ),
          toBePerformed: parseTimeValue(
            modelData.oTotals?.oTotals?.hoursToBePerformed,
          ),
        },
      },
    };
  } catch {
    return {
      success: false,
      error:
        'SAP projectsmodel kon niet worden gelezen via de UI5 pagina-context.',
    };
  }
}
