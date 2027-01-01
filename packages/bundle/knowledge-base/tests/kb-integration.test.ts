import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  KNOWLEDGE_BASE_DISABLED,
  KNOWLEDGE_BASE_VOIDED,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_EXTRACTION_DEGRADED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  REP02_COLUMN_LABELS,
  REP02_EXPORT_FORMATS,
  REP02_RESULT_COLUMNS,
  type CordisContextLike,
  type DocExportView,
  type GraphQueryView,
  type KnowledgeBaseBindingView,
  type KnowledgeBaseDisabledEvent,
  type KnowledgeBaseView,
  type KnowledgeClientGateway,
  type KnowledgeDataSourceView,
  type ParseDocumentView,
  type ToolDefinitionLike,
  type UploadDocumentView,
  type VoidDocumentResultView,
  type VoidKnowledgeBaseView,
} from '@ontology-harness/contracts';
import {
  GRAPH_STORE_NOT_CONFIGURED_REASON,
  GRAPH_STORE_UNAVAILABLE_REASON,
  KNOWLEDGE_SERVICE_KEY,
  KnowledgeApi,
  LocalGraphStoreProvider,
  LocalIndexStore,
  LocalRetrievalProvider,
  LocalVectorIndexProvider,
  createKnowledgeClientGateway,
  createKnowledgePlugin,
  createJsonFileKnowledgeStore,
  createMemoryKnowledgeStore,
  type KnowledgePluginConfig,
  type KnowledgeStore,
} from '@ontology-harness/knowledge-base';
import {
  OntologyApi,
  OntologyModelQueryAdapter,
  PublishedReleaseExtractionSchemaAdapter,
  createMemoryStore,
  type ElementInput,
} from '@ontology-harness/ontology-modeling';
import {
  KNOWLEDGE_SCREENS,
  createKnowledgeUiController,
  failureOf,
  renderWorkspaceHtml,
  type KnowledgeUiController,
  type ScreenRenderState,
} from '@ontology-harness/ui-knowledge';

const KB_NAME = '供应商知识库';
const SUPPLIER_TEXT = '供应商准入要求包含资质证明与质量承诺。';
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

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** S-06 作废二次确认：首次只登记确认态不进 Host，同一选中行再次触发才提交 */
async function confirmThenVoid(
  ui: KnowledgeUiController,
  screenId: string,
  actionId: string,
): ReturnType<KnowledgeUiController['invoke']> {
  // 重选当前行撤销残留确认态（上一轮提交被守卫拒绝时会保留），保证每次提交都经过一次显式确认
  if (screenId === 'frmKbList') ui.kbList.select(ui.kbList.state().selectedKbCode);
  else ui.documentList.select(ui.documentList.state().selectedDocCode);
  const pending = await ui.invoke(screenId, actionId);
  expect(pending.ok).toBe(true);
  expect(pending.data).toBeUndefined();
  const message =
    screenId === 'frmKbList' ? ui.kbList.state().voidConfirmMessage : ui.documentList.state().voidConfirmMessage;
  expect(message).toContain('请再次点击「作废」确认');
  return await ui.invoke(screenId, actionId);
}

interface Harness {
  store: KnowledgeStore;
  api: KnowledgeApi;
  gateway: KnowledgeClientGateway;
  ui: KnowledgeUiController;
  tools: ToolDefinitionLike[];
  permissions: readonly string[];
  emitted: { eventName: string; payload: unknown }[];
}

/** 视图接口没有索引签名，渲染器按字段名取值，故转成开放记录 */
function rowRecords(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

/** 按组合包口径装载两个插件，再经 ctx 贡献的服务接线 Client 控制器 */
async function load(config: KnowledgePluginConfig = {}): Promise<Harness> {
  const store =
    config.store ??
    (config.dataFile === undefined
      ? createMemoryKnowledgeStore()
      : createJsonFileKnowledgeStore(config.dataFile));
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
  const ctx: CordisContextLike = {
    provide: (name, service) => provided.set(name, service),
    tools: { register: (tool) => tools.push(tool) },
    emit: (eventName, payload) => emitted.push({ eventName, payload }),
  };
  createKnowledgePlugin({ ...config, store }).apply(ctx);
  const api = provided.get(KNOWLEDGE_SERVICE_KEY) as KnowledgeApi;
  const gateway = createKnowledgeClientGateway(api, { actorId: 'kb-it', roles: ['ROLE-02', 'ROLE-AUTO-02'] });
  return {
    store,
    api,
    gateway,
    ui: await createKnowledgeUiController(gateway),
    tools,
    permissions: gateway.actor.permissions,
    emitted,
  };
}

function tool(harness: Harness, name: string): ToolDefinitionLike {
  const found = harness.tools.find((item) => item.name === name);
  if (!found) throw new Error(`工具未注册：${name}`);
  return found;
}

/** 建库 → 启用 → 建源 → 同步 → 解析，返回真实 Host 生成的业务编码 */
async function seedIndexed(harness: Harness): Promise<{ kbCode: string; dataSourceCode: string; docCode: string }> {
  const { ui } = harness;
  await ui.invoke('frmKbList', 'actKbAdd');
  ui.kbList.setDialogValue('kbName', KB_NAME);
  const kbCode = ((await ui.invoke('frmKbList', 'actKbSave')).data as { kbCode: string }).kbCode;
  ui.kbList.select(kbCode);
  await ui.invoke('frmKbList', 'actKbToggle');

  await ui.invoke('frmKbDataSourceList', 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  const dataSourceCode = ((await ui.invoke('frmKbDataSourceList', 'actDsSave')).data as KnowledgeDataSourceView).dataSourceCode;
  ui.dataSourceList.select(dataSourceCode);
  const synced = (await ui.invoke('frmKbDataSourceList', 'actDsSync')).data as { ingestedDocuments: { docCode: string }[] };
  const docCode = synced.ingestedDocuments[0]?.docCode ?? '';
  await ui.documentList.refresh();
  ui.documentList.select(docCode);
  await ui.invoke('frmKbDocumentList', 'actDocParse');
  return { kbCode, dataSourceCode, docCode };
}

describe('Client 控制器 ↔ 真实 Host 服务全链路（经组合包 ctx 贡献接线）', () => {
  it('建库→启用→建源→同步→解析后 Host 聚合与分块同步落地', async () => {
    const harness = await load();
    const { kbCode, docCode } = await seedIndexed(harness);
    const kb = harness.store.knowledgeBases.list().find((item) => item.kbCode === kbCode);
    const document = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(kb?.kbStatus).toBe('已启用');
    expect(kb?.documentCount).toBe(1);
    expect(kb?.indexedDocumentCount).toBe(1);
    expect(document?.docStatus).toBe('已索引');
    expect(document?.indexDocId).toBeTruthy();
    expect(harness.store.chunks.list()).toHaveLength(1);
    // 列表屏按屏缓存，跨屏改动后重新进入该屏才读到最新聚合
    await harness.ui.kbList.refresh();
    expect(harness.ui.kbList.state().rows[0]?.indexedDocumentCount).toBe(1);
  });

  it('kb_* 工具与界面共用同一仓储：工具查询与界面查询同口径', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    const viaTool = tool(harness, 'kb_document_query').handler({ kbCode }) as { total: number; summary: { indexedDocs: number } };
    const viaUi = (await harness.ui.invoke('frmKbDocQuery', 'actDocQuery')).data as { total: number; summary: { indexedDocs: number } };
    expect(viaTool.total).toBe(viaUi.total);
    expect(viaTool.summary.indexedDocs).toBe(viaUi.summary.indexedDocs);
    expect(viaTool.total).toBe(1);
  });

  it('工具入库的文档在界面列表与检索中同样可见', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    const uploaded = tool(harness, 'kb_document_upload').handler({
      kbCode,
      docName: '工具录入说明',
      docType: 'TXT',
      fileSource: 'tool://note.txt',
      fileSizeKb: 3,
      content: '供应商工具录入说明。',
    }) as UploadDocumentView;
    tool(harness, 'kb_document_parse').handler({ docCode: uploaded.document.docCode });
    tool(harness, 'kb_parse_task_run').handler({});
    await harness.ui.documentList.refresh();
    expect(harness.ui.documentList.state().total).toBe(2);
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    const searched = await harness.ui.invoke('frmKbSearchTest', 'actKbSearch');
    expect(searched.ok).toBe(true);
    expect(harness.ui.searchTest.state().total).toBe(2);
  });

  it('LJ-07 停用事件经 ctx.emit 发出，界面提示含真实零计数', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    harness.ui.kbList.select(kbCode);
    const toggled = await harness.ui.invoke('frmKbList', 'actKbToggle');
    expect(toggled.ok).toBe(true);
    expect(toggled.message).toContain('知识库已停用');
    expect(toggled.message).toContain('联动失效应用能力绑定 0 个');
    expect(harness.emitted).toHaveLength(1);
    expect(harness.emitted[0]?.eventName).toBe(KNOWLEDGE_BASE_DISABLED);
    const event = harness.emitted[0]?.payload as KnowledgeBaseDisabledEvent;
    expect(event.behaviorRef).toBe('B-06');
    expect(event.triggeredBy).toBe('FUNC-09');
    expect(event.linkageRef).toBe('LJ-07');
    expect(event.kbCode).toBe(kbCode);
  });
});

describe('Host DomainError 中文原文透传到界面（yaml violationMessage）', () => {
  it('REF-04 知识库名称长度', async () => {
    const { ui } = await load();
    await ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', 'x');
    expect(await ui.invoke('frmKbList', 'actKbSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REF_04,
      message: '知识库名称长度必须为 2～50 个字符',
    });
  });

  it('INV-20 同一知识库下数据源名称重复', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    await harness.ui.invoke('frmKbDataSourceList', 'actDsAdd');
    harness.ui.dataSourceList.setDialogValue('kbCode', kbCode);
    harness.ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
    harness.ui.dataSourceList.setDialogValue('accessType', '对象存储');
    harness.ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
    expect(await harness.ui.invoke('frmKbDataSourceList', 'actDsSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.INV_20,
      message: '同一知识库下数据源名称不可重复',
    });
    expect(harness.store.dataSources.list()).toHaveLength(1);
  });

  it('同步中单篇文档违反 REF-07 时整批回滚，界面统计不变', async () => {
    const harness = await load();
    await harness.ui.invoke('frmKbList', 'actKbAdd');
    harness.ui.kbList.setDialogValue('kbName', KB_NAME);
    const kbCode = ((await harness.ui.invoke('frmKbList', 'actKbSave')).data as { kbCode: string }).kbCode;
    await harness.ui.invoke('frmKbDataSourceList', 'actDsAdd');
    harness.ui.dataSourceList.setDialogValue('kbCode', kbCode);
    harness.ui.dataSourceList.setDialogValue('dataSourceName', '混合批次');
    harness.ui.dataSourceList.setDialogValue('accessType', 'API 拉取');
    harness.ui.dataSourceList.setDialogValue(
      'accessConfig',
      JSON.stringify({
        endpoint: 'https://example.invalid/api',
        documents: [
          { docName: '合法文档', docType: 'TXT', fileSource: 'api://ok.txt', fileSizeKb: 5, content: SUPPLIER_TEXT },
          { docName: '非法文档', docType: 'TXT', fileSource: 'api://bad.txt', fileSizeKb: 0 },
        ],
      }),
    );
    const dataSourceCode = ((await harness.ui.invoke('frmKbDataSourceList', 'actDsSave')).data as KnowledgeDataSourceView).dataSourceCode;
    harness.ui.dataSourceList.select(dataSourceCode);
    expect(await harness.ui.invoke('frmKbDataSourceList', 'actDsSync')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REF_07,
      message: '文件大小必须大于 0',
    });
    expect(harness.store.documents.list()).toHaveLength(0);
    expect(harness.store.knowledgeBases.list()[0]?.documentCount).toBe(0);
    expect(harness.ui.dataSourceList.state().rows[0]?.lastSyncTime).toBeUndefined();
  });

  it('解析失败不回滚录入：文档留在库内并可重新解析', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    await harness.ui.invoke('frmKbDocumentList', 'actDocUpload');
    harness.ui.documentList.setDialogValue('kbCode', kbCode);
    harness.ui.documentList.setDialogValue('docName', '远端扫描件');
    harness.ui.documentList.setDialogValue('docType', 'PDF');
    harness.ui.documentList.setDialogValue('fileSource', 'oss://kb-demo/scan.pdf');
    const uploaded = (await harness.ui.invoke('frmKbDocumentList', 'actDocSave', { fileSizeKb: 30 })).data as UploadDocumentView;
    harness.ui.documentList.select(uploaded.document.docCode);
    const first = (await harness.ui.invoke('frmKbDocumentList', 'actDocParse')).data as ParseDocumentView;
    expect(first.document.docStatus).toBe('解析失败');
    expect(first.document.parseFailureReason).toContain('未取到文档正文');
    expect(harness.store.documents.list()).toHaveLength(2);
    const second = (await harness.ui.invoke('frmKbDocumentList', 'actDocParse')).data as ParseDocumentView;
    expect(second.task.attemptCount).toBe(2);
    await harness.ui.kbList.refresh();
    expect(harness.ui.kbList.state().rows[0]?.documentCount).toBe(2);
  });

  it('仅已启用的知识库可检索，停用后界面原样透传前置提示', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    harness.ui.kbList.select(kbCode);
    await harness.ui.invoke('frmKbList', 'actKbToggle');
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    expect(await harness.ui.invoke('frmKbSearchTest', 'actKbSearch')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '仅已启用的知识库可执行检索测试',
    });
  });

  it('界面登记的非 JSON 接入配置在推送时归一化为中文错误，界面文案不含凭据明文', async () => {
    const harness = await load();
    const { ui, gateway } = harness;
    await ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', '推送观察库');
    const kbCode = ((await ui.invoke('frmKbList', 'actKbSave')).data as { kbCode: string }).kbCode;
    ui.kbList.select(kbCode);
    await ui.invoke('frmKbList', 'actKbToggle');

    const cases = [
      { name: 'k=v 推送通道', accessConfig: 'ingestKey=abc123', secret: 'abc123' },
      { name: '不可识别推送通道', accessConfig: 'some-opaque-config', secret: 'some-opaque-config' },
    ];
    for (const item of cases) {
      await ui.invoke('frmKbDataSourceList', 'actDsAdd');
      ui.dataSourceList.setDialogValue('kbCode', kbCode);
      ui.dataSourceList.setDialogValue('dataSourceName', item.name);
      ui.dataSourceList.setDialogValue('accessType', 'API 推送');
      ui.dataSourceList.setDialogValue('accessConfig', item.accessConfig);
      // 非 JSON 配置在登记侧是被接受的正常输入，缺陷只在推送时暴露
      const saved = await ui.invoke('frmKbDataSourceList', 'actDsSave');
      expect(saved.ok).toBe(true);
      const dataSourceCode = (saved.data as KnowledgeDataSourceView).dataSourceCode;
      let thrown: unknown;
      try {
        gateway.pushDocument({
          dataSourceCode,
          ingestKey: 'abc123',
          docName: '推送文档.txt',
          docType: 'TXT',
          fileSource: 'push://1',
          fileSizeKb: 3,
          content: SUPPLIER_TEXT,
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(DomainError);
      const result = failureOf('actDocPush', thrown);
      expect(result).toMatchObject({
        ok: false,
        code: ERROR_CODES.CREDENTIAL_INVALID,
        message: '数据源接入配置不是合法 JSON，无法推送文档',
      });
      expect(result.message).not.toContain(item.secret);
    }
    expect(harness.store.documents.list()).toHaveLength(0);
    await ui.kbList.refresh();
    expect(ui.kbList.state().rows[0]?.documentCount).toBe(0);
  });
});

describe('凭据边界与 REP-02 增补口径经界面可用', () => {
  it('接入配置只以脱敏字段离开 Host，仓储内是可解密密文', async () => {
    const harness = await load();
    const { dataSourceCode } = await seedIndexed(harness);
    const view = harness.ui.dataSourceList.state().rows.find((row) => row.dataSourceCode === dataSourceCode);
    expect(view?.accessConfigMasked).toContain('"token":"***"');
    expect(view?.accessConfigMasked).not.toContain(PLACEHOLDER_TOKEN);
    expect(JSON.stringify(view)).not.toContain(PLACEHOLDER_TOKEN);
    const record = harness.store.dataSources.list()[0];
    expect(record?.accessConfigCipher).not.toContain(PLACEHOLDER_TOKEN);
    expect(record?.accessConfigCipher.split('.')).toHaveLength(3);
  });

  it('编辑未改接入配置时保留原密文，改动后重新加密', async () => {
    const harness = await load();
    const { dataSourceCode } = await seedIndexed(harness);
    const before = harness.store.dataSources.list()[0]?.accessConfigCipher;
    harness.ui.dataSourceList.select(dataSourceCode);
    await harness.ui.invoke('frmKbDataSourceList', 'actDsEdit');
    expect((await harness.ui.invoke('frmKbDataSourceList', 'actDsSave')).ok).toBe(true);
    expect(harness.store.dataSources.list()[0]?.accessConfigCipher).toBe(before);
    await harness.ui.invoke('frmKbDataSourceList', 'actDsEdit');
    harness.ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
    expect((await harness.ui.invoke('frmKbDataSourceList', 'actDsSave')).ok).toBe(true);
    expect(harness.store.dataSources.list()[0]?.accessConfigCipher).not.toBe(before);
  });

  it('CSV 导出真实字节：BOM + 11 列中文表头逐字取自 REP-02 契约', async () => {
    const harness = await load();
    await seedIndexed(harness);
    harness.ui.docQuery.setExportFormat('CSV');
    const exported = (await harness.ui.invoke('frmKbDocQuery', 'actDocQueryExport')).data as DocExportView;
    expect([...exported.content.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = Buffer.from(exported.content).toString('utf8').slice(1);
    const [header, firstRow] = text.split('\r\n');
    expect(header).toBe(REP02_RESULT_COLUMNS.map((column) => REP02_COLUMN_LABELS[column]).join(','));
    expect(firstRow).toContain('供应商准入制度');
    expect(firstRow).toContain('已索引');
    expect(exported.rowCount).toBe(1);
    expect(exported.mimeType).toBe(REP02_EXPORT_FORMATS.find((item) => item.format === 'CSV')?.mimeType);
  });

  it('XLSX 导出是真实 OOXML 包，行数与查询总数一致', async () => {
    const harness = await load();
    await seedIndexed(harness);
    harness.ui.docQuery.setExportFormat('XLSX');
    const exported = (await harness.ui.invoke('frmKbDocQuery', 'actDocQueryExport')).data as DocExportView;
    expect([...exported.content.subarray(0, 2)]).toEqual([0x50, 0x4b]);
    expect(exported.fileName.endsWith('.xlsx')).toBe(true);
    expect(exported.rowCount).toBe(1);
    expect(exported.mimeType).toBe(REP02_EXPORT_FORMATS.find((item) => item.format === 'XLSX')?.mimeType);
  });
});

describe('JSON 文件仓储与渲染产物', () => {
  it('组合包 dataFile 落盘后重新装载，界面仍读到同一批数据', async () => {
    const dataFile = join(tempDir('kb-store-'), 'knowledge-base.json');
    const credentialSecret = randomBytes(16).toString('hex');
    const first = await load({ dataFile, credentialSecret });
    const { kbCode } = await seedIndexed(first);
    expect(existsSync(dataFile)).toBe(true);
    expect(JSON.parse(readFileSync(dataFile, 'utf8'))).toHaveProperty('knowledgeBases');

    const second = await load({ dataFile, credentialSecret });
    expect(second.ui.kbList.state().rows.map((row) => row.kbCode)).toContain(kbCode);
    expect(second.ui.documentList.state().total).toBe(1);
    expect(second.ui.dataSourceList.state().rows[0]?.accessConfigMasked).toContain('"token":"***"');
  });

  it('六屏 HTML 取自真实 Host 状态，含逐字 MU 布局与全部行动点', async () => {
    const harness = await load();
    const { kbCode } = await seedIndexed(harness);
    await harness.ui.invoke('frmKbDocQuery', 'actDocQuery');
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    await harness.ui.invoke('frmKbSearchTest', 'actKbSearch');

    const permissions = harness.permissions;
    const states: Record<string, ScreenRenderState> = {};
    for (const screen of KNOWLEDGE_SCREENS) {
      states[screen.screenId] = { permissions };
    }
    const kbState = harness.ui.kbList.state();
    const queryState = harness.ui.docQuery.state();
    const searchState = harness.ui.searchTest.state();
    await harness.ui.dataSourceList.refresh();
    await harness.ui.documentList.refresh();
    const dsState = harness.ui.dataSourceList.state();
    const docState = harness.ui.documentList.state();
    states['frmKbList'] = {
      permissions,
      rows: rowRecords(kbState.rows),
      total: kbState.total,
      selectedKey: kbState.selectedKbCode,
    };
    states['frmKbDataSourceList'] = {
      permissions,
      rows: rowRecords(dsState.rows),
      total: dsState.total,
      selectedKey: dsState.selectedDataSourceCode,
    };
    states['frmKbDocumentList'] = {
      permissions,
      rows: rowRecords(docState.rows),
      total: docState.total,
      selectedKey: docState.selectedDocCode,
    };
    states['frmKbDocQuery'] = {
      permissions,
      rows: rowRecords(queryState.rows),
      total: queryState.total,
      summary: { ...queryState.summary },
    };
    states['frmKbSearchTest'] = {
      permissions,
      rows: rowRecords(searchState.rows),
      total: searchState.total,
    };
    const html = renderWorkspaceHtml(KNOWLEDGE_SCREENS, states);
    expect(html).toContain(KB_NAME);
    expect(html).toContain('供应商准入制度');
    for (const screen of KNOWLEDGE_SCREENS) {
      expect(html).toContain(screen.layout);
      expect(html).toContain(`data-screen-id="${screen.screenId}"`);
      for (const action of screen.actions) expect(html).toContain(`data-action-id="${action.actionId}"`);
    }
  });
});

const ABOX_MODEL_NAME = '供应链本体';
/** 标注行必须整行落在同一分块，故 ABox 组合把分块上限放大到 200 */
const ABOX_CHUNK_SIZE = 200;
const ABOX_ELEMENTS: ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型', enabledStatus: '启用' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性', enabledStatus: '启用' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性', enabledStatus: '启用' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料', enabledStatus: '启用' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约', enabledStatus: '启用' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称', enabledStatus: '启用' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签', enabledStatus: '启用' },
];
const ABOX_DOC_TEXT = [
  '[对象] Supplier | ACME 供应商 | supplierName=ACME 供应商',
  '[对象] Material | 螺栓 | materialCode=M8',
  '[链接] supplies | Supplier:ACME 供应商 -> Material:螺栓',
].join('\n');
const ISOLATED_DOC_TEXT = [
  '[对象] Supplier | 宏远供应商 | supplierName=宏远供应商',
  '宏远供应商供应螺栓类物料，资质等级=B级。',
].join('\n');

interface AboxHarness extends Harness {
  graphStore: LocalGraphStoreProvider;
  bindings: { set(items: readonly KnowledgeBaseBindingView[]): void };
  modelCode: string;
  releaseCode: string;
}

/** 组合根装配 D1 发布版本端口 + 图存储：两个 Host 包只经组合包相遇，不互相依赖 */
async function loadAbox(): Promise<AboxHarness> {
  const ontologyStore = createMemoryStore();
  const ontologyApi = new OntologyApi(ontologyStore);
  const modelActor = { actorId: 'kb-it', roles: ['ROLE-01'] };
  const model = ontologyApi.createModel(modelActor, {
    modelName: ABOX_MODEL_NAME,
    businessDomain: '供应链',
    elementDefinitions: ABOX_ELEMENTS,
  });
  ontologyApi.validateModel(modelActor, { modelCode: model.modelCode });
  const published = ontologyApi.publishModel(modelActor, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });

  const store = createMemoryKnowledgeStore();
  const indexStore = new LocalIndexStore();
  const docType = (docCode: string) =>
    store.documents.list().find((doc) => doc.docCode === docCode)?.docType;
  const graphStore = new LocalGraphStoreProvider(indexStore, docType);
  let bindings: readonly KnowledgeBaseBindingView[] = [];
  const harness = await load({
    store,
    indexProvider: new LocalVectorIndexProvider(indexStore),
    retrievalProvider: new LocalRetrievalProvider(indexStore, docType),
    graphStoreProvider: graphStore,
    extractionSchemaPort: new PublishedReleaseExtractionSchemaAdapter(ontologyStore),
    ontologyModelQueryPort: new OntologyModelQueryAdapter(ontologyStore),
    agentAppBindingQueryPort: {
      listKnowledgeBaseBindings: (kbCode) => bindings.filter((item) => item.bindingTargetKey === kbCode),
    },
    chunkOptions: { chunkSize: ABOX_CHUNK_SIZE },
  });
  return {
    ...harness,
    graphStore,
    bindings: { set: (items) => { bindings = [...items]; } },
    modelCode: model.modelCode,
    releaseCode: published.release.releaseCode,
  };
}

async function seedAboxKb(harness: AboxHarness): Promise<string> {
  const { ui } = harness;
  await ui.invoke('frmKbList', 'actKbAdd');
  ui.kbList.setDialogValue('kbName', KB_NAME);
  ui.kbList.setDialogValue('ontologyEnabled', '启用');
  ui.kbList.setDialogValue('ontologyModelCode', harness.modelCode);
  const kbCode = ((await ui.invoke('frmKbList', 'actKbSave')).data as KnowledgeBaseView).kbCode;
  ui.kbList.select(kbCode);
  await ui.invoke('frmKbList', 'actKbToggle');
  return kbCode;
}

async function parseAboxDoc(harness: AboxHarness, kbCode: string, docName: string, content: string): Promise<ParseDocumentView> {
  const { ui } = harness;
  await ui.invoke('frmKbDocumentList', 'actDocUpload');
  ui.documentList.setDialogValue('kbCode', kbCode);
  ui.documentList.setDialogValue('docName', docName);
  ui.documentList.setDialogValue('docType', 'MARKDOWN');
  ui.documentList.setDialogValue('fileSource', 'manual://abox.md');
  const uploaded = (await ui.invoke('frmKbDocumentList', 'actDocSave', { fileSizeKb: 12, content })).data as UploadDocumentView;
  ui.documentList.select(uploaded.document.docCode);
  return (await ui.invoke('frmKbDocumentList', 'actDocParse')).data as ParseDocumentView;
}

describe('ABox 抽取链经组合包配置接线（D1 发布版本端口 + 本体图存储）', () => {
  it('解析即触发 B-09/B-10：实例落库、图谱投影，S10 与工具同口径', async () => {
    const harness = await loadAbox();
    const kbCode = await seedAboxKb(harness);
    const parsed = await parseAboxDoc(harness, kbCode, '供应商准入制度（本体标注）', ABOX_DOC_TEXT);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask?.taskStatus).toBe('成功');
    expect(parsed.extractionTask?.objectCount).toBe(2);
    expect(parsed.extractionTask?.linkCount).toBe(1);
    expect(parsed.extractionTask?.releaseCode).toBe(harness.releaseCode);
    expect(parsed.extractionTask?.skipReason).toBeUndefined();
    expect(harness.store.objectInstances.list()).toHaveLength(2);
    expect(harness.store.linkInstances.list()).toHaveLength(1);
    expect(harness.graphStore.listObjects(kbCode)).toHaveLength(2);
    expect(harness.graphStore.listLinks(kbCode)).toHaveLength(1);

    const queried = (await harness.ui.invoke('frmOntologyGraphQuery', 'actGraphQuery')).data as GraphQueryView;
    expect(queried.total).toBe(2);
    expect(queried.summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
    expect(queried.rows.every((row) => row.modelName === ABOX_MODEL_NAME)).toBe(true);
    expect(queried.links[0]?.linkTypeKey).toBe('supplies');
    const viaTool = tool(harness, 'kb_graph_query').handler({ kbCode }) as GraphQueryView;
    expect(viaTool.total).toBe(queried.total);
    expect(viaTool.summary).toEqual(queried.summary);

    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('ACME');
    await harness.ui.invoke('frmKbSearchTest', 'actKbSearch');
    const normalHits = harness.ui.searchTest.state().total;
    harness.ui.searchTest.setGraphEnhanced(true);
    const enhanced = await harness.ui.invoke('frmKbSearchTest', 'actKbSearch');
    expect(enhanced.message).toContain('（本体图谱增强）');
    expect(harness.ui.searchTest.state().degraded).toBe(false);
    expect(harness.ui.searchTest.state().total).toBeGreaterThanOrEqual(normalHits);
  });

  it('图存储故障只降级图谱投影，解析索引与增强检索不被阻塞', async () => {
    const harness = await loadAbox();
    const kbCode = await seedAboxKb(harness);
    harness.graphStore.setAvailable(false);
    const parsed = await parseAboxDoc(harness, kbCode, '宏远供应商资质', ISOLATED_DOC_TEXT);
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask?.taskStatus).toBe('成功');
    expect(parsed.extractionTask?.objectCount).toBe(1);
    expect(parsed.extractionTask?.skipReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(harness.store.objectInstances.list()).toHaveLength(1);
    expect(harness.graphStore.listObjects(kbCode)).toHaveLength(0);
    expect(harness.emitted.map((item) => item.eventName)).toContain(ONTOLOGY_EXTRACTION_DEGRADED);

    harness.graphStore.setAvailable(true);
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('宏远');
    harness.ui.searchTest.setGraphEnhanced(true);
    expect((await harness.ui.invoke('frmKbSearchTest', 'actKbSearch')).ok).toBe(true);
    expect(harness.ui.searchTest.state().retrievalMode).toBe('本体图谱增强');
    expect(harness.ui.searchTest.state().degraded).toBe(false);
  });

  it('FUNC-29 作废联动 B-12/B-11，INV-18 保留其他来源实例', async () => {
    const harness = await loadAbox();
    const kbCode = await seedAboxKb(harness);
    const annotated = await parseAboxDoc(harness, kbCode, '供应商准入制度（本体标注）', ABOX_DOC_TEXT);
    await parseAboxDoc(harness, kbCode, '宏远供应商资质', ISOLATED_DOC_TEXT);
    harness.ui.documentList.select(annotated.document.docCode);
    const voided = (await confirmThenVoid(harness.ui, 'frmKbDocumentList', 'actDocVoid')).data as VoidDocumentResultView;
    expect(voided.document.docStatus).toBe('已作废');
    expect(voided.document.indexDocId).toBeUndefined();
    expect(voided.task.taskStatus).toBe('成功');
    expect(voided.task.skipReason).toBeUndefined();
    expect(voided.invalidatedObjectCount).toBe(2);
    expect(voided.invalidatedLinkCount).toBe(1);
    expect(voided.documentCount).toBe(1);
    expect(voided.indexedDocumentCount).toBe(1);
    expect(
      harness.store.objectInstances.list().filter((item) => item.objectStatus === '有效').map((item) => item.canonicalName),
    ).toEqual(['宏远供应商']);
    // 图镜像是 upsert-only：本文档来源的节点转失效，隔离文档的节点仍保持有效
    const nodes = harness.graphStore.listObjects(kbCode);
    expect(
      nodes
        .filter((node) => node.sourceDocCode === annotated.document.docCode)
        .every((node) => node.objectStatus === '失效'),
    ).toBe(true);
    expect(nodes.find((node) => node.canonicalName === '宏远供应商')?.objectStatus).toBe('有效');
    expect(harness.graphStore.listLinks(kbCode).every((edge) => edge.linkStatus === '失效')).toBe(true);
    expect(harness.emitted.map((item) => item.eventName)).toContain(KNOWLEDGE_DOCUMENT_VOIDED);

    harness.ui.ontologyGraphQuery.setCondition('objectStatus', '有效');
    const valid = (await harness.ui.invoke('frmOntologyGraphQuery', 'actGraphQuery')).data as GraphQueryView;
    expect(valid.total).toBe(1);
    expect(valid.summary).toEqual({ objectInstanceCount: 1, validLinkInstanceCount: 0 });
  });

  it('R-01 有效绑定阻止 FUNC-10，解除后级联作废并发出 LJ-11 事件', async () => {
    const harness = await loadAbox();
    const kbCode = await seedAboxKb(harness);
    await parseAboxDoc(harness, kbCode, '供应商准入制度（本体标注）', ABOX_DOC_TEXT);
    harness.ui.kbList.select(kbCode);
    await harness.ui.invoke('frmKbList', 'actKbToggle');
    harness.bindings.set([
      { bindingType: '知识库', bindingTargetKey: kbCode, bindingStatus: '有效', appCode: 'APP-IT', appStatus: '已发布', refHealthStatus: '正常' },
    ]);
    const blocked = await confirmThenVoid(harness.ui, 'frmKbList', 'actKbVoid');
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(blocked.message).toBe('请先解除应用能力绑定或重新发布应用后再作废知识库');
    expect(harness.store.knowledgeBases.list()[0]?.kbStatus).toBe('已停用');
    expect(harness.store.objectInstances.list().every((item) => item.objectStatus === '有效')).toBe(true);

    harness.bindings.set([]);
    const voided = (await confirmThenVoid(harness.ui, 'frmKbList', 'actKbVoid')).data as VoidKnowledgeBaseView;
    expect(voided.kbStatus).toBe('已作废');
    expect(voided.voidedDocumentCount).toBe(1);
    expect(voided.invalidatedObjectCount).toBe(2);
    expect(voided.invalidatedLinkCount).toBe(1);
    expect(harness.store.documents.list().every((item) => item.docStatus === '已作废')).toBe(true);
    expect(harness.store.dataSources.list()).toHaveLength(0);
    const emitted = harness.emitted.map((item) => item.eventName);
    expect(emitted).toContain(ONTOLOGY_INSTANCES_INVALIDATED);
    expect(emitted).toContain(KNOWLEDGE_BASE_VOIDED);
  });

  it('缺省插件配置保持纯解析索引：R-05 跳过抽取，作废记录未装配图存储', async () => {
    const harness = await load();
    const { docCode } = await seedIndexed(harness);
    const skipped = harness.store.extractionTasks.list()[0];
    expect(skipped?.taskStatus).toBe('成功');
    expect(skipped?.objectCount).toBe(0);
    expect(skipped?.skipReason).toContain('知识库本体抽取条件校验不通过');
    expect(harness.store.objectInstances.list()).toHaveLength(0);

    harness.ui.documentList.select(docCode);
    const voided = (await confirmThenVoid(harness.ui, 'frmKbDocumentList', 'actDocVoid')).data as VoidDocumentResultView;
    expect(voided.document.docStatus).toBe('已作废');
    expect(voided.invalidatedObjectCount).toBe(0);
    expect(voided.invalidatedLinkCount).toBe(0);
    expect(voided.task.skipReason).toBe(GRAPH_STORE_NOT_CONFIGURED_REASON);
    expect(() =>
      tool(harness, 'kb_extraction_task_run').handler({ extractionTaskId: skipped?.extractionTaskId ?? '' }),
    ).toThrowError('本体抽取任务不处于待执行状态');
  });
});
