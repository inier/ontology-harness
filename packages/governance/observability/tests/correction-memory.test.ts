import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type SaveCorrectionMemoryCommand } from '@ontology-harness/contracts';
import { CorrectionMemoryService } from '../src/services/correction-memory-service.js';
import {
  NO_ROLE,
  ROLE_ADMIN,
  codeOf,
  detailsOf,
  memoryRecord,
  messageOf,
  storeWithMemories,
} from './helpers.js';

const BASE_SAVE: SaveCorrectionMemoryCommand = {
  question: 'ACME 供应商所在城市',
  wrongAnswer: '北京',
  correction: '上海',
  memoryType: '纠错',
};

describe('纠错记忆台账查询 list', () => {
  it('默认分页、按 updatedAt 降序与 memoryId 升序稳定排序', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(
        memoryRecord({
          memoryId: 'CM-0002',
          id: 'a',
          question: '问题二',
          updatedAt: '2027-01-02T00:00:00.000Z',
        }),
        memoryRecord({
          memoryId: 'CM-0001',
          id: 'b',
          question: '问题一',
          updatedAt: '2027-01-02T00:00:00.000Z',
        }),
        memoryRecord({
          memoryId: 'CM-0003',
          id: 'c',
          question: '问题三',
          updatedAt: '2027-01-03T00:00:00.000Z',
        }),
      ),
    );
    const page = service.list(ROLE_ADMIN);
    expect(page.rows.map((row) => row.memoryId)).toEqual(['CM-0003', 'CM-0001', 'CM-0002']);
    expect(page).toMatchObject({ total: 3, page: 1, pageSize: 20, totalPages: 1 });
    const second = service.list(ROLE_ADMIN, { page: 2, pageSize: 2 });
    expect(second.rows.map((row) => row.memoryId)).toEqual(['CM-0002']);
    expect(second.totalPages).toBe(2);
  });

  it('按类型、状态与关键词（小写不区分）过滤，关键词覆盖问题/错误答案/纠正结果', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(
        memoryRecord({ memoryId: 'CM-0001', id: 'a', memoryType: '纠错', memoryStatus: '生效', question: 'ACME 供应商所在城市', correction: '上海' }),
        memoryRecord({ memoryId: 'CM-0002', id: 'b', memoryType: '拒答', memoryStatus: '待复核', question: '内部薪酬数据', wrongAnswer: '保密', correction: '不应透露' }),
        memoryRecord({ memoryId: 'CM-0003', id: 'c', memoryType: '反馈', memoryStatus: '停用', question: '财务口径', wrongAnswer: '旧口径', correction: '以财务系统为准' }),
      ),
    );
    expect(service.list(ROLE_ADMIN, { memoryType: '拒答' }).rows.map((r) => r.memoryId)).toEqual(['CM-0002']);
    expect(service.list(ROLE_ADMIN, { memoryStatus: '停用' }).rows.map((r) => r.memoryId)).toEqual(['CM-0003']);
    expect(service.list(ROLE_ADMIN, { keyword: 'acme' }).rows.map((r) => r.memoryId)).toEqual(['CM-0001']);
    expect(service.list(ROLE_ADMIN, { keyword: '保密' }).rows.map((r) => r.memoryId)).toEqual(['CM-0002']);
    expect(service.list(ROLE_ADMIN, { keyword: ' 上海 ' }).rows.map((r) => r.memoryId)).toEqual(['CM-0001']);
    expect(service.list(ROLE_ADMIN, { keyword: '无此关键词' }).rows).toEqual([]);
    expect(service.list(ROLE_ADMIN, { keyword: '   ' }).total).toBe(3);
  });

  it('非法分页/枚举/关键词类型报错并带明细', () => {
    const service = new CorrectionMemoryService(storeWithMemories());
    expect(codeOf(() => service.list(ROLE_ADMIN, { page: 0 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(messageOf(() => service.list(ROLE_ADMIN, { page: 0 }))).toBe('页码必须是大于等于 1 的整数');
    expect(detailsOf(() => service.list(ROLE_ADMIN, { page: 0 }))).toMatchObject({
      behaviorRef: 'GOV-01',
      attribute: 'page',
      value: 0,
    });
    expect(messageOf(() => service.list(ROLE_ADMIN, { pageSize: 101 }))).toBe('每页条数不得超过 100');
    expect(codeOf(() => service.list(ROLE_ADMIN, { memoryType: '未知' as never }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(messageOf(() => service.list(ROLE_ADMIN, { memoryType: '未知' as never }))).toBe('纠错记忆类型不在模型枚举范围内');
    expect(messageOf(() => service.list(ROLE_ADMIN, { memoryStatus: '未知' as never }))).toBe('纠错记忆状态不在模型枚举范围内');
    expect(messageOf(() => service.list(ROLE_ADMIN, { keyword: 123 as never }))).toBe('字段「keyword」必须是字符串');
  });
});

describe('纠错记忆保存 save', () => {
  it('新增：默认状态生效、生成递增 memoryId、记录提交人与角色、复用计数 0', () => {
    const store = storeWithMemories();
    const service = new CorrectionMemoryService(store);
    const first = service.save(ROLE_ADMIN, {
      ...BASE_SAVE,
      question: '  ACME 供应商所在城市  ',
      ontologyReleaseId: 'REL-1',
      schemaDigest: ' digest-1 ',
      sourceDocCode: 'DOC-1',
      sourceChunkCode: 'CHK-1',
    });
    expect(first).toMatchObject({
      memoryId: 'CM-0001',
      question: 'ACME 供应商所在城市',
      memoryStatus: '生效',
      memoryType: '纠错',
      submitterId: 'gov-admin',
      submitterRole: 'ROLE-02',
      reuseCount: 0,
      ontologyReleaseId: 'REL-1',
      schemaDigest: 'digest-1',
      sourceDocCode: 'DOC-1',
      sourceChunkCode: 'CHK-1',
      createdAt: ROLE_ADMIN.now,
      updatedAt: ROLE_ADMIN.now,
    });
    const second = service.save(ROLE_ADMIN, { ...BASE_SAVE, memoryType: '拒答', memoryStatus: '待复核' });
    expect(second.memoryId).toBe('CM-0002');
    expect(second.memoryStatus).toBe('待复核');
    expect(service.list(ROLE_ADMIN).total).toBe(2);
  });

  it('无角色主体提交时 submitterRole 为空串，空白可选字段忽略', () => {
    const service = new CorrectionMemoryService(storeWithMemories());
    const saved = service.save(NO_ROLE, {
      ...BASE_SAVE,
      ontologyReleaseId: '   ',
      schemaDigest: '',
      sourceDocCode: '  ',
      sourceChunkCode: '',
    });
    expect(saved.submitterId).toBe('guest');
    expect(saved.submitterRole).toBe('');
    expect(saved.ontologyReleaseId).toBeUndefined();
    expect(saved.schemaDigest).toBeUndefined();
    expect(saved.sourceDocCode).toBeUndefined();
    expect(saved.sourceChunkCode).toBeUndefined();
  });

  it('nextMemoryId 跳过已占用编号并忽略非 CM 编号记录', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(
        memoryRecord({ memoryId: 'CM-0002', id: 'a' }),
        memoryRecord({ memoryId: 'OTHER-9', id: 'b' }),
        memoryRecord({ memoryId: 'CM-0009', id: 'c' }),
      ),
    );
    const saved = service.save(ROLE_ADMIN, BASE_SAVE);
    expect(saved.memoryId).toBe('CM-0010');
    const store = storeWithMemories(
      memoryRecord({ memoryId: 'CM-0001', id: 'a' }),
      memoryRecord({ memoryId: 'CM-0002', id: 'b' }),
    );
    expect(new CorrectionMemoryService(store).save(ROLE_ADMIN, BASE_SAVE).memoryId).toBe('CM-0003');
  });

  it('更新：保留原状态与未传的可选字段，显式传值覆盖', () => {
    const store = storeWithMemories(
      memoryRecord({
        memoryId: 'CM-0001',
        id: 'a',
        memoryStatus: '待复核',
        memoryType: '纠错',
        question: '旧问题',
        ontologyReleaseId: 'REL-OLD',
        schemaDigest: 'digest-old',
        sourceDocCode: 'DOC-OLD',
        sourceChunkCode: 'CHK-OLD',
        submitterId: 'original',
        submitterRole: 'ROLE-01',
        reuseCount: 3,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    const service = new CorrectionMemoryService(store);
    const kept = service.save(ROLE_ADMIN, {
      memoryId: 'CM-0001',
      question: '新问题',
      wrongAnswer: '新错答',
      correction: '新纠正',
      memoryType: '反馈',
    });
    expect(kept).toMatchObject({
      memoryId: 'CM-0001',
      question: '新问题',
      wrongAnswer: '新错答',
      correction: '新纠正',
      memoryType: '反馈',
      memoryStatus: '待复核',
      ontologyReleaseId: 'REL-OLD',
      schemaDigest: 'digest-old',
      sourceDocCode: 'DOC-OLD',
      sourceChunkCode: 'CHK-OLD',
      submitterId: 'original',
      submitterRole: 'ROLE-01',
      reuseCount: 3,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: ROLE_ADMIN.now,
    });
    const replaced = service.save(ROLE_ADMIN, {
      memoryId: 'CM-0001',
      question: '再次更新',
      wrongAnswer: '错',
      correction: '对',
      memoryType: '拒答',
      memoryStatus: '停用',
      ontologyReleaseId: 'REL-NEW',
      schemaDigest: 'digest-new',
      sourceDocCode: 'DOC-NEW',
      sourceChunkCode: 'CHK-NEW',
    });
    expect(replaced).toMatchObject({
      memoryStatus: '停用',
      memoryType: '拒答',
      ontologyReleaseId: 'REL-NEW',
      schemaDigest: 'digest-new',
      sourceDocCode: 'DOC-NEW',
      sourceChunkCode: 'CHK-NEW',
    });
    expect(store.correctionMemories.list()).toHaveLength(1);
  });

  it('必填校验、枚举校验与可选字段类型校验', () => {
    const service = new CorrectionMemoryService(storeWithMemories());
    expect(codeOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, question: '  ' }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, question: '' }))).toBe(
      '字段「question」必须是非空字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, wrongAnswer: 1 as never }))).toBe(
      '字段「wrongAnswer」必须是非空字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, correction: ' ' }))).toBe(
      '字段「correction」必须是非空字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, memoryType: '非法' as never }))).toBe(
      '纠错记忆类型不在模型枚举范围内',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, memoryStatus: '非法' as never }))).toBe(
      '纠错记忆状态不在模型枚举范围内',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, ontologyReleaseId: 5 as never }))).toBe(
      '字段「ontologyReleaseId」必须是字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, schemaDigest: 5 as never }))).toBe(
      '字段「schemaDigest」必须是字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, sourceDocCode: {} as never }))).toBe(
      '字段「sourceDocCode」必须是字符串',
    );
    expect(messageOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, sourceChunkCode: [] as never }))).toBe(
      '字段「sourceChunkCode」必须是字符串',
    );
    expect(codeOf(() => service.save(ROLE_ADMIN, { ...BASE_SAVE, memoryId: 'CM-404' }))).toBe(ERROR_CODES.NOT_FOUND);
  });
});

describe('纠错记忆停用 void', () => {
  it('停用置状态为停用并支持自定义时间；停用后仍可查询但不参与检索', () => {
    const store = storeWithMemories(memoryRecord({ memoryId: 'CM-0001' }));
    const service = new CorrectionMemoryService(store);
    const voided = service.void(ROLE_ADMIN, { memoryId: 'CM-0001', now: '2027-02-01T00:00:00.000Z' });
    expect(voided.memoryStatus).toBe('停用');
    expect(voided.updatedAt).toBe('2027-02-01T00:00:00.000Z');
    expect(service.list(ROLE_ADMIN, { memoryStatus: '停用' }).total).toBe(1);
    expect(service.retrieve('ACME 供应商所在城市')).toEqual([]);
  });

  it('重复停用报前置错误，不存在报 NOT_FOUND', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(memoryRecord({ memoryId: 'CM-0001', memoryStatus: '停用' })),
    );
    expect(codeOf(() => service.void(ROLE_ADMIN, { memoryId: 'CM-0001' }))).toBe(ERROR_CODES.PRECONDITION_FAILED);
    expect(messageOf(() => service.void(ROLE_ADMIN, { memoryId: 'CM-0001' }))).toBe('纠错记忆已停用');
    expect(detailsOf(() => service.void(ROLE_ADMIN, { memoryId: 'CM-0001' }))).toEqual({
      behaviorRef: 'GOV-03',
      memoryId: 'CM-0001',
    });
    expect(messageOf(() => service.void(ROLE_ADMIN, { memoryId: 'CM-404' }))).toBe('纠错记忆不存在或已删除');
  });
});

describe('确定性检索 retrieve', () => {
  const service = new CorrectionMemoryService(
    storeWithMemories(
      memoryRecord({ memoryId: 'CM-0001', id: 'a', question: 'ACME 供应商所在城市', memoryType: '纠错' }),
      memoryRecord({ memoryId: 'CM-0002', id: 'b', question: 'ACME 供应商所在国家', memoryType: '纠错' }),
      memoryRecord({ memoryId: 'CM-0003', id: 'c', question: 'ACME 供应商内部薪酬', memoryType: '拒答' }),
      memoryRecord({ memoryId: 'CM-0004', id: 'd', question: 'ACME 供应商所在城市', memoryType: '纠错', memoryStatus: '停用' }),
      memoryRecord({ memoryId: 'CM-0005', id: 'e', question: 'ACME 供应商所在城市', memoryType: '反馈', memoryStatus: '待复核' }),
    ),
  );

  it('只检索生效记忆，按重叠分降序 + memoryId 升序', () => {
    const hits = service.retrieve('acme 供应商所在城市 是什么');
    expect(hits.map((hit) => [hit.memory.memoryId, hit.score])).toEqual([
      ['CM-0001', 2],
      ['CM-0002', 1],
      ['CM-0003', 1],
    ]);
    expect(hits[0]?.matchedTokens).toEqual(['acme', '供应商所在城市']);
  });

  it('limit 截断、非法 limit 回退默认、非正数/空问题/无分词返回空', () => {
    expect(service.retrieve('acme 供应商所在城市', 1)).toHaveLength(1);
    expect(service.retrieve('acme 供应商所在城市', 2.9)).toHaveLength(2);
    expect(service.retrieve('acme 供应商所在城市', Number.POSITIVE_INFINITY)).toHaveLength(3);
    expect(service.retrieve('acme 供应商所在城市', 3)).toHaveLength(3);
    expect(service.retrieve('acme 供应商所在城市', 0)).toEqual([]);
    expect(service.retrieve('acme 供应商所在城市', -1)).toEqual([]);
    expect(service.retrieve('')).toEqual([]);
    expect(service.retrieve('、。！？')).toEqual([]);
    expect(service.retrieve(123 as never)).toEqual([]);
    expect(service.retrieve('完全无关问题')).toEqual([]);
  });
});

describe('复用决策 evaluateReuse 与计数 reuse', () => {
  it('无分词与未命中返回无命中说明', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(memoryRecord({ memoryId: 'CM-0001', question: 'ACME 供应商所在城市' })),
    );
    const empty = service.evaluateReuse('  ');
    expect(empty).toEqual({
      question: '  ',
      action: '无命中',
      reason: '问题为空或无可分词项，未命中纠错记忆',
      sourceRef: '工单 10012 Slice 9 后续增强 §4.2',
    });
    const nonString = service.evaluateReuse(undefined as never);
    expect(nonString.question).toBe('');
    expect(nonString.action).toBe('无命中');
    const miss = service.evaluateReuse('无关问题');
    expect(miss).toEqual({
      question: '无关问题',
      action: '无命中',
      reason: '未命中生效纠错记忆，按默认策略处理',
      sourceRef: '工单 10012 Slice 9 后续增强 §4.2',
    });
  });

  it('纠错/反馈命中返回采用纠错，拒答命中返回触发拒答并给出答案提示', () => {
    const service = new CorrectionMemoryService(
      storeWithMemories(
        memoryRecord({
          memoryId: 'CM-0001',
          id: 'a',
          question: 'ACME 供应商所在城市',
          correction: '上海',
          memoryType: '纠错',
        }),
        memoryRecord({
          memoryId: 'CM-0002',
          id: 'b',
          question: '内部薪酬数据',
          correction: '拒绝回答该问题',
          memoryType: '拒答',
        }),
        memoryRecord({
          memoryId: 'CM-0003',
          id: 'c',
          question: '财务口径说明',
          correction: '以 2026 年报为准',
          memoryType: '反馈',
        }),
      ),
    );
    const corrected = service.evaluateReuse('ACME 供应商所在城市');
    expect(corrected).toMatchObject({
      question: 'ACME 供应商所在城市',
      action: '采用纠错',
      answerHint: '上海',
      reason: '命中纠错记忆 CM-0001（重叠分 2），采用纠正结果',
    });
    expect(corrected.hit?.memory.memoryId).toBe('CM-0001');
    const refused = service.evaluateReuse('内部薪酬数据');
    expect(refused).toMatchObject({
      action: '触发拒答',
      answerHint: '拒绝回答该问题',
      reason: '命中拒答记忆 CM-0002（重叠分 1），触发拒答',
    });
    const feedback = service.evaluateReuse('财务口径说明');
    expect(feedback).toMatchObject({
      action: '采用纠错',
      answerHint: '以 2026 年报为准',
      reason: '命中反馈记忆 CM-0003（重叠分 1），采用纠正结果',
    });
  });

  it('reuse 命中累加计数与最近复用时间；无命中不改变任何记忆', () => {
    const store = storeWithMemories(
      memoryRecord({
        memoryId: 'CM-0001',
        id: 'a',
        question: 'ACME 供应商所在城市',
        reuseCount: 2,
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    const service = new CorrectionMemoryService(store);
    const first = service.reuse(ROLE_ADMIN, { question: 'ACME 供应商所在城市' });
    expect(first.action).toBe('采用纠错');
    const stored = store.correctionMemories.list()[0];
    expect(stored?.reuseCount).toBe(3);
    expect(stored?.lastReusedAt).toBe(ROLE_ADMIN.now);
    expect(stored?.updatedAt).toBe(ROLE_ADMIN.now);

    const miss = service.reuse(ROLE_ADMIN, { question: '无关问题' });
    expect(miss.action).toBe('无命中');
    expect(store.correctionMemories.list()[0]?.reuseCount).toBe(3);

    const noNowService = new CorrectionMemoryService(store);
    const decided = noNowService.reuse({ actorId: 'no-now', roles: ['ROLE-02'] }, { question: 'ACME 供应商所在城市' });
    expect(decided.action).toBe('采用纠错');
    expect(store.correctionMemories.list()[0]?.reuseCount).toBe(4);
    expect(typeof store.correctionMemories.list()[0]?.lastReusedAt).toBe('string');
  });
});
