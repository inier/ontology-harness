import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  REFUSAL_NO_EVIDENCE_MESSAGE,
  createRuntimeTraceRecorder,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { adaptKnowledgeTool, type KnowledgeToolSpec } from '../src/api/tool-adapter.js';
import { createKnowledgeTools } from '../src/api/tools.js';
import { ACTOR, createEnabledKb, createHarness } from './helpers.js';

function specOf(overrides: Partial<KnowledgeToolSpec> = {}): KnowledgeToolSpec {
  return {
    name: 'kb_demo',
    description: '示例',
    behaviorRef: 'FUNC-11',
    parameters: { type: 'object' },
    handler: () => ({ ok: true }),
    ...overrides,
  };
}

function toolNamed(tools: readonly ToolDefinitionLike[], name: string): ToolDefinitionLike {
  const tool = tools.find((item) => item.name === name);
  if (tool === undefined) throw new Error(`工具不存在：${name}`);
  return tool;
}

function specOfTool(tool: ToolDefinitionLike): KnowledgeToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    behaviorRef: tool.behaviorRef,
    parameters: tool.parameters,
    handler: tool.handler,
  };
}

describe('SUPP-EVAL-02 知识库工具适配层可选调用链', () => {
  it('缺省不传 trace 时规范化与返回值逐字不变', async () => {
    const tool = adaptKnowledgeTool(
      specOf({ handler: () => ({ a: 1, b: undefined, bytes: new Uint8Array([1, 2]) }) }),
    );
    await expect(tool.execute({})).resolves.toEqual({ a: 1, bytes: [1, 2] });
  });

  it('传 trace 时成功调用记一条证据，返回值仍走 lossless 规范化', async () => {
    const recorder = createRuntimeTraceRecorder();
    const tool = adaptKnowledgeTool(
      specOf({ handler: () => ({ docCode: 'DOC-0001', chunkCode: 'CHK-0001', skipped: undefined }) }),
      { sink: recorder.sink, actorRoles: ACTOR.roles },
    );
    await expect(tool.execute({})).resolves.toEqual({ docCode: 'DOC-0001', chunkCode: 'CHK-0001' });
    expect(recorder.records).toHaveLength(1);
    expect(recorder.records[0]).toMatchObject({
      seq: 1,
      toolName: 'kb_demo',
      behaviorRef: 'FUNC-11',
      actorRoles: ['ROLE-02'],
      permissionDecision: '允许',
      ok: true,
      sourceDocId: 'DOC-0001',
      sourceChunkId: 'CHK-0001',
    });
  });

  it('传 trace 时异常记一条证据并原样上抛同一异常实例', async () => {
    const recorder = createRuntimeTraceRecorder();
    const error = new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已启用的知识库可执行检索测试', {
      kbCode: 'KB-0001',
    });
    const tool = adaptKnowledgeTool(
      specOf({
        handler: () => {
          throw error;
        },
      }),
      { sink: recorder.sink },
    );
    await expect(tool.execute({})).rejects.toBe(error);
    expect(recorder.records).toHaveLength(1);
    expect(recorder.records[0]).toMatchObject({
      ok: false,
      errorCode: ERROR_CODES.PRECONDITION_FAILED,
      errorMessage: '仅已启用的知识库可执行检索测试',
      actorRoles: [],
    });
  });

  it('越权异常记拒绝，系统行为记未校验', async () => {
    const recorder = createRuntimeTraceRecorder();
    const denied = adaptKnowledgeTool(
      specOf({
        behaviorRef: 'FUNC-10',
        handler: () => {
          throw new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「作废知识库」所需的权限', {
            behaviorRef: 'FUNC-10',
          });
        },
      }),
      { sink: recorder.sink },
    );
    await expect(denied.execute({})).rejects.toThrowError('缺少执行「作废知识库」所需的权限');
    const system = adaptKnowledgeTool(specOf({ behaviorRef: 'B-09' }), { sink: recorder.sink });
    await system.execute({});
    expect(recorder.records.map((record) => record.permissionDecision)).toEqual(['拒绝', '未校验']);
  });

  it('真实 kb_search 工具重适配后零命中记录中文拒答原因', async () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const recorder = createRuntimeTraceRecorder();
    const search = toolNamed(createKnowledgeTools(harness.api, ACTOR), 'kb_search');
    const traced = adaptKnowledgeTool(specOfTool(search), {
      sink: recorder.sink,
      actorRoles: ACTOR.roles,
    });
    const view = (await traced.execute({ kbCode: kb.kbCode, keyword: '供应商准入' })) as {
      totalHits: number;
      refusal?: { reason: string; message: string };
    };
    expect(view.totalHits).toBe(0);
    expect(view.refusal).toEqual({ reason: 'NO_EVIDENCE', message: REFUSAL_NO_EVIDENCE_MESSAGE });
    expect(recorder.records[0]).toMatchObject({
      toolName: 'kb_search',
      behaviorRef: 'FUNC-11',
      ok: true,
      refusalReason: 'NO_EVIDENCE',
      refusalMessage: REFUSAL_NO_EVIDENCE_MESSAGE,
    });
  });

  it('同一 sink 多次调用按序编号，clear 后重新计数', async () => {
    const recorder = createRuntimeTraceRecorder();
    const tool = adaptKnowledgeTool(specOf(), { sink: recorder.sink });
    await tool.execute({});
    await tool.execute({});
    expect(recorder.records.map((record) => record.seq)).toEqual([1, 2]);
    recorder.clear();
    await tool.execute({});
    expect(recorder.records.map((record) => record.seq)).toEqual([1]);
  });
});
