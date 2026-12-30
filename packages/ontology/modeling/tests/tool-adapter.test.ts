import { describe, expect, it } from 'vitest';
import type { ToolDefinitionLike } from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import {
  ONTOLOGY_TOOL_OUTPUT_SCHEMA,
  adaptOntologyTool,
  renderOntologyToolValue,
} from '../src/api/tool-adapter.js';
import { createOntologyTools } from '../src/api/tools.js';
import { createMemoryStore } from '../src/repository/repository.js';
import barrelDefault, { ontologyPlugin } from '../src/index.js';

const ACTOR = { actorId: 'dsh-host', roles: ['ROLE-01'] };

const CONSTRAINT_KEYWORDS = new Set([
  'type',
  'oneOf',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
]);
const ANNOTATION_KEYWORDS = new Set(['description', 'title', 'default', 'examples']);
const SCHEMA_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];

/** 上游 dsh-tools 支持的 JSON Schema 子集：越界关键字会让 register 直接抛错 */
function schemaViolations(node: unknown, path: string): string[] {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    return [`${path} 必须是 schema 对象`];
  }
  const record = node as Record<string, unknown>;
  const violations: string[] = [];
  for (const key of Object.keys(record)) {
    if (!CONSTRAINT_KEYWORDS.has(key) && !ANNOTATION_KEYWORDS.has(key)) {
      violations.push(`${path}.${key} 不是支持的关键字`);
    }
  }
  const type = record['type'];
  if (typeof type !== 'string' || !SCHEMA_TYPES.includes(type)) {
    violations.push(`${path}.type 必须是单一受支持类型`);
    return violations;
  }
  if (type === 'object') {
    const properties = record['properties'];
    if (properties !== undefined) {
      if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
        violations.push(`${path}.properties 必须是 schema 映射`);
      } else {
        for (const [key, value] of Object.entries(properties)) {
          violations.push(...schemaViolations(value, `${path}.properties.${key}`));
        }
      }
    }
    const required = record['required'];
    if (required !== undefined) {
      if (!Array.isArray(required) || required.some((entry) => typeof entry !== 'string')) {
        violations.push(`${path}.required 必须是字符串数组`);
      } else {
        const declared = (properties ?? {}) as Record<string, unknown>;
        for (const key of required as string[]) {
          if (!Object.hasOwn(declared, key)) violations.push(`${path}.required 的 ${key} 不在 properties 中`);
        }
      }
    }
    if (
      Object.hasOwn(record, 'additionalProperties') &&
      typeof record['additionalProperties'] !== 'boolean'
    ) {
      violations.push(`${path}.additionalProperties 必须是布尔`);
    }
  }
  if (type === 'array' && record['items'] !== undefined) {
    violations.push(...schemaViolations(record['items'], `${path}.items`));
  }
  if (Object.hasOwn(record, 'enum')) {
    const values = record['enum'];
    if (!Array.isArray(values) || values.length === 0) {
      violations.push(`${path}.enum 必须是非空数组`);
    }
  }
  return violations;
}

function tools(): ToolDefinitionLike[] {
  const api = new OntologyApi(createMemoryStore());
  return createOntologyTools(api, ACTOR);
}

describe('工具宿主形状适配', () => {
  it('补齐 output/execute 且保留业务声明字段', () => {
    const spec = {
      name: 'ontology_demo',
      description: '示例',
      behaviorRef: 'FUNC-01',
      parameters: { type: 'object', properties: {}, required: [] },
      handler: (input: Record<string, unknown>) => ({ echo: input['value'] ?? null }),
    };
    const tool = adaptOntologyTool(spec);
    expect(tool.name).toBe(spec.name);
    expect(tool.description).toBe(spec.description);
    expect(tool.behaviorRef).toBe(spec.behaviorRef);
    expect(tool.parameters).toBe(spec.parameters);
    expect(tool.handler).toBe(spec.handler);
    expect(tool.output.schema).toBe(ONTOLOGY_TOOL_OUTPUT_SCHEMA);
  });

  it('execute 走同一 handler，缺省入参归一为空对象', async () => {
    const seen: Record<string, unknown>[] = [];
    const tool = adaptOntologyTool({
      name: 'ontology_demo',
      description: '示例',
      behaviorRef: 'FUNC-01',
      parameters: { type: 'object' },
      handler: (input) => {
        seen.push(input);
        return { ok: true };
      },
    });
    await expect(tool.execute(undefined)).resolves.toEqual({ ok: true });
    await expect(tool.execute({ value: 1 })).resolves.toEqual({ ok: true });
    expect(seen).toEqual([{}, { value: 1 }]);
  });

  it('execute 拒绝业务异常', async () => {
    const tool = adaptOntologyTool({
      name: 'ontology_demo',
      description: '示例',
      behaviorRef: 'FUNC-01',
      parameters: { type: 'object' },
      handler: () => {
        throw new Error('业务失败');
      },
    });
    await expect(tool.execute({})).rejects.toThrowError('业务失败');
  });

  it('render 输出 text 内容块，空值归一为 null', () => {
    expect(renderOntologyToolValue({}, { a: 1 })).toEqual([
      { type: 'text', text: JSON.stringify({ a: 1 }, null, 2) },
    ]);
    expect(renderOntologyToolValue({}, undefined)).toEqual([{ type: 'text', text: 'null' }]);
  });

  it('7 个工具的入参与输出 schema 都落在上游支持子集内', () => {
    const all = tools();
    expect(all).toHaveLength(7);
    for (const tool of all) {
      expect(schemaViolations(tool.parameters, `${tool.name}.parameters`)).toEqual([]);
      expect(schemaViolations(tool.output.schema, `${tool.name}.output`)).toEqual([]);
    }
  });

  it('包根入口的 default 即 Host 插件对象，cordis 按包名解析可直接装载', () => {
    expect(barrelDefault).toBe(ontologyPlugin);
    expect(barrelDefault.name).toBe('ontology-modeling');
    expect(barrelDefault.inject).toEqual(['tools']);
    expect(typeof barrelDefault.apply).toBe('function');
  });
});