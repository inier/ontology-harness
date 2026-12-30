import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type DocStatus, type KbStatus } from '@ontology-harness/contracts';
import {
  DOC_TRANSITIONS,
  KB_DOCUMENT_ACCEPTING_STATUSES,
  KB_TRANSITIONS,
  PARSE_TRIGGERABLE_STATUSES,
  SYNCABLE_ACCESS_TYPES,
  assertDocTransition,
  assertKbTransition,
} from '../src/models/index.js';

const KB_STATUSES_ALL: KbStatus[] = ['草稿', '已启用', '已停用', '已作废'];
const DOC_STATUSES_ALL: DocStatus[] = ['待解析', '解析中', '已索引', '解析失败', '作废中', '已作废'];

describe('知识库状态机（需求 §3.6.1）', () => {
  it('迁移表与需求一致', () => {
    expect(KB_TRANSITIONS).toEqual({
      草稿: ['已启用', '已作废'],
      已启用: ['已停用'],
      已停用: ['已启用', '已作废'],
      已作废: [],
    });
  });

  it('允许迁移与同态放行，非法迁移抛中文状态机错误', () => {
    expect(() => assertKbTransition('草稿', '已启用', 'FUNC-09')).not.toThrow();
    expect(() => assertKbTransition('草稿', '草稿', 'FUNC-06')).not.toThrow();
    expect(() => assertKbTransition('已启用', '已启用', 'FUNC-09')).not.toThrow();
    expect(() => assertKbTransition('已启用', '已作废', 'FUNC-10')).toThrowError(
      '知识库不允许从「已启用」迁移到「已作废」',
    );
    try {
      assertKbTransition('已作废', '已启用', 'FUNC-09');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.INVALID_STATE_TRANSITION);
      expect((error as { details: unknown }).details).toMatchObject({ behaviorRef: 'FUNC-09', from: '已作废', to: '已启用' });
    }
  });

  it('穷举全状态对：非法对必抛、合法对必放行', () => {
    for (const from of KB_STATUSES_ALL) {
      for (const to of KB_STATUSES_ALL) {
        const legal = from === to || KB_TRANSITIONS[from].includes(to);
        if (legal) expect(() => assertKbTransition(from, to, 'FUNC-09')).not.toThrow();
        else expect(() => assertKbTransition(from, to, 'FUNC-09')).toThrow();
      }
    }
  });

  it('可接收文档的状态集合为草稿/已启用/已停用', () => {
    expect(KB_DOCUMENT_ACCEPTING_STATUSES).toEqual(['草稿', '已启用', '已停用']);
  });
});

describe('文档状态机（需求 §3.7.1）', () => {
  it('迁移表与 jonex 状态链一致', () => {
    expect(DOC_TRANSITIONS).toEqual({
      待解析: ['解析中', '作废中'],
      解析中: ['已索引', '解析失败'],
      已索引: ['作废中'],
      解析失败: ['解析中', '作废中'],
      作废中: ['已作废', '解析失败'],
      已作废: [],
    });
  });

  it('解析失败可重新解析，已作废为终态', () => {
    expect(() => assertDocTransition('解析失败', '解析中', 'FUNC-08')).not.toThrow();
    expect(() => assertDocTransition('待解析', '已索引', 'B-07')).toThrowError(
      '知识文档不允许从「待解析」迁移到「已索引」',
    );
    expect(() => assertDocTransition('已作废', '解析中', 'FUNC-08')).toThrow();
  });

  it('穷举全状态对与迁移表一致', () => {
    for (const from of DOC_STATUSES_ALL) {
      for (const to of DOC_STATUSES_ALL) {
        const legal = from === to || DOC_TRANSITIONS[from].includes(to);
        if (legal) expect(() => assertDocTransition(from, to, 'B-07')).not.toThrow();
        else expect(() => assertDocTransition(from, to, 'B-07')).toThrow();
      }
    }
  });

  it('可触发解析的状态集合为待解析/解析失败', () => {
    expect(PARSE_TRIGGERABLE_STATUSES).toEqual(['待解析', '解析失败']);
  });
});

describe('数据源可同步接入类型', () => {
  it('仅 API 拉取与对象存储可出站同步', () => {
    expect(SYNCABLE_ACCESS_TYPES).toEqual(['API 拉取', '对象存储']);
  });
});
