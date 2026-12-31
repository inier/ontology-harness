import {
  EventOnlySkillBindingPort,
  InMemorySkillEventSink,
  type InvalidateSkillBindingsCommand,
  type InvalidateSkillBindingsOutcome,
  type SkillBindingPort,
  type SkillBindingQueryPort,
  type SkillBindingView,
  type SkillSourceView,
  type SkillView,
} from '@ontology-harness/contracts';
import { SkillApi, type SkillApiDependencies } from '../src/api/skill-api.js';
import type { ActorContext } from '../src/dtos/index.js';
import { createSkillCatalogSignal, type SkillCatalogSignal } from '../src/integrations/skill-catalog.js';
import { createMemorySkillStore, type MemorySkillStore } from '../src/repository/repository.js';

export const ACTOR: ActorContext = {
  actorId: 'skill-admin',
  roles: ['ROLE-03'],
  now: '2026-12-31T10:00:00.000Z',
};
export const APP_ADMIN: ActorContext = {
  actorId: 'app-admin',
  roles: ['ROLE-04'],
  now: '2026-12-31T10:05:00.000Z',
};
export const ASSEMBLER: ActorContext = { actorId: 'assembler', roles: ['ROLE-AUTO-03'] };
export const NO_ROLE: ActorContext = { actorId: 'guest', roles: [] };

export const SKILL_BODY = '# 报表助手\n\n按用户口径生成周报。';

export interface Harness {
  store: MemorySkillStore;
  api: SkillApi;
  events: InMemorySkillEventSink;
  catalog: SkillCatalogSignal;
}

export function createHarness(overrides: Partial<SkillApiDependencies> = {}): Harness {
  const store = createMemorySkillStore();
  const events = new InMemorySkillEventSink();
  const catalog = createSkillCatalogSignal();
  const api = new SkillApi(store, {
    bindingPort: new EventOnlySkillBindingPort(events),
    events,
    catalogSignal: catalog,
    ...overrides,
  });
  return { store, api, events, catalog };
}

export function createSource(harness: Harness, sourceName = '项目技能目录'): SkillSourceView {
  return harness.api.saveSkillSource(ACTOR, {
    sourceName,
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
  });
}

export function createSkill(
  harness: Harness,
  sourceCode: string,
  skillKey = 'report-helper',
  overrides: { displayName?: string; versionNo?: string; instructionContent?: string } = {},
): SkillView {
  return harness.api.importSkill(ACTOR, {
    sourceCode,
    skillKey,
    displayName: overrides.displayName ?? '报表助手',
    skillDescription: '按口径生成周报的技能',
    versionNo: overrides.versionNo ?? '1.0.0',
    instructionContent: overrides.instructionContent ?? SKILL_BODY,
  }).skill;
}

export function createEnabledSkill(harness: Harness, skillKey = 'report-helper'): SkillView {
  const source = createSource(harness);
  const skill = createSkill(harness, source.sourceCode, skillKey);
  harness.api.toggleSkill(ACTOR, { skillCode: skill.skillCode, action: '启用' });
  return harness.api.getSkillDetail(ACTOR, { skillCode: skill.skillCode });
}

/** D4 应用能力绑定只读端口 Stub（R-02 命中判定在规则侧） */
export class StubSkillBindingQueryPort implements SkillBindingQueryPort {
  constructor(private bindings: readonly SkillBindingView[] = []) {}

  listSkillBindings(skillCode: string): readonly SkillBindingView[] {
    return this.bindings.filter((binding) => binding.bindingTargetKey === skillCode);
  }

  listAllSkillBindings(): readonly SkillBindingView[] {
    return this.bindings;
  }

  setBindings(bindings: readonly SkillBindingView[]): void {
    this.bindings = bindings;
  }
}

export function binding(skillCode: string, overrides: Partial<SkillBindingView> = {}): SkillBindingView {
  return {
    bindingType: '技能',
    bindingTargetKey: skillCode,
    bindingStatus: '有效',
    appCode: 'APP-1',
    appName: '周报应用',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

/** B-06 写侧端口 Stub：可返回联动计数，也可抛错验证同事务回滚 */
export class StubSkillBindingPort implements SkillBindingPort {
  readonly commands: InvalidateSkillBindingsCommand[] = [];
  failWith: Error | undefined;

  constructor(
    private readonly outcome: { invalidatedBindingCount: number; markedAppCodes: readonly string[] } = {
      invalidatedBindingCount: 2,
      markedAppCodes: ['APP-1', 'APP-2'],
    },
  ) {}

  invalidateSkillBindings(command: InvalidateSkillBindingsCommand): InvalidateSkillBindingsOutcome {
    this.commands.push(command);
    if (this.failWith !== undefined) throw this.failWith;
    return { skillCode: command.skillCode, ...this.outcome };
  }
}