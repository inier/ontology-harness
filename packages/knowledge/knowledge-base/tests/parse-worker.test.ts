import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import type { ParseProvider } from '../src/contracts/parse-provider.js';
import type { IndexProvider } from '../src/contracts/index-provider.js';
import { ParseWorker } from '../src/workers/parse-worker.js';
import {
  ACTOR,
  INDEXER,
  codeOf,
  createEnabledKb,
  createHarness,
  messageOf,
  patchDoc,
  uploadDoc,
} from './helpers.js';

function textProvider(text: string): ParseProvider {
  return {
    name: 'stub-parser',
    supports: () => true,
    parse: () => ({ segments: [{ modality: '文本', text }], text }),
  };
}

describe('B-07 解析与分块索引执行（主路径）', () => {
  it('成功后写入分块、索引标识与终态，统计与 R-07 判定一致', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: '本体驱动 Harness 知识库链路说明。' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });

    expect(result.document.docStatus).toBe('已索引');
    expect(result.document.indexDocId).toBe(`idx_${kb.kbCode}_${doc.docCode}`);
    expect(result.document.lastIndexTime).toBe('2026-12-30T10:05:00.000Z');
    expect(result.document.parseFailureReason).toBeUndefined();
    expect(result.document.contentSummary).toBe('本体驱动 Harness 知识库链路说明。');
    expect(result.chunkCount).toBe(1);
    expect(result.indexedDocumentCount).toBe(1);
    expect(result.parseResult).toBe('已索引');
    expect(result.task.taskStatus).toBe('成功');
    expect(result.task.attemptCount).toBe(1);
    expect(result.task.startedAt).toBe('2026-12-30T10:05:00.000Z');
    expect(result.task.finishedAt).toBe('2026-12-30T10:05:00.000Z');
    expect(result.task.indexDocId).toBe(result.document.indexDocId);

    const detail = harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode });
    expect(detail.chunks[0]).toMatchObject({
      docCode: doc.docCode,
      kbCode: kb.kbCode,
      chunkSeq: 1,
      chunkContent: '本体驱动 Harness 知识库链路说明。',
      charCount: 21,
      indexRef: `vec_${detail.chunks[0]?.chunkCode as string}`,
    });
    expect(harness.indexStore.indexDocIdOf(doc.docCode)).toBe(result.document.indexDocId);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).indexedDocumentCount).toBe(1);
  });

  it('保留已有 contentSummary，不覆盖人工摘要', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { contentSummary: '人工摘要', content: '正文' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }).document.contentSummary).toBe(
      '人工摘要',
    );
  });

  it('长正文按 chunkOptions 切分为多块，序号连续且各自有索引引用', () => {
    const harness = createHarness({ chunkOptions: { chunkSize: 5 } });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: 'abcdefghijklmno' });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(result.chunkCount).toBe(3);
    const chunks = harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }).chunks;
    expect(chunks.map((chunk) => chunk.chunkSeq)).toEqual([1, 2, 3]);
    expect(chunks.map((chunk) => chunk.chunkContent)).toEqual(['abcde', 'fghij', 'klmno']);
    expect(chunks.every((chunk) => chunk.indexRef === `vec_${chunk.chunkCode}`)).toBe(true);
  });

  it('drain 排空全部待执行任务，pendingTasks 随之清空', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const first = uploadDoc(harness, kb.kbCode, { docName: '一.pdf' });
    const second = uploadDoc(harness, kb.kbCode, { docName: '二.pdf' });
    harness.api.triggerParse(ACTOR, { docCode: first.docCode });
    harness.api.triggerParse(ACTOR, { docCode: second.docCode });
    const results = harness.api.drainParseTasks(INDEXER);
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.document.docStatus === '已索引')).toBe(true);
    expect(harness.api.drainParseTasks(INDEXER)).toEqual([]);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).indexedDocumentCount).toBe(2);
  });
});

describe('B-07 失败分支（需求 Q-2-01：不回滚 FUNC-07/FUNC-08）', () => {
  it('正文缺失置解析失败并记录原因，文档与任务仍在库', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: undefined });
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(result.document.docStatus).toBe('解析失败');
    expect(result.document.parseFailureReason).toContain('本地解析适配器未取到文档正文');
    expect(result.task.taskStatus).toBe('失败');
    expect(result.task.failureReason).toBe(result.document.parseFailureReason);
    expect(result.chunkCount).toBe(0);
    expect(result.indexedDocumentCount).toBe(0);
    expect(result.parseResult).toBe('解析失败');
    expect(harness.api.listDocuments(ACTOR).total).toBe(1);
    expect(harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode }).documentCount).toBe(1);
  });

  it('索引服务不可用时失败且不产生分块', () => {
    const unavailable: IndexProvider = { name: 'down', available: () => false, upsertDocument: () => ({ indexDocId: '', indexRefs: [] }) };
    const harness = createHarness({ indexProvider: unavailable });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(result.document.parseFailureReason).toBe('向量索引服务不可用，无法写入索引');
    expect(harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }).chunks).toEqual([]);
  });

  it('索引写入抛错时不留半成品分块（先写索引再落分块）', () => {
    const broken: IndexProvider = {
      name: 'broken',
      available: () => true,
      upsertDocument: () => {
        throw new Error('索引写入超时');
      },
    };
    const harness = createHarness({ indexProvider: broken });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(result.document.docStatus).toBe('解析失败');
    expect(result.document.parseFailureReason).toBe('索引写入超时');
    expect(harness.store.chunks.list()).toHaveLength(0);
  });

  it('切分后为空时失败并给出中文原因', () => {
    const harness = createHarness({ parseProvider: textProvider('   ') });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }).document.parseFailureReason).toBe(
      '文档正文切分后为空，无法生成索引分块',
    );
  });

  it('非 DomainError 异常也记录 message 为失败原因', () => {
    const throwing: ParseProvider = {
      name: 'throwing',
      supports: () => true,
      parse: () => {
        throw new Error('解析器内部错误');
      },
    };
    const harness = createHarness({ parseProvider: throwing });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }).task.failureReason).toBe(
      '解析器内部错误',
    );
  });

  it('失败后可重新解析并成功，旧失败原因被清除', () => {
    let available = false;
    const provider: ParseProvider = {
      name: 'flaky',
      supports: () => true,
      parse: () => {
        if (!available) throw new Error('暂时不可用');
        return { segments: [{ modality: '文本', text: '恢复后的正文' }], text: '恢复后的正文' };
      },
    };
    const harness = createHarness({ parseProvider: provider });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const first = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(harness.api.runParseTask(INDEXER, { parseTaskId: first.task.parseTaskId }).document.docStatus).toBe('解析失败');
    available = true;
    const second = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: second.task.parseTaskId });
    expect(result.document.docStatus).toBe('已索引');
    expect(result.document.parseFailureReason).toBeUndefined();
    expect(result.task.attemptCount).toBe(2);
    expect(result.parseResult).toBe('已索引');
  });
});

describe('B-07 前置校验与重复解析', () => {
  it('任务不存在抛 NOT_FOUND', () => {
    const harness = createHarness();
    expect(messageOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: 'TASK-缺失' }))).toBe(
      '解析任务不存在或已删除',
    );
    expect(codeOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: 'TASK-缺失' }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('文档不处于解析中或任务标识不匹配时拒绝执行', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(messageOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }))).toBe(
      '文档不处于解析中或解析任务标识不匹配',
    );
    expect(codeOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
    const another = uploadDoc(harness, kb.kbCode, { docName: '另一篇.pdf' });
    patchDoc(harness, another.docCode, { docStatus: '解析中', parseTaskId: 'TASK-不匹配' });
    const task = harness.store.parseTasks.list()[0];
    harness.store.parseTasks.update({ ...(task as typeof task), docCode: another.docCode });
    expect(codeOf(() => harness.api.runParseTask(INDEXER, { parseTaskId: (task as typeof task).parseTaskId }))).toBe(
      ERROR_CODES.PRECONDITION_FAILED,
    );
  });

  it('重新解析替换旧分块：旧块逻辑删除、序号从 1 重新连续', () => {
    const harness = createHarness({ chunkOptions: { chunkSize: 5 } });
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode, { content: 'abcdefghij' });
    const first = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    harness.api.runParseTask(INDEXER, { parseTaskId: first.task.parseTaskId });
    expect(harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }).chunks).toHaveLength(2);

    patchDoc(harness, doc.docCode, { docStatus: '解析失败', parseFailureReason: '人工重置' });
    const second = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    const result = harness.api.runParseTask(INDEXER, { parseTaskId: second.task.parseTaskId });
    expect(result.chunkCount).toBe(2);
    const chunks = harness.api.getDocumentDetail(ACTOR, { docCode: doc.docCode }).chunks;
    expect(chunks.map((chunk) => chunk.chunkSeq)).toEqual([1, 2]);
    expect(harness.store.chunks.listAll().filter((chunk) => chunk.flag === 1)).toHaveLength(2);
    expect(harness.indexStore.list(kb.kbCode)).toHaveLength(2);
  });

  it('pendingTasks 只返回待执行任务', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const doc = uploadDoc(harness, kb.kbCode);
    const worker = new ParseWorker(harness.store, textProvider('正文'), {
      name: 'noop',
      available: () => true,
      upsertDocument: () => ({ indexDocId: 'idx', indexRefs: [] }),
    });
    expect(worker.pendingTasks()).toEqual([]);
    const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
    expect(worker.pendingTasks().map((task) => task.parseTaskId)).toEqual([triggered.task.parseTaskId]);
    harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(worker.pendingTasks()).toEqual([]);
  });
});
