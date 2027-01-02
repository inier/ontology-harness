import {
  toolTraceEntry,
  type RuntimeTraceContext,
  type ToolDefinitionLike,
  type ToolTextBlock,
} from '@ontology-harness/contracts';

/**
 * 上游 dsh-tools 注册表要求每个工具声明 output { schema, render } 与异步 execute。
 * schema 只能使用其支持的 JSON Schema 子集（type/properties/required/
 * additionalProperties/items/enum/const + 注解），这里用开放对象承接各工具 DTO。
 */
export const ONTOLOGY_TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
} as const;

export function renderOntologyToolValue(_args: unknown, value: unknown): ToolTextBlock[] {
  return [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }];
}

/** 业务侧只声明入参与同步 handler，宿主形状由 adaptOntologyTool 补齐 */
export type OntologyToolSpec = Omit<ToolDefinitionLike, 'output' | 'execute'>;

export function adaptOntologyTool(spec: OntologyToolSpec, trace?: RuntimeTraceContext): ToolDefinitionLike {
  return {
    ...spec,
    output: { schema: ONTOLOGY_TOOL_OUTPUT_SCHEMA, render: renderOntologyToolValue },
    execute: async (args) => {
      const input = (args ?? {}) as Record<string, unknown>;
      // SUPP-EVAL-02：未传 trace 时逐字走原路径，既有工具行为零变更
      if (trace === undefined) return spec.handler(input);
      const traceInput = {
        toolName: spec.name,
        behaviorRef: spec.behaviorRef,
        actorRoles: trace.actorRoles,
      };
      try {
        const result = spec.handler(input);
        trace.sink.record(toolTraceEntry({ ...traceInput, result }));
        return result;
      } catch (error) {
        trace.sink.record(toolTraceEntry({ ...traceInput, error }));
        throw error;
      }
    },
  };
}