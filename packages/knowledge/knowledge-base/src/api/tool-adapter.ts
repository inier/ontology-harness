import type { ToolDefinitionLike, ToolTextBlock } from '@ontology-harness/contracts';

/**
 * 上游 dsh-tools 注册表要求每个工具声明 output { schema, render } 与异步 execute。
 * schema 只能使用其支持的 JSON Schema 子集（type/properties/required/
 * additionalProperties/items/enum/const + 注解），这里用开放对象承接各工具 DTO。
 */
export const KNOWLEDGE_TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
} as const;

export function renderKnowledgeToolValue(_args: unknown, value: unknown): ToolTextBlock[] {
  return [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }];
}

/**
 * 宿主 dsh-util-values.walkJsonValue 对 undefined 返回 void 0，且对象/数组必须是普通原型，
 * dsh-tools.snapshotToolValue 据此抛 INVALID_TOOL_OUTPUT。视图映射恒列出可选键，故必须在
 * execute 出口剔除；render 走 JSON.stringify 会天然丢弃这些键，不能替代本规范化。
 */
function toLosslessJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toLosslessJsonValue);
  if (value === null || typeof value !== 'object') return value;
  // REP-02 导出 content 是 Uint8Array，宿主拒绝非普通原型；转普通数字数组，字节与顺序逐字不变
  if (value instanceof Uint8Array) return Array.from(value);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    result[key] = toLosslessJsonValue(item);
  }
  return result;
}

/** 业务侧只声明入参与同步 handler，宿主形状由 adaptKnowledgeTool 补齐 */
export type KnowledgeToolSpec = Omit<ToolDefinitionLike, 'output' | 'execute'>;

export function adaptKnowledgeTool(spec: KnowledgeToolSpec): ToolDefinitionLike {
  return {
    ...spec,
    output: { schema: KNOWLEDGE_TOOL_OUTPUT_SCHEMA, render: renderKnowledgeToolValue },
    execute: async (args) => toLosslessJsonValue(spec.handler((args ?? {}) as Record<string, unknown>)),
  };
}