import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { createKnowledgeClientGateway } from '../src/api/client-gateway.js';
import { ACTOR, NO_ROLE, createEnabledKb, createHarness, createUploadDataSource, uploadDoc } from './helpers.js';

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
    try {
      denied.saveKnowledgeBase({ kbName: '越权库' });
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.PERMISSION_DENIED);
      expect((error as Error).message).toBe('缺少执行「新建/维护知识库」所需的权限');
    }
  });
});
