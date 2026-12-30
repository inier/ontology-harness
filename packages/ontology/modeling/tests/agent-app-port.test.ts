import { beforeEach, describe, expect, it } from 'vitest';
import {
  AGENT_APP_BINDING_PORT_KEY,
  EventOnlyAgentAppBindingPort,
  InMemoryEventSink,
  ONTOLOGY_RELEASE_INVALIDATED,
  type AgentAppBindingPort,
  type InvalidateBindingsCommand,
  type InvalidateBindingsOutcome,
} from '@ontology-harness/contracts';
import { OntologyApi } from '../src/api/ontology-api.js';
import { createMemoryStore, type MemoryOntologyStore } from '../src/repository/repository.js';
import { ACTOR, actorAt, createPublished, createValidated } from './helpers.js';

const T_OFFLINE = '2026-01-05T00:00:00.000Z';
const T_ARCHIVE = '2026-01-06T00:00:00.000Z';

/** 记录型桩：D4 未实现时用于验证端口调用编排，不做落库 */
class RecordingPort implements AgentAppBindingPort {
  readonly commands: InvalidateBindingsCommand[] = [];

  invalidateBindings(command: InvalidateBindingsCommand): InvalidateBindingsOutcome {
    this.commands.push(command);
    return {
      releaseCode: command.releaseCode,
      invalidatedBindingCount: 3,
      markedAppCodes: ['APP-01'],
    };
  }
}

/** 失败型桩：第 failOnCall 次调用抛错，用于验证整体回滚 */
class FailingPort implements AgentAppBindingPort {
  calls = 0;

  constructor(private readonly failOnCall: number) {}

  invalidateBindings(command: InvalidateBindingsCommand): InvalidateBindingsOutcome {
    this.calls += 1;
    if (this.calls === this.failOnCall) {
      throw new Error('B-06 跨域绑定失效失败');
    }
    return { releaseCode: command.releaseCode, invalidatedBindingCount: 0, markedAppCodes: [] };
  }
}

let store: MemoryOntologyStore;
let sink: InMemoryEventSink;
let port: RecordingPort;
let api: OntologyApi;

beforeEach(() => {
  store = createMemoryStore();
  sink = new InMemoryEventSink();
  port = new RecordingPort();
  api = new OntologyApi(store, sink, port);
});

describe('B-06 跨域端口契约与默认实现', () => {
  it('端口键为 agentAppBinding，供 D4 落地后按名注入', () => {
    expect(AGENT_APP_BINDING_PORT_KEY).toBe('agentAppBinding');
  });

  it('未注入端口时默认端口只发既有事件、返回零计数（Slice 1 行为不变）', () => {
    const defaultApi = new OntologyApi(store, sink);
    const { release } = createPublished(defaultApi);
    const result = defaultApi.transitionRelease(ACTOR, {
      releaseCode: release.releaseCode,
      action: '下线',
    });
    expect(result).toEqual({
      releaseCode: release.releaseCode,
      releaseStatus: '已停用',
      invalidatedEntryCount: 8,
    });
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]).toMatchObject({
      eventName: ONTOLOGY_RELEASE_INVALIDATED,
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-27',
      releaseCode: release.releaseCode,
      modelCode: release.modelCode,
      releaseStatus: '已停用',
    });
  });

  it('默认端口可绑定独立事件通道，不串到 API 默认通道', () => {
    const portSink = new InMemoryEventSink();
    const portApi = new OntologyApi(store, sink, new EventOnlyAgentAppBindingPort(portSink));
    const { release } = createPublished(portApi);
    portApi.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' });
    expect(portSink.events).toHaveLength(1);
    expect(sink.events).toEqual([]);
  });
});

describe('FUNC-27 → B-05 → B-06 端口调用编排', () => {
  it('下线时按 yaml 口径逐字段传入命令，且在事务内只调用一次', () => {
    const { release } = createPublished(api);
    api.transitionRelease(actorAt(T_OFFLINE), { releaseCode: release.releaseCode, action: '下线' });
    expect(port.commands).toHaveLength(1);
    expect(port.commands[0]).toEqual({
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-27',
      releaseCode: release.releaseCode,
      modelCode: release.modelCode,
      releaseStatus: '已停用',
      occurredAt: T_OFFLINE,
    });
  });

  it('归档迁移同样触发端口，releaseStatus 为已归档', () => {
    const { release } = createPublished(api);
    api.transitionRelease(actorAt(T_ARCHIVE), { releaseCode: release.releaseCode, action: '归档' });
    expect(port.commands).toHaveLength(1);
    expect(port.commands[0]?.triggeredBy).toBe('FUNC-27');
    expect(port.commands[0]?.releaseStatus).toBe('已归档');
    expect(port.commands[0]?.occurredAt).toBe(T_ARCHIVE);
  });

  it('端口返回的绑定计数不改变本体侧行为结果与语义条目状态', () => {
    const { release } = createPublished(api);
    const result = api.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' });
    expect(result.invalidatedEntryCount).toBe(8);
    expect(Object.keys(result).sort()).toEqual([
      'invalidatedEntryCount',
      'releaseCode',
      'releaseStatus',
    ]);
    expect(store.entries.list().every((entry) => entry.entryStatus === '失效')).toBe(true);
    expect(sink.events).toEqual([]);
  });

  it('B-06 失败时版本状态与语义条目整体回滚，且不残留事件', () => {
    const failingApi = new OntologyApi(store, sink, new FailingPort(1));
    const { release } = createPublished(failingApi);
    expect(() =>
      failingApi.transitionRelease(ACTOR, { releaseCode: release.releaseCode, action: '下线' }),
    ).toThrowError('B-06 跨域绑定失效失败');
    expect(store.releases.list()[0]?.releaseStatus).toBe('可用');
    expect(store.entries.list().every((entry) => entry.entryStatus === '有效')).toBe(true);
    expect(sink.events).toEqual([]);
  });
});

describe('FUNC-04 → B-04 → B-05 → B-06 逐版本调用', () => {
  it('已发布模型归档时每个受影响版本各调用一次端口，triggeredBy=B-04', () => {
    const model = createValidated(api);
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.1' });
    port.commands.length = 0;

    const result = api.archiveModel(actorAt(T_ARCHIVE), { modelCode: model.modelCode });
    expect(result.archivedReleaseCodes).toHaveLength(2);
    expect(port.commands).toHaveLength(2);
    expect(port.commands.map((command) => command.releaseCode).sort()).toEqual(
      [...result.archivedReleaseCodes].sort(),
    );
    expect(port.commands.every((command) => command.triggeredBy === 'B-04')).toBe(true);
    expect(port.commands.every((command) => command.releaseStatus === '已归档')).toBe(true);
    expect(port.commands.every((command) => command.modelCode === model.modelCode)).toBe(true);
    expect(port.commands.every((command) => command.occurredAt === T_ARCHIVE)).toBe(true);
  });

  it('草稿归档无版本受影响时不调用端口', () => {
    const draft = api.createModel(ACTOR, { modelName: '草稿', businessDomain: '供应链' });
    api.archiveModel(ACTOR, { modelCode: draft.modelCode });
    expect(port.commands).toEqual([]);
  });

  it('第二个版本的 B-06 失败时模型状态、版本状态与语义条目全部回滚', () => {
    const model = createValidated(api);
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.1' });
    const failingApi = new OntologyApi(store, sink, new FailingPort(2));
    expect(() => failingApi.archiveModel(ACTOR, { modelCode: model.modelCode })).toThrowError(
      'B-06 跨域绑定失效失败',
    );
    expect(store.models.list()[0]?.currentStatus).toBe('已发布');
    expect(store.releases.list().every((release) => release.releaseStatus === '可用')).toBe(true);
    expect(store.entries.list().every((entry) => entry.entryStatus === '有效')).toBe(true);
    expect(sink.events).toEqual([]);
  });
});