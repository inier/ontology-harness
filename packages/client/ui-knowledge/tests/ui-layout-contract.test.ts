import { describe, expect, it } from 'vitest';
import {
  ACCESS_TYPES,
  CONTROL_MAPPING_RULES,
  CONTROL_TYPES,
  DOC_STATUSES,
  DOC_TYPES,
  ENABLED_STATUSES,
  KB_STATUSES,
  LINK_STATUSES,
  OBJECT_STATUSES,
  OPTION_SETS,
  REP02_COLUMN_LABELS,
  REP02_PAGINATION,
  REP02_PAGE_SIZE_OPTIONS,
  REP02_RESULT_COLUMNS,
  REP02_SUMMARY_METRICS,
  REP06_COLUMN_LABELS,
  REP06_PAGINATION,
  REP06_PAGE_SIZE_OPTIONS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUMMARY_METRICS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  SCREEN_LAYOUT_RULES,
  type ClientScreenSpec,
  type ControlType,
} from '@ontology-harness/contracts';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import {
  SCREEN_ACTION_BINDINGS,
  actionIdOfElement,
  isLocalElement,
} from '../src/screens/action-bindings.js';
import {
  GRAPH_EXPORT_FORMATS,
  GRAPH_MODEL_FILTER_SOURCE_REF,
  GRAPH_PROVENANCE_SOURCE_REF,
  GRAPH_QUERY_PAGINATION,
  GRAPH_SUPPLEMENT_SOURCE_REF,
  KNOWLEDGE_EXPORT_FORMATS,
  KNOWLEDGE_LIST_PAGINATION,
  KNOWLEDGE_QUERY_PAGINATION,
  KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
  LINK_STATUS_VALUES,
  OBJECT_STATUS_VALUES,
  SEARCH_EVIDENCE_SOURCE_REF,
} from '../src/screens/knowledge-ui-options.js';

const ENUM_VALUES: Readonly<Record<string, readonly string[]>> = { ENABLED_STATUSES };
const KB_ENUM_VALUES: readonly (readonly string[])[] = [
  KB_STATUSES,
  DOC_STATUSES,
  DOC_TYPES,
  ACCESS_TYPES,
  ENABLED_STATUSES,
  KNOWLEDGE_EXPORT_FORMATS,
  OBJECT_STATUS_VALUES,
  LINK_STATUS_VALUES,
  GRAPH_EXPORT_FORMATS,
];

/** 两个查询列表屏幕各自沿用所属报表的分页与汇总口径，其余四屏为列表维护口径 */
const QUERY_SCREENS = ['frmKbDocQuery', 'frmOntologyGraphQuery'];

function screenOf(screenId: string): ClientScreenSpec {
  const screen = KNOWLEDGE_SCREENS.find((item) => item.screenId === screenId);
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

describe('UI 原型布局与控件映射契约（S05~S10）', () => {
  it('六屏 screenType 均取自布局规则表：三个列表维护 + 三个查询列表', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
      expect(SCREEN_LAYOUT_RULES[screen.screenType]).toBeDefined();
    }
    expect(KNOWLEDGE_SCREENS.map((screen) => screen.screenType)).toEqual([
      'LIST_MAINTENANCE',
      'LIST_MAINTENANCE',
      'LIST_MAINTENANCE',
      'QUERY_LIST',
      'QUERY_LIST',
      'QUERY_LIST',
    ]);
  });

  it('LIST_MAINTENANCE 走弹窗编辑且每行控件数一致，QUERY_LIST 不走弹窗', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
      const rule = SCREEN_LAYOUT_RULES[screen.screenType];
      if (rule.editViaDialog) {
        expect(screen.dialogs.length, screen.screenId).toBe(1);
        for (const dialog of screen.dialogs) {
          expect(dialog.controlsPerRow).toBe(rule.controlsPerRow);
        }
      } else {
        expect(screen.dialogs, screen.screenId).toHaveLength(0);
      }
    }
  });

  it('表格贡献指向 GRID 元素，行操作与列控件合法，知识库域六屏均非表格内编辑', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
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
            expect(KB_ENUM_VALUES, `${screen.screenId}.${column.field}`).toContain(column.optionValues);
          }
        }
      }
    }
  });

  it('S05/S06/S07 行操作列覆盖编辑/启停/同步/解析/作废，查询屏无行操作', () => {
    expect(screenOf('frmKbList').grids[0]?.rowActionIds).toEqual(['actKbEdit', 'actKbToggle', 'actKbVoid']);
    expect(screenOf('frmKbDataSourceList').grids[0]?.rowActionIds).toEqual(['actDsEdit', 'actDsSync', 'actDsToggle']);
    expect(screenOf('frmKbDocumentList').grids[0]?.rowActionIds).toEqual(['actDocParse', 'actDocVoid']);
    expect(screenOf('frmKbDocQuery').grids[0]?.rowActionIds).toEqual([]);
    expect(screenOf('frmKbSearchTest').grids[0]?.rowActionIds).toEqual([]);
    expect(screenOf('frmOntologyGraphQuery').grids[0]?.rowActionIds).toEqual([]);
  });

  it('弹窗贡献的元素、开启操作点与提交操作点都存在，取消按钮是本地操作', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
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
    expect(screenOf('frmKbList').dialogs[0]).toMatchObject({
      dialogId: 'dlgKnowledgeBase',
      openedByActionId: 'actKbAdd',
      submitActionId: 'actKbSave',
      cancelElementId: 'btnCancel',
    });
    expect(screenOf('frmKbDocumentList').dialogs[0]?.openedByActionId).toBe('actDocUpload');
  });

  it('S08/S10 分页逐字取自 REP-02/REP-06，其余四屏沿用同一默认口径', () => {
    expect(screenOf('frmKbDocQuery').pagination).toEqual(KNOWLEDGE_QUERY_PAGINATION);
    expect(KNOWLEDGE_QUERY_PAGINATION).toEqual({
      enabled: REP02_PAGINATION.enabled,
      defaultPageSize: REP02_PAGINATION.defaultPageSize,
      pageSizeOptions: REP02_PAGE_SIZE_OPTIONS,
      maxPageSize: REP02_PAGINATION.maxPageSize,
    });
    expect(screenOf('frmOntologyGraphQuery').pagination).toEqual(GRAPH_QUERY_PAGINATION);
    expect(GRAPH_QUERY_PAGINATION).toEqual({
      enabled: REP06_PAGINATION.enabled,
      defaultPageSize: REP06_PAGINATION.defaultPageSize,
      pageSizeOptions: REP06_PAGE_SIZE_OPTIONS,
      maxPageSize: REP06_PAGINATION.maxPageSize,
    });
    for (const screen of KNOWLEDGE_SCREENS.filter((item) => !QUERY_SCREENS.includes(item.screenId))) {
      expect(screen.pagination, screen.screenId).toEqual(KNOWLEDGE_LIST_PAGINATION);
    }
    expect(REP02_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(REP02_PAGINATION.defaultPageSize).toBe(20);
    expect(REP02_PAGINATION.maxPageSize).toBe(100);
    expect(REP06_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
    expect(REP06_PAGINATION.defaultPageSize).toBe(20);
    expect(REP06_PAGINATION.maxPageSize).toBe(100);
  });

  it('S08 结果 11 列与顶部五项汇总逐字取自 REP-02', () => {
    const screen = screenOf('frmKbDocQuery');
    expect(screen.grids[0]?.columns.map((column) => column.field)).toEqual([...REP02_RESULT_COLUMNS]);
    expect(screen.grids[0]?.columns.map((column) => column.label)).toEqual(
      REP02_RESULT_COLUMNS.map((field) => REP02_COLUMN_LABELS[field]),
    );
    expect(screen.grids[0]?.columns).toHaveLength(11);
    expect(screen.summary?.scope).toBe('FILTERED_ALL');
    expect(screen.summary?.metrics.map((metric) => metric.id)).toEqual(REP02_SUMMARY_METRICS.map((metric) => metric.id));
    expect(screen.summary?.metrics.map((metric) => metric.label)).toEqual([
      '文档总数',
      '已索引文档数',
      '解析中数',
      '解析失败数',
      '作废中数',
    ]);
    for (const metric of screen.summary?.metrics ?? []) {
      expect(metric.sourceRef).toBe(KNOWLEDGE_SUPPLEMENT_SOURCE_REF);
    }
    for (const other of KNOWLEDGE_SCREENS.filter((item) => !QUERY_SCREENS.includes(item.screenId))) {
      expect(other.summary, other.screenId).toBeUndefined();
    }
  });

  it('S10 基准 11 列与两项汇总逐字取自 REP-06，溯源增补列追加其后且带增补溯源', () => {
    const screen = screenOf('frmOntologyGraphQuery');
    const columns = screen.grids[0]?.columns ?? [];
    expect(columns).toHaveLength(REP06_RESULT_COLUMNS.length + REP06_SUPPLEMENT_PROVENANCE_COLUMNS.length);
    expect(columns.slice(0, 11).map((column) => column.field)).toEqual([...REP06_RESULT_COLUMNS]);
    expect(columns.slice(0, 11).map((column) => column.label)).toEqual(
      REP06_RESULT_COLUMNS.map((field) => REP06_COLUMN_LABELS[field]),
    );
    expect(columns.slice(11).map((column) => column.field)).toEqual([...REP06_SUPPLEMENT_PROVENANCE_COLUMNS]);
    expect(columns.slice(11).map((column) => column.label)).toEqual(
      REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((field) => REP06_PROVENANCE_COLUMN_LABELS[field]),
    );
    expect(columns.slice(11).every((column) => column.supplementRef === GRAPH_PROVENANCE_SOURCE_REF)).toBe(true);
    expect(screen.summary?.scope).toBe('FILTERED_ALL');
    expect(screen.summary?.metrics).toEqual(
      REP06_SUMMARY_METRICS.map((metric) => ({ id: metric.id, label: metric.label, sourceRef: metric.sourceRef })),
    );
    expect(screen.summary?.metrics.map((metric) => metric.label)).toEqual(['对象实例数', '有效链接实例数']);
    const byId = new Map(screen.elements.map((element) => [element.id, element]));
    expect(byId.get('cboObjectStatus')?.optionValues).toEqual(OBJECT_STATUSES);
    expect(byId.get('cboLinkStatus')?.optionValues).toEqual(LINK_STATUSES);
    expect(byId.get('txtKeyword')?.dataBinding).toBe('keyword');
    expect(byId.get('txtKeyword')?.supplementRef).toBe(GRAPH_SUPPLEMENT_SOURCE_REF);
    expect(byId.get('txtSourceDocKeyword')?.dataBinding).toBe('sourceDocKeyword');
    expect(byId.get('txtSourceDocKeyword')?.supplementRef).toBe(GRAPH_SUPPLEMENT_SOURCE_REF);
    expect(byId.get('cboExportFormat')?.required).toBe(true);
    expect(byId.get('cboExportFormat')?.optionValues).toEqual(['XLSX', 'CSV']);
    expect(byId.get('cboExportFormat')?.supplementRef).toBe(GRAPH_SUPPLEMENT_SOURCE_REF);
    expect(screen.grids[0]?.columns.find((column) => column.field === 'objectStatus')?.optionValues).toEqual(
      OBJECT_STATUSES,
    );
    expect(screen.grids[0]?.columns.find((column) => column.field === 'validLinkCount')?.controlType).toBe('NUMBER');
    expect(byId.get('pslModel')?.type).toBe('POPUP_SELECT');
    expect(byId.get('pslModel')?.dataBinding).toBe('modelCode');
    expect(byId.get('pslModel')?.supplementRef).toBe(GRAPH_MODEL_FILTER_SOURCE_REF);
  });

  it('S08 增补条件与导出格式带 §5.2.2 溯源，控件类型与 REP-02 参数类型对齐', () => {
    const byId = new Map(screenOf('frmKbDocQuery').elements.map((element) => [element.id, element]));
    expect(byId.get('txtKeyword')?.supplementRef).toBe(KNOWLEDGE_SUPPLEMENT_SOURCE_REF);
    expect(byId.get('txtKeyword')?.dataBinding).toBe('keyword');
    expect(byId.get('numFileSizeFrom')?.type).toBe('NUMBER');
    expect(byId.get('numFileSizeTo')?.type).toBe('NUMBER');
    expect(byId.get('numFileSizeFrom')?.supplementRef).toBe(KNOWLEDGE_SUPPLEMENT_SOURCE_REF);
    expect(byId.get('numFileSizeTo')?.supplementRef).toBe(KNOWLEDGE_SUPPLEMENT_SOURCE_REF);
    expect(byId.get('cboExportFormat')?.type).toBe('COMBO');
    expect(byId.get('cboExportFormat')?.required).toBe(true);
    expect(byId.get('cboExportFormat')?.optionValues).toEqual(['XLSX', 'CSV']);
    expect(byId.get('dtpIndexFrom')?.type).toBe('DATEPICKER');
    expect(byId.get('cboDocStatus')?.optionValues).toEqual(DOC_STATUSES);
  });

  it('S09 基准三列与 UI 原型一致，证据三列与增强开关是全部增补项', () => {
    const screen = screenOf('frmKbSearchTest');
    const columns = screen.grids[0]?.columns ?? [];
    expect(columns.slice(0, 3).map((column) => [column.field, column.label])).toEqual([
      ['chunkSeq', '分块序号'],
      ['docName', '来源文档'],
      ['chunkSummary', '命中分块摘要'],
    ]);
    expect(columns.slice(3).map((column) => [column.field, column.label])).toEqual([
      ['provenanceCompleteness', '溯源完整性'],
      ['missingProvenanceFields', '缺失溯源字段'],
      ['evidenceTrace', '对象/链接溯源路径'],
    ]);
    expect(columns.slice(3).every((column) => column.supplementRef === SEARCH_EVIDENCE_SOURCE_REF)).toBe(true);
    expect(screen.elements.filter((element) => element.supplementRef !== undefined).map((element) => element.id)).toEqual([
      'chkGraphEnhanced',
    ]);
  });

  it('所有出现的控件类型都在强制控件映射规则内（BUTTON/GRID 为结构控件）', () => {
    const mapped = new Set<string>(CONTROL_MAPPING_RULES.map((rule) => rule.controlType));
    const used = new Set<ControlType>();
    for (const screen of KNOWLEDGE_SCREENS) {
      for (const element of screen.elements) used.add(element.type);
      for (const grid of screen.grids) {
        for (const column of grid.columns) if (column.controlType) used.add(column.controlType);
      }
    }
    for (const type of used) {
      expect(mapped.has(type) || type === 'BUTTON' || type === 'GRID', type).toBe(true);
    }
    expect(CONTROL_MAPPING_RULES).toHaveLength(7);
    expect([...used]).toContain('CHECKBOX');
    expect([...used]).toContain('TEXTAREA');
    expect([...used]).toContain('POPUP_SELECT');
  });

  it('输入元素给出数据绑定；optionsRef 只引用 OPTION_SETS，知识库枚举走 optionValues', () => {
    for (const screen of KNOWLEDGE_SCREENS) {
      for (const element of screen.elements) {
        if (element.type === 'BUTTON' || element.type === 'GRID') {
          expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeUndefined();
          continue;
        }
        expect(element.dataBinding, `${screen.screenId}.${element.id}`).toBeTruthy();
        if (element.optionsRef !== undefined) expect(OPTION_SETS).toContain(element.optionsRef);
        if (element.optionValues !== undefined) {
          expect(KB_ENUM_VALUES, `${screen.screenId}.${element.id}`).toContain(element.optionValues);
        }
        if (element.type === 'COMBO') {
          expect(
            element.optionsRef !== undefined || element.optionValues !== undefined,
            `${screen.screenId}.${element.id} 缺少候选值`,
          ).toBe(true);
        }
      }
    }
    expect(screenOf('frmKbList').elements.find((item) => item.id === 'cboOntologyEnabled')?.optionsRef).toBe('ENABLED_STATUSES');
    expect(screenOf('frmKbDataSourceList').elements.find((item) => item.id === 'cboAccessType')?.optionValues).toEqual(ACCESS_TYPES);
  });

  it('19 个行动点全部可从界面触达，且接线不重不漏', () => {
    const all = new Set<string>();
    for (const screen of KNOWLEDGE_SCREENS) {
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
    expect(all.size).toBe(19);
  });

  it('未知屏幕的接线查询返回空值而不抛错', () => {
    expect(actionIdOfElement('frmUnknown', 'btnAdd')).toBeUndefined();
    expect(isLocalElement('frmUnknown', 'btnExit')).toBe(false);
  });
});
