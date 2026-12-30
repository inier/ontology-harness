import { describe, expect, it } from 'vitest';
import { ERROR_CODES, KNOWLEDGE_BASE_DISABLED } from '@ontology-harness/contracts';
import { ACTOR, codeOf, createEnabledKb, createHarness, createKb, messageOf, patchKb } from './helpers.js';

describe('FUNC-06 新建/维护知识库', () => {
  it('新建默认草稿、本体停用、统计为 0，编码唯一', () => {
    const harness = createHarness();
    const first = createKb(harness, '产品知识库');
    const second = createKb(harness, '研发知识库');
    expect(first.kbStatus).toBe('草稿');
    expect(first.ontologyEnabled).toBe('停用');
    expect(first.documentCount).toBe(0);
    expect(first.indexedDocumentCount).toBe(0);
    expect(first.enabledAt).toBeUndefined();
    expect(first.createdAt).toBe('2026-12-30T10:00:00.000Z');
    expect(second.kbCode).not.toBe(first.kbCode);
  });

  it('名称必填且长度受 REF-04 约束', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '  ' }))).toBe('知识库名称不能为空');
    expect(codeOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '  ' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '库' }))).toBe(
      '知识库名称长度必须为 2～50 个字符',
    );
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: 'a'.repeat(51) }))).toBe(
      '知识库名称长度必须为 2～50 个字符',
    );
  });

  it('名称重复拒绝，维护自身同名放行', () => {
    const harness = createHarness();
    const kb = createKb(harness, '产品知识库');
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '产品知识库' }))).toBe('知识库名称已存在');
    expect(codeOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '产品知识库' }))).toBe(ERROR_CODES.DUPLICATE_CODE);
    const updated = harness.api.saveKnowledgeBase(ACTOR, {
      kbCode: kb.kbCode,
      kbName: '产品知识库',
      kbDescription: '维护后的说明',
    });
    expect(updated.kbDescription).toBe('维护后的说明');
    expect(updated.updatedAt).toBe('2026-12-30T10:00:00.000Z');
  });

  it('启用本体时本体模型编码必填，停用时无需', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbName: '本体库', ontologyEnabled: '启用' }))).toBe(
      '启用本体时本体模型编码必填',
    );
    const kb = harness.api.saveKnowledgeBase(ACTOR, {
      kbName: '本体库',
      ontologyEnabled: '启用',
      ontologyModelCode: 'MODEL-001',
    });
    expect(kb.ontologyEnabled).toBe('启用');
    expect(kb.ontologyModelCode).toBe('MODEL-001');
  });

  it('维护不改状态与统计字段（yaml 后置：统计只读）', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    patchKb(harness, kb.kbCode, { documentCount: 7, indexedDocumentCount: 3 });
    const updated = harness.api.saveKnowledgeBase(ACTOR, { kbCode: kb.kbCode, kbName: '改名后的库' });
    expect(updated.kbStatus).toBe('已启用');
    expect(updated.documentCount).toBe(7);
    expect(updated.indexedDocumentCount).toBe(3);
  });

  it('维护不存在的知识库抛 NOT_FOUND；已作废知识库拒绝维护', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbCode: 'KB-缺失', kbName: '任意名称' }))).toBe(
      '知识库不存在或已删除',
    );
    const kb = createKb(harness);
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbCode: kb.kbCode, kbName: '再维护' }))).toBe(
      '已作废的知识库不允许维护',
    );
    expect(codeOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbCode: kb.kbCode, kbName: '再维护' }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
  });

  it('统计字段违反 INV-07 时维护被拒绝', () => {
    const harness = createHarness();
    const kb = createKb(harness);
    patchKb(harness, kb.kbCode, { documentCount: 1, indexedDocumentCount: 2 });
    expect(messageOf(() => harness.api.saveKnowledgeBase(ACTOR, { kbCode: kb.kbCode, kbName: '异常统计库' }))).toBe(
      '已索引文档数不得大于文档数量',
    );
  });
});

describe('FUNC-09 启用/停用知识库（停用触发 B-06 / LJ-07）', () => {
  it('草稿→已启用写入 enabledAt，且不触发联动事件', () => {
    const harness = createHarness();
    const kb = createKb(harness);
    const result = harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' });
    expect(result.kbStatus).toBe('已启用');
    expect(result.enabledAt).toBe('2026-12-30T10:00:00.000Z');
    expect(result.invalidatedBindingCount).toBe(0);
    expect(result.markedAppCodes).toEqual([]);
    expect(harness.events.events).toHaveLength(0);
  });

  it('已启用→已停用发出 KNOWLEDGE_BASE_DISABLED 事件并保留 enabledAt', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const result = harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    expect(result.kbStatus).toBe('已停用');
    expect(result.enabledAt).toBe('2026-12-30T10:00:00.000Z');
    expect(harness.events.events).toHaveLength(1);
    expect(harness.events.events[0]).toMatchObject({
      eventName: KNOWLEDGE_BASE_DISABLED,
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-09',
      linkageRef: 'LJ-07',
      kbCode: kb.kbCode,
      kbName: kb.kbName,
      kbStatus: '已停用',
      occurredAt: '2026-12-30T10:00:00.000Z',
    });
  });

  it('已停用可再次启用；已启用重复启用与草稿停用均前置失败', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    expect(harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' }).kbStatus).toBe('已启用');
    expect(messageOf(() => harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' }))).toBe(
      '仅草稿或已停用的知识库可启用',
    );
    const draft = createKb(harness, '另一个草稿库');
    expect(messageOf(() => harness.api.toggleKnowledgeBase(ACTOR, { kbCode: draft.kbCode, action: '停用' }))).toBe(
      '仅已启用的知识库可停用',
    );
    expect(codeOf(() => harness.api.toggleKnowledgeBase(ACTOR, { kbCode: draft.kbCode, action: '停用' }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
  });

  it('不存在的知识库抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(codeOf(() => harness.api.toggleKnowledgeBase(ACTOR, { kbCode: 'KB-缺失', action: '启用' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('联动端口失败时整体回滚，知识库状态不变', () => {
    const harness = createHarness({
      bindingPort: {
        invalidateKbBindings: () => {
          throw new Error('B-06 联动失败');
        },
      },
    });
    const kb = createEnabledKb(harness);
    expect(() => harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' })).toThrowError(
      'B-06 联动失败',
    );
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).kbStatus).toBe('已启用');
  });

  it('联动端口返回的失效绑定数与应用编码透出到视图', () => {
    const harness = createHarness({
      bindingPort: {
        invalidateKbBindings: (command) => ({
          kbCode: command.kbCode,
          invalidatedBindingCount: 2,
          markedAppCodes: ['APP-1', 'APP-2'],
        }),
      },
    });
    const kb = createEnabledKb(harness);
    const result = harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    expect(result.invalidatedBindingCount).toBe(2);
    expect(result.markedAppCodes).toEqual(['APP-1', 'APP-2']);
  });
});

describe('知识库读接口（S05 grdList / S06 pslKb）', () => {
  it('按名称模糊与状态多选过滤，按名称中文排序并分页', () => {
    const harness = createHarness();
    createKb(harness, 'beta 库');
    createEnabledKb(harness, 'alpha 库');
    createKb(harness, 'gamma 库');
    const page = harness.api.listKnowledgeBases(ACTOR, { page: 1, pageSize: 2 });
    expect(page.total).toBe(3);
    expect(page.totalPages).toBe(2);
    expect(page.rows.map((row) => row.kbName)).toEqual(['alpha 库', 'beta 库']);
    expect(harness.api.listKnowledgeBases(ACTOR, { page: 2, pageSize: 2 }).rows.map((row) => row.kbName)).toEqual([
      'gamma 库',
    ]);
    expect(harness.api.listKnowledgeBases(ACTOR, { kbName: 'alpha' }).total).toBe(1);
    expect(harness.api.listKnowledgeBases(ACTOR, { kbStatus: ['已启用'] }).rows.map((row) => row.kbStatus)).toEqual([
      '已启用',
    ]);
    expect(harness.api.listKnowledgeBases(ACTOR).pageSize).toBe(20);
  });

  it('分页参数非法时抛中文校验错误', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.listKnowledgeBases(ACTOR, { page: 0 }))).toBe('页码必须是大于等于 1 的整数');
    expect(messageOf(() => harness.api.listKnowledgeBases(ACTOR, { page: 1.5 }))).toBe('页码必须是大于等于 1 的整数');
    expect(messageOf(() => harness.api.listKnowledgeBases(ACTOR, { pageSize: 0 }))).toBe(
      '每页条数必须是大于等于 1 的整数',
    );
    expect(messageOf(() => harness.api.listKnowledgeBases(ACTOR, { pageSize: 101 }))).toBe('每页条数不得超过 100');
    expect(codeOf(() => harness.api.listKnowledgeBases(ACTOR, { pageSize: 101 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
  });

  it('空结果集分页仍返回 totalPages=1', () => {
    const harness = createHarness();
    const page = harness.api.listKnowledgeBases(ACTOR);
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.totalPages).toBe(1);
  });

  it('getKnowledgeBase 命中与未命中', () => {
    const harness = createHarness();
    const kb = createKb(harness);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).kbName).toBe('产品知识库');
    expect(messageOf(() => harness.api.getKnowledgeBase(ACTOR, { kbCode: 'KB-缺失' }))).toBe('知识库不存在或已删除');
  });
});
