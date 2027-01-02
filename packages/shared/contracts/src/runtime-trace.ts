/**
 * SUPP-EVAL-02 运行时调用链证据契约（工单 10011 目标 3）。
 *
 * 口径：
 * - 每条工具调用留一条记录：工具名、行为台账编号、主体角色、权限判定、成败，
 *   以及能取到的本体版本/摘要、命中对象类型与规则与操作、知识库文档与分块、技能与版本；
 * - 取不到的字段进 unavailableFields 如实标注，绝不填默认值或伪造 ID；
 * - sink 可选：不传 trace 上下文时既有工具行为逐字不变（零回归）；
 * - 记录只读事实，不改业务返回值，也不吞异常（异常原样上抛）。
 *
 * appVersionId 属 D4（工单 10006）会话字段，当前仓库未实现，故恒为缺失并如实登记。
 */

import { findBehavior } from './behaviors.js';
import { ERROR_CODES, isDomainError } from './errors.js';

/** Cordis 服务键：Host 侧可选提供的调用链记录端口 */
export const RUNTIME_TRACE_PORT_KEY = 'runtimeTrace';

export const RUNTIME_TRACE_PERMISSION_DECISIONS = ['允许', '拒绝', '未校验'] as const;
export type RuntimeTracePermissionDecision = (typeof RUNTIME_TRACE_PERMISSION_DECISIONS)[number];

/** 一条调用链证据（未编号）；可选字段缺失即「运行时取不到」，不是「值为空」 */
export interface RuntimeTraceEntry {
  readonly toolName: string;
  readonly behaviorRef: string;
  readonly actorRoles: readonly string[];
  readonly permissionDecision: RuntimeTracePermissionDecision;
  readonly ok: boolean;
  readonly ontologyReleaseId?: string;
  readonly schemaDigest?: string;
  readonly artifactDigest?: string;
  readonly appVersionId?: string;
  readonly objectTypeKeys: readonly string[];
  readonly ruleIds: readonly string[];
  readonly actionKeys: readonly string[];
  readonly sourceDocId?: string;
  readonly sourceChunkId?: string;
  readonly skillId?: string;
  readonly skillVersionNo?: string;
  readonly degraded?: boolean;
  readonly degradeReason?: string;
  readonly refusalReason?: string;
  readonly refusalMessage?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  /** 本次调用未能取到的证据字段（按 RUNTIME_TRACE_EVIDENCE_FIELDS 顺序） */
  readonly unavailableFields: readonly string[];
}

export interface RuntimeTraceRecord extends RuntimeTraceEntry {
  /** 进程序号，从 1 开始，保证调用序列可比对 */
  readonly seq: number;
}

export interface RuntimeTraceSink {
  record(entry: RuntimeTraceEntry): void;
}

/** 适配层可选入参：只带 sink 与主体角色，不带业务依赖 */
export interface RuntimeTraceContext {
  readonly sink: RuntimeTraceSink;
  readonly actorRoles?: readonly string[];
}

/** 证据字段清单：缺失判定与「调用链追溯率」共用同一口径 */
export const RUNTIME_TRACE_EVIDENCE_FIELDS = [
  'ontologyReleaseId',
  'schemaDigest',
  'artifactDigest',
  'appVersionId',
  'sourceDocId',
  'sourceChunkId',
  'skillId',
  'skillVersionNo',
  'objectTypeKeys',
  'ruleIds',
  'actionKeys',
] as const;

export type RuntimeTraceEvidenceField = (typeof RUNTIME_TRACE_EVIDENCE_FIELDS)[number];

/** 内存记录器：评测与自测共用，records 按调用顺序只增不改 */
export function createRuntimeTraceRecorder(): {
  sink: RuntimeTraceSink;
  records: RuntimeTraceRecord[];
  clear(): void;
} {
  const records: RuntimeTraceRecord[] = [];
  return {
    sink: {
      record(entry: RuntimeTraceEntry): void {
        records.push({ ...entry, seq: records.length + 1 });
      },
    },
    records,
    clear(): void {
      records.length = 0;
    },
  };
}

/** 字段台账：字段 → 来源 → 口径（缺字段时的解释也以此为准） */
export const RUNTIME_TRACE_FIELD_LEDGER: readonly {
  field: string;
  sourceRef: string;
  caliber: string;
}[] = [
  {
    field: 'toolName',
    sourceRef: '工单 10011 目标 3；三域 api/tools.ts 工具台账',
    caliber: '实际执行的工具名，与 DSH ctx.tools 注册名逐字一致',
  },
  {
    field: 'behaviorRef',
    sourceRef: '工单 10011 目标 3；contracts/behaviors.ts 行为台账',
    caliber: '工具声明的行为编号；台账无此编号时权限判定记「未校验」',
  },
  {
    field: 'actorRoles',
    sourceRef: '工单 10011 目标 3/目标 4；contracts/permissions.ts ROLES',
    caliber: '调用主体角色标识原样记录，不做角色推断',
  },
  {
    field: 'permissionDecision',
    sourceRef: '工单 10011 目标 4；三域 api/permission-guard.ts',
    caliber: '系统行为（requiredPermissions 为空）记「未校验」；PERMISSION_DENIED 记「拒绝」；其余记「允许」',
  },
  {
    field: 'ok',
    sourceRef: '工单 10011 目标 3',
    caliber: '工具 handler 是否未抛异常；异常原样上抛，不改写',
  },
  {
    field: 'ontologyReleaseId',
    sourceRef: '工单 10011 目标 3；SUPP-D1-EVO-01 制品血缘',
    caliber: '取返回值/异常 details 中的 ontologyReleaseId 或 releaseCode，取不到即缺失',
  },
  {
    field: 'schemaDigest',
    sourceRef: '工单 10011 目标 3；abox-provenance.schemaDigestPayload',
    caliber: 'D2 抽取用实体/关系类型摘要，与 artifactDigest 作用域不同，不可互相替代',
  },
  {
    field: 'artifactDigest',
    sourceRef: '工单 10011 目标 3；SUPP-D1-EVO-01',
    caliber: 'O-R-R-A 运行时制品全要素摘要',
  },
  {
    field: 'appVersionId',
    sourceRef: '工单 10011 目标 3；D4 Agent 应用域（工单 10006）',
    caliber: 'D4 未实现，当前恒缺失并登记缺口，不以模型编码或发布编码冒充',
  },
  {
    field: 'objectTypeKeys',
    sourceRef: '工单 10011 目标 3；AboxProvenanceView.typeKey',
    caliber: '命中的对象/链接类型标识去重集合，按遍历顺序',
  },
  {
    field: 'ruleIds',
    sourceRef: '工单 10011 目标 3/目标 5；rules 与 DomainError.details.ruleRef',
    caliber: '命中的规则编号（R/INV/REF/EVO），失败分支从异常 details 取',
  },
  {
    field: 'actionKeys',
    sourceRef: '工单 10011 目标 3；O-R-R-A 操作类型',
    caliber: '命中的操作类型标识；未触发操作时为空并记缺失',
  },
  {
    field: 'sourceDocId',
    sourceRef: '工单 10011 目标 3；AboxProvenanceView.sourceDocId',
    caliber: '知识库来源文档编码（docCode/sourceDocCode）',
  },
  {
    field: 'sourceChunkId',
    sourceRef: '工单 10011 目标 3；AboxProvenanceView.sourceChunkId',
    caliber: '知识库来源分块编码（chunkCode/sourceChunkCode）',
  },
  {
    field: 'skillId',
    sourceRef: '工单 10011 目标 3；D3 技能目录',
    caliber: '技能编码（skillCode/skillId）',
  },
  {
    field: 'skillVersionNo',
    sourceRef: '工单 10011 目标 3；D3 技能版本',
    caliber: '技能版本号（versionNo/skillVersionNo）',
  },
  {
    field: 'degraded',
    sourceRef: '工单 10011 目标 3；D2 图存储降级',
    caliber: '返回值中的 degraded 原样记录；未出现该字段时不写 false',
  },
  {
    field: 'degradeReason',
    sourceRef: '工单 10011 目标 3；GRAPH_STORE_UNAVAILABLE_REASON 等既有文案',
    caliber: '降级原因中文原文，不改写',
  },
  {
    field: 'refusalReason',
    sourceRef: '工单 10011 目标 4；SUPP-EVAL-01',
    caliber: '返回值中 refusal.reason 原样记录',
  },
  {
    field: 'refusalMessage',
    sourceRef: '工单 10011 目标 4；SUPP-EVAL-01',
    caliber: '拒答中文文案原文，含宿主既有文案',
  },
  {
    field: 'errorCode',
    sourceRef: '工单 10011 目标 3；contracts/errors.ts',
    caliber: 'DomainError.code；非 DomainError 记 UNKNOWN_ERROR',
  },
  {
    field: 'errorMessage',
    sourceRef: '工单 10011 目标 3；contracts/errors.ts',
    caliber: '异常中文原文，逐字保留',
  },
  {
    field: 'unavailableFields',
    sourceRef: '工单 10011 目标 3；SUPP-EVAL-04',
    caliber: '按 RUNTIME_TRACE_EVIDENCE_FIELDS 顺序列出本次取不到的证据字段，不伪造补值',
  },
];

/** 标量证据字段 → 返回值/异常 details 中可接受的键名（按优先级） */
const SCALAR_SOURCES: readonly { field: RuntimeTraceEvidenceField; keys: readonly string[] }[] = [
  { field: 'ontologyReleaseId', keys: ['ontologyReleaseId', 'releaseCode'] },
  { field: 'schemaDigest', keys: ['schemaDigest'] },
  { field: 'artifactDigest', keys: ['artifactDigest'] },
  { field: 'appVersionId', keys: ['appVersionId'] },
  { field: 'sourceDocId', keys: ['sourceDocId', 'docCode', 'sourceDocCode'] },
  { field: 'sourceChunkId', keys: ['sourceChunkId', 'chunkCode', 'sourceChunkCode'] },
  { field: 'skillId', keys: ['skillId', 'skillCode'] },
  { field: 'skillVersionNo', keys: ['skillVersionNo', 'versionNo'] },
];

const LIST_SOURCES: readonly { field: RuntimeTraceEvidenceField; keys: readonly string[] }[] = [
  { field: 'objectTypeKeys', keys: ['objectTypeKey', 'typeKey'] },
  { field: 'ruleIds', keys: ['ruleId', 'ruleRef'] },
  { field: 'actionKeys', keys: ['actionKey', 'actionTypeKey'] },
];

const MAX_TRACE_DEPTH = 6;

interface TraceFacts {
  scalars: Map<string, string>;
  lists: Map<string, string[]>;
  degraded?: boolean;
  degradeReason?: string;
  refusalReason?: string;
  refusalMessage?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  if (value instanceof Uint8Array) return false;
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === Object.prototype || proto === null;
}

function collect(value: unknown, facts: TraceFacts, depth: number, seen: Set<object>): void {
  if (depth > MAX_TRACE_DEPTH) return;
  if (Array.isArray(value)) {
    if (seen.has(value)) return;
    seen.add(value);
    for (const item of value) collect(item, facts, depth + 1, seen);
    return;
  }
  if (!isPlainObject(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  for (const { field, keys } of SCALAR_SOURCES) {
    if (facts.scalars.has(field)) continue;
    for (const key of keys) {
      const raw = value[key];
      if (typeof raw === 'string' && raw.length > 0) {
        facts.scalars.set(field, raw);
        break;
      }
    }
  }
  for (const { field, keys } of LIST_SOURCES) {
    for (const key of keys) {
      const raw = value[key];
      if (typeof raw !== 'string' || raw.length === 0) continue;
      const bucket = facts.lists.get(field) ?? [];
      if (!bucket.includes(raw)) bucket.push(raw);
      facts.lists.set(field, bucket);
    }
  }
  if (facts.degraded === undefined && typeof value['degraded'] === 'boolean') {
    facts.degraded = value['degraded'];
  }
  if (facts.degradeReason === undefined && typeof value['degradeReason'] === 'string') {
    facts.degradeReason = value['degradeReason'];
  }
  const refusal = value['refusal'];
  if (isPlainObject(refusal)) {
    if (facts.refusalReason === undefined && typeof refusal['reason'] === 'string') {
      facts.refusalReason = refusal['reason'];
    }
    if (facts.refusalMessage === undefined && typeof refusal['message'] === 'string') {
      facts.refusalMessage = refusal['message'];
    }
  }
  for (const nested of Object.values(value)) collect(nested, facts, depth + 1, seen);
}

/** 权限判定：只看行为台账与异常码，不复制权限守卫逻辑 */
function permissionDecisionOf(
  behaviorRef: string,
  error: unknown,
): RuntimeTracePermissionDecision {
  if (isDomainError(error) && error.code === ERROR_CODES.PERMISSION_DENIED) return '拒绝';
  const behavior = findBehavior(behaviorRef);
  if (behavior === undefined || behavior.requiredPermissions.length === 0) return '未校验';
  return '允许';
}

export interface ToolTraceInput {
  readonly toolName: string;
  readonly behaviorRef: string;
  readonly actorRoles?: readonly string[];
  readonly result?: unknown;
  readonly error?: unknown;
}

/**
 * 由一次工具调用的入参/返回/异常构造证据条目。
 * 只读遍历，深度与环有界；不修改 result，不吞异常。
 */
export function toolTraceEntry(input: ToolTraceInput): RuntimeTraceEntry {
  const facts: TraceFacts = { scalars: new Map(), lists: new Map() };
  const seen = new Set<object>();
  if (input.error !== undefined) {
    if (isDomainError(input.error)) collect(input.error.details, facts, 0, seen);
  } else {
    collect(input.result, facts, 0, seen);
  }
  const ok = input.error === undefined;
  const objectTypeKeys = facts.lists.get('objectTypeKeys') ?? [];
  const ruleIds = facts.lists.get('ruleIds') ?? [];
  const actionKeys = facts.lists.get('actionKeys') ?? [];
  const evidenceValues: { [K in RuntimeTraceEvidenceField]?: unknown } = {
    ontologyReleaseId: facts.scalars.get('ontologyReleaseId'),
    schemaDigest: facts.scalars.get('schemaDigest'),
    artifactDigest: facts.scalars.get('artifactDigest'),
    appVersionId: facts.scalars.get('appVersionId'),
    sourceDocId: facts.scalars.get('sourceDocId'),
    sourceChunkId: facts.scalars.get('sourceChunkId'),
    skillId: facts.scalars.get('skillId'),
    skillVersionNo: facts.scalars.get('skillVersionNo'),
    objectTypeKeys,
    ruleIds,
    actionKeys,
  };
  const unavailableFields = RUNTIME_TRACE_EVIDENCE_FIELDS.filter((field) => {
    const value = evidenceValues[field];
    return Array.isArray(value) ? value.length === 0 : value === undefined;
  });
  return {
    toolName: input.toolName,
    behaviorRef: input.behaviorRef,
    actorRoles: input.actorRoles ?? [],
    permissionDecision: permissionDecisionOf(input.behaviorRef, input.error),
    ok,
    ontologyReleaseId: facts.scalars.get('ontologyReleaseId'),
    schemaDigest: facts.scalars.get('schemaDigest'),
    artifactDigest: facts.scalars.get('artifactDigest'),
    appVersionId: facts.scalars.get('appVersionId'),
    objectTypeKeys,
    ruleIds,
    actionKeys,
    sourceDocId: facts.scalars.get('sourceDocId'),
    sourceChunkId: facts.scalars.get('sourceChunkId'),
    skillId: facts.scalars.get('skillId'),
    skillVersionNo: facts.scalars.get('skillVersionNo'),
    degraded: facts.degraded,
    degradeReason: facts.degradeReason,
    refusalReason: facts.refusalReason,
    refusalMessage: facts.refusalMessage,
    errorCode: ok
      ? undefined
      : isDomainError(input.error)
        ? input.error.code
        : 'UNKNOWN_ERROR',
    errorMessage: ok
      ? undefined
      : input.error instanceof Error
        ? input.error.message
        : String(input.error),
    unavailableFields,
  };
}
