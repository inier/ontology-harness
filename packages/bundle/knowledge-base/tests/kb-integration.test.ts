import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  KNOWLEDGE_BASE_DISABLED,
  REP02_COLUMN_LABELS,
  REP02_EXPORT_FORMATS,
  REP02_RESULT_COLUMNS,
  type CordisContextLike,
  type DocExportView,
  type KnowledgeBaseDisabledEvent,
  type KnowledgeClientGateway,
  type KnowledgeDataSourceView,
  type ParseDocumentView,
  type ToolDefinitionLike,
  type UploadDocumentView,
} from '@ontology-harness/contracts';
import {
  KNOWLEDGE_SERVICE_KEY,
  KnowledgeApi,
  createKnowledgeClientGateway,
  createKnowledgePlugin,
  createJsonFileKnowledgeStore,
  createMemoryKnowledgeStore,
  type KnowledgePluginConfig,
  type KnowledgeStore,
} from '@ontology-harness/knowledge-base';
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
function load(config: KnowledgePluginConfig = {}): Harness {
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
    ui: createKnowledgeUiController(gateway),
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
function seedIndexed(harness: Harness): { kbCode: string; dataSourceCode: string; docCode: string } {
  const { ui } = harness;
  ui.invoke('frmKbList', 'actKbAdd');
  ui.kbList.setDialogValue('kbName', KB_NAME);
  const kbCode = (ui.invoke('frmKbList', 'actKbSave').data as { kbCode: string }).kbCode;
  ui.kbList.select(kbCode);
  ui.invoke('frmKbList', 'actKbToggle');

  ui.invoke('frmKbDataSourceList', 'actDsAdd');
  ui.dataSourceList.setDialogValue('kbCode', kbCode);
  ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
  ui.dataSourceList.setDialogValue('accessType', '对象存储');
  ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
  const dataSourceCode = (ui.invoke('frmKbDataSourceList', 'actDsSave').data as KnowledgeDataSourceView).dataSourceCode;
  ui.dataSourceList.select(dataSourceCode);
  const synced = ui.invoke('frmKbDataSourceList', 'actDsSync').data as { ingestedDocuments: { docCode: string }[] };
  const docCode = synced.ingestedDocuments[0]?.docCode ?? '';
  ui.documentList.refresh();
  ui.documentList.select(docCode);
  ui.invoke('frmKbDocumentList', 'actDocParse');
  return { kbCode, dataSourceCode, docCode };
}

describe('Client 控制器 ↔ 真实 Host 服务全链路（经组合包 ctx 贡献接线）', () => {
  it('建库→启用→建源→同步→解析后 Host 聚合与分块同步落地', () => {
    const harness = load();
    const { kbCode, docCode } = seedIndexed(harness);
    const kb = harness.store.knowledgeBases.list().find((item) => item.kbCode === kbCode);
    const document = harness.store.documents.list().find((item) => item.docCode === docCode);
    expect(kb?.kbStatus).toBe('已启用');
    expect(kb?.documentCount).toBe(1);
    expect(kb?.indexedDocumentCount).toBe(1);
    expect(document?.docStatus).toBe('已索引');
    expect(document?.indexDocId).toBeTruthy();
    expect(harness.store.chunks.list()).toHaveLength(1);
    // 列表屏按屏缓存，跨屏改动后重新进入该屏才读到最新聚合
    harness.ui.kbList.refresh();
    expect(harness.ui.kbList.state().rows[0]?.indexedDocumentCount).toBe(1);
  });

  it('kb_* 工具与界面共用同一仓储：工具查询与界面查询同口径', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    const viaTool = tool(harness, 'kb_document_query').handler({ kbCode }) as { total: number; summary: { indexedDocs: number } };
    const viaUi = harness.ui.invoke('frmKbDocQuery', 'actDocQuery').data as { total: number; summary: { indexedDocs: number } };
    expect(viaTool.total).toBe(viaUi.total);
    expect(viaTool.summary.indexedDocs).toBe(viaUi.summary.indexedDocs);
    expect(viaTool.total).toBe(1);
  });

  it('工具入库的文档在界面列表与检索中同样可见', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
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
    harness.ui.documentList.refresh();
    expect(harness.ui.documentList.state().total).toBe(2);
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    const searched = harness.ui.invoke('frmKbSearchTest', 'actKbSearch');
    expect(searched.ok).toBe(true);
    expect(harness.ui.searchTest.state().total).toBe(2);
  });

  it('LJ-07 停用事件经 ctx.emit 发出，界面提示含真实零计数', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    harness.ui.kbList.select(kbCode);
    const toggled = harness.ui.invoke('frmKbList', 'actKbToggle');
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
  it('REF-04 知识库名称长度', () => {
    const { ui } = load();
    ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', 'x');
    expect(ui.invoke('frmKbList', 'actKbSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REF_04,
      message: '知识库名称长度必须为 2～50 个字符',
    });
  });

  it('INV-20 同一知识库下数据源名称重复', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    harness.ui.invoke('frmKbDataSourceList', 'actDsAdd');
    harness.ui.dataSourceList.setDialogValue('kbCode', kbCode);
    harness.ui.dataSourceList.setDialogValue('dataSourceName', '制度文件库');
    harness.ui.dataSourceList.setDialogValue('accessType', '对象存储');
    harness.ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
    expect(harness.ui.invoke('frmKbDataSourceList', 'actDsSave')).toMatchObject({
      ok: false,
      code: ERROR_CODES.INV_20,
      message: '同一知识库下数据源名称不可重复',
    });
    expect(harness.store.dataSources.list()).toHaveLength(1);
  });

  it('同步中单篇文档违反 REF-07 时整批回滚，界面统计不变', () => {
    const harness = load();
    harness.ui.invoke('frmKbList', 'actKbAdd');
    harness.ui.kbList.setDialogValue('kbName', KB_NAME);
    const kbCode = (harness.ui.invoke('frmKbList', 'actKbSave').data as { kbCode: string }).kbCode;
    harness.ui.invoke('frmKbDataSourceList', 'actDsAdd');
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
    const dataSourceCode = (harness.ui.invoke('frmKbDataSourceList', 'actDsSave').data as KnowledgeDataSourceView).dataSourceCode;
    harness.ui.dataSourceList.select(dataSourceCode);
    expect(harness.ui.invoke('frmKbDataSourceList', 'actDsSync')).toMatchObject({
      ok: false,
      code: ERROR_CODES.REF_07,
      message: '文件大小必须大于 0',
    });
    expect(harness.store.documents.list()).toHaveLength(0);
    expect(harness.store.knowledgeBases.list()[0]?.documentCount).toBe(0);
    expect(harness.ui.dataSourceList.state().rows[0]?.lastSyncTime).toBeUndefined();
  });

  it('解析失败不回滚录入：文档留在库内并可重新解析', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    harness.ui.invoke('frmKbDocumentList', 'actDocUpload');
    harness.ui.documentList.setDialogValue('kbCode', kbCode);
    harness.ui.documentList.setDialogValue('docName', '远端扫描件');
    harness.ui.documentList.setDialogValue('docType', 'PDF');
    harness.ui.documentList.setDialogValue('fileSource', 'oss://kb-demo/scan.pdf');
    const uploaded = harness.ui.invoke('frmKbDocumentList', 'actDocSave', { fileSizeKb: 30 }).data as UploadDocumentView;
    harness.ui.documentList.select(uploaded.document.docCode);
    const first = harness.ui.invoke('frmKbDocumentList', 'actDocParse').data as ParseDocumentView;
    expect(first.document.docStatus).toBe('解析失败');
    expect(first.document.parseFailureReason).toContain('未取到文档正文');
    expect(harness.store.documents.list()).toHaveLength(2);
    const second = harness.ui.invoke('frmKbDocumentList', 'actDocParse').data as ParseDocumentView;
    expect(second.task.attemptCount).toBe(2);
    harness.ui.kbList.refresh();
    expect(harness.ui.kbList.state().rows[0]?.documentCount).toBe(2);
  });

  it('仅已启用的知识库可检索，停用后界面原样透传前置提示', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    harness.ui.kbList.select(kbCode);
    harness.ui.invoke('frmKbList', 'actKbToggle');
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    expect(harness.ui.invoke('frmKbSearchTest', 'actKbSearch')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '仅已启用的知识库可执行检索测试',
    });
  });

  it('界面登记的非 JSON 接入配置在推送时归一化为中文错误，界面文案不含凭据明文', () => {
    const harness = load();
    const { ui, gateway } = harness;
    ui.invoke('frmKbList', 'actKbAdd');
    ui.kbList.setDialogValue('kbName', '推送观察库');
    const kbCode = (ui.invoke('frmKbList', 'actKbSave').data as { kbCode: string }).kbCode;
    ui.kbList.select(kbCode);
    ui.invoke('frmKbList', 'actKbToggle');

    const cases = [
      { name: 'k=v 推送通道', accessConfig: 'ingestKey=abc123', secret: 'abc123' },
      { name: '不可识别推送通道', accessConfig: 'some-opaque-config', secret: 'some-opaque-config' },
    ];
    for (const item of cases) {
      ui.invoke('frmKbDataSourceList', 'actDsAdd');
      ui.dataSourceList.setDialogValue('kbCode', kbCode);
      ui.dataSourceList.setDialogValue('dataSourceName', item.name);
      ui.dataSourceList.setDialogValue('accessType', 'API 推送');
      ui.dataSourceList.setDialogValue('accessConfig', item.accessConfig);
      // 非 JSON 配置在登记侧是被接受的正常输入，缺陷只在推送时暴露
      const saved = ui.invoke('frmKbDataSourceList', 'actDsSave');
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
    ui.kbList.refresh();
    expect(ui.kbList.state().rows[0]?.documentCount).toBe(0);
  });
});

describe('凭据边界与 REP-02 增补口径经界面可用', () => {
  it('接入配置只以脱敏字段离开 Host，仓储内是可解密密文', () => {
    const harness = load();
    const { dataSourceCode } = seedIndexed(harness);
    const view = harness.ui.dataSourceList.state().rows.find((row) => row.dataSourceCode === dataSourceCode);
    expect(view?.accessConfigMasked).toContain('"token":"***"');
    expect(view?.accessConfigMasked).not.toContain(PLACEHOLDER_TOKEN);
    expect(JSON.stringify(view)).not.toContain(PLACEHOLDER_TOKEN);
    const record = harness.store.dataSources.list()[0];
    expect(record?.accessConfigCipher).not.toContain(PLACEHOLDER_TOKEN);
    expect(record?.accessConfigCipher.split('.')).toHaveLength(3);
  });

  it('编辑未改接入配置时保留原密文，改动后重新加密', () => {
    const harness = load();
    const { dataSourceCode } = seedIndexed(harness);
    const before = harness.store.dataSources.list()[0]?.accessConfigCipher;
    harness.ui.dataSourceList.select(dataSourceCode);
    harness.ui.invoke('frmKbDataSourceList', 'actDsEdit');
    expect(harness.ui.invoke('frmKbDataSourceList', 'actDsSave').ok).toBe(true);
    expect(harness.store.dataSources.list()[0]?.accessConfigCipher).toBe(before);
    harness.ui.invoke('frmKbDataSourceList', 'actDsEdit');
    harness.ui.dataSourceList.setDialogValue('accessConfig', ACCESS_CONFIG);
    expect(harness.ui.invoke('frmKbDataSourceList', 'actDsSave').ok).toBe(true);
    expect(harness.store.dataSources.list()[0]?.accessConfigCipher).not.toBe(before);
  });

  it('CSV 导出真实字节：BOM + 11 列中文表头逐字取自 REP-02 契约', () => {
    const harness = load();
    seedIndexed(harness);
    harness.ui.docQuery.setExportFormat('CSV');
    const exported = harness.ui.invoke('frmKbDocQuery', 'actDocQueryExport').data as DocExportView;
    expect([...exported.content.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = Buffer.from(exported.content).toString('utf8').slice(1);
    const [header, firstRow] = text.split('\r\n');
    expect(header).toBe(REP02_RESULT_COLUMNS.map((column) => REP02_COLUMN_LABELS[column]).join(','));
    expect(firstRow).toContain('供应商准入制度');
    expect(firstRow).toContain('已索引');
    expect(exported.rowCount).toBe(1);
    expect(exported.mimeType).toBe(REP02_EXPORT_FORMATS.find((item) => item.format === 'CSV')?.mimeType);
  });

  it('XLSX 导出是真实 OOXML 包，行数与查询总数一致', () => {
    const harness = load();
    seedIndexed(harness);
    harness.ui.docQuery.setExportFormat('XLSX');
    const exported = harness.ui.invoke('frmKbDocQuery', 'actDocQueryExport').data as DocExportView;
    expect([...exported.content.subarray(0, 2)]).toEqual([0x50, 0x4b]);
    expect(exported.fileName.endsWith('.xlsx')).toBe(true);
    expect(exported.rowCount).toBe(1);
    expect(exported.mimeType).toBe(REP02_EXPORT_FORMATS.find((item) => item.format === 'XLSX')?.mimeType);
  });
});

describe('JSON 文件仓储与渲染产物', () => {
  it('组合包 dataFile 落盘后重新装载，界面仍读到同一批数据', () => {
    const dataFile = join(tempDir('kb-store-'), 'knowledge-base.json');
    const credentialSecret = randomBytes(16).toString('hex');
    const first = load({ dataFile, credentialSecret });
    const { kbCode } = seedIndexed(first);
    expect(existsSync(dataFile)).toBe(true);
    expect(JSON.parse(readFileSync(dataFile, 'utf8'))).toHaveProperty('knowledgeBases');

    const second = load({ dataFile, credentialSecret });
    expect(second.ui.kbList.state().rows.map((row) => row.kbCode)).toContain(kbCode);
    expect(second.ui.documentList.state().total).toBe(1);
    expect(second.ui.dataSourceList.state().rows[0]?.accessConfigMasked).toContain('"token":"***"');
  });

  it('五屏 HTML 取自真实 Host 状态，含逐字 MU 布局与全部行动点', () => {
    const harness = load();
    const { kbCode } = seedIndexed(harness);
    harness.ui.invoke('frmKbDocQuery', 'actDocQuery');
    harness.ui.searchTest.setKb(kbCode);
    harness.ui.searchTest.setKeyword('供应商');
    harness.ui.invoke('frmKbSearchTest', 'actKbSearch');

    const permissions = harness.permissions;
    const states: Record<string, ScreenRenderState> = {};
    for (const screen of KNOWLEDGE_SCREENS) {
      states[screen.screenId] = { permissions };
    }
    const kbState = harness.ui.kbList.state();
    const queryState = harness.ui.docQuery.state();
    const searchState = harness.ui.searchTest.state();
    harness.ui.dataSourceList.refresh();
    harness.ui.documentList.refresh();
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