import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import {
  ACTOR,
  codeOf,
  createEnabledKb,
  createHarness,
  createKb,
  createPullDataSource,
  createUploadDataSource,
  messageOf,
  patchDoc,
  patchKb,
  uploadDoc,
} from './helpers.js';

describe('FUNC-07 上传/录入知识文档', () => {
  it('入库置待解析、回填数据源与知识库统计', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    const result = harness.api.uploadDocument(ACTOR, {
      kbCode: kb.kbCode,
      dataSourceCode: ds.dataSourceCode,
      docName: '产品说明.pdf',
      docType: 'PDF',
      fileSource: 'local/product.pdf',
      fileSizeKb: 12.5,
      contentSummary: '产品说明摘要',
      content: '正文内容',
    });
    expect(result.document.docStatus).toBe('待解析');
    expect(result.document.dataSourceCode).toBe(ds.dataSourceCode);
    expect(result.document.dataSourceName).toBe('手工上传');
    expect(result.document.kbName).toBe('产品知识库');
    expect(result.document.chunkCount).toBe(0);
    expect(result.document.parseTaskId).toBeUndefined();
    expect(result.documentCount).toBe(1);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).documentCount).toBe(1);
  });

  it('草稿与已停用知识库同样可入库，已作废拒绝', () => {
    const harness = createHarness();
    const draft = createKb(harness, '草稿库');
    expect(uploadDoc(harness, draft.kbCode).docStatus).toBe('待解析');
    const enabled = createEnabledKb(harness, '启用库');
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: enabled.kbCode, action: '停用' });
    expect(uploadDoc(harness, enabled.kbCode).docStatus).toBe('待解析');
    patchKb(harness, enabled.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => uploadDoc(harness, enabled.kbCode))).toBe('所属知识库状态不允许入库文档');
    expect(codeOf(() => uploadDoc(harness, enabled.kbCode))).toBe(ERROR_CODES.PRECONDITION_FAILED);
  });

  it('知识库不存在抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(messageOf(() => uploadDoc(harness, 'KB-缺失'))).toBe('知识库不存在或已删除');
  });

  it('数据源不属于该知识库时拒绝入库', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const other = createEnabledKb(harness, '另一个库');
    const ds = createUploadDataSource(harness, other.kbCode);
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { dataSourceCode: ds.dataSourceCode }))).toBe(
      '来源数据源不属于该知识库',
    );
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { dataSourceCode: 'DS-缺失' }))).toBe(
      '知识数据源不存在或已删除',
    );
  });

  it('文档名称/文件来源必填，类型须在字典内，文件大小须大于 0', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { docName: ' ' }))).toBe('文档名称不能为空');
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { fileSource: '' }))).toBe('文件来源不能为空');
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { fileSizeKb: 0 }))).toBe('文件大小必须大于 0');
    expect(messageOf(() => uploadDoc(harness, kb.kbCode, { docType: 'UNKNOWN' as never }))).toBe(
      '文档类型不在 DOC_TYPE 字典范围内',
    );
    expect(codeOf(() => uploadDoc(harness, kb.kbCode, { fileSizeKb: -1 }))).toBe(ERROR_CODES.REF_07);
  });

  it('校验失败整体回滚，不留下半条文档与统计', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    uploadDoc(harness, kb.kbCode);
    expect(() => uploadDoc(harness, kb.kbCode, { fileSizeKb: 0 })).toThrow();
    expect(harness.api.listDocuments(ACTOR, { kbCode: kb.kbCode }).total).toBe(1);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).documentCount).toBe(1);
  });

  it('十种文档类型均可入库', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const types = ['PDF', 'WORD', 'MARKDOWN', 'TXT', 'HTML', 'URL', 'EXCEL', 'IMAGE', 'AUDIO', 'VIDEO'] as const;
    for (const docType of types) {
      expect(uploadDoc(harness, kb.kbCode, { docType, docName: `${docType} 文档` }).docType).toBe(docType);
    }
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).documentCount).toBe(types.length);
  });
});

describe('API 推送接入（ingest key 校验）', () => {
  function pushDataSource(
    harness: ReturnType<typeof createHarness>,
    kbCode: string,
    ingestKey = 'key-1',
    dataSourceName = '推送通道',
  ) {
    return harness.api.saveDataSource(ACTOR, {
      kbCode,
      dataSourceName,
      accessType: 'API 推送',
      accessConfig: JSON.stringify({ ingestKey }),
    });
  }

  it('key 正确时入库置待解析并累加统计', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = pushDataSource(harness, kb.kbCode);
    const result = harness.api.pushDocument(ACTOR, {
      dataSourceCode: ds.dataSourceCode,
      ingestKey: 'key-1',
      docName: '推送文档.txt',
      docType: 'TXT',
      fileSource: 'push://1',
      fileSizeKb: 3,
      content: '推送正文',
    });
    expect(result.document.docStatus).toBe('待解析');
    expect(result.document.dataSourceCode).toBe(ds.dataSourceCode);
    expect(result.documentCount).toBe(1);
  });

  it('key 错误或缺失时拒绝，非推送类型数据源拒绝', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = pushDataSource(harness, kb.kbCode);
    const base = {
      dataSourceCode: ds.dataSourceCode,
      docName: '推送文档.txt',
      docType: 'TXT' as const,
      fileSource: 'push://1',
      fileSizeKb: 3,
    };
    expect(messageOf(() => harness.api.pushDocument(ACTOR, { ...base, ingestKey: 'wrong' }))).toBe(
      '推送 ingest key 校验失败',
    );
    expect(codeOf(() => harness.api.pushDocument(ACTOR, { ...base, ingestKey: 'wrong' }))).toBe(
      ERROR_CODES.INGEST_KEY_INVALID,
    );
    const noKey = pushDataSource(harness, kb.kbCode, '', '无 key 通道');
    expect(codeOf(() => harness.api.pushDocument(ACTOR, { ...base, dataSourceCode: noKey.dataSourceCode, ingestKey: '' }))).toBe(
      ERROR_CODES.INGEST_KEY_INVALID,
    );
    const upload = createUploadDataSource(harness, kb.kbCode);
    expect(messageOf(() => harness.api.pushDocument(ACTOR, { ...base, dataSourceCode: upload.dataSourceCode, ingestKey: 'key-1' }))).toBe(
      '该数据源不是 API 推送接入类型',
    );
  });

  it('数据源停用或知识库已作废时拒绝推送', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = pushDataSource(harness, kb.kbCode);
    const base = {
      dataSourceCode: ds.dataSourceCode,
      ingestKey: 'key-1',
      docName: '推送文档.txt',
      docType: 'TXT' as const,
      fileSource: 'push://1',
      fileSizeKb: 3,
    };
    harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '停用' });
    expect(messageOf(() => harness.api.pushDocument(ACTOR, base))).toBe('数据源未启用，不能推送文档');
    harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '启用' });
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => harness.api.pushDocument(ACTOR, base))).toBe('所属知识库已作废，不能推送文档');
  });

  it('非 JSON 接入配置推送时抛 DomainError，异常不回显凭据明文', () => {
    const cases = [
      { name: 'k=v 通道', accessConfig: 'ingestKey=abc123', secret: 'abc123' },
      { name: '不可识别通道', accessConfig: 'some-opaque-config', secret: 'some-opaque-config' },
    ];
    for (const item of cases) {
      const harness = createHarness();
      const kb = createEnabledKb(harness);
      const ds = harness.api.saveDataSource(ACTOR, {
        kbCode: kb.kbCode,
        dataSourceName: item.name,
        accessType: 'API 推送',
        accessConfig: item.accessConfig,
      });
      let thrown: unknown;
      try {
        harness.api.pushDocument(ACTOR, {
          dataSourceCode: ds.dataSourceCode,
          ingestKey: 'abc123',
          docName: '推送文档.txt',
          docType: 'TXT',
          fileSource: 'push://1',
          fileSizeKb: 3,
          content: '推送正文',
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(DomainError);
      const failure = thrown as DomainError;
      expect(failure.code).toBe(ERROR_CODES.CREDENTIAL_INVALID);
      expect(failure.message).toBe('数据源接入配置不是合法 JSON，无法推送文档');
      expect(failure.message).not.toContain(item.secret);
      expect(JSON.stringify(failure.details)).not.toContain(item.secret);
      expect(failure.details).toEqual({ dataSourceCode: ds.dataSourceCode });
      expect(harness.store.documents.list()).toHaveLength(0);
      expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).documentCount).toBe(0);
    }
  });
});

describe('FUNC-08 触发文档解析与索引（入队 B-07）', () => {
  it('待解析文档触发后置解析中并创建待执行任务', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const result = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(result.document.docStatus).toBe('解析中');
    expect(result.document.parseTaskId).toBe(result.task.parseTaskId);
    expect(result.task.taskStatus).toBe('待执行');
    expect(result.task.attemptCount).toBe(0);
    expect(result.task.docCode).toBe(doc.docCode);
    expect(result.task.kbCode).toBe(kb.kbCode);
  });

  it('解析失败文档可重新触发，任务重试次数递增', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: undefined });
    const first = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const failed = harness.api.runParseTask(ACTOR, { parseTaskId: first.task.parseTaskId });
    expect(failed.document.docStatus).toBe('解析失败');
    const second = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(second.task.attemptCount).toBe(1);
    expect(second.document.parseFailureReason).toBeUndefined();
    expect(second.document.docStatus).toBe('解析中');
  });

  it('已索引/解析中文档不可重复触发，知识库已作废拒绝触发', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(messageOf(() => harness.api.triggerParse(ACTOR, { docCode: doc.docCode }))).toBe(
      '仅待解析或解析失败的文档可触发解析',
    );
    harness.api.runParseTask(ACTOR, { parseTaskId: triggered.task.parseTaskId });
    expect(codeOf(() => harness.api.triggerParse(ACTOR, { docCode: doc.docCode }))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    const another = uploadDoc(harness, kb.kbCode, { docName: '另一篇.pdf' });
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => harness.api.triggerParse(ACTOR, { docCode: another.docCode }))).toBe(
      '所属知识库已作废，不能触发解析',
    );
  });

  it('文档不存在抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.triggerParse(ACTOR, { docCode: 'DOC-缺失' }))).toBe('知识文档不存在或已删除');
  });
});

describe('文档读接口（S07 grdList / S08 详情）', () => {
  it('按知识库/数据源/状态过滤并分页', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    uploadDoc(harness, kb.kbCode, { dataSourceCode: ds.dataSourceCode });
    uploadDoc(harness, kb.kbCode, { docName: '第二篇.pdf' });
    const page = harness.api.listDocuments(ACTOR, { kbCode: kb.kbCode, pageSize: 1 });
    expect(page.total).toBe(2);
    expect(page.totalPages).toBe(2);
    expect(page.rows).toHaveLength(1);
    expect(harness.api.listDocuments(ACTOR, { dataSourceCode: ds.dataSourceCode }).total).toBe(1);
    expect(harness.api.listDocuments(ACTOR, { docStatus: ['待解析'] }).total).toBe(2);
    expect(harness.api.listDocuments(ACTOR, { docStatus: ['已索引'] }).total).toBe(0);
    expect(harness.api.listDocuments(ACTOR, { kbCode: 'KB-缺失' }).total).toBe(0);
  });

  it('详情返回分块与任务，未解析时分块为空', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const detail = harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode });
    expect(detail.document.docCode).toBe(doc.docCode);
    expect(detail.chunks).toEqual([]);
    expect(detail.task).toBeUndefined();
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.runParseTask(ACTOR, { parseTaskId: triggered.task.parseTaskId });
    const parsed = harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode });
    expect(parsed.chunks.length).toBeGreaterThan(0);
    expect(parsed.chunks[0]?.chunkSeq).toBe(1);
    expect(parsed.task?.taskStatus).toBe('成功');
    expect(parsed.document.chunkCount).toBe(parsed.chunks.length);
    expect(messageOf(() => harness.api.getDocumentDetail(ACTOR, { docCode: 'DOC-缺失' }))).toBe(
      '知识文档不存在或已删除',
    );
  });

  it('逻辑删除的文档不出现在读接口', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    patchDoc(harness, doc.docCode, { flag: 1 });
    expect(harness.api.listDocuments(ACTOR).total).toBe(0);
    expect(codeOf(() => harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }))).toBe(ERROR_CODES.NOT_FOUND);
  });
});
