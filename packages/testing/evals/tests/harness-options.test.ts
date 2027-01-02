import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANSWER_POLICY,
  REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE,
  REFUSAL_NO_EVIDENCE_MESSAGE,
  type KbSearchView,
} from '@ontology-harness/contracts';
import { GRAPH_STORE_UNAVAILABLE_REASON } from '@ontology-harness/knowledge-base';
import {
  EVAL_HIT_KEYWORD,
  EVAL_MISS_KEYWORD,
  EVAL_PLAIN_DOC_NAME,
  EVAL_PLAIN_DOC_TEXT,
  createEvalHarness,
} from '../src/index.js';

describe('SUPP-EVAL-01 拒答策略经评测装配可配置', () => {
  it('缺省策略零命中给出无依据中文原因', async () => {
    const harness = createEvalHarness();
    try {
      const kbCode = await harness.seedKnowledgeBase();
      const view = (await harness.invoke('kb_search', {
        kbCode,
        keyword: EVAL_MISS_KEYWORD,
      })) as KbSearchView;
      expect(view.totalHits).toBe(0);
      expect(view.degraded).toBe(false);
      expect(view.refusal).toEqual({
        reason: 'NO_EVIDENCE',
        message: REFUSAL_NO_EVIDENCE_MESSAGE,
      });
    } finally {
      harness.dispose();
    }
  });

  it('refusalReasons 置空后零命中不写 refusal 字段', async () => {
    const harness = createEvalHarness({
      answerPolicy: { ...DEFAULT_ANSWER_POLICY, refusalReasons: [] },
    });
    try {
      const kbCode = await harness.seedKnowledgeBase();
      const view = (await harness.invoke('kb_search', {
        kbCode,
        keyword: EVAL_MISS_KEYWORD,
      })) as KbSearchView;
      expect(view.totalHits).toBe(0);
      expect('refusal' in view).toBe(false);
    } finally {
      harness.dispose();
    }
  });

  it('allowDegradedGraph=false 时降级命中仍给能力未装配原因并附降级原文', async () => {
    const harness = createEvalHarness({
      answerPolicy: { ...DEFAULT_ANSWER_POLICY, allowDegradedGraph: false },
    });
    try {
      const kbCode = await harness.seedKnowledgeBase();
      await harness.seedIndexedDoc(kbCode, {
        docName: EVAL_PLAIN_DOC_NAME,
        content: EVAL_PLAIN_DOC_TEXT,
      });
      harness.graphStore.setAvailable(false);
      const view = (await harness.invoke('kb_search', {
        kbCode,
        keyword: EVAL_HIT_KEYWORD,
        graphEnhanced: true,
      })) as KbSearchView;
      expect(view.degraded).toBe(true);
      expect(view.degradeReason).toBe(GRAPH_STORE_UNAVAILABLE_REASON);
      expect(view.totalHits).toBe(1);
      expect(view.refusal).toEqual({
        reason: 'CAPABILITY_UNAVAILABLE',
        message: `${REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE}；${GRAPH_STORE_UNAVAILABLE_REASON}`,
      });
    } finally {
      harness.dispose();
    }
  });
});

describe('SUPP-EVAL-02/03 评测装配边界', () => {
  it('withoutExtractionChain 时不装配抽取链：解析索引正常、图投影为空、抽取任务明确报未装配', async () => {
    const harness = createEvalHarness({ withoutExtractionChain: true });
    try {
      const kbCode = await harness.seedKnowledgeBase();
      const doc = await harness.seedIndexedDoc(kbCode);
      const document = harness.knowledgeStore.documents
        .list()
        .find((item) => item.docCode === doc.docCode);
      expect(document?.docStatus).toBe('已索引');
      expect(harness.graphStore.listObjects(kbCode)).toEqual([]);
      const view = (await harness.invoke('kb_search', {
        kbCode,
        keyword: EVAL_HIT_KEYWORD,
      })) as KbSearchView;
      expect(view.totalHits).toBeGreaterThan(0);
      await expect(harness.invoke('kb_extraction_task_run', {})).rejects.toThrow(
        '本体抽取链未装配，无法执行抽取任务',
      );
    } finally {
      harness.dispose();
    }
  });

  it('缺省装配初始调用链为空且主体与 D4 绑定替身可读', () => {
    const harness = createEvalHarness();
    try {
      expect(harness.trace).toEqual([]);
      expect(harness.actors.operator.roles).toContain('ROLE-01');
      expect(harness.actors.guest.roles).toEqual([]);
      expect(harness.bindingQuery.listKnowledgeBaseBindings('KB-NOT-BOUND')).toEqual([]);
    } finally {
      harness.dispose();
    }
  });
});
