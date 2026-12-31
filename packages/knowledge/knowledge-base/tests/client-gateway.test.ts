import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createKnowledgeClientGateway } from '../src/api/client-gateway.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import { SCHEMA, createOntologyKb, createSlice4Harness, parseIndexedDoc } from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  NO_ROLE,
  createEnabledKb,
  createHarness,
  createUploadDataSource,
  uploadDoc,
} from './helpers.js';

/** 捕获 DomainError 的 code 与中文提示；调用成功即失败，避免静默通过的断言 */
function failureOf(action: () => unknown): { code: string; message: string } {
  try {
    action();
  } catch (error) {
    return { code: String((error as { code?: unknown }).code ?? error), message: (error as Error).message };
  }
  throw new Error('预期抛出 DomainError，但调用成功');
}

describe('Client → Host 网关适配器', () => {
  it('actor 视图透出角色与已授予权限', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    expect(gateway.actor.actorId).toBe('kb-admin');
    expect(gateway.actor.roles).toEqual(['ROLE-02']);
    expect(gateway.actor.permissions).toContain('PERM-FUNC-06');
    expect(createKnowledgeClientGateway(harness.api, NO_ROLE).actor.permissions).toEqual([]);
  });

  it('知识库命令端到端：登记→启用→列表→详情→停用', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = gateway.saveKnowledgeBase({ kbName: '产品知识库', kbDescription: '说明' });
    expect(kb.kbStatus).toBe('草稿');
    expect(gateway.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '启用' }).kbStatus).toBe('已启用');
    expect(gateway.listKnowledgeBases().total).toBe(1);
    expect(gateway.listKnowledgeBases({ kbName: '产品' }).rows[0]?.kbCode).toBe(kb.kbCode);
    expect(gateway.getKnowledgeBase({ kbCode: kb.kbCode }).kbDescription).toBe('说明');
    expect(gateway.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '停用' }).kbStatus).toBe('已停用');
  });

  it('数据源命令端到端：登记→启停→同步→列表（凭据只出脱敏值）', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = gateway.saveKnowledgeBase({ kbName: '产品知识库' });
    gateway.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '启用' });
    const ds = gateway.saveDataSource({
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取',
      accessType: 'API 拉取',
      accessConfig: JSON.stringify({
        token: 'secret-token',
        documents: [{ docName: '远端.pdf', docType: 'PDF', fileSource: 'https://example.invalid/a', fileSizeKb: 2, content: '远端正文' }],
      }),
    });
    expect(ds.accessConfigMasked).not.toContain('secret-token');
    expect(gateway.toggleDataSource({ dataSourceCode: ds.dataSourceCode, action: '停用' }).enabledStatus).toBe('停用');
    gateway.toggleDataSource({ dataSourceCode: ds.dataSourceCode, action: '启用' });
    const synced = gateway.syncDataSource({ dataSourceCode: ds.dataSourceCode });
    expect(synced.documentCount).toBe(1);
    expect(gateway.listDataSources({ kbCode: kb.kbCode }).total).toBe(1);
  });

  it('文档命令端到端：上传→触发解析→执行任务→详情→列表', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    const uploaded = gateway.uploadDocument({
      kbCode: kb.kbCode,
      dataSourceCode: ds.dataSourceCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/a.pdf',
      fileSizeKb: 3,
      content: '知识库检索链路',
    });
    expect(uploaded.document.docStatus).toBe('待解析');
    const triggered = gateway.triggerParse({ docCode: uploaded.document.docCode });
    expect(triggered.task.taskStatus).toBe('待执行');
    const parsed = gateway.runParseTask({ parseTaskId: triggered.task.parseTaskId });
    expect(parsed.document.docStatus).toBe('已索引');
    expect(gateway.getDocumentDetail({ docCode: uploaded.document.docCode }).chunks.length).toBeGreaterThan(0);
    expect(gateway.listDocuments({ kbCode: kb.kbCode }).total).toBe(1);
  });

  it('推送、查询、导出与检索命令透传', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = createEnabledKb(harness);
    const push = gateway.saveDataSource({
      kbCode: kb.kbCode,
      dataSourceName: '推送通道',
      accessType: 'API 推送',
      accessConfig: '{"ingestKey":"key-1"}',
    });
    expect(
      gateway.pushDocument({
        dataSourceCode: push.dataSourceCode,
        ingestKey: 'key-1',
        docName: '推送.txt',
        docType: 'TXT',
        fileSource: 'push://1',
        fileSizeKb: 1,
        content: '推送正文',
      }).documentCount,
    ).toBe(1);
    const doc = uploadDoc(harness, kb.kbCode, { docName: '检索文档.pdf', content: '检索链路' });
    const triggered = gateway.triggerParse({ docCode: doc.docCode });
    gateway.runParseTask({ parseTaskId: triggered.task.parseTaskId });
    expect(gateway.queryDocuments().reportRef).toBe('REP-02');
    expect(gateway.queryDocuments({ keyword: '检索' }).total).toBe(1);
    expect(gateway.exportDocuments({ format: 'CSV' }).rowCount).toBe(2);
    const search = gateway.searchKnowledge({ kbCode: kb.kbCode, keyword: '检索', graphEnhanced: true });
    expect(search.degraded).toBe(true);
    expect(search.totalHits).toBe(1);
  });

  it('DomainError 中文提示原样透传给界面', () => {
    const harness = createHarness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    expect(() => gateway.getKnowledgeBase({ kbCode: 'KB-缺失' })).toThrowError('知识库不存在或已删除');
    const denied = createKnowledgeClientGateway(harness.api, NO_ROLE);
    const failure = failureOf(() => denied.saveKnowledgeBase({ kbName: '越权库' }));
    expect(failure.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(failure.message).toBe('缺少执行「新建/维护知识库」所需的权限');
  });
});

describe('Slice 4 网关命令（作废链 / 抽取对账 / REP-06）', () => {
  it('作废命令端到端：FUNC-29 登记→B-12 清理→FUNC-10 级联', () => {
    const harness = createSlice4Harness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const voided = gateway.voidKnowledgeDocument({ docCode: parsed.document.docCode });
    expect(voided.document.docStatus).toBe('作废中');
    expect(voided.task.taskStatus).toBe('待执行');
    const cleaned = gateway.runVoidTask({ voidTaskId: voided.task.voidTaskId });
    expect(cleaned.document.docStatus).toBe('已作废');
    expect(cleaned.invalidatedObjectCount).toBe(2);
    expect(cleaned.invalidatedLinkCount).toBe(1);
    expect(cleaned.indexedDocumentCount).toBe(0);
    gateway.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '停用' });
    expect(gateway.voidKnowledgeBase({ kbCode: kb.kbCode })).toEqual({
      kbCode: kb.kbCode,
      kbStatus: '已作废',
      voidedDocumentCount: 0,
      convergedTaskCount: 0,
      invalidatedObjectCount: 0,
      invalidatedLinkCount: 0,
    });
    expect(gateway.getKnowledgeBase({ kbCode: kb.kbCode }).kbStatus).toBe('已作废');
  });

  it('抽取对账命令透传：B-09 指定任务标识执行并回传实例计数', () => {
    const harness = createSlice4Harness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = createOntologyKb(harness);
    harness.schemaPort.setSchema(null);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    expect(parsed.extractionTask).toBeUndefined();
    harness.schemaPort.setSchema(SCHEMA);
    const worker = new ExtractionWorker(
      harness.store,
      harness.schemaPort,
      new LocalRuleExtractionProvider(),
      harness.graph,
    );
    const pending = worker.enqueueAfterParse(INDEXER, parsed.document.docCode);
    const executed = gateway.runExtractionTask({ extractionTaskId: pending.extractionTaskId });
    expect(executed.task.taskStatus).toBe('成功');
    expect(executed.objectCount).toBe(2);
    expect(executed.linkCount).toBe(1);
    expect(executed.degraded).toBe(false);
    expect(executed.document.docCode).toBe(parsed.document.docCode);
    expect(failureOf(() => gateway.runExtractionTask({ extractionTaskId: pending.extractionTaskId })).message).toBe(
      '本体抽取任务不处于待执行状态',
    );
  });

  it('图谱查询与导出命令透传：缺省条件、过滤条件与双格式字节', () => {
    const harness = createSlice4Harness();
    const gateway = createKnowledgeClientGateway(harness.api, ACTOR);
    const kb = createOntologyKb(harness);
    parseIndexedDoc(harness, kb.kbCode);
    const all = gateway.queryOntologyGraph();
    expect(all.reportRef).toBe('REP-06');
    expect(all.behaviorRef).toBe('Q-06');
    expect(all.total).toBe(2);
    expect(all.pageSize).toBe(20);
    expect(all.summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
    expect(gateway.queryOntologyGraph({ kbCode: kb.kbCode, objectTypeKey: 'Supplier' }).total).toBe(1);
    expect(gateway.queryOntologyGraph({ objectStatus: ['失效'] }).total).toBe(0);
    expect(gateway.queryOntologyGraph({ keyword: '螺栓' }).total).toBe(1);
    expect(gateway.queryOntologyGraph({ linkTypeKey: 'supplies' }).links).toHaveLength(1);
    const xlsx = gateway.exportOntologyGraph({ kbCode: kb.kbCode, format: 'XLSX' });
    expect(xlsx.content).toBeInstanceOf(Uint8Array);
    expect(xlsx.rowCount).toBe(2);
    expect(xlsx.linkRowCount).toBe(1);
    const csv = gateway.exportOntologyGraph({ format: 'CSV' });
    expect(csv.rowCount).toBe(2);
    expect(csv.linkRowCount).toBe(0);
    expect(csv.fileName.endsWith('.csv')).toBe(true);
  });

  it('无角色主体经网关调用作废与图谱查询同样被拒绝，中文提示逐字透传', () => {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode);
    const denied = createKnowledgeClientGateway(harness.api, NO_ROLE);
    const cases: ReadonlyArray<readonly [string, () => unknown]> = [
      ['作废知识库', () => denied.voidKnowledgeBase({ kbCode: kb.kbCode })],
      ['作废知识文档', () => denied.voidKnowledgeDocument({ docCode: parsed.document.docCode })],
      ['查询本体对象实例与链接实例', () => denied.queryOntologyGraph({ kbCode: kb.kbCode })],
      ['查询本体对象实例与链接实例', () => denied.exportOntologyGraph({ format: 'CSV' })],
    ];
    for (const [name, action] of cases) {
      const failure = failureOf(action);
      expect(failure.code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect(failure.message).toBe(`缺少执行「${name}」所需的权限`);
    }
    expect(harness.store.documents.list()[0]?.docStatus).toBe('已索引');
    expect(harness.store.voidTasks.listAll()).toEqual([]);
  });
});
