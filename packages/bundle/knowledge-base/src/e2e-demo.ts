import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ERROR_CODES,
  EventOnlyKnowledgeBaseBindingPort,
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  type DocExportView,
  type DocQueryView,
  type KnowledgeBaseView,
  type KnowledgeDataSourceView,
  type ParseDocumentView,
  type SyncDataSourceView,
  type ToggleKnowledgeBaseView,
  type UploadDocumentView,
} from '@ontology-harness/contracts';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  KnowledgeApi,
  LocalCredentialCipher,
  LocalDataSourceProvider,
  LocalIndexStore,
  LocalParseProvider,
  LocalRetrievalProvider,
  LocalVectorIndexProvider,
  UnavailableGraphRetrievalProvider,
  createKnowledgeClientGateway,
  createMemoryKnowledgeStore,
  type ActorContext,
} from '@ontology-harness/knowledge-base';
import {
  createKnowledgeUiController,
  renderWorkspaceHtml,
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
  logPath: string;
  reportPath: string;
  exportPaths: string[];
}

type Expectation = { ok: true } | { ok: false; code: string; message?: string };

const S05 = 'frmKbList';
const S06 = 'frmKbDataSourceList';
const S07 = 'frmKbDocumentList';
const S08 = 'frmKbDocQuery';
const S09 = 'frmKbSearchTest';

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

const VOID_KB_MESSAGE = '「作废知识库」属 Slice 4 非目标，本切片未实现';
const VOID_DOC_MESSAGE = '「作废知识文档」属 Slice 4 非目标，本切片未实现';

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/**
 * 知识库域端到端演示：Client 控制器经 in-process 网关驱动**真实 Host 服务**，
 * 逐个执行 MU S05~S09 的 17 个行动点（含弹窗、脱敏回填、数据源同步、异步解析成功/失败、
 * REP-02 查询与导出、普通 RAG 检索与图谱增强降级、权限拒绝、Slice 4 非目标拒绝），
 * 输出离线 HTML、逐步日志、JSON 报告与导出文件。
 * 真实 DSH Client→Host 传输未验证，本演示只覆盖同进程接线。
 */
export function runKbDemo(outDir: string): KbDemoReport {
  mkdirSync(outDir, { recursive: true });

  const steps: KbDemoStep[] = [];
  const lines: string[] = [];
  const covered = new Set<string>();
  const lastMessage: Record<string, string> = {};

  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };

  const record = (
    name: string,
    screenId: string,
    result: UiActionResult,
    expect: Expectation,
  ): void => {
    const passed = expect.ok
      ? result.ok
      : !result.ok &&
        result.code === expect.code &&
        (expect.message === undefined || result.message === expect.message);
    covered.add(result.actionId);
    lastMessage[screenId] = result.message;
    steps.push({
      name,
      screenId,
      actionId: result.actionId,
      ok: result.ok,
      passed,
      message: result.message,
      code: result.code,
    });
    log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${result.message}`);
  };

  const local = (name: string, screenId: string, elementId: string, passed: boolean, detail: string): void => {
    steps.push({ name, screenId, actionId: elementId, ok: passed, passed, message: detail });
    log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
  };

  const store = createMemoryKnowledgeStore();
  const events = new InMemoryKnowledgeEventSink();
  const indexStore = new LocalIndexStore();
  const actor: ActorContext = { actorId: 'kb-demo', roles: ['ROLE-02', 'ROLE-AUTO-02'] };
  const api = new KnowledgeApi(store, {
    cipher: new LocalCredentialCipher(),
    parseProvider: new LocalParseProvider(),
    indexProvider: new LocalVectorIndexProvider(indexStore),
    dataSourceProvider: new LocalDataSourceProvider(),
    retrievalProvider: new LocalRetrievalProvider(indexStore, (docCode) =>
      store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
    ),
    graphProvider: new UnavailableGraphRetrievalProvider(),
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(events),
    chunkOptions: { chunkSize: 20 },
  });
  const gateway = createKnowledgeClientGateway(api, actor);
  const ui = createKnowledgeUiController(gateway);

  const act = (
    name: string,
    screenId: string,
    actionId: string,
    form: Readonly<Record<string, unknown>> = {},
    expect: Expectation = { ok: true },
  ): UiActionResult => {
    const result = ui.invoke(screenId, actionId, form);
    record(name, screenId, result, expect);
    return result;
  };

  // ---- S05 知识库维护（5 个行动点）----
  act('S05 打开新增对话框', S05, 'actKbAdd');
  local('S05 本体启用默认停用', S05, 'cboOntologyEnabled', ui.kbList.state().dialog?.values.ontologyEnabled === '停用', `ontologyEnabled=${ui.kbList.state().dialog?.values.ontologyEnabled ?? 'null'}`);
  ui.kbList.setDialogValue('kbName', KB_NAME);
  ui.kbList.setDialogValue('kbDescription', '知识库域端到端演示');
  const createdKb = act('S05 保存新建知识库', S05, 'actKbSave').data as KnowledgeBaseView;
  const kbCode = createdKb.kbCode;
  local('S05 新建后置草稿且自动选中', S05, 'grdList', createdKb.kbStatus === '草稿' && ui.kbList.state().selectedKbCode === kbCode, `kbStatus=${createdKb.kbStatus} selected=${ui.kbList.state().selectedKbCode ?? 'null'}`);

  act('S05 打开编辑对话框', S05, 'actKbEdit');
  ui.kbList.setDialogValue('kbDescription', '知识库域端到端演示（已维护）');
  const updatedKb = act('S05 保存编辑知识库', S05, 'actKbSave').data as KnowledgeBaseView;
  local('S05 维护不改状态与统计字段', S05, 'txtKbCode', updatedKb.kbStatus === '草稿' && updatedKb.documentCount === 0 && updatedKb.kbDescription === '知识库域端到端演示（已维护）', `kbStatus=${updatedKb.kbStatus} documentCount=${updatedKb.documentCount}`);

  act('S05 再次打开新增对话框（校验用例）', S05, 'actKbAdd');
  ui.kbList.setDialogValue('kbName', 'x');
  act('S05 REF-04 名称长度下限拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.REF_04, message: '知识库名称长度必须为 2～50 个字符' });
  ui.kbList.setDialogValue('kbName', KB_NAME);
  act('S05 知识库名称重复拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.DUPLICATE_CODE, message: '知识库名称已存在' });
  ui.kbList.setDialogValue('kbName', '本体启用演示库');
  ui.kbList.setDialogValue('ontologyEnabled', '启用');
  act('S05 启用本体缺模型编码拒绝', S05, 'actKbSave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '启用本体时本体模型编码必填' });
  ui.kbList.closeDialog();

  ui.kbList.select(kbCode);
  const enabled = act('S05 启用知识库', S05, 'actKbToggle').data as ToggleKnowledgeBaseView;
  local('S05 启用回填启用时间且无联动', S05, 'grdList', enabled.kbStatus === '已启用' && enabled.enabledAt !== undefined && enabled.invalidatedBindingCount === 0, `kbStatus=${enabled.kbStatus} invalidated=${enabled.invalidatedBindingCount}`);
  act('S05 FUNC-10 作废属 Slice 4 拒绝', S05, 'actKbVoid', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: VOID_KB_MESSAGE });
  local('S05 作废被拒后状态不变', S05, 'grdList', ui.kbList.state().rows.find((row) => row.kbCode === kbCode)?.kbStatus === '已启用', `kbStatus=${ui.kbList.state().rows.find((row) => row.kbCode === kbCode)?.kbStatus ?? 'null'}`);

  // ---- S06 知识数据源（5 个行动点）----
  act('S06 打开新增对话框', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  const createdDs = act('S06 保存新建数据源', S06, 'actDsSave').data as KnowledgeDataSourceView;
  const dataSourceCode = createdDs.dataSourceCode;
  local('S06 接入配置脱敏后离开 Host', S06, 'txtaAccessConfig', createdDs.accessConfigMasked.includes('"token":"***"') && !createdDs.accessConfigMasked.includes(PLACEHOLDER_TOKEN), createdDs.accessConfigMasked);

  const cipherBefore = store.dataSources.list().find((item) => item.dataSourceCode === dataSourceCode)?.accessConfigCipher;
  const editedDs = act('S06 打开编辑对话框', S06, 'actDsEdit').data as KnowledgeDataSourceView;
  local('S06 编辑回填脱敏值且未标记改动', S06, 'txtaAccessConfig', ui.dataSourceList.state().dialog?.values.accessConfig === editedDs.accessConfigMasked && ui.dataSourceList.state().dialog?.accessConfigTouched === false, `accessConfigTouched=${ui.dataSourceList.state().dialog?.accessConfigTouched ?? 'null'}`);
  act('S06 未改接入配置直接保存', S06, 'actDsSave');
  const cipherAfter = store.dataSources.list().find((item) => item.dataSourceCode === dataSourceCode)?.accessConfigCipher;
  local('S06 未改配置保留原密文', S06, 'txtaAccessConfig', cipherBefore !== undefined && cipherBefore === cipherAfter, `unchanged=${cipherBefore === cipherAfter}`);

  act('S06 打开新增对话框（重名用例）', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  act('S06 INV-20 同库数据源重名拒绝', S06, 'actDsSave', {}, { ok: false, code: ERROR_CODES.INV_20, message: '同一知识库下数据源名称不可重复' });
  ui.dataSourceList.closeDialog();

  ui.dataSourceList.select(dataSourceCode);
  act('S06 停用数据源', S06, 'actDsToggle');
  act('S06 未启用数据源禁止同步', S06, 'actDsSync', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '数据源未启用，不能触发同步' });
  act('S06 重新启用数据源', S06, 'actDsToggle');
  const synced = act('S06 触发数据源同步（B-13 入库）', S06, 'actDsSync').data as SyncDataSourceView;
  const syncedDocCode = synced.ingestedDocuments[0]?.docCode ?? '';
  local('S06 同步入库 1 篇并回填同步时间', S06, 'grdList', synced.ingestedDocuments.length === 1 && synced.documentCount === 1 && synced.dataSource.lastSyncTime !== undefined, `ingested=${synced.ingestedDocuments.length} documentCount=${synced.documentCount}`);

  act('S06 打开新增对话框（不可同步类型）', S06, 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '人工上传通道');
  ui.dataSourceList.setDialogValue('accessType', '文件上传');
  ui.dataSourceList.setDialogValue('accessConfig', `bucket=kb-demo;token=${PLACEHOLDER_TOKEN}`);
  const uploadDs = act('S06 保存文件上传数据源', S06, 'actDsSave').data as KnowledgeDataSourceView;
  act('S06 文件上传类型不支持同步', S06, 'actDsSync', {}, { ok: false, code: ERROR_CODES.ACCESS_TYPE_UNSUPPORTED, message: '仅 API 拉取与对象存储支持触发同步' });
  local('S06 k=v 接入配置按段脱敏', S06, 'txtaAccessConfig', uploadDs.accessConfigMasked === `bucket=kb-demo;token=***`, uploadDs.accessConfigMasked);

  // ---- S07 知识文档（4 个行动点）----
  ui.documentList.refresh();
  ui.documentList.select(syncedDocCode);
  const parsedSynced = act('S07 解析同步入库文档（FUNC-08 + B-07）', S07, 'actDocParse').data as ParseDocumentView;
  local('S07 解析成功置已索引并切出 2 块', S07, 'grdList', parsedSynced.document.docStatus === '已索引' && parsedSynced.chunkCount === 2 && parsedSynced.indexedDocumentCount === 1 && parsedSynced.parseResult === '已索引', `docStatus=${parsedSynced.document.docStatus} chunkCount=${parsedSynced.chunkCount}`);
  const detail = ui.documentList.loadDetail();
  local('S07 文档详情含分块与解析任务', S07, 'grdList', detail.chunks.length === 2 && detail.task?.taskStatus === '成功' && detail.document.indexDocId !== undefined, `chunks=${detail.chunks.length} taskStatus=${detail.task?.taskStatus ?? 'null'}`);
  act('S07 已索引文档不可再触发解析', S07, 'actDocParse', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅待解析或解析失败的文档可触发解析' });

  act('S07 打开上传/录入对话框', S07, 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', '质量承诺补充说明');
  ui.documentList.setDialogValue('docType', 'MARKDOWN');
  ui.documentList.setDialogValue('fileSource', 'manual://quality-note.md');
  act('S07 缺文件大小拒绝录入', S07, 'actDocSave', {}, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '文件大小不能为空' });
  act('S07 REF-07 文件大小非正拒绝', S07, 'actDocSave', { fileSizeKb: 0 }, { ok: false, code: ERROR_CODES.REF_07, message: '文件大小必须大于 0' });
  const uploaded = act('S07 保存人工录入文档', S07, 'actDocSave', { fileSizeKb: 8, content: QUALITY_TEXT }).data as UploadDocumentView;
  const uploadedDocCode = uploaded.document.docCode;
  local('S07 录入后置待解析且统计加一', S07, 'grdList', uploaded.document.docStatus === '待解析' && uploaded.documentCount === 2, `docStatus=${uploaded.document.docStatus} documentCount=${uploaded.documentCount}`);
  ui.documentList.select(uploadedDocCode);
  const parsedUploaded = act('S07 解析人工录入文档', S07, 'actDocParse').data as ParseDocumentView;
  local('S07 已索引文档数累计为 2', S07, 'grdList', parsedUploaded.document.docStatus === '已索引' && parsedUploaded.indexedDocumentCount === 2, `indexedDocumentCount=${parsedUploaded.indexedDocumentCount}`);

  act('S07 打开上传对话框（无正文用例）', S07, 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', '远端扫描件');
  ui.documentList.setDialogValue('docType', 'PDF');
  ui.documentList.setDialogValue('fileSource', 'oss://kb-demo/scan.pdf');
  const remoteOnly = act('S07 登记仅有远端来源的文档', S07, 'actDocSave', { fileSizeKb: 30 }).data as UploadDocumentView;
  const failedDocCode = remoteOnly.document.docCode;
  ui.documentList.select(failedDocCode);
  const failedParse = act('S07 解析无正文文档走失败分支', S07, 'actDocParse').data as ParseDocumentView;
  local('S07 解析失败置状态并记录原因', S07, 'grdList', failedParse.document.docStatus === '解析失败' && failedParse.task.taskStatus === '失败' && (failedParse.document.parseFailureReason ?? '').includes('未取到文档正文'), `docStatus=${failedParse.document.docStatus} reason=${failedParse.document.parseFailureReason ?? 'null'}`);
  const retried = act('S07 解析失败文档可重新解析', S07, 'actDocParse').data as ParseDocumentView;
  local('S07 重新解析累加尝试次数', S07, 'grdList', retried.task.attemptCount === 2 && retried.document.docStatus === '解析失败', `attemptCount=${retried.task.attemptCount}`);
  act('S07 FUNC-29 作废属 Slice 4 拒绝', S07, 'actDocVoid', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: VOID_DOC_MESSAGE });
  local('S07 作废被拒后状态不变', S07, 'grdList', ui.documentList.state().rows.find((row) => row.docCode === failedDocCode)?.docStatus === '解析失败', `docStatus=${ui.documentList.state().rows.find((row) => row.docCode === failedDocCode)?.docStatus ?? 'null'}`);

  // ---- S08 知识库查询（2 个行动点 + 条件/分页/导出格式本地操作）----
  const allDocs = act('S08 查询全部文档与索引状态', S08, 'actDocQuery').data as DocQueryView;
  local('S08 汇总口径与三篇文档一致', S08, 'grdResult', allDocs.total === 3 && allDocs.summary.totalDocs === 3 && allDocs.summary.indexedDocs === 2 && allDocs.summary.failedDocs === 1 && allDocs.summary.parsingDocs === 0 && allDocs.summary.deletingDocs === 0, `total=${allDocs.total} indexed=${allDocs.summary.indexedDocs} failed=${allDocs.summary.failedDocs}`);
  local('S08 分组汇总按知识库聚合', S08, 'grdResult', allDocs.groups.length === 1 && allDocs.groups[0]?.kbCode === kbCode && allDocs.groups[0]?.totalDocs === 3, `groups=${allDocs.groups.length}`);

  ui.docQuery.setCondition('docStatus', ['解析失败']);
  const failedOnly = act('S08 按文档状态过滤', S08, 'actDocQuery').data as DocQueryView;
  local('S08 汇总按过滤后全量重算', S08, 'cboDocStatus', failedOnly.total === 1 && failedOnly.summary.totalDocs === 1 && failedOnly.summary.indexedDocs === 0, `total=${failedOnly.total} summaryTotal=${failedOnly.summary.totalDocs}`);
  ui.docQuery.setCondition('docStatus', undefined);
  ui.docQuery.setCondition('keyword', '制度');
  const byKeyword = act('S08 增补关键词条件命中文档名称', S08, 'actDocQuery').data as DocQueryView;
  local('S08 关键词只命中制度文档', S08, 'txtKeyword', byKeyword.total === 1 && byKeyword.rows[0]?.docCode === syncedDocCode, `total=${byKeyword.total}`);
  ui.docQuery.setCondition('keyword', undefined);
  ui.docQuery.setCondition('fileSizeFrom', 10);
  ui.docQuery.setCondition('fileSizeTo', 20);
  const bySize = act('S08 增补文件大小范围过滤', S08, 'actDocQuery').data as DocQueryView;
  local('S08 文件大小区间为闭区间', S08, 'numFileSizeFrom', bySize.total === 1 && bySize.rows[0]?.fileSizeKb === 12, `total=${bySize.total}`);
  ui.docQuery.setCondition('fileSizeFrom', undefined);
  ui.docQuery.setCondition('fileSizeTo', undefined);
  ui.docQuery.setCondition('indexFrom', '2000-01-01T00:00:00.000Z');
  ui.docQuery.setCondition('indexTo', '2999-12-31T23:59:59.999Z');
  const byIndexTime = act('S08 最后索引时间范围过滤', S08, 'actDocQuery').data as DocQueryView;
  local('S08 未索引文档被时间范围排除', S08, 'dtpIndexFrom', byIndexTime.total === 2 && byIndexTime.rows.every((row) => row.lastIndexTime !== null), `total=${byIndexTime.total}`);
  ui.docQuery.setCondition('indexFrom', undefined);
  ui.docQuery.setCondition('indexTo', undefined);

  ui.docQuery.setPageSize(2);
  const firstPage = act('S08 每页 2 条查询首页', S08, 'actDocQuery').data as DocQueryView;
  ui.docQuery.gotoPage(2);
  local('S08 分页翻到第二页', S08, 'grdResult', firstPage.totalPages === 2 && firstPage.rows.length === 2 && ui.docQuery.state().page === 2 && ui.docQuery.state().rows.length === 1, `totalPages=${firstPage.totalPages} page=${ui.docQuery.state().page}`);
  ui.docQuery.setPageSize(20);
  ui.docQuery.gotoPage(1);
  local('S08 分页控件回到首页', S08, 'grdResult', ui.docQuery.state().page === 1 && ui.docQuery.state().pageSize === 20, `page=${ui.docQuery.state().page} pageSize=${ui.docQuery.state().pageSize}`);

  let enumRejected = '';
  try {
    ui.docQuery.setCondition('docStatus', ['非法状态']);
  } catch (error) {
    enumRejected = error instanceof Error ? error.message : String(error);
  }
  local('S08 非法枚举条件拒绝', S08, 'cboDocStatus', enumRejected === '文档状态取值不在模型枚举范围内', enumRejected);

  ui.docQuery.setExportFormat('CSV');
  const csv = act('S08 导出 REP-02 CSV', S08, 'actDocQueryExport').data as DocExportView;
  ui.docQuery.setExportFormat('XLSX');
  const xlsx = act('S08 导出 REP-02 XLSX', S08, 'actDocQueryExport').data as DocExportView;
  act('S08 非法导出格式拒绝', S08, 'actDocQueryExport', { format: 'PDF' }, { ok: false, code: ERROR_CODES.REQUIRED_FIELD_MISSING, message: '导出格式仅支持 XLSX 与 CSV' });
  local('S08 导出行数与查询总数一致', S08, 'cboExportFormat', csv.rowCount === allDocs.total && xlsx.rowCount === allDocs.total && csv.format === 'CSV' && xlsx.format === 'XLSX', `csv=${csv.rowCount} xlsx=${xlsx.rowCount}`);

  // ---- S09 知识检索测试（1 个行动点 + 条件/返回条数/本地分页）----
  ui.searchTest.setKb(kbCode);
  ui.searchTest.setKeyword('供应商');
  const searched = act('S09 普通 RAG 检索', S09, 'actKbSearch');
  local('S09 命中同步文档的两个分块', S09, 'grdResult', ui.searchTest.state().total === 2 && ui.searchTest.state().retrievalMode === '普通 RAG' && ui.searchTest.state().degraded === false && ui.searchTest.state().hits.every((hit) => hit.docCode === syncedDocCode), `total=${ui.searchTest.state().total} mode=${ui.searchTest.state().retrievalMode ?? 'null'}`);
  local('S09 检索提示给出命中条数', S09, 'txtKeyword', searched.message === '检索完成：供应商，命中 2 条（普通 RAG）', searched.message);

  ui.searchTest.setGraphEnhanced(true);
  act('S09 图谱增强不可用降级普通 RAG', S09, 'actKbSearch');
  local('S09 降级原因逐字取自扩展点', S09, 'chkGraphEnhanced', ui.searchTest.state().degraded === true && ui.searchTest.state().degradeReason === GRAPH_ENHANCEMENT_PENDING_REASON && ui.searchTest.state().retrievalMode === '普通 RAG', `degradeReason=${ui.searchTest.state().degradeReason ?? 'null'}`);
  ui.searchTest.setGraphEnhanced(false);
  ui.searchTest.setDocType('PDF');
  act('S09 按文档类型过滤检索', S09, 'actKbSearch');
  local('S09 未索引的 PDF 文档无命中', S09, 'cboDocType', ui.searchTest.state().total === 0, `total=${ui.searchTest.state().total}`);
  ui.searchTest.setDocType(undefined);
  act('S09 清除类型过滤后重新检索', S09, 'actKbSearch');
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
  const flowMessages = { ...lastMessage };
  ui.kbList.select(kbCode);
  const disabled = act('S05 停用知识库触发 B-06', S05, 'actKbToggle').data as ToggleKnowledgeBaseView;
  local('LJ-07 只发事件且零计数（D4 未落地）', S05, 'grdList', disabled.kbStatus === '已停用' && disabled.invalidatedBindingCount === 0 && disabled.markedAppCodes.length === 0 && events.events.length === 1 && events.events[0]?.eventName === KNOWLEDGE_BASE_DISABLED && events.events[0]?.linkageRef === 'LJ-07', `events=${events.events.length} invalidated=${disabled.invalidatedBindingCount}`);
  act('S09 已停用知识库禁止检索', S09, 'actKbSearch', {}, { ok: false, code: ERROR_CODES.PRECONDITION_FAILED, message: '仅已启用的知识库可执行检索测试' });

  // ---- 权限拒绝：只读角色可装载界面，写操作被门禁拒绝且与 Host 同文案 ----
  const readOnlyGateway = createKnowledgeClientGateway(api, {
    actorId: 'kb-demo-readonly',
    roles: [],
    permissions: ['PERM-FUNC-06', 'PERM-FUNC-33', 'PERM-FUNC-07', 'PERM-Q-02'],
  });
  const readOnlyUi = createKnowledgeUiController(readOnlyGateway);
  const deniedActions: readonly (readonly [string, string])[] = [
    [S05, 'actKbToggle'],
    [S06, 'actDsSync'],
    [S07, 'actDocParse'],
    [S09, 'actKbSearch'],
  ];
  const deniedMessages = new Map<string, string>();
  for (const [screenId, actionId] of deniedActions) {
    const result = readOnlyUi.invoke(screenId, actionId);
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

  // ---- 行动点覆盖与渲染产物 ----
  const allActionIds = ui.screens.flatMap((screen) => screen.actions.map((action) => action.actionId));
  const missing = allActionIds.filter((actionId) => !covered.has(actionId));
  local('MU 17 个行动点全覆盖', 'all', 'actions', missing.length === 0 && allActionIds.length === 17, `covered=${covered.size}/${allActionIds.length} missing=${missing.join(',') || '无'}`);

  const permissions = gateway.actor.permissions;
  const kbState = ui.kbList.state();
  const dsState = ui.dataSourceList.state();
  const docState = ui.documentList.state();
  const queryState = ui.docQuery.state();
  const searchState = ui.searchTest.state();
  const states: Record<string, ScreenRenderState> = {
    [S05]: {
      permissions,
      rows: rowRecords(kbState.rows),
      total: kbState.total,
      page: kbState.page,
      pageSize: kbState.pageSize,
      totalPages: kbState.totalPages,
      selectedKey: kbState.selectedKbCode,
      dialogOpen: kbState.dialog !== undefined,
      values: kbState.dialog?.values ?? {},
      message: flowMessages[S05],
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
      message: flowMessages[S06],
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
      values: docState.dialog?.values ?? {},
      message: flowMessages[S07],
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
      message: flowMessages[S08],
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
      message: flowMessages[S09],
    },
  };
  const html = renderWorkspaceHtml(ui.screens, states);
  const declaredIds = ui.screens.flatMap((screen) => [
    ...screen.elements.map((element) => element.id),
    ...screen.actions.map((action) => action.actionId),
  ]);
  const missingInHtml = declaredIds.filter((id) => !html.includes(id));
  local('渲染产物含全部屏幕元素与行动点', 'all', 'render', missingInHtml.length === 0, `missing=${missingInHtml.join(',') || '无'}`);

  const htmlPath = join(outDir, 'kb-demo.html');
  const logPath = join(outDir, 'kb-demo.log');
  const reportPath = join(outDir, 'kb-demo-report.json');
  writeFileSync(htmlPath, html, 'utf8');
  const exportPaths = [csv, xlsx].map((view) => {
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
    logPath,
    reportPath,
    exportPaths,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}