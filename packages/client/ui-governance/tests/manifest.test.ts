import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REP_SUPP_S9_SOURCE_REF,
  findAnyBehavior,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import {
  GOVERNANCE_PANEL_ORDER,
  GOVERNANCE_SCREENS,
  GOVERNANCE_UI_PLUGIN_ID,
  GOVERNANCE_UI_SERVICE_KEY,
  governanceClientManifest,
} from '../src/client.js';
import { GOVERNANCE_MENU } from '../src/menus.js';
import {
  GOVERNANCE_PANEL_ORDER as PANEL_ORDER_FROM_BARREL,
  uiGovernanceHostPlugin,
} from '../src/index.js';
import {
  CORRECTION_MEMORY_LIST_SCREEN,
  GOVERNANCE_DASHBOARD_SCREEN,
  GOVERNANCE_EXPORT_FORMAT_OPTIONS,
  GOVERNANCE_FRESHNESS_ASSET_OPTIONS,
  GOVERNANCE_FRESHNESS_STATUS_OPTIONS,
  GOVERNANCE_PAGINATION,
  GOVERNANCE_UI_SOURCE_REF,
  KNOWLEDGE_FRESHNESS_LIST_SCREEN,
  SCREEN_ACTION_BINDINGS,
  actionIdOfElement,
  isLocalElement,
} from '../src/screens/index.js';
import { governanceActionInputs } from '../src/screens/action-inputs.js';

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  name: string;
  dsh: { client: { platform: string; inject: string[] } };
  ontologyHarness: {
    client: {
      id: string;
      runtime: string;
      entry: string;
      menus: string[];
      screens: string[];
    };
  };
  exports: Record<string, { types?: string; default?: string }>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
};

function gridFields(screen: ClientScreenSpec): string[] {
  return (screen.grids[0]?.columns ?? []).map((column) => column.field);
}

describe('ui-governance package.json 与清单声明一致', () => {
  it('dsh.client 声明 web 平台与 7 个 DSH 注入包', () => {
    expect(packageJson.name).toBe('@ontology-harness/ui-governance');
    expect(packageJson.dsh.client.platform).toBe('web');
    expect(packageJson.dsh.client.inject).toEqual([
      '@deepseek-ai/dsh-api-remote-access',
      '@deepseek-ai/dsh-api-remotes',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-ui-sidebar',
      '@deepseek-ai/dsh-client-ui-primitives',
    ]);
    expect(packageJson.peerDependencies['@deepseek-ai/dsh']).toBe('*');
    expect(packageJson.peerDependenciesMeta['@deepseek-ai/dsh']?.optional).toBe(true);
  });

  it('ontologyHarness.client 与 governanceClientManifest 的 id/entry/menus/screens 对齐', () => {
    expect(GOVERNANCE_UI_PLUGIN_ID).toBe('ui-governance');
    expect(GOVERNANCE_UI_SERVICE_KEY).toBe('governance-ui');
    expect(GOVERNANCE_PANEL_ORDER).toBe(60);
    expect(PANEL_ORDER_FROM_BARREL).toBe(60);
    expect(uiGovernanceHostPlugin.name).toBe(GOVERNANCE_UI_PLUGIN_ID);

    expect(packageJson.ontologyHarness.client).toEqual({
      id: governanceClientManifest.id,
      runtime: 'client',
      entry: governanceClientManifest.entry,
      menus: governanceClientManifest.menus.map((menu) => menu.menuId),
      screens: governanceClientManifest.screens.map((screen) => screen.screenId),
    });
    expect(governanceClientManifest).toMatchObject({
      id: 'ui-governance',
      platform: 'web',
      entry: './lib/client.js',
      browserEntry: './lib/client.js',
      menus: [GOVERNANCE_MENU],
      screens: GOVERNANCE_SCREENS,
    });
    expect(packageJson.exports['.']).toEqual({
      types: './lib/types/index.d.ts',
      default: './lib/index.js',
    });
    expect(packageJson.exports['./client']).toEqual({
      types: './lib/types/client.d.ts',
      default: './lib/client.js',
    });
  });

  it('菜单一项三叶且每个叶子指向存在的屏幕', () => {
    expect(GOVERNANCE_MENU).toEqual({
      menuId: 'menu-governance',
      name: '治理观测',
      children: [
        { menuId: 'menu-gov-dashboard', name: '治理总览', screenRef: 'frmGovernanceDashboard' },
        { menuId: 'menu-gov-freshness', name: '知识保鲜', screenRef: 'frmKnowledgeFreshnessList' },
        { menuId: 'menu-gov-correction', name: '纠错记忆', screenRef: 'frmCorrectionMemoryList' },
      ],
    });
    const ids = new Set(GOVERNANCE_SCREENS.map((screen) => screen.screenId));
    for (const leaf of GOVERNANCE_MENU.children ?? []) {
      expect(ids.has(leaf.screenRef)).toBe(true);
    }
  });
});

describe('三屏规格与选项', () => {
  it('屏幕标识、名称、类型、原型引用与来源引用逐字固定', () => {
    expect(GOVERNANCE_SCREENS).toEqual([
      GOVERNANCE_DASHBOARD_SCREEN,
      KNOWLEDGE_FRESHNESS_LIST_SCREEN,
      CORRECTION_MEMORY_LIST_SCREEN,
    ]);
    expect(
      GOVERNANCE_SCREENS.map((screen) => ({
        screenId: screen.screenId,
        name: screen.name,
        screenType: screen.screenType,
        prototypeRef: screen.prototypeRef,
        layoutSourceRef: screen.layoutSourceRef,
      })),
    ).toEqual([
      {
        screenId: 'frmGovernanceDashboard',
        name: '治理观测总览',
        screenType: 'LIST_MAINTENANCE',
        prototypeRef: 'SUPP-S9-DASHBOARD',
        layoutSourceRef: REP_SUPP_S9_SOURCE_REF,
      },
      {
        screenId: 'frmKnowledgeFreshnessList',
        name: '知识保鲜清单',
        screenType: 'QUERY_LIST',
        prototypeRef: 'SUPP-S9-FRESHNESS',
        layoutSourceRef: REP_SUPP_S9_SOURCE_REF,
      },
      {
        screenId: 'frmCorrectionMemoryList',
        name: '纠错记忆台账',
        screenType: 'LIST_MAINTENANCE',
        prototypeRef: 'SUPP-S9-CORRECTION',
        layoutSourceRef: REP_SUPP_S9_SOURCE_REF,
      },
    ]);
    expect(GOVERNANCE_UI_SOURCE_REF).toBe(REP_SUPP_S9_SOURCE_REF);
    for (const screen of GOVERNANCE_SCREENS) {
      expect(screen.elements.every((element) => element.id.length > 0)).toBe(true);
      expect(new Set(screen.elements.map((element) => element.id)).size).toBe(
        screen.elements.length,
      );
    }
  });

  it('三屏共享同一分页配置（默认 20、选项 10/20/50/100、上限 100）', () => {
    expect(GOVERNANCE_PAGINATION).toEqual({
      enabled: true,
      defaultPageSize: 20,
      pageSizeOptions: [10, 20, 50, 100],
      maxPageSize: 100,
    });
    for (const screen of GOVERNANCE_SCREENS) {
      expect(screen.pagination).toEqual(GOVERNANCE_PAGINATION);
    }
  });

  it('七列总览网格与 13 列保鲜网格逐字对齐表格列 field', () => {
    expect(gridFields(GOVERNANCE_DASHBOARD_SCREEN)).toEqual([
      'metricId',
      'label',
      'value',
      'formula',
      'dataPath',
      'implementedInSlice',
      'degradationReason',
    ]);
    expect(gridFields(KNOWLEDGE_FRESHNESS_LIST_SCREEN)).toEqual([
      'assetId',
      'assetType',
      'assetName',
      'kbCode',
      'docCode',
      'status',
      'effectiveVerifiedAt',
      'verifiedAtCaliber',
      'freshnessTtlDays',
      'staleReason',
      'refreshTaskId',
      'ontologyReleaseId',
      'schemaDigest',
    ]);
    expect(KNOWLEDGE_FRESHNESS_LIST_SCREEN.grids[0]?.rowActionIds).toEqual([
      'actFreshnessRefresh',
    ]);
    expect(GOVERNANCE_DASHBOARD_SCREEN.grids[0]?.rowActionIds).toEqual([]);
    for (const screen of GOVERNANCE_SCREENS) {
      expect(screen.grids[0]?.inlineEditable).toBe(false);
    }
  });

  it('12 列纠错网格与新增/编辑对话框规格逐字对齐', () => {
    expect(gridFields(CORRECTION_MEMORY_LIST_SCREEN)).toEqual([
      'memoryId',
      'question',
      'wrongAnswer',
      'correction',
      'memoryType',
      'memoryStatus',
      'ontologyReleaseId',
      'schemaDigest',
      'submitterId',
      'reuseCount',
      'lastReusedAt',
      'updatedAt',
    ]);
    expect(CORRECTION_MEMORY_LIST_SCREEN.grids[0]?.rowActionIds).toEqual([
      'actCorrectionVoid',
    ]);
    expect(CORRECTION_MEMORY_LIST_SCREEN.dialogs).toEqual([
      {
        dialogId: 'dlgCorrectionMemory',
        title: '新增/编辑纠错记忆',
        elementIds: [
          'txtMemoryId',
          'txtQuestion',
          'txtaWrongAnswer',
          'txtaCorrection',
          'cboMemoryType',
          'cboMemoryStatus',
        ],
        controlsPerRow: 2,
        openedByActionId: 'actCorrectionAdd',
        submitActionId: 'actCorrectionSave',
        cancelElementId: 'btnCancel',
      },
    ]);
    expect(GOVERNANCE_DASHBOARD_SCREEN.dialogs).toEqual([]);
    expect(KNOWLEDGE_FRESHNESS_LIST_SCREEN.dialogs).toEqual([]);
    const dialogElements = new Set(
      CORRECTION_MEMORY_LIST_SCREEN.elements.map((element) => element.id),
    );
    for (const elementId of CORRECTION_MEMORY_LIST_SCREEN.dialogs[0]?.elementIds ?? []) {
      expect(dialogElements.has(elementId)).toBe(true);
    }
  });

  it('下拉选项值来自契约枚举，导出格式只有 XLSX 与 CSV', () => {
    expect(GOVERNANCE_FRESHNESS_ASSET_OPTIONS).toEqual(['文档', '分块', '对象实例', '链接实例']);
    expect(GOVERNANCE_FRESHNESS_STATUS_OPTIONS).toEqual(['新鲜', '待刷新', '已过期', '未标注']);
    expect(GOVERNANCE_EXPORT_FORMAT_OPTIONS).toEqual(['CSV', 'XLSX']);
    const freshnessOptions = new Map(
      KNOWLEDGE_FRESHNESS_LIST_SCREEN.elements
        .filter((element) => element.optionValues !== undefined)
        .map((element) => [element.id, element.optionValues]),
    );
    expect(freshnessOptions.get('cboAssetType')).toEqual(GOVERNANCE_FRESHNESS_ASSET_OPTIONS);
    expect(freshnessOptions.get('cboFreshnessStatus')).toEqual(
      GOVERNANCE_FRESHNESS_STATUS_OPTIONS,
    );
    expect(freshnessOptions.get('cboExportFormat')).toEqual(GOVERNANCE_EXPORT_FORMAT_OPTIONS);

    const correctionOptions = new Map(
      CORRECTION_MEMORY_LIST_SCREEN.elements
        .filter((element) => element.optionValues !== undefined)
        .map((element) => [element.id, element.optionValues]),
    );
    expect(correctionOptions.get('cboMemoryType')).toEqual(['纠错', '拒答', '反馈']);
    expect(correctionOptions.get('cboMemoryStatus')).toEqual(['待复核', '生效', '停用']);
    expect(correctionOptions.get('cboFilterMemoryType')).toEqual(['纠错', '拒答', '反馈']);
    expect(correctionOptions.get('cboFilterMemoryStatus')).toEqual(['待复核', '生效', '停用']);
    expect(correctionOptions.get('cboExportFormat')).toEqual(GOVERNANCE_EXPORT_FORMAT_OPTIONS);
  });
});

describe('行动点、权限引用与界面绑定', () => {
  it('每个行动点的 behaviorRef 存在于增补台账，permissionRef 与台账 requiredPermissions 一致', () => {
    const summary = GOVERNANCE_SCREENS.flatMap((screen) =>
      screen.actions.map((action) => ({
        screenId: screen.screenId,
        actionId: action.actionId,
        behaviorRef: action.behaviorRef,
        permissionRef: [...action.permissionRef],
      })),
    );
    expect(summary).toEqual([
      { screenId: 'frmGovernanceDashboard', actionId: 'actGovDashboardQuery', behaviorRef: 'GOV-01', permissionRef: ['PERM-GOV-01'] },
      { screenId: 'frmGovernanceDashboard', actionId: 'actGovFreshnessScan', behaviorRef: 'GOV-02', permissionRef: ['PERM-GOV-02'] },
      { screenId: 'frmGovernanceDashboard', actionId: 'actGovDashboardExport', behaviorRef: 'GOV-04', permissionRef: ['PERM-GOV-04'] },
      { screenId: 'frmKnowledgeFreshnessList', actionId: 'actFreshnessQuery', behaviorRef: 'GOV-01', permissionRef: ['PERM-GOV-01'] },
      { screenId: 'frmKnowledgeFreshnessList', actionId: 'actFreshnessScan', behaviorRef: 'GOV-02', permissionRef: ['PERM-GOV-02'] },
      { screenId: 'frmKnowledgeFreshnessList', actionId: 'actFreshnessRefresh', behaviorRef: 'GOV-02', permissionRef: ['PERM-GOV-02'] },
      { screenId: 'frmKnowledgeFreshnessList', actionId: 'actFreshnessRunTasks', behaviorRef: 'GOV-02', permissionRef: ['PERM-GOV-02'] },
      { screenId: 'frmKnowledgeFreshnessList', actionId: 'actFreshnessExport', behaviorRef: 'GOV-04', permissionRef: ['PERM-GOV-04'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionAdd', behaviorRef: 'GOV-03', permissionRef: ['PERM-GOV-03'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionSave', behaviorRef: 'GOV-03', permissionRef: ['PERM-GOV-03'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionVoid', behaviorRef: 'GOV-03', permissionRef: ['PERM-GOV-03'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionQuery', behaviorRef: 'GOV-01', permissionRef: ['PERM-GOV-01'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionReuse', behaviorRef: 'GOV-03', permissionRef: ['PERM-GOV-03'] },
      { screenId: 'frmCorrectionMemoryList', actionId: 'actCorrectionExport', behaviorRef: 'GOV-04', permissionRef: ['PERM-GOV-04'] },
    ]);
    for (const item of summary) {
      const behavior = findAnyBehavior(item.behaviorRef);
      expect(behavior, item.behaviorRef).toBeDefined();
      expect(behavior?.implementedInSlice).toBe(true);
      expect(item.permissionRef).toEqual(behavior?.requiredPermissions);
    }
  });

  it('绑定表覆盖三屏：按钮绑定行动点或标记本地操作，表格行操作与弹窗提交可达', () => {
    expect(Object.keys(SCREEN_ACTION_BINDINGS).sort()).toEqual(
      GOVERNANCE_SCREENS.map((screen) => screen.screenId).sort(),
    );
    for (const screen of GOVERNANCE_SCREENS) {
      const binding = SCREEN_ACTION_BINDINGS[screen.screenId];
      expect(binding, screen.screenId).toBeDefined();
      const actionIds = new Set(screen.actions.map((action) => action.actionId));
      for (const actionId of Object.values(binding?.elementActionIds ?? {})) {
        expect(actionIds.has(actionId), `${screen.screenId}:${actionId}`).toBe(true);
      }
      const reachable = new Set<string>([
        ...Object.values(binding?.elementActionIds ?? {}),
        ...screen.grids.flatMap((grid) => grid.rowActionIds),
        ...screen.dialogs.map((dialog) => dialog.submitActionId),
      ]);
      for (const action of screen.actions) {
        expect(reachable.has(action.actionId), `${screen.screenId}:${action.actionId}`).toBe(true);
      }
      const buttons = screen.elements.filter((element) => element.type === 'BUTTON');
      for (const button of buttons) {
        const bound = actionIdOfElement(screen.screenId, button.id) !== undefined;
        const local = isLocalElement(screen.screenId, button.id);
        expect(bound || local, `${screen.screenId}:${button.id}`).toBe(true);
        expect(bound && local, `${screen.screenId}:${button.id}`).toBe(false);
        if (local) {
          expect(binding?.localElementIds).toContain(button.id);
        }
      }
    }
  });

  it('actionIdOfElement / isLocalElement 精确映射并容忍未知屏幕与元素', () => {
    expect(actionIdOfElement('frmGovernanceDashboard', 'btnQuery')).toBe('actGovDashboardQuery');
    expect(actionIdOfElement('frmGovernanceDashboard', 'btnScan')).toBe('actGovFreshnessScan');
    expect(actionIdOfElement('frmGovernanceDashboard', 'btnExportDashboard')).toBe(
      'actGovDashboardExport',
    );
    expect(actionIdOfElement('frmKnowledgeFreshnessList', 'btnQuery')).toBe('actFreshnessQuery');
    expect(actionIdOfElement('frmKnowledgeFreshnessList', 'btnScan')).toBe('actFreshnessScan');
    expect(actionIdOfElement('frmKnowledgeFreshnessList', 'btnRunTasks')).toBe(
      'actFreshnessRunTasks',
    );
    expect(actionIdOfElement('frmKnowledgeFreshnessList', 'btnExport')).toBe(
      'actFreshnessExport',
    );
    expect(actionIdOfElement('frmCorrectionMemoryList', 'btnAdd')).toBe('actCorrectionAdd');
    expect(actionIdOfElement('frmCorrectionMemoryList', 'btnSaveCorrection')).toBe(
      'actCorrectionSave',
    );
    expect(actionIdOfElement('frmCorrectionMemoryList', 'btnQuery')).toBe('actCorrectionQuery');
    expect(actionIdOfElement('frmCorrectionMemoryList', 'btnReuse')).toBe('actCorrectionReuse');
    expect(actionIdOfElement('frmCorrectionMemoryList', 'btnExport')).toBe(
      'actCorrectionExport',
    );
    expect(actionIdOfElement('frmGovernanceDashboard', 'btnExit')).toBeUndefined();
    expect(actionIdOfElement('frmUnknown', 'btnQuery')).toBeUndefined();
    expect(actionIdOfElement('frmGovernanceDashboard', 'grdMetrics')).toBeUndefined();

    expect(isLocalElement('frmGovernanceDashboard', 'btnExit')).toBe(true);
    expect(isLocalElement('frmKnowledgeFreshnessList', 'btnExit')).toBe(true);
    expect(isLocalElement('frmCorrectionMemoryList', 'btnCancel')).toBe(true);
    expect(isLocalElement('frmCorrectionMemoryList', 'btnExit')).toBe(true);
    expect(isLocalElement('frmCorrectionMemoryList', 'btnAdd')).toBe(false);
    expect(isLocalElement('frmUnknown', 'btnExit')).toBe(false);
  });

  it('必填入参映射覆盖复选框/选中行，未知屏幕与行动点返回空清单', () => {
    expect(governanceActionInputs('frmGovernanceDashboard', 'actGovDashboardQuery')).toEqual([]);
    expect(governanceActionInputs('frmGovernanceDashboard', 'actGovFreshnessScan')).toEqual([]);
    expect(governanceActionInputs('frmGovernanceDashboard', 'actGovDashboardExport')).toEqual([]);

    expect(governanceActionInputs('frmKnowledgeFreshnessList', 'actFreshnessQuery')).toEqual([]);
    expect(governanceActionInputs('frmKnowledgeFreshnessList', 'actFreshnessScan')).toEqual([]);
    expect(governanceActionInputs('frmKnowledgeFreshnessList', 'actFreshnessRefresh')).toEqual([
      { binding: 'assetId', kind: 'selection', message: '请先在列表中选择一行知识资产' },
    ]);
    expect(governanceActionInputs('frmKnowledgeFreshnessList', 'actFreshnessRunTasks')).toEqual([]);
    expect(governanceActionInputs('frmKnowledgeFreshnessList', 'actFreshnessExport')).toEqual([]);

    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionAdd')).toEqual([]);
    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionSave')).toEqual([
      { binding: 'question', kind: 'field', message: '问题不能为空' },
      { binding: 'wrongAnswer', kind: 'field', message: '错误答案不能为空' },
      { binding: 'correction', kind: 'field', message: '纠正结果不能为空' },
      { binding: 'memoryType', kind: 'field', message: '记忆类型不能为空' },
    ]);
    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionVoid')).toEqual([
      { binding: 'memoryId', kind: 'selection', message: '请先在列表中选择一行纠错记忆' },
    ]);
    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionQuery')).toEqual([]);
    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionReuse')).toEqual([
      { binding: 'reuseQuestion', kind: 'field', message: '请输入用于复用测试的问题' },
    ]);
    expect(governanceActionInputs('frmCorrectionMemoryList', 'actCorrectionExport')).toEqual([]);

    expect(governanceActionInputs('frmUnknown', 'actGovDashboardQuery')).toEqual([]);
    expect(governanceActionInputs('frmGovernanceDashboard', 'actUnknown')).toEqual([]);
  });
});
