export interface ScreenActionBinding {
  readonly elementActionIds: Readonly<Record<string, string>>;
  readonly localElementIds: readonly string[];
}

export const SCREEN_ACTION_BINDINGS: Readonly<Record<string, ScreenActionBinding>> = {
  frmGovernanceDashboard: {
    elementActionIds: {
      btnQuery: 'actGovDashboardQuery',
      btnScan: 'actGovFreshnessScan',
      btnExportDashboard: 'actGovDashboardExport',
    },
    localElementIds: ['btnExit'],
  },
  frmKnowledgeFreshnessList: {
    elementActionIds: {
      btnQuery: 'actFreshnessQuery',
      btnScan: 'actFreshnessScan',
      btnRunTasks: 'actFreshnessRunTasks',
      btnExport: 'actFreshnessExport',
    },
    localElementIds: ['btnExit'],
  },
  frmCorrectionMemoryList: {
    elementActionIds: {
      btnAdd: 'actCorrectionAdd',
      btnSaveCorrection: 'actCorrectionSave',
      btnQuery: 'actCorrectionQuery',
      btnReuse: 'actCorrectionReuse',
      btnExport: 'actCorrectionExport',
    },
    localElementIds: ['btnCancel', 'btnExit'],
  },
};

export function actionIdOfElement(screenId: string, elementId: string): string | undefined {
  return SCREEN_ACTION_BINDINGS[screenId]?.elementActionIds[elementId];
}

export function isLocalElement(screenId: string, elementId: string): boolean {
  return SCREEN_ACTION_BINDINGS[screenId]?.localElementIds.includes(elementId) ?? false;
}
