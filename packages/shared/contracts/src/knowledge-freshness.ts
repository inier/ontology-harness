/**
 * 知识保鲜（Slice 9 后续增强）增补字段与判定口径。
 *
 * yaml 既有模型未建模保鲜字段，本模块为纯增量补充：所有字段可选，旧数据缺失即按「未标注」处理，
 * 不回填、不伪造（工单 10012 技术方案 §4.1）。
 */

/** 保鲜状态：新鲜 / 待刷新 / 已过期 */
export const FRESHNESS_STATUSES = ['新鲜', '待刷新', '已过期'] as const;
export type FreshnessStatus = (typeof FRESHNESS_STATUSES)[number];

/** 旧数据缺失保鲜字段时的显示口径（独立值，不并入三种状态） */
export const FRESHNESS_UNLABELED = '未标注' as const;
export type FreshnessDisplayStatus = FreshnessStatus | typeof FRESHNESS_UNLABELED;

/** 刷新触发类型 */
export const FRESHNESS_TRIGGER_TYPES = ['到期', '本体变更', '人工'] as const;
export type FreshnessTriggerType = (typeof FRESHNESS_TRIGGER_TYPES)[number];

/** 刷新任务执行范围：重新解析（FUNC-08） / 重新抽取（B-09） */
export const FRESHNESS_REFRESH_SCOPES = ['重新解析', '重新抽取'] as const;
export type FreshnessRefreshScope = (typeof FRESHNESS_REFRESH_SCOPES)[number];

/** 默认保鲜 TTL（天） */
export const DEFAULT_FRESHNESS_TTL_DAYS = 90;

/** 保鲜字段缺失时的口径说明（metrics / 视图共用，不得改写为已保鲜） */
export const FRESHNESS_MISSING_CALIBER =
  '旧数据缺失保鲜字段，按「未标注」单列，不计入 staleRatio 分母，不回填、不伪造';

/** 校验时间口径：优先 lastVerifiedAt，缺失时回退 lastIndexTime / updatedAt 并显式标注 */
export const FRESHNESS_VERIFIED_AT_CALIBER = {
  verified: 'lastVerifiedAt',
  fallbackIndexed: 'lastIndexTime',
  fallbackRecord: 'updatedAt',
} as const;

/** 记录型保鲜元数据：嵌入 KnowledgeDocument / DocumentChunk / OntologyObjectInstance / OntologyLinkInstance */
export interface KnowledgeFreshness {
  /** 最近一次保鲜校验/刷新成功时间（ISO） */
  lastVerifiedAt?: string;
  /** 保鲜状态；缺失视为「未标注」 */
  freshnessStatus?: FreshnessStatus;
  /** 失鲜原因（到期 / 本体发布变化 / 人工标记等） */
  staleReason?: string;
  /** 保鲜有效期（天），缺省 DEFAULT_FRESHNESS_TTL_DAYS */
  freshnessTtlDays?: number;
  /** 最近一次刷新任务标识 */
  refreshTaskId?: string;
  /** 保鲜基线：本体发布版本编码 */
  ontologyReleaseId?: string;
  /** 保鲜基线：Schema 摘要（SHA-256 hex） */
  schemaDigest?: string;
}

export interface FreshnessEvaluation {
  readonly status: FreshnessDisplayStatus;
  readonly effectiveVerifiedAt?: string;
  readonly verifiedAtCaliber: 'lastVerifiedAt' | 'lastIndexTime' | 'updatedAt' | '无';
  readonly ttlDays: number;
  readonly expired: boolean;
  readonly missingData: boolean;
}

export function resolveFreshnessTtlDays(freshness?: KnowledgeFreshness): number {
  const ttl = freshness?.freshnessTtlDays;
  return typeof ttl === 'number' && Number.isInteger(ttl) && ttl > 0
    ? ttl
    : DEFAULT_FRESHNESS_TTL_DAYS;
}

export function freshnessDisplayStatus(freshness?: KnowledgeFreshness): FreshnessDisplayStatus {
  if (freshness === undefined || freshness.freshnessStatus === undefined) {
    return FRESHNESS_UNLABELED;
  }
  return freshness.freshnessStatus;
}

function parseTime(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 判定单条记录的保鲜状态：
 * - 显式「已过期」保持已过期；
 * - 有校验基线时间时按 TTL 判定是否到期（now >= verifiedAt + ttlDays）；
 * - 无任何字段的旧数据返回「未标注」，不视为新鲜也不计入失鲜分母。
 */
export function evaluateFreshness(
  freshness: KnowledgeFreshness | undefined,
  fallback: { lastIndexTime?: string; updatedAt?: string },
  now: string,
): FreshnessEvaluation {
  const ttlDays = resolveFreshnessTtlDays(freshness);
  const explicit = freshness?.freshnessStatus;
  if (freshness === undefined || explicit === undefined) {
    return {
      status: FRESHNESS_UNLABELED,
      effectiveVerifiedAt: undefined,
      verifiedAtCaliber: '无',
      ttlDays,
      expired: false,
      missingData: true,
    };
  }
  let effectiveVerifiedAt: string | undefined;
  let verifiedAtCaliber: FreshnessEvaluation['verifiedAtCaliber'] = '无';
  if (freshness.lastVerifiedAt !== undefined) {
    effectiveVerifiedAt = freshness.lastVerifiedAt;
    verifiedAtCaliber = 'lastVerifiedAt';
  } else if (fallback.lastIndexTime !== undefined) {
    effectiveVerifiedAt = fallback.lastIndexTime;
    verifiedAtCaliber = 'lastIndexTime';
  } else if (fallback.updatedAt !== undefined) {
    effectiveVerifiedAt = fallback.updatedAt;
    verifiedAtCaliber = 'updatedAt';
  }
  const verifiedMs = parseTime(effectiveVerifiedAt);
  const nowMs = parseTime(now);
  const expiredByTtl =
    verifiedMs !== undefined && nowMs !== undefined && nowMs >= verifiedMs + ttlDays * 86_400_000;
  if (explicit === '已过期' || explicit === '待刷新') {
    return {
      status: explicit,
      effectiveVerifiedAt,
      verifiedAtCaliber,
      ttlDays,
      expired: explicit === '已过期' || expiredByTtl,
      missingData: false,
    };
  }
  return {
    status: expiredByTtl ? '已过期' : '新鲜',
    effectiveVerifiedAt,
    verifiedAtCaliber,
    ttlDays,
    expired: expiredByTtl,
    missingData: false,
  };
}

/** 构造一次成功校验后的保鲜元数据（清理失鲜原因与刷新任务号） */
export function freshMetadata(input: {
  now: string;
  ttlDays?: number;
  ontologyReleaseId?: string;
  schemaDigest?: string;
}): KnowledgeFreshness {
  return {
    lastVerifiedAt: input.now,
    freshnessStatus: '新鲜',
    freshnessTtlDays: input.ttlDays ?? DEFAULT_FRESHNESS_TTL_DAYS,
    ...(input.ontologyReleaseId === undefined ? {} : { ontologyReleaseId: input.ontologyReleaseId }),
    ...(input.schemaDigest === undefined ? {} : { schemaDigest: input.schemaDigest }),
  };
}
