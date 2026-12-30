import { describe, expect, it } from 'vitest';
import {
  ELEMENT_TYPES,
  REP01_EXPORT_FORMATS,
  SCREEN_LAYOUT_RULES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { ONTOLOGY_SCREENS } from '../src/client.js';
import { ONTOLOGY_MODEL_LIST_SCREEN } from '../src/screens/ontology-model-list.js';
import { ONTOLOGY_ELEMENT_EDIT_SCREEN } from '../src/screens/ontology-element-edit.js';
import { ONTOLOGY_RELEASE_LIST_SCREEN } from '../src/screens/ontology-release-list.js';
import { ONTOLOGY_QUERY_SCREEN } from '../src/screens/ontology-query.js';
import {
  escapeHtml,
  renderScreenHtml,
  renderWorkspaceHtml,
  type ScreenRenderState,
} from '../src/render/html.js';
import { FULL_PERMISSIONS } from './fake-gateway.js';

const FULL: ScreenRenderState = { permissions: FULL_PERMISSIONS };
const NONE: ScreenRenderState = { permissions: [] };

function regionOrder(html: string): string[] {
  return [...html.matchAll(/data-region="([^"]+)"/g)].map((match) => match[1] ?? '');
}

/** 覆盖全部控件类型的合成屏幕：CHECKBOX/NUMBER 在 S01~S04 未出现，但渲染器必须支持 */
const ALL_CONTROLS_SCREEN: ClientScreenSpec = {
  screenId: 'frmSynthetic',
  name: '控件映射核对',
  screenType: 'QUERY_LIST',
  prototypeRef: 'SYN',
  layoutSourceRef: 'synthetic',
  layout: '合成布局',
  elements: [
    { id: 'txtScalar', type: 'TEXTBOX', label: '标量', io: 'I', dataBinding: 'scalar' },
    { id: 'txtaLong', type: 'TEXTAREA', label: '长文本', io: 'I', dataBinding: 'long' },
    { id: 'cboEnum', type: 'COMBO', label: '枚举', io: 'I', dataBinding: 'enum', optionsRef: 'MODEL_STATUSES' },
    { id: 'cboEnumRequired', type: 'COMBO', label: '必填枚举', io: 'I', required: true, dataBinding: 'enumRequired', optionsRef: 'VALIDATION_RESULTS' },
    { id: 'dtpTime', type: 'DATEPICKER', label: '时间', io: 'I', dataBinding: 'time' },
    { id: 'pslRef', type: 'POPUP_SELECT', label: '对象引用', io: 'I', dataBinding: 'ref' },
    { id: 'chkFlag', type: 'CHECKBOX', label: '布尔', io: 'I', dataBinding: 'flag' },
    { id: 'numCount', type: 'NUMBER', label: '数值', io: 'I', dataBinding: 'count' },
    { id: 'txtOut', type: 'TEXTBOX', label: '只读输出', io: 'O', dataBinding: 'out' },
    { id: 'grdSynthetic', type: 'GRID', label: '结果', io: 'O' },
    { id: 'btnGo', type: 'BUTTON', label: '执行' },
  ],
  grids: [{ elementId: 'grdSynthetic', columns: [{ field: 'scalar', label: '标量' }], rowActionIds: [], inlineEditable: false }],
  dialogs: [],
  actions: [{ actionId: 'actSynthetic', name: '执行', actionType: 'BUTTON', behaviorRef: 'Q-01', permissionRef: ['PERM-Q-01'] }],
};

describe('纯 TS HTML 渲染器', () => {
  it('escapeHtml 转义五类特殊字符并把空值渲染为空串', () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('S01 区域顺序与每行控件数取自 LIST_MAINTENANCE 布局规则', () => {
    const html = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, FULL);
    expect(regionOrder(html)).toEqual([...SCREEN_LAYOUT_RULES.LIST_MAINTENANCE.regions]);
    expect(html).toContain('data-screen-id="frmOntologyModelList"');
    expect(html).toContain('data-screen-type="LIST_MAINTENANCE"');
    expect(html).toContain('data-prototype-ref="S01"');
    expect(html).toContain('data-controls-per-row="2"');
    expect(html).toContain('data-edit-via-dialog="true"');
    expect(html).toContain('<h2>本体模型维护</h2>');
    expect(html).toContain('id="btnExit"');
  });

  it('S02/S04 区域顺序分别取自主从表与查询列表布局规则', () => {
    expect(regionOrder(renderScreenHtml(ONTOLOGY_ELEMENT_EDIT_SCREEN, FULL))).toEqual([
      'master',
      'detailGrid',
      'actions',
    ]);
    expect(regionOrder(renderScreenHtml(ONTOLOGY_QUERY_SCREEN, FULL))).toEqual([
      'conditions',
      'grid',
      'pagination',
    ]);
    expect(renderScreenHtml(ONTOLOGY_ELEMENT_EDIT_SCREEN, FULL)).toContain('data-controls-per-row="3"');
    expect(renderScreenHtml(ONTOLOGY_ELEMENT_EDIT_SCREEN, FULL)).toContain('data-edit-via-dialog="false"');
  });

  it('工具栏只渲染接线按钮，弹窗字段与取消按钮进弹窗，退出进页头', () => {
    const html = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, FULL);
    const toolbar = html.slice(html.indexOf('data-region="toolbar"'), html.indexOf('data-region="grid"'));
    expect(toolbar).toContain('id="btnAdd"');
    expect(toolbar).toContain('id="btnImport"');
    expect(toolbar).toContain('id="btnExport"');
    expect(toolbar).not.toContain('id="btnSaveModel"');
    expect(toolbar).not.toContain('id="btnCancel"');
    expect(toolbar).not.toContain('id="btnExit"');
    expect(toolbar).toContain('data-action-id="actOntoModelAdd"');
    expect(toolbar).toContain('data-behavior-ref="FUNC-01"');
  });

  it('弹窗默认隐藏，dialogOpen 时展示并按每行 2 控件排布', () => {
    const closed = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, FULL);
    expect(closed).toContain('data-dialog-id="dlgOntologyModel"');
    expect(closed).toMatch(/data-dialog-id="dlgOntologyModel"[^>]* hidden/);
    const open = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(open).not.toMatch(/data-dialog-id="dlgOntologyModel"[^>]* hidden/);
    expect(open).toContain('data-controls-per-row="2" data-opened-by="actOntoModelAdd"');
    expect(open).toContain('style="--controls-per-row:2"');
    expect(open).toContain('data-action-id="actOntoModelSave"');
    expect(open).toContain('data-element-id="btnCancel"');
    expect(open).toContain('新增/编辑本体模型');
  });

  it('S03 弹窗提交为确认发布，弹出选择控件带选择按钮', () => {
    const html = renderScreenHtml(ONTOLOGY_RELEASE_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(html).toContain('data-dialog-id="dlgOntologyRelease"');
    expect(html).toContain('data-opened-by="actReleaseNew"');
    expect(html).toContain('data-action-id="actReleaseConfirm"');
    expect(html).toContain('data-popup-select="true"');
    expect(html).toContain('data-popup-for="pslModel"');
    expect(html).toContain('发布本体模型版本');
  });

  it('无权限时按钮禁用并给出缺失权限提示，有权限时可点击', () => {
    const denied = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, {
      ...NONE,
      rows: [{ modelCode: 'MDL-1', modelName: '供应商本体' }],
      dialogOpen: true,
    });
    expect(denied).toMatch(/id="btnAdd"[^>]*disabled aria-disabled="true"/);
    expect(denied).toContain('title="缺少PERM-FUNC-01"');
    expect(denied).toMatch(/data-action-id="actOntoModelDelete" data-row-index="0"[^>]*disabled/);
    const granted = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, {
      ...FULL,
      rows: [{ modelCode: 'MDL-1', modelName: '供应商本体' }],
    });
    expect(granted).not.toContain('aria-disabled="true"');
    expect(granted).toContain('data-action-id="actOntoModelDelete" data-row-index="0"');
  });

  it('表格渲染列头、行操作列与选中行标记，单元格内容转义', () => {
    const html = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, {
      ...FULL,
      rows: [
        { modelCode: 'MDL-1', modelName: '<script>alert(1)</script>', currentStatus: '草稿' },
        { modelCode: 'MDL-2', modelName: '物料本体', currentStatus: '已发布' },
      ],
      selectedKey: 'MDL-2',
    });
    expect(html).toContain('<th>模型编码</th>');
    expect(html).toContain('<th>最近校验结论</th>');
    expect(html).toContain('<th>操作</th>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-row-key="MDL-2" data-selected="true" aria-selected="true"');
    expect(html).toContain('data-action-id="actOntoModelEdit" data-row-index="0"');
    expect(html).toContain('data-action-id="actOntoModelArchive" data-row-index="1"');
  });

  it('S02 从表单元格按列控件类型渲染，并给出增加行/删除行本地按钮', () => {
    const html = renderScreenHtml(ONTOLOGY_ELEMENT_EDIT_SCREEN, {
      ...FULL,
      rows: [
        {
          elementType: '对象类型',
          elementKey: 'Supplier',
          elementName: '供应商',
          parentDefKey: '',
          relatedDefKey: '',
          definitionContent: '供应商对象类型',
          enabledStatus: '启用',
        },
      ],
    });
    expect(html).toContain('data-control-type="COMBO"');
    expect(html).toContain('data-control-type="TEXTAREA"');
    for (const type of ELEMENT_TYPES) expect(html).toContain(`<option value="${type}"`);
    expect(html).toContain('<option value="对象类型" selected>对象类型</option>');
    expect(html).toContain('data-local="true" data-delete-row="0"');
    expect(html).toContain('id="btnAddRow"');
    const grid = html.slice(html.indexOf('data-element-id="grdElements"'), html.indexOf('data-region="actions"'));
    expect(grid).toContain('id="btnAddRow"');
    const actions = html.slice(html.indexOf('data-region="actions"'));
    expect(actions).not.toContain('id="btnAddRow"');
    expect(actions).toContain('id="btnSaveElements"');
  });

  it('分页渲染总条数、页码、上下页禁用态与每页条数候选', () => {
    const first = renderScreenHtml(ONTOLOGY_QUERY_SCREEN, {
      ...FULL,
      total: 45,
      page: 1,
      pageSize: 20,
      totalPages: 3,
    });
    expect(first).toContain('共 45 条');
    expect(first).toContain('第 1/3 页');
    expect(first).toMatch(/data-page="prev" disabled/);
    expect(first).not.toMatch(/data-page="next" disabled/);
    expect(first).toContain('<option value="20" selected>20</option>');
    expect(first).toContain('<option value="50">50</option>');
    expect(first).toContain('data-max-page-size="100"');
    const last = renderScreenHtml(ONTOLOGY_QUERY_SCREEN, { ...FULL, total: 45, page: 3, pageSize: 20, totalPages: 3 });
    expect(last).toMatch(/data-page="next" disabled/);
    expect(last).not.toMatch(/data-page="prev" disabled/);
    const empty = renderScreenHtml(ONTOLOGY_QUERY_SCREEN, FULL);
    expect(empty).toContain('共 0 条');
    expect(empty).toContain('第 1/1 页');
  });

  it('S04 顶部汇总渲染三个指标与筛选全量口径', () => {
    const html = renderScreenHtml(ONTOLOGY_QUERY_SCREEN, {
      ...FULL,
      summary: { totalModels: 12, publishedModels: 5, validationFailedModels: 2 },
    });
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    expect(html).toContain('data-metric-id="totalModels"');
    expect(html).toContain('模型总数');
    expect(html).toContain('已发布模型数');
    expect(html).toContain('最近校验不通过模型数');
    expect(html).toContain('<span class="metric-value">12</span>');
    expect(html).toContain('<span class="metric-value">2</span>');
    expect(html).toContain('OPEN-03');
    expect(renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, FULL)).not.toContain('data-summary-scope');
  });

  it('增补元素带 supplement 标记，导出格式候选可由状态覆盖', () => {
    const html = renderScreenHtml(ONTOLOGY_QUERY_SCREEN, {
      ...FULL,
      options: { cboExportFormat: REP01_EXPORT_FORMATS.map((item) => item.format) },
    });
    expect(html).toContain('data-supplement-ref="OPEN-01"');
    expect(html).toContain('data-supplement-ref="OPEN-02"');
    expect(html).toContain('data-supplement-ref="OPEN-04"');
    expect(html).toContain('最近发布时间从');
    expect(html).toContain('最近发布时间到');
    expect(html).toContain('<option value="XLSX">XLSX</option>');
    expect(html).toContain('<option value="CSV">CSV</option>');
  });

  it('MU 布局原文与提示消息按原文转义输出', () => {
    const html = renderScreenHtml(ONTOLOGY_MODEL_LIST_SCREEN, {
      ...FULL,
      message: '校验不通过：模型名称长度必须为 2～50 个字符 & <b>',
    });
    expect(html).toContain(ONTOLOGY_MODEL_LIST_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L84~L103）');
    expect(html).toContain('校验不通过：模型名称长度必须为 2～50 个字符 &amp; &lt;b&gt;');
    expect(html).not.toContain('& <b>');
  });

  it('合成屏幕覆盖全部标量控件类型与只读输出', () => {
    const html = renderScreenHtml(ALL_CONTROLS_SCREEN, {
      ...FULL,
      values: { scalar: 'a"b', long: '长文本', enum: '草稿', enumRequired: '通过', time: '2026-01-01T00:00', ref: 'MDL-1', flag: 'true', count: 7, out: '只读值' },
    });
    expect(html).toContain('<textarea ');
    expect(html).toContain('type="datetime-local"');
    expect(html).toContain('type="number"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain(' checked');
    expect(html).toContain('value="a&quot;b"');
    expect(html).toContain('<option value="草稿" selected>草稿</option>');
    expect(html).toContain('required aria-required="true"');
    expect(html).toMatch(/id="txtOut"[^>]*readonly disabled/);
    expect(html).toContain('data-popup-select="true"');
    // 必填 COMBO 不插入空选项，非必填 COMBO 插入空选项
    const required = html.slice(html.indexOf('id="cboEnumRequired"'));
    expect(required.slice(0, required.indexOf('</select>'))).not.toContain('<option value=""></option>');
    const optional = html.slice(html.indexOf('id="cboEnum"'), html.indexOf('id="cboEnumRequired"'));
    expect(optional).toContain('<option value=""></option>');
  });

  it('合成屏幕的行操作与本地按钮接线缺失时按本地按钮渲染', () => {
    const html = renderScreenHtml(ALL_CONTROLS_SCREEN, FULL);
    expect(html).toContain('id="btnGo"');
    expect(html).toContain('data-local="true"');
    expect(html).not.toContain('data-behavior-ref');
  });

  it('四屏工作台输出单文件离线 HTML', () => {
    const states = Object.fromEntries(
      ONTOLOGY_SCREENS.map((screen) => [screen.screenId, { ...FULL, rows: [], total: 0 }]),
    );
    const html = renderWorkspaceHtml(ONTOLOGY_SCREENS, states);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<meta charset="utf-8"/>');
    expect(html).toContain('<title>本体驱动 Harness 管理台 · 本体建模域</title>');
    expect(html).toContain('<style>');
    for (const screen of ONTOLOGY_SCREENS) expect(html).toContain(`data-screen-id="${screen.screenId}"`);
    expect(renderWorkspaceHtml(ONTOLOGY_SCREENS, {}, '自定义标题')).toContain('<title>自定义标题</title>');
    expect(renderWorkspaceHtml([ONTOLOGY_MODEL_LIST_SCREEN], {})).toContain('aria-disabled="true"');
  });
});