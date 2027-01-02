import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type ToolDefinitionLike } from '@ontology-harness/contracts';
import { createKnowledgeTools } from '../src/api/tools.js';
import type { ActorContext } from '../src/dtos/index.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import {
  MODEL_CODE,
  REPARSE_CONTENT,
  SCHEMA,
  StubExtractionSchemaPort,
  createOntologyKb,
  createSlice4Harness,
  parseIndexedDoc,
} from './abox-helpers.js';
import { ACTOR, INDEXER, NO_ROLE, codeOf, createHarness, messageOf, type Harness } from './helpers.js';

function toolsOf(harness: Harness, actor: ActorContext = ACTOR): Map<string, ToolDefinitionLike> {
  return new Map(createKnowledgeTools(harness.api, actor).map((tool) => [tool.name, tool]));
}

function call(tools: Map<string, ToolDefinitionLike>, name: string, input: Record<string, unknown>): unknown {
  const tool = tools.get(name);
  if (!tool) throw new Error(`工具未注册：${name}`);
  return tool.handler(input);
}

describe('kb_* 工具台账', () => {
  it('注册 21 个工具，behaviorRef 与 yaml/m2 对应且参数 schema 完整', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    expect([...tools.keys()]).toEqual([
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
    ]);
    const expectedBehaviors: Record<string, string> = {
      kb_save: 'FUNC-06',
      kb_toggle: 'FUNC-09',
      kb_void: 'FUNC-10',
      kb_data_source_save: 'FUNC-33',
      kb_data_source_sync: 'FUNC-34',
      kb_document_upload: 'FUNC-07',
      kb_document_push: 'FUNC-07',
      kb_document_parse: 'FUNC-08',
      kb_parse_task_run: 'B-07',
      kb_document_void: 'FUNC-29',
      kb_extraction_task_run: 'B-09',
      kb_void_task_run: 'B-12',
      kb_document_query: 'Q-02',
      kb_graph_query: 'Q-06',
      kb_graph_export: 'Q-06',
      kb_search: 'FUNC-11',
      kb_freshness_status: 'GOV-01',
      kb_freshness_scan: 'GOV-02',
      kb_freshness_verify: 'GOV-02',
      kb_freshness_refresh: 'GOV-02',
      kb_freshness_task_run: 'GOV-02',
    };
    for (const [name, behaviorRef] of Object.entries(expectedBehaviors)) {
      const tool = tools.get(name) as ToolDefinitionLike;
      expect(tool.behaviorRef).toBe(behaviorRef);
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.parameters['type']).toBe('object');
      expect(tool.parameters['properties']).toBeTypeOf('object');
      expect(Array.isArray(tool.parameters['required'])).toBe(true);
    }
    expect((tools.get('kb_save') as ToolDefinitionLike).parameters['required']).toEqual(['kbName']);
    expect((tools.get('kb_parse_task_run') as ToolDefinitionLike).parameters['required']).toEqual([]);
    expect((tools.get('kb_void') as ToolDefinitionLike).parameters['required']).toEqual(['kbCode']);
    expect((tools.get('kb_document_void') as ToolDefinitionLike).parameters['required']).toEqual(['docCode']);
    expect((tools.get('kb_extraction_task_run') as ToolDefinitionLike).parameters['required']).toEqual([]);
    expect((tools.get('kb_void_task_run') as ToolDefinitionLike).parameters['required']).toEqual([]);
    expect((tools.get('kb_graph_query') as ToolDefinitionLike).parameters['required']).toEqual([]);
    expect((tools.get('kb_graph_export') as ToolDefinitionLike).parameters['required']).toEqual(['format']);
  });

  it('Q-06 查询与导出共用同一组条件参数，导出额外要求 format', () => {
    const tools = toolsOf(createHarness());
    const query = (tools.get('kb_graph_query') as ToolDefinitionLike).parameters['properties'] as Record<
      string,
      unknown
    >;
    const exported = (tools.get('kb_graph_export') as ToolDefinitionLike).parameters['properties'] as Record<
      string,
      unknown
    >;
    expect(Object.keys(query)).toEqual([
      'kbCode',
      'modelCode',
      'objectTypeKey',
      'canonicalName',
      'objectStatus',
      'linkTypeKey',
      'linkStatus',
      'sourceDocKeyword',
      'keyword',
      'page',
      'pageSize',
    ]);
    expect(Object.keys(exported)).toEqual([...Object.keys(query), 'format']);
    for (const key of Object.keys(query)) {
      expect(exported[key]).toEqual(query[key]);
    }
    expect(query['objectStatus']).toEqual({ type: 'array', items: { type: 'string', enum: ['有效', '失效'] } });
    expect(query['linkStatus']).toEqual({ type: 'array', items: { type: 'string', enum: ['有效', '失效'] } });
    expect(exported['format']).toEqual({ type: 'string', enum: ['XLSX', 'CSV'] });
  });
});

describe('kb_* 工具主路径', () => {
  it('kb_save / kb_toggle 完成登记与启停', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库', kbDescription: '说明' }) as { kbCode: string };
    expect(call(tools, 'kb_toggle', { kbCode: kb.kbCode, action: '启用' })).toMatchObject({ kbStatus: '已启用' });
    const maintained = call(tools, 'kb_save', { kbCode: kb.kbCode, kbName: '改名库', ontologyEnabled: '启用', ontologyModelCode: 'MODEL-1' }) as { kbName: string };
    expect(maintained.kbName).toBe('改名库');
    expect(call(tools, 'kb_toggle', { kbCode: kb.kbCode, action: '停用' })).toMatchObject({ kbStatus: '已停用' });
  });

  it('kb_data_source_save / kb_data_source_sync 完成登记与同步入库', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    const ds = call(tools, 'kb_data_source_save', {
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取',
      accessType: 'API 拉取',
      accessConfig: JSON.stringify({
        token: 'secret-token',
        documents: [{ docName: '远端.pdf', docType: 'PDF', fileSource: 'https://example.invalid/a', fileSizeKb: 2, content: '远端正文' }],
      }),
      remark: '备注',
    }) as { dataSourceCode: string; accessConfigMasked: string };
    expect(ds.accessConfigMasked).not.toContain('secret-token');
    expect(call(tools, 'kb_data_source_sync', { dataSourceCode: ds.dataSourceCode })).toMatchObject({ documentCount: 1 });
  });

  it('kb_document_upload / kb_document_parse / kb_parse_task_run 串起解析链路', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    call(tools, 'kb_toggle', { kbCode: kb.kbCode, action: '启用' });
    const uploaded = call(tools, 'kb_document_upload', {
      kbCode: kb.kbCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 3,
      content: '知识库检索链路',
    }) as { document: { docCode: string } };
    const triggered = call(tools, 'kb_document_parse', { docCode: uploaded.document.docCode }) as {
      task: { parseTaskId: string };
    };
    expect(call(tools, 'kb_parse_task_run', { parseTaskId: triggered.task.parseTaskId })).toMatchObject({
      parseResult: '已索引',
    });
    const second = call(tools, 'kb_document_upload', {
      kbCode: kb.kbCode,
      docName: '第二篇.pdf',
      docType: 'PDF',
      fileSource: 'local/b.pdf',
      fileSizeKb: 3,
      content: '第二篇正文',
    }) as { document: { docCode: string } };
    call(tools, 'kb_document_parse', { docCode: second.document.docCode });
    const drained = call(tools, 'kb_parse_task_run', {}) as unknown[];
    expect(drained).toHaveLength(1);
  });

  it('kb_document_push 校验 ingest key 后入库', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    const ds = call(tools, 'kb_data_source_save', {
      kbCode: kb.kbCode,
      dataSourceName: '推送通道',
      accessType: 'API 推送',
      accessConfig: '{"ingestKey":"key-1"}',
    }) as { dataSourceCode: string };
    expect(
      call(tools, 'kb_document_push', {
        dataSourceCode: ds.dataSourceCode,
        ingestKey: 'key-1',
        docName: '推送.txt',
        docType: 'TXT',
        fileSource: 'push://1',
        fileSizeKb: 1,
        content: '推送正文',
      }),
    ).toMatchObject({ documentCount: 1 });
  });

  it('kb_document_query 无 format 走查询、有 format 走导出', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    call(tools, 'kb_document_upload', {
      kbCode: kb.kbCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 3,
    });
    expect(call(tools, 'kb_document_query', { docStatus: ['待解析'], docType: ['PDF'], page: 1, pageSize: 10 })).toMatchObject({
      reportRef: 'REP-02',
      total: 1,
    });
    expect(call(tools, 'kb_document_query', { format: 'CSV', keyword: '说明' })).toMatchObject({
      format: 'CSV',
      rowCount: 1,
    });
    expect(call(tools, 'kb_document_query', { format: 'XLSX' })).toMatchObject({ format: 'XLSX' });
    expect(call(tools, 'kb_document_query', {})).toMatchObject({ total: 1 });
  });

  it('kb_search 透传 topK/docType/graphEnhanced', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    call(tools, 'kb_toggle', { kbCode: kb.kbCode, action: '启用' });
    const uploaded = call(tools, 'kb_document_upload', {
      kbCode: kb.kbCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 3,
      content: '检索链路',
    }) as { document: { docCode: string } };
    const triggered = call(tools, 'kb_document_parse', { docCode: uploaded.document.docCode }) as {
      task: { parseTaskId: string };
    };
    call(tools, 'kb_parse_task_run', { parseTaskId: triggered.task.parseTaskId });
    expect(call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', topK: 1, docType: 'PDF' })).toMatchObject({
      totalHits: 1,
      retrievalMode: '普通 RAG',
    });
    expect(call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', graphEnhanced: true })).toMatchObject({
      degraded: true,
    });
    expect(call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', graphEnhanced: false })).toMatchObject({
      degraded: false,
    });
  });
});

describe('Slice 4 新增工具主路径', () => {
  it('kb_void 作废已停用知识库并返回级联与失效计数', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    const tools = toolsOf(harness);
    call(tools, 'kb_toggle', { kbCode: kb.kbCode, action: '停用' });
    expect(call(tools, 'kb_void', { kbCode: kb.kbCode })).toEqual({
      kbCode: kb.kbCode,
      kbStatus: '已作废',
      voidedDocumentCount: 1,
      convergedTaskCount: 0,
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
    });
  });

  it('kb_document_void 登记清理任务，kb_void_task_run 指定标识完成作废', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const admin = toolsOf(harness);
    const indexer = toolsOf(harness, INDEXER);
    const voided = call(admin, 'kb_document_void', { docCode: parsed.document.docCode }) as {
      document: { docStatus: string };
      task: { voidTaskId: string; taskStatus: string };
    };
    expect(voided.document.docStatus).toBe('作废中');
    expect(voided.task.taskStatus).toBe('待执行');
    expect(call(indexer, 'kb_void_task_run', { voidTaskId: voided.task.voidTaskId })).toMatchObject({
      invalidatedObjectCount: 2,
      invalidatedLinkCount: 1,
      documentCount: 0,
      indexedDocumentCount: 0,
    });
    expect(call(indexer, 'kb_void_task_run', {})).toEqual([]);
  });

  it('kb_extraction_task_run 指定标识执行单任务，省略标识排空队列', () => {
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
    const firstTask = worker.enqueueAfterParse(INDEXER, first.document.docCode);
    worker.enqueueAfterParse(INDEXER, second.document.docCode);
    const tools = toolsOf(harness, INDEXER);
    expect(call(tools, 'kb_extraction_task_run', { extractionTaskId: firstTask.extractionTaskId })).toMatchObject({
      objectCount: 2,
      linkCount: 1,
      degraded: false,
    });
    expect(call(tools, 'kb_extraction_task_run', {}) as unknown[]).toHaveLength(1);
    expect(call(tools, 'kb_extraction_task_run', {})).toEqual([]);
  });

  it('kb_graph_query / kb_graph_export 透传查询条件与导出格式', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    const tools = toolsOf(harness);
    const kbCode = kb.kbCode;
    expect(call(tools, 'kb_graph_query', { kbCode })).toMatchObject({ reportRef: 'REP-06', total: 2 });
    expect(call(tools, 'kb_graph_query', { kbCode, objectTypeKey: 'Supplier' })).toMatchObject({ total: 1 });
    expect(call(tools, 'kb_graph_query', { kbCode, canonicalName: 'acme' })).toMatchObject({ total: 1 });
    expect(call(tools, 'kb_graph_query', { kbCode, modelCode: MODEL_CODE })).toMatchObject({ total: 2 });
    expect(call(tools, 'kb_graph_query', { kbCode, sourceDocKeyword: '供应链' })).toMatchObject({ total: 2 });
    expect(call(tools, 'kb_graph_query', { kbCode, keyword: '螺栓', page: 1, pageSize: 20 })).toMatchObject({
      total: 1,
    });
    expect(call(tools, 'kb_graph_query', { kbCode, objectStatus: ['失效'] })).toMatchObject({ total: 0 });
    expect(call(tools, 'kb_graph_export', { kbCode, format: 'XLSX' })).toMatchObject({
      format: 'XLSX',
      rowCount: 2,
      linkRowCount: 1,
    });
    expect(call(tools, 'kb_graph_export', { format: 'CSV', objectStatus: ['失效'] })).toMatchObject({
      format: 'CSV',
      rowCount: 0,
      linkRowCount: 0,
    });
  });
});

describe('kb_* 工具参数校验', () => {
  it('必填字符串缺失/空白/类型错误均抛中文参数错误', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    expect(messageOf(() => call(tools, 'kb_save', {}))).toBe('工具参数「kbName」必须是非空字符串');
    expect(messageOf(() => call(tools, 'kb_save', { kbName: '  ' }))).toBe('工具参数「kbName」必须是非空字符串');
    expect(messageOf(() => call(tools, 'kb_save', { kbName: 1 }))).toBe('工具参数「kbName」必须是非空字符串');
    expect(codeOf(() => call(tools, 'kb_save', {}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => call(tools, 'kb_save', { kbName: '合法名称', kbDescription: 2 }))).toBe(
      '工具参数「kbDescription」必须是字符串',
    );
    expect(messageOf(() => call(tools, 'kb_toggle', { kbCode: 'KB-1', action: '删除' }))).toBe(
      '工具参数「action」取值不在模型枚举范围内',
    );
  });

  it('数字与布尔参数类型校验，null 视为省略', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    expect(messageOf(() => call(tools, 'kb_document_upload', { kbCode: kb.kbCode, docName: 'a', docType: 'PDF', fileSource: 's', fileSizeKb: 'x' }))).toBe(
      '工具参数「fileSizeKb」必须是数字',
    );
    expect(messageOf(() => call(tools, 'kb_document_upload', { kbCode: kb.kbCode, docName: 'a', docType: 'PDF', fileSource: 's', fileSizeKb: Number.NaN }))).toBe(
      '工具参数「fileSizeKb」必须是数字',
    );
    expect(messageOf(() => call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', topK: 'many' }))).toBe(
      '工具参数「topK」必须是数字',
    );
    expect(messageOf(() => call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', graphEnhanced: 'yes' }))).toBe(
      '工具参数「graphEnhanced」必须是布尔值',
    );
    expect(call(tools, 'kb_save', { kbName: 'null 省略库', kbDescription: null })).toMatchObject({ kbName: 'null 省略库' });
    expect(call(tools, 'kb_document_query', { fileSizeFrom: null, page: null })).toMatchObject({ total: 0 });
  });

  it('枚举与枚举数组参数校验', () => {
    const harness = createHarness();
    const tools = toolsOf(harness);
    const kb = call(tools, 'kb_save', { kbName: '产品知识库' }) as { kbCode: string };
    expect(messageOf(() => call(tools, 'kb_save', { kbName: '另一个库', ontologyEnabled: '开启' }))).toBe(
      '工具参数「ontologyEnabled」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_data_source_save', { kbCode: kb.kbCode, dataSourceName: '通道', accessType: 'FTP' }))).toBe(
      '工具参数「accessType」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_document_upload', { kbCode: kb.kbCode, docName: 'a', docType: 'EXE', fileSource: 's', fileSizeKb: 1 }))).toBe(
      '工具参数「docType」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_document_query', { docStatus: '待解析' }))).toBe(
      '工具参数「docStatus」必须是数组',
    );
    expect(messageOf(() => call(tools, 'kb_document_query', { docStatus: ['非法状态'] }))).toBe(
      '工具参数「docStatus」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_document_query', { docType: [1] }))).toBe(
      '工具参数「docType」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_document_query', { format: 'PDF' }))).toBe(
      '工具参数「format」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_search', { kbCode: kb.kbCode, keyword: '检索', docType: 'EXE' }))).toBe(
      '工具参数「docType」取值不在模型枚举范围内',
    );
    expect(call(tools, 'kb_document_query', { docStatus: null })).toMatchObject({ total: 0 });
  });

  it('Slice 4 新增工具的必填、枚举数组与数字参数校验', () => {
    const tools = toolsOf(createHarness());
    expect(messageOf(() => call(tools, 'kb_void', {}))).toBe('工具参数「kbCode」必须是非空字符串');
    expect(codeOf(() => call(tools, 'kb_void', { kbCode: '  ' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => call(tools, 'kb_document_void', {}))).toBe('工具参数「docCode」必须是非空字符串');
    expect(messageOf(() => call(tools, 'kb_extraction_task_run', { extractionTaskId: 1 }))).toBe(
      '工具参数「extractionTaskId」必须是字符串',
    );
    expect(messageOf(() => call(tools, 'kb_void_task_run', { voidTaskId: 1 }))).toBe(
      '工具参数「voidTaskId」必须是字符串',
    );
    expect(messageOf(() => call(tools, 'kb_graph_export', {}))).toBe('工具参数「format」必须是非空字符串');
    expect(messageOf(() => call(tools, 'kb_graph_export', { format: 'PDF' }))).toBe(
      '工具参数「format」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_graph_query', { objectStatus: '有效' }))).toBe(
      '工具参数「objectStatus」必须是数组',
    );
    expect(messageOf(() => call(tools, 'kb_graph_query', { objectStatus: ['作废'] }))).toBe(
      '工具参数「objectStatus」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_graph_query', { linkStatus: [1] }))).toBe(
      '工具参数「linkStatus」取值不在模型枚举范围内',
    );
    expect(messageOf(() => call(tools, 'kb_graph_query', { canonicalName: 2 }))).toBe(
      '工具参数「canonicalName」必须是字符串',
    );
    expect(messageOf(() => call(tools, 'kb_graph_query', { pageSize: 'many' }))).toBe(
      '工具参数「pageSize」必须是数字',
    );
    expect(call(tools, 'kb_graph_query', { objectStatus: null, linkStatus: null, page: null })).toMatchObject({
      total: 0,
    });
  });

  it('权限不足时工具调用同样被拒绝', () => {
    const harness = createHarness();
    const tools = new Map(createKnowledgeTools(harness.api, NO_ROLE).map((tool) => [tool.name, tool]));
    expect(codeOf(() => call(tools, 'kb_save', { kbName: '越权库' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => call(tools, 'kb_search', { kbCode: 'KB-1', keyword: '检索' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => call(tools, 'kb_void', { kbCode: 'KB-1' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => call(tools, 'kb_document_void', { docCode: 'DOC-1' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => call(tools, 'kb_graph_query', {}))).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(codeOf(() => call(tools, 'kb_graph_export', { format: 'CSV' }))).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('B-07/B-09/B-12 系统行为不要求权限，无角色主体也能排空任务队列', () => {
    const harness = createHarness({
      extractionSchemaPort: new StubExtractionSchemaPort(),
      extractionProvider: new LocalRuleExtractionProvider(),
    });
    const tools = new Map(createKnowledgeTools(harness.api, NO_ROLE).map((tool) => [tool.name, tool]));
    expect(call(tools, 'kb_parse_task_run', {})).toEqual([]);
    expect(call(tools, 'kb_extraction_task_run', {})).toEqual([]);
    expect(call(tools, 'kb_void_task_run', {})).toEqual([]);
  });
});
