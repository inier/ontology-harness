import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REP02_SUMMARY_METRICS,
  REP06_SUMMARY_METRICS,
  KNOWLEDGE_REMOTE_NAMESPACE,
} from '@ontology-harness/contracts';
import { panelDictionaries, validatePanelSpec, type PanelSpec, type ScreenAdapter } from '@ontology-harness/client-kit';
import { createKnowledgeUiController } from '../src/controllers/index.js';
import { createKnowledgeScreenAdapters } from '../src/panel/adapters.js';
import { KNOWLEDGE_SCREENS, KNOWLEDGE_PANEL_ORDER } from '../src/client.js';
import { KNOWLEDGE_MENU } from '../src/menus.js';
import { actionIdOfElement, isLocalElement } from '../src/screens/action-bindings.js';
import { knowledgeActionInputs } from '../src/screens/action-inputs.js';
import { KNOWLEDGE_ACTION_DIALOGS } from '../src/panel/action-dialogs.js';
import { KNOWLEDGE_CONTEXT_KEYS, knowledgeContextOf } from '../src/panel/context.js';
import { KB_LIST_SCREEN } from '../src/screens/kb-list.js';
import { KB_DATA_SOURCE_LIST_SCREEN } from '../src/screens/kb-data-source-list.js';
import { KB_DOCUMENT_LIST_SCREEN } from '../src/screens/kb-document-list.js';
import { ACCESS_TYPE_VALUES } from '../src/screens/knowledge-ui-options.js';
import {
  createFakeKnowledgeGateway,
  seedIndexedKnowledgeBase,
  seedOntologyInstances,
} from './fake-gateway.js';

/**
 * 屏幕适配器单测：rows 键名逐字等于表格列 field、选中键映射、dialog 逐字取自规格、
 * form 合并与查询屏刷新/汇总口径。业务文案仍断言真实中文原文。
 */

async function adaptersWith(fake: ReturnType<typeof createFakeKnowledgeGateway>) {
  const controller = await createKnowledgeUiController(fake.gateway);
  const permissions = fake.gateway.actor.permissions;
  const adapters = createKnowledgeScreenAdapters(controller, permissions);
  const byId = new Map(adapters.map((adapter) => [adapter.screenId, adapter]));
  const of = (screenId: string): ScreenAdapter => {
    const adapter = byId.get(screenId);
    if (adapter === undefined) throw new Error(`缺少适配器：${screenId}`);
    return adapter;
  };
  return { controller, adapters, of, permissions };
}

function fieldsOf(screen: (typeof KNOWLEDGE_SCREENS)[number]): string[] {
  return (screen.grids[0]?.columns ?? []).map((column) => column.field);
}

describe('六屏适配器工厂', () => {
  it('适配器顺序与屏幕清单一一对应，permissions 取自主体已授予权限', async () => {
    const fake = createFakeKnowledgeGateway();
    const { adapters, permissions } = await adaptersWith(fake);
    expect(adapters.map((adapter) => adapter.screenId)).toEqual(
      KNOWLEDGE_SCREENS.map((screen) => screen.screenId),
    );
    for (const adapter of adapters) {
      expect(adapter.view().permissions).toEqual(permissions);
    }
  });

  it('权限为空时视图 permissions 为空，按钮可用性交由渲染层按 permissionRef 判定', async () => {
    const fake = createFakeKnowledgeGateway({ permissions: [] });
    const { adapters } = await adaptersWith(fake);
    for (const adapter of adapters) {
      expect(adapter.view().permissions).toEqual([]);
    }
  });
});

describe('S05 知识库维护适配器', () => {
  it('rows 键名逐字等于表格列 field，选中键即 kbCode', async () => {
    const fake = createFakeKnowledgeGateway();
    fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' });
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbList');
    await adapter.refresh();
    const view = adapter.view();
    expect(view.rows).toHaveLength(1);
    expect(Object.keys(view.rows[0] ?? {})).toEqual(fieldsOf(KB_LIST_SCREEN));
    expect(view.rows[0]?.kbName).toBe('供应商知识库');
    adapter.select('KB-1');
    expect(adapter.view().selectedKey).toBe('KB-1');
  });

  it('dialog 的标题/元素/提交与取消行动点逐字取自屏幕规格', async () => {
    const fake = createFakeKnowledgeGateway();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbList');
    const opened = await adapter.invoke('actKbAdd');
    expect(opened.message).toBe('已打开新增知识库对话框');
    const dialog = adapter.view().dialog;
    const spec = KB_LIST_SCREEN.dialogs[0];
    expect(dialog?.title).toBe(spec?.title);
    expect(dialog?.elementIds).toEqual(spec?.elementIds);
    expect(dialog?.submitActionId).toBe(spec?.submitActionId);
    expect(dialog?.cancelElementId).toBe(spec?.cancelElementId);
    expect(dialog?.values.ontologyEnabled).toBe('停用');
    adapter.setDialogValue('kbName', '供应商知识库');
    expect(adapter.view().dialog?.values.kbName).toBe('供应商知识库');
    adapter.closeDialog();
    expect(adapter.view().dialog).toBeUndefined();
  });

  it('form 补 kbCode 回落与作废确认文案，setField 在打开对话框时落对话框值', async () => {
    const fake = createFakeKnowledgeGateway();
    fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' });
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbList');
    await adapter.refresh();
    adapter.select('KB-1');
    expect(adapter.view().form.kbCode).toBe('KB-1');
    await adapter.invoke('actKbVoid');
    expect(adapter.view().form.voidConfirmMessage).toContain('作废不可恢复');
    await adapter.invoke('actKbAdd');
    adapter.setField('kbName', '备件知识库');
    expect(controller.kbList.state().dialog?.values.kbName).toBe('备件知识库');
  });

  it('refresh 失败时原样抛出 Host 中文 DomainError', async () => {
    const fake = createFakeKnowledgeGateway();
    const { of } = await adaptersWith(fake);
    fake.failOn(
      'listKnowledgeBases',
      new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「新建/维护知识库」所需的权限'),
    );
    await expect(of('frmKbList').refresh()).rejects.toMatchObject({
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「新建/维护知识库」所需的权限',
    });
  });
});

describe('S06 知识数据源适配器', () => {
  it('首列 kbName ↔ dataSourceCode 双向映射，rows 键名逐字等于列 field', async () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbDataSourceList');
    await adapter.refresh();
    const view = adapter.view();
    expect(Object.keys(view.rows[0] ?? {})).toEqual(fieldsOf(KB_DATA_SOURCE_LIST_SCREEN));
    expect(view.rows[0]?.kbName).toBe('供应商知识库');
    adapter.select('供应商知识库');
    expect(controller.dataSourceList.state().selectedDataSourceCode).toBe('DS-1');
    expect(adapter.view().selectedKey).toBe('供应商知识库');
  });

  it('options 按元素 optionValues 给出接入类型候选', async () => {
    const fake = createFakeKnowledgeGateway();
    const { of } = await adaptersWith(fake);
    const view = of('frmKbDataSourceList').view();
    expect(view.options?.cboAccessType).toEqual(ACCESS_TYPE_VALUES);
  });

  it('dialog 逐字取自规格，凭据仍以脱敏值回填', async () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbDataSourceList');
    await adapter.refresh();
    adapter.select('供应商知识库');
    const opened = await adapter.invoke('actDsEdit');
    expect(opened.message).toBe('已打开编辑知识数据源对话框：制度文件库');
    const spec = KB_DATA_SOURCE_LIST_SCREEN.dialogs[0];
    const dialog = adapter.view().dialog;
    expect(dialog?.title).toBe(spec?.title);
    expect(dialog?.elementIds).toEqual(spec?.elementIds);
    expect(dialog?.submitActionId).toBe('actDsSave');
    expect(dialog?.values.accessConfig).toBe('bucket=kb;token=***');
  });
});

describe('S07 知识文档适配器', () => {
  it('首列 kbName ↔ docCode 双向映射，rows 键名逐字等于列 field', async () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbDocumentList');
    await adapter.refresh();
    expect(Object.keys(adapter.view().rows[0] ?? {})).toEqual(fieldsOf(KB_DOCUMENT_LIST_SCREEN));
    adapter.select('供应商知识库');
    expect(controller.documentList.state().selectedDocCode).toBe('DOC-1');
    expect(adapter.view().selectedKey).toBe('供应商知识库');
  });

  it('invoke 缺省 form = 当前表单 + 对话框值；fileSizeKb 无界面控件，缺省时推进到文件大小校验', async () => {
    const fake = createFakeKnowledgeGateway();
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbDocumentList');
    await adapter.invoke('actDocUpload');
    adapter.setDialogValue('kbCode', kb.kbCode);
    adapter.setDialogValue('docName', '供应商准入制度');
    adapter.setDialogValue('docType', 'MARKDOWN');
    adapter.setDialogValue('fileSource', 'upload://supplier.md');
    // 不显式传 form：缺省合并 form 不含 fileSizeKb（上传载荷无界面控件），校验应推进到文件大小
    const result = await adapter.invoke('actDocSave');
    expect(result.message).toBe('文件大小不能为空');
  });

  it('显式 form 优先：上传载荷经 invoke form 传入后录入成功', async () => {
    const fake = createFakeKnowledgeGateway();
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbDocumentList');
    await adapter.invoke('actDocUpload');
    adapter.setDialogValue('kbCode', kb.kbCode);
    adapter.setDialogValue('docName', '供应商准入制度');
    adapter.setDialogValue('docType', 'MARKDOWN');
    adapter.setDialogValue('fileSource', 'upload://supplier.md');
    const result = await adapter.invoke('actDocSave', { fileSizeKb: '12', content: '供应商准入要求' });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('知识文档已录入：供应商准入制度（待解析），知识库文档总数 1');
    expect(adapter.view().dialog).toBeUndefined();
  });

  it('dialog 逐字取自规格', async () => {
    const fake = createFakeKnowledgeGateway();
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbDocumentList');
    await adapter.invoke('actDocUpload');
    const spec = KB_DOCUMENT_LIST_SCREEN.dialogs[0];
    const dialog = adapter.view().dialog;
    expect(dialog?.title).toBe(spec?.title);
    expect(dialog?.elementIds).toEqual(spec?.elementIds);
    expect(dialog?.submitActionId).toBe('actDocSave');
    expect(dialog?.cancelElementId).toBe(spec?.cancelElementId);
  });
});

describe('S08 知识库查询适配器', () => {
  it('refresh 即执行 Q-02 查询，汇总五项按 REP-02 口径成列', async () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbDocQuery');
    await adapter.refresh();
    const view = adapter.view();
    expect(view.total).toBe(1);
    expect(view.summary).toEqual(
      REP02_SUMMARY_METRICS.map((metric) => ({
        label: metric.label,
        value: String(controller.docQuery.state().summary[metric.id]),
      })),
    );
    expect(view.summary?.map((metric) => metric.value)).toEqual(['1', '1', '0', '0', '0']);
    expect(view.form.format).toBe('XLSX');
  });

  it('setField 路由条件与导出格式，invoke 缺省 form 取当前视图表单', async () => {
    const fake = createFakeKnowledgeGateway();
    seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbDocQuery');
    adapter.setField('format', 'CSV');
    expect(controller.docQuery.state().exportFormat).toBe('CSV');
    adapter.setField('docStatus', '已索引');
    expect(controller.docQuery.state().conditions.docStatus).toEqual(['已索引']);
    const result = await adapter.invoke('actDocQueryExport');
    expect(result.message).toBe('已导出 1 行（CSV）：kb-document-index-status.csv');
  });

  it('查询失败时 refresh 抛出保留 code 与中文文案的 DomainError', async () => {
    const fake = createFakeKnowledgeGateway();
    const { of } = await adaptersWith(fake);
    fake.failOn(
      'queryDocuments',
      new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '文档状态取值不在模型枚举范围内'),
    );
    await expect(of('frmKbDocQuery').refresh()).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '文档状态取值不在模型枚举范围内',
    });
  });
});

describe('S09 知识检索测试适配器', () => {
  it('未检索前 refresh 为空操作，setField 路由四个检索条件', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbSearchTest');
    const before = fake.calls.length;
    await adapter.refresh();
    expect(fake.calls.length).toBe(before);
    adapter.setField('kbCode', seeded.kb.kbCode);
    adapter.setField('keyword', '供应商');
    adapter.setField('docType', 'MARKDOWN');
    adapter.setField('graphEnhanced', 'true');
    const state = controller.searchTest.state();
    expect(state.kbCode).toBe(seeded.kb.kbCode);
    expect(state.keyword).toBe('供应商');
    expect(state.docType).toBe('MARKDOWN');
    expect(state.graphEnhanced).toBe(true);
    expect(adapter.view().form.graphEnhanced).toBe('true');
  });

  it('检索后 refresh 重跑检索，分页仍是本地切片不调 Host', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbSearchTest');
    adapter.setField('kbCode', seeded.kb.kbCode);
    adapter.setField('keyword', '供应商');
    const searched = await adapter.invoke('actKbSearch');
    expect(searched.message).toBe('检索完成：供应商，命中 1 条（普通 RAG）');
    const callsAfterSearch = fake.calls.length;
    await adapter.refresh();
    expect(fake.calls.length).toBe(callsAfterSearch + 1);
    await adapter.setPage(1, 20);
    expect(fake.calls.length).toBe(callsAfterSearch + 1);
  });
});

describe('S10 本体图谱查询适配器', () => {
  it('refresh 即执行 Q-06 查询，汇总两项按 REP-06 口径成列', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    const { of } = await adaptersWith(fake);
    const adapter = of('frmOntologyGraphQuery');
    await adapter.refresh();
    const view = adapter.view();
    expect(view.total).toBe(2);
    expect(view.summary).toEqual([
      { label: REP06_SUMMARY_METRICS[0]?.label ?? '', value: '2' },
      { label: REP06_SUMMARY_METRICS[1]?.label ?? '', value: '1' },
    ]);
    expect(view.form.format).toBe('XLSX');
    adapter.setField('format', 'CSV');
    const exported = await adapter.invoke('actGraphQueryExport');
    expect(exported.message).toBe(
      '已导出 2 行对象实例与 0 行链接实例（CSV）：REP-06-本体对象实例与链接实例.csv',
    );
  });
});
describe('S09 跨屏上下文装载（知识库编码）', () => {
  it('activate 按上下文选知识库，空值不覆盖用户已选', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbSearchTest');
    expect(controller.searchTest.state().kbCode).toBeUndefined();
    await adapter.activate?.({ kbCode: seeded.kb.kbCode });
    expect(controller.searchTest.state().kbCode).toBe(seeded.kb.kbCode);
    expect(adapter.view().form['kbCode']).toBe(seeded.kb.kbCode);
    await adapter.activate?.({});
    await adapter.activate?.({ kbCode: '' });
    expect(controller.searchTest.state().kbCode).toBe(seeded.kb.kbCode);
  });

  it('上下文带入的知识库直接可用于检索，无需再在本屏选一次', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const { of } = await adaptersWith(fake);
    const adapter = of('frmKbSearchTest');
    const missing = await adapter.invoke('actKbSearch');
    expect(missing.ok).toBe(false);
    expect(missing.message).toBe('请先选择知识库');
    await adapter.activate?.({ kbCode: seeded.kb.kbCode });
    adapter.setField('keyword', '供应商');
    const searched = await adapter.invoke('actKbSearch');
    expect(searched.ok).toBe(true);
    expect(searched.message).toBe('检索完成：供应商，命中 1 条（普通 RAG）');
  });

  it('上下文换知识库时改选，重复同值不重复写入', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const other = fake.gateway.saveKnowledgeBase({ kbName: '物料知识库', ontologyEnabled: '停用' });
    const { of, controller } = await adaptersWith(fake);
    const adapter = of('frmKbSearchTest');
    await adapter.activate?.({ kbCode: seeded.kb.kbCode });
    controller.searchTest.setKeyword('供应商');
    await adapter.activate?.({ kbCode: seeded.kb.kbCode });
    expect(controller.searchTest.state().keyword).toBe('供应商');
    await adapter.activate?.({ kbCode: other.kbCode });
    expect(controller.searchTest.state().kbCode).toBe(other.kbCode);
  });
});

describe('面板上下文贡献口径（contextOf）', () => {
  it('只有 S05 选中行贡献 kbCode，白名单只含该键', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const { of } = await adaptersWith(fake);
    expect(KNOWLEDGE_CONTEXT_KEYS).toEqual(['kbCode']);
    const list = of('frmKbList');
    await list.refresh();
    expect(knowledgeContextOf('frmKbList', list.view())).toBeUndefined();
    list.select(seeded.kb.kbCode);
    expect(knowledgeContextOf('frmKbList', list.view())).toEqual({ kbCode: seeded.kb.kbCode });
    for (const screenId of ['frmKbDataSourceList', 'frmKbDocumentList', 'frmKbDocQuery', 'frmKbSearchTest', 'frmOntologyGraphQuery']) {
      expect(knowledgeContextOf(screenId, of(screenId).view()), screenId).toBeUndefined();
    }
  });
});

describe('面板规格自检（validatePanelSpec）', () => {
  async function specOf(): Promise<PanelSpec> {
    const fake = createFakeKnowledgeGateway();
    const { adapters } = await adaptersWith(fake);
    return {
      panelId: 'knowledge',
      order: KNOWLEDGE_PANEL_ORDER,
      namespace: KNOWLEDGE_REMOTE_NAMESPACE,
      localeNamespace: 'knowledge.ui',
      dictionaries: panelDictionaries('知识库', 'Knowledge Base'),
      labelKey: 'panel.label',
      accessEndpoint: 'knowledgeBase/listKnowledgeBases',
      hashPrefix: '/knowledge',
      menu: KNOWLEDGE_MENU,
      screens: KNOWLEDGE_SCREENS,
      adapters,
      actionIdOfElement,
      isLocalElement,
      contextKeys: KNOWLEDGE_CONTEXT_KEYS,
      contextOf: knowledgeContextOf,
      actionDialogs: KNOWLEDGE_ACTION_DIALOGS,
      actionInputs: knowledgeActionInputs,
      icon: null,
    };
  }

  it('六屏适配器满足触达性、必填入参输入路径与面板层弹窗一致性', async () => {
    const spec = await specOf();
    expect(() => validatePanelSpec(spec)).not.toThrow();
  });

  it('撤掉面板层弹窗即暴露文件大小无输入控件——规格里确实没有该元素', async () => {
    const spec = await specOf();
    expect(() => validatePanelSpec({ ...spec, actionDialogs: [] })).toThrow('行动点 actDocSave 的必填入参 fileSizeKb 没有任何输入控件');
  });
});
