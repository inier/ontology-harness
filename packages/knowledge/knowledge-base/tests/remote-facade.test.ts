import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { Context } from '@deepseek-ai/cordis';
import { KnowledgeRemoteController, type KnowledgeRemoteContext } from '../src/api/remote.js';
import type { KnowledgeApi } from '../src/api/knowledge-api.js';
import { DEFAULT_KNOWLEDGE_PLUGIN_ACTOR } from '../src/plugin.js';
import {
  ACTOR,
  NO_ROLE,
  createEnabledKb,
  createHarness,
  createUploadDataSource,
  uploadDoc,
  type Harness,
} from './helpers.js';

/**
 * Host Remote 门面单测：每个 @Remote 方法委托既有服务且入参透传；
 * DomainError 在边界转 RemoteError，保留 code 与中文原文，cause 挂原异常。
 *
 * 用真实 @deepseek-ai/dsh-typert-protocol 与真实 cordis Context 驱动：
 * TypertRemoteService 继承 cordis Service，构造即 ctx.reflect.provide，替身 ctx 无法满足。
 */

/** 真实 cordis Context；api 缺席时不 provide，门面按前置条件分支失败。 */
function hostContext(api?: KnowledgeApi): KnowledgeRemoteContext {
  const ctx = new Context();
  if (api !== undefined) ctx.provide('knowledgeBase', api);
  return ctx as unknown as KnowledgeRemoteContext;
}

function controllerOf(harness: Harness, actor = ACTOR): KnowledgeRemoteController {
  return new KnowledgeRemoteController(hostContext(harness.api), { actor });
}

function remoteFailureOf(action: () => unknown): RemoteError {
  try {
    action();
  } catch (error) {
    if (error instanceof RemoteError) return error;
    throw error;
  }
  throw new Error('预期抛出 RemoteError，但调用成功');
}

describe('KnowledgeRemoteController 委托与入参透传', () => {
  it('actor() 透出配置主体的角色与已授予权限', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const actor = controller.actor();
    expect(actor.actorId).toBe('kb-admin');
    expect(actor.roles).toEqual(['ROLE-02']);
    expect(actor.permissions).toContain('PERM-FUNC-06');
  });

  it('未配置主体时沿用 DEFAULT_KNOWLEDGE_PLUGIN_ACTOR（ROLE-02 + ROLE-AUTO-02）', () => {
    const harness = createHarness();
    const controller = new KnowledgeRemoteController(hostContext(harness.api));
    expect(controller.actor().actorId).toBe(DEFAULT_KNOWLEDGE_PLUGIN_ACTOR.actorId);
    expect(controller.actor().roles).toEqual(['ROLE-02', 'ROLE-AUTO-02']);
  });

  it('知识库命令逐字委托：登记→启用→列表→详情→停用→作废', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const kb = controller.saveKnowledgeBase({ kbName: '产品知识库', kbDescription: '说明' });
    expect(kb.kbStatus).toBe('草稿');
    expect(controller.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '启用' }).kbStatus).toBe('已启用');
    expect(controller.listKnowledgeBases({ kbName: '产品' }).total).toBe(1);
    expect(controller.getKnowledgeBase({ kbCode: kb.kbCode }).kbDescription).toBe('说明');
    expect(controller.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '停用' }).kbStatus).toBe('已停用');
    const voided = controller.voidKnowledgeBase({ kbCode: kb.kbCode });
    expect(voided.kbStatus).toBe('已作废');
  });

  it('数据源命令委托且凭据只出脱敏值，同步入库篇数透传', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const kb = controller.saveKnowledgeBase({ kbName: '产品知识库' });
    controller.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '启用' });
    const ds = controller.saveDataSource({
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取',
      accessType: 'API 拉取',
      accessConfig: JSON.stringify({
        token: 'secret-token',
        documents: [{ docName: '远端.pdf', docType: 'PDF', fileSource: 'https://example.invalid/a', fileSizeKb: 2, content: '远端正文' }],
      }),
    });
    expect(ds.accessConfigMasked).not.toContain('secret-token');
    expect(controller.toggleDataSource({ dataSourceCode: ds.dataSourceCode, action: '停用' }).enabledStatus).toBe('停用');
    controller.toggleDataSource({ dataSourceCode: ds.dataSourceCode, action: '启用' });
    expect(controller.syncDataSource({ dataSourceCode: ds.dataSourceCode }).documentCount).toBe(1);
    expect(controller.listDataSources({ kbCode: kb.kbCode }).total).toBe(1);
  });

  it('文档命令委托：上传→触发解析→执行任务→详情→列表→作废→执行作废任务', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    const uploaded = controller.uploadDocument({
      kbCode: kb.kbCode,
      dataSourceCode: ds.dataSourceCode,
      docName: '说明.pdf',
      docType: 'PDF',
      fileSource: 'local/product.pdf',
      fileSizeKb: 12,
      content: '本体驱动 Harness 知识库链路说明。',
    });
    const queued = controller.triggerParse({ docCode: uploaded.document.docCode });
    const parsed = controller.runParseTask({ parseTaskId: queued.task.parseTaskId });
    expect(parsed.document.docStatus).toBe('已索引');
    expect(controller.getDocumentDetail({ docCode: uploaded.document.docCode }).chunks.length).toBeGreaterThan(0);
    expect(controller.listDocuments({ kbCode: kb.kbCode }).total).toBe(1);
    const voided = controller.voidKnowledgeDocument({ docCode: uploaded.document.docCode });
    const result = controller.runVoidTask({ voidTaskId: voided.task.voidTaskId });
    expect(result.task.taskStatus).toBe('成功');
  });

  it('查询/导出/检索命令委托：REP-02 报告号与检索命中透传', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    const doc = uploadDoc(harness, kb.kbCode, { dataSourceCode: ds.dataSourceCode, content: '检索命中正文' });
    const queued = controller.triggerParse({ docCode: doc.docCode });
    controller.runParseTask({ parseTaskId: queued.task.parseTaskId });
    expect(controller.queryDocuments({ kbCode: kb.kbCode }).reportRef).toBe('REP-02');
    expect(controller.exportDocuments({ format: 'CSV' }).rowCount).toBe(1);
    const search = controller.searchKnowledge({ kbCode: kb.kbCode, keyword: '检索' });
    expect(search.hits.length).toBe(1);
    expect(controller.queryOntologyGraph({ kbCode: kb.kbCode }).reportRef).toBe('REP-06');
    expect(controller.exportOntologyGraph({ format: 'CSV' }).format).toBe('CSV');
  });

  it('23 个方法 + actor 与网关端口逐字同名', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const names = [
      'actor',
      'listKnowledgeBases',
      'getKnowledgeBase',
      'saveKnowledgeBase',
      'toggleKnowledgeBase',
      'voidKnowledgeBase',
      'listDataSources',
      'saveDataSource',
      'toggleDataSource',
      'syncDataSource',
      'listDocuments',
      'getDocumentDetail',
      'uploadDocument',
      'triggerParse',
      'runParseTask',
      'voidKnowledgeDocument',
      'runVoidTask',
      'runExtractionTask',
      'pushDocument',
      'queryDocuments',
      'exportDocuments',
      'queryOntologyGraph',
      'exportOntologyGraph',
      'searchKnowledge',
    ] as const;
    for (const name of names) {
      expect(typeof controller[name], name).toBe('function');
    }
  });
});

describe('KnowledgeRemoteController 失败边界', () => {
  it('DomainError → RemoteError：code / 中文 message / details 原样保留，cause 挂原异常', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    controller.saveKnowledgeBase({ kbName: '产品知识库' });
    const error = remoteFailureOf(() => controller.saveKnowledgeBase({ kbName: '产品知识库' }));
    expect(error.code).toBe(ERROR_CODES.DUPLICATE_CODE);
    expect(error.message).toBe('知识库名称已存在');
    expect(error.details).toEqual({ kbName: '产品知识库' });
    expect(error.cause).toBeInstanceOf(DomainError);
    expect((error.cause as DomainError).code).toBe(ERROR_CODES.DUPLICATE_CODE);
  });

  it('权限守卫失败转 RemoteError，中文文案与行为名一致', () => {
    const harness = createHarness();
    const controller = controllerOf(harness, NO_ROLE);
    const error = remoteFailureOf(() => controller.saveKnowledgeBase({ kbName: '产品知识库' }));
    expect(error.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(error.message).toBe('缺少执行「新建/维护知识库」所需的权限');
    expect(error.details).toEqual({
      behaviorRef: 'FUNC-06',
      requiredPermissions: ['PERM-FUNC-06'],
      missingPermissions: ['PERM-FUNC-06'],
      roles: [],
    });
  });

  it('knowledgeBase 服务缺席时按前置条件失败，中文提示明确', () => {
    const controller = new KnowledgeRemoteController(hostContext());
    const error = remoteFailureOf(() => controller.listKnowledgeBases({}));
    expect(error.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(error.message).toBe('知识库服务尚未装载，无法执行远端调用');
  });

  it('Host 前置条件失败（已启用知识库不可作废）原样透传', () => {
    const harness = createHarness();
    const controller = controllerOf(harness);
    const kb = createEnabledKb(harness);
    const error = remoteFailureOf(() => controller.voidKnowledgeBase({ kbCode: kb.kbCode }));
    expect(error.code).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(error.message).toBe('仅草稿或已停用的知识库可作废');
  });
});