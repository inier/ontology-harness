import { beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_EVOLUTION_TOOLS,
  isDomainError,
  type CordisContextLike,
  type OntologyReleaseDiffView,
  type OntologyRuntimeArtifactView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { createOntologyEvolutionClientGateway } from '../src/api/evolution-client-gateway.js';
import { createOntologyEvolutionTools } from '../src/api/evolution-tools.js';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createOntologyTools } from '../src/api/tools.js';
import type { RuntimeArtifactExportResult } from '../src/services/ontology-artifact-service.js';
import type { SaveEvolutionResult } from '../src/services/ontology-evolution-service.js';
import { createOntologyPlugin } from '../src/plugin.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, actorAt, createDraft } from './helpers.js';

const T1 = '2026-01-05T00:00:00.000Z';
const T2 = '2026-02-05T00:00:00.000Z';

interface StubContext extends CordisContextLike {
  registered: ToolDefinitionLike[];
  logs: string[];
}

function stubContext(): StubContext {
  const registered: ToolDefinitionLike[] = [];
  const logs: string[] = [];
  const ctx: StubContext = {
    registered,
    logs,
    provide() {},
    logger: {
      info(message: string) {
        logs.push(message);
      },
    },
  };
  (ctx as { tools?: unknown }).tools = {
    register: (tool: ToolDefinitionLike) => registered.push(tool),
  };
  return ctx;
}

let store: MemoryOntologyStore;
let api: OntologyApi;
let tools: ToolDefinitionLike[];
let modelCode: string;
let releaseV1Code: string;
let releaseV2Code: string;

function toolOf(name: string): ToolDefinitionLike {
  const found = tools.find((item) => item.name === name);
  if (!found) throw new Error(`工具未注册：${name}`);
  return found;
}

function call(name: string, input: Record<string, unknown> = {}): unknown {
  return toolOf(name).handler(input);
}

function codeOf(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

beforeEach(() => {
  store = createMemoryStore();
  api = new OntologyApi(store);
  tools = createOntologyEvolutionTools(api, ACTOR);
  modelCode = createDraft(api).modelCode;
  api.validateModel(ACTOR, { modelCode });
  releaseV1Code = api.publishModel(actorAt(T1), { modelCode, releaseVersionNo: 'v1.0' }).release.releaseCode;
  api.saveEvolution(ACTOR, {
    modelCode,
    elementType: '接口',
    elementKey: 'ISupplier',
    evolution: { deprecated: true, changeSummary: '接口废弃' },
  });
  releaseV2Code = api.publishModel(actorAt(T2), { modelCode, releaseVersionNo: 'v2.0' }).release.releaseCode;
});

describe('增补工具面与宿主形状', () => {
  it('5 个工具的名称、描述与 behaviorRef 逐字取自台账', () => {
    expect(tools).toHaveLength(5);
    expect(tools.map((item) => item.name)).toEqual(ONTOLOGY_EVOLUTION_TOOLS.map((item) => item.toolName));
    for (const spec of ONTOLOGY_EVOLUTION_TOOLS) {
      const tool = toolOf(spec.toolName);
      expect(tool.description).toBe(spec.description);
      expect(tool.behaviorRef).toBe(spec.behaviorRef);
      expect(tool.output.schema).toEqual({ type: 'object', additionalProperties: true });
      expect(typeof tool.output.render).toBe('function');
      expect(typeof tool.execute).toBe('function');
    }
  });

  it('既有 7 个工具不受影响，开启增补后共 12 个', () => {
    expect(createOntologyTools(api, ACTOR)).toHaveLength(7);
    const ctx = stubContext();
    createOntologyPlugin({ store }).apply(ctx);
    expect(ctx.registered).toHaveLength(7);

    const enabled = stubContext();
    createOntologyPlugin({ store, evolutionTools: true }).apply(enabled);
    expect(enabled.registered).toHaveLength(12);
    expect(enabled.registered.map((item) => item.name)).toEqual([
      ...createOntologyTools(api, ACTOR).map((item) => item.name),
      ...ONTOLOGY_EVOLUTION_TOOLS.map((item) => item.toolName),
    ]);
    expect(enabled.logs).toHaveLength(1);
    for (const name of enabled.registered.map((item) => item.name)) {
      expect(enabled.logs[0]).toContain(name);
    }
  });

  it('运行时配置可开启增补工具，缺省仍为 7 个', () => {
    const ctx = stubContext();
    createOntologyPlugin({ store }).apply(ctx, { evolutionTools: true });
    expect(ctx.registered).toHaveLength(12);
    const off = stubContext();
    createOntologyPlugin({ store, evolutionTools: true }).apply(off, { evolutionTools: false });
    expect(off.registered).toHaveLength(7);
  });

  it('入参 schema 只用宿主支持的关键字，必填项与台账口径一致', () => {
    const save = toolOf('ontology_evolution_save').parameters as {
      properties: Record<string, { type: string; enum?: string[] }>;
      required: string[];
    };
    expect(save.required).toEqual(['modelCode', 'elementType', 'elementKey']);
    expect(save.properties.elementType?.enum).toContain('对象类型');
    expect(save.properties.evolution?.type).toBe('object');
    for (const name of ['ontology_runtime_artifact_get', 'ontology_runtime_artifact_export']) {
      const parameters = toolOf(name).parameters as { required: string[] };
      expect(parameters.required).toEqual(['modelCode']);
    }
    for (const name of ['ontology_release_diff', 'ontology_impact_analyze']) {
      const parameters = toolOf(name).parameters as { required: string[] };
      expect(parameters.required).toEqual(['modelCode', 'fromReleaseCode', 'toReleaseCode']);
    }
  });

  it('execute 异步返回业务结果，render 输出 JSON 文本块', async () => {
    const tool = toolOf('ontology_runtime_artifact_get');
    const value = (await tool.execute({ modelCode })) as OntologyRuntimeArtifactView;
    expect(value.artifact.lineage.releaseCode).toBe(releaseV2Code);
    const blocks = tool.output.render({}, value);
    expect(blocks[0]?.type).toBe('text');
    expect(blocks[0]?.text).toContain('"artifactDigest"');
    await expect(tool.execute({})).rejects.toThrowError('工具参数「modelCode」必须是非空字符串');
  });
});

describe('增补工具主路径', () => {
  it('ontology_evolution_save 落库规范化标记，省略 evolution 保留既有标记', () => {
    const saved = call('ontology_evolution_save', {
      modelCode,
      elementType: '函数',
      elementKey: 'supplierLabel',
      evolution: { aliases: ['oldLabel', ' oldLabel '], changeSummary: ' 待重命名 ', deprecated: true },
    }) as SaveEvolutionResult;
    expect(saved.evolution).toEqual({ deprecated: true, aliases: ['oldLabel'], changeSummary: '待重命名' });
    const kept = call('ontology_evolution_save', {
      modelCode,
      elementType: '函数',
      elementKey: 'supplierLabel',
    }) as SaveEvolutionResult;
    expect(kept.evolution).toEqual(saved.evolution);
    const cleared = call('ontology_evolution_save', {
      modelCode,
      elementType: '函数',
      elementKey: 'supplierLabel',
      evolution: {},
    }) as SaveEvolutionResult;
    expect(cleared.evolution).toBeUndefined();
  });

  it('制品查询与导出工具返回同一摘要，导出文本可解析', () => {
    const view = call('ontology_runtime_artifact_get', { modelCode }) as OntologyRuntimeArtifactView;
    const exported = call('ontology_runtime_artifact_export', { modelCode, releaseCode: releaseV1Code }) as RuntimeArtifactExportResult;
    expect(view.artifact.lineage.releaseCode).toBe(releaseV2Code);
    expect(view.deprecatedElementKeys).toEqual(['接口::ISupplier']);
    expect(exported.releaseCode).toBe(releaseV1Code);
    expect(exported.fileName).toBe(`ontology-artifact-${releaseV1Code}.json`);
    expect(JSON.parse(exported.content)).toMatchObject({ artifactDigest: exported.artifactDigest });
    expect(exported.artifactDigest).not.toBe(view.artifact.artifactDigest);
  });

  it('差异与影响工具透传中文摘要与建议', () => {
    const diff = call('ontology_release_diff', {
      modelCode,
      fromReleaseCode: releaseV1Code,
      toReleaseCode: releaseV2Code,
    }) as OntologyReleaseDiffView;
    expect(diff.counts['废弃']).toBe(1);
    expect(diff.summary).toContain('共 1 项变更');
    const impact = call('ontology_impact_analyze', {
      modelCode,
      fromReleaseCode: releaseV1Code,
      toReleaseCode: releaseV2Code,
    }) as { suggestions: { kind: string }[]; unavailableReasons: string[] };
    expect(impact.suggestions[0]?.kind).toBe('无需处理');
    expect(impact.unavailableReasons).toHaveLength(2);
  });
});

describe('增补工具异常与边界', () => {
  it('缺参与非字符串入参按既有工具口径报中文错误', () => {
    expect(codeOf(() => call('ontology_runtime_artifact_get', {}))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(() => call('ontology_runtime_artifact_get', {})).toThrowError('工具参数「modelCode」必须是非空字符串');
    expect(codeOf(() => call('ontology_runtime_artifact_get', { modelCode: '  ' }))).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codeOf(() => call('ontology_runtime_artifact_get', { modelCode, releaseCode: 123 }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
    expect(() => call('ontology_runtime_artifact_get', { modelCode, releaseCode: 123 })).toThrowError(
      '工具参数「releaseCode」必须是字符串',
    );
    expect(codeOf(() => call('ontology_release_diff', { modelCode, fromReleaseCode: releaseV1Code }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
  });

  it('elementType 越界、evolution 非对象、aliases 非字符串数组、deprecated 非布尔均被拒绝', () => {
    const base = { modelCode, elementKey: 'Supplier' };
    expect(codeOf(() => call('ontology_evolution_save', { ...base, elementType: '不存在' }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
    expect(() => call('ontology_evolution_save', { ...base, elementType: '不存在' })).toThrowError(
      '工具参数「elementType」取值不在模型枚举范围内',
    );
    expect(() => call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: [] })).toThrowError(
      '工具参数「evolution」必须是对象',
    );
    expect(() => call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: 'x' })).toThrowError(
      '工具参数「evolution」必须是对象',
    );
    expect(() =>
      call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: { aliases: 'oldKey' } }),
    ).toThrowError('工具参数「aliases」必须是字符串数组');
    expect(() =>
      call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: { aliases: [1] } }),
    ).toThrowError('工具参数「aliases」必须是字符串数组');
    expect(() =>
      call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: { deprecated: 'true' } }),
    ).toThrowError('工具参数「deprecated」必须是布尔值');
    expect(codeOf(() => call('ontology_evolution_save', { ...base, elementType: '对象类型', evolution: { supersededBy: 1 } }))).toBe(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
    );
  });

  it('evolution 为 null 与缺省等价，空别名数组不写入标记', () => {
    const saved = call('ontology_evolution_save', {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: { aliases: [], deprecated: null },
    }) as SaveEvolutionResult;
    expect(saved.evolution).toBeUndefined();
    const nullEvolution = call('ontology_evolution_save', {
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: null,
    }) as SaveEvolutionResult;
    expect(nullEvolution.evolution).toBeUndefined();
  });

  it('业务失败透传 Host 中文 DomainError，权限不足按 PERMISSION_DENIED 拒绝', () => {
    expect(codeOf(() => call('ontology_evolution_save', { modelCode, elementType: '对象类型', elementKey: 'Ghost' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
    expect(
      codeOf(() =>
        call('ontology_evolution_save', {
          modelCode,
          elementType: '对象类型',
          elementKey: 'Supplier',
          evolution: { supersededBy: 'Supplier' },
        }),
      ),
    ).toBe(ERROR_CODES.EVOLUTION_REF_INVALID);
    expect(codeOf(() => call('ontology_runtime_artifact_get', { modelCode: 'MDL_GHOST' }))).toBe(ERROR_CODES.NOT_FOUND);

    const denied = createOntologyEvolutionTools(api, actorAt(T2, ['ROLE-02']));
    for (const tool of denied) {
      const input: Record<string, unknown> =
        tool.name === 'ontology_evolution_save'
          ? { modelCode, elementType: '对象类型', elementKey: 'Supplier' }
          : tool.name === 'ontology_release_diff' || tool.name === 'ontology_impact_analyze'
            ? { modelCode, fromReleaseCode: releaseV1Code, toReleaseCode: releaseV2Code }
            : { modelCode };
      expect(codeOf(() => tool.handler(input))).toBe(ERROR_CODES.PERMISSION_DENIED);
    }
  });
});

describe('createOntologyEvolutionClientGateway 暴露面', () => {
  it('只暴露 actor 与 5 个增补方法，既有网关不受影响', () => {
    const gateway = createOntologyEvolutionClientGateway(api, ACTOR);
    expect(Object.keys(gateway)).toEqual([
      'actor',
      'saveEvolution',
      'getRuntimeArtifact',
      'exportRuntimeArtifact',
      'diffReleases',
      'analyzeImpact',
    ]);
    expect(gateway.actor.actorId).toBe(ACTOR.actorId);
    expect(gateway.actor.roles).toEqual(['ROLE-01']);
    expect(gateway.actor.permissions).toContain('PERM-FUNC-01');
    expect(gateway.actor.permissions).toContain('PERM-Q-01');
  });

  it('增补网关方法透传 Host 结果与中文错误', () => {
    const gateway = createOntologyEvolutionClientGateway(api, ACTOR);
    const saved = gateway.saveEvolution({
      modelCode,
      elementType: '对象类型',
      elementKey: 'Supplier',
      evolution: { aliases: ['OldSupplier'] },
    });
    expect(Object.keys(saved)).toEqual(['modelCode', 'elementType', 'elementKey', 'evolution', 'element']);
    expect(saved.element.elementKey).toBe('Supplier');
    expect(gateway.getRuntimeArtifact({ modelCode }).artifact.lineage.releaseCode).toBe(releaseV2Code);
    expect(gateway.exportRuntimeArtifact({ modelCode }).mimeType).toBe('application/json');
    expect(gateway.diffReleases({ modelCode, fromReleaseCode: releaseV1Code, toReleaseCode: releaseV2Code }).counts['废弃']).toBe(1);
    expect(gateway.analyzeImpact({ modelCode, fromReleaseCode: releaseV1Code, toReleaseCode: releaseV2Code }).knowledgeSectionAvailable).toBe(false);
    expect(() => gateway.getRuntimeArtifact({ modelCode, releaseCode: 'REL_GHOST' })).toThrowError(
      '本体发布版本不存在',
    );
  });
});
