import { describe, expect, it } from 'vitest';
import {
  CONTROL_MAPPING_RULES,
  CONTROL_TYPES,
  ELEMENT_IOS,
  OPTION_SETS,
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_COLUMN_LABELS,
  REP05_EXPORT_FORMATS,
  REP05_EXPORT_SOURCE_REF,
  REP05_PAGE_SIZE_OPTIONS,
  REP05_PAGINATION,
  REP05_RESULT_COLUMNS,
  REP05_SUPPLEMENT_SOURCE_REF,
  REP05_SUMMARY_METRICS,
  SCREEN_LAYOUT_RULES,
  type ClientScreenSpec,
  type ControlType,
} from '@ontology-harness/contracts';
import { PLUGIN_SCREENS } from '../src/client.js';
import {
  SCREEN_ACTION_BINDINGS,
  actionIdOfElement,
  isLocalElement,
} from '../src/screens/action-bindings.js';
import {
  PLUGIN_BUNDLE_ENABLE_STATUS_VALUES,
  PLUGIN_COMPAT_DETAIL_SOURCE_REF,
  PLUGIN_COMPAT_STATUS_VALUES,
  PLUGIN_ENABLED_STATUS_VALUES,
  PLUGIN_EXPORT_FORMATS,
  PLUGIN_INSTALL_STATUS_VALUES,
  PLUGIN_LIST_PAGINATION,
  PLUGIN_QUERY_PAGINATION,
  PLUGIN_SUPPLEMENT_SOURCE_REF,
} from '../src/screens/plugin-ui-options.js';

const PLUGIN_ENUM_VALUES: readonly (readonly string[])[] = [
  PLUGIN_INSTALL_STATUS_VALUES,
  PLUGIN_BUNDLE_ENABLE_STATUS_VALUES,
  PLUGIN_COMPAT_STATUS_VALUES,
  PLUGIN_ENABLED_STATUS_VALUES,
  PLUGIN_EXPORT_FORMATS,
];

function screenOf(screenId: string): ClientScreenSpec {
  const screen = PLUGIN_SCREENS.find((item) => item.screenId === screenId);
  if (!screen) throw new Error(`缺少屏幕 ${screenId}`);
  return screen;
}

/** 行动点可达路径：工具栏/弹窗按钮接线 + 表格行操作列 + 弹窗提交 */
function reachableActionIds(screen: ClientScreenSpec): Set<string> {
  const binding = SCREEN_ACTION_BINDINGS[screen.screenId];
  const ids = new Set<string>(Object.values(binding?.elementActionIds ?? {}));
  for (const grid of screen.grids) for (const id of grid.rowActionIds) ids.add(id);
  for (const dialog of screen.dialogs) ids.add(dialog.submitActionId);
  return ids;
}

describe('UI 原型布局与控件映射契约（S18~S19）', () => {
  it('两屏 screenType 均取自布局规则表：一个列表维护 + 一个查询列表', () => {
    for (const screen of PLUGIN_SCREENS) {
      expect(SCREEN_LAYOUT_RULES[screen.screenType]).toBeDefined();
    }
    expect(PLUGIN_SCREENS.map((screen) => screen.screenType)).toEqual(['LIST_MAINTENANCE', 'QUERY_LIST']);
    expect(PLUGIN_SCREENS[0]?.layoutSourceRef).toBe('yaml/mu-ui-model.yaml L1543~L1566');
    expect(PLUGIN_SCREENS[1]?.layoutSourceRef).toBe('yaml/mu-ui-model.yaml L1638~L1649');
  });

  it('LIST_MAINTENANCE 走弹窗编辑（S18 两个弹窗），QUERY_LIST 不走弹窗', () => {
    const manager = screenOf('frmPluginManager');
    expect(SCREEN_LAYOUT_RULES[manager.screenType].editViaDialog).toBe(true);
    expect(manager.dialogs).toHaveLength(2);
    expect(manager.dialogs.map((dialog) => [dialog.dialogId, dialog.controlsPerRow])).toEqual([
      ['dlgPluginInstall', 2],
      ['dlgPluginCompat', 1],
    ]);
    const query = screenOf('frmPluginQuery');
    expect(SCREEN_LAYOUT_RULES[query.screenType].editViaDialog).toBe(false);
    expect(query.dialogs).toHaveLength(0);
  });

  it('表格贡献指向 GRID 元素，行操作与列控件合法，两屏均非表格内编辑', () => {
    for (const screen of PLUGIN_SCREENS) {
      expect(screen.grids.length, screen.screenId).toBe(1);
      const actionIds = new Set(screen.actions.map((action) => action.actionId));
      for (const grid of screen.grids) {
        const element = screen.elements.find((item) => item.id === grid.elementId);
        expect(element?.type, `${screen.screenId}.${grid.elementId}`).toBe('GRID');
        expect(grid.columns.length).toBeGreaterThan(0);
        expect(grid.inlineEditable).toBe(false);
        for (const actionId of grid.rowActionIds) expect(actionIds.has(actionId)).toBe(true);
        for (const column of grid.columns) {
          if (column.controlType !== undefined) expect(CONTROL_TYPES).toContain(column.controlType);
          if (column.optionsRef !== undefined) expect(OPTION_SETS).toContain(column.optionsRef);
          if (column.optionValues !== undefined) {
            expect(PLUGIN_ENUM_VALUES, `${screen.screenId}.${column.field}`).toContain(column.optionValues);
          }
        }
      }
    }
  });

  it('S18 行操作为卸载/启停/兼容与配置，S19 无行操作', () => {
    expect(screenOf('frmPluginManager').grids[0]?.rowActionIds).toEqual([
      'actPluginUninstall',
      'actPluginToggle',
      'actPluginViewCompat',
    ]);
    expect(screenOf('frmPluginQuery').grids[0]?.rowActionIds).toEqual([]);
  });

  it('S18 列表 8 列与 yaml 布局一致，结果列名为中文标签', () => {
    const grid = screenOf('frmPluginManager').grids[0];
    expect(grid?.columns.map((column) => [column.field, column.label])).toEqual([
      ['bundleName', '组合包名称'],
      ['bundleVersion', '版本'],
      ['installStatus', '安装状态'],
      ['enableStatus', '启用状态'],
      ['pluginName', '插件名称'],
      ['pluginVersion', '插件版本'],
      ['compatStatus', '兼容状态'],
      ['pluginEnabledStatus', '插件项启用状态'],
    ]);
    expect(grid?.columns.every((column) => column.supplementRef === undefined)).toBe(true);
  });

  it('弹窗贡献的元素、开启操作点与提交操作点都存在，取消按钮是本地操作', () => {
    for (const screen of PLUGIN_SCREENS) {
      const elementIds = new Set(screen.elements.map((element) => element.id));
      const actionIds = new Set(screen.actions.map((action) => action.actionId));
      for (const dialog of screen.dialogs) {
        expect(dialog.elementIds.length).toBeGreaterThan(0);
        for (const elementId of dialog.elementIds) expect(elementIds.has(elementId)).toBe(true);
        expect(actionIds.has(dialog.openedByActionId)).toBe(true);
        expect(actionIds.has(dialog.submitActionId)).toBe(true);
        if (dialog.cancelElementId !== undefined) {
          expect(elementIds.has(dialog.cancelElementId)).toBe(true);
          expect(isLocalElement(screen.screenId, dialog.cancelElementId)).toBe(true);
        }
      }
    }
    expect(screenOf('frmPluginManager').dialogs[0]).toMatchObject({
      dialogId: 'dlgPluginInstall',
      title: '安装组合包',
      openedByActionId: 'actPluginInstall',
      submitActionId: 'actPluginInstallConfirm',
      cancelElementId: 'btnCancel',
    });
    expect(screenOf('frmPluginManager').dialogs[1]).toMatchObject({
      dialogId: 'dlgPluginCompat',
      title: '插件兼容性与配置',
      openedByActionId: 'actPluginViewCompat',
      submitActionId: 'actPluginViewCompat',
      cancelElementId: 'btnCancel',
    });
  });

  it('S19 分页与汇总逐字取自 REP-05，S18 列表沿用同一默认口径', () => {
    expect(screenOf('frmPluginQuery').pagination).toEqual(PLUGIN_QUERY_PAGINATION);
    expect(PLUGIN_QUERY_PAGINATION).toEqual({
      enabled: REP05_PAGINATION.enabled,
      defaultPageSize: REP05_PAGINATION.defaultPageSize,
      pageSizeOptions: REP05_PAGE_SIZE_OPTIONS,
      maxPageSize: REP05_PAGINATION.maxPageSize,
    });
    expect(screenOf('frmPluginManager').pagination).toEqual(PLUGIN_LIST_PAGINATION);
    expect(PLUGIN_LIST_PAGINATION).toEqual(PLUGIN_QUERY_PAGINATION);
    expect(REP05_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(REP05_PAGINATION.defaultPageSize).toBe(20);
    expect(REP05_PAGINATION.maxPageSize).toBe(100);
    expect(screenOf('frmPluginManager').summary).toBeUndefined();
    const query = screenOf('frmPluginQuery');
    expect(query.summary?.scope).toBe('FILTERED_ALL');
    expect(query.summary?.metrics).toEqual(
      REP05_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(query.summary?.metrics.map((metric) => metric.label)).toEqual([
      '组合包总数',
      '已安装数',
      '不兼容插件数',
    ]);
    for (const metric of query.summary?.metrics ?? []) {
      expect(metric.sourceRef).toBe(PLUGIN_SUPPLEMENT_SOURCE_REF);
    }
  });

  it('S19 结果 14 列与 REP-05 对齐，条件控件候选值与 REP-05 参数枚举一致', () => {
    const screen = screenOf('frmPluginQuery');
    const columns = screen.grids[0]?.columns ?? [];
    expect(columns.map((column) => column.field)).toEqual([...REP05_RESULT_COLUMNS]);
    expect(columns.map((column) => column.label)).toEqual(
      REP05_RESULT_COLUMNS.map((field) => REP05_COLUMN_LABELS[field]),
    );
    expect(columns.find((column) => column.field === 'pluginCount')?.controlType).toBe('NUMBER');
    expect(columns.find((column) => column.field === 'compatibleCount')?.controlType).toBe('NUMBER');
    expect(columns.find((column) => column.field === 'incompatibleCount')?.controlType).toBe('NUMBER');
    expect(columns.find((column) => column.field === 'lastModifiedTime')?.controlType).toBe('DATEPICKER');
    expect(columns.find((column) => column.field === 'installStatus')?.optionValues).toEqual(
      PLUGIN_INSTALL_STATUSES,
    );
    expect(columns.find((column) => column.field === 'enableStatus')?.optionValues).toEqual(
      PLUGIN_BUNDLE_ENABLE_STATUSES,
    );
    expect(columns.find((column) => column.field === 'compatStatus')?.optionValues).toEqual(
      PLUGIN_COMPAT_STATUSES,
    );
    const enabledColumn = columns.find((column) => column.field === 'pluginEnabledStatus');
    expect(enabledColumn?.optionValues).toEqual(PLUGIN_ENABLED_STATUSES);
    expect(enabledColumn?.supplementRef).toBe(PLUGIN_SUPPLEMENT_SOURCE_REF);
    expect(columns.filter((column) => column.supplementRef !== undefined)).toHaveLength(1);

    const byId = new Map(screen.elements.map((element) => [element.id, element]));
    expect(byId.get('cboInstallStatus')?.optionValues).toEqual(PLUGIN_INSTALL_STATUSES);
    expect(byId.get('cboBundleEnableStatus')?.optionValues).toEqual(PLUGIN_BUNDLE_ENABLE_STATUSES);
    expect(byId.get('cboCompatStatus')?.optionValues).toEqual(PLUGIN_COMPAT_STATUSES);
    expect(byId.get('cboPluginEnabledStatus')?.optionValues).toEqual(PLUGIN_ENABLED_STATUSES);
    expect(byId.get('cboInstallStatus')?.dataBinding).toBe('installStatus');
    expect(byId.get('cboBundleEnableStatus')?.dataBinding).toBe('bundleEnableStatus');
    expect(byId.get('cboCompatStatus')?.dataBinding).toBe('compatStatus');
    expect(byId.get('cboPluginEnabledStatus')?.dataBinding).toBe('pluginEnabledStatus');
    expect(byId.get('txtBundleKeyword')?.dataBinding).toBe('bundleKeyword');
    expect(byId.get('txtPluginKeyword')?.dataBinding).toBe('pluginKeyword');
    expect(byId.get('cboExportFormat')?.type).toBe('COMBO');
    expect(byId.get('cboExportFormat')?.required).toBe(true);
    expect(byId.get('cboExportFormat')?.dataBinding).toBe('format');
    expect(byId.get('cboExportFormat')?.optionValues).toEqual(REP05_EXPORT_FORMATS.map((item) => item.format));
    expect(byId.get('cboExportFormat')?.supplementRef).toBe(REP05_EXPORT_SOURCE_REF);
    expect(byId.get('cboExportFormat')?.supplementRef).toBe(PLUGIN_SUPPLEMENT_SOURCE_REF);
  });

  it('S18 维护控件覆盖必填与可选口径，只读兼容详情带布局溯源', () => {
    const byId = new Map(screenOf('frmPluginManager').elements.map((element) => [element.id, element]));
    expect(byId.get('txtBundleName')?.type).toBe('TEXTBOX');
    expect(byId.get('txtBundleName')?.io).toBe('I');
    expect(byId.get('txtBundleName')?.required).toBe(true);
    expect(byId.get('txtBundleName')?.dataBinding).toBe('bundleName');
    expect(byId.get('txtBundleVersion')?.io).toBe('I');
    expect(byId.get('txtBundleVersion')?.required).toBe(false);
    expect(byId.get('txtBundleVersion')?.dataBinding).toBe('bundleVersion');
    expect(byId.get('grdList')?.io).toBe('O');
    expect(byId.get('txtCompatDetail')?.type).toBe('TEXTAREA');
    expect(byId.get('txtCompatDetail')?.io).toBe('O');
    expect(byId.get('txtCompatDetail')?.required).toBe(false);
    expect(byId.get('txtCompatDetail')?.dataBinding).toBe('configSummary');
    expect(byId.get('txtCompatDetail')?.supplementRef).toBe(PLUGIN_COMPAT_DETAIL_SOURCE_REF);
    expect(screenOf('frmPluginManager').elements.filter((element) => element.supplementRef !== undefined)).toHaveLength(1);
  });

  it('所有出现的控件类型都在强制控件映射规则内（BUTTON/GRID 为结构控件）', () => {
    const mapped = new Set<string>(CONTROL_MAPPING_RULES.map((rule) => rule.controlType));
    const used = new Set<ControlType>();
    for (const screen of PLUGIN_SCREENS) {
      for (const element of screen.elements) used.add(element.type);
      for (const grid of screen.grids) {
        for (const column of grid.columns) if (column.controlType) used.add(column.controlType);
      }
    }
    for (const type of used) {
      expect(mapped.has(type) || type === 'BUTTON' || type === 'GRID', type).toBe(true);
    }
    expect([...used]).toContain('TEXTAREA');
    expect([...used]).toContain('TEXTBOX');
    expect([...used]).toContain('COMBO');
    expect([...used]).toContain('NUMBER');
    expect([...used]).toContain('DATEPICKER');
    expect([...used]).not.toContain('POPUP_SELECT');
  });

  it('输入元素给出数据绑定与合法 io；BUTTON/GRID 无绑定；候选值只来自 contracts 枚举', () => {
    for (const screen of PLUGIN_SCREENS) {
      for (const element of screen.elements) {
        if (element.io !== undefined) expect(ELEMENT_IOS).toContain(element.io);
        if (element.type === 'BUTTON' || element.type === 'GRID') {
          expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeUndefined();
          continue;
        }
        expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeTruthy();
        if (element.type === 'COMBO') {
          expect(
            element.optionValues !== undefined || element.optionsRef !== undefined,
            `${screen.screenId}.${element.id} 缺少候选值`,
          ).toBe(true);
          if (element.optionValues !== undefined) {
            expect(PLUGIN_ENUM_VALUES, `${screen.screenId}.${element.id}`).toContain(element.optionValues);
          }
        }
      }
    }
    for (const screen of PLUGIN_SCREENS) {
      for (const element of screen.elements) {
        if (element.optionsRef !== undefined) expect(OPTION_SETS).toContain(element.optionsRef);
      }
    }
  });

  it('8 个行动点全部可从界面触达，且接线不重不漏', () => {
    const all = new Set<string>();
    for (const screen of PLUGIN_SCREENS) {
      const binding = SCREEN_ACTION_BINDINGS[screen.screenId];
      expect(binding, screen.screenId).toBeDefined();
      const elementIds = new Set(screen.elements.map((element) => element.id));
      const actionIds = new Set(screen.actions.map((action) => action.actionId));
      const local = new Set(binding?.localElementIds ?? []);
      for (const [elementId, actionId] of Object.entries(binding?.elementActionIds ?? {})) {
        expect(elementIds.has(elementId), `${screen.screenId}.${elementId}`).toBe(true);
        expect(actionIds.has(actionId), `${screen.screenId}.${actionId}`).toBe(true);
        expect(local.has(elementId)).toBe(false);
        expect(screen.elements.find((item) => item.id === elementId)?.type).toBe('BUTTON');
      }
      for (const elementId of local) {
        expect(elementIds.has(elementId), `${screen.screenId}.${elementId}`).toBe(true);
        expect(actionIdOfElement(screen.screenId, elementId)).toBeUndefined();
      }
      const reachable = reachableActionIds(screen);
      expect([...reachable].sort()).toEqual([...actionIds].sort());
      for (const actionId of reachable) {
        expect(all.has(actionId), actionId).toBe(false);
        all.add(actionId);
      }
      for (const element of screen.elements.filter((item) => item.type === 'BUTTON')) {
        const wired = actionIdOfElement(screen.screenId, element.id) !== undefined;
        expect(wired || local.has(element.id), `${screen.screenId}.${element.id}`).toBe(true);
      }
    }
    expect(all.size).toBe(8);
    expect([...all].sort()).toEqual([
      'actPluginInstall',
      'actPluginInstallConfirm',
      'actPluginQuery',
      'actPluginQueryExport',
      'actPluginRefresh',
      'actPluginToggle',
      'actPluginUninstall',
      'actPluginViewCompat',
    ]);
  });

  it('未知屏幕的接线查询返回空值而不抛错', () => {
    expect(actionIdOfElement('frmUnknown', 'btnRefresh')).toBeUndefined();
    expect(isLocalElement('frmUnknown', 'btnExit')).toBe(false);
    expect(SCREEN_ACTION_BINDINGS.frmUnknown).toBeUndefined();
  });
});
