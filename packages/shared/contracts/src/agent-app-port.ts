import type { ReleaseStatus } from './enums.js';
import {
  InMemoryEventSink,
  ONTOLOGY_RELEASE_INVALIDATED,
  type DomainEventSink,
} from './events.js';

/**
 * B-06 跨域端口契约（yaml/m2-behavior-model.yaml L655~L671）。
 *
 * ownerEntity 是 AGG-AGENT-APP（D4 Agent 应用管理域），本切片非目标：只定义端口、
 * 提供默认实现与调用编排，不实现 R-04 判定与 D4 落库。D4 落地后注入实现替换默认端口。
 * postconditions：appCapabilityBinding.bindingStatus=失效、agentApp.refHealthStatus=需重新发布。
 */
export const AGENT_APP_BINDING_PORT_KEY = 'agentAppBinding';

export interface InvalidateBindingsCommand {
  readonly behaviorRef: 'B-06';
  readonly triggeredBy: 'FUNC-27' | 'B-04';
  readonly releaseCode: string;
  readonly modelCode: string;
  readonly releaseStatus: ReleaseStatus;
  readonly occurredAt: string;
}

export interface InvalidateBindingsOutcome {
  readonly releaseCode: string;
  /** 置为「失效」的应用能力绑定数量 */
  readonly invalidatedBindingCount: number;
  /** refHealthStatus 置为「需重新发布」的 Agent 应用编码 */
  readonly markedAppCodes: readonly string[];
}

export interface AgentAppBindingPort {
  invalidateBindings(command: InvalidateBindingsCommand): InvalidateBindingsOutcome;
}

/**
 * 默认端口：只发既有 ONTOLOGY_RELEASE_INVALIDATED 事件、返回零计数，
 * 保持 Slice 1 行为不变（D4 未实现时无绑定可失效）。
 */
export class EventOnlyAgentAppBindingPort implements AgentAppBindingPort {
  constructor(private readonly events: DomainEventSink = new InMemoryEventSink()) {}

  invalidateBindings(command: InvalidateBindingsCommand): InvalidateBindingsOutcome {
    this.events.publish({
      eventName: ONTOLOGY_RELEASE_INVALIDATED,
      behaviorRef: command.behaviorRef,
      triggeredBy: command.triggeredBy,
      releaseCode: command.releaseCode,
      modelCode: command.modelCode,
      releaseStatus: command.releaseStatus,
      occurredAt: command.occurredAt,
    });
    return {
      releaseCode: command.releaseCode,
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    };
  }
}