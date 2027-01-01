import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  createRuntimeTraceRecorder,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { adaptSkillTool, type SkillToolSpec } from '../src/api/tool-adapter.js';
import { createSkillTools } from '../src/api/tools.js';
import { ACTOR, SKILL_BODY, createHarness, createSource } from './helpers.js';

function specOf(overrides: Partial<SkillToolSpec> = {}): SkillToolSpec {
  return {
    name: 'skill_demo',
    description: '示例',
    behaviorRef: 'FUNC-13',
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

function specOfTool(tool: ToolDefinitionLike): SkillToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    behaviorRef: tool.behaviorRef,
    parameters: tool.parameters,
    handler: tool.handler,
  };
}

describe('SUPP-EVAL-02 技能工具适配层可选调用链', () => {
  it('缺省不传 trace 时规范化与返回值逐字不变', async () => {
    const tool = adaptSkillTool(
      specOf({ handler: () => ({ a: 1, b: undefined, bytes: new Uint8Array([3, 4]) }) }),
    );
    await expect(tool.execute({})).resolves.toEqual({ a: 1, bytes: [3, 4] });
  });

  it('传 trace 时成功调用记一条证据，返回值仍走 lossless 规范化', async () => {
    const recorder = createRuntimeTraceRecorder();
    const tool = adaptSkillTool(
      specOf({ handler: () => ({ skillCode: 'SKL-0001', versionNo: '1.0.0', skipped: undefined }) }),
      { sink: recorder.sink, actorRoles: ACTOR.roles },
    );
    await expect(tool.execute({})).resolves.toEqual({ skillCode: 'SKL-0001', versionNo: '1.0.0' });
    expect(recorder.records[0]).toMatchObject({
      seq: 1,
      toolName: 'skill_demo',
      behaviorRef: 'FUNC-13',
      actorRoles: ['ROLE-03'],
      permissionDecision: '允许',
      ok: true,
      skillId: 'SKL-0001',
      skillVersionNo: '1.0.0',
    });
  });

  it('传 trace 时异常记一条证据并原样上抛同一异常实例', async () => {
    const recorder = createRuntimeTraceRecorder();
    const error = new DomainError(ERROR_CODES.R02, '请先解除应用能力绑定或重新发布应用后再下架技能', {
      ruleRef: 'R-02',
      behaviorRef: 'FUNC-16',
      skillCode: 'SKL-0001',
    });
    const tool = adaptSkillTool(
      specOf({
        behaviorRef: 'FUNC-16',
        handler: () => {
          throw error;
        },
      }),
      { sink: recorder.sink },
    );
    await expect(tool.execute({})).rejects.toBe(error);
    expect(recorder.records[0]).toMatchObject({
      ok: false,
      errorCode: ERROR_CODES.R02,
      errorMessage: '请先解除应用能力绑定或重新发布应用后再下架技能',
      ruleIds: ['R-02'],
      skillId: 'SKL-0001',
    });
  });

  it('越权异常记拒绝，系统行为记未校验', async () => {
    const recorder = createRuntimeTraceRecorder();
    const denied = adaptSkillTool(
      specOf({
        behaviorRef: 'FUNC-16',
        handler: () => {
          throw new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「下架技能」所需的权限', {
            behaviorRef: 'FUNC-16',
          });
        },
      }),
      { sink: recorder.sink, actorRoles: ['ROLE-04'] },
    );
    await expect(denied.execute({})).rejects.toThrowError('缺少执行「下架技能」所需的权限');
    const system = adaptSkillTool(specOf({ behaviorRef: 'B-06' }), { sink: recorder.sink });
    await system.execute({});
    expect(recorder.records.map((record) => record.permissionDecision)).toEqual(['拒绝', '未校验']);
  });

  it('真实 skill_import 工具重适配后记录技能编码与版本号', async () => {
    const harness = createHarness();
    const source = createSource(harness);
    const recorder = createRuntimeTraceRecorder();
    const imported = toolNamed(createSkillTools(harness.api, ACTOR), 'skill_import');
    const traced = adaptSkillTool(specOfTool(imported), {
      sink: recorder.sink,
      actorRoles: ACTOR.roles,
    });
    const result = (await traced.execute({
      sourceCode: source.sourceCode,
      skillKey: 'report-helper',
      displayName: '报表助手',
      skillDescription: '按口径生成周报的技能',
      versionNo: '1.0.0',
      instructionContent: SKILL_BODY,
    })) as { skill: { skillCode: string }; version: { versionNo: string } };
    expect(recorder.records[0]).toMatchObject({
      toolName: 'skill_import',
      behaviorRef: 'FUNC-13',
      ok: true,
      skillId: result.skill.skillCode,
      skillVersionNo: result.version.versionNo,
    });
    expect(recorder.records[0]?.unavailableFields).toContain('appVersionId');
  });
});
