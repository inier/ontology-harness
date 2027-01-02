import { describe, expect, it } from 'vitest';
import {
  ENABLED_STATUSES,
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  SCREEN_LAYOUT_RULES,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { PLUGIN_SCREENS } from '../src/client.js';
import { PLUGIN_MANAGER_SCREEN } from '../src/screens/plugin-manager.js';
import { PLUGIN_QUERY_SCREEN } from '../src/screens/plugin-query.js';
import { PLUGIN_COMPAT_DETAIL_SOURCE_REF, PLUGIN_SUPPLEMENT_SOURCE_REF } from '../src/screens/plugin-ui-options.js';
import {
  escapeHtml,
  renderScreenHtml,
  renderWorkspaceHtml,
  type ScreenRenderState,
} from '../src/render/html.js';

const FULL_PERMISSIONS = [
  'PERM-FUNC-23',
  'PERM-FUNC-24',
  'PERM-FUNC-25',
  'PERM-FUNC-26',
  'PERM-Q-05',
];
const FULL: ScreenRenderState = { permissions: FULL_PERMISSIONS };
const NONE: ScreenRenderState = { permissions: [] };

function regionOrder(html: string): string[] {
  return [...html.matchAll(/data-region="([^"]+)"/g)].map((match) => match[1] ?? '');
}

/** 合成查询屏：覆盖渲染器在 D5 两屏未触发的控件与候选值通路（optionsRef / state.options 覆盖） */
const SYNTHETIC_SCREEN: ClientScreenSpec = {
  screenId: 'frmSyntheticPlugin',
  name: '渲染通路核对',
  screenType: 'QUERY_LIST',
  prototypeRef: 'SYN',
  layoutSourceRef: 'synthetic',
  layout: '合成布局',
  elements: [
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消/关闭' },
    { id: 'grdSynthetic', type: 'GRID', label: '合成列表', io: 'O' },
    { id: 'txtConfirm', type: 'TEXTAREA', label: '只读确认', io: 'O', dataBinding: 'confirmMessage' },
    { id: 'pslRef', type: 'POPUP_SELECT', label: '对象引用', io: 'I', dataBinding: 'refCode' },
    { id: 'dtDate', type: 'DATEPICKER', label: '时间', io: 'I', dataBinding: 'at' },
    { id: 'numCount', type: 'NUMBER', label: '数量', io: 'I', dataBinding: 'count' },
    { id: 'chkFlag', type: 'CHECKBOX', label: '标记', io: 'I', dataBinding: 'flag' },
    { id: 'cboEnabled', type: 'COMBO', label: '启用状态', io: 'I', dataBinding: 'enabledStatus', optionsRef: 'ENABLED_STATUSES' },
    { id: 'cboUnmapped', type: 'COMBO', label: '未映射选项集', io: 'I', dataBinding: 'modelStatus', optionsRef: 'MODEL_STATUSES' },
    { id: 'cboOverride', type: 'COMBO', label: '覆盖候选', io: 'I', dataBinding: 'overrideValue', optionValues: ['默认候选'] },
  ],
  grids: [
    {
      elementId: 'grdSynthetic',
      columns: [
        { field: 'enabledStatus', label: '启用状态', controlType: 'COMBO', optionsRef: 'ENABLED_STATUSES', editable: true },
        { field: 'text', label: '文本' },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: undefined,
  actions: [
    { actionId: 'actSynthetic', name: '合成动作', actionType: 'BUTTON', behaviorRef: 'FUNC-23', permissionRef: ['PERM-FUNC-23'] },
  ],
};

describe('纯 TS HTML 渲染器（插件扩展域）', () => {
  it('escapeHtml 转义五类特殊字符并把空值渲染为空串', () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('S18 区域顺序与每行控件数取自 LIST_MAINTENANCE 布局规则', () => {
    const html = renderScreenHtml(PLUGIN_MANAGER_SCREEN, FULL);
    expect(regionOrder(html)).toEqual([...SCREEN_LAYOUT_RULES.LIST_MAINTENANCE.regions]);
    expect(html).toContain('data-controls-per-row="2"');
    expect(html).toContain('data-edit-via-dialog="true"');
    expect(html).toContain('id="btnExit"');
    expect(html).toContain('data-screen-id="frmPluginManager"');
    expect(html).toContain('data-prototype-ref="S18"');
    expect(html).toContain('<h2>组合包与插件</h2>');
  });

  it('S19 区域顺序取自 QUERY_LIST 布局规则，每行 3 控件且不走弹窗', () => {
    const html = renderScreenHtml(PLUGIN_QUERY_SCREEN, FULL);
    expect(regionOrder(html)).toEqual(['conditions', 'grid', 'pagination']);
    expect(html).toContain('data-controls-per-row="3"');
    expect(html).toContain('data-edit-via-dialog="false"');
    expect(html).not.toContain('class="dialog"');
    expect(html).toContain('data-screen-id="frmPluginQuery"');
    expect(html).toContain('data-prototype-ref="S19"');
    expect(html).toContain('<h2>插件状态查询</h2>');
  });

  it('工具栏只渲染接线按钮，弹窗字段与取消按钮进弹窗，退出进页头', () => {
    const manager = renderScreenHtml(PLUGIN_MANAGER_SCREEN, FULL);
    const toolbar = manager.slice(manager.indexOf('data-region="toolbar"'), manager.indexOf('data-region="grid"'));
    expect(toolbar).toContain('id="btnRefresh"');
    expect(toolbar).toContain('id="btnInstall"');
    expect(toolbar).toContain('data-action-id="actPluginRefresh"');
    expect(toolbar).toContain('data-behavior-ref="FUNC-23"');
    expect(toolbar).toContain('data-behavior-ref="FUNC-24"');
    expect(toolbar).not.toContain('id="btnConfirmInstall"');
    expect(toolbar).not.toContain('id="btnCancel"');
    expect(toolbar).not.toContain('id="btnExit"');
    expect(manager).not.toContain('data-confirm-output');

    const query = renderScreenHtml(PLUGIN_QUERY_SCREEN, FULL);
    const conditions = query.slice(
      query.indexOf('data-region="conditions"'),
      query.indexOf('data-region="grid"'),
    );
    expect(conditions).toContain('id="btnQuery"');
    expect(conditions).toContain('id="btnExport"');
    expect(conditions).toContain('data-action-id="actPluginQuery"');
    expect(conditions).toContain('data-action-id="actPluginQueryExport"');
    expect(conditions).toContain('data-behavior-ref="Q-05"');
    expect(conditions).toContain('id="cboInstallStatus"');
    expect(conditions).toContain('id="cboExportFormat"');
    expect(conditions).not.toContain('id="btnExit"');
  });

  it('S18 两个弹窗默认隐藏，dialogOpen 时展示安装与只读兼容详情弹窗', () => {
    const closed = renderScreenHtml(PLUGIN_MANAGER_SCREEN, FULL);
    expect(closed).toMatch(/data-dialog-id="dlgPluginInstall"[^>]* hidden/);
    expect(closed).toMatch(/data-dialog-id="dlgPluginCompat"[^>]* hidden/);
    const open = renderScreenHtml(PLUGIN_MANAGER_SCREEN, {
      ...FULL,
      dialogOpen: true,
      values: { bundleName: 'skill-suite', bundleVersion: '1.6.0', configSummary: '启用配置 启用（用户覆盖）' },
    });
    expect(open).not.toMatch(/data-dialog-id="dlgPluginInstall"[^>]* hidden/);
    expect(open).toContain('data-dialog-id="dlgPluginInstall" data-controls-per-row="2" data-opened-by="actPluginInstall"');
    expect(open).toContain('data-dialog-id="dlgPluginCompat" data-controls-per-row="1" data-opened-by="actPluginViewCompat"');
    expect(open).toContain('data-action-id="actPluginInstallConfirm"');
    expect(open).toContain('data-action-id="actPluginViewCompat"');
    expect(open).toContain('data-element-id="btnCancel"');
    expect([...open.matchAll(/data-element-id="btnCancel"/g)]).toHaveLength(2);
    expect(open).toMatch(/id="txtBundleName"[^>]*required aria-required="true"/);
    expect(open).toMatch(/id="txtBundleVersion"[^>]*data-control-type="TEXTBOX"/);
    expect(open).not.toMatch(/id="txtBundleVersion"[^>]*required/);
    expect(open).toMatch(/id="txtCompatDetail"[^>]*data-control-type="TEXTAREA"/);
    expect(open).toMatch(/id="txtCompatDetail"[^>]*readonly disabled/);
    expect(open).toContain(`data-supplement-ref="${PLUGIN_COMPAT_DETAIL_SOURCE_REF}"`);
    expect(open).toContain('安装组合包');
    expect(open).toContain('插件兼容性与配置');
    expect(open).toContain('启用配置 启用（用户覆盖）');
  });

  it('无权限时按钮禁用并给出缺失权限提示，有权限时可点击', () => {
    const rows = [
      {
        bundleName: 'harness-core',
        pluginName: 'core-graph',
        installStatus: '已安装',
        enableStatus: '已启用',
        compatStatus: '兼容',
        pluginEnabledStatus: '未配置',
      },
    ];
    const denied = renderScreenHtml(PLUGIN_MANAGER_SCREEN, { ...NONE, rows, dialogOpen: true });
    expect(denied).toMatch(/id="btnRefresh"[^>]*disabled aria-disabled="true"/);
    expect(denied).toContain('title="缺少PERM-FUNC-23"');
    expect(denied).toMatch(/id="btnInstall"[^>]*disabled aria-disabled="true"/);
    expect(denied).toMatch(/data-action-id="actPluginUninstall" data-row-index="0"[^>]*disabled/);
    expect(denied).toMatch(/data-action-id="actPluginToggle" data-row-index="0"[^>]*disabled/);
    expect(denied).toMatch(/data-action-id="actPluginViewCompat" data-row-index="0"[^>]*disabled/);
    expect(denied).toMatch(/data-action-id="actPluginInstallConfirm"[^>]*disabled/);
    const granted = renderScreenHtml(PLUGIN_MANAGER_SCREEN, { ...FULL, rows });
    expect(granted).not.toContain('aria-disabled="true"');
    expect(granted).toContain('data-action-id="actPluginToggle" data-row-index="0"');

    const deniedQuery = renderScreenHtml(PLUGIN_QUERY_SCREEN, {
      ...NONE,
      rows: [{ bundleName: 'harness-core', pluginName: 'core-graph' }],
    });
    expect(deniedQuery).toMatch(/id="btnQuery"[^>]*disabled aria-disabled="true"/);
    expect(deniedQuery).toContain('title="缺少PERM-Q-05"');
    expect(deniedQuery).toMatch(/id="btnExport"[^>]*disabled aria-disabled="true"/);
  });

  it('S18 表格渲染八列、操作列、选中行与转义单元格', () => {
    const html = renderScreenHtml(PLUGIN_MANAGER_SCREEN, {
      ...FULL,
      rows: [
        {
          bundleName: 'harness-core',
          bundleVersion: '1.0.0',
          installStatus: '已安装',
          enableStatus: '已启用',
          pluginName: '<script>alert(1)</script>',
          pluginVersion: '1.0.0',
          compatStatus: '兼容',
          pluginEnabledStatus: '未配置',
        },
        {
          bundleName: 'skill-suite',
          bundleVersion: '1.5.0',
          installStatus: '未安装',
          enableStatus: '未启用',
          pluginName: 'skill-runner',
          pluginVersion: '1.5.0',
          compatStatus: '兼容',
          pluginEnabledStatus: '未配置',
        },
      ],
      selectedKey: 'skill-suite',
    });
    expect(html).toContain('<th>组合包名称</th>');
    expect(html).toContain('<th>插件项启用状态</th>');
    expect(html).toContain('<th>操作</th>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-row-key="skill-suite" data-selected="true" aria-selected="true"');
    expect(html).toContain('data-action-id="actPluginUninstall" data-row-index="0"');
    expect(html).toContain('data-action-id="actPluginToggle" data-row-index="1"');
    expect(html).toContain('data-action-id="actPluginViewCompat" data-row-index="1"');
  });

  it('S19 渲染 REP-05 十四列、三项汇总、增补条件与导出格式，布局取 yaml 原文', () => {
    const html = renderScreenHtml(PLUGIN_QUERY_SCREEN, {
      ...FULL,
      rows: [
        {
          bundleName: 'harness-core',
          bundleVersion: '1.0.0',
          installStatus: '已安装',
          enableStatus: '已启用',
          pluginCount: 2,
          compatibleCount: 2,
          incompatibleCount: 0,
          pluginName: 'core-graph',
          pluginVersion: '1.0.0',
          pluginDescription: '图谱投影',
          compatStatus: '兼容',
          pluginEnabledStatus: '启用',
          configSource: '用户覆盖',
          lastModifiedTime: '2027-01-01T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      summary: { totalBundles: 2, installedBundles: 1, incompatiblePlugins: 1 },
      values: { format: 'CSV', installStatus: '已安装' },
    });
    expect(html).toContain('data-screen-id="frmPluginQuery"');
    for (const field of REP05_RESULT_COLUMNS) {
      expect(html).toContain(`<th>${REP05_COLUMN_LABELS[field]}</th>`);
    }
    expect(html).toContain('<th>插件项启用状态</th>');
    expect(html).not.toContain('<th>操作</th>');
    expect(html).toContain('图谱投影');
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    for (const id of ['totalBundles', 'installedBundles', 'incompatiblePlugins']) {
      expect(html).toContain(`data-metric-id="${id}"`);
    }
    expect(html).toContain('组合包总数');
    expect(html).toContain('已安装数');
    expect(html).toContain('不兼容插件数');
    expect(html).toContain('<span class="metric-value">2</span>');
    expect(html).toContain(`data-supplement-ref="${PLUGIN_SUPPLEMENT_SOURCE_REF}"`);
    expect(html).toContain(PLUGIN_QUERY_SCREEN.layout);
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L1638~L1649）');
    expect(html).toContain('data-action-id="actPluginQuery"');
    expect(html).toContain('data-behavior-ref="Q-05"');
    expect(html).toContain('<option value="XLSX">XLSX</option>');
    expect(html).toContain('<option value="CSV" selected>CSV</option>');
    expect(html).toMatch(/id="cboExportFormat"[^>]*required aria-required="true"/);
  });

  it('分页渲染总条数、页码、上下页禁用态与每页条数候选', () => {
    const first = renderScreenHtml(PLUGIN_QUERY_SCREEN, { ...FULL, total: 45, page: 1, pageSize: 20, totalPages: 3 });
    expect(first).toContain('共 45 条');
    expect(first).toContain('第 1/3 页');
    expect(first).toMatch(/data-page="prev" disabled/);
    expect(first).not.toMatch(/data-page="next" disabled/);
    expect(first).toContain('<option value="20" selected>20</option>');
    expect(first).toContain('<option value="100">100</option>');
    expect(first).toContain('data-max-page-size="100"');
    const last = renderScreenHtml(PLUGIN_QUERY_SCREEN, { ...FULL, total: 45, page: 3, pageSize: 20, totalPages: 3 });
    expect(last).toMatch(/data-page="next" disabled/);
    expect(last).not.toMatch(/data-page="prev" disabled/);
    const empty = renderScreenHtml(PLUGIN_QUERY_SCREEN, FULL);
    expect(empty).toContain('共 0 条');
    expect(empty).toContain('第 1/1 页');
    const manager = renderScreenHtml(PLUGIN_MANAGER_SCREEN, { ...FULL, total: 4, page: 1, pageSize: 2, totalPages: 2 });
    expect(manager).toContain('共 4 条');
    expect(manager).toContain('第 1/2 页');
    expect(manager).toMatch(/data-page="prev" disabled/);
    expect(manager).not.toMatch(/data-page="next" disabled/);
  });

  it('只有 S19 渲染顶部三项汇总，S18 不渲染汇总区', () => {
    const html = renderScreenHtml(PLUGIN_QUERY_SCREEN, {
      ...FULL,
      summary: { totalBundles: 12, installedBundles: 8, incompatiblePlugins: 2 },
    });
    expect(html).toContain('data-summary-scope="FILTERED_ALL"');
    expect(html).toContain('<span class="metric-value">12</span>');
    expect(html).toContain('<span class="metric-value">8</span>');
    expect(html).toContain('<span class="metric-value">2</span>');
    expect(html).toContain(`data-source-ref="${PLUGIN_SUPPLEMENT_SOURCE_REF}"`);
    expect(renderScreenHtml(PLUGIN_MANAGER_SCREEN, FULL)).not.toContain('data-summary-scope');
  });

  it('枚举候选值经 optionValues 渲染（含条件与列），导出格式为 XLSX/CSV', () => {
    const query = renderScreenHtml(PLUGIN_QUERY_SCREEN, FULL);
    for (const status of PLUGIN_INSTALL_STATUSES) expect(query).toContain(`<option value="${status}"`);
    for (const status of PLUGIN_BUNDLE_ENABLE_STATUSES) expect(query).toContain(`<option value="${status}"`);
    for (const status of PLUGIN_COMPAT_STATUSES) expect(query).toContain(`<option value="${status}"`);
    for (const status of PLUGIN_ENABLED_STATUSES) expect(query).toContain(`<option value="${status}"`);
    expect(query).toContain('<option value="XLSX">XLSX</option>');
    expect(query).toContain('<option value="CSV">CSV</option>');
    const manager = renderScreenHtml(PLUGIN_MANAGER_SCREEN, FULL);
    expect(manager).toContain('id="txtBundleName"');
    expect(manager).toContain('id="txtBundleVersion"');
  });

  it('MU 布局原文与提示消息按原文转义输出', () => {
    const html = renderScreenHtml(PLUGIN_MANAGER_SCREEN, {
      ...FULL,
      message: '插件项已停用：core-graph & <b>能力撤销</b>',
    });
    expect(html).toContain(escapeHtml(PLUGIN_MANAGER_SCREEN.layout));
    expect(html).toContain('MU 布局原型（yaml/mu-ui-model.yaml L1543~L1566）');
    expect(html).toContain('插件项已停用：core-graph &amp; &lt;b&gt;能力撤销&lt;/b&gt;');
    expect(html).not.toContain('& <b>能力撤销</b>');
  });

  it('两屏工作台输出单文件离线 HTML', () => {
    const states = Object.fromEntries(PLUGIN_SCREENS.map((screen) => [screen.screenId, { ...FULL, rows: [], total: 0 }]));
    const html = renderWorkspaceHtml(PLUGIN_SCREENS, states);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<meta charset="utf-8"/>');
    expect(html).toContain('<title>本体驱动 Harness 管理台 · 插件扩展域</title>');
    expect(html).toContain('<style>');
    for (const screen of PLUGIN_SCREENS) expect(html).toContain(`data-screen-id="${screen.screenId}"`);
    expect(renderWorkspaceHtml(PLUGIN_SCREENS, {}, '自定义标题')).toContain('<title>自定义标题</title>');
    expect(renderWorkspaceHtml([PLUGIN_MANAGER_SCREEN], {})).toContain('aria-disabled="true"');
  });

  it('候选值优先级：state.options 覆盖 optionValues，optionsRef 映射到内置枚举、未映射回落为空', () => {
    const html = renderScreenHtml(SYNTHETIC_SCREEN, {
      ...FULL,
      values: {
        enabledStatus: '启用',
        overrideValue: '默认候选',
        confirmMessage: '确认输出原文',
        flag: 'true',
        at: '2027-01-01T00:00:00',
        count: '3',
      },
      rows: [
        {
          enabledStatus: '启用',
          count: 3,
          flag: 'true',
          at: '2027-01-01T00:00:00',
          refCode: 'REF-1',
          text: '文本值',
        },
      ],
      options: { cboOverride: ['自定义候选'] },
    });
    const enabled = html.slice(html.indexOf('id="cboEnabled"'), html.indexOf('id="cboUnmapped"'));
    expect(enabled).toContain('<option value="启用" selected>启用</option>');
    expect(enabled).toContain('<option value="停用">停用</option>');
    const unmapped = html.slice(html.indexOf('id="cboUnmapped"'), html.indexOf('id="cboOverride"'));
    expect(unmapped).toContain('<option value=""></option>');
    for (const status of ENABLED_STATUSES) expect(unmapped).not.toContain(`value="${status}"`);
    const overridden = html.slice(html.indexOf('id="cboOverride"'), html.indexOf('data-region="grid"'));
    expect(overridden).toContain('<option value="自定义候选">自定义候选</option>');
    expect(overridden).not.toContain('默认候选');
    expect(html).toContain('data-popup-for="pslRef"');
    expect(html).toContain('data-control-type="DATEPICKER"');
    expect(html).toContain('data-control-type="CHECKBOX"');
    expect(html).toContain('data-control-type="NUMBER"');
    expect(html).toContain('checked');
    expect(html).toContain('data-control-type="COMBO"');
  });

  it('列表维护屏渲染只读确认输出区，可编辑表格列按 controlType 渲染且删除行按钮走本地操作', () => {
    const editableScreen: ClientScreenSpec = {
      ...SYNTHETIC_SCREEN,
      screenId: 'frmSyntheticEditable',
      screenType: 'LIST_MAINTENANCE',
      pagination: { enabled: true, defaultPageSize: 20, pageSizeOptions: [20], maxPageSize: 100 },
      grids: [
        {
          elementId: 'grdSynthetic',
          columns: [
            { field: 'enabledStatus', label: '启用状态', controlType: 'COMBO', optionsRef: 'ENABLED_STATUSES', editable: true },
            { field: 'count', label: '数量', controlType: 'NUMBER', editable: true },
            { field: 'flag', label: '标记', controlType: 'CHECKBOX', editable: true },
            { field: 'at', label: '时间', controlType: 'DATEPICKER', editable: true },
            { field: 'refCode', label: '对象引用', controlType: 'POPUP_SELECT', editable: true },
            { field: 'text', label: '文本', editable: true },
          ],
          rowActionIds: [],
          inlineEditable: true,
          deleteRowLabel: '删除行',
        },
      ],
    };
    const html = renderScreenHtml(editableScreen, {
      ...FULL,
      rows: [
        {
          enabledStatus: '启用',
          count: 3,
          flag: 'true',
          at: '2027-01-01T00:00:00',
          refCode: 'REF-1',
          text: '文本值',
        },
      ],
      values: { confirmMessage: '确认输出原文' },
    });
    expect(html).toContain('data-confirm-output="true"');
    expect(html).toContain('确认输出原文');
    expect(html).toMatch(/id="txtConfirm"[^>]*readonly disabled/);
    expect(html).toContain('data-control-type="COMBO"');
    expect(html).toContain('<option value="启用" selected>启用</option>');
    expect(html).toContain('data-control-type="NUMBER"');
    expect(html).toContain('data-control-type="CHECKBOX"');
    expect(html).toContain('data-control-type="DATEPICKER"');
    expect(html).toContain('data-popup-for="refCode-0"');
    expect(html).toContain('data-delete-row="0"');
    expect(html).toContain('data-local="true"');
  });
});
