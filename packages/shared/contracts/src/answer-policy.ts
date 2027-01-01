/**
 * SUPP-EVAL-01 可配置拒答策略与中文拒答原因（工单 10011 目标 4）。
 *
 * 口径：「宁可不答，绝不错答」。本文件只做判定，不改任何既有状态与返回值：
 * - 拒答原因是有限枚举，每个原因配一条逐字中文文案，报告与界面直接展示，不做二次翻译；
 * - 策略可配置（是否要求本体溯源、最低完整性、是否接受图存储降级、启用哪些拒答原因）；
 * - 判定优先级固定：能力未装配 > 越权 > 无可用发布版本 > 绑定失效 > 无依据 > 拒绝降级 > 溯源不完整；
 * - 被配置关闭的原因不参与判定，即该场景按可答处理（配置生效的可测试证据）。
 *
 * 既有 Host 抛出的中文原文（权限守卫、R-01/R-02、制品不可用等）通过 hostMessage 原样透传，
 * 本文件不改写既有文案，只在没有宿主文案时补默认文案。
 */

import type { ContextEvidencePack, ProvenanceCompleteness } from './abox-provenance.js';

/** 拒答原因枚举（报告与证据字段 refusalReason 取值域） */
export const REFUSAL_REASONS = [
  'NO_EVIDENCE',
  'EVIDENCE_INCOMPLETE',
  'BINDING_INVALID',
  'PERMISSION_DENIED',
  'RELEASE_UNAVAILABLE',
  'CAPABILITY_UNAVAILABLE',
] as const;

export type RefusalReason = (typeof REFUSAL_REASONS)[number];

export const REFUSAL_NO_EVIDENCE_MESSAGE = '知识库中没有可支撑该问题的依据，已拒答，不编造答案';
export const REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE =
  '命中依据的本体溯源信息不完整，已拒答，不给出可能错答的结论';
export const REFUSAL_BINDING_INVALID_MESSAGE =
  '知识库或技能的应用绑定已失效，已拒答，请先解除绑定或重新发布应用';
export const REFUSAL_PERMISSION_DENIED_MESSAGE = '当前调用主体没有执行该动作的权限，已拒绝执行';
export const REFUSAL_RELEASE_UNAVAILABLE_MESSAGE =
  '本体模型没有可用的发布版本，已拒答，请先发布可用版本';
export const REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE =
  '该能力在当前运行时未装配，已拒答，不以替代实现冒充能力';

/** 原因 → 默认中文文案（逐字口径，评测与界面共用） */
export const REFUSAL_MESSAGES: Readonly<Record<RefusalReason, string>> = {
  NO_EVIDENCE: REFUSAL_NO_EVIDENCE_MESSAGE,
  EVIDENCE_INCOMPLETE: REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE,
  BINDING_INVALID: REFUSAL_BINDING_INVALID_MESSAGE,
  PERMISSION_DENIED: REFUSAL_PERMISSION_DENIED_MESSAGE,
  RELEASE_UNAVAILABLE: REFUSAL_RELEASE_UNAVAILABLE_MESSAGE,
  CAPABILITY_UNAVAILABLE: REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE,
};

/** 拒答策略：全部字段必填，避免「未配置」与「配置为 false」混淆 */
export interface AnswerPolicyConfig {
  /** 是否要求命中依据带本体实例溯源证据 */
  readonly requireProvenance: boolean;
  /** 允许的最低溯源完整性；低于该档位即拒答 */
  readonly minCompleteness: ProvenanceCompleteness;
  /** 是否接受图存储不可用时的普通 RAG 降级（默认接受，与既有降级语义一致） */
  readonly allowDegradedGraph: boolean;
  /** 启用的拒答原因；未列入的原因不参与判定 */
  readonly refusalReasons: readonly RefusalReason[];
}

/** 默认策略：要求完整溯源，接受既有图降级，六类原因全部启用 */
export const DEFAULT_ANSWER_POLICY: AnswerPolicyConfig = {
  requireProvenance: true,
  minCompleteness: '完整',
  allowDegradedGraph: true,
  refusalReasons: REFUSAL_REASONS,
};

/** 可答性判定输入：只读事实，由调用方从既有视图/异常中取出，不在此处查库 */
export interface AnswerabilityInput {
  readonly hitCount: number;
  readonly evidence?: ContextEvidencePack;
  readonly degraded?: boolean;
  readonly degradeReason?: string;
  readonly permissionDenied?: boolean;
  readonly bindingInvalid?: boolean;
  readonly releaseAvailable?: boolean;
  readonly capabilityAvailable?: boolean;
  /** 宿主既有中文原文（权限守卫/规则文案等），存在时原样透传 */
  readonly hostMessage?: string;
}

export interface AnswerRefusal {
  readonly reason: RefusalReason;
  readonly message: string;
}

export interface AnswerabilityDecision {
  readonly answerable: boolean;
  readonly refusal?: AnswerRefusal;
  /** 命中依据原样回传，便于调用方把证据与判定一起落证据包 */
  readonly evidence?: ContextEvidencePack;
}

const COMPLETENESS_RANK: Readonly<Record<ProvenanceCompleteness, number>> = {
  缺失: 0,
  部分缺失: 1,
  完整: 2,
};

export const REFUSAL_MISSING_FIELDS_PREFIX = '；缺失字段：';
export const REFUSAL_DEGRADE_REASON_PREFIX = '；';
export const REFUSAL_MISSING_FIELDS_UNKNOWN = '未提供缺失字段明细';

function refusalOf(
  reason: RefusalReason,
  input: AnswerabilityInput,
  suffix = '',
): AnswerabilityDecision {
  return {
    answerable: false,
    refusal: { reason, message: `${input.hostMessage ?? REFUSAL_MESSAGES[reason]}${suffix}` },
    ...(input.evidence === undefined ? {} : { evidence: input.evidence }),
  };
}

/**
 * 判定是否可答。纯函数：同输入同输出，不抛异常、不写状态。
 * 被配置关闭的原因直接跳过，继续判定后续原因；全部通过则可答。
 */
export function evaluateAnswerability(
  input: AnswerabilityInput,
  config: AnswerPolicyConfig = DEFAULT_ANSWER_POLICY,
): AnswerabilityDecision {
  const enabled = (reason: RefusalReason): boolean => config.refusalReasons.includes(reason);
  const evidence = input.evidence === undefined ? {} : { evidence: input.evidence };

  if (input.capabilityAvailable === false && enabled('CAPABILITY_UNAVAILABLE')) {
    return refusalOf('CAPABILITY_UNAVAILABLE', input);
  }
  if (input.permissionDenied === true && enabled('PERMISSION_DENIED')) {
    return refusalOf('PERMISSION_DENIED', input);
  }
  if (input.releaseAvailable === false && enabled('RELEASE_UNAVAILABLE')) {
    return refusalOf('RELEASE_UNAVAILABLE', input);
  }
  if (input.bindingInvalid === true && enabled('BINDING_INVALID')) {
    return refusalOf('BINDING_INVALID', input);
  }
  if (input.hitCount <= 0 && enabled('NO_EVIDENCE')) {
    return refusalOf('NO_EVIDENCE', input);
  }
  if (input.degraded === true && !config.allowDegradedGraph && enabled('CAPABILITY_UNAVAILABLE')) {
    const suffix =
      input.degradeReason === undefined || input.degradeReason.length === 0
        ? ''
        : `${REFUSAL_DEGRADE_REASON_PREFIX}${input.degradeReason}`;
    return refusalOf('CAPABILITY_UNAVAILABLE', input, suffix);
  }
  if (config.requireProvenance && input.evidence !== undefined && enabled('EVIDENCE_INCOMPLETE')) {
    const pack = input.evidence;
    if (!pack.evidenceAvailable) {
      const suffix =
        pack.missingReason === undefined || pack.missingReason.length === 0
          ? `${REFUSAL_MISSING_FIELDS_PREFIX}${REFUSAL_MISSING_FIELDS_UNKNOWN}`
          : `${REFUSAL_MISSING_FIELDS_PREFIX}${pack.missingReason}`;
      return refusalOf('EVIDENCE_INCOMPLETE', input, suffix);
    }
    if (COMPLETENESS_RANK[pack.completeness] < COMPLETENESS_RANK[config.minCompleteness]) {
      const suffix = `${REFUSAL_MISSING_FIELDS_PREFIX}${
        pack.missingProvenanceFields.length === 0
          ? REFUSAL_MISSING_FIELDS_UNKNOWN
          : pack.missingProvenanceFields.join('、')
      }`;
      return refusalOf('EVIDENCE_INCOMPLETE', input, suffix);
    }
  }
  return { answerable: true, ...evidence };
}
