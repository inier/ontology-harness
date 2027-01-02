import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANSWER_POLICY,
  ERROR_CODES,
  REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE,
  REFUSAL_NO_EVIDENCE_MESSAGE,
  REFUSAL_REASONS,
  type DocType,
} from '@ontology-harness/contracts';
import { GRAPH_ENHANCEMENT_PENDING_REASON } from '../src/integrations/unavailable-graph-provider.js';
import {
  ACTOR,
  codeOf,
  createEnabledKb,
  createHarness,
  messageOf,
  patchDoc,
  uploadDoc,
} from './helpers.js';

function indexedDoc(
  harness: ReturnType<typeof createHarness>,
  kbCode: string,
  content: string,
  docName = '检索文档.pdf',
  docType: DocType = 'PDF',
) {
  const doc = uploadDoc(harness, kbCode, { docName, docType, content });
  const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
  harness.api.runParseTask(ACTOR, { parseTaskId: triggered.task.parseTaskId });
  return doc;
}

describe('SUPP-EVAL-01 检索零命中拒答', () => {
  it('零命中给出无依据中文原因，既有字段逐字不变', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '供应商准入' });
    expect(view.hits).toEqual([]);
    expect(view.totalHits).toBe(0);
    expect(view.retrievalMode).toBe('普通 RAG');
    expect(view.degraded).toBe(false);
    expect(view.degradeReason).toBeUndefined();
    expect(view.refusal).toEqual({
      reason: 'NO_EVIDENCE',
      message: REFUSAL_NO_EVIDENCE_MESSAGE,
    });
  });

  it('有命中时不写 refusal 字段，视图键集与增补前逐字一致', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '知识库检索链路说明');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' });
    expect(view.totalHits).toBe(1);
    expect('refusal' in view).toBe(false);
    expect(Object.keys(view).sort()).toEqual([
      'degradeReason',
      'degraded',
      'hits',
      'kbCode',
      'keyword',
      'retrievalMode',
      'totalHits',
    ]);
    expect(view.hits[0]).toMatchObject({ chunkSeq: 1, chunkSummary: '知识库检索链路说明', score: 1 });
    expect(view.hits[0]?.evidence?.evidenceAvailable).toBe(false);
  });

  it('图存储降级且零命中时仍判无依据，降级原因原样保留', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const view = harness.api.searchKnowledge(ACTOR, {
      kbCode: kb.kbCode,
      keyword: '供应商准入',
      graphEnhanced: true,
    });
    expect(view.degraded).toBe(true);
    expect(view.degradeReason).toBe(GRAPH_ENHANCEMENT_PENDING_REASON);
    expect(view.refusal?.reason).toBe('NO_EVIDENCE');
  });

  it('默认策略接受降级：降级但有命中时不拒答', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '知识库检索链路说明');
    const view = harness.api.searchKnowledge(ACTOR, {
      kbCode: kb.kbCode,
      keyword: '检索',
      graphEnhanced: true,
    });
    expect(view.degraded).toBe(true);
    expect(view.totalHits).toBe(1);
    expect('refusal' in view).toBe(false);
  });

  it('解析失败文档不入检索，零命中拒答', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: '' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.runParseTask(ACTOR, { parseTaskId: triggered.task.parseTaskId });
    expect(harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }).document.docStatus).toBe('解析失败');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '供应商' });
    expect(view.totalHits).toBe(0);
    expect(view.refusal?.reason).toBe('NO_EVIDENCE');
  });

  it('文档被置为未索引后不再命中，零命中拒答', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = indexedDoc(harness, kb.kbCode, '知识库检索链路说明');
    patchDoc(harness, doc.docCode, { docStatus: '待解析' });
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' });
    expect(view.totalHits).toBe(0);
    expect(view.refusal?.message).toBe(REFUSAL_NO_EVIDENCE_MESSAGE);
  });
});

describe('SUPP-EVAL-01 检索拒答策略可配置', () => {
  it('关闭全部拒答原因后零命中不写 refusal', () => {
    const harness = createHarness({ answerPolicy: { ...DEFAULT_ANSWER_POLICY, refusalReasons: [] } });
    const kb = createEnabledKb(harness);
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '供应商准入' });
    expect(view.totalHits).toBe(0);
    expect('refusal' in view).toBe(false);
  });

  it('只关闭无依据原因后零命中不拒答，其他原因仍生效', () => {
    const harness = createHarness({
      answerPolicy: {
        ...DEFAULT_ANSWER_POLICY,
        refusalReasons: REFUSAL_REASONS.filter((reason) => reason !== 'NO_EVIDENCE'),
      },
    });
    const kb = createEnabledKb(harness);
    expect(
      'refusal' in harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '供应商准入' }),
    ).toBe(false);
  });

  it('策略拒绝降级时，降级命中也给出能力未装配原因并附降级原文', () => {
    const harness = createHarness({
      answerPolicy: { ...DEFAULT_ANSWER_POLICY, allowDegradedGraph: false },
    });
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '知识库检索链路说明');
    const view = harness.api.searchKnowledge(ACTOR, {
      kbCode: kb.kbCode,
      keyword: '检索',
      graphEnhanced: true,
    });
    expect(view.totalHits).toBe(1);
    expect(view.refusal).toEqual({
      reason: 'CAPABILITY_UNAVAILABLE',
      message: `${REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE}；${GRAPH_ENHANCEMENT_PENDING_REASON}`,
    });
  });

  it('缺省装配与显式默认策略结果一致', () => {
    const implicit = createHarness();
    const explicit = createHarness({ answerPolicy: DEFAULT_ANSWER_POLICY });
    const left = createEnabledKb(implicit);
    const right = createEnabledKb(explicit);
    expect(
      implicit.api.searchKnowledge(ACTOR, { kbCode: left.kbCode, keyword: '供应商准入' }).refusal,
    ).toEqual(
      explicit.api.searchKnowledge(ACTOR, { kbCode: right.kbCode, keyword: '供应商准入' }).refusal,
    );
  });
});

describe('SUPP-EVAL-01 既有检索前置校验零回归', () => {
  it('未启用知识库与空关键词仍抛既有中文原文', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '停用' });
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' }))).toBe(
      '仅已启用的知识库可执行检索测试',
    );
    const enabled = createEnabledKb(harness, '第二个知识库');
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: enabled.kbCode, keyword: '  ' }))).toBe(
      '检索关键词不能为空',
    );
    expect(codeOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: enabled.kbCode, keyword: '检索', topK: 0 }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
  });
});
