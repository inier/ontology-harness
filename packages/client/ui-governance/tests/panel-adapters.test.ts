import { describe, expect, it } from 'vitest';
import {
  GOVERNANCE_REMOTE_NAMESPACE,
} from '@ontology-harness/contracts';
import {
  panelDictionaries,
  validatePanelSpec,
  type PanelSpec,
  type ScreenAdapter,
} from '@ontology-harness/client-kit';
import { createGovernanceUiController } from '../src/controllers/index.js';
import { createGovernanceScreenAdapters } from '../src/panel/adapters.js';
import {
  GOVERNANCE_PANEL_ORDER,
  GOVERNANCE_SCREENS,
} from '../src/client.js';
import { GOVERNANCE_MENU } from '../src/menus.js';
import { actionIdOfElement, isLocalElement } from '../src/screens/action-bindings.js';
import { governanceActionInputs } from '../src/screens/action-inputs.js';
import { GOVERNANCE_DASHBOARD_SCREEN } from '../src/screens/governance-dashboard.js';
import { KNOWLEDGE_FRESHNESS_LIST_SCREEN } from '../src/screens/knowledge-freshness-list.js';
import { CORRECTION_MEMORY_LIST_SCREEN } from '../src/screens/correction-memory-list.js';
import type { ClientScreenSpec } from '@ontology-harness/contracts';
import {
  NO_PERMISSION_ACTOR,
  correctionMemory,
  createFakeGovernanceGateway,
  freshnessAsset,
} from './fake-gateway.js';

function fieldsOf(screen: ClientScreenSpec): string[] {
  return (screen.grids[0]?.columns ?? []).map((column) => column.field);
}

function seededFake() {
  return createFakeGovernanceGateway({
    assets: [
      freshnessAsset({ assetId: 'DOC-1', docCode: 'DOC-1', assetName: '供应商说明.pdf', kbCode: 'KB-1' }),
      freshnessAsset({
        assetId: 'DOC-2',
        docCode: 'DOC-2',
        assetName: '备件目录.pdf',
        kbCode: 'KB-1',
        status: '待刷新',
      }),
      freshnessAsset({
        assetId: 'CHK-3',
        assetType: '分块',
        docCode: undefined,
        assetName: '采购条款分块',
        kbCode: 'KB-2',
        status: '未标注',
        missingData: true,
      }),
    ],
    memories: [
      correctionMemory({ memoryId: 'CM-0001', question: 'ACME 供应商所在城市' }),
      correctionMemory({
        memoryId: 'CM-0002',
        question: '内部薪酬数据',
        memoryType: '拒答',
        correction: '该问题不在知识库覆盖范围内，拒绝回答',
      }),
      correctionMemory({ memoryId: 'CM-0003', memoryStatus: '停用' }),
    ],
  });
}

async function adaptersWith(fake: ReturnType<typeof createFakeGovernanceGateway>) {
  const controller = await createGovernanceUiController(fake.gateway);
  const permissions = fake.gateway.actor.permissions;
  const adapters = createGovernanceScreenAdapters(controller, permissions);
  const byId = new Map(adapters.map((adapter) => [adapter.screenId, adapter]));
  const of = (screenId: string): ScreenAdapter => {
    const adapter = byId.get(screenId);
    if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
    return adapter;
  };
  return { controller, adapters, of, permissions };
}

describe('三屏适配器工厂', () => {
  it('适配器顺序与屏幕清单一一对应，permissions 取自主体已授予权限', async () => {
    const fake = seededFake();
    const { adapters, permissions } = await adaptersWith(fake);
    expect(adapters.map((adapter) => adapter.screenId)).toEqual(
      GOVERNANCE_SCREENS.map((screen) => screen.screenId),
    );
    for (const adapter of adapters) {
      expect(adapter.view().permissions).toEqual(permissions);
    }
  });

  it('权限为空时视图 permissions 为空，按钮可用性交由渲染层按 permissionRef 判定', async () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR });
    const { adapters } = await adaptersWith(fake);
    for (const adapter of adapters) {
      expect(adapter.view().permissions).toEqual([]);
    }
  });
});

describe('治理总览适配器', () => {
  it('rows 键名逐字等于表格列 field，form/options 为空且无选中/弹窗语义', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmGovernanceDashboard');
    const view = adapter.view();
    expect(view.rows).toHaveLength(6);
    expect(Object.keys(view.rows[0] ?? {})).toEqual(fieldsOf(GOVERNANCE_DASHBOARD_SCREEN));
    expect(view.rows[0]).toEqual({
      metricId: 'ontology-scale',
      label: '本体规模',
      value: 2,
      formula: 'modelCount',
      dataPath: 'D1 GovernanceOntologyReadPort',
      implementedInSlice: '是',
      degradationReason: '',
    });
    expect(view.form).toEqual({});
    expect(view.options).toEqual({});
    expect(view.selectedKey).toBeUndefined();
    expect(view.dialog).toBeUndefined();
    expect(view.total).toBe(6);
    expect(view.page).toBe(1);
    expect(view.pageSize).toBe(20);
    expect(view.totalPages).toBe(1);
  });

  it('select/setField/setDialogValue/closeDialog 均为空实现，setPage 仅在变化时推进', async () => {
    const fake = seededFake();
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmGovernanceDashboard');
    const callsBefore = fake.calls.length;
    adapter.select('anything');
    adapter.setField('metricId', 'changed');
    adapter.setDialogValue('anything', 'x');
    adapter.closeDialog();
    expect(controller.dashboard.state().view).toEqual(fake.state.dashboard);
    expect(adapter.view().dialog).toBeUndefined();

    await adapter.setPage(1, 20);
    expect(controller.dashboard.state()).toMatchObject({ page: 1, pageSize: 20 });

    await adapter.setPage(3, 2);
    expect(controller.dashboard.state()).toMatchObject({
      page: 3,
      pageSize: 2,
      totalPages: 3,
      total: 6,
    });
    expect(adapter.view().page).toBe(3);
    expect(adapter.view().pageSize).toBe(2);
    expect(adapter.view().rows).toHaveLength(2);

    await adapter.setPage(2, 2);
    expect(controller.dashboard.state().page).toBe(2);
    await adapter.setPage(2, 2);
    expect(controller.dashboard.state().page).toBe(2);
    expect(fake.calls).toHaveLength(callsBefore);
  });

  it('refresh 与 invoke 直接委托控制器', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmGovernanceDashboard');
    await adapter.refresh();
    expect(fake.calls.filter((call) => call.method === 'getGovernanceDashboard')).toHaveLength(2);
    const result = await adapter.invoke('actGovDashboardExport');
    expect(result).toMatchObject({
      actionId: 'actGovDashboardExport',
      ok: true,
      message: '已导出治理总览（CSV）：REP-SUPP-S9-01.csv，共 6 行',
    });
  });
});

describe('知识保鲜清单适配器', () => {
  it('rows 键名逐字等于 13 列 field，form 反映条件与导出格式，options 来自带选项元素', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKnowledgeFreshnessList');
    const view = adapter.view();
    expect(view.rows).toHaveLength(3);
    expect(Object.keys(view.rows[0] ?? {})).toEqual(fieldsOf(KNOWLEDGE_FRESHNESS_LIST_SCREEN));
    expect(view.rows[0]?.assetId).toBe('DOC-1');
    expect(view.rows[0]?.assetName).toBe('供应商说明.pdf');
    expect(view.rows[0]?.status).toBe('新鲜');
    expect(view.form).toEqual({
      assetType: '',
      status: '',
      kbCode: '',
      keyword: '',
      format: 'CSV',
    });
    expect(view.options).toEqual({
      cboAssetType: ['文档', '分块', '对象实例', '链接实例'],
      cboFreshnessStatus: ['新鲜', '待刷新', '已过期', '未标注'],
      cboExportFormat: ['CSV', 'XLSX'],
    });
    expect(view.selectedKey).toBeUndefined();
    expect(view.dialog).toBeUndefined();
  });

  it('select 空串清空选中，setField 路由条件与导出格式并校验非法值', async () => {
    const fake = seededFake();
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKnowledgeFreshnessList');
    adapter.select('DOC-1');
    expect(adapter.view().selectedKey).toBe('DOC-1');
    adapter.select('');
    expect(adapter.view().selectedKey).toBeUndefined();
    adapter.select('DOC-2');
    expect(controller.freshness.state().selectedAssetId).toBe('DOC-2');

    adapter.setField('assetType', '文档');
    adapter.setField('status', '待刷新');
    adapter.setField('keyword', '备件');
    adapter.setField('kbCode', 'KB-1');
    adapter.setField('format', 'XLSX');
    expect(controller.freshness.state().conditions).toEqual({
      assetType: '文档',
      status: '待刷新',
      keyword: '备件',
      kbCode: 'KB-1',
    });
    expect(adapter.view().form).toEqual({
      assetType: '文档',
      status: '待刷新',
      kbCode: 'KB-1',
      keyword: '备件',
      format: 'XLSX',
    });

    adapter.setField('format', '');
    expect(controller.freshness.state().exportFormat).toBe('CSV');
    adapter.setField('format', 'XLSX');
    adapter.setField('format', '   ');
    expect(controller.freshness.state().exportFormat).toBe('CSV');
    expect(() => adapter.setField('format', 'PDF')).toThrow('导出格式仅支持 XLSX 与 CSV');
    expect(() => adapter.setField('assetType', '未知')).toThrow('资产类型取值不在模型枚举范围内');
    adapter.setField('unknownField', 'noop');
    expect(controller.freshness.state().conditions.assetType).toBe('文档');

    adapter.setDialogValue('any', 'x');
    adapter.closeDialog();
    expect(adapter.view().dialog).toBeUndefined();
  });

  it('setPage 先调页大小再翻页，无变化时不触发端口', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKnowledgeFreshnessList');
    const before = fake.calls.length;
    await adapter.setPage(1, 20);
    expect(fake.calls).toHaveLength(before);
    await adapter.setPage(2, 2);
    expect(fake.calls.slice(before)).toEqual([
      { method: 'listFreshnessAssets', input: { page: 1, pageSize: 2 } },
      { method: 'listFreshnessAssets', input: { page: 2, pageSize: 2 } },
    ]);
    const view = adapter.view();
    expect(view).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(view.rows.map((row) => row.assetId)).toEqual(['CHK-3']);
  });

  it('invoke 合并视图表单、选中行与调用入参；刷新优先用选中行并附带资产类型', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKnowledgeFreshnessList');
    adapter.select('DOC-1');
    const bySelection = await adapter.invoke('actFreshnessRefresh');
    expect(fake.calls[3]).toEqual({
      method: 'refreshFreshness',
      input: { assetId: 'DOC-1', assetType: '文档' },
    });
    expect(bySelection).toMatchObject({
      actionId: 'actFreshnessRefresh',
      ok: true,
      message: '已提交刷新任务 RFT-0001（重新解析，待执行），影响资产 1 项',
    });

    const byForm = await adapter.invoke('actFreshnessRefresh', { assetId: 'DOC-2' });
    expect(fake.calls[5]?.input).toEqual({ assetId: 'DOC-2', assetType: '文档' });
    expect(byForm.ok).toBe(true);

    adapter.setField('format', 'XLSX');
    const exported = await adapter.invoke('actFreshnessExport');
    expect(fake.calls[7]?.input).toEqual({ reportId: 'REP-SUPP-S9-02', format: 'XLSX' });
    expect(exported.message).toBe('已导出知识保鲜清单（XLSX）：REP-SUPP-S9-02.xlsx，共 3 行');

    const overridden = await adapter.invoke('actFreshnessExport', { format: 'CSV' });
    expect(fake.calls[8]?.input).toEqual({ reportId: 'REP-SUPP-S9-02', format: 'CSV' });
    expect(overridden.message).toBe('已导出知识保鲜清单（CSV）：REP-SUPP-S9-02.csv，共 3 行');
  });

  it('refresh 透传控制器刷新', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    await of('frmKnowledgeFreshnessList').refresh();
    expect(fake.calls.filter((call) => call.method === 'listFreshnessAssets')).toHaveLength(2);
  });
});

describe('纠错记忆台账适配器', () => {
  it('rows 键名逐字等于 12 列 field，form 反映筛选/复用问题/格式且 memoryId 回落选中行', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    const view = adapter.view();
    expect(view.rows).toHaveLength(3);
    expect(Object.keys(view.rows[0] ?? {})).toEqual(fieldsOf(CORRECTION_MEMORY_LIST_SCREEN));
    expect(view.rows[0]?.memoryId).toBe('CM-0001');
    expect(view.rows[0]?.question).toBe('ACME 供应商所在城市');
    expect(view.form).toEqual({
      filterMemoryType: '',
      filterMemoryStatus: '',
      filterKeyword: '',
      reuseQuestion: '',
      format: 'CSV',
      memoryId: '',
      question: '',
      wrongAnswer: '',
      correction: '',
      memoryType: '',
      memoryStatus: '',
    });
    expect(view.options).toEqual({
      cboFilterMemoryType: ['纠错', '拒答', '反馈'],
      cboFilterMemoryStatus: ['待复核', '生效', '停用'],
      cboMemoryType: ['纠错', '拒答', '反馈'],
      cboMemoryStatus: ['待复核', '生效', '停用'],
      cboExportFormat: ['CSV', 'XLSX'],
    });
    expect(view.selectedKey).toBeUndefined();
    expect(view.dialog).toBeUndefined();
  });

  it('select 空串清空，form.memoryId 回落选中记忆标识', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    adapter.select('CM-0001');
    expect(adapter.view().selectedKey).toBe('CM-0001');
    expect(adapter.view().form.memoryId).toBe('CM-0001');
    adapter.select('');
    expect(adapter.view().selectedKey).toBeUndefined();
    expect(adapter.view().form.memoryId).toBe('');
  });

  it('对话框打开后 view.dialog 逐字取自规格，setField 默认分支写入对话框，closeDialog 关闭', async () => {
    const fake = seededFake();
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    const opened = await adapter.invoke('actCorrectionAdd');
    expect(opened).toMatchObject({ ok: true, message: '已打开新增纠错记忆对话框' });
    const spec = CORRECTION_MEMORY_LIST_SCREEN.dialogs[0];
    const dialog = adapter.view().dialog;
    expect(dialog?.title).toBe(spec?.title);
    expect(dialog?.title).toBe('新增/编辑纠错记忆');
    expect(dialog?.elementIds).toEqual(spec?.elementIds);
    expect(dialog?.submitActionId).toBe(spec?.submitActionId);
    expect(dialog?.cancelElementId).toBe(spec?.cancelElementId);
    expect(dialog?.values).toEqual({
      memoryId: '',
      question: '',
      wrongAnswer: '',
      correction: '',
      memoryType: '纠错',
      memoryStatus: '生效',
    });

    adapter.setField('question', '新纠错问题');
    adapter.setField('wrongAnswer', '旧答案');
    adapter.setField('correction', '新答案');
    expect(controller.correctionMemory.state().dialog?.values).toMatchObject({
      question: '新纠错问题',
      wrongAnswer: '旧答案',
      correction: '新答案',
    });
    expect(adapter.view().form).toMatchObject({
      question: '新纠错问题',
      wrongAnswer: '旧答案',
      correction: '新答案',
      memoryType: '纠错',
      memoryStatus: '生效',
    });

    adapter.setDialogValue('memoryId', 'CM-0002');
    expect(adapter.view().dialog?.values.memoryId).toBe('CM-0002');
    expect(adapter.view().form.memoryId).toBe('CM-0002');

    adapter.select('CM-0001');
    adapter.closeDialog();
    expect(adapter.view().dialog).toBeUndefined();
    expect(controller.correctionMemory.state().dialog).toBeUndefined();
    expect(adapter.view().form.memoryId).toBe('CM-0001');
  });

  it('setField 路由筛选/复用问题/格式；对话框关闭时默认字段不写入', async () => {
    const fake = seededFake();
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    adapter.setField('question', '未打开对话框');
    expect(controller.correctionMemory.state().dialog).toBeUndefined();

    adapter.setField('filterMemoryType', '拒答');
    adapter.setField('filterMemoryStatus', '生效');
    adapter.setField('filterKeyword', '薪酬');
    adapter.setField('reuseQuestion', '内部薪酬数据');
    adapter.setField('format', 'XLSX');
    expect(controller.correctionMemory.state().conditions).toEqual({
      memoryType: '拒答',
      memoryStatus: '生效',
      keyword: '薪酬',
    });
    expect(controller.correctionMemory.state().reuseQuestion).toBe('内部薪酬数据');
    expect(controller.correctionMemory.state().exportFormat).toBe('XLSX');
    expect(adapter.view().form).toMatchObject({
      filterMemoryType: '拒答',
      filterMemoryStatus: '生效',
      filterKeyword: '薪酬',
      reuseQuestion: '内部薪酬数据',
      format: 'XLSX',
    });

    adapter.setField('format', '');
    expect(controller.correctionMemory.state().exportFormat).toBe('CSV');
    adapter.setField('format', 'XLSX');
    adapter.setField('format', '  ');
    expect(controller.correctionMemory.state().exportFormat).toBe('CSV');
    expect(() => adapter.setField('format', 'PDF')).toThrow('导出格式仅支持 XLSX 与 CSV');
    expect(() => adapter.setField('filterMemoryType', '未知')).toThrow(
      '记忆类型取值不在模型枚举范围内',
    );
  });

  it('setPage 先调页大小再翻页，无变化时不触发端口', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    const before = fake.calls.length;
    await adapter.setPage(1, 20);
    expect(fake.calls).toHaveLength(before);
    await adapter.setPage(2, 1);
    expect(fake.calls.slice(before)).toEqual([
      { method: 'listCorrectionMemories', input: { page: 1, pageSize: 1 } },
      { method: 'listCorrectionMemories', input: { page: 2, pageSize: 1 } },
    ]);
    const view = adapter.view();
    expect(view).toMatchObject({ page: 2, pageSize: 1, total: 3, totalPages: 3 });
    expect(view.rows.map((row) => row.memoryId)).toEqual(['CM-0002']);
  });

  it('invoke 缺省使用 view().form 走保存与复用；显式 form 覆盖默认表单', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmCorrectionMemoryList');
    await adapter.invoke('actCorrectionAdd');
    adapter.setField('question', '供应商地址');
    adapter.setField('wrongAnswer', '北京');
    adapter.setField('correction', '上海');
    const saved = await adapter.invoke('actCorrectionSave');
    expect(fake.calls.find((call) => call.method === 'saveCorrectionMemory')?.input).toEqual({
      question: '供应商地址',
      wrongAnswer: '北京',
      correction: '上海',
      memoryType: '纠错',
      memoryStatus: '生效',
    });
    expect(saved).toMatchObject({
      actionId: 'actCorrectionSave',
      ok: true,
      message: '纠错记忆已保存：CM-0004',
    });

    adapter.setField('reuseQuestion', '内部薪酬数据');
    const reused = await adapter.invoke('actCorrectionReuse');
    expect(fake.calls.find((call) => call.method === 'reuseCorrectionMemory')?.input).toEqual({
      question: '内部薪酬数据',
    });
    expect(reused.message).toContain('触发拒答（命中 CM-0002，score=1）');

    adapter.setField('format', 'XLSX');
    const exported = await adapter.invoke('actCorrectionExport');
    expect(fake.calls[fake.calls.length - 1]?.input).toEqual({
      reportId: 'REP-SUPP-S9-03',
      format: 'XLSX',
    });
    expect(exported.message).toBe('已导出纠错记忆台账（XLSX）：REP-SUPP-S9-03.xlsx，共 4 行');

    const overridden = await adapter.invoke('actCorrectionExport', { format: 'CSV' });
    expect(fake.calls[fake.calls.length - 1]?.input).toEqual({
      reportId: 'REP-SUPP-S9-03',
      format: 'CSV',
    });
    expect(overridden.message).toBe('已导出纠错记忆台账（CSV）：REP-SUPP-S9-03.csv，共 4 行');

    const voided = await adapter.invoke('actCorrectionVoid', { memoryId: 'CM-0002' });
    expect(voided).toMatchObject({ ok: true, message: '纠错记忆已停用：CM-0002' });
  });

  it('refresh 透传控制器刷新', async () => {
    const fake = seededFake();
    const { of } = await adaptersWith(fake);
    await of('frmCorrectionMemoryList').refresh();
    expect(fake.calls.filter((call) => call.method === 'listCorrectionMemories')).toHaveLength(2);
  });
});

describe('面板规格自检（validatePanelSpec）', () => {
  async function specOf(): Promise<PanelSpec> {
    const fake = seededFake();
    const { adapters } = await adaptersWith(fake);
    return {
      panelId: 'governance',
      order: GOVERNANCE_PANEL_ORDER,
      namespace: GOVERNANCE_REMOTE_NAMESPACE,
      localeNamespace: 'governance.ui',
      dictionaries: panelDictionaries('治理观测', 'Governance Observability'),
      labelKey: 'panel.label',
      accessEndpoint: 'governanceObservability/getGovernanceDashboard',
      hashPrefix: '/governance',
      menu: GOVERNANCE_MENU,
      screens: GOVERNANCE_SCREENS,
      adapters,
      actionIdOfElement,
      isLocalElement,
      actionInputs: governanceActionInputs,
      icon: null,
    };
  }

  it('三屏适配器满足触达性、必填入参输入路径与面板层弹窗一致性', async () => {
    const spec = await specOf();
    expect(spec.order).toBe(60);
    expect(() => validatePanelSpec(spec)).not.toThrow();
  });

  it('撤掉适配器或写上非斜杠 hashPrefix 时规格自检给出明确失败原因', async () => {
    const spec = await specOf();
    expect(() => validatePanelSpec({ ...spec, adapters: [] })).toThrow(
      '面板 governance 规格不合法：屏幕 frmGovernanceDashboard 缺少适配器',
    );
    expect(() => validatePanelSpec({ ...spec, hashPrefix: 'governance' })).toThrow(
      'hashPrefix 必须以 / 开头',
    );
  });
});
