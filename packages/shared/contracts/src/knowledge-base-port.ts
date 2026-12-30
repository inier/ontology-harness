import type { KbStatus } from './enums.js';
import {
  InMemoryKnowledgeEventSink,
  KNOWLEDGE_BASE_DISABLED,
  type KnowledgeDomainEventSink,
} from './knowledge-events.js';

/**
 * B-06 知识库侧跨域端口契约（LJ-07：FUNC-09 停用 → B-06）。
 *
 * 与 D1 的 AgentAppBindingPort（发布版本侧 LJ-06）分开定义：D1 端口签名与默认实现
 * 保持不变，知识库侧停用走本端口。D4 落地后注入实现替换默认端口。
 * postconditions：appCapabilityBinding.bindingStatus=失效、agentApp.refHealthStatus=需重新发布。
 */
export const KNOWLEDGE_BASE_BINDING_PORT_KEY = 'knowledgeBaseBinding';

export interface InvalidateKbBindingsCommand {
  readonly behaviorRef: 'B-06';
  readonly triggeredBy: 'FUNC-09';
  readonly linkageRef: 'LJ-07';
  readonly kbCode: string;
  readonly kbName: string;
  readonly kbStatus: KbStatus;
  readonly occurredAt: string;
}

export interface InvalidateKbBindingsOutcome {
  readonly kbCode: string;
  /** 置为「失效」的应用能力绑定数量 */
  readonly invalidatedBindingCount: number;
  /** refHealthStatus 置为「需重新发布」的 Agent 应用编码 */
  readonly markedAppCodes: readonly string[];
}

export interface KnowledgeBaseBindingPort {
  invalidateKbBindings(command: InvalidateKbBindingsCommand): InvalidateKbBindingsOutcome;
}

/** 默认端口：只发 KNOWLEDGE_BASE_DISABLED 事件、返回零计数（D4 未实现时无绑定可失效） */
export class EventOnlyKnowledgeBaseBindingPort implements KnowledgeBaseBindingPort {
  constructor(private readonly events: KnowledgeDomainEventSink = new InMemoryKnowledgeEventSink()) {}

  invalidateKbBindings(command: InvalidateKbBindingsCommand): InvalidateKbBindingsOutcome {
    this.events.publish({
      eventName: KNOWLEDGE_BASE_DISABLED,
      behaviorRef: command.behaviorRef,
      triggeredBy: command.triggeredBy,
      linkageRef: command.linkageRef,
      kbCode: command.kbCode,
      kbName: command.kbName,
      kbStatus: command.kbStatus,
      occurredAt: command.occurredAt,
    });
    return {
      kbCode: command.kbCode,
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    };
  }
}