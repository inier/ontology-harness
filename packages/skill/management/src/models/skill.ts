import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type InvocationPolicy,
  type SkillStatus,
} from '@ontology-harness/contracts';

/** AGG-SKILL 聚合根 技能（yaml/m1 AGG-SKILL） */
export interface SkillRecord extends BaseRecord {
  skillCode: string;
  skillKey: string;
  displayName: string;
  skillDescription: string;
  sourceCode: string;
  currentVersionNo: string;
  invocationPolicy: InvocationPolicy;
  skillStatus: SkillStatus;
  enabledAt?: string;
  instructionPath?: string;
}

/**
 * 技能状态机（yaml/m1 lifecycle + m2 FUNC-13/15/16/30 前置条件）：
 * 已登记 → 已启用（FUNC-15）或 已下架（FUNC-16）；
 * 已启用 → 已停用（FUNC-15）或 已下架；已停用 → 已启用 或 已下架；
 * 已下架 → 只能逻辑删除（FUNC-30），不再发生状态迁移。
 */
export const SKILL_TRANSITIONS: Readonly<Record<SkillStatus, readonly SkillStatus[]>> = {
  已登记: ['已启用', '已下架'],
  已启用: ['已停用', '已下架'],
  已停用: ['已启用', '已下架'],
  已下架: [],
};

export function assertSkillTransition(from: SkillStatus, to: SkillStatus, behaviorRef: string): void {
  if (from === to || SKILL_TRANSITIONS[from].includes(to)) return;
  throw new DomainError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `技能不允许从「${from}」迁移到「${to}」`,
    { behaviorRef, from, to },
  );
}

/** FUNC-13 追加版本的前置：技能状态≠已下架 */
export const SKILL_VERSION_ACCEPTING_STATUSES: readonly SkillStatus[] = ['已登记', '已启用', '已停用'];

/** FUNC-14 配置调用策略的前置：技能状态≠已下架 */
export const SKILL_POLICY_EDITABLE_STATUSES: readonly SkillStatus[] = SKILL_VERSION_ACCEPTING_STATUSES;

/**
 * 可被 DSH 发现的技能状态：仅「已启用」。
 * 口径依据需求 §2.2.3 PROC-03 结束状态「技能启用并可按策略被加载调用」，
 * 已登记/已停用/已下架都不进入 ctx.skills 目录（yaml 未直接建模发现口径，README 显式登记）。
 */
export const SKILL_DISCOVERABLE_STATUSES: readonly SkillStatus[] = ['已启用'];