import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  ERROR_CODES,
  EventOnlyKnowledgeBaseBindingPort,
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  KNOWLEDGE_BASE_VOIDED,
  KB_VOID_CASCADE_SKIP_REASON,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  assessProvenance,
  buildTracePath,
  type AgentAppBindingQueryPort,
  type DocExportView,
  type DocType,
  type DocQueryView,
  type GraphExportView,
  type GraphQueryView,
  type KnowledgeBaseBindingView,
  type KnowledgeBaseView,
  type KnowledgeDataSourceView,
  type ParseDocumentView,
  type SyncDataSourceView,
  type ToggleKnowledgeBaseView,
  type UploadDocumentView,
  type VoidDocumentResultView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  GRAPH_STORE_NOT_CONFIGURED_REASON,
  GRAPH_STORE_UNAVAILABLE_REASON,
  KnowledgeApi,
  LocalCredentialCipher,
  LocalDataSourceProvider,
  LocalGraphStoreProvider,
  LocalIndexStore,
  LocalParseProvider,
  LocalRetrievalProvider,
  LocalRuleExtractionProvider,
  LocalVectorIndexProvider,
  UnavailableGraphRetrievalProvider,
  createKnowledgeClientGateway,
  createMemoryKnowledgeStore,
  linkProvenanceView,
  objectProvenanceView,
  type ActorContext,
} from '@ontology-harness/knowledge-base';
import {
  OntologyApi,
  OntologyModelQueryAdapter,
  PublishedReleaseExtractionSchemaAdapter,
  createMemoryStore,
  type ElementInput,
} from '@ontology-harness/ontology-modeling';
import {
  createKnowledgeUiController,
  renderWorkspaceHtml,
  type KnowledgeUiController,
  type ScreenRenderState,
  type UiActionResult,
} from '@ontology-harness/ui-knowledge';

export interface KbDemoStep {
  name: string;
  screenId: string;
  actionId: string;
  ok: boolean;
  passed: boolean;
  message: string;
  code?: string;
}

export interface KbDemoReport {
  steps: KbDemoStep[];
  passedCount: number;
  failedCount: number;
  exitCode: number;
  coveredActionIds: string[];
  htmlPath: string;
  /** ABox 全链路组合（装配 D1 抽取端口与图存储）的六屏离线 HTML */
  aboxHtmlPath: string;
  logPath: string;
  reportPath: string;
  exportPaths: string[];
}

type Expectation = { ok: true } | { ok: false; code: string; message?: string };

type StepRecorder = (
  name: string,
  screenId: string,
  result: UiActionResult,
  expect: Expectation,
) => void;

const S05 = 'frmKbList';
const S06 = 'frmKbDataSourceList';
const S07 = 'frmKbDocumentList';
const S08 = 'frmKbDocQuery';
const S09 = 'frmKbSearchTest';
const S10 = 'frmOntologyGraphQuery';

const KB_NAME = '供应商知识库';
/** 两段正文，配合 chunkSize=20 恰好切出 2 个分块，便于演示 S09 本地分页 */
const SUPPLIER_TEXT = '供应商准入要求包含资质证明与质量承诺。\n\n供应商年度评审需复核质量承诺履行情况。';
const QUALITY_TEXT = '质量承诺补充说明需每年提交复核材料。';
/** 演示占位串，不是真实凭据；仅用于核对脱敏与「不改配置则保留原密文」 */
const PLACEHOLDER_TOKEN = 'demo-placeholder-not-a-real-credential';
const ACCESS_CONFIG = JSON.stringify({
  bucket: 'kb-demo',
  token: PLACEHOLDER_TOKEN,
  documents: [
    {
      docName: '供应商准入制度',
      docType: 'MARKDOWN',
      fileSource: 'oss://kb-demo/supplier-access.md',
      fileSizeKb: 12,
      content: SUPPLIER_TEXT,
    },
  ],
});

/** R-05/R-01 在 yaml 未配 violationMessage，提示按 m3 description 生成，此处逐字核对 Host 出口 */
const R05_SKIP_MESSAGE =
  '知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引';
const R01_BLOCK_MESSAGE = '请先解除应用能力绑定或重新发布应用后再作废知识库';
const GRAPH_EXPORT_BASE_NAME = 'REP-06-本体对象实例与链接实例';

/** ABox 组合的分块上限：标注行必须整行落在同一分块，否则按行解析会读到被硬切碎的标注 */
const ABOX_CHUNK_SIZE = 200;
const ONTOLOGY_MODEL_NAME = '供应链本体';
/** 覆盖六类元素且满足 D1 全部校验项的最小本体；演示自带定义，不复用 D1 测试夹具 */
const ONTOLOGY_ELEMENTS: ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];
const PRE_RELEASE_TEXT = '本体抽取前置校验样本，发布前不产生对象实例。';
/** 三行标注同属一个段落（134 字 < 200），链接端点必须与对象在同一次抽取中生成 */
const ABOX_DOC_TEXT = [
  '[对象] Supplier | ACME 供应商 | supplierName=ACME 供应商',
  '[对象] Material | 螺栓 | materialCode=M8',
  '[链接] supplies | Supplier:ACME 供应商 -> Material:螺栓',
].join('\n');
/** 图存储故障期间入库：正文含「螺栓」词元，供恢复后核对一跳扩展只增不减 */
const OUTAGE_DOC_TEXT = [
  '[对象] Supplier | 宏远供应商 | supplierName=宏远供应商',
  '宏远供应商供应螺栓类物料，资质等级=B级。',
].join('\n');

/** D4 未落地：R-01 判定所需的应用能力绑定由演示桩提供，可切换有效/清空以核对作废边界 */
class DemoBindingQueryPort implements AgentAppBindingQueryPort {
  private bindings: readonly KnowledgeBaseBindingView[] = [];

  set(bindings: readonly KnowledgeBaseBindingView[]): void {
    this.bindings = [...bindings];
  }

  listKnowledgeBaseBindings(kbCode: string): KnowledgeBaseBindingView[] {
    return this.bindings.filter((binding) => binding.bindingTargetKey === kbCode);
  }
}

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/** 六屏渲染状态一律取自 Client 控制器当前态，避免离线 HTML 与真实 Host 状态脱节 */
function workspaceStates(
  ui: KnowledgeUiController,
  permissions: readonly string[],
  messages: Readonly<Record<string, string>>,
): Record<string, ScreenRenderState> {
  const kbState = ui.kbList.state();
  const dsState = ui.dataSourceList.state();
  const docState = ui.documentList.state();
  const queryState = ui.docQuery.state();
  const searchState = ui.searchTest.state();
  const graph = ui.ontologyGraphQuery.state();
  return {
    [S05]: {
      permissions,
      rows: rowRecords(kbState.rows),
      total: kbState.total,
      page: kbState.page,
      pageSize: kbState.pageSize,
      totalPages: kbState.totalPages,
      selectedKey: kbState.selectedKbCode,
      dialogOpen: kbState.dialog !== undefined,
      values: { ...(kbState.dialog?.values ?? {}), voidConfirmMessage: kbState.voidConfirmMessage ?? '' },
      message: messages[S05],
    },
    [S06]: {
      permissions,
      rows: rowRecords(dsState.rows),
      total: dsState.total,
      page: dsState.page,
      pageSize: dsState.pageSize,
      totalPages: dsState.totalPages,
      selectedKey: dsState.selectedDataSourceCode,
      dialogOpen: dsState.dialog !== undefined,
      values: dsState.dialog?.values ?? {},
      message: messages[S06],
    },
    [S07]: {
      permissions,
      rows: rowRecords(docState.rows),
      total: docState.total,
      page: docState.page,
      pageSize: docState.pageSize,
      totalPages: docState.totalPages,
      selectedKey: docState.selectedDocCode,
      dialogOpen: docState.dialog !== undefined,
      values: { ...(docState.dialog?.values ?? {}), voidConfirmMessage: docState.voidConfirmMessage ?? '' },
      message: messages[S07],
    },
    [S08]: {
      permissions,
      rows: rowRecords(queryState.rows),
      total: queryState.total,
      page: queryState.page,
      pageSize: queryState.pageSize,
      totalPages: queryState.totalPages,
      summary: { ...queryState.summary },
      values: { ...queryState.conditions, format: queryState.exportFormat },
      message: messages[S08],
    },
    [S09]: {
      permissions,
      rows: rowRecords(searchState.rows),
      total: searchState.total,
      page: searchState.page,
      pageSize: searchState.pageSize,
      totalPages: searchState.totalPages,
      values: {
        kbCode: searchState.kbCode ?? '',
        keyword: searchState.keyword ?? '',
        graphEnhanced: String(searchState.graphEnhanced),
      },
      message: messages[S09],
    },
    [S10]: {
      permissions,
      rows: rowRecords(graph.rows),
      total: graph.total,
      page: graph.page,
      pageSize: graph.pageSize,
      totalPages: graph.totalPages,
      summary: { ...graph.summary },
      values: { ...graph.conditions, format: graph.exportFormat },
      message: messages[S10],
    },
  };
}

type LocalRecorder = (
  name: string,
  screenId: string,
  elementId: string,
  passed: boolean,
  detail: string,
) => void;

/** 文档类型查表：检索 provider 与图存储共用同一口径（S-04 提取 A/B 重复装配段） */
function docTypeLookup(store: ReturnType<typeof createMemoryKnowledgeStore>) {
  return (docCode: string): DocType | undefined =>
    store.documents.list().find((doc) => doc.docCode === docCode)?.docType;
}

/** A/B 两套组合共用的基础 provider 装配；差异项（图存储/抽取链/事件）由调用方追加 */
function baseProviders(
  store: ReturnType<typeof createMemoryKnowledgeStore>,
  indexStore: LocalIndexStore,
  chunkSize: number,
) {
  const docType = docTypeLookup(store);
  return {
    cipher: new LocalCredentialCipher(),
    parseProvider: new LocalParseProvider(),
    indexProvider: new LocalVectorIndexProvider(indexStore),
    dataSourceProvider: new LocalDataSourceProvider(),
    retrievalProvider: new LocalRetrievalProvider(indexStore, docType),
    chunkOptions: { chunkSize },
  };
}

/** Client 三件套装配：网关 → 控制器 → 台账执行器（A/B 同口径，组合根各自独立 store） */
async function composeClient(api: KnowledgeApi, actor: ActorContext, record: StepRecorder) {
  const gateway = createKnowledgeClientGateway(api, actor);
  const ui = await createKnowledgeUiController(gateway);
  return { gateway, ui, act: makeAct(ui, record) };
}

/**
 * 作废行动点执行器（S-06）：V9 FUNC-10 步骤3 / FUNC-29 步骤2 要求「确认作废」。
 * 首次触发只登记确认态、不进 Host，二次触发才提交；确认步以界面元素入台账，
 * 故行动点覆盖集与作废步骤断言仍只统计真实提交。
 */
function makeVoidAct(
  ui: KnowledgeUiController,
  act: ReturnType<typeof makeAct>,
  local: LocalRecorder,
) {
  return async (
    name: string,
    screenId: string,
    actionId: string,
    expect: Expectation = { ok: true },
  ): Promise<UiActionResult> => {
    // 重选当前行撤销残留确认态（上一轮提交被守卫拒绝时会保留），保证每次提交都经过一次显式确认
    if (screenId === S05) ui.kbList.select(ui.kbList.state().selectedKbCode);
    else ui.documentList.select(ui.documentList.state().selectedDocCode);
    const pending = await ui.invoke(screenId, actionId);
    const message =
      screenId === S05 ? ui.kbList.state().voidConfirmMessage : ui.documentList.state().voidConfirmMessage;
    local(
      `${name} · 未确认不提交`,
      screenId,
      screenId === S05 ? 'txtaKbVoidConfirm' : 'txtaDocVoidConfirm',
      pending.ok && pending.data === undefined && message !== undefined,
      message ?? pending.message,
    );
    return await act(name, screenId, actionId, {}, expect);
  };
}

/** 行动点执行器：Client 控制器出口即记录，成功/失败都进同一份步骤台账 */
function makeAct(ui: KnowledgeUiController, record: StepRecorder) {
  return async (
    name: string,
    screenId: string,
    actionId: string,
    form: Readonly<Record<string, unknown>> = {},
    expect: Expectation = { ok: true },
  ): Promise<UiActionResult> => {
    const result = await ui.invoke(screenId, actionId, form);
    record(name, screenId, result, expect);
    return result;
  };
}

/**
 * 知识库域端到端演示：Client 控制器经 in-process 网关驱动**真实 Host 服务**，
 * 逐个执行 MU S05~S10 的 19 个行动点，输出离线 HTML、逐步日志、JSON 报告与导出文件。
 *
 * 两套插件配置各跑一条链路（组合根隔离，各自独立 store）：
 * - 纯解析索引组合（chunkSize=20，未装配抽取链）：弹窗、脱敏回填、数据源同步、异步解析成功/失败、
 *   REP-02 查询与导出、普通 RAG 与图谱增强降级、权限拒绝、FUNC-29/FUNC-10 作废、空结果 S10。
 * - ABox 全链路组合（chunkSize=200，装配 D1 发布版本抽取端口与本地图存储）：
 *   R-05 发布前降级 → D1 发布 → B-09/B-10 抽取建链 → 图存储故障降级 → 图谱增强检索 →
 *   Q-06/REP-06 查询与双表导出 → FUNC-29（B-12/B-11，INV-18 隔离）→ FUNC-10（R-01 边界 + LJ-11）。
 * 真实 DSH Client→Host 传输未验证，本演示只覆盖同进程接线。
 */
export async function runKbDemo(outDir: string): Promise<KbDemoReport> {
  mkdirSync(outDir, { recursive: true });

  const steps: KbDemoStep[] = [];
  const lines: string[] = [];
  const covered = new Set<string>();

  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };

  const push = (step: KbDemoStep): void => {
    steps.push(step);
    log(`${step.passed ? 'PASS' : 'FAIL'} ${step.name} :: ${step.message}`);
  };

  /** 每套组合各留一份屏幕提示快照；步骤台账与行动点覆盖集两套共用 */
  const createLedger = () => {
    const lastMessage: Record<string, string> = {};
    const record: StepRecorder = (name, screenId, result, expect) => {
      const passed = expect.ok
        ? result.ok
        : !result.ok &&
          result.code === expect.code &&
          (expect.message === undefined || result.message === expect.message);
      covered.add(result.actionId);
      lastMessage[screenId] = result.message;
      push({
        name,
        screenId,
        actionId: result.actionId,
        ok: result.ok,
        passed,
        message: result.message,
        code: result.code,
      });
    };
    const local = (name: string, screenId: string, elementId: string, passed: boolean, detail: string): void => {
      push({ name, screenId, actionId: elementId, ok: passed, passed, message: detail });
    };
    return { lastMessage, record, local };
  };

  const { lastMessage, record, local } = createLedger();

  // ---- 组合 A：纯解析索引配置（未装配抽取链；chunkSize=20 切出 2 块便于演示 S09 本地分页）----
  const store = createMemoryKnowledgeStore();
  const events = new InMemoryKnowledgeEventSink();
  const indexStore = new LocalIndexStore();
  const actor: ActorContext = { actorId: 'kb-demo', roles: ['ROLE-02', 'ROLE-AUTO-02'] };
  const api = new KnowledgeApi(store, {
    ...baseProviders(store, indexStore, 20),
    graphProvider: new UnavailableGraphRetrievalProvider(),
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(events),
  });
  const { gateway, ui, act } = await composeClient(api, actor, record);
  const voidAct = makeVoidAct(ui, act, local);

  // ---- S05 知识库维护（5 个行动点）----
  await act('S05 打开新增对话框', S05, 'actKbAdd');
  local('S05 本体启用默认停用', S05, 'cboOntologyEnabled', ui.kbList.state().dialog?.values.ontologyEnabled === '停用', `ontologyEnabled=${ui.kbList.state().dialog?.values.ontologyEnabled ?? 'null'}`);
  ui.kbList.setDialogValue('kbName', KB_NAME);
  ui.kbList.setDialogValue('kbDescription', '知识库域端到端演示');
  const createdKb = (await act('S05 保存新建知识库', S05, 'actKbSave')).data as KnowledgeBaseView;
  const kbCode = createdKb.kbCode;
  local('S05 新建后置草稿且自动选中', S05, 'grdList', createdKb.kbStatus === '草稿' && ui.kbList.state().selectedKbCode === kbCode, `kbStatus=${createdKb.kbStatus} selected=${ui.kbList.state().selectedKbCode ?? 'null'}`);

  await act('S05 打开编辑对话框', S05, 'actKbEdit');
  ui.kbList.setDialogValue('kbDescription', '知识库域端到端演示（已维护）');
  const updatedKb = (await act('S05 保存编辑知识库', S05, 'actKbSave')).data as KnowledgeBaseView;
  local('S05 维护不改状态与统计字段', S05, 'txtKbCode', updatedKb.kbStatus === '草稿' && updatedKb.documentCount === 0 && updatedKb.kbDescription === '知识库域端到端演示（已维护）', `kbStatus=${updatedKb.kbStatus} documentCount=${updatedKb.documentCount}`);

  await act('S05 再次打开新增对话框（校验用例）', S05, 'actKbAdd');
  ui.kbList.setDialogValue('kbName', 'x');
  await act('S05 REF-04 名称长度下限拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.REF_04, message: '知识库名称长度必须为 2～50 个字符' });
  ui.kbList.setDialogValue('kbName', KB_NAME);
  await act('S05 知识库名称重复拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.DUPLICATE_CODE, message: '知识库名称已存在' });
  ui.kbList.setDialogValue('kbName', '本体启用演示库');
  ui.kbList.setDialogValue('ontologyEnabled', '启用');
  await act('S05 启用本体缺模型编码拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '启用本体时本体模型编码必填' });
  ui.kbList.closeDialog();

  ui.kbList.select(kbCode);
  const enabled = (await act('S05 启用知识库', S05, 'actKbToggle')).data as ToggleKnowledgeBaseView;
  local('S05 启用回填启用时间且无联动', S05, 'grdList', enabled.kbStatus === '已启用' && enabled.enabledAt !== undefined && enabled.invalidatedBindingCount === 0, `kbStatus=${enabled.kbStatus} invalidated=${enabled.invalidatedBindingCount}`);
  await voidAct('S05 已启用知识库不可作废', S05, 'actKbVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅草稿或已停用的知识库可作废' });
  local('S05 作废被拒后状态不变', S05, 'grdList', ui.kbList.state().rows.find((row) => row.kbCode === kbCode)?.kbStatus === '已启用', `kbStatus=${ui.kbList.state().rows.find((row) => row.kbCode === kbCode)?.kbStatus ?? 'null'}`);

  // ---- S06 知识数据源（5 个行动点）----
  await act('S06 打开新增对话框', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  const createdDs = (await act('S06 保存新建数据源', S06, 'actDsSave')).data as KnowledgeDataSourceView;
  const dataSourceCode = createdDs.dataSourceCode;
  local('S06 接入配置脱敏后离开 Host', S06, 'txtaAccessConfig', createdDs.accessConfigMasked.includes('"token":"***"') && !createdDs.accessConfigMasked.includes(PLACEHOLDER_TOKEN), createdDs.accessConfigMasked);

  const cipherBefore = store.dataSources.list().find((item) => item.dataSourceCode === dataSourceCode)?.accessConfigCipher;
  const editedDs = (await act('S06 打开编辑对话框', S06, 'actDsEdit')).data as KnowledgeDataSourceView;
  local('S06 编辑回填脱敏值且未标记改动', S06, 'txtaAccessConfig', ui.dataSourceList.state().dialog?.values.accessConfig === editedDs.accessConfigMasked && ui.dataSourceList.state().dialog?.accessConfigTouched === false, `accessConfigTouched=${ui.dataSourceList.state().dialog?.accessConfigTouched ?? 'null'}`);
  await act('S06 未改接入配置直接保存', S06, 'actDsSave');
  const cipherAfter = store.dataSources.list().find((item) => item.dataSourceCode === dataSourceCode)?.accessConfigCipher;
  local('S06 未改配置保留原密文', S06, 'txtaAccessConfig', cipherBefore !== undefined && cipherBefore === cipherAfter, `unchanged=${cipherBefore === cipherAfter}`);

  await act('S06 打开新增对话框（重名用例）', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  await act('S06 INV-20 同库数据源重名拒绝', S06, 'actDsSave', {}, { ok: false, code: ERROR_CODES.INV_20, message: '同一知识库下数据源名称不可重复' });
  ui.dataSourceList.closeDialog();

  ui.dataSourceList.select(dataSourceCode);
  await act('S06 停用数据源', S06, 'actDsToggle');
  await act('S06 未启用数据源禁止同步', S06, 'actDsSync', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '数据源未启用，不能触发同步' });
  await act('S06 重新启用数据源', S06, 'actDsToggle');
  const synced = (await act('S06 触发数据源同步（B-13 入库）', S06, 'actDsSync')).data as SyncDataSourceView;
  const syncedDocCode = synced.ingestedDocuments[0]?.docCode ?? '';
  local('S06 同步入库 1 篇并回填同步时间', S06, 'grdList', synced.ingestedDocuments.length === 1 && synced.documentCount === 1 && synced.dataSource.lastSyncTime !== undefined, `ingested=${synced.ingestedDocuments.length} documentCount=${synced.documentCount}`);

  await act('S06 打开新增对话框（不可同步类型）', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '人工上传通道');
  ui.dataSourceList.setDialogValue('accessType', '文件上传');
  ui.dataSourceList.setDialogValue('accessConfig', `bucket=kb-demo;token=${PLACEHOLDER_TOKEN}`);
  const uploadDs = (await act('S06 保存文件上传数据源', S06, 'actDsSave')).data as KnowledgeDataSourceView;
  await act('S06 文件上传类型不支持同步', S06, 'actDsSync', {}, { ok: false, code: ERROR_CODES.ACCESS_TYPE_UNSUPPORTED, message: '仅 API 拉取与对象存储支持触发同步' });
  local('S06 k=v 接入配置按段脱敏', S06, 'txtaAccessConfig', uploadDs.accessConfigMasked === `bucket=kb-demo;token=***`, uploadDs.accessConfigMasked);

  // ---- S07 知识文档（4 个行动点）----
  await ui.documentList.refresh();
  ui.documentList.select(syncedDocCode);
  const parsedSynced = (await act('S07 解析同步入库文档（FUNC-08 + B-07）', S07, 'actDocParse')).data as ParseDocumentView;
  local('S07 解析成功置已索引并切出 2 块', S07, 'grdList', parsedSynced.document.docStatus === '已索引' && parsedSynced.chunkCount === 2 && parsedSynced.indexedDocumentCount === 1 && parsedSynced.parseResult === '已索引', `docStatus=${parsedSynced.document.docStatus} chunkCount=${parsedSynced.chunkCount}`);
  const detail = await ui.documentList.loadDetail();
  local('S07 文档详情含分块与解析任务', S07, 'grdList', detail.chunks.length === 2 && detail.task?.taskStatus === '成功' && detail.document.indexDocId !== undefined, `chunks=${detail.chunks.length} taskStatus=${detail.task?.taskStatus ?? 'null'}`);
  await act('S07 已索引文档不可再触发解析', S07, 'actDocParse', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅待解析或解析失败的文档可触发解析' });

  await act('S07 打开上传/录入对话框', S07, 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', '质量承诺补充说明');
  ui.documentList.setDialogValue('docType', 'MARKDOWN');
  ui.documentList.setDialogValue('fileSource', 'manual://quality-note.md');
  await act('S07 缺文件大小拒绝录入', S07, 'actDocSave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '文件大小不能为空' });
  await act('S07 REF-07 文件大小非正拒绝', S07, 'actDocSave', { fileSizeKb: 0 }, { ok: false, code: ERROR_CODES.REF_07, message: '文件大小必须大于 0' });
  const uploaded = (await act('S07 保存人工录入文档', S07, 'actDocSave', { fileSizeKb: 8, content: QUALITY_TEXT })).data as UploadDocumentView;
  const uploadedDocCode = uploaded.document.docCode;
  local('S07 录入后置待解析且统计加一', S07, 'grdList', uploaded.document.docStatus === '待解析' && uploaded.documentCount === 2, `docStatus=${uploaded.document.docStatus} documentCount=${uploaded.documentCount}`);
  ui.documentList.select(uploadedDocCode);
  const parsedUploaded = (await act('S07 解析人工录入文档', S07, 'actDocParse')).data as ParseDocumentView;
  local('S07 已索引文档数累计为 2', S07, 'grdList', parsedUploaded.document.docStatus === '已索引' && parsedUploaded.indexedDocumentCount === 2, `indexedDocumentCount=${parsedUploaded.indexedDocumentCount}`);

  await act('S07 打开上传对话框（无正文用例）', S07, 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', '远端扫描件');
  ui.documentList.setDialogValue('docType', 'PDF');
  ui.documentList.setDialogValue('fileSource', 'oss://kb-demo/scan.pdf');
  const remoteOnly = (await act('S07 登记仅有远端来源的文档', S07, 'actDocSave', { fileSizeKb: 30 })).data as UploadDocumentView;
  const failedDocCode = remoteOnly.document.docCode;
  ui.documentList.select(failedDocCode);
  const failedParse = (await act('S07 解析无正文文档走失败分支', S07, 'actDocParse')).data as ParseDocumentView;
  local('S07 解析失败置状态并记录原因', S07, 'grdList', failedParse.document.docStatus === '解析失败' && failedParse.task.taskStatus === '失败' && (failedParse.document.parseFailureReason ?? '').includes('未取到文档正文'), `docStatus=${failedParse.document.docStatus} reason=${failedParse.document.parseFailureReason ?? 'null'}`);
  const retried = (await act('S07 解析失败文档可重新解析', S07, 'actDocParse')).data as ParseDocumentView;
  local('S07 重新解析累加尝试次数', S07, 'grdList', retried.task.attemptCount === 2 && retried.document.docStatus === '解析失败', `attemptCount=${retried.task.attemptCount}`);
  // FUNC-29/FUNC-10 的真实作废放在本组合末尾：S08 的「3 篇 / 失败 1 篇」汇总口径依赖此前的文档状态

  // ---- S08 知识库查询（2 个行动点 + 条件/分页/导出格式本地操作）----
  const allDocs = (await act('S08 查询全部文档与索引状态', S08, 'actDocQuery')).data as DocQueryView;
  local('S08 汇总口径与三篇文档一致', S08, 'grdResult', allDocs.total === 3 && allDocs.summary.totalDocs === 3 && allDocs.summary.indexedDocs === 2 && allDocs.summary.failedDocs === 1 && allDocs.summary.parsingDocs === 0 && allDocs.summary.deletingDocs === 0, `total=${allDocs.total} indexed=${allDocs.summary.indexedDocs} failed=${allDocs.summary.failedDocs}`);
  local('S08 分组汇总按知识库聚合', S08, 'grdResult', allDocs.groups.length === 1 && allDocs.groups[0]?.kbCode === kbCode && allDocs.groups[0]?.totalDocs === 3, `groups=${allDocs.groups.length}`);

  ui.docQuery.setCondition('docStatus', ['解析失败']);
  const failedOnly = (await act('S08 按文档状态过滤', S08, 'actDocQuery')).data as DocQueryView;
  local('S08 汇总按过滤后全量重算', S08, 'cboDocStatus', failedOnly.total === 1 && failedOnly.summary.totalDocs === 1 && failedOnly.summary.indexedDocs === 0, `total=${failedOnly.total} summaryTotal=${failedOnly.summary.totalDocs}`);
  ui.docQuery.setCondition('docStatus', undefined);
  ui.docQuery.setCondition('keyword', '制度');
  const byKeyword = (await act('S08 增补关键词条件命中文档名称', S08, 'actDocQuery')).data as DocQueryView;
  local('S08 关键词只命中制度文档', S08, 'txtKeyword', byKeyword.total === 1 && byKeyword.rows[0]?.docCode === syncedDocCode, `total=${byKeyword.total}`);
  ui.docQuery.setCondition('keyword', undefined);
  ui.docQuery.setCondition('fileSizeFrom', 10);
  ui.docQuery.setCondition('fileSizeTo', 20);
  const bySize = (await act('S08 增补文件大小范围过滤', S08, 'actDocQuery')).data as DocQueryView;
  local('S08 文件大小区间为闭区间', S08, 'numFileSizeFrom', bySize.total === 1 && bySize.rows[0]?.fileSizeKb === 12, `total=${bySize.total}`);
  ui.docQuery.setCondition('fileSizeFrom', undefined);
  ui.docQuery.setCondition('fileSizeTo', undefined);
  ui.docQuery.setCondition('indexFrom', '2000-01-01T00:00:00.000Z');
  ui.docQuery.setCondition('indexTo', '2999-12-31T23:59:59.999Z');
  const byIndexTime = (await act('S08 最后索引时间范围过滤', S08, 'actDocQuery')).data as DocQueryView;
  local('S08 未索引文档被时间范围排除', S08, 'dtpIndexFrom', byIndexTime.total === 2 && byIndexTime.rows.every((row) => row.lastIndexTime !== null), `total=${byIndexTime.total}`);
  ui.docQuery.setCondition('indexFrom', undefined);
  ui.docQuery.setCondition('indexTo', undefined);

  await ui.docQuery.setPageSize(2);
  const firstPage = (await act('S08 每页 2 条查询首页', S08, 'actDocQuery')).data as DocQueryView;
  await ui.docQuery.gotoPage(2);
  local('S08 分页翻到第二页', S08, 'grdResult', firstPage.totalPages === 2 && firstPage.rows.length === 2 && ui.docQuery.state().page === 2 && ui.docQuery.state().rows.length === 1, `totalPages=${firstPage.totalPages} page=${ui.docQuery.state().page}`);
  await ui.docQuery.setPageSize(20);
  await ui.docQuery.gotoPage(1);
  local('S08 分页控件回到首页', S08, 'grdResult', ui.docQuery.state().page === 1 && ui.docQuery.state().pageSize === 20, `page=${ui.docQuery.state().page} pageSize=${ui.docQuery.state().pageSize}`);

  let enumRejected = '';
  try {
    ui.docQuery.setCondition('docStatus', ['非法状态']);
  } catch (error) {
    enumRejected = error instanceof Error ? error.message : String(error);
  }
  local('S08 非法枚举条件拒绝', S08, 'cboDocStatus', enumRejected === '文档状态取值不在模型枚举范围内', enumRejected);

  ui.docQuery.setExportFormat('CSV');
  const csv = (await act('S08 导出 REP-02 CSV', S08, 'actDocQueryExport')).data as DocExportView;
  ui.docQuery.setExportFormat('XLSX');
  const xlsx = (await act('S08 导出 REP-02 XLSX', S08, 'actDocQueryExport')).data as DocExportView;
  await act('S08 非法导出格式拒绝', S08, 'actDocQueryExport', { format: 'PDF' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出格式仅支持 XLSX 与 CSV' });
  local('S08 导出行数与查询总数一致', S08, 'cboExportFormat', csv.rowCount === allDocs.total && xlsx.rowCount === allDocs.total && csv.format === 'CSV' && xlsx.format === 'XLSX', `csv=${csv.rowCount} xlsx=${xlsx.rowCount}`);

  // ---- S09 知识检索测试（1 个行动点 + 条件/返回条数/本地分页）----
  ui.searchTest.setKb(kbCode);
  ui.searchTest.setKeyword('供应商');
  const searched = await act('S09 普通 RAG 检索', S09, 'actKbSearch');
  local('S09 命中同步文档的两个分块', S09, 'grdResult', ui.searchTest.state().total === 2 && ui.searchTest.state().retrievalMode === '普通 RAG' && ui.searchTest.state().degraded === false && ui.searchTest.state().hits.every((hit) => hit.docCode === syncedDocCode), `total=${ui.searchTest.state().total} mode=${ui.searchTest.state().retrievalMode ?? 'null'}`);
  local('S09 检索提示给出命中条数', S09, 'txtKeyword', searched.message === '检索完成：供应商，命中 2 条（普通 RAG）', searched.message);

  ui.searchTest.setGraphEnhanced(true);
  await act('S09 图谱增强不可用降级普通 RAG', S09, 'actKbSearch');
  local('S09 降级原因逐字取自扩展点', S09, 'chkGraphEnhanced', ui.searchTest.state().degraded === true && ui.searchTest.state().degradeReason === GRAPH_ENHANCEMENT_PENDING_REASON && ui.searchTest.state().retrievalMode === '普通 RAG', `degradeReason=${ui.searchTest.state().degradeReason ?? 'null'}`);
  ui.searchTest.setGraphEnhanced(false);
  ui.searchTest.setDocType('PDF');
  await act('S09 按文档类型过滤检索', S09, 'actKbSearch');
  local('S09 未索引的 PDF 文档无命中', S09, 'cboDocType', ui.searchTest.state().total === 0, `total=${ui.searchTest.state().total}`);
  ui.searchTest.setDocType(undefined);
  await act('S09 清除类型过滤后重新检索', S09, 'actKbSearch');
  ui.searchTest.setPageSize(1);
  ui.searchTest.gotoPage(2);
  local('S09 命中结果本地分页不再请求 Host', S09, 'grdResult', ui.searchTest.state().totalPages === 2 && ui.searchTest.state().rows.length === 1 && ui.searchTest.state().rows[0]?.chunkSeq === 2, `page=${ui.searchTest.state().page} chunkSeq=${ui.searchTest.state().rows[0]?.chunkSeq ?? 0}`);
  let topKRejected = '';
  try {
    ui.searchTest.setTopK(0);
  } catch (error) {
    topKRejected = error instanceof Error ? error.message : String(error);
  }
  local('S09 非法返回条数拒绝', S09, 'btnSearch', topKRejected === '返回条数必须是 1～50 的整数', topKRejected);
  ui.searchTest.setPageSize(20);

  // ---- LJ-07 停用联动：D4 未落地，只发事件并返回零计数 ----
  ui.kbList.select(kbCode);
  const disabled = (await act('S05 停用知识库触发 B-06', S05, 'actKbToggle')).data as ToggleKnowledgeBaseView;
  local('LJ-07 只发事件且零计数（D4 未落地）', S05, 'grdList', disabled.kbStatus === '已停用' && disabled.invalidatedBindingCount === 0 && disabled.markedAppCodes.length === 0 && events.events.length === 1 && events.events[0]?.eventName === KNOWLEDGE_BASE_DISABLED && events.events[0]?.linkageRef === 'LJ-07', `events=${events.events.length} invalidated=${disabled.invalidatedBindingCount}`);
  await act('S09 已停用知识库禁止检索', S09, 'actKbSearch', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅已启用的知识库可执行检索测试' });

  // ---- 权限拒绝：只读角色可装载界面，写操作被门禁拒绝且与 Host 同文案 ----
  const readOnlyGateway = createKnowledgeClientGateway(api, {
    actorId: 'kb-demo-readonly',
    roles: [],
    permissions: ['PERM-FUNC-06', 'PERM-FUNC-33', 'PERM-FUNC-07', 'PERM-Q-02'],
  });
  const readOnlyUi = await createKnowledgeUiController(readOnlyGateway);
  const deniedActions: readonly (readonly [string, string])[] = [
    [S05, 'actKbToggle'],
    [S05, 'actKbVoid'],
    [S06, 'actDsSync'],
    [S07, 'actDocParse'],
    [S07, 'actDocVoid'],
    [S09, 'actKbSearch'],
    [S10, 'actGraphQuery'],
  ];
  const deniedMessages = new Map<string, string>();
  for (const [screenId, actionId] of deniedActions) {
    const result = await readOnlyUi.invoke(screenId, actionId);
    deniedMessages.set(`${screenId}:${actionId}`, result.message);
    record(`权限拒绝 ${actionId}`, screenId, result, { ok: false, code: ERROR_CODES.PERMISSION_DENIED });
  }
  let hostDenied = '';
  try {
    readOnlyGateway.toggleKnowledgeBase({ kbCode, action: '启用' });
  } catch (error) {
    hostDenied = error instanceof Error ? error.message : String(error);
  }
  local('Host 侧权限守卫与界面同文案', S05, 'actKbToggle', hostDenied === deniedMessages.get(`${S05}:actKbToggle`), hostDenied);

  // ---- FUNC-29 / FUNC-10 作废链路（组合 A 未装配抽取链，B-11 失效计数为 0）----
  await ui.documentList.refresh();
  ui.documentList.select(failedDocCode);
  const voidedFailedResult = await voidAct('S07 作废解析失败文档（FUNC-29 + B-12）', S07, 'actDocVoid');
  const voidedFailed = voidedFailedResult.data as VoidDocumentResultView;
  local('S07 作废完成提示逐字核对', S07, 'grdList', voidedFailedResult.message === '作废完成：远端扫描件（已作废），失效对象实例 0 个、链接实例 0 个；知识库文档 2 篇、已索引 2 篇', voidedFailedResult.message);
  local('S07 B-12 清理索引并重算计数', S07, 'grdList', voidedFailed.document.docStatus === '已作废' && voidedFailed.document.indexDocId === undefined && voidedFailed.task.taskStatus === '成功' && voidedFailed.documentCount === 2 && voidedFailed.indexedDocumentCount === 2, `docStatus=${voidedFailed.document.docStatus} documentCount=${voidedFailed.documentCount} indexed=${voidedFailed.indexedDocumentCount}`);
  local('S07 未装配图存储时记录跳过原因', S07, 'grdList', voidedFailed.task.skipReason === GRAPH_STORE_NOT_CONFIGURED_REASON, `skipReason=${voidedFailed.task.skipReason ?? 'null'}`);
  await voidAct('S07 已作废文档不可重复作废', S07, 'actDocVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅待解析、已索引或解析失败的文档可作废' });

  // ---- CR-01：作废前留一篇待解析文档与其待执行解析任务，核对级联同事务收敛与 drain 可用性 ----
  await act('S07 打开上传对话框（遗留待解析文档）', S07, 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', '待解析遗留件');
  ui.documentList.setDialogValue('docType', 'MARKDOWN');
  ui.documentList.setDialogValue('fileSource', 'manual://pending.md');
  const pendingDoc = (await act('S07 录入待解析文档（暂不解析）', S07, 'actDocSave', { fileSizeKb: 4, content: QUALITY_TEXT })).data as UploadDocumentView;
  const pendingParse = gateway.triggerParse({ docCode: pendingDoc.document.docCode });
  local('CR-01 作废前解析任务处于待执行', S07, 'grdList', pendingParse.task.taskStatus === '待执行' && pendingParse.document.docStatus === '解析中', `taskStatus=${pendingParse.task.taskStatus} docStatus=${pendingParse.document.docStatus}`);

  ui.kbList.select(kbCode);
  const voidedKbResult = await voidAct('S05 作废已停用知识库（FUNC-10 + LJ-11）', S05, 'actKbVoid');
  const voidedKb = voidedKbResult.data as VoidKnowledgeBaseView;
  local('S05 作废提示逐字核对', S05, 'grdList', voidedKbResult.message === '知识库已作废：供应商知识库（已作废），级联作废文档 3 篇，失效对象实例 0 个、链接实例 0 个', voidedKbResult.message);
  local('S05 级联作废文档并停用数据源', S05, 'grdList', voidedKb.kbStatus === '已作废' && voidedKb.voidedDocumentCount === 3 && store.documents.list().every((doc) => doc.docStatus === '已作废') && store.dataSources.list().every((ds) => ds.enabledStatus === '停用'), `voidedDocuments=${voidedKb.voidedDocumentCount}`);
  const convergedParseTask = store.parseTasks.list().find((task) => task.parseTaskId === pendingParse.task.parseTaskId);
  local('CR-01 级联作废同事务收敛遗留任务', S05, 'grdList', voidedKb.convergedTaskCount === 1 && convergedParseTask?.taskStatus === '成功' && convergedParseTask.skipReason === KB_VOID_CASCADE_SKIP_REASON && convergedParseTask.failureReason === undefined, `converged=${voidedKb.convergedTaskCount} taskStatus=${convergedParseTask?.taskStatus ?? 'null'} skipReason=${convergedParseTask?.skipReason ?? 'null'}`);
  const drainedAfterVoid = api.drainParseTasks(actor);
  const voidDrainedAfterVoid = api.drainVoidTasks(actor);
  local('CR-01 作废后 drain 不再毒化整批', S07, 'grdList', drainedAfterVoid.length === 0 && voidDrainedAfterVoid.length === 0 && api.drainParseTasks(actor).length === 0, `parse=${drainedAfterVoid.length} void=${voidDrainedAfterVoid.length}`);
  await ui.documentList.refresh();
  ui.documentList.select(syncedDocCode);
  // FUNC-10 已级联把文档置「已作废」，故 FUNC-29 先命中文档状态守卫（yaml 前置顺序）；知识库守卫由 void-document 单测覆盖
  await voidAct('S07 知识库级联作废后文档不可再作废', S07, 'actDocVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅待解析、已索引或解析失败的文档可作废' });

  // ---- S10 本体图谱查询（组合 A 无抽取链：空结果仍走完整 REP-06 契约）----
  const emptyGraph = (await act('S10 无抽取链时图谱查询为空', S10, 'actGraphQuery')).data as GraphQueryView;
  local('S10 空结果仍返回 REP-06 列与零汇总', S10, 'grdResult', emptyGraph.total === 0 && emptyGraph.columns.length === 11 && emptyGraph.links.length === 0 && emptyGraph.summary.objectInstanceCount === 0 && emptyGraph.summary.validLinkInstanceCount === 0, `total=${emptyGraph.total} columns=${emptyGraph.columns.length}`);
  const emptyExport = (await act('S10 空结果导出 REP-06 XLSX', S10, 'actGraphQueryExport')).data as GraphExportView;
  local('S10 导出文件名与行数口径', S10, 'cboExportFormat', emptyExport.rowCount === 0 && emptyExport.linkRowCount === 0 && emptyExport.fileName === `${GRAPH_EXPORT_BASE_NAME}.xlsx`, emptyExport.fileName);
  const flowMessages = { ...lastMessage };

  // ---- 组合 B：ABox 全链路配置（D1 发布版本抽取端口 + 本地图存储，chunkSize=200）----
  const { lastMessage: aboxMessages, record: recordB, local: localB } = createLedger();
  const ontologyStore = createMemoryStore();
  const ontologyApi = new OntologyApi(ontologyStore);
  const modelActor = { actorId: 'kb-demo', roles: ['ROLE-01'] };
  const schemaPort = new PublishedReleaseExtractionSchemaAdapter(ontologyStore);
  const aboxStore = createMemoryKnowledgeStore();
  const aboxEvents = new InMemoryKnowledgeEventSink();
  const aboxIndexStore = new LocalIndexStore();
  const graphStore = new LocalGraphStoreProvider(aboxIndexStore, docTypeLookup(aboxStore));
  const bindingQuery = new DemoBindingQueryPort();
  const aboxApi = new KnowledgeApi(aboxStore, {
    ...baseProviders(aboxStore, aboxIndexStore, ABOX_CHUNK_SIZE),
    graphProvider: graphStore,
    graphStore,
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(aboxEvents),
    bindingQueryPort: bindingQuery,
    modelQueryPort: new OntologyModelQueryAdapter(ontologyStore),
    extractionSchemaPort: schemaPort,
    extractionProvider: new LocalRuleExtractionProvider(),
    events: aboxEvents,
  });
  const { gateway: gatewayB, ui: uiB, act: actB } = await composeClient(aboxApi, actor, recordB);
  const voidActB = makeVoidAct(uiB, actB, localB);

  const model = ontologyApi.createModel(modelActor, {
    modelName: ONTOLOGY_MODEL_NAME,
    businessDomain: '供应链',
    elementDefinitions: ONTOLOGY_ELEMENTS,
  });
  const validation = ontologyApi.validateModel(modelActor, { modelCode: model.modelCode });
  localB('D1 校验通过但无可用发布版本', S05, 'pslOntologyModel', model.currentStatus === '草稿' && validation.validationConclusion === '通过' && schemaPort.resolveAvailableSchema(model.modelCode) === null, `currentStatus=${model.currentStatus} conclusion=${validation.validationConclusion}`);

  await actB('S05 打开新增对话框（启用本体）', S05, 'actKbAdd');
  uiB.kbList.setDialogValue('kbName', KB_NAME);
  uiB.kbList.setDialogValue('ontologyEnabled', '启用');
  uiB.kbList.setDialogValue('ontologyModelCode', model.modelCode);
  const aboxKb = (await actB('S05 保存启用本体的知识库', S05, 'actKbSave')).data as KnowledgeBaseView;
  const aboxKbCode = aboxKb.kbCode;
  localB('S05 本体启用与模型编码落库', S05, 'pslOntologyModel', aboxKb.ontologyEnabled === '启用' && aboxKb.ontologyModelCode === model.modelCode, `ontologyEnabled=${aboxKb.ontologyEnabled} modelCode=${aboxKb.ontologyModelCode ?? 'null'}`);
  await actB('S05 启用知识库', S05, 'actKbToggle');

  await actB('S06 打开新增对话框', S06, 'actDsAdd');
  uiB.dataSourceList.setDialogValue('kbCode', aboxKbCode);
  uiB.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  uiB.dataSourceList.setDialogValue('accessType', '文件上传');
  uiB.dataSourceList.setDialogValue('accessConfig', `bucket=kb-demo;token=${PLACEHOLDER_TOKEN}`);
  await actB('S06 保存文件上传数据源', S06, 'actDsSave');

  await actB('S07 打开上传对话框（发布前文档）', S07, 'actDocUpload');
  uiB.documentList.setDialogValue('kbCode', aboxKbCode);
  uiB.documentList.setDialogValue('docName', '供应商准入制度');
  uiB.documentList.setDialogValue('docType', 'MARKDOWN');
  uiB.documentList.setDialogValue('fileSource', 'manual://supplier-access.md');
  const preRelease = (await actB('S07 录入发布前文档', S07, 'actDocSave', { fileSizeKb: 12, content: PRE_RELEASE_TEXT })).data as UploadDocumentView;
  uiB.documentList.select(preRelease.document.docCode);
  const preReleaseParsed = (await actB('S07 解析成功但 R-05 不通过', S07, 'actDocParse')).data as ParseDocumentView;
  localB('LJ-09 R-05 不通过不阻塞索引', S07, 'grdList', preReleaseParsed.document.docStatus === '已索引' && preReleaseParsed.extractionTask === undefined && preReleaseParsed.chunkCount === 1, `docStatus=${preReleaseParsed.document.docStatus} chunkCount=${preReleaseParsed.chunkCount}`);
  const skippedTask = aboxStore.extractionTasks.list()[0];
  localB('B-09 跳过原因逐字取自 R-05', S07, 'grdList', skippedTask !== undefined && skippedTask.taskStatus === '成功' && skippedTask.skipReason === `${R05_SKIP_MESSAGE}；失败项：关联本体模型无可用发布版本（modelCode=${model.modelCode}）` && skippedTask.objectCount === 0, `skipReason=${skippedTask?.skipReason ?? 'null'}`);

  const published = ontologyApi.publishModel(modelActor, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
  const schema = schemaPort.resolveAvailableSchema(model.modelCode);
  localB('D1 发布后端口取到冻结快照', S05, 'pslOntologyModel', published.release.releaseStatus === '可用' && schema !== null && schema.releaseCode === published.release.releaseCode && schema.entityTypes.length === 2 && schema.relationTypes.length === 1, `releaseStatus=${published.release.releaseStatus} entityTypes=${schema?.entityTypes.length ?? 0} relationTypes=${schema?.relationTypes.length ?? 0}`);

  await actB('S07 打开上传对话框（本体标注）', S07, 'actDocUpload');
  uiB.documentList.setDialogValue('kbCode', aboxKbCode);
  uiB.documentList.setDialogValue('docName', '供应商准入制度（本体标注）');
  uiB.documentList.setDialogValue('docType', 'MARKDOWN');
  uiB.documentList.setDialogValue('fileSource', 'manual://supplier-abox.md');
  const aboxDoc = (await actB('S07 录入带标注行的文档', S07, 'actDocSave', { fileSizeKb: 16, content: ABOX_DOC_TEXT })).data as UploadDocumentView;
  const aboxDocCode = aboxDoc.document.docCode;
  uiB.documentList.select(aboxDocCode);
  const aboxParsed = (await actB('S07 解析触发 B-09/B-10（LJ-09）', S07, 'actDocParse')).data as ParseDocumentView;
  const extractionTask = aboxParsed.extractionTask;
  localB('B-09/B-10 同事务生成 2 对象 1 链接', S07, 'grdList', aboxParsed.document.docStatus === '已索引' && extractionTask !== undefined && extractionTask.taskStatus === '成功' && extractionTask.objectCount === 2 && extractionTask.linkCount === 1 && extractionTask.releaseCode === published.release.releaseCode && extractionTask.skipReason === undefined, `objectCount=${extractionTask?.objectCount ?? 0} linkCount=${extractionTask?.linkCount ?? 0}`);
  const extractedObjects = aboxStore.objectInstances.list();
  const extractedLinks = aboxStore.linkInstances.list();
  localB('INV-18 规范名称归一化后落库', S07, 'grdList', extractedObjects.length === 2 && extractedObjects.map((item) => item.canonicalName).sort().join(',') === 'acme 供应商,螺栓' && extractedObjects.every((item) => item.objectStatus === '有效') && extractedLinks.length === 1 && extractedLinks[0]?.linkStatus === '有效', `canonicalNames=${extractedObjects.map((item) => item.canonicalName).sort().join(',')}`);
  // ---- CR-02：写入侧 13 项溯源要素与来源事实一致 ----
  const provenanceObjects = aboxStore.objectInstances.list();
  const provenanceLinks = aboxStore.linkInstances.list();
  const provenanceObjectByCode = new Map(provenanceObjects.map((item) => [item.objectInstanceCode, item]));
  const chunkSeqByCode = new Map(aboxStore.chunks.list().map((chunk) => [chunk.chunkCode, chunk.chunkSeq]));
  const provenanceViews = [
    ...provenanceObjects.map((item) => objectProvenanceView(item)),
    ...provenanceLinks.map((item) => linkProvenanceView(item, provenanceObjectByCode)),
  ];
  localB('CR-02 对象/链接实例落齐 13 项溯源要素', S07, 'grdList', provenanceViews.length === 3 && provenanceViews.every((view) => assessProvenance(view).completeness === '完整'), `views=${provenanceViews.length} complete=${provenanceViews.filter((view) => assessProvenance(view).completeness === '完整').length}`);
  localB('CR-02 溯源取自冻结快照/任务/分块事实', S07, 'grdList', provenanceObjects.every((item) => item.ontologyReleaseId === published.release.releaseCode && item.ontologyReleaseVersionNo === 'v1.0' && item.schemaDigest === schema?.schemaDigest && item.extractionTaskId === extractionTask?.extractionTaskId && item.chunkOrdinal === chunkSeqByCode.get(item.sourceChunkCode ?? '') && item.sourceCaliber === ABOX_SOURCE_CALIBER_RULE && item.confidence === ABOX_CONFIDENCE_DETERMINISTIC && item.sourceVersion !== undefined), `digest=${schema?.schemaDigest.slice(0, 12) ?? 'null'} taskId=${extractionTask?.extractionTaskId ?? 'null'}`);
  localB('CR-02 溯源路径贯通 KB→DOC→CHUNK→EXT→实例', S07, 'grdResult', provenanceObjects.every((item) => item.tracePath === buildTracePath([`KB:${aboxKbCode}`, `DOC:${item.sourceDocCode}`, `CHUNK:${item.sourceChunkCode}`, `EXT:${item.extractionTaskId}`, `OBJ:${item.objectInstanceCode}`])) && provenanceLinks.every((item) => item.tracePath?.endsWith(`LINK:${item.linkInstanceCode}`) === true), `tracePath=${provenanceObjects[0]?.tracePath ?? 'null'}`);

  localB('B-09 步骤 4 图谱投影镜像权威记录', S07, 'grdResult', graphStore.listObjects(aboxKbCode).length === 2 && graphStore.listLinks(aboxKbCode).length === 1 && graphStore.listObjects(aboxKbCode).every((node) => node.objectStatus === '有效'), `nodes=${graphStore.listObjects(aboxKbCode).length} edges=${graphStore.listLinks(aboxKbCode).length}`);

  graphStore.setAvailable(false);
  await actB('S07 打开上传对话框（图存储故障期）', S07, 'actDocUpload');
  uiB.documentList.setDialogValue('kbCode', aboxKbCode);
  uiB.documentList.setDialogValue('docName', '宏远供应商资质');
  uiB.documentList.setDialogValue('docType', 'MARKDOWN');
  uiB.documentList.setDialogValue('fileSource', 'manual://hongyuan.md');
  const outageDoc = (await actB('S07 录入故障期文档', S07, 'actDocSave', { fileSizeKb: 9, content: OUTAGE_DOC_TEXT })).data as UploadDocumentView;
  const outageDocCode = outageDoc.document.docCode;
  uiB.documentList.select(outageDocCode);
  const outageParsed = (await actB('S07 图存储故障不阻塞解析索引', S07, 'actDocParse')).data as ParseDocumentView;
  const outageTask = outageParsed.extractionTask;
  localB('B-09 降级跳过投影但 ABox 仍落库', S07, 'grdList', outageParsed.document.docStatus === '已索引' && outageTask !== undefined && outageTask.taskStatus === '成功' && outageTask.objectCount === 1 && outageTask.skipReason === GRAPH_STORE_UNAVAILABLE_REASON && aboxStore.objectInstances.list().length === 3, `docStatus=${outageParsed.document.docStatus} skipReason=${outageTask?.skipReason ?? 'null'}`);
  localB('LJ-09 降级事件且投影未写入', S07, 'grdResult', graphStore.listObjects(aboxKbCode).length === 2 && aboxEvents.events.some((event) => event.eventName === ONTOLOGY_EXTRACTION_DEGRADED && event.degradeReason === GRAPH_STORE_UNAVAILABLE_REASON), `nodes=${graphStore.listObjects(aboxKbCode).length} degraded=${aboxEvents.events.filter((event) => event.eventName === ONTOLOGY_EXTRACTION_DEGRADED).length}`);
  let rerunRejected = '';
  try {
    gatewayB.runExtractionTask({ extractionTaskId: outageTask?.extractionTaskId ?? '' });
  } catch (error) {
    rerunRejected = error instanceof Error ? error.message : String(error);
  }
  localB('终态抽取任务不可重跑', S07, 'grdList', rerunRejected === '本体抽取任务不处于待执行状态', rerunRejected);

  graphStore.setAvailable(true);
  uiB.searchTest.setKb(aboxKbCode);
  uiB.searchTest.setKeyword('ACME');
  await actB('S09 普通 RAG 只命中标注文档', S09, 'actKbSearch');
  localB('S09 普通 RAG 命中 1 条', S09, 'grdResult', uiB.searchTest.state().total === 1 && uiB.searchTest.state().retrievalMode === '普通 RAG' && uiB.searchTest.state().degraded === false && uiB.searchTest.state().hits[0]?.docCode === aboxDocCode, `total=${uiB.searchTest.state().total}`);
  const ragEvidence = uiB.searchTest.state().hits[0]?.evidence;
  localB('CR-02 FUNC-11 命中项返回上下文证据包', S09, 'grdResult', ragEvidence?.evidenceAvailable === true && ragEvidence.completeness === '完整' && ragEvidence.objects.length === 2 && ragEvidence.links.length === 1 && ragEvidence.objects.every((item) => item.provenance.sourceChunkId === uiB.searchTest.state().hits[0]?.chunkCode && item.provenance.schemaDigest === schema?.schemaDigest), `objects=${ragEvidence?.objects.length ?? 0} links=${ragEvidence?.links.length ?? 0} completeness=${ragEvidence?.completeness ?? 'null'}`);
  uiB.searchTest.setKeyword('前置校验');
  await actB('S09 无实例分块检索（发布前文档）', S09, 'actKbSearch');
  const bareEvidence = uiB.searchTest.state().hits[0]?.evidence;
  localB('CR-02 溯源缺失显式标记不伪造', S09, 'grdResult', bareEvidence?.evidenceAvailable === false && bareEvidence.completeness === '缺失' && bareEvidence.missingReason === CONTEXT_EVIDENCE_UNAVAILABLE_REASON && bareEvidence.missingProvenanceFields.length === 14 && bareEvidence.objects.length === 0, `completeness=${bareEvidence?.completeness ?? 'null'} missing=${bareEvidence?.missingProvenanceFields.length ?? 0}`);
  uiB.searchTest.setKeyword('ACME');
  uiB.searchTest.setGraphEnhanced(true);
  const enhanced = await actB('S09 图谱增强沿有效链接一跳扩展', S09, 'actKbSearch');
  localB('S09 增强只增不减且未降级', S09, 'chkGraphEnhanced', enhanced.message === '检索完成：ACME，命中 2 条（本体图谱增强）' && uiB.searchTest.state().degraded === false && uiB.searchTest.state().hits.some((hit) => hit.docCode === outageDocCode), enhanced.message);
  localB('CR-02 增强路径同样返回证据包', S09, 'grdResult', uiB.searchTest.state().hits.every((hit) => hit.evidence !== undefined) && uiB.searchTest.state().hits.some((hit) => (hit.evidence?.objects.length ?? 0) > 0), `hits=${uiB.searchTest.state().hits.length}`);

  const graphAll = (await actB('S10 查询对象实例与链接实例', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 汇总为过滤后全量口径', S10, 'grdResult', graphAll.total === 3 && graphAll.summary.objectInstanceCount === 3 && graphAll.summary.validLinkInstanceCount === 1 && graphAll.links.length === 1 && graphAll.columns.length === 11, `total=${graphAll.total} summary=${graphAll.summary.objectInstanceCount}/${graphAll.summary.validLinkInstanceCount}`);
  localB('CR-02 REP-06 溯源增补列追加在基准列之后', S10, 'grdResult', graphAll.columns.length === 11 && graphAll.supplementColumns.length === REP06_SUPPLEMENT_PROVENANCE_COLUMNS.length && graphAll.rows.every((row) => row.provenanceCompleteness === '完整' && row.schemaDigest === schema?.schemaDigest && row.tracePath !== null) && graphAll.links.every((row) => row.provenanceCompleteness === '完整'), `columns=${graphAll.columns.length} supplement=${graphAll.supplementColumns.length}`);
  localB('REP-06 行取 D1 模型名与来源文档', S10, 'grdResult', graphAll.rows.map((row) => row.canonicalName).sort().join(',') === 'acme 供应商,宏远供应商,螺栓' && graphAll.rows.every((row) => row.modelName === ONTOLOGY_MODEL_NAME && row.kbName === KB_NAME) && graphAll.links[0]?.linkTypeKey === 'supplies', `canonicalNames=${graphAll.rows.map((row) => row.canonicalName).sort().join(',')}`);
  uiB.ontologyGraphQuery.setCondition('objectTypeKey', 'Supplier');
  const byType = (await actB('S10 按对象类型过滤', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 对象类型条件命中 2 条', S10, 'txtObjectTypeKey', byType.total === 2 && byType.summary.objectInstanceCount === 2, `total=${byType.total}`);
  uiB.ontologyGraphQuery.setCondition('objectTypeKey', undefined);
  uiB.ontologyGraphQuery.setCondition('linkTypeKey', 'supplies');
  const byLink = (await actB('S10 增补 C07 链接类型条件', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 链接类型只保留有有效链接的对象', S10, 'txtLinkTypeKey', byLink.total === 1 && byLink.rows[0]?.canonicalName === 'acme 供应商' && byLink.links.length === 1, `total=${byLink.total}`);
  uiB.ontologyGraphQuery.setCondition('linkTypeKey', undefined);
  uiB.ontologyGraphQuery.setCondition('keyword', '宏远');
  const byGraphKeyword = (await actB('S10 增补关键词命中规范名称', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 关键词命中隔离文档的实例', S10, 'txtKeyword', byGraphKeyword.total === 1 && byGraphKeyword.rows[0]?.sourceDocName === '宏远供应商资质', `total=${byGraphKeyword.total}`);
  uiB.ontologyGraphQuery.setCondition('keyword', undefined);
  uiB.ontologyGraphQuery.setCondition('objectStatus', '失效');
  const invalidOnly = (await actB('S10 作废前无失效实例', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 失效口径为空', S10, 'cboObjectStatus', invalidOnly.total === 0, `total=${invalidOnly.total}`);
  uiB.ontologyGraphQuery.setCondition('objectStatus', undefined);
  const graphXlsx = (await actB('S10 导出 REP-06 XLSX 双表', S10, 'actGraphQueryExport')).data as GraphExportView;
  uiB.ontologyGraphQuery.setExportFormat('CSV');
  const graphCsv = (await actB('S10 导出 REP-06 CSV 仅主表', S10, 'actGraphQueryExport')).data as GraphExportView;
  await actB('S10 非法导出格式拒绝', S10, 'actGraphQueryExport', { format: 'PDF' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出格式仅支持 XLSX 与 CSV' });
  const csvHeader = Buffer.from(graphCsv.content).toString('utf8').split('\n')[0] ?? '';
  localB('CR-02 导出表头含溯源增补列', S10, 'cboExportFormat', csvHeader.includes('本体发布版本标识') && csvHeader.includes('Schema 摘要') && csvHeader.includes('溯源完整性') && csvHeader.includes('缺失溯源字段'), `header=${csvHeader.slice(0, 60)}`);
  localB('S10 导出行数为过滤后全量', S10, 'cboExportFormat', graphXlsx.rowCount === 3 && graphXlsx.linkRowCount === 1 && graphCsv.rowCount === 3 && graphCsv.linkRowCount === 0 && graphXlsx.fileName === `${GRAPH_EXPORT_BASE_NAME}.xlsx` && graphCsv.fileName === `${GRAPH_EXPORT_BASE_NAME}.csv`, `xlsx=${graphXlsx.rowCount}/${graphXlsx.linkRowCount} csv=${graphCsv.rowCount}/${graphCsv.linkRowCount}`);

  await uiB.documentList.refresh();
  uiB.documentList.select(aboxDocCode);
  const voidedAboxDoc = (await voidActB('S07 作废标注文档（FUNC-29 → B-12 → B-11）', S07, 'actDocVoid')).data as VoidDocumentResultView;
  localB('LJ-12 失效 2 对象 1 链接并重算计数', S07, 'grdList', voidedAboxDoc.document.docStatus === '已作废' && voidedAboxDoc.task.taskStatus === '成功' && voidedAboxDoc.invalidatedObjectCount === 2 && voidedAboxDoc.invalidatedLinkCount === 1 && voidedAboxDoc.documentCount === 2 && voidedAboxDoc.indexedDocumentCount === 2, `invalidated=${voidedAboxDoc.invalidatedObjectCount}/${voidedAboxDoc.invalidatedLinkCount} documents=${voidedAboxDoc.documentCount}`);
  const stillValid = aboxStore.objectInstances.list().filter((item) => item.objectStatus === '有效');
  localB('INV-18 其他来源实例保持有效', S07, 'grdList', stillValid.map((item) => item.canonicalName).join(',') === '宏远供应商' && aboxStore.linkInstances.list().every((item) => item.linkStatus === '失效'), `valid=${stillValid.map((item) => item.canonicalName).join(',')}`);
  localB('B-11 图投影镜像失效状态', S07, 'grdResult', graphStore.listObjects(aboxKbCode).every((node) => node.objectStatus === '失效') && graphStore.listLinks(aboxKbCode).every((edge) => edge.linkStatus === '失效') && aboxEvents.events.some((event) => event.eventName === KNOWLEDGE_DOCUMENT_VOIDED), `nodes=${graphStore.listObjects(aboxKbCode).length}`);
  uiB.ontologyGraphQuery.setCondition('objectStatus', '有效');
  const validOnly = (await actB('S10 作废后有效口径只剩隔离实例', S10, 'actGraphQuery')).data as GraphQueryView;
  localB('S10 有效链接汇总归零', S10, 'cboObjectStatus', validOnly.total === 1 && validOnly.rows[0]?.canonicalName === '宏远供应商' && validOnly.rows[0]?.validLinkCount === 0 && validOnly.summary.objectInstanceCount === 1 && validOnly.summary.validLinkInstanceCount === 0, `total=${validOnly.total} validLinks=${validOnly.summary.validLinkInstanceCount}`);
  const afterVoid = await actB('S09 作废后增强检索不再命中失效实例', S09, 'actKbSearch');
  localB('S09 失效实例不参与一跳扩展', S09, 'grdResult', afterVoid.message === '检索完成：ACME，命中 0 条（本体图谱增强）' && uiB.searchTest.state().total === 0, afterVoid.message);

  uiB.kbList.select(aboxKbCode);
  await voidActB('S05 ABox 组合已启用知识库不可作废', S05, 'actKbVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅草稿或已停用的知识库可作废' });
  await actB('S05 停用知识库', S05, 'actKbToggle');
  bindingQuery.set([
    { bindingType: '知识库', bindingTargetKey: aboxKbCode, bindingStatus: '有效', appCode: 'APP-DEMO', appStatus: '已发布', refHealthStatus: '正常' },
  ]);
  await voidActB('S05 R-01 有效绑定阻止作废', S05, 'actKbVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: R01_BLOCK_MESSAGE });
  localB('R-01 拒绝后状态与实例不变', S05, 'grdList', uiB.kbList.state().rows.find((row) => row.kbCode === aboxKbCode)?.kbStatus === '已停用' && aboxStore.objectInstances.list().filter((item) => item.objectStatus === '有效').length === 1, `kbStatus=${uiB.kbList.state().rows.find((row) => row.kbCode === aboxKbCode)?.kbStatus ?? 'null'}`);
  bindingQuery.set([]);
  const voidedAboxKb = (await voidActB('S05 解除绑定后作废知识库（LJ-11）', S05, 'actKbVoid')).data as VoidKnowledgeBaseView;
  localB('LJ-11 级联作废与 B-11 失效计数', S05, 'grdList', voidedAboxKb.kbStatus === '已作废' && voidedAboxKb.voidedDocumentCount === 2 && voidedAboxKb.invalidatedObjectCount === 1 && voidedAboxKb.invalidatedLinkCount === 0, `voidedDocuments=${voidedAboxKb.voidedDocumentCount} invalidated=${voidedAboxKb.invalidatedObjectCount}/${voidedAboxKb.invalidatedLinkCount}`);
  localB('LJ-11 事件与实例终态', S05, 'grdList', aboxStore.objectInstances.list().every((item) => item.objectStatus === '失效') && aboxStore.documents.list().every((doc) => doc.docStatus === '已作废') && aboxEvents.events.some((event) => event.eventName === ONTOLOGY_INSTANCES_INVALIDATED) && aboxEvents.events.some((event) => event.eventName === KNOWLEDGE_BASE_VOIDED), `events=${aboxEvents.events.map((event) => event.eventName).join(',')}`);
  await uiB.documentList.refresh();
  uiB.documentList.select(outageDocCode);
  await voidActB('S07 ABox 组合级联作废后文档不可再作废', S07, 'actDocVoid', { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅待解析、已索引或解析失败的文档可作废' });

  // ---- 行动点覆盖与渲染产物 ----
  const allActionIds = ui.screens.flatMap((screen) => screen.actions.map((action) => action.actionId));
  const missing = allActionIds.filter((actionId) => !covered.has(actionId));
  local('MU 19 个行动点全覆盖', 'all', 'actions', missing.length === 0 && allActionIds.length === 19, `covered=${covered.size}/${allActionIds.length} missing=${missing.join(',') || '无'}`);

  const permissions = gateway.actor.permissions;
  const states = workspaceStates(ui, permissions, flowMessages);
  const html = renderWorkspaceHtml(ui.screens, states);
  const declaredIds = ui.screens.flatMap((screen) => [
    ...screen.elements.map((element) => element.id),
    ...screen.actions.map((action) => action.actionId),
  ]);
  const missingInHtml = declaredIds.filter((id) => !html.includes(id));
  local('渲染产物含全部屏幕元素与行动点', 'all', 'render', missingInHtml.length === 0, `missing=${missingInHtml.join(',') || '无'}`);

  const aboxHtml = renderWorkspaceHtml(
    uiB.screens,
    workspaceStates(uiB, gatewayB.actor.permissions, aboxMessages),
    '本体驱动 Harness 管理台 · 知识库域（ABox 全链路）',
  );
  const missingInAboxHtml = declaredIds.filter((id) => !aboxHtml.includes(id));
  local('ABox 渲染产物含全部屏幕元素与隔离实例', 'all', 'render', missingInAboxHtml.length === 0 && aboxHtml.includes('宏远供应商'), `missing=${missingInAboxHtml.join(',') || '无'}`);

  const htmlPath = join(outDir, 'kb-demo.html');
  const aboxHtmlPath = join(outDir, 'kb-demo-abox.html');
  const logPath = join(outDir, 'kb-demo.log');
  const reportPath = join(outDir, 'kb-demo-report.json');
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(aboxHtmlPath, aboxHtml, 'utf8');
  const exportPaths = [csv, xlsx, graphXlsx, graphCsv].map((view) => {
    const path = join(outDir, view.fileName);
    writeFileSync(path, view.content);
    return path;
  });

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  const summaryLine = `知识库端到端汇总：${passedCount}/${steps.length} 通过，行动点 ${covered.size}/${allActionIds.length}，exitCode=${exitCode}`;
  log(summaryLine);
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const report: KbDemoReport = {
    steps,
    passedCount,
    failedCount,
    exitCode,
    coveredActionIds: [...covered],
    htmlPath,
    aboxHtmlPath,
    logPath,
    reportPath,
    exportPaths,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}
