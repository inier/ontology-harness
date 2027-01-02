import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  createRuntimeTraceRecorder,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { adaptOntologyTool, type OntologyToolSpec } from '../src/api/tool-adapter.js';
import { createOntologyTools } from '../src/api/tools.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore } from '../src/repository/repository.js';
import { ACTOR, createValidated } from './helpers.js';

function specOf(overrides: Partial<OntologyToolSpec> = {}): OntologyToolSpec {
  return {
    name: 'ontology_demo',
    description: '示例',
    behaviorRef: 'FUNC-01',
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

function specOfTool(tool: ToolDefinitionLike): OntologyToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    behaviorRef: tool.behaviorRef,
    parameters: tool.parameters,
    handler: tool.handler,
  };
}

describe('SUPP-EVAL-02 本体工具适配层可选调用链', () => {
  it('缺省不传 trace 时返回值逐字不变（本域不做 lossless 规范化）', async () => {
    const tool = adaptOntologyTool(specOf({ handler: () => ({ a: 1, b: undefined }) }));
    await expect(tool.execute({})).resolves.toEqual({ a: 1, b: undefined });
  });

  it('传 trace 时成功调用记一条证据，返回值仍原样透出', async () => {
    const recorder = createRuntimeTraceRecorder();
    const tool = adaptOntologyTool(
      specOf({ handler: () => ({ releaseCode: 'REL-0001', artifactDigest: 'digest-0001', b: undefined }) }),
      { sink: recorder.sink, actorRoles: ACTOR.roles },
    );
    await expect(tool.execute({})).resolves.toEqual({
      releaseCode: 'REL-0001',
      artifactDigest: 'digest-0001',
      b: undefined,
    });
    expect(recorder.records[0]).toMatchObject({
      seq: 1,
      toolName: 'ontology_demo',
      behaviorRef: 'FUNC-01',
      actorRoles: ['ROLE-01'],
      permissionDecision: '允许',
      ok: true,
      ontologyReleaseId: 'REL-0001',
      artifactDigest: 'digest-0001',
    });
  });

  it('传 trace 时异常记一条证据并原样上抛同一异常实例', async () => {
    const recorder = createRuntimeTraceRecorder();
    const error = new DomainError(ERROR_CODES.EVOLUTION_CYCLE, '元素替代关系不得成环', {
      ruleRef: 'EVO-02',
      cycle: ['Supplier', 'Vendor'],
    });
    const tool = adaptOntologyTool(
      specOf({
        behaviorRef: 'FUNC-01',
        handler: () => {
          throw error;
        },
      }),
      { sink: recorder.sink },
    );
    await expect(tool.execute({})).rejects.toBe(error);
    expect(recorder.records[0]).toMatchObject({
      ok: false,
      errorCode: ERROR_CODES.EVOLUTION_CYCLE,
      errorMessage: '元素替代关系不得成环',
      ruleIds: ['EVO-02'],
    });
  });

  it('越权异常记拒绝并保留中文原文', async () => {
    const recorder = createRuntimeTraceRecorder();
    const tool = adaptOntologyTool(
      specOf({
        behaviorRef: 'FUNC-03',
        handler: () => {
          throw new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「发布本体模型版本」所需的权限', {
            behaviorRef: 'FUNC-03',
            missingPermissions: ['PERM-FUNC-03'],
          });
        },
      }),
      { sink: recorder.sink, actorRoles: ['ROLE-02'] },
    );
    await expect(tool.execute({})).rejects.toThrowError('缺少执行「发布本体模型版本」所需的权限');
    expect(recorder.records[0]).toMatchObject({
      permissionDecision: '拒绝',
      actorRoles: ['ROLE-02'],
      errorMessage: '缺少执行「发布本体模型版本」所需的权限',
    });
  });

  it('真实 ontology_model_publish 工具重适配后记录发布版本编码', async () => {
    const api = new OntologyApi(createMemoryStore());
    const model = createValidated(api);
    const recorder = createRuntimeTraceRecorder();
    const publish = toolNamed(createOntologyTools(api, ACTOR), 'ontology_model_publish');
    const traced = adaptOntologyTool(specOfTool(publish), {
      sink: recorder.sink,
      actorRoles: ACTOR.roles,
    });
    const result = (await traced.execute({ modelCode: model.modelCode, releaseVersionNo: 'v1.0' })) as {
      release: { releaseCode: string };
    };
    expect(recorder.records[0]).toMatchObject({
      toolName: 'ontology_model_publish',
      behaviorRef: 'FUNC-03',
      ok: true,
      permissionDecision: '允许',
      ontologyReleaseId: result.release.releaseCode,
    });
    expect(recorder.records[0]?.unavailableFields).toContain('appVersionId');
  });

  it('未传主体角色时记空数组，不推断角色', async () => {
    const recorder = createRuntimeTraceRecorder();
    await adaptOntologyTool(specOf(), { sink: recorder.sink }).execute({});
    expect(recorder.records[0]?.actorRoles).toEqual([]);
  });
});
