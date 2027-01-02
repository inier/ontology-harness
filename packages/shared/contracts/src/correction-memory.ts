/**
 * 纠错记忆（Slice 9 后续增强）契约：
 * - 记录问答纠错/拒答/反馈及其本体基线；
 * - 提供确定性检索与复用端口（CorrectionMemoryReusePort），供 D2 检索与拒答策略消费；
 * - 不引入 ML/向量随机性：按小写分词后的 token 命中数降序 + memoryId 升序稳定排序。
 */

/** 纠错记忆类型：纠错 / 拒答 / 反馈 */
export const CORRECTION_MEMORY_TYPES = ['纠错', '拒答', '反馈'] as const;
export type CorrectionMemoryType = (typeof CORRECTION_MEMORY_TYPES)[number];

/** 纠错记忆状态：待复核 / 生效 / 停用（逻辑删除另由 flag=1 表示） */
export const CORRECTION_MEMORY_STATUSES = ['待复核', '生效', '停用'] as const;
export type CorrectionMemoryStatus = (typeof CORRECTION_MEMORY_STATUSES)[number];

export const CORRECTION_MEMORY_DEFAULT_STATUS: CorrectionMemoryStatus = '生效';

/** 复用决策动作：采用纠错 / 触发拒答 / 无命中 */
export const CORRECTION_REUSE_ACTIONS = ['采用纠错', '触发拒答', '无命中'] as const;
export type CorrectionReuseAction = (typeof CORRECTION_REUSE_ACTIONS)[number];

export const CORRECTION_REUSE_SOURCE_REF = '工单 10012 Slice 9 后续增强 §4.2';

/** 纠错记忆视图（Host 与 Client 同构） */
export interface CorrectionMemoryView {
  readonly memoryId: string;
  readonly question: string;
  readonly wrongAnswer: string;
  readonly correction: string;
  readonly memoryType: CorrectionMemoryType;
  readonly memoryStatus: CorrectionMemoryStatus;
  readonly ontologyReleaseId?: string;
  readonly schemaDigest?: string;
  readonly sourceDocCode?: string;
  readonly sourceChunkCode?: string;
  readonly submitterId: string;
  readonly submitterRole: string;
  readonly reuseCount: number;
  readonly lastReusedAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** 检索命中条目 */
export interface CorrectionMemoryHit {
  readonly memory: CorrectionMemoryView;
  /** 确定性重叠分：命中 token 数（整数，降序排序键） */
  readonly score: number;
  readonly matchedTokens: readonly string[];
}

/** 复用决策：命中后给出动作与可引用答案片段 */
export interface CorrectionMemoryReuseDecision {
  readonly question: string;
  readonly action: CorrectionReuseAction;
  readonly hit?: CorrectionMemoryHit;
  readonly answerHint?: string;
  readonly reason: string;
  readonly sourceRef: string;
}

/**
 * 确定性分词：转小写、按空白与常见中英文标点切分、去重保序、去空串。
 * 不使用随机数、外部向量或语言模型。
 */
export function tokenizeCorrectionQuestion(question: string): string[] {
  const tokens = question
    .toLowerCase()
    .split(/[\s,，.。!！?？;；:：、"'“”‘’()（）\[\]【】{}<>《》/\\|]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  return [...new Set(tokens)];
}

/** 确定性重叠分：问题 token 与记忆问题 token 的交集大小 */
export function scoreCorrectionOverlap(
  questionTokens: readonly string[],
  memoryQuestionTokens: readonly string[],
): { score: number; matchedTokens: string[] } {
  const memorySet = new Set(memoryQuestionTokens);
  const matched = questionTokens.filter((token) => memorySet.has(token));
  return { score: matched.length, matchedTokens: matched };
}

/**
 * D2 检索/拒答策略消费的纠错复用端口（C-03：跨域只经共享契约端口）。
 * 实现必须确定性、可重放，不得在检索中修改记忆台账。
 */
export interface CorrectionMemoryReusePort {
  /** 返回 score > 0 的命中，按 score 降序、memoryId 升序 */
  retrieve(question: string, limit?: number): readonly CorrectionMemoryHit[];
  /** 计算复用决策：纠错/反馈命中 → 采用纠错；拒答命中 → 触发拒答；无命中 → 无命中 */
  evaluateReuse(question: string): CorrectionMemoryReuseDecision;
}
