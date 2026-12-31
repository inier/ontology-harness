import { describe, expect, it } from 'vitest';
import {
  ENABLED_STATUSES,
  INVOCATION_POLICIES,
  REP03_COLUMN_LABELS,
  REP03_FULL_COLUMN_LABELS,
  REP03_RESULT_COLUMNS,
  SCREEN_LAYOUT_RULES,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { SKILL_SCREENS } from '../src/client.js';
import { SKILL_LIST_SCREEN } from '../src/screens/skill-list.js';
import { SKILL_QUERY_SCREEN } from '../src/screens/skill-query.js';
import { SKILL_SOURCE_LIST_SCREEN } from '../src/screens/skill-source-list.js';
import {
  escapeHtml,
  renderScreenHtml,
  renderWorkspaceHtml,
  type ScreenRenderState,
} from '../src/render/html.js';
import { SKILL_FULL_PERMISSIONS } from './fake-gateway.js';

const FULL: ScreenRenderState = { permissions: SKILL_FULL_PERMISSIONS };
const NONE: ScreenRenderState = { permissions: [] };

/** 只有 S13 查询屏带顶部汇总，两个维护屏不渲染汇总区 */
const SUMMARY_SCREENS = ['frmSkillQuery'];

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
    { id: 'cboSkillStatus', type: 'COMBO', label: '技能状态', io: 'I', dataBinding: 'skillStatus', optionValues: SKILL_STATUSES },
    { id: 'cboEnabled', type: 'COMBO', label: '启用状态', io: 'I', dataBinding: 'enabledStatus', optionsRef: 'ENABLED_STATUSES' },
    { id: 'cboUnmapped', type: 'COMBO', label: '未映射选项集', io: 'I', dataBinding: 'modelStatus', optionsRef: 'MODEL_STATUSES' },
    { id: 'grdSynthetic', type: 'GRID', label: '结果', io: 'O' },
  ],
  grids: [
    {
      elementId: 'grdSynthetic',
      columns: [
        { field: 'skillStatus', label: '技能状态', controlType: 'COMBO', optionValues: SKILL_STATUSES, editable: true },
        { field: 'displayName', label: '显示名称' },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [],
};

describe('纯 TS HTML 渲染器（技能管理域）', () => {
  it('escapeHtml 转义五类特殊字符并把空值渲染为空串', () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('S11/S12 区域顺序与每行控件数取自 LIST_MAINTENANCE 布局规则', () => {
    for (const screen of [SKILL_SOURCE_LIST_SCREEN, SKILL_LIST_SCREEN]) {
      const html = renderScreenHtml(screen, FULL);
      expect(regionOrder(html)).toEqual([...SCREEN_LAYOUT_RULES.LIST_MAINTENANCE.regions]);
      expect(html).toContain('data-controls-per-row="2"');
      expect(html).toContain('data-edit-via-dialog="true"');
      expect(html).toContain('id="btnExit"');
    }
    const html = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, FULL);
    expect(html).toContain('data-screen-id="frmSkillSourceList"');
    expect(html).toContain('data-prototype-ref="S11"');
    expect(html).toContain('<h2>技能来源</h2>');
  });

  it('S13 区域顺序取自 QUERY_LIST 布局规则，每行 3 控件且不走弹窗', () => {
    const html = renderScreenHtml(SKILL_QUERY_SCREEN, FULL);
    expect(regionOrder(html)).toEqual(['conditions', 'grid', 'pagination']);
    expect(html).toContain('data-controls-per-row="3"');
    expect(html).toContain('data-edit-via-dialog="false"');
    expect(html).not.toContain('class="dialog"');
  });

  it('工具栏只渲染接线按钮，弹窗字段与取消按钮进弹窗，退出进页头', () => {
    const source = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, FULL);
    const toolbar = source.slice(source.indexOf('data-region="toolbar"'), source.indexOf('data-region="grid"'));
    expect(toolbar).toContain('id="btnAdd"');
    expect(toolbar).not.toContain('id="btnSaveSource"');
    expect(toolbar).not.toContain('id="btnCancel"');
    expect(toolbar).not.toContain('id="btnExit"');
    expect(toolbar).toContain('data-action-id="actSourceAdd"');
    expect(toolbar).toContain('data-behavior-ref="FUNC-12"');
    const skill = renderScreenHtml(SKILL_LIST_SCREEN, FULL);
    const skillToolbar = skill.slice(skill.indexOf('data-region="toolbar"'), skill.indexOf('data-region="grid"'));
    expect(skillToolbar).toContain('id="btnImport"');
    expect(skillToolbar).toContain('data-behavior-ref="FUNC-13"');
    expect(skillToolbar).not.toContain('id="btnImportConfirm"');
    expect(skillToolbar).not.toContain('id="btnSavePolicy"');
  });

  it('S11 弹窗默认隐藏，dialogOpen 时展示并按每行 2 控件排布', () => {
    const closed = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, FULL);
    expect(closed).toMatch(/data-dialog-id="dlgSkillSource"[^>]* hidden/);
    const open = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(open).not.toMatch(/data-dialog-id="dlgSkillSource"[^>]* hidden/);
    expect(open).toContain('data-controls-per-row="2" data-opened-by="actSourceAdd"');
    expect(open).toContain('style="--controls-per-row:2"');
    expect(open).toContain('data-action-id="actSourceSave"');
    expect(open).toContain('data-element-id="btnCancel"');
    expect(open).toContain('新增/编辑技能来源');
    expect(open).toContain('<textarea ');
  });

  it('S12 两个弹窗各自对应导入与策略操作点，共用取消按钮', () => {
    const html = renderScreenHtml(SKILL_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(html).toContain('data-dialog-id="dlgSkillImport" data-controls-per-row="2" data-opened-by="actSkillImport"');
    expect(html).toContain('data-dialog-id="dlgSkillPolicy" data-controls-per-row="2" data-opened-by="actSkillPolicy"');
    expect(html).toContain('data-action-id="actSkillImportConfirm"');
    expect(html).toContain('data-action-id="actSkillPolicySave"');
    expect(html).toContain('data-popup-for="pslSource"');
    expect([...html.matchAll(/data-element-id="btnCancel"/g)]).toHaveLength(2);
    const closed = renderScreenHtml(SKILL_LIST_SCREEN, FULL);
    expect(closed).toMatch(/data-dialog-id="dlgSkillImport"[^>]* hidden/);
    expect(closed).toMatch(/data-dialog-id="dlgSkillPolicy"[^>]* hidden/);
  });

  it('无权限时按钮禁用并给出缺失权限提示，有权限时可点击', () => {
    const denied = renderScreenHtml(SKILL_LIST_SCREEN, {
      ...NONE,
      rows: [{ skillKey: 'report-helper', displayName: '报表助手', skillStatus: '已启用' }],
      dialogOpen: true,
    });
    expect(denied).toMatch(/id="btnImport"[^>]*disabled aria-disabled="true"/);
    expect(denied).toContain('title="缺少PERM-FUNC-13"');
    expect(denied).toMatch(/data-action-id="actSkillRemove" data-row-index="0"[^>]*disabled/);
    expect(denied).toMatch(/data-action-id="actSkillDelete" data-row-index="0"[^>]*disabled/);
    const granted = renderScreenHtml(SKILL_LIST_SCREEN, {
      ...FULL,
      rows: [{ skillKey: 'report-helper', displayName: '报表助手', skillStatus: '已启用' }],
    });
    expect(granted).not.toContain('aria-disabled="true"');
    expect(granted).toContain('data-action-id="actSkillDelete" data-row-index="0"');
  });

  it('表格渲染列头、行操作列与选中行标记，单元格内容转义', () => {
    const html = renderScreenHtml(SKILL_LIST_SCREEN, {
      ...FULL,
      rows: [
        { skillKey: 'report-helper', displayName: '<script>alert(1)</script>', skillStatus: '已登记' },
        { skillKey: 'weekly-digest', displayName: '周报摘要', skillStatus: '已启用' },
      ],
      selectedKey: 'weekly-digest',
    });
    expect(html).toContain('<th>技能标识</th>');
    expect(html).toContain('<th>当前版本号</th>');
    expect(html).toContain('<th>操作</th>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-row-key="weekly-digest" data-selected="true" aria-selected="true"');
    expect(html).toContain('data-action-id="actSkillPolicy" data-row-index="0"');
    expect(html).toContain('data-action-id="actSkillToggle" data-row-index="1"');
  });

  it('S12 渲染下架/删除确认只读输出区并带 FUNC-16/FUNC-30 溯源（S-06）', () => {
    const message = '删除将逻辑删除「报表助手」及其 2 个技能版本。请再次点击「删除」确认（V9 FUNC-30 操作步骤2）';
    const html = renderScreenHtml(SKILL_LIST_SCREEN, { ...FULL, values: { skillConfirmMessage: message } });
    expect(html).toMatch(/id="txtaSkillConfirm"[^>]*data-control-type="TEXTAREA"/);
    expect(html).toMatch(/id="txtaSkillConfirm"[^>]*readonly disabled/);
    expect(html).toContain('data-confirm-output="true"');
    expect(html).toContain(message);
    expect(html).toContain(
      'data-supplement-ref="需求规格说明书-V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2（确认下架/确认删除，L1030/L1042）"',
    );
    // 确认区不占用 data-region，MU 三区顺序不变
    expect(regionOrder(html)).toEqual([...SCREEN_LAYOUT_RULES.LIST_MAINTENANCE.regions]);
    expect(renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, FULL)).not.toContain('data-confirm-output');
  });

  it('S13 渲染 REP-03 十一列、三项汇总与 §5.2.3 增补条件，布局取 yaml 原文', () => {
    const html = renderScreenHtml(SKILL_QUERY_SCREEN, {
      ...FULL,
      rows: [
        {
          skillCode: 'SKILL-1',
          skillKey: 'report-helper',
          displayName: '报表助手',
          sourceName: '项目技能目录',
          currentVersionNo: '1.0.0',
          invocationPolicy: '模型与用户均可调用',
          skillStatus: '已启用',
          enabledAt: '2027-01-01T00:00:00.000Z',
          validAppCount: 2,
          invalidAppCount: 1,
          boundAppNames: ['周报应用', '月报应用'],
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      summary: { totalSkills: 3, enabledSkills: 2, boundSkills: 1 },
    });
    expect(html).toContain('data-screen-id="frmSkillQuery"');
    expect(html).toContain('data-prototype-ref="S13"');
    expect(html).toContain('<h2>技能绑定查询</h2>');
    for (const field of REP03_RESULT_COLUMNS) expect(html).toContain(`<th>${REP03_COLUMN_LABELS[field]}</th>`);
    expect(html).toContain(`<th>${REP03_FULL_COLUMN_LABELS.boundAppNames}</th>`);
    expect(html).toContain('<th>所属技能来源</th>');
    expect(html).not.toContain('<th>操作</th>');
    expect(html).toContain('周报应用,月报应用');
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    for (const id of ['totalSkills', 'enabledSkills', 'boundSkills']) {
      expect(html).toContain(`data-metric-id="${id}"`);
    }
    expect(html).toContain('<span class="metric-value">3</span>');
    expect(html).toContain('data-supplement-ref="需求规格说明书-V9 §5.2.3"');
    expect(html).toContain(SKILL_QUERY_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L1156~L1167）');
    expect(html).toContain('data-action-id="actSkillQuery"');
    expect(html).toContain('data-behavior-ref="Q-03"');
  });

  it('分页渲染总条数、页码、上下页禁用态与每页条数候选', () => {
    const first = renderScreenHtml(SKILL_QUERY_SCREEN, { ...FULL, total: 45, page: 1, pageSize: 20, totalPages: 3 });
    expect(first).toContain('共 45 条');
    expect(first).toContain('第 1/3 页');
    expect(first).toMatch(/data-page="prev" disabled/);
    expect(first).not.toMatch(/data-page="next" disabled/);
    expect(first).toContain('<option value="20" selected>20</option>');
    expect(first).toContain('<option value="100">100</option>');
    expect(first).toContain('data-max-page-size="100"');
    const last = renderScreenHtml(SKILL_QUERY_SCREEN, { ...FULL, total: 45, page: 3, pageSize: 20, totalPages: 3 });
    expect(last).toMatch(/data-page="next" disabled/);
    expect(last).not.toMatch(/data-page="prev" disabled/);
    const empty = renderScreenHtml(SKILL_QUERY_SCREEN, FULL);
    expect(empty).toContain('共 0 条');
    expect(empty).toContain('第 1/1 页');
  });

  it('S13 顶部汇总渲染三个指标与筛选全量口径，两个维护屏无汇总', () => {
    const html = renderScreenHtml(SKILL_QUERY_SCREEN, {
      ...FULL,
      summary: { totalSkills: 12, enabledSkills: 8, boundSkills: 5 },
    });
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    expect(html).toContain('技能总数');
    expect(html).toContain('已启用技能数');
    expect(html).toContain('被有效绑定技能数');
    expect(html).toContain('<span class="metric-value">12</span>');
    expect(html).toContain('需求规格说明书-V9 §5.2.3');
    for (const screen of SKILL_SCREENS.filter((item) => !SUMMARY_SCREENS.includes(item.screenId))) {
      expect(renderScreenHtml(screen, FULL)).not.toContain('data-summary-scope');
    }
  });

  it('技能枚举候选值经 optionValues 渲染，来源启用状态经 optionsRef 渲染', () => {
    const source = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, { ...FULL, dialogOpen: true });
    for (const status of ENABLED_STATUSES) expect(source).toContain(`<option value="${status}"`);
    for (const sourceType of SKILL_SOURCE_TYPES) expect(source).toContain(`<option value="${sourceType}"`);
    const skill = renderScreenHtml(SKILL_LIST_SCREEN, { ...FULL, dialogOpen: true });
    for (const policy of INVOCATION_POLICIES) expect(skill).toContain(`<option value="${policy}"`);
    const query = renderScreenHtml(SKILL_QUERY_SCREEN, FULL);
    for (const status of SKILL_STATUSES) expect(query).toContain(`<option value="${status}"`);
    expect(query).toContain('<option value="是">是</option>');
    expect(query).toContain('<option value="否">否</option>');
    expect(query).toContain('<option value="XLSX">XLSX</option>');
    expect(query).toContain('<option value="CSV">CSV</option>');
  });

  it('候选值优先级：state.options 覆盖 optionValues，未映射的 optionsRef 回落为空', () => {
    const html = renderScreenHtml(OPTION_VALUES_SCREEN, {
      ...FULL,
      values: { skillStatus: '已启用', enabledStatus: '启用' },
      rows: [{ skillStatus: '已启用', displayName: '报表助手' }],
      options: { cboSkillStatus: ['自定义候选'] },
    });
    const overridden = html.slice(html.indexOf('id="cboSkillStatus"'), html.indexOf('id="cboEnabled"'));
    expect(overridden).toContain('<option value="自定义候选">自定义候选</option>');
    expect(overridden).not.toContain('已下架');
    const mapped = html.slice(html.indexOf('id="cboEnabled"'), html.indexOf('id="cboUnmapped"'));
    expect(mapped).toContain('<option value="启用" selected>启用</option>');
    const unmapped = html.slice(html.indexOf('id="cboUnmapped"'), html.indexOf('id="grdSynthetic"'));
    expect(unmapped).toContain('<option value=""></option>');
    expect(unmapped).not.toContain('<option value="草稿"');
    // 可编辑表格列同样透传 optionValues
    expect(html).toContain('data-control-type="COMBO"');
    expect(html).toContain('<option value="已启用" selected>已启用</option>');
  });

  it('MU 布局原文与提示消息按原文转义输出', () => {
    const html = renderScreenHtml(SKILL_LIST_SCREEN, {
      ...FULL,
      message: '技能已停用：报表助手 & <b>联动失效 2 个绑定</b>',
    });
    expect(html).toContain(SKILL_LIST_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L1027~L1053）');
    expect(html).toContain('技能已停用：报表助手 &amp; &lt;b&gt;联动失效 2 个绑定&lt;/b&gt;');
    expect(html).not.toContain('& <b>联动失效 2 个绑定</b>');
  });

  it('只读输出元素与必填标记按 io/required 渲染', () => {
    const source = renderScreenHtml(SKILL_SOURCE_LIST_SCREEN, {
      ...FULL,
      dialogOpen: true,
      values: { sourceName: '项目技能目录', sourcePath: '.dsh/skills' },
    });
    expect(source).toMatch(/id="txtSourceName"[^>]*required aria-required="true"/);
    expect(source).toContain('value="项目技能目录"');
    const skill = renderScreenHtml(SKILL_LIST_SCREEN, { ...FULL, dialogOpen: true });
    expect(skill).toMatch(/id="txtSkillKey"[^>]*required aria-required="true"/);
    expect(skill).toMatch(/id="pslSource"[^>]*data-popup-select="true"/);
    const query = renderScreenHtml(SKILL_QUERY_SCREEN, FULL);
    expect(query).toMatch(/id="cboSkillStatus"[^>]*data-control-type="COMBO"/);
    expect(query).toContain('type="text" id="txtKeyword"');
  });

  it('三屏工作台输出单文件离线 HTML', () => {
    const states = Object.fromEntries(SKILL_SCREENS.map((screen) => [screen.screenId, { ...FULL, rows: [], total: 0 }]));
    const html = renderWorkspaceHtml(SKILL_SCREENS, states);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<meta charset="utf-8"/>');
    expect(html).toContain('<title>本体驱动 Harness 管理台 · 技能管理域</title>');
    expect(html).toContain('<style>');
    for (const screen of SKILL_SCREENS) expect(html).toContain(`data-screen-id="${screen.screenId}"`);
    expect(renderWorkspaceHtml(SKILL_SCREENS, {}, '自定义标题')).toContain('<title>自定义标题</title>');
    expect(renderWorkspaceHtml([SKILL_LIST_SCREEN], {})).toContain('aria-disabled="true"');
  });
});