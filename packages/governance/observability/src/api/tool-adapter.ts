import type { ToolDefinitionLike, ToolTextBlock } from '@ontology-harness/contracts';

export const GOVERNANCE_TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
} as const;

export function renderGovernanceToolValue(_args: unknown, value: unknown): ToolTextBlock[] {
  return [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }];
}

/** 与知识库工具同口径：出口剔除 undefined 键、Uint8Array 转普通数字数组，满足宿主 lossless JSON 契约 */
function toLosslessJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toLosslessJsonValue);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Uint8Array) return Array.from(value);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    result[key] = toLosslessJsonValue(item);
  }
  return result;
}

export type GovernanceToolSpec = Omit<ToolDefinitionLike, 'output' | 'execute'>;

export function adaptGovernanceTool(spec: GovernanceToolSpec): ToolDefinitionLike {
  return {
    ...spec,
    output: { schema: GOVERNANCE_TOOL_OUTPUT_SCHEMA, render: renderGovernanceToolValue },
    execute: async (args) => toLosslessJsonValue(spec.handler((args ?? {}) as Record<string, unknown>)),
  };
}
