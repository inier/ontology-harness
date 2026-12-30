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

/** 业务侧只声明入参与同步 handler，宿主形状由 adaptKnowledgeTool 补齐 */
export type KnowledgeToolSpec = Omit<ToolDefinitionLike, 'output' | 'execute'>;

export function adaptKnowledgeTool(spec: KnowledgeToolSpec): ToolDefinitionLike {
  return {
    ...spec,
    output: { schema: KNOWLEDGE_TOOL_OUTPUT_SCHEMA, render: renderKnowledgeToolValue },
    execute: async (args) => spec.handler((args ?? {}) as Record<string, unknown>),
  };
}