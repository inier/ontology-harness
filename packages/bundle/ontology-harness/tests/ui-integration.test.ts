import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_REMOTE_NAMESPACE,
  REP01_COLUMN_LABELS,
  REP01_RESULT_COLUMNS,
  permissionsOfRoles,
  type AssetExportView,
  type AssetQueryView,
  type ImportYamlView,
  type OntologyClientGatewayPort,
  type OntologyModelView,
  type PublishModelView,
} from '@ontology-harness/contracts';
import {
  OntologyApi,
  createMemoryStore,
  createOntologyClientGateway,
  type ActorContext,
  type MemoryOntologyStore,
} from '@ontology-harness/ontology-modeling';
import {
  createPanelPage,
  createPanelStore,
  panelDictionaries,
  type PanelSpec,
} from '@ontology-harness/client-kit';
import {
  collectNodes,
  createFakeClientRuntime,
  createTestReact,
  fakeComponentKit,
  nodeText,
  type RecordedNode,
} from '@ontology-harness/client-kit/testing';
import {
  ONTOLOGY_ACTION_DIALOGS,
  ONTOLOGY_CONTEXT_KEYS,
  ONTOLOGY_MENU,
  ONTOLOGY_PANEL_ORDER,
  ONTOLOGY_SCREENS,
  actionIdOfElement,
  createOntologyScreenAdapters,
  createOntologyUiController,
  escapeHtml,
  isLocalElement,
  ontologyActionInputs,
  ontologyContextOf,
  renderWorkspaceHtml,
  type ElementRow,
  type OntologyUiController,
  type ScreenRenderState,
} from '@ontology-harness/ui-ontology';

const S01 = 'frmOntologyModelList';
const S02 = 'frmOntologyElementEdit';
const S03 = 'frmOntologyReleaseList';
const S04 = 'frmOntologyQuery';

const ACTOR: ActorContext = { actorId: 'integration', roles: ['ROLE-01'], now: '2026-01-01T00:00:00.000Z' };

const ELEMENTS: readonly ElementRow[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', parentDefKey: '', relatedDefKey: '', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', parentDefKey: '', relatedDefKey: '', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', relatedDefKey: '', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', relatedDefKey: '', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', parentDefKey: '', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', parentDefKey: '', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];

const R06_MESSAGE = '本体发布准入校验不通过：本体模型状态必须为草稿或已发布，且最近一次校验结论必须为通过';

interface Fixture {
  store: MemoryOntologyStore;
  api: OntologyApi;
  gateway: ReturnType<typeof createOntologyClientGateway>;
  ui: OntologyUiController;
}

async function fixture(permissions?: readonly string[]): Promise<Fixture> {
  const store = createMemoryStore();
  const api = new OntologyApi(store);
  const actor: ActorContext = permissions === undefined ? ACTOR : { actorId: 'integration', roles: [], permissions };
  const gateway = createOntologyClientGateway(api, actor);
  return { store, api, gateway, ui: await createOntologyUiController(gateway) };
}

/** 经界面行动点建出「已发布 v1.0」的模型，返回模型编码 */
async function publishThroughUi(ui: OntologyUiController, modelName = '供应链本体'): Promise<string> {
  await ui.invoke(S01, 'actOntoModelAdd');
  ui.modelList.setDialogValue('modelName', modelName);
  ui.modelList.setDialogValue('businessDomain', '供应链');
  const saved = await ui.invoke(S01, 'actOntoModelSave');
  const modelCode = (saved.data as OntologyModelView).modelCode;
  await ui.elementEdit.load(modelCode);
  for (const [index, row] of ELEMENTS.entries()) {
    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(index, row);
  }
  await ui.invoke(S02, 'actElementSave');
  await ui.invoke(S02, 'actElementValidate');
  await ui.invoke(S02, 'actElementPublish', { releaseVersionNo: 'v1.0' });
  return modelCode;
}

describe('Client 控制器 ↔ 真实 Host 服务全链路', () => {
  it('S01 新建 → S02 维护元素/校验/发布，Host 聚合与语义条目同步落地', async () => {
    const { store, ui } = await fixture();
    const modelCode = await publishThroughUi(ui);

    expect(ui.modelList.state().rows.map((row) => row.modelCode)).toEqual([modelCode]);
    expect(ui.elementEdit.state().rows).toHaveLength(8);
    expect(ui.elementEdit.state().dirty).toBe(false);

    const model = store.models.list()[0];
    expect(model?.currentStatus).toBe('已发布');
    expect(model?.currentVersionNo).toBe('v1.0');
    expect(model?.latestValidationResult).toBe('通过');
    expect(store.releases.list()).toHaveLength(1);
    expect(store.entries.list().filter((entry) => entry.entryStatus === '有效')).toHaveLength(8);
    expect(store.validations.list()).toHaveLength(1);
  });

  it('S02 保存/校验/发布的中文提示取自真实 Host 结果', async () => {
    const { ui } = await fixture();
    await ui.invoke(S01, 'actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '供应链本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    expect((await ui.invoke(S01, 'actOntoModelSave')).message).toBe('本体模型已保存：供应链本体');
    const modelCode = (ui.modelList.state().rows[0] as OntologyModelView).modelCode;

    await ui.elementEdit.load(modelCode);
    for (const [index, row] of ELEMENTS.entries()) {
      ui.elementEdit.addRow();
      ui.elementEdit.updateRow(index, row);
    }
    expect((await ui.invoke(S02, 'actElementSave')).message).toBe('本体元素定义已保存，共 8 个元素');
    expect((await ui.invoke(S02, 'actElementValidate')).message).toBe('校验通过（6/6 项通过）');
    expect((await ui.invoke(S02, 'actElementPublish', { releaseVersionNo: 'v1.0' })).message).toBe('已发布版本 v1.0，登记语义条目 8 条');
  });

  it('S03 发布/下线/归档联动语义条目失效，提示含真实计数', async () => {
    const { store, ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    const firstRelease = store.releases.list()[0];

    await ui.releaseList.filterByModel(modelCode);
    expect(ui.releaseList.state().total).toBe(1);
    await ui.invoke(S03, 'actReleaseNew');
    ui.releaseList.setDialogValue('modelCode', modelCode);
    ui.releaseList.setDialogValue('releaseVersionNo', 'v1.1');
    const confirmed = await ui.invoke(S03, 'actReleaseConfirm');
    expect(confirmed.message).toBe('已发布版本 v1.1（供应链本体），登记语义条目 8 条');
    const secondRelease = (confirmed.data as PublishModelView).release;

    ui.releaseList.select(firstRelease?.releaseCode);
    const offline = await ui.invoke(S03, 'actReleaseOffline');
    expect(offline.ok).toBe(true);
    expect(offline.message).toContain('当前状态 已停用，失效语义条目 8 条');
    expect(store.entries.list().filter((entry) => entry.releaseCode === firstRelease?.releaseCode).every((entry) => entry.entryStatus === '失效')).toBe(true);

    ui.releaseList.select(secondRelease.releaseCode);
    const archived = await ui.invoke(S03, 'actReleaseArchive');
    expect(archived.message).toContain('当前状态 已归档，失效语义条目 8 条');
    expect(store.entries.list().every((entry) => entry.entryStatus === '失效')).toBe(true);
  });
});

describe('Host DomainError 中文原文透传到界面（yaml violationMessage）', () => {
  it('REF-01 模型名称长度', async () => {
    const { ui } = await fixture();
    await ui.invoke(S01, 'actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', 'x');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    const result = await ui.invoke(S01, 'actOntoModelSave');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.REF_01);
    expect(result.message).toBe('模型名称长度必须为 2～50 个字符');
  });

  it('R-06 未校验通过禁止发布', async () => {
    const { ui } = await fixture();
    await ui.invoke(S01, 'actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '供应链本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    await ui.invoke(S01, 'actOntoModelSave');
    const result = await ui.invoke(S01, 'actOntoModelPublish', { releaseVersionNo: 'v1.0' });
    expect(result.code).toBe(ERROR_CODES.R06);
    expect(result.message).toBe(R06_MESSAGE);
  });

  it('INV-16 链接端点不存在时保存被拒绝且从表保持待保存状态', async () => {
    const { store, ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    await ui.elementEdit.load(modelCode);
    ui.elementEdit.addRow();
    ui.elementEdit.updateRow(8, {
      elementType: '链接类型',
      elementKey: 'brokenLink',
      elementName: '非法链接',
      parentDefKey: '',
      relatedDefKey: 'NoSuchObject->Material',
      definitionContent: '端点不存在',
      enabledStatus: '启用',
    });
    const result = await ui.invoke(S02, 'actElementSave');
    expect(result.code).toBe(ERROR_CODES.INV_16);
    expect(result.message).toBe('链接类型的源/目标对象类型标识必须存在于同一模型的对象类型定义中');
    expect(ui.elementEdit.state().rows).toHaveLength(9);
    expect(store.models.list()[0]?.elementDefinitions.filter((element) => element.flag === 0)).toHaveLength(8);
  });

  it('INV-04 同一模型下发布版本号重复', async () => {
    const { ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    await ui.releaseList.filterByModel(modelCode);
    await ui.invoke(S03, 'actReleaseNew');
    ui.releaseList.setDialogValue('modelCode', modelCode);
    ui.releaseList.setDialogValue('releaseVersionNo', 'v1.0');
    const result = await ui.invoke(S03, 'actReleaseConfirm');
    expect(result.code).toBe(ERROR_CODES.INV_04);
    expect(result.message).toBe('同一本体模型下发布版本号不可重复');
  });

  it('非法状态迁移：已归档版本不可再下线', async () => {
    const { store, ui } = await fixture();
    await publishThroughUi(ui);
    const release = store.releases.list()[0];
    ui.releaseList.select(release?.releaseCode);
    await ui.invoke(S03, 'actReleaseArchive');
    const result = await ui.invoke(S03, 'actReleaseOffline');
    expect(result.code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
    expect(result.message).toBe('本体发布版本不允许从「已归档」迁移到「已停用」');
  });

  it('已发布模型不允许导入覆盖，NOT_FOUND 与前置提示同样原样透传', async () => {
    const { ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    await ui.elementEdit.load(modelCode);
    const imported = await ui.invoke(S02, 'actElementImport', { yamlText: 'model:\n  modelName: "供应链本体"\n  businessDomain: "供应链"\nelementDefinitions: []' });
    expect(imported.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(imported.message).toBe('仅草稿状态的本体模型允许导入本体定义');

    ui.modelList.select('MDL_不存在');
    const missing = await ui.invoke(S01, 'actOntoModelEdit');
    expect(missing.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(missing.message).toBe('本体模型不存在或已删除');

    ui.modelList.select(undefined);
    const unselected = await ui.invoke(S01, 'actOntoModelValidate');
    expect(unselected.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(unselected.message).toBe('请先在列表中选择一行本体模型');
  });

  it('权限拒绝：界面门禁与 Host 守卫同文案，Host 侧独立拒绝', async () => {
    const { api, ui } = await fixture(['PERM-FUNC-01', 'PERM-FUNC-03']);
    const modelCode = (ui.modelList.state().rows[0] as OntologyModelView | undefined)?.modelCode;
    expect(modelCode).toBeUndefined();

    const denied = await ui.invoke(S01, 'actOntoModelValidate');
    expect(denied.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(denied.message).toBe('缺少执行「校验本体模型一致性」所需的权限');
    expect(() => api.validateModel({ actorId: 'integration', roles: [], permissions: ['PERM-FUNC-01'] }, { modelCode: 'MDL_任意' })).toThrowError('缺少执行「校验本体模型一致性」所需的权限');
    expect(permissionsOfRoles(['ROLE-01'])).toContain('PERM-FUNC-02');
  });
});

describe('REP-01 需求 §5.2.1 增补口径经界面可用', () => {
  it('OPEN-01 关键词同时匹配名称与编码', async () => {
    const { ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    ui.query.setCondition('modelKeyword', modelCode);
    const byCode = await ui.invoke(S04, 'actOntoQuery');
    expect(byCode.ok).toBe(true);
    expect((byCode.data as AssetQueryView).rows.map((row) => row.modelCode)).toEqual([modelCode]);

    ui.query.setCondition('modelKeyword', '供应链');
    const byName = (await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView;
    expect(byName.total).toBe(1);
    ui.query.setCondition('modelKeyword', '不存在');
    expect(((await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView).total).toBe(0);
  });

  it('OPEN-02 最近发布时间范围排除无发布版本的模型', async () => {
    const { ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    await ui.invoke(S01, 'actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '无发布版本本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    await ui.invoke(S01, 'actOntoModelSave');

    await ui.query.reset();
    expect(((await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView).total).toBe(2);
    ui.query.setCondition('releasedFrom', '2000-01-01T00:00:00.000Z');
    ui.query.setCondition('releasedTo', '2999-12-31T23:59:59.999Z');
    const filtered = (await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView;
    expect(filtered.rows.map((row) => row.modelCode)).toEqual([modelCode]);
    ui.query.setCondition('releasedTo', '2000-01-01T00:00:00.000Z');
    expect(((await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView).total).toBe(0);
  });

  it('OPEN-03 顶部汇总基于过滤后全量且与分页无关', async () => {
    const { ui } = await fixture();
    await publishThroughUi(ui);
    await ui.invoke(S01, 'actOntoModelAdd');
    ui.modelList.setDialogValue('modelName', '草稿本体');
    ui.modelList.setDialogValue('businessDomain', '供应链');
    await ui.invoke(S01, 'actOntoModelSave');
    const draftRow = ui.modelList.state().rows.find((row) => row.modelName === '草稿本体');
    ui.modelList.select(draftRow?.modelCode);
    await ui.invoke(S01, 'actOntoModelValidate');

    await ui.query.reset();
    await ui.query.setPageSize(20);
    const view = (await ui.invoke(S04, 'actOntoQuery')).data as AssetQueryView;
    expect(view.rows).toHaveLength(2);
    expect(view.summary).toEqual({ totalModels: 2, publishedModels: 1, validationFailedModels: 1 });
    expect((await ui.invoke(S04, 'actOntoQuery')).message).toBe('查询完成：共 2 条，第 1/1 页；模型总数 2、已发布模型数 1、最近校验不通过模型数 1');
  });

  it('OPEN-04 CSV/XLSX 导出真实字节，列序与中文表头取自契约', async () => {
    const { ui } = await fixture();
    await publishThroughUi(ui);
    await ui.query.reset();
    ui.query.setExportFormat('CSV');
    const csvResult = await ui.invoke(S04, 'actOntoQueryExport');
    const csv = csvResult.data as AssetExportView;
    expect(csvResult.message).toBe('已导出 1 行（CSV）：ontology-asset-list.csv');
    expect(csv.format).toBe('CSV');
    expect(csv.mimeType).toBe('text/csv;charset=utf-8');
    expect([...csv.content.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = Buffer.from(csv.content).toString('utf8');
    expect(text.slice(1).trimEnd().split('\r\n')[0]).toBe(REP01_RESULT_COLUMNS.map((column) => REP01_COLUMN_LABELS[column]).join(','));
    expect(text).toContain('供应链本体');

    ui.query.setExportFormat('XLSX');
    const xlsx = (await ui.invoke(S04, 'actOntoQueryExport')).data as AssetExportView;
    expect(xlsx.fileName).toBe('ontology-asset-list.xlsx');
    expect(xlsx.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect([...xlsx.content.slice(0, 2)]).toEqual([0x50, 0x4b]);
    expect(xlsx.rowCount).toBe(1);

    const invalid = await ui.invoke(S04, 'actOntoQueryExport', { format: 'PDF' });
    expect(invalid.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(invalid.message).toBe('导出格式只支持 XLSX 或 CSV');
  });
});

describe('渲染产物取自真实 Host 状态', () => {
  it('四屏 HTML 含真实数据、全部行动点与逐字 MU 布局', async () => {
    const { store, ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    await ui.query.reset();
    await ui.invoke(S04, 'actOntoQuery');
    await ui.releaseList.filterByModel(modelCode);

    const permissions = permissionsOfRoles(['ROLE-01']);
    const modelState = ui.modelList.state();
    const elementState = ui.elementEdit.state();
    const releaseState = ui.releaseList.state();
    const queryState = ui.query.state();
    const states: Record<string, ScreenRenderState> = {
      [S01]: {
        permissions,
        rows: modelState.rows.map((row) => Object.fromEntries(Object.entries(row))),
        total: modelState.total,
        page: modelState.page,
        pageSize: modelState.pageSize,
        totalPages: modelState.totalPages,
        selectedKey: modelCode,
      },
      [S02]: {
        permissions,
        rows: elementState.rows.map((row) => Object.fromEntries(Object.entries(row))),
        values: { modelName: elementState.master?.modelName ?? '' },
      },
      [S03]: {
        permissions,
        rows: releaseState.rows.map((row) => Object.fromEntries(Object.entries(row))),
        total: releaseState.total,
        page: releaseState.page,
        pageSize: releaseState.pageSize,
        totalPages: releaseState.totalPages,
      },
      [S04]: {
        permissions,
        rows: queryState.rows.map((row) => Object.fromEntries(Object.entries(row))),
        total: queryState.total,
        page: queryState.page,
        pageSize: queryState.pageSize,
        totalPages: queryState.totalPages,
        summary: queryState.summary,
      },
    };
    const html = renderWorkspaceHtml(ui.screens, states);

    expect(html).toContain('<!DOCTYPE html>');
    for (const screen of ui.screens) {
      expect(html).toContain(`data-screen-id="${screen.screenId}"`);
      expect(html).toContain(escapeHtml(screen.layout));
      for (const action of screen.actions) {
        expect(html).toContain(`data-action-id="${action.actionId}"`);
      }
    }
    expect(html).toContain('供应链本体');
    expect(html).toContain('v1.0');
    expect(html).toContain(modelCode);
    // S03 列按 yaml 逐字建模，不含 releaseCode，故核对真实版本记录的可见列
    const release = store.releases.list()[0];
    expect(release?.releaseVersionNo).toBe('v1.0');
    expect(html).toContain(String(release?.releaseTime));
    expect(html).toContain(String(release?.releaseStatus));
    expect(html).toContain('data-metric-id="totalModels"');
    expect(html).toContain('data-supplement-ref="OPEN-01"');
    expect(html).toContain('data-supplement-ref="OPEN-04"');
  });
});

/**
 * 真实面板页夹具：真实 createPanelPage + 真实适配器/控制器；网关由调用方传入，
 * 因此既可接进程内 Host 适配器，也可接延迟包装以观察在途行为。
 */
function mountOntologyPanel(gateway: OntologyClientGatewayPort, ui: OntologyUiController) {
  const panel: PanelSpec = {
    panelId: 'ontology',
    order: ONTOLOGY_PANEL_ORDER,
    namespace: ONTOLOGY_REMOTE_NAMESPACE,
    localeNamespace: 'ontology.ui',
    dictionaries: panelDictionaries('本体建模', 'Ontology'),
    labelKey: 'panel.label',
    accessEndpoint: 'ontology/listModels',
    hashPrefix: '/ontology',
    menu: ONTOLOGY_MENU,
    screens: ONTOLOGY_SCREENS,
    adapters: createOntologyScreenAdapters(gateway, ui),
    actionIdOfElement,
    isLocalElement,
    contextKeys: ONTOLOGY_CONTEXT_KEYS,
    contextOf: ontologyContextOf,
    actionDialogs: ONTOLOGY_ACTION_DIALOGS,
    actionInputs: ontologyActionInputs,
    icon: {},
  };
  const panelStore = createPanelStore(panel);
  const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
  runtime.ctx.locale.register(panel.localeNamespace, panel.dictionaries);
  const written: string[] = [];
  const hashHost = {
    location: { hash: '' },
    history: {
      replaceState(_data: unknown, _unused: string, url?: string | null) {
        written.push(String(url));
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { react, mount } = createTestReact();
  const renderer = mount(createPanelPage({
    react,
    kit: fakeComponentKit,
    contribution: {},
    panel,
    ctx: runtime.ctx,
    store: panelStore,
    hashHost,
  }));
  const click = (predicate: (node: RecordedNode) => boolean): void => {
    const node = collectNodes(renderer.tree(), predicate)[0];
    if (node === undefined) throw new Error('未找到要点击的节点');
    (node.props['onClick'] as () => void)();
  };
  return { panelStore, renderer, written, click };
}

/**
 * 面板页端到端：真实 createPanelPage + 真实适配器/控制器 + 真实 Host OntologyApi。
 * 发布入参没有可写 MU 元素，只能走面板层弹窗，故本用例同时覆盖弹窗的缺必填与 Host 拒绝两条保留路径。
 * 证明力边界：源码级端到端（vitest 别名指向 src），不是 dist 产物或真机平台验收证据。
 */
describe('真实面板页 ↔ 面板层弹窗 ↔ 真实 Host 端到端', () => {
  it('S01 选中行带入 S02：缺必填就地提示、Host 拒绝保留已填值，补齐后发布并在 S03 回读', async () => {
    const { store, gateway, ui } = await fixture();
    const modelCode = await publishThroughUi(ui);
    const { panelStore, renderer, written, click } = mountOntologyPanel(gateway, ui);
    const dialogs = () => collectNodes(renderer.tree(), (node) => node.props['data-action-dialog-for'] === 'actElementPublish');
    const dialogErrors = () => collectNodes(renderer.tree(), (node) => node.props['data-action-dialog-error'] === 'true');
    const versionInput = () => collectNodes(renderer.tree(), (node) => node.type === 'Input' && node.props['data-binding'] === 'releaseVersionNo')[0];
    const fillVersion = (value: string): void => {
      const input = versionInput();
      if (input === undefined) throw new Error('未找到发布版本号输入控件');
      (input.props['onChange'] as (event: { target: { value: string } }) => void)({ target: { value } });
    };
    const submit = (): void => { click((node) => node.props['data-action-dialog-submit'] === 'true'); };
    const resultText = (result: string): string =>
      nodeText(collectNodes(renderer.tree(), (node) => node.props['data-result'] === result)[0]);

    await renderer.settle();
    const row = collectNodes(renderer.tree(), (node) => node.type === 'tr' && node.props['data-row-index'] === 0)[0];
    expect(nodeText(row)).toContain(modelCode);
    (row?.props['onClick'] as () => void)();
    expect(panelStore.context()).toEqual({ modelCode });

    click((node) => node.props['data-screen-ref'] === S02);
    await renderer.settle();
    expect(collectNodes(renderer.tree(), (node) => node.props['data-screen-id'] === S02)).toHaveLength(1);
    expect(collectNodes(renderer.tree(), (node) => node.props['data-guidance'] !== undefined)).toHaveLength(0);
    expect(written.at(-1)).toBe(`#/ontology/${S02}?modelCode=${modelCode}`);

    click((node) => node.type === 'Button' && node.props['data-element-id'] === 'btnPublish');
    expect(dialogs()).toHaveLength(1);

    // 缺必填：不提交、不关弹窗，提示逐字取自必填入参映射
    submit();
    await renderer.settle();
    expect(dialogErrors()[0]?.props['message']).toBe('发布版本号不能为空');
    expect(dialogs()).toHaveLength(1);
    expect(store.releases.list()).toHaveLength(1);

    // Host 拒绝（INV-04 版本号重复）：弹窗与已填值保留，错误走既有结果通道
    fillVersion('v1.0');
    expect(dialogErrors()).toHaveLength(0);
    submit();
    await renderer.settle();
    expect(dialogs()).toHaveLength(1);
    expect(versionInput()?.props['value']).toBe('v1.0');
    expect(resultText('failed')).toBe('同一本体模型下发布版本号不可重复');
    expect(store.releases.list()).toHaveLength(1);

    // 补齐合法版本号：真实 Host 落库并登记语义条目，弹窗才关闭
    fillVersion('v2.0');
    submit();
    await renderer.settle();
    expect(dialogs()).toHaveLength(0);
    expect(resultText('ok')).toBe('已发布版本 v2.0，登记语义条目 8 条');
    expect(store.models.list()[0]?.currentVersionNo).toBe('v2.0');
    const releases = store.releases.list();
    expect(releases.map((release) => release.releaseVersionNo).sort()).toEqual(['v1.0', 'v2.0']);
    const second = releases.find((release) => release.releaseVersionNo === 'v2.0');
    expect(store.entries.list().filter((entry) => entry.releaseCode === second?.releaseCode && entry.entryStatus === '有效')).toHaveLength(8);

    click((node) => node.props['data-screen-ref'] === S03);
    await renderer.settle();
    const releaseRows = collectNodes(renderer.tree(), (node) => node.type === 'tr' && node.props['data-row-index'] !== undefined);
    expect(releaseRows).toHaveLength(2);
    expect(releaseRows.map((node) => nodeText(node)).join('|')).toContain('v2.0');
    renderer.unmount();
  });
});

/**
 * CR-11 数据层幂等：把网关 importYaml 挂成未决，在途连点提交后断言 Host 只新建一个模型。
 * 导入弹窗只收 yamlText，modelCode 缺省 ⇒ Host 走 createModel 新建草稿，正是评审指出的重复建模路径。
 * 注意 Host assertModelNameUnique 会拒掉同名第二次导入，故「模型数不增」单独看是空断言；
 * 这里同时钉住 Host 导入事务次数与结果通道原文——无守卫时第二次事务会失败并把成功提示覆盖成违约提示。
 * 同为源码级端到端（别名指向 src），非 dist/真机平台验收证据。
 */
describe('面板层弹窗在途重复提交的数据层幂等（CR-11）', () => {
  const importYamlOf = (modelName: string): string =>
    `model:\n  modelName: "${modelName}"\n  businessDomain: "供应链"\nelementDefinitions: []`;

  it('S01 导入在途连点提交只发起一次 Host 导入、只新建一个模型，收敛后再导入才追加', async () => {
    const store = createMemoryStore();
    const real = createOntologyClientGateway(new OntologyApi(store), ACTOR);
    let importCalls = 0;
    let release: (() => void) | undefined;
    const gateway: OntologyClientGatewayPort = {
      ...real,
      importYaml: (input) => {
        importCalls += 1;
        return new Promise<ImportYamlView>((resolve) => {
          release = () => { resolve(real.importYaml(input)); };
        });
      },
    };
    const ui = await createOntologyUiController(gateway);
    const { renderer, click } = mountOntologyPanel(gateway, ui);
    const submitButton = (node: RecordedNode) => node.props['data-action-dialog-submit'] === 'true';
    const dialogs = () => collectNodes(renderer.tree(), (node) => node.props['data-action-dialog-for'] === 'actOntoModelImport');
    const openImport = async (modelName: string): Promise<void> => {
      click((node) => node.type === 'Button' && node.props['data-element-id'] === 'btnImport');
      await renderer.settle();
      const upload = collectNodes(renderer.tree(), (node) => node.props['data-upload-for'] === 'actOntoModelImport:yamlText')[0];
      if (upload === undefined) throw new Error('未找到导入上传控件');
      (upload.props['onChange'] as (event: { target: { files: { text(): Promise<string> }[] } }) => void)({
        target: { files: [{ text: async () => importYamlOf(modelName) }] },
      });
      await renderer.settle();
    };
    const settleImport = async (): Promise<void> => {
      if (release === undefined) throw new Error('导入尚未发起，无可收敛的在途调用');
      release();
      await renderer.settle();
    };

    await renderer.settle();
    expect(store.models.list()).toHaveLength(0);
    await openImport('供应链本体');
    expect(dialogs()).toHaveLength(1);

    // 同一 tick 连点两次：守卫同步生效，Host 只收到一次导入事务
    const submit = collectNodes(renderer.tree(), submitButton)[0]?.props['onClick'] as () => void;
    submit();
    submit();
    expect(importCalls).toBe(1);
    await renderer.settle();
    expect(collectNodes(renderer.tree(), submitButton)[0]?.props['disabled']).toBe(true);
    click(submitButton);
    await renderer.settle();
    expect(importCalls).toBe(1);
    expect(store.models.list()).toHaveLength(0);

    await settleImport();
    expect(importCalls).toBe(1);
    expect(store.models.list()).toHaveLength(1);
    expect(store.models.list()[0]?.modelName).toBe('供应链本体');
    expect(dialogs()).toHaveLength(0);
    expect(nodeText(collectNodes(renderer.tree(), (node) => node.props['data-result'] === 'ok')[0])).toBe('已导入本体定义（新建草稿），元素 0 个');
    expect(collectNodes(renderer.tree(), (node) => node.props['data-result'] === 'failed')).toHaveLength(0);

    // 收敛后守卫复位：再导入一次才真的追加第二个模型
    await openImport('供应链本体二');
    click(submitButton);
    await renderer.settle();
    expect(importCalls).toBe(2);
    await settleImport();
    expect(store.models.list()).toHaveLength(2);
    renderer.unmount();
  });
});
