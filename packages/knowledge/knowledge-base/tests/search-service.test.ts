import { describe, expect, it } from 'vitest';
import {
  ABOX_PROVENANCE_VIEW_FIELDS,
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  ERROR_CODES,
  type DocType,
} from '@ontology-harness/contracts';
import type { GraphRetrievalProvider, RetrievalProvider } from '../src/contracts/retrieval-provider.js';
import { GRAPH_ENHANCEMENT_PENDING_REASON } from '../src/integrations/unavailable-graph-provider.js';
import { DEFAULT_SEARCH_TOP_K, MAX_SEARCH_TOP_K } from '../src/services/knowledge-search-service.js';
import { createOntologyKb, createSlice4Harness, parseIndexedDoc } from './abox-helpers.js';
import {
  ACTOR,
  codeOf,
  createEnabledKb,
  createHarness,
  createKb,
  messageOf,
  patchDoc,
  uploadDoc,
  type Harness,
} from './helpers.js';

function indexedDoc(harness: Harness, kbCode: string, content: string, docName = '检索文档.pdf', docType: DocType = 'PDF') {
  const doc = uploadDoc(harness, kbCode, { docName, docType, content });
  const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
  harness.api.runParseTask(ACTOR, { parseTaskId: triggered.task.parseTaskId });
  return doc;
}

describe('FUNC-11 知识检索测试（普通 RAG）', () => {
  it('命中已索引文档分块，返回摘要、得分与索引引用', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = indexedDoc(harness, kb.kbCode, '知识库检索链路说明');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' });
    expect(view.kbCode).toBe(kb.kbCode);
    expect(view.keyword).toBe('检索');
    expect(view.retrievalMode).toBe('普通 RAG');
    expect(view.degraded).toBe(false);
    expect(view.degradeReason).toBeUndefined();
    expect(view.totalHits).toBe(1);
    expect(view.hits[0]).toMatchObject({
      docCode: doc.docCode,
      docName: '检索文档.pdf',
      chunkSeq: 1,
      chunkSummary: '知识库检索链路说明',
      score: 1,
    });
    expect(view.hits[0]?.indexRef).toBe(`vec_${view.hits[0]?.chunkCode as string}`);
  });

  it('默认 topK=5，上限 50，非法值抛中文校验错误', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    expect(DEFAULT_SEARCH_TOP_K).toBe(5);
    expect(MAX_SEARCH_TOP_K).toBe(50);
    indexedDoc(harness, kb.kbCode, '检索');
    expect(harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', topK: 1 }).hits).toHaveLength(1);
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', topK: 0 }))).toBe(
      '返回条数必须是 1～50 的整数',
    );
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', topK: 51 }))).toBe(
      '返回条数必须是 1～50 的整数',
    );
    expect(codeOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', topK: 1.5 }))).toBe(
      ERROR_CODES.INVALID_QUERY_PARAM,
    );
  });

  it('超长分块摘要截断到 80 字符并加省略号', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检'.repeat(120));
    const summary = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检' }).hits[0]?.chunkSummary as string;
    expect([...summary]).toHaveLength(81);
    expect(summary.endsWith('…')).toBe(true);
  });

  it('docType 过滤生效，非法类型被拒绝', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检索链路', 'PDF 文档.pdf', 'PDF');
    indexedDoc(harness, kb.kbCode, '检索链路', 'TXT 文档.txt', 'TXT');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', docType: 'TXT' });
    expect(view.hits.map((hit) => hit.docName)).toEqual(['TXT 文档.txt']);
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', docType: 'EXE' as never }))).toBe(
      '文档类型不在 DOC_TYPE 字典范围内',
    );
  });

  it('仅已启用知识库可检索，关键词必填，知识库不存在抛 NOT_FOUND', () => {
    const harness = createHarness();
    const draft = createKb(harness);
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: draft.kbCode, keyword: '检索' }))).toBe(
      '仅已启用的知识库可执行检索测试',
    );
    expect(codeOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: draft.kbCode, keyword: '检索' }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    const kb = createEnabledKb(harness, '启用库');
    expect(messageOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '  ' }))).toBe(
      '检索关键词不能为空',
    );
    expect(codeOf(() => harness.api.searchKnowledge(ACTOR, { kbCode: 'KB-缺失', keyword: '检索' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('未索引文档的分块不进入命中结果', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = indexedDoc(harness, kb.kbCode, '检索链路');
    expect(harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' }).totalHits).toBe(1);
    patchDoc(harness, doc.docCode, { docStatus: '解析失败', parseFailureReason: '人工重置' });
    expect(harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' }).totalHits).toBe(0);
  });

  it('无命中关键词返回空结果集', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检索链路');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '完全无关词' });
    expect(view.hits).toEqual([]);
    expect(view.totalHits).toBe(0);
  });

  it('provider 命中但分块/文档缺失时跳过，不产生空引用命中', () => {
    const stub: RetrievalProvider = {
      name: 'stub',
      available: () => true,
      search: () => [
        { chunkCode: 'CHK-不存在', docCode: 'DOC-不存在', chunkSeq: 1, score: 1 },
      ],
    };
    const harness = createHarness({ retrievalProvider: stub });
    const kb = createEnabledKb(harness);
    expect(harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索' }).hits).toEqual([]);
  });
});

describe('图谱增强检索扩展点与降级开关（需求 Q-3-01）', () => {
  it('请求图谱增强但图存储不可用时降级普通 RAG 并给出原因', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检索链路');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', graphEnhanced: true });
    expect(view.retrievalMode).toBe('普通 RAG');
    expect(view.degraded).toBe(true);
    expect(view.degradeReason).toBe(GRAPH_ENHANCEMENT_PENDING_REASON);
    expect(view.totalHits).toBe(1);
  });

  it('图存储可用时走图谱增强模式', () => {
    const graph: GraphRetrievalProvider = {
      name: 'stub-graph',
      available: () => true,
      unavailableReason: () => '',
      search: () => [],
    };
    const harness = createHarness({ graphProvider: graph });
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检索链路');
    const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', graphEnhanced: true });
    expect(view.retrievalMode).toBe('本体图谱增强');
    expect(view.degraded).toBe(false);
    expect(view.hits).toEqual([]);
  });

  it('未请求图谱增强时不触发降级判定', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    indexedDoc(harness, kb.kbCode, '检索链路');
    for (const graphEnhanced of [undefined, false]) {
      const view = harness.api.searchKnowledge(ACTOR, { kbCode: kb.kbCode, keyword: '检索', graphEnhanced });
      expect(view.degraded).toBe(false);
      expect(view.retrievalMode).toBe('普通 RAG');
    }
  });
});

describe('FUNC-11 上下文证据包（CR-02：两条检索路径同口径）', () => {
  function evidenceSetup() {
    const harness = createSlice4Harness();
    const kb = createOntologyKb(harness);
    const annotated = parseIndexedDoc(harness, kb.kbCode);
    const plain = parseIndexedDoc(harness, kb.kbCode, '普通说明正文，无标注。', '无标注.pdf');
    return { harness, kbCode: kb.kbCode, annotated, plain };
  }

  it('有实例的命中分块返回对象/链接溯源，无实例的分块显式说明原因', () => {
    const { harness, kbCode, annotated, plain } = evidenceSetup();
    const view = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文' });
    const withEvidence = view.hits.find((hit) => hit.docCode === annotated.document.docCode);
    const withoutEvidence = view.hits.find((hit) => hit.docCode === plain.document.docCode);

    expect(withEvidence?.evidence?.evidenceAvailable).toBe(true);
    expect(withEvidence?.evidence?.completeness).toBe('完整');
    expect(withEvidence?.evidence?.missingProvenanceFields).toEqual([]);
    expect(withEvidence?.evidence?.objects).toHaveLength(2);
    expect(withEvidence?.evidence?.links).toHaveLength(1);
    for (const evidence of [...(withEvidence?.evidence?.objects ?? []), ...(withEvidence?.evidence?.links ?? [])]) {
      expect(evidence.kbCode).toBe(kbCode);
      expect(evidence.completeness).toBe('完整');
      expect(evidence.provenance.tracePath).toContain(`KB:${kbCode}`);
      expect(evidence.provenance.schemaDigest).toBeTypeOf('string');
      expect(evidence.provenance.extractionTaskId).toBeTypeOf('string');
    }
    expect(withEvidence?.evidence?.links[0]?.provenance.canonicalName).toContain('→');

    expect(withoutEvidence?.evidence?.evidenceAvailable).toBe(false);
    expect(withoutEvidence?.evidence?.completeness).toBe('缺失');
    expect(withoutEvidence?.evidence?.missingReason).toBe(CONTEXT_EVIDENCE_UNAVAILABLE_REASON);
    expect(withoutEvidence?.evidence?.missingProvenanceFields).toEqual([...ABOX_PROVENANCE_VIEW_FIELDS]);
    expect(withoutEvidence?.evidence?.objects).toEqual([]);
  });

  it('图谱增强路径与普通 RAG 返回同一份证据包', () => {
    const { harness, kbCode, annotated } = evidenceSetup();
    const normal = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文' });
    const enhanced = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文', graphEnhanced: true });
    expect(enhanced.retrievalMode).toBe('本体图谱增强');
    const docCode = annotated.document.docCode;
    const left = normal.hits.find((hit) => hit.docCode === docCode)?.evidence;
    const right = enhanced.hits.find((hit) => hit.docCode === docCode)?.evidence;
    expect(right).toEqual(left);
    expect(right?.evidenceAvailable).toBe(true);
  });

  it('图存储不可用降级普通 RAG 时证据包不丢失（CR-02 降级路径同口径）', () => {
    const { harness, kbCode, annotated } = evidenceSetup();
    const normal = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文' });
    harness.graph.setAvailable(false);

    const degraded = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文', graphEnhanced: true });

    expect(degraded.retrievalMode).toBe('普通 RAG');
    expect(degraded.degraded).toBe(true);
    expect(degraded.degradeReason).toBe(harness.graph.unavailableReason());
    const docCode = annotated.document.docCode;
    const left = normal.hits.find((hit) => hit.docCode === docCode)?.evidence;
    const right = degraded.hits.find((hit) => hit.docCode === docCode)?.evidence;
    expect(right).toEqual(left);
    expect(right?.evidenceAvailable).toBe(true);
    expect(right?.objects).toHaveLength(2);
  });

  it('失效实例不构成当前可用证据，命中分块回落到「暂无证据」', () => {
    const { harness, kbCode, annotated } = evidenceSetup();
    for (const object of harness.store.objectInstances.list()) {
      harness.store.objectInstances.update({ ...object, objectStatus: '失效' });
    }
    for (const link of harness.store.linkInstances.list()) {
      harness.store.linkInstances.update({ ...link, linkStatus: '失效' });
    }
    const view = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文' });
    const hit = view.hits.find((item) => item.docCode === annotated.document.docCode);
    expect(hit?.evidence?.evidenceAvailable).toBe(false);
    expect(hit?.evidence?.missingReason).toBe(CONTEXT_EVIDENCE_UNAVAILABLE_REASON);
  });

  it('增补前落库的旧实例按缺失显式标记，不回填不伪造', () => {
    const { harness, kbCode, annotated } = evidenceSetup();
    for (const object of harness.store.objectInstances.list()) {
      harness.store.objectInstances.update({
        ...object,
        schemaDigest: undefined,
        tracePath: undefined,
        sourceVersion: undefined,
      });
    }
    const view = harness.api.searchKnowledge(ACTOR, { kbCode, keyword: '正文' });
    const hit = view.hits.find((item) => item.docCode === annotated.document.docCode);
    expect(hit?.evidence?.completeness).toBe('部分缺失');
    expect(hit?.evidence?.missingProvenanceFields).toEqual(['schemaDigest', 'sourceVersion', 'tracePath']);
    expect(hit?.evidence?.missingReason).toBe('溯源字段缺失：schemaDigest、sourceVersion、tracePath');
    expect(hit?.evidence?.objects[0]?.provenance.schemaDigest).toBeUndefined();
    expect(harness.store.objectInstances.list()[0]?.schemaDigest).toBeUndefined();
  });
});
