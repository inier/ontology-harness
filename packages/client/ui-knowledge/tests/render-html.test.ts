import { describe, expect, it } from 'vitest';
import {
  ACCESS_TYPES,
  DOC_STATUSES,
  DOC_TYPES,
  ENABLED_STATUSES,
  KB_STATUSES,
  LINK_STATUSES,
  OBJECT_STATUSES,
  REP06_COLUMN_LABELS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  SCREEN_LAYOUT_RULES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { KNOWLEDGE_SCREENS } from '../src/client.js';
import { KB_LIST_SCREEN } from '../src/screens/kb-list.js';
import { KB_DATA_SOURCE_LIST_SCREEN } from '../src/screens/kb-data-source-list.js';
import { KB_DOCUMENT_LIST_SCREEN } from '../src/screens/kb-document-list.js';
import { KB_DOC_QUERY_SCREEN } from '../src/screens/kb-doc-query.js';
import { KB_SEARCH_TEST_SCREEN } from '../src/screens/kb-search-test.js';
import { ONTOLOGY_GRAPH_QUERY_SCREEN } from '../src/screens/ontology-graph-query.js';
import {
  escapeHtml,
  renderScreenHtml,
  renderWorkspaceHtml,
  type ScreenRenderState,
} from '../src/render/html.js';
import { KB_FULL_PERMISSIONS } from './fake-gateway.js';

const FULL: ScreenRenderState = { permissions: KB_FULL_PERMISSIONS };
const NONE: ScreenRenderState = { permissions: [] };

/** 只有 S08/S10 两个查询屏带顶部汇总，其余四屏不渲染汇总区 */
const SUMMARY_SCREENS = ['frmKbDocQuery', 'frmOntologyGraphQuery'];

function regionOrder(html: string): string[] {
  return [...html.matchAll(/data-region="([^"]+)"/g)].map((match) => match[1] ?? '');
}

/**
 * 合成屏幕：核对渲染器对 optionValues 的两条通路（元素与可编辑表格列），
 * 以及 optionsRef 指向未纳入本地枚举表的选项集时回落为空候选。
 */
const OPTION_VALUES_SCREEN: ClientScreenSpec = {
  screenId: 'frmSyntheticOptions',
  name: '候选值通路核对',
  screenType: 'QUERY_LIST',
  prototypeRef: 'SYN',
  layoutSourceRef: 'synthetic',
  layout: '合成布局',
  elements: [
    { id: 'cboKbStatus', type: 'COMBO', label: '知识库状态', io: 'I', dataBinding: 'kbStatus', optionValues: KB_STATUSES },
    { id: 'cboEnabled', type: 'COMBO', label: '启用状态', io: 'I', dataBinding: 'enabledStatus', optionsRef: 'ENABLED_STATUSES' },
    { id: 'cboUnmapped', type: 'COMBO', label: '未映射选项集', io: 'I', dataBinding: 'modelStatus', optionsRef: 'MODEL_STATUSES' },
    { id: 'grdSynthetic', type: 'GRID', label: '结果', io: 'O' },
  ],
  grids: [
    {
      elementId: 'grdSynthetic',
      columns: [
        { field: 'docStatus', label: '文档状态', controlType: 'COMBO', optionValues: DOC_STATUSES, editable: true },
        { field: 'docName', label: '文档名称' },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [],
};

describe('纯 TS HTML 渲染器（知识库域）', () => {
  it('escapeHtml 转义五类特殊字符并把空值渲染为空串', () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('S05/S06/S07 区域顺序与每行控件数取自 LIST_MAINTENANCE 布局规则', () => {
    for (const screen of [KB_LIST_SCREEN, KB_DATA_SOURCE_LIST_SCREEN, KB_DOCUMENT_LIST_SCREEN]) {
      const html = renderScreenHtml(screen, FULL);
      expect(regionOrder(html)).toEqual([...SCREEN_LAYOUT_RULES.LIST_MAINTENANCE.regions]);
      expect(html).toContain('data-controls-per-row="2"');
      expect(html).toContain('data-edit-via-dialog="true"');
      expect(html).toContain('id="btnExit"');
    }
    const html = renderScreenHtml(KB_LIST_SCREEN, FULL);
    expect(html).toContain('data-screen-id="frmKbList"');
    expect(html).toContain('data-prototype-ref="S05"');
    expect(html).toContain('<h2>知识库维护</h2>');
  });

  it('S08/S09/S10 区域顺序取自 QUERY_LIST 布局规则，每行 3 控件且不走弹窗', () => {
    for (const screen of [KB_DOC_QUERY_SCREEN, KB_SEARCH_TEST_SCREEN, ONTOLOGY_GRAPH_QUERY_SCREEN]) {
      const html = renderScreenHtml(screen, FULL);
      expect(regionOrder(html)).toEqual(['conditions', 'grid', 'pagination']);
      expect(html).toContain('data-controls-per-row="3"');
      expect(html).toContain('data-edit-via-dialog="false"');
      expect(html).not.toContain('class="dialog"');
    }
  });

  it('工具栏只渲染接线按钮，弹窗字段与取消按钮进弹窗，退出进页头', () => {
    const html = renderScreenHtml(KB_LIST_SCREEN, FULL);
    const toolbar = html.slice(html.indexOf('data-region="toolbar"'), html.indexOf('data-region="grid"'));
    expect(toolbar).toContain('id="btnAdd"');
    expect(toolbar).not.toContain('id="btnSaveKb"');
    expect(toolbar).not.toContain('id="btnCancel"');
    expect(toolbar).not.toContain('id="btnExit"');
    expect(toolbar).toContain('data-action-id="actKbAdd"');
    expect(toolbar).toContain('data-behavior-ref="FUNC-06"');
    const upload = renderScreenHtml(KB_DOCUMENT_LIST_SCREEN, FULL);
    expect(upload).toContain('data-action-id="actDocUpload"');
    expect(upload).toContain('data-behavior-ref="FUNC-07"');
  });

  it('弹窗默认隐藏，dialogOpen 时展示并按每行 2 控件排布', () => {
    const closed = renderScreenHtml(KB_LIST_SCREEN, FULL);
    expect(closed).toMatch(/data-dialog-id="dlgKnowledgeBase"[^>]* hidden/);
    const open = renderScreenHtml(KB_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(open).not.toMatch(/data-dialog-id="dlgKnowledgeBase"[^>]* hidden/);
    expect(open).toContain('data-controls-per-row="2" data-opened-by="actKbAdd"');
    expect(open).toContain('style="--controls-per-row:2"');
    expect(open).toContain('data-action-id="actKbSave"');
    expect(open).toContain('data-element-id="btnCancel"');
    expect(open).toContain('新增/编辑知识库');
    expect(open).toContain('data-popup-for="pslOntologyModel"');
    expect(open).toContain('<textarea ');
  });

  it('S06/S07 弹窗标题与开启操作点对应', () => {
    const dataSource = renderScreenHtml(KB_DATA_SOURCE_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(dataSource).toContain('data-dialog-id="dlgDataSource"');
    expect(dataSource).toContain('data-opened-by="actDsAdd"');
    expect(dataSource).toContain('新增/编辑知识数据源');
    const document = renderScreenHtml(KB_DOCUMENT_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(document).toContain('data-dialog-id="dlgDocument"');
    expect(document).toContain('data-opened-by="actDocUpload"');
    expect(document).toContain('上传/录入知识文档');
  });

  it('无权限时按钮禁用并给出缺失权限提示，有权限时可点击', () => {
    const denied = renderScreenHtml(KB_LIST_SCREEN, {
      ...NONE,
      rows: [{ kbCode: 'KB-1', kbName: '供应商知识库', kbStatus: '已启用' }],
      dialogOpen: true,
    });
    expect(denied).toMatch(/id="btnAdd"[^>]*disabled aria-disabled="true"/);
    expect(denied).toContain('title="缺少PERM-FUNC-06"');
    expect(denied).toMatch(/data-action-id="actKbToggle" data-row-index="0"[^>]*disabled/);
    expect(denied).toMatch(/data-action-id="actKbVoid" data-row-index="0"[^>]*disabled/);
    const granted = renderScreenHtml(KB_LIST_SCREEN, {
      ...FULL,
      rows: [{ kbCode: 'KB-1', kbName: '供应商知识库', kbStatus: '已启用' }],
    });
    expect(granted).not.toContain('aria-disabled="true"');
    expect(granted).toContain('data-action-id="actKbVoid" data-row-index="0"');
  });

  it('表格渲染列头、行操作列与选中行标记，单元格内容转义', () => {
    const html = renderScreenHtml(KB_LIST_SCREEN, {
      ...FULL,
      rows: [
        { kbCode: 'KB-1', kbName: '<script>alert(1)</script>', kbStatus: '草稿' },
        { kbCode: 'KB-2', kbName: '物料知识库', kbStatus: '已启用' },
      ],
      selectedKey: 'KB-2',
    });
    expect(html).toContain('<th>知识库编码</th>');
    expect(html).toContain('<th>已索引数</th>');
    expect(html).toContain('<th>操作</th>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-row-key="KB-2" data-selected="true" aria-selected="true"');
    expect(html).toContain('data-action-id="actKbEdit" data-row-index="0"');
    expect(html).toContain('data-action-id="actKbToggle" data-row-index="1"');
  });

  it('S09 结果表无行操作列，渲染三列命中摘要与三列上下文证据（CR-02）', () => {
    const html = renderScreenHtml(KB_SEARCH_TEST_SCREEN, {
      ...FULL,
      rows: [
        {
          chunkSeq: 1,
          docName: '供应商准入制度',
          chunkSummary: '资质证明与质量承诺',
          provenanceCompleteness: '完整',
          missingProvenanceFields: '',
          evidenceTrace: 'OBJ-1（对象实例）KB:KB-1 → DOC:DOC-1',
        },
      ],
    });
    expect(html).toContain('<th>分块序号</th>');
    expect(html).toContain('<th>来源文档</th>');
    expect(html).toContain('<th>命中分块摘要</th>');
    expect(html).toContain('<th>溯源完整性</th>');
    expect(html).toContain('<th>缺失溯源字段</th>');
    expect(html).toContain('<th>对象/链接溯源路径</th>');
    expect(html).not.toContain('<th>操作</th>');
    expect(html).toContain('资质证明与质量承诺');
    expect(html).toContain('OBJ-1（对象实例）KB:KB-1 → DOC:DOC-1');
  });

  it('S05/S07 渲染作废确认只读输出区并带 FUNC-10/FUNC-29 溯源（S-06）', () => {
    const message = '作废不可恢复：「供应商知识库」的全部知识文档与分块将级联作废';
    const kbHtml = renderScreenHtml(KB_LIST_SCREEN, { ...FULL, values: { voidConfirmMessage: message } });
    expect(kbHtml).toMatch(/id="txtaKbVoidConfirm"[^>]*data-control-type="TEXTAREA"/);
    expect(kbHtml).toContain(message);
    expect(kbHtml).toContain('data-supplement-ref="需求规格说明书-V9 FUNC-10 操作步骤3 / FUNC-29 操作步骤2（确认作废，L920/L932）"');
    const docHtml = renderScreenHtml(KB_DOCUMENT_LIST_SCREEN, { ...FULL, values: { voidConfirmMessage: message } });
    expect(docHtml).toMatch(/id="txtaDocVoidConfirm"[^>]*data-control-type="TEXTAREA"/);
    expect(docHtml).toContain(message);
  });

  it('S10 渲染 REP-06 基准十一列 + 溯源增补列、两项汇总与 §5.2.6 增补条件，布局取 yaml 原文', () => {
    const html = renderScreenHtml(ONTOLOGY_GRAPH_QUERY_SCREEN, {
      ...FULL,
      rows: [
        {
          kbName: '供应商知识库',
          objectTypeKey: 'Supplier',
          objectInstanceCode: 'OBJ-1',
          canonicalName: 'ACME 供应商',
          objectStatus: '有效',
          validLinkCount: 1,
          linkSummary: 'supplies→螺栓',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      summary: { objectInstanceCount: 2, validLinkInstanceCount: 1 },
    });
    expect(html).toContain('data-screen-id="frmOntologyGraphQuery"');
    expect(html).toContain('data-prototype-ref="S10"');
    expect(html).toContain('<h2>本体图谱查询</h2>');
    for (const field of REP06_RESULT_COLUMNS) expect(html).toContain(`<th>${REP06_COLUMN_LABELS[field]}</th>`);
    for (const field of REP06_SUPPLEMENT_PROVENANCE_COLUMNS) {
      expect(html).toContain(`<th>${REP06_PROVENANCE_COLUMN_LABELS[field]}</th>`);
    }
    expect(html).not.toContain('<th>操作</th>');
    expect(html).toContain('supplies→螺栓');
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    expect(html).toContain('data-metric-id="objectInstanceCount"');
    expect(html).toContain('data-metric-id="validLinkInstanceCount"');
    expect(html).toContain('<span class="metric-value">2</span>');
    expect(html).toContain('data-supplement-ref="需求规格说明书-V9 §5.2.6"');
    for (const status of [...OBJECT_STATUSES, ...LINK_STATUSES]) expect(html).toContain(`<option value="${status}"`);
    expect(html).toContain('<option value="XLSX">XLSX</option>');
    expect(html).toContain('<option value="CSV">CSV</option>');
    expect(html).toContain(ONTOLOGY_GRAPH_QUERY_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L864~L875）');
    expect(html).toContain('data-action-id="actGraphQuery"');
    expect(html).toContain('data-behavior-ref="Q-06"');
  });

  it('分页渲染总条数、页码、上下页禁用态与每页条数候选', () => {
    const first = renderScreenHtml(KB_DOC_QUERY_SCREEN, { ...FULL, total: 45, page: 1, pageSize: 20, totalPages: 3 });
    expect(first).toContain('共 45 条');
    expect(first).toContain('第 1/3 页');
    expect(first).toMatch(/data-page="prev" disabled/);
    expect(first).not.toMatch(/data-page="next" disabled/);
    expect(first).toContain('<option value="20" selected>20</option>');
    expect(first).toContain('<option value="100">100</option>');
    expect(first).toContain('data-max-page-size="100"');
    const last = renderScreenHtml(KB_DOC_QUERY_SCREEN, { ...FULL, total: 45, page: 3, pageSize: 20, totalPages: 3 });
    expect(last).toMatch(/data-page="next" disabled/);
    expect(last).not.toMatch(/data-page="prev" disabled/);
    const empty = renderScreenHtml(KB_DOC_QUERY_SCREEN, FULL);
    expect(empty).toContain('共 0 条');
    expect(empty).toContain('第 1/1 页');
  });

  it('S08 顶部汇总渲染五个指标与筛选全量口径，其余四屏无汇总', () => {
    const html = renderScreenHtml(KB_DOC_QUERY_SCREEN, {
      ...FULL,
      summary: { totalDocs: 12, indexedDocs: 8, parsingDocs: 1, failedDocs: 2, deletingDocs: 1 },
    });
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    for (const id of ['totalDocs', 'indexedDocs', 'parsingDocs', 'failedDocs', 'deletingDocs']) {
      expect(html).toContain(`data-metric-id="${id}"`);
    }
    expect(html).toContain('文档总数');
    expect(html).toContain('已索引文档数');
    expect(html).toContain('作废中数');
    expect(html).toContain('<span class="metric-value">12</span>');
    expect(html).toContain('需求规格说明书-V9 §5.2.2');
    for (const screen of KNOWLEDGE_SCREENS.filter((item) => !SUMMARY_SCREENS.includes(item.screenId))) {
      expect(renderScreenHtml(screen, FULL)).not.toContain('data-summary-scope');
    }
  });

  it('知识库枚举候选值经 optionValues 渲染，启用状态经 optionsRef 渲染', () => {
    const kbList = renderScreenHtml(KB_LIST_SCREEN, { ...FULL, dialogOpen: true });
    for (const status of ENABLED_STATUSES) expect(kbList).toContain(`<option value="${status}"`);
    const dataSource = renderScreenHtml(KB_DATA_SOURCE_LIST_SCREEN, { ...FULL, dialogOpen: true });
    for (const accessType of ACCESS_TYPES) expect(dataSource).toContain(`<option value="${accessType}"`);
    const document = renderScreenHtml(KB_DOCUMENT_LIST_SCREEN, { ...FULL, dialogOpen: true });
    for (const docType of DOC_TYPES) expect(document).toContain(`<option value="${docType}"`);
    const query = renderScreenHtml(KB_DOC_QUERY_SCREEN, FULL);
    for (const docStatus of DOC_STATUSES) expect(query).toContain(`<option value="${docStatus}"`);
    expect(query).toContain('<option value="XLSX">XLSX</option>');
    expect(query).toContain('<option value="CSV">CSV</option>');
  });

  it('候选值优先级：state.options 覆盖 optionValues，未映射的 optionsRef 回落为空', () => {
    const html = renderScreenHtml(OPTION_VALUES_SCREEN, {
      ...FULL,
      values: { kbStatus: '已启用', enabledStatus: '启用', docStatus: '已索引' },
      rows: [{ docStatus: '已索引', docName: '供应商准入制度' }],
      options: { cboKbStatus: ['自定义候选'] },
    });
    const overridden = html.slice(html.indexOf('id="cboKbStatus"'), html.indexOf('id="cboEnabled"'));
    expect(overridden).toContain('<option value="自定义候选">自定义候选</option>');
    expect(overridden).not.toContain('已作废');
    const mapped = html.slice(html.indexOf('id="cboEnabled"'), html.indexOf('id="cboUnmapped"'));
    expect(mapped).toContain('<option value="启用" selected>启用</option>');
    const unmapped = html.slice(html.indexOf('id="cboUnmapped"'), html.indexOf('id="grdSynthetic"'));
    expect(unmapped).toContain('<option value=""></option>');
    expect(unmapped).not.toContain('<option value="草稿"');
    // 可编辑表格列同样透传 optionValues
    expect(html).toContain('data-control-type="COMBO"');
    expect(html).toContain('<option value="已索引" selected>已索引</option>');
  });

  it('增补元素带 supplement 标记与需求溯源', () => {
    const query = renderScreenHtml(KB_DOC_QUERY_SCREEN, FULL);
    expect(query).toContain('data-supplement-ref="需求规格说明书-V9 §5.2.2"');
    expect(query).toContain('文件大小从(KB)');
    expect(query).toContain('文件大小到(KB)');
    expect(query).toContain('关键词');
    const search = renderScreenHtml(KB_SEARCH_TEST_SCREEN, FULL);
    expect(search).toContain('data-supplement-ref="需求规格说明书-V9 FUNC-11 操作步骤 3"');
    expect(search).toContain('本体图谱增强');
    expect(search).toContain('type="checkbox"');
    expect(renderScreenHtml(KB_SEARCH_TEST_SCREEN, { ...FULL, values: { graphEnhanced: 'true' } })).toContain(' checked');
  });

  it('MU 布局原文与提示消息按原文转义输出', () => {
    const html = renderScreenHtml(KB_LIST_SCREEN, {
      ...FULL,
      message: '知识库已停用：供应商知识库 & <b>联动</b>',
    });
    expect(html).toContain(KB_LIST_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L462~L480）');
    expect(html).toContain('知识库已停用：供应商知识库 &amp; &lt;b&gt;联动&lt;/b&gt;');
    expect(html).not.toContain('& <b>联动</b>');
  });

  it('只读输出元素与必填标记按 io/required 渲染', () => {
    const html = renderScreenHtml(KB_LIST_SCREEN, {
      ...FULL,
      dialogOpen: true,
      values: { kbCode: 'KB-1', kbName: '供应商知识库' },
    });
    expect(html).toMatch(/id="txtKbCode"[^>]*readonly disabled/);
    expect(html).toContain('value="KB-1"');
    expect(html).toMatch(/id="txtKbName"[^>]*required aria-required="true"/);
    const search = renderScreenHtml(KB_SEARCH_TEST_SCREEN, FULL);
    expect(search).toMatch(/id="txtKeyword"[^>]*required aria-required="true"/);
    expect(search).toMatch(/id="cboDocType"[^>]*data-control-type="COMBO"/);
  });

  it('六屏工作台输出单文件离线 HTML', () => {
    const states = Object.fromEntries(KNOWLEDGE_SCREENS.map((screen) => [screen.screenId, { ...FULL, rows: [], total: 0 }]));
    const html = renderWorkspaceHtml(KNOWLEDGE_SCREENS, states);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<meta charset="utf-8"/>');
    expect(html).toContain('<title>本体驱动 Harness 管理台 · 知识库域</title>');
    expect(html).toContain('<style>');
    for (const screen of KNOWLEDGE_SCREENS) expect(html).toContain(`data-screen-id="${screen.screenId}"`);
    expect(renderWorkspaceHtml(KNOWLEDGE_SCREENS, {}, '自定义标题')).toContain('<title>自定义标题</title>');
    expect(renderWorkspaceHtml([KB_LIST_SCREEN], {})).toContain('aria-disabled="true"');
  });
});
