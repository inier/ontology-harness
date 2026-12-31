/**
 * 元素 → 操作点接线：MU 只建模元素与操作点两张表，二者的绑定关系由界面插件给出。
 * 每个操作点必须可从工具栏按钮、弹窗提交按钮或表格行操作列之一触达；
 * 未列入的 BUTTON 元素是纯本地界面操作（取消/退出），不触发 M2 行为。
 */
export interface ScreenActionBinding {
  readonly elementActionIds: Readonly<Record<string, string>>;
  readonly localElementIds: readonly string[];
}

export const SCREEN_ACTION_BINDINGS: Readonly<Record<string, ScreenActionBinding>> = {
  frmKbList: {
    elementActionIds: {
      btnAdd: 'actKbAdd',
      btnSaveKb: 'actKbSave',
    },
    localElementIds: ['btnCancel', 'btnExit'],
  },
  frmKbDataSourceList: {
    elementActionIds: {
      btnAdd: 'actDsAdd',
      btnSaveDataSource: 'actDsSave',
    },
    localElementIds: ['btnCancel', 'btnExit'],
  },
  frmKbDocumentList: {
    elementActionIds: {
      btnUpload: 'actDocUpload',
      btnSaveDoc: 'actDocSave',
    },
    localElementIds: ['btnCancel', 'btnExit'],
  },
  frmKbDocQuery: {
    elementActionIds: {
      btnQuery: 'actDocQuery',
      btnExport: 'actDocQueryExport',
    },
    localElementIds: ['btnExit'],
  },
  frmKbSearchTest: {
    elementActionIds: {
      btnSearch: 'actKbSearch',
    },
    localElementIds: ['btnExit'],
  },
  frmOntologyGraphQuery: {
    elementActionIds: {
      btnQuery: 'actGraphQuery',
      btnExport: 'actGraphQueryExport',
    },
    localElementIds: ['btnExit'],
  },
};

export function actionIdOfElement(screenId: string, elementId: string): string | undefined {
  return SCREEN_ACTION_BINDINGS[screenId]?.elementActionIds[elementId];
}

export function isLocalElement(screenId: string, elementId: string): boolean {
  return SCREEN_ACTION_BINDINGS[screenId]?.localElementIds.includes(elementId) ?? false;
}
