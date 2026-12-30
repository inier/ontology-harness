import { describe, expect, it } from 'vitest';
import {
  CONTROL_MAPPING_RULES,
  CONTROL_TYPES,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  MODEL_STATUSES,
  OPTION_SETS,
  RELEASE_STATUSES,
  REP01_COLUMN_LABELS,
  REP01_PAGINATION,
  REP01_PAGE_SIZE_OPTIONS,
  REP01_RESULT_COLUMNS,
  REP01_SUMMARY_METRICS,
  SCREEN_LAYOUT_RULES,
  VALIDATION_RESULTS,
  type ClientScreenSpec,
  type ControlType,
} from '@ontology-harness/contracts';
import { ONTOLOGY_SCREENS } from '../src/client.js';
import {
  SCREEN_ACTION_BINDINGS,
  actionIdOfElement,
  isLocalElement,
} from '../src/screens/action-bindings.js';

const ENUM_VALUES: Readonly<Record<string, readonly string[]>> = {
  MODEL_STATUSES,
  VALIDATION_RESULTS,
  ELEMENT_TYPES,
  ENABLED_STATUSES,
  RELEASE_STATUSES,
};

function screenOf(screenId: string): ClientScreenSpec {
  const screen = ONTOLOGY_SCREENS.find((item) => item.screenId === screenId);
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

describe('UI 原型布局与控件映射契约', () => {
  it('四屏 screenType 均取自布局规则表', () => {
    for (const screen of ONTOLOGY_SCREENS) {
      expect(SCREEN_LAYOUT_RULES[screen.screenType]).toBeDefined();
    }
    expect(ONTOLOGY_SCREENS.map((screen) => screen.screenType)).toEqual([
      'LIST_MAINTENANCE',
      'MASTER_DETAIL_FORM',
      'LIST_MAINTENANCE',
      'QUERY_LIST',
    ]);
  });

  it('LIST_MAINTENANCE 走弹窗编辑，MASTER_DETAIL_FORM/QUERY_LIST 不走弹窗', () => {
    for (const screen of ONTOLOGY_SCREENS) {
      const rule = SCREEN_LAYOUT_RULES[screen.screenType];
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

  it('表格贡献指向 GRID 元素，行操作与列控件合法', () => {
    for (const screen of ONTOLOGY_SCREENS) {
      expect(screen.grids.length, screen.screenId).toBeGreaterThan(0);
      const actionIds = new Set(screen.actions.map((action) => action.actionId));
      for (const grid of screen.grids) {
        const element = screen.elements.find((item) => item.id === grid.elementId);
        expect(element?.type, `${screen.screenId}.${grid.elementId}`).toBe('GRID');
        expect(grid.columns.length).toBeGreaterThan(0);
        expect(grid.inlineEditable).toBe(screen.screenType === 'MASTER_DETAIL_FORM');
        for (const actionId of grid.rowActionIds) expect(actionIds.has(actionId)).toBe(true);
        for (const column of grid.columns) {
          if (column.controlType !== undefined) expect(CONTROL_TYPES).toContain(column.controlType);
          if (column.optionsRef !== undefined) {
            expect(OPTION_SETS).toContain(column.optionsRef);
            expect(ENUM_VALUES[column.optionsRef]?.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('S02 从表七列全部可表格内编辑，并提供增加行/删除行', () => {
    const screen = screenOf('frmOntologyElementEdit');
    const grid = screen.grids[0];
    expect(grid?.columns.map((column) => column.field)).toEqual([
      'elementType',
      'elementKey',
      'elementName',
      'parentDefKey',
      'relatedDefKey',
      'definitionContent',
      'enabledStatus',
    ]);
    expect(grid?.columns.every((column) => column.editable === true)).toBe(true);
    expect(grid?.deleteRowLabel).toBe('删除');
    expect(grid?.inlineEditable).toBe(true);
    expect(actionIdOfElement(screen.screenId, 'btnAddRow')).toBeUndefined();
    expect(isLocalElement(screen.screenId, 'btnAddRow')).toBe(true);
    const comboFields = grid?.columns.filter((column) => column.controlType === 'COMBO').map((column) => column.optionsRef);
    expect(comboFields).toEqual(['ELEMENT_TYPES', 'ENABLED_STATUSES']);
  });

  it('弹窗贡献的元素、开启操作点与提交操作点都存在', () => {
    for (const screen of ONTOLOGY_SCREENS) {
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
  });

  it('列表/查询屏分页口径逐字取自 REP-01 增补，主从表屏无分页', () => {
    for (const screen of ONTOLOGY_SCREENS) {
      if (screen.screenType === 'MASTER_DETAIL_FORM') {
        expect(screen.pagination, screen.screenId).toBeUndefined();
        continue;
      }
      expect(screen.pagination).toEqual({
        enabled: REP01_PAGINATION.enabled,
        defaultPageSize: REP01_PAGINATION.defaultPageSize,
        pageSizeOptions: REP01_PAGE_SIZE_OPTIONS,
        maxPageSize: REP01_PAGINATION.maxPageSize,
      });
    }
    expect(REP01_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(REP01_PAGINATION.defaultPageSize).toBe(20);
  });

  it('S04 结果列与顶部汇总逐字取自 REP-01 增补口径', () => {
    const screen = screenOf('frmOntologyQuery');
    expect(screen.grids[0]?.columns.map((column) => column.field)).toEqual([...REP01_RESULT_COLUMNS]);
    expect(screen.grids[0]?.columns.map((column) => column.label)).toEqual(
      REP01_RESULT_COLUMNS.map((field) => REP01_COLUMN_LABELS[field]),
    );
    expect(screen.summary?.scope).toBe('FILTERED_ALL');
    expect(screen.summary?.metrics.map((metric) => metric.id)).toEqual(
      REP01_SUMMARY_METRICS.map((metric) => metric.id),
    );
    expect(screen.summary?.metrics.map((metric) => metric.label)).toEqual(['模型总数', '已发布模型数', '最近校验不通过模型数']);
    for (const metric of screen.summary?.metrics ?? []) {
      expect(metric.sourceRef).toContain('OPEN-03');
    }
    for (const other of ONTOLOGY_SCREENS.filter((item) => item.screenId !== screen.screenId)) {
      expect(other.summary, other.screenId).toBeUndefined();
    }
  });

  it('S04 增补条件与导出格式带 OPEN 溯源，关键词条件覆盖名称与编码', () => {
    const screen = screenOf('frmOntologyQuery');
    const byId = new Map(screen.elements.map((element) => [element.id, element]));
    expect(byId.get('txtModelKeyword')?.supplementRef).toBe('OPEN-01');
    expect(byId.get('dtpReleasedFrom')?.supplementRef).toBe('OPEN-02');
    expect(byId.get('dtpReleasedTo')?.supplementRef).toBe('OPEN-02');
    expect(byId.get('dtpReleasedFrom')?.label).toBe('最近发布时间从');
    expect(byId.get('dtpReleasedTo')?.label).toBe('最近发布时间到');
    expect(byId.get('cboExportFormat')?.supplementRef).toBe('OPEN-04');
    expect(byId.get('cboExportFormat')?.type).toBe('COMBO');
    expect(byId.get('dtpReleasedFrom')?.type).toBe('DATEPICKER');
  });

  it('所有出现的控件类型都在强制控件映射规则内（BUTTON/GRID 为结构控件）', () => {
    const mapped = new Set<string>(CONTROL_MAPPING_RULES.map((rule) => rule.controlType));
    const used = new Set<ControlType>();
    for (const screen of ONTOLOGY_SCREENS) {
      for (const element of screen.elements) used.add(element.type);
      for (const grid of screen.grids) {
        for (const column of grid.columns) if (column.controlType) used.add(column.controlType);
      }
    }
    for (const type of used) {
      expect(mapped.has(type) || type === 'BUTTON' || type === 'GRID', type).toBe(true);
    }
    expect(CONTROL_MAPPING_RULES).toHaveLength(7);
  });

  it('输入元素给出数据绑定，枚举元素只引用 contracts 枚举集', () => {
    for (const screen of ONTOLOGY_SCREENS) {
      for (const element of screen.elements) {
        if (element.type === 'BUTTON' || element.type === 'GRID') {
          expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeUndefined();
          continue;
        }
        expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeTruthy();
        if (element.optionsRef !== undefined) expect(OPTION_SETS).toContain(element.optionsRef);
      }
    }
    const statusElement = screenOf('frmOntologyQuery').elements.find((item) => item.id === 'cboModelStatus');
    expect(statusElement?.optionsRef).toBe('MODEL_STATUSES');
  });

  it('21 个行动点全部可从界面触达，且接线不重不漏', () => {
    const all = new Set<string>();
    for (const screen of ONTOLOGY_SCREENS) {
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
      // 每个 BUTTON 元素要么接线到操作点，要么显式登记为本地操作
      for (const element of screen.elements.filter((item) => item.type === 'BUTTON')) {
        const wired = actionIdOfElement(screen.screenId, element.id) !== undefined;
        expect(wired || local.has(element.id), `${screen.screenId}.${element.id}`).toBe(true);
      }
    }
    expect(all.size).toBe(21);
  });

  it('未知屏幕的接线查询返回空值而不抛错', () => {
    expect(actionIdOfElement('frmUnknown', 'btnAdd')).toBeUndefined();
    expect(isLocalElement('frmUnknown', 'btnExit')).toBe(false);
  });
});