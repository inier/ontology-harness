import { describe, expect, it } from 'vitest';
import {
  CONTROL_MAPPING_RULES,
  CONTROL_TYPES,
  ENABLED_STATUSES,
  INVOCATION_POLICIES,
  OPTION_SETS,
  REP03_COLUMN_LABELS,
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_PAGINATION,
  REP03_PAGE_SIZE_OPTIONS,
  REP03_RESULT_COLUMNS,
  REP03_SUMMARY_METRICS,
  SCREEN_LAYOUT_RULES,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  type ClientScreenSpec,
  type ControlType,
} from '@ontology-harness/contracts';
import { SKILL_SCREENS } from '../src/client.js';
import {
  SCREEN_ACTION_BINDINGS,
  actionIdOfElement,
  isLocalElement,
} from '../src/screens/action-bindings.js';
import {
  HAS_VALID_BINDING_VALUES,
  INVOCATION_POLICY_VALUES,
  SKILL_EXPORT_FORMATS,
  SKILL_LIST_PAGINATION,
  SKILL_QUERY_PAGINATION,
  SKILL_SOURCE_TYPE_VALUES,
  SKILL_STATUS_VALUES,
  SKILL_SUPPLEMENT_SOURCE_REF,
} from '../src/screens/skill-ui-options.js';

const ENUM_VALUES: Readonly<Record<string, readonly string[]>> = { ENABLED_STATUSES };
const SKILL_ENUM_VALUES: readonly (readonly string[])[] = [
  SKILL_STATUS_VALUES,
  INVOCATION_POLICY_VALUES,
  SKILL_SOURCE_TYPE_VALUES,
  HAS_VALID_BINDING_VALUES,
  SKILL_EXPORT_FORMATS,
];

/** S12 建模两个弹窗（导入 / 策略），S11 一个，S13 为查询屏无弹窗 */
const DIALOG_COUNTS: Readonly<Record<string, number>> = {
  frmSkillSourceList: 1,
  frmSkillList: 2,
  frmSkillQuery: 0,
};

function screenOf(screenId: string): ClientScreenSpec {
  const screen = SKILL_SCREENS.find((item) => item.screenId === screenId);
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

describe('UI 原型布局与控件映射契约（S11~S13）', () => {
  it('三屏 screenType 均取自布局规则表：两个列表维护 + 一个查询列表', () => {
    for (const screen of SKILL_SCREENS) {
      expect(SCREEN_LAYOUT_RULES[screen.screenType]).toBeDefined();
    }
    expect(SKILL_SCREENS.map((screen) => screen.screenType)).toEqual([
      'LIST_MAINTENANCE',
      'LIST_MAINTENANCE',
      'QUERY_LIST',
    ]);
  });

  it('LIST_MAINTENANCE 走弹窗编辑（S12 两个弹窗），每行控件数一致；QUERY_LIST 不走弹窗', () => {
    for (const screen of SKILL_SCREENS) {
      const rule = SCREEN_LAYOUT_RULES[screen.screenType];
      expect(screen.dialogs.length, screen.screenId).toBe(DIALOG_COUNTS[screen.screenId]);
      if (rule.editViaDialog) {
        expect(screen.dialogs.length, screen.screenId).toBeGreaterThan(0);
        for (const dialog of screen.dialogs) {
          expect(dialog.controlsPerRow).toBe(rule.controlsPerRow);
        }
      } else {
        expect(screen.dialogs, screen.screenId).toHaveLength(0);
      }
    }
  });

  it('表格贡献指向 GRID 元素，行操作与列控件合法，三屏均非表格内编辑', () => {
    for (const screen of SKILL_SCREENS) {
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
          if (column.optionsRef !== undefined) {
            expect(OPTION_SETS).toContain(column.optionsRef);
            expect(ENUM_VALUES[column.optionsRef]?.length).toBeGreaterThan(0);
          }
          if (column.optionValues !== undefined) {
            expect(SKILL_ENUM_VALUES, `${screen.screenId}.${column.field}`).toContain(column.optionValues);
          }
        }
      }
    }
  });

  it('S11 行操作为编辑/启停，S12 为策略/启停/下架/删除，S13 无行操作', () => {
    expect(screenOf('frmSkillSourceList').grids[0]?.rowActionIds).toEqual(['actSourceEdit', 'actSourceToggle']);
    expect(screenOf('frmSkillList').grids[0]?.rowActionIds).toEqual([
      'actSkillPolicy',
      'actSkillToggle',
      'actSkillRemove',
      'actSkillDelete',
    ]);
    expect(screenOf('frmSkillQuery').grids[0]?.rowActionIds).toEqual([]);
  });

  it('弹窗贡献的元素、开启操作点与提交操作点都存在，取消按钮是本地操作', () => {
    for (const screen of SKILL_SCREENS) {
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
    expect(screenOf('frmSkillSourceList').dialogs[0]).toMatchObject({
      dialogId: 'dlgSkillSource',
      openedByActionId: 'actSourceAdd',
      submitActionId: 'actSourceSave',
      cancelElementId: 'btnCancel',
    });
    expect(screenOf('frmSkillList').dialogs.map((dialog) => dialog.dialogId)).toEqual([
      'dlgSkillImport',
      'dlgSkillPolicy',
    ]);
    expect(screenOf('frmSkillList').dialogs[0]).toMatchObject({
      openedByActionId: 'actSkillImport',
      submitActionId: 'actSkillImportConfirm',
      cancelElementId: 'btnCancel',
    });
    expect(screenOf('frmSkillList').dialogs[1]).toMatchObject({
      openedByActionId: 'actSkillPolicy',
      submitActionId: 'actSkillPolicySave',
      cancelElementId: 'btnCancel',
    });
  });

  it('S13 分页逐字取自 REP-03，S11/S12 沿用同一默认口径', () => {
    expect(screenOf('frmSkillQuery').pagination).toEqual(SKILL_QUERY_PAGINATION);
    expect(SKILL_QUERY_PAGINATION).toEqual({
      enabled: REP03_PAGINATION.enabled,
      defaultPageSize: REP03_PAGINATION.defaultPageSize,
      pageSizeOptions: REP03_PAGE_SIZE_OPTIONS,
      maxPageSize: REP03_PAGINATION.maxPageSize,
    });
    for (const screenId of ['frmSkillSourceList', 'frmSkillList']) {
      expect(screenOf(screenId).pagination, screenId).toEqual(SKILL_LIST_PAGINATION);
    }
    expect(REP03_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(REP03_PAGINATION.defaultPageSize).toBe(20);
    expect(REP03_PAGINATION.maxPageSize).toBe(100);
  });

  it('S13 结果 11 列与顶部三项汇总逐字取自 REP-03，两个维护屏无汇总', () => {
    const screen = screenOf('frmSkillQuery');
    expect(screen.grids[0]?.columns.map((column) => column.field)).toEqual([...REP03_FULL_RESULT_COLUMNS]);
    expect(screen.grids[0]?.columns.map((column) => column.label)).toEqual(
      REP03_FULL_RESULT_COLUMNS.map((field) => REP03_FULL_COLUMN_LABELS[field]),
    );
    expect(screen.grids[0]?.columns).toHaveLength(REP03_RESULT_COLUMNS.length + 1);
    expect(screen.summary?.scope).toBe('FILTERED_ALL');
    expect(screen.summary?.metrics).toEqual(
      REP03_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(screen.summary?.metrics.map((metric) => metric.label)).toEqual(['技能总数', '已启用技能数', '被有效绑定技能数']);
    for (const metric of screen.summary?.metrics ?? []) {
      expect(metric.sourceRef).toBe(SKILL_SUPPLEMENT_SOURCE_REF);
    }
    for (const screenId of ['frmSkillSourceList', 'frmSkillList']) {
      expect(screenOf(screenId).summary, screenId).toBeUndefined();
    }
  });

  it('S13 条件控件类型与 REP-03 参数类型对齐，布尔条件用是/否候选', () => {
    const byId = new Map(screenOf('frmSkillQuery').elements.map((element) => [element.id, element]));
    expect(byId.get('pslSource')?.type).toBe('POPUP_SELECT');
    expect(byId.get('pslSource')?.dataBinding).toBe('sourceCode');
    expect(byId.get('cboSkillStatus')?.optionValues).toEqual(SKILL_STATUSES);
    expect(byId.get('cboInvocationPolicy')?.optionValues).toEqual(INVOCATION_POLICIES);
    expect(byId.get('cboHasValidBinding')?.type).toBe('COMBO');
    expect(byId.get('cboHasValidBinding')?.optionValues).toEqual(['是', '否']);
    expect(byId.get('cboHasValidBinding')?.dataBinding).toBe('hasValidBinding');
    expect(byId.get('pslBoundApp')?.type).toBe('POPUP_SELECT');
    expect(byId.get('pslBoundApp')?.dataBinding).toBe('boundAppCode');
    expect(byId.get('txtKeyword')?.dataBinding).toBe('keyword');
    expect(byId.get('cboExportFormat')?.required).toBe(true);
    expect(byId.get('cboExportFormat')?.optionValues).toEqual(['XLSX', 'CSV']);
    const columns = screenOf('frmSkillQuery').grids[0]?.columns ?? [];
    expect(columns.find((column) => column.field === 'validAppCount')?.controlType).toBe('NUMBER');
    expect(columns.find((column) => column.field === 'invalidAppCount')?.controlType).toBe('NUMBER');
    expect(columns.find((column) => column.field === 'enabledAt')?.controlType).toBe('DATEPICKER');
    expect(columns.find((column) => column.field === 'skillStatus')?.optionValues).toEqual(SKILL_STATUSES);
    expect(columns.find((column) => column.field === 'boundAppNames')?.supplementRef).toBe(SKILL_SUPPLEMENT_SOURCE_REF);
    expect(columns.find((column) => column.field === 'sourceName')?.label).toBe(REP03_COLUMN_LABELS.sourceName);
  });

  it('S11/S12 维护控件覆盖 yaml 必填项，来源状态走 optionsRef、技能枚举走 optionValues', () => {
    const source = new Map(screenOf('frmSkillSourceList').elements.map((element) => [element.id, element]));
    expect(source.get('txtSourceName')?.required).toBe(true);
    expect(source.get('txtSourcePath')?.required).toBe(true);
    expect(source.get('cboSourceType')?.optionValues).toEqual(SKILL_SOURCE_TYPES);
    expect(source.get('cboSourceStatus')?.optionsRef).toBe('ENABLED_STATUSES');
    expect(source.get('txtaRemark')?.required).toBe(false);
    const skill = new Map(screenOf('frmSkillList').elements.map((element) => [element.id, element]));
    expect(skill.get('pslSource')?.type).toBe('POPUP_SELECT');
    expect(skill.get('txtSkillKey')?.required).toBe(true);
    expect(skill.get('txtaInstruction')?.type).toBe('TEXTAREA');
    expect(skill.get('cboInvocationPolicy')?.optionValues).toEqual(INVOCATION_POLICIES);
    expect(skill.get('txtaSkillConfirm')?.io).toBe('O');
  });

  it('所有出现的控件类型都在强制控件映射规则内（BUTTON/GRID 为结构控件）', () => {
    const mapped = new Set<string>(CONTROL_MAPPING_RULES.map((rule) => rule.controlType));
    const used = new Set<ControlType>();
    for (const screen of SKILL_SCREENS) {
      for (const element of screen.elements) used.add(element.type);
      for (const grid of screen.grids) {
        for (const column of grid.columns) if (column.controlType) used.add(column.controlType);
      }
    }
    for (const type of used) {
      expect(mapped.has(type) || type === 'BUTTON' || type === 'GRID', type).toBe(true);
    }
    expect(CONTROL_MAPPING_RULES).toHaveLength(7);
    expect([...used]).toContain('TEXTAREA');
    expect([...used]).toContain('POPUP_SELECT');
    expect([...used]).toContain('NUMBER');
    expect([...used]).toContain('DATEPICKER');
  });

  it('输入元素给出数据绑定；optionsRef 只引用 OPTION_SETS，技能枚举走 optionValues', () => {
    for (const screen of SKILL_SCREENS) {
      for (const element of screen.elements) {
        if (element.type === 'BUTTON' || element.type === 'GRID') {
          expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeUndefined();
          continue;
        }
        expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeTruthy();
        if (element.optionsRef !== undefined) expect(OPTION_SETS).toContain(element.optionsRef);
        if (element.optionValues !== undefined) {
          expect(SKILL_ENUM_VALUES, `${screen.screenId}.${element.id}`).toContain(element.optionValues);
        }
        if (element.type === 'COMBO') {
          expect(
            element.optionsRef !== undefined || element.optionValues !== undefined,
            `${screen.screenId}.${element.id} 缺少候选值`,
          ).toBe(true);
        }
      }
    }
  });

  it('13 个行动点全部可从界面触达，且接线不重不漏', () => {
    const all = new Set<string>();
    for (const screen of SKILL_SCREENS) {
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
    expect(all.size).toBe(13);
  });

  it('未知屏幕的接线查询返回空值而不抛错', () => {
    expect(actionIdOfElement('frmUnknown', 'btnAdd')).toBeUndefined();
    expect(isLocalElement('frmUnknown', 'btnExit')).toBe(false);
  });
});