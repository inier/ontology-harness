import type { PluginConfigSource, PluginEnabledStatus } from './enums.js';

/**
 * D5 插件扩展域跨域事件契约。
 *
 * FUNC-25 启用/停用插件项同步触发 B-08（装载/撤销插件能力）：
 * B-08 由 ROLE-AUTO-04（DSH Cordis 运行时）执行，本域只声明并发出事件，
 * 真实 capability 装载/撤销由 PluginManagerPort 下沉给 DSH plugin-manager。
 */
export const PLUGIN_CAPABILITY_SETTLED = 'PLUGIN_CAPABILITY_SETTLED';

export interface PluginCapabilitySettledEvent {
  readonly eventName: typeof PLUGIN_CAPABILITY_SETTLED;
  readonly behaviorRef: 'B-08';
  readonly triggeredBy: 'FUNC-25';
  readonly pluginName: string;
  readonly enabledStatus: PluginEnabledStatus;
  readonly capabilityStatus: '插件能力生效' | '插件能力撤销';
  readonly configSource: PluginConfigSource;
  readonly occurredAt: string;
}

export type PluginDomainEvent = PluginCapabilitySettledEvent;

export interface PluginDomainEventSink {
  publish(event: PluginDomainEvent): void;
}

/** 默认事件收集器：便于单测断言联动事件，真实宿主可替换为 ctx.emit 适配 */
export class InMemoryPluginEventSink implements PluginDomainEventSink {
  readonly events: PluginDomainEvent[] = [];

  publish(event: PluginDomainEvent): void {
    this.events.push(event);
  }
}
