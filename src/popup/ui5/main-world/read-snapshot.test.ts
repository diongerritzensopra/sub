import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ui5MainWorldReadSnapshot } from './read-snapshot';
import type { SapProjectsModelData } from '../../../shared/types';
import {
  createGeneralHours,
  createProject,
  createProjectsModelData,
  installReadSnapshotContext,
} from './main-world.test-helpers';

beforeEach(() => {
  delete (window as Window & { sap?: unknown }).sap;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('ui5MainWorldReadSnapshot', () => {
  it('reads and normalizes projects and general-hours options', () => {
    installReadSnapshotContext(
      createProjectsModelData({
        oProjects: [
          createProject([], {
            WorkPackage: ' zmock_001.1.1 ',
            WorkPackageName: 'Mockproject',
          }),
          createProject([], {
            WorkPackage: 'ZMOCK_001.1.1',
            WorkPackageName: '',
          }),
          createProject([], {
            WorkPackage: 'ZTEST_42',
            WorkPackageName: 'Testproject 42',
          }),
        ],
        oGeneralHours: [
          createGeneralHours([], {
            TimeSheetTaskType: ' misc ',
            TimeSheetTaskTypeText: 'Commercial hours',
          }),
          createGeneralHours([], {
            TimeSheetTaskType: 'MISC',
            TimeSheetTaskTypeText: '',
          }),
          createGeneralHours([], {
            TimeSheetTaskType: 'ADM',
            TimeSheetTaskTypeText: 'Administration',
          }),
        ],
        oCurrentProject: createProject([], {
          WorkPackage: ' ztest_42 ',
          WorkPackageName: 'Testproject 42',
        }),
      }),
    );

    const result = ui5MainWorldReadSnapshot();

    expect(result).toEqual({
      success: true,
      snapshot: {
        month: 7,
        year: 2026,
        targets: [
          {
            targetType: 'general-hours',
            targetCode: 'ADM',
            targetLabel: 'Administration',
          },
          {
            targetType: 'general-hours',
            targetCode: 'MISC',
            targetLabel: 'Commercial hours',
          },
          {
            targetType: 'project',
            targetCode: 'ZMOCK_001.1.1',
            targetLabel: 'Mockproject',
          },
          {
            targetType: 'project',
            targetCode: 'ZTEST_42',
            targetLabel: 'Testproject 42',
          },
        ],
        currentProjectCode: 'ZTEST_42',
        sapStatus: 'editable',
        totals: {
          worked: 8,
          toBePerformed: 160,
        },
      },
    });
  });

  it('uses the current general-hours task type as currentProjectCode', () => {
    installReadSnapshotContext(
      createProjectsModelData({
        oCurrentProject: createGeneralHours([], {
          TimeSheetTaskType: ' adm ',
          TimeSheetTaskTypeText: 'Administration',
        }),
      }),
    );

    const result = ui5MainWorldReadSnapshot();

    expect(result.success).toBe(true);
    expect(result.snapshot?.currentProjectCode).toBe('ADM');
  });

  it('returns a stable error when projectsmodel cannot be read', () => {
    installReadSnapshotContext(() => {
      throw new Error('boom');
    });

    expect(ui5MainWorldReadSnapshot()).toEqual({
      success: false,
      error:
        'SAP projectsmodel kon niet worden gelezen via de UI5 pagina-context.',
    });
  });

  it('returns an error when general-hours data is missing', () => {
    installReadSnapshotContext({
      ...createProjectsModelData(),
      oGeneralHours: undefined,
    } as unknown as SapProjectsModelData);

    expect(ui5MainWorldReadSnapshot()).toEqual({
      success: false,
      error: 'SAP projectsmodel bevat geen geldige algemene uren.',
    });
  });

  it('returns an error when general-hours data is empty after normalization', () => {
    installReadSnapshotContext(
      createProjectsModelData({
        oGeneralHours: [
          createGeneralHours([], {
            TimeSheetTaskType: '   ',
            TimeSheetTaskTypeText: 'Ignored',
          }),
        ],
      }),
    );

    expect(ui5MainWorldReadSnapshot()).toEqual({
      success: false,
      error: 'SAP projectsmodel bevat geen geldige algemene uren.',
    });
  });
});
