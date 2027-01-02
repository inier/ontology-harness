import { describe, expect, it } from 'vitest';
import type {
  DocExportView,
  DocQueryView,
  ExtractionResultView,
  GraphExportView,
  GraphQueryView,
  KbSearchView,
  KnowledgeBaseView,
  ToolDefinitionLike,
  UploadDocumentView,
  VoidDocumentResultView,
  VoidDocumentView,
} from '@ontology-harness/contracts';
import { adaptKnowledgeTool } from '../src/api/tool-adapter.js';
import { createKnowledgeTools } from '../src/api/tools.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import {
  REPARSE_CONTENT,
  SCHEMA,
  StubExtractionSchemaPort,
  createOntologyKb,
  createSlice4Harness,
  parseIndexedDoc,
} from './abox-helpers.js';
import { ACTOR, INDEXER, createHarness, type Harness } from './helpers.js';

const TOOL_NAMES = [
  'kb_save',
  'kb_toggle',
  'kb_void',
  'kb_data_source_save',
  'kb_data_source_sync',
  'kb_document_upload',
  'kb_document_push',
  'kb_document_parse',
  'kb_parse_task_run',
  'kb_document_void',
  'kb_extraction_task_run',
  'kb_void_task_run',
  'kb_document_query',
  'kb_graph_query',
  'kb_graph_export',
  'kb_search',
  'kb_freshness_status',
  'kb_freshness_scan',
  'kb_freshness_verify',
  'kb_freshness_refresh',
  'kb_freshness_task_run',
] as const;

/** 镜像宿主 dsh-util-values.walkJsonValue：undefined、非有限数字、-0、空洞数组与非普通原型均被拒绝 */
function isLosslessJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return false;
    if (Object.keys(value).length !== value.length) return false;
    return value.every(isLosslessJsonValue);
  }
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every(isLosslessJsonValue);
}

function undefinedKeyPaths(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => undefinedKeyPaths(item, `${path}[${index}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) =>
    item === undefined ? [`${path}.${key}`] : undefinedKeyPaths(item, `${path}.${key}`),
  );
}

function hasKey(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, key);
}

function expectLossless(name: string, value: unknown): void {
  expect(undefinedKeyPaths(value), `${name} 含 undefined 值键`).toEqual([]);
  expect(isLosslessJsonValue(value), `${name} 不是 lossless JSON`).toBe(true);
}

function toolByName(tools: Map<string, ToolDefinitionLike>, name: string): ToolDefinitionLike {
  const tool = tools.get(name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool;
}

function registryOf(harness: Harness): Map<string, ToolDefinitionLike> {
  return new Map(createKnowledgeTools(harness.api, ACTOR).map((tool) => [tool.name, tool]));
}

interface Fixture {
  harness: Harness;
  tools: Map<string, ToolDefinitionLike>;
  outputs: Map<string, unknown[]>;
  kbCode: string;
  draft: KnowledgeBaseView;
  uploaded: UploadDocumentView;
  pushedDocCode: string;
  indexedDocCode: string;
  triggeredTask: Record<string, unknown>;
}

/** 全部调用一律经 execute（宿主真实取用的出口），不走 handler，避免复制既有测试盲区 */
async function seedFixture(): Promise<Fixture> {
  // 装配抽取链，使 kb_extraction_task_run 走真实排空路径而非「未装配」前置失败
  const harness = createHarness({
    extractionSchemaPort: new StubExtractionSchemaPort(),
    extractionProvider: new LocalRuleExtractionProvider(),
  });
  const tools = registryOf(harness);
  const outputs = new Map<string, unknown[]>();
  const run = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => {
    const value = await toolByName(tools, name).execute(input);
    outputs.set(name, [...(outputs.get(name) ?? []), value]);
    return value;
  };

  const draft = (await run('kb_save', { kbName: '产品知识库' })) as KnowledgeBaseView;
  const kbCode = draft.kbCode;
  await run('kb_toggle', { kbCode, action: '启用' });
  const pushDs = (await run('kb_data_source_save', {
    kbCode,
    dataSourceName: '推送通道',
    accessType: 'API 推送',
    accessConfig: '{"ingestKey":"key-1"}',
  })) as { dataSourceCode: string };
  const pullDs = (await run('kb_data_source_save', {
    kbCode,
    dataSourceName: '远端拉取',
    accessType: 'API 拉取',
    accessConfig: JSON.stringify({
      token: 'secret-token',
      documents: [
        { docName: '远端.pdf', docType: 'PDF', fileSource: 'https://example.invalid/a', fileSizeKb: 2, content: '远端正文' },
      ],
    }),
  })) as { dataSourceCode: string };
  await run('kb_data_source_sync', { dataSourceCode: pullDs.dataSourceCode });
  const uploaded = (await run('kb_document_upload', {
    kbCode,
    docName: '说明.pdf',
    docType: 'PDF',
    fileSource: 'local/a.pdf',
    fileSizeKb: 3,
    content: '检索链路',
  })) as UploadDocumentView;
  const pushed = (await run('kb_document_push', {
    dataSourceCode: pushDs.dataSourceCode,
    ingestKey: 'key-1',
    docName: '推送.txt',
    docType: 'TXT',
    fileSource: 'push://1',
    fileSizeKb: 1,
    content: '推送正文',
  })) as UploadDocumentView;
  const triggered = (await run('kb_document_parse', { docCode: uploaded.document.docCode })) as {
    task: Record<string, unknown>;
  };
  await run('kb_parse_task_run', { parseTaskId: triggered.task['parseTaskId'] });
  const second = (await run('kb_document_upload', {
    kbCode,
    docName: '第二篇.pdf',
    docType: 'PDF',
    fileSource: 'local/b.pdf',
    fileSizeKb: 3,
    content: '第二篇正文',
  })) as UploadDocumentView;
  await run('kb_document_parse', { docCode: second.document.docCode });
  await run('kb_parse_task_run', {});
  await run('kb_document_query', {});
  await run('kb_document_query', { format: 'CSV' });
  await run('kb_document_query', { format: 'XLSX' });
  await run('kb_search', { kbCode, keyword: '检索' });
  await run('kb_search', { kbCode, keyword: '检索', graphEnhanced: true });
  await run('kb_freshness_status', {});
  await run('kb_freshness_scan', {});
  await run('kb_freshness_verify', { docCode: uploaded.document.docCode });
  await run('kb_freshness_refresh', { docCode: uploaded.document.docCode });
  await run('kb_freshness_task_run', {});
  await run('kb_toggle', { kbCode, action: '停用' });
  // Slice 4 入口：本体未启用的知识库查出空结果集，导出仍须产出真实字节
  await run('kb_graph_query', { kbCode });
  await run('kb_graph_query', { kbCode, objectTypeKey: 'Supplier', objectStatus: ['失效'] });
  await run('kb_graph_export', { kbCode, format: 'CSV' });
  await run('kb_graph_export', { kbCode, format: 'XLSX' });
  await run('kb_extraction_task_run', {});
  const voided = (await run('kb_document_void', { docCode: second.document.docCode })) as VoidDocumentView;
  await run('kb_void_task_run', { voidTaskId: voided.task.voidTaskId });
  await run('kb_void_task_run', {});
  const voidKb = (await run('kb_save', { kbName: '待作废库' })) as KnowledgeBaseView;
  await run('kb_void', { kbCode: voidKb.kbCode });

  return {
    harness,
    tools,
    outputs,
    kbCode,
    draft,
    uploaded,
    pushedDocCode: pushed.document.docCode,
    indexedDocCode: uploaded.document.docCode,
    triggeredTask: triggered.task,
  };
}

function toolOf(fixture: Fixture, name: string): ToolDefinitionLike {
  return toolByName(fixture.tools, name);
}

/** 文档详情视图不在 kb_* 工具台账内，用同一 seam 包裹真实读接口做契约夹具 */
function detailTool(harness: Harness, docCode: string): ToolDefinitionLike {
  return adaptKnowledgeTool({
    name: 'fixture_document_detail',
    description: '文档详情视图契约夹具',
    behaviorRef: 'FUNC-07',
    parameters: { type: 'object', properties: {}, required: [] },
    handler: () => harness.api.getDocumentDetail(ACTOR, { docCode }),
  });
}

describe('kb_* 工具输出 lossless-JSON 契约（D2-OUT-01 / E2E V12）', () => {
  it('S1 二十一个工具的 execute 返回值全部可被宿主无损序列化，且全树无 undefined 值键', async () => {
    const fixture = await seedFixture();
    expect([...fixture.outputs.keys()].sort()).toEqual([...TOOL_NAMES].sort());
    for (const name of TOOL_NAMES) {
      const values = fixture.outputs.get(name) ?? [];
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) {
        expectLossless(name, value);
      }
    }
    // 宿主可省略入参调用 execute，缺省入参路径同样必须产出合规输出
    const drained = await toolOf(fixture, 'kb_parse_task_run').execute(undefined);
    expect(drained).toEqual([]);
    expectLossless('kb_parse_task_run', drained);
    for (const name of ['kb_extraction_task_run', 'kb_void_task_run'] as const) {
      const empty = await toolOf(fixture, name).execute(undefined);
      expect(empty).toEqual([]);
      expectLossless(name, empty);
    }
  });

  it('S2 草稿知识库 kb_save 省略未设置可选键且 kbCode 可用于后续上传', async () => {
    const fixture = await seedFixture();
    expect(Object.keys(fixture.draft).sort()).toEqual([
      'createdAt',
      'documentCount',
      'indexedDocumentCount',
      'kbCode',
      'kbName',
      'kbStatus',
      'ontologyEnabled',
      'updatedAt',
    ]);
    expect(fixture.draft.kbCode.length).toBeGreaterThan(0);
    expect(fixture.uploaded.document.kbCode).toBe(fixture.draft.kbCode);
    expect(fixture.uploaded.documentCount).toBe(2);
  });

  it('S3 嵌套与边界视图同样省略未设置键（任务/文档/分块/检索/详情）', async () => {
    const fixture = await seedFixture();
    for (const key of ['failureReason', 'startedAt', 'finishedAt', 'indexDocId']) {
      expect(hasKey(fixture.triggeredTask, key)).toBe(false);
    }
    for (const key of [
      'dataSourceCode',
      'dataSourceName',
      'contentSummary',
      'parseTaskId',
      'indexDocId',
      'parseFailureReason',
      'lastIndexTime',
    ]) {
      expect(hasKey(fixture.uploaded.document, key)).toBe(false);
    }
    const savedDs = (fixture.outputs.get('kb_data_source_save') ?? [])[1];
    expect(hasKey(savedDs, 'lastSyncTime')).toBe(false);
    expect(hasKey(savedDs, 'remark')).toBe(false);
    const synced = (fixture.outputs.get('kb_data_source_sync') ?? [])[0] as { dataSource: { lastSyncTime?: string } };
    expect(typeof synced.dataSource.lastSyncTime).toBe('string');

    const searches = (fixture.outputs.get('kb_search') ?? []) as KbSearchView[];
    expect(hasKey(searches[0], 'degradeReason')).toBe(false);
    expect(searches[0]?.degraded).toBe(false);
    expect(searches[1]?.degraded).toBe(true);
    expect(typeof searches[1]?.degradeReason).toBe('string');

    const toggles = (fixture.outputs.get('kb_toggle') ?? []) as { enabledAt?: string }[];
    expect(typeof toggles[0]?.enabledAt).toBe('string');
    // 停用只允许从已启用发起，enabledAt 已有值，必须保留而非删除
    expect(toggles[1]?.enabledAt).toBe(toggles[0]?.enabledAt);

    const noTask = await detailTool(fixture.harness, fixture.pushedDocCode).execute({});
    expect(hasKey(noTask, 'task')).toBe(false);
    expect(undefinedKeyPaths(noTask)).toEqual([]);

    const indexedChunk = fixture.harness.store.chunks.list().find((chunk) => chunk.docCode === fixture.indexedDocCode);
    if (!indexedChunk) throw new Error('测试夹具分块不存在');
    fixture.harness.store.chunks.update({ ...indexedChunk, indexRef: undefined });
    const detail = (await detailTool(fixture.harness, fixture.indexedDocCode).execute({})) as {
      chunks: Record<string, unknown>[];
      task: Record<string, unknown>;
    };
    expect(detail.chunks.some((chunk) => !hasKey(chunk, 'indexRef'))).toBe(true);
    expect(hasKey(detail.task, 'finishedAt')).toBe(true);
    expect(undefinedKeyPaths(detail)).toEqual([]);
    expect(isLosslessJsonValue(detail)).toBe(true);
  });

  it('S4 已定义的 falsy 值逐字保留（0 / 空串 / false / null 哨兵）', async () => {
    const fixture = await seedFixture();
    expect(fixture.draft.documentCount).toBe(0);
    expect(fixture.draft.indexedDocumentCount).toBe(0);
    const emptyQuery = (await toolOf(fixture, 'kb_document_query').execute({ keyword: '不存在的关键词' })) as DocQueryView;
    expect(emptyQuery.total).toBe(0);
    expect(emptyQuery.rows).toEqual([]);

    const blank = (await toolOf(fixture, 'kb_save').execute({ kbName: '空描述库', kbDescription: '' })) as KnowledgeBaseView;
    expect(blank.kbDescription).toBe('');

    const searches = (fixture.outputs.get('kb_search') ?? []) as KbSearchView[];
    expect(searches[0]?.degraded).toBe(false);
    const pendingQuery = (await toolOf(fixture, 'kb_document_query').execute({ keyword: '推送' })) as DocQueryView;
    expect(pendingQuery.rows[0]?.parseTaskId).toBeNull();
    expect(pendingQuery.rows[0]?.indexDocId).toBeNull();
    expect(pendingQuery.rows[0]?.lastIndexTime).toBeNull();
    expect(pendingQuery.rows[0]?.parseFailureReason).toBeNull();
  });

  it('S5 规范化不修改 handler 原始视图与仓储记录', async () => {
    const fixture = await seedFixture();
    const tool = toolOf(fixture, 'kb_save');
    const raw = tool.handler({ kbName: '副作用观察库' }) as Record<string, unknown>;
    expect(hasKey(raw, 'enabledAt')).toBe(true);
    expect(raw['enabledAt']).toBeUndefined();
    const before = fixture.harness.store.knowledgeBases.list().length;
    const executed = (await tool.execute({ kbName: '副作用观察库二号' })) as Record<string, unknown>;
    expect(hasKey(executed, 'enabledAt')).toBe(false);
    expect(hasKey(raw, 'enabledAt')).toBe(true);
    expect(fixture.harness.store.knowledgeBases.list().length).toBe(before + 1);
    expect(fixture.harness.store.documents.list().length).toBe(4);
  });

  it('S6 REP-02 查询/导出口径与 render 文本不回退（导出字节转普通数组后逐字一致）', async () => {
    const fixture = await seedFixture();
    const queryTool = toolOf(fixture, 'kb_document_query');
    const executedQuery = (await queryTool.execute({})) as DocQueryView;
    const rawQuery = JSON.parse(JSON.stringify(queryTool.handler({}))) as DocQueryView;
    expect(executedQuery).toEqual(rawQuery);
    expect(executedQuery.reportRef).toBe('REP-02');
    expect(executedQuery.columns).toEqual(rawQuery.columns);
    expect(executedQuery.summary).toEqual(rawQuery.summary);
    expect(executedQuery.groups).toEqual(rawQuery.groups);

    for (const format of ['CSV', 'XLSX'] as const) {
      const executed = (await queryTool.execute({ format })) as {
        content: number[];
        fileName: string;
        rowCount: number;
        mimeType: string;
      };
      const raw = queryTool.handler({ format }) as DocExportView;
      // 宿主拒绝非普通原型，故工具出口给普通数字数组；进程内 handler 仍是字节流，签名未变
      expect(raw.content).toBeInstanceOf(Uint8Array);
      expect(Array.isArray(executed.content)).toBe(true);
      expect(executed.content).toEqual([...raw.content]);
      expect(isLosslessJsonValue(executed)).toBe(true);
      expect(executed.fileName).toBe(raw.fileName);
      expect(executed.rowCount).toBe(raw.rowCount);
      expect(executed.mimeType).toBe(raw.mimeType);
    }

    const searchTool = toolOf(fixture, 'kb_search');
    await toolOf(fixture, 'kb_toggle').execute({ kbCode: fixture.kbCode, action: '启用' });
    const searchValue = await searchTool.execute({ kbCode: fixture.kbCode, keyword: '检索' });
    expect(searchTool.output.render({}, searchValue)).toEqual([
      { type: 'text', text: JSON.stringify(searchValue, null, 2) },
    ]);
  });
});

describe('Slice 4 工具输出 lossless-JSON 契约（非空 ABox 与作废链）', () => {
  /** Schema 暂不可用使解析只留终态跳过台账，恢复后再登记两个待执行抽取任务 */
  function pendingExtraction() {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    harness.schemaPort.setSchema(null);
    const first = parseIndexedDoc(harness, kb.kbCode);
    const second = parseIndexedDoc(harness, kb.kbCode, REPARSE_CONTENT, '备件清单.pdf');
    harness.schemaPort.setSchema(SCHEMA);
    const worker = new ExtractionWorker(
      harness.store,
      harness.schemaPort,
      new LocalRuleExtractionProvider(),
      harness.graph,
    );
    return {
      harness,
      executed: worker.enqueueAfterParse(INDEXER, first.document.docCode),
      raw: worker.enqueueAfterParse(INDEXER, second.document.docCode),
    };
  }

  it('S7 抽取任务非空输出：execute 剔除未设置键，handler 原始视图保留 undefined', async () => {
    const fixture = pendingExtraction();
    const tool = toolByName(registryOf(fixture.harness), 'kb_extraction_task_run');
    const executed = (await tool.execute({
      extractionTaskId: fixture.executed.extractionTaskId,
    })) as ExtractionResultView;
    expectLossless('kb_extraction_task_run', executed);
    expect(executed.objectCount).toBe(2);
    expect(executed.linkCount).toBe(1);
    expect(executed.degraded).toBe(false);
    expect(executed.task.taskStatus).toBe('成功');
    expect(hasKey(executed, 'degradeReason')).toBe(false);
    for (const key of ['skipReason', 'failureReason']) {
      expect(hasKey(executed.task, key)).toBe(false);
    }

    const raw = tool.handler({ extractionTaskId: fixture.raw.extractionTaskId }) as ExtractionResultView;
    expect(hasKey(raw, 'degradeReason')).toBe(true);
    expect(raw.degradeReason).toBeUndefined();
    expect(hasKey(raw.task, 'skipReason')).toBe(true);
    expect(raw.task.skipReason).toBeUndefined();
    expect(undefinedKeyPaths(raw).length).toBeGreaterThan(0);
    expect(fixture.harness.store.extractionTasks.listAll().every((task) => task.taskStatus === '成功')).toBe(true);
  });

  it('S8 作废链非空输出：FUNC-29 登记、B-12 清理与 FUNC-10 级联计数逐字保留', async () => {
    const harness = createSlice4Harness();
    const tools = registryOf(harness);
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const voided = (await toolByName(tools, 'kb_document_void').execute({
      docCode: parsed.document.docCode,
    })) as VoidDocumentView;
    expectLossless('kb_document_void', voided);
    expect(voided.document.docStatus).toBe('作废中');
    expect(voided.task.taskStatus).toBe('待执行');
    expect(voided.task.attemptCount).toBe(0);
    for (const key of ['startedAt', 'finishedAt', 'skipReason', 'failureReason']) {
      expect(hasKey(voided.task, key)).toBe(false);
    }

    const cleaned = (await toolByName(tools, 'kb_void_task_run').execute({
      voidTaskId: voided.task.voidTaskId,
    })) as VoidDocumentResultView;
    expectLossless('kb_void_task_run', cleaned);
    expect(cleaned.document.docStatus).toBe('已作废');
    expect(cleaned.invalidatedObjectCount).toBe(2);
    expect(cleaned.invalidatedLinkCount).toBe(1);
    expect(cleaned.documentCount).toBe(0);
    expect(cleaned.indexedDocumentCount).toBe(0);
    expect(hasKey(cleaned.document, 'indexDocId')).toBe(false);
    expect(typeof cleaned.task.finishedAt).toBe('string');

    await toolByName(tools, 'kb_toggle').execute({ kbCode: kb.kbCode, action: '停用' });
    const kbVoided = await toolByName(tools, 'kb_void').execute({ kbCode: kb.kbCode });
    expectLossless('kb_void', kbVoided);
    // 文档已作废、实例已失效，级联与 B-11 均不重复计数
    expect(kbVoided).toEqual({
      kbCode: kb.kbCode,
      kbStatus: '已作废',
      voidedDocumentCount: 0,
      convergedTaskCount: 0,
      invalidatedObjectCount: 0,
      invalidatedLinkCount: 0,
    });
  });

  it('S9 REP-06 查询/导出口径与 render 文本不回退（双表字节转普通数组后逐字一致）', async () => {
    const harness = createSlice4Harness();
    const tools = registryOf(harness);
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    const queryTool = toolByName(tools, 'kb_graph_query');
    const executedQuery = (await queryTool.execute({ kbCode: kb.kbCode })) as GraphQueryView;
    const rawQuery = JSON.parse(JSON.stringify(queryTool.handler({ kbCode: kb.kbCode }))) as GraphQueryView;
    expect(executedQuery).toEqual(rawQuery);
    expectLossless('kb_graph_query', executedQuery);
    expect(executedQuery.reportRef).toBe('REP-06');
    expect(executedQuery.behaviorRef).toBe('Q-06');
    expect(executedQuery.total).toBe(2);
    expect(executedQuery.summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
    expect(executedQuery.links).toHaveLength(1);

    const exportTool = toolByName(tools, 'kb_graph_export');
    for (const format of ['XLSX', 'CSV'] as const) {
      const executed = (await exportTool.execute({ kbCode: kb.kbCode, format })) as {
        content: number[];
        fileName: string;
        rowCount: number;
        linkRowCount: number;
        mimeType: string;
      };
      const raw = exportTool.handler({ kbCode: kb.kbCode, format }) as GraphExportView;
      // 宿主拒绝非普通原型，故工具出口给普通数字数组；进程内 handler 仍是字节流，签名未变
      expect(raw.content).toBeInstanceOf(Uint8Array);
      expect(Array.isArray(executed.content)).toBe(true);
      expect(executed.content).toEqual([...raw.content]);
      expectLossless('kb_graph_export', executed);
      expect(executed.fileName).toBe(raw.fileName);
      expect(executed.mimeType).toBe(raw.mimeType);
      expect(executed.rowCount).toBe(2);
      expect(executed.linkRowCount).toBe(format === 'XLSX' ? 1 : 0);
      expect(exportTool.output.render({}, executed)).toEqual([
        { type: 'text', text: JSON.stringify(executed, null, 2) },
      ]);
    }
  });
});
