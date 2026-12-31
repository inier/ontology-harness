/**
 * ABox 上下文溯源与 FUNC-11 上下文证据包（工单 task-brief L25/L26/L19/L41，本体方法论增补）。
 *
 * yaml/m1 OBJ-18/OBJ-19 未建模溯源字段，按工单架构约束 6「增补字段/口径以 contracts 与 README
 * 显式登记」在此登记：13 项溯源要素中，对象/链接类型标识、规范名称、来源文档、来源分块
 * 直接复用 yaml 既有字段（见 ABOX_PROVENANCE_FIELD_SOURCES），其余 10 项作为可选增补字段
 * 持久化在实例记录上。yaml 与 V9 文档只读不改。
 *
 * 口径裁决（返工方案 D-02）：
 * - confidence：本地确定性规则适配器恒为 1（规则命中即确定），不是 LLM 置信度；
 *   接入真实 LLM provider 时由 provider 提供，本契约只声明取值域 [0,1]。
 * - sourceCaliber：显式标注抽取口径来源，避免把规则抽取误读为模型推断。
 * - sourceVersion：yaml/OBJ-07 未建模文档版本号，取本次抽取所依据的文档索引时间
 *   （KnowledgeDocument.lastIndexTime，缺失时回退 updatedAt）作为来源版本标识；
 *   与 ontologyReleaseVersionNo（本体发布版本）是两个不同版本轴，不可混用。
 * - latest-wins：溯源随最近一次成功抽取整体刷新，与 B-09 来源合并口径一致。
 * - 旧数据（增补前落库的实例）缺失字段一律显式标记，不回填、不伪造。
 */

/** 溯源要素清单：逐条对应 task-brief L25「至少携带」列表 */
export const ABOX_PROVENANCE_ELEMENTS = [
  'ontologyReleaseId',
  'schemaDigest',
  'typeKey',
  'canonicalName',
  'sourceDocId',
  'sourceChunkId',
  'chunkOrdinal',
  'sourceCaliber',
  'sourceVersion',
  'extractedAt',
  'confidence',
  'extractionTaskId',
  'tracePath',
] as const;

export type AboxProvenanceElement = (typeof ABOX_PROVENANCE_ELEMENTS)[number];

/** 持久化在实例记录上的增补字段（全部可选：旧数据缺失时按缺失标记，不回填） */
export interface AboxProvenance {
  /** 抽取所用 D1 发布版本标识（ExtractionSchemaSnapshot.releaseCode） */
  ontologyReleaseId?: string;
  /** 发布版本号（与 sourceVersion 的文档版本轴区分） */
  ontologyReleaseVersionNo?: string;
  /** 编译 Schema 规范化摘要（sha256，见 schemaDigestOf） */
  schemaDigest?: string;
  /** 来源分块序号（DocumentChunk.chunkSeq，若适用） */
  chunkOrdinal?: number;
  /** 抽取口径说明 */
  sourceCaliber?: string;
  /** 来源文档版本 */
  sourceVersion?: string;
  /** 抽取完成时间（ISO8601） */
  extractedAt?: string;
  /** 置信度 [0,1]；确定性规则适配器恒为 1 */
  confidence?: number;
  /** 抽取任务标识（ExtractionTaskRecord.extractionTaskId） */
  extractionTaskId?: string;
  /** 溯源路径：KB → DOC → CHUNK → EXT → OBJ|LINK */
  tracePath?: string;
}

/** 13 项溯源要素的取数来源台账：yaml 既有字段 vs 本次增补字段 */
export const ABOX_PROVENANCE_FIELD_SOURCES: Readonly<
  Record<AboxProvenanceElement, { readonly field: string; readonly origin: 'yaml/m1' | '增补' }>
> = {
  ontologyReleaseId: { field: 'ontologyReleaseId', origin: '增补' },
  schemaDigest: { field: 'schemaDigest', origin: '增补' },
  typeKey: { field: 'objectTypeKey / linkTypeKey', origin: 'yaml/m1' },
  canonicalName: { field: 'canonicalName（链接取端点规范名称拼接）', origin: 'yaml/m1' },
  sourceDocId: { field: 'sourceDocCode', origin: 'yaml/m1' },
  sourceChunkId: { field: 'sourceChunkCode', origin: 'yaml/m1' },
  chunkOrdinal: { field: 'chunkOrdinal', origin: '增补' },
  sourceCaliber: { field: 'sourceCaliber', origin: '增补' },
  sourceVersion: { field: 'sourceVersion', origin: '增补' },
  extractedAt: { field: 'extractedAt', origin: '增补' },
  confidence: { field: 'confidence', origin: '增补' },
  extractionTaskId: { field: 'extractionTaskId', origin: '增补' },
  tracePath: { field: 'tracePath', origin: '增补' },
};

/** 本地确定性规则抽取适配器的口径说明（写入侧与证据包共用同一文案） */
export const ABOX_SOURCE_CALIBER_RULE = '确定性规则抽取（本地适配器）';

/** 确定性规则适配器的置信度：规则命中即确定，非 LLM 概率 */
export const ABOX_CONFIDENCE_DETERMINISTIC = 1;

/** 溯源完整性标记：缺失显式可见，不得伪造（task-brief L26/L41） */
export const PROVENANCE_COMPLETENESS = ['完整', '部分缺失', '缺失'] as const;
export type ProvenanceCompleteness = (typeof PROVENANCE_COMPLETENESS)[number];

/**
 * 溯源视图：13 项要素的展平形态（ontologyReleaseId 拆出发布版本号，故 14 个键）。
 * 检索证据包、Q-06 结果与 Client 展示共用同一形状，保证写入-检索-导出口径一致。
 */
export interface AboxProvenanceView {
  readonly ontologyReleaseId?: string;
  readonly ontologyReleaseVersionNo?: string;
  readonly schemaDigest?: string;
  readonly typeKey?: string;
  readonly canonicalName?: string;
  readonly sourceDocId?: string;
  readonly sourceChunkId?: string;
  readonly chunkOrdinal?: number;
  readonly sourceCaliber?: string;
  readonly sourceVersion?: string;
  readonly extractedAt?: string;
  readonly confidence?: number;
  readonly extractionTaskId?: string;
  readonly tracePath?: string;
}

/** 完整性判定遍历的键顺序（与 ABOX_PROVENANCE_ELEMENTS 同序，发布版本号紧随 releaseId） */
export const ABOX_PROVENANCE_VIEW_FIELDS: readonly (keyof AboxProvenanceView)[] = [
  'ontologyReleaseId',
  'ontologyReleaseVersionNo',
  'schemaDigest',
  'typeKey',
  'canonicalName',
  'sourceDocId',
  'sourceChunkId',
  'chunkOrdinal',
  'sourceCaliber',
  'sourceVersion',
  'extractedAt',
  'confidence',
  'extractionTaskId',
  'tracePath',
];

export interface ProvenanceAssessment {
  readonly completeness: ProvenanceCompleteness;
  /** 缺失字段名（按 ABOX_PROVENANCE_VIEW_FIELDS 顺序），完整时为空数组 */
  readonly missingProvenanceFields: readonly string[];
}

function isPresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

/** 逐项判定溯源完整性：全有=完整、全缺=缺失、其余=部分缺失 */
export function assessProvenance(view: AboxProvenanceView): ProvenanceAssessment {
  const missing = ABOX_PROVENANCE_VIEW_FIELDS.filter((field) => !isPresent(view[field]));
  if (missing.length === 0) return { completeness: '完整', missingProvenanceFields: [] };
  if (missing.length === ABOX_PROVENANCE_VIEW_FIELDS.length) {
    return { completeness: '缺失', missingProvenanceFields: missing };
  }
  return { completeness: '部分缺失', missingProvenanceFields: missing };
}

/** 单条 ABox 实例的上下文证据（对象实例或链接实例） */
export interface AboxContextEvidence {
  readonly evidenceKind: '对象实例' | '链接实例';
  readonly instanceCode: string;
  readonly kbCode: string;
  readonly provenance: AboxProvenanceView;
  readonly completeness: ProvenanceCompleteness;
  readonly missingProvenanceFields: readonly string[];
}

/** 命中项的上下文证据包：对象/链接溯源 + 包级完整性标记 */
export interface ContextEvidencePack {
  readonly objects: readonly AboxContextEvidence[];
  readonly links: readonly AboxContextEvidence[];
  /** 包内全部证据的合并完整性；无证据时为「缺失」 */
  readonly completeness: ProvenanceCompleteness;
  readonly missingProvenanceFields: readonly string[];
  /** 无任何 ABox 证据（未启用本体/未抽取/命中分块无实例） */
  readonly evidenceAvailable: boolean;
  /** 无证据或部分缺失的原因说明，供 S09 直接展示 */
  readonly missingReason?: string;
}

/** 无 ABox 证据时的原因文案（不伪造溯源，只说明为何没有） */
export const CONTEXT_EVIDENCE_UNAVAILABLE_REASON = '该命中分块暂无本体实例证据';

/** 合并包内证据的完整性：任一缺失即部分缺失，全缺失即缺失 */
export function summarizeEvidencePack(
  objects: readonly AboxContextEvidence[],
  links: readonly AboxContextEvidence[],
): ContextEvidencePack {
  const all = [...objects, ...links];
  if (all.length === 0) {
    return {
      objects,
      links,
      completeness: '缺失',
      missingProvenanceFields: ABOX_PROVENANCE_VIEW_FIELDS,
      evidenceAvailable: false,
      missingReason: CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
    };
  }
  const missing = new Set<string>();
  for (const evidence of all) {
    for (const field of evidence.missingProvenanceFields) missing.add(field);
  }
  const missingProvenanceFields = ABOX_PROVENANCE_VIEW_FIELDS.filter((field) => missing.has(field));
  const completeness: ProvenanceCompleteness =
    missingProvenanceFields.length === 0
      ? '完整'
      : missingProvenanceFields.length === ABOX_PROVENANCE_VIEW_FIELDS.length
        ? '缺失'
        : '部分缺失';
  return {
    objects,
    links,
    completeness,
    missingProvenanceFields,
    evidenceAvailable: true,
    missingReason:
      missingProvenanceFields.length === 0
        ? undefined
        : `溯源字段缺失：${missingProvenanceFields.join('、')}`,
  };
}

/** tracePath 分隔符与节点前缀（写入侧与展示侧共用，保证路径可比对） */
export const ABOX_TRACE_PATH_SEPARATOR = ' → ';

export function buildTracePath(nodes: readonly string[]): string {
  return nodes.join(ABOX_TRACE_PATH_SEPARATOR);
}

/**
 * 编译 Schema 摘要的规范化输入：只取参与抽取的元素类型与关系类型，按键升序、
 * 字段固定顺序序列化，保证同一冻结快照在不同进程/不同插入顺序下 digest 一致。
 */
export function schemaDigestPayload(snapshot: {
  readonly modelCode: string;
  readonly releaseCode: string;
  readonly releaseVersionNo: string;
  readonly entityTypes: readonly {
    readonly objectKey: string;
    readonly enabledStatus: string;
    readonly definitionContent: string;
    readonly properties: readonly { readonly propertyKey: string; readonly enabledStatus: string; readonly definitionContent: string }[];
    readonly implementedInterfaces: readonly string[];
  }[];
  readonly relationTypes: readonly {
    readonly linkKey: string;
    readonly sourceObjectKey: string;
    readonly targetObjectKey: string;
    readonly enabledStatus: string;
    readonly definitionContent: string;
  }[];
}): string {
  const entities = [...snapshot.entityTypes]
    .sort((left, right) => left.objectKey.localeCompare(right.objectKey))
    .map((entity) => ({
      objectKey: entity.objectKey,
      enabledStatus: entity.enabledStatus,
      definitionContent: entity.definitionContent,
      implementedInterfaces: [...entity.implementedInterfaces].sort(),
      properties: [...entity.properties]
        .sort((left, right) => left.propertyKey.localeCompare(right.propertyKey))
        .map((property) => ({
          propertyKey: property.propertyKey,
          enabledStatus: property.enabledStatus,
          definitionContent: property.definitionContent,
        })),
    }));
  const relations = [...snapshot.relationTypes]
    .sort((left, right) => left.linkKey.localeCompare(right.linkKey))
    .map((relation) => ({
      linkKey: relation.linkKey,
      sourceObjectKey: relation.sourceObjectKey,
      targetObjectKey: relation.targetObjectKey,
      enabledStatus: relation.enabledStatus,
      definitionContent: relation.definitionContent,
    }));
  return JSON.stringify({
    modelCode: snapshot.modelCode,
    releaseCode: snapshot.releaseCode,
    releaseVersionNo: snapshot.releaseVersionNo,
    entityTypes: entities,
    relationTypes: relations,
  });
}

/** REP-06 溯源增补列来源标识（与既有 REP06_SUPPLEMENT_* 范式一致） */
export const REP06_SUPPLEMENT_PROVENANCE_SOURCE_REF = '需求规格说明书-V9 §5.2.6 + 工单上下文溯源增补';

/**
 * REP-06 溯源增补列：追加在 yaml 既有 11 基准列之后，基准列名/列序/标签不改。
 * 对象主表与链接明细表共用同一组增补列，保证 XLSX 双工作表口径一致。
 */
export const REP06_SUPPLEMENT_PROVENANCE_COLUMNS = [
  'ontologyReleaseId',
  'ontologyReleaseVersionNo',
  'schemaDigest',
  'sourceCaliber',
  'sourceVersion',
  'extractedAt',
  'confidence',
  'extractionTaskId',
  'tracePath',
  'provenanceCompleteness',
  'missingProvenanceFields',
] as const;

export type Rep06ProvenanceColumn = (typeof REP06_SUPPLEMENT_PROVENANCE_COLUMNS)[number];

export const REP06_PROVENANCE_COLUMN_LABELS: Readonly<Record<Rep06ProvenanceColumn, string>> = {
  ontologyReleaseId: '本体发布版本标识',
  ontologyReleaseVersionNo: '本体发布版本号',
  schemaDigest: 'Schema 摘要',
  sourceCaliber: '抽取口径',
  sourceVersion: '来源文档版本',
  extractedAt: '抽取时间',
  confidence: '置信度',
  extractionTaskId: '抽取任务标识',
  tracePath: '溯源路径',
  provenanceCompleteness: '溯源完整性',
  missingProvenanceFields: '缺失溯源字段',
};

/** 增补列取值：溯源字段缺失时为空值，完整性列显式标记（不伪造） */
export type Rep06ProvenanceCells = {
  ontologyReleaseId: string | null;
  ontologyReleaseVersionNo: string | null;
  schemaDigest: string | null;
  sourceCaliber: string | null;
  sourceVersion: string | null;
  extractedAt: string | null;
  confidence: number | null;
  extractionTaskId: string | null;
  tracePath: string | null;
  provenanceCompleteness: ProvenanceCompleteness;
  missingProvenanceFields: string | null;
};

/** 缺失字段列表在导出单元格中的分隔符（与链接摘要分隔符一致，便于阅读） */
export const REP06_MISSING_FIELDS_SEPARATOR = '、';
