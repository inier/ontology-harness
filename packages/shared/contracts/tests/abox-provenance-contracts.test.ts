import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_PROVENANCE_ELEMENTS,
  ABOX_PROVENANCE_FIELD_SOURCES,
  ABOX_PROVENANCE_VIEW_FIELDS,
  ABOX_SOURCE_CALIBER_RULE,
  ABOX_TRACE_PATH_SEPARATOR,
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  KB_VOID_CASCADE_SKIP_REASON,
  PROVENANCE_COMPLETENESS,
  REP06_COLUMN_LABELS,
  REP06_EXPORT_COLUMNS,
  REP06_EXPORT_COLUMN_LABELS,
  REP06_LINK_COLUMN_LABELS,
  REP06_LINK_EXPORT_COLUMNS,
  REP06_LINK_EXPORT_COLUMN_LABELS,
  REP06_LINK_RESULT_COLUMNS,
  REP06_MISSING_FIELDS_SEPARATOR,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_SOURCE_REF,
  STALE_TASK_SKIP_REASON,
  assessProvenance,
  buildTracePath,
  schemaDigestPayload,
  summarizeEvidencePack,
  type AboxContextEvidence,
  type AboxProvenanceView,
} from '../src/index.js';

/** 13 项要素齐备的视图（发布版本号紧随 releaseId，故 14 键） */
const FULL: AboxProvenanceView = {
  ontologyReleaseId: 'REL-1',
  ontologyReleaseVersionNo: 'v1.0',
  schemaDigest: 'digest-1',
  typeKey: 'Supplier',
  canonicalName: 'acme',
  sourceDocId: 'DOC-1',
  sourceChunkId: 'CHK-1',
  chunkOrdinal: 1,
  sourceCaliber: ABOX_SOURCE_CALIBER_RULE,
  sourceVersion: '2026-01-01T00:00:00.000Z',
  extractedAt: '2026-01-01T00:00:00.000Z',
  confidence: ABOX_CONFIDENCE_DETERMINISTIC,
  extractionTaskId: 'EXT-1',
  tracePath: 'KB:KB-1 → DOC:DOC-1 → CHUNK:CHK-1 → EXT:EXT-1 → OBJ:OBJ-1',
};

function evidence(
  overrides: Partial<AboxContextEvidence> = {},
  provenance: AboxProvenanceView = FULL,
): AboxContextEvidence {
  const assessment = assessProvenance(provenance);
  return {
    evidenceKind: '对象实例',
    instanceCode: 'OBJ-1',
    kbCode: 'KB-1',
    provenance,
    completeness: assessment.completeness,
    missingProvenanceFields: assessment.missingProvenanceFields,
    ...overrides,
  };
}

describe('CR-02 溯源要素台账（13 项要素 / 14 个视图键）', () => {
  it('要素清单与取数来源逐条登记，yaml 既有字段与增补字段可区分', () => {
    expect(ABOX_PROVENANCE_ELEMENTS).toHaveLength(13);
    expect(Object.keys(ABOX_PROVENANCE_FIELD_SOURCES)).toEqual([...ABOX_PROVENANCE_ELEMENTS]);
    expect(
      ABOX_PROVENANCE_ELEMENTS.filter((element) => ABOX_PROVENANCE_FIELD_SOURCES[element].origin === 'yaml/m1'),
    ).toEqual(['typeKey', 'canonicalName', 'sourceDocId', 'sourceChunkId']);
    expect(
      ABOX_PROVENANCE_ELEMENTS.filter((element) => ABOX_PROVENANCE_FIELD_SOURCES[element].origin === '增补'),
    ).toHaveLength(9);
    expect(ABOX_PROVENANCE_VIEW_FIELDS).toHaveLength(14);
    expect(ABOX_PROVENANCE_VIEW_FIELDS.filter((field) => field !== 'ontologyReleaseVersionNo')).toEqual([
      ...ABOX_PROVENANCE_ELEMENTS,
    ]);
  });

  it('确定性规则适配器口径：confidence 恒为 1，口径文案显式标注非 LLM 推断', () => {
    expect(ABOX_CONFIDENCE_DETERMINISTIC).toBe(1);
    expect(ABOX_SOURCE_CALIBER_RULE).toBe('确定性规则抽取（本地适配器）');
    expect([...PROVENANCE_COMPLETENESS]).toEqual(['完整', '部分缺失', '缺失']);
  });

  it('tracePath 按 KB → DOC → CHUNK → EXT → 实例拼接，分隔符写入侧与展示侧共用', () => {
    expect(ABOX_TRACE_PATH_SEPARATOR).toBe(' → ');
    expect(buildTracePath(['KB:KB-1', 'DOC:DOC-1', 'CHUNK:CHK-1', 'EXT:EXT-1', 'LINK:LNK-1'])).toBe(
      'KB:KB-1 → DOC:DOC-1 → CHUNK:CHK-1 → EXT:EXT-1 → LINK:LNK-1',
    );
    expect(buildTracePath([])).toBe('');
  });
});

describe('CR-02 完整性判定：缺失显式标记，不回填不伪造', () => {
  it('全有=完整；部分缺=部分缺失并按视图键序列出缺失字段', () => {
    expect(assessProvenance(FULL)).toEqual({ completeness: '完整', missingProvenanceFields: [] });
    const partial = assessProvenance({ ...FULL, schemaDigest: undefined, tracePath: undefined });
    expect(partial.completeness).toBe('部分缺失');
    expect(partial.missingProvenanceFields).toEqual(['schemaDigest', 'tracePath']);
  });

  it('空串与空白一律按缺失计，不当作有值', () => {
    const assessment = assessProvenance({
      ...FULL,
      schemaDigest: '   ',
      sourceVersion: '',
      confidence: undefined,
    });
    expect(assessment.completeness).toBe('部分缺失');
    expect(assessment.missingProvenanceFields).toEqual(['schemaDigest', 'sourceVersion', 'confidence']);
  });

  it('全缺=缺失，缺失清单覆盖全部 14 个视图键', () => {
    expect(assessProvenance({})).toEqual({
      completeness: '缺失',
      missingProvenanceFields: [...ABOX_PROVENANCE_VIEW_FIELDS],
    });
  });

  it('confidence 为 0 仍算有值（取值域下界不是缺失）', () => {
    expect(assessProvenance({ ...FULL, confidence: 0 }).completeness).toBe('完整');
  });
});

describe('FUNC-11 上下文证据包合并口径', () => {
  it('无证据时显式说明原因，不伪造溯源', () => {
    const pack = summarizeEvidencePack([], []);
    expect(pack.evidenceAvailable).toBe(false);
    expect(pack.completeness).toBe('缺失');
    expect(pack.missingReason).toBe(CONTEXT_EVIDENCE_UNAVAILABLE_REASON);
    expect(pack.missingProvenanceFields).toEqual([...ABOX_PROVENANCE_VIEW_FIELDS]);
    expect(pack.objects).toEqual([]);
    expect(pack.links).toEqual([]);
  });

  it('全部齐备时完整性为完整且不带缺失原因键值', () => {
    const pack = summarizeEvidencePack([evidence()], [evidence({ evidenceKind: '链接实例', instanceCode: 'LNK-1' })]);
    expect(pack.evidenceAvailable).toBe(true);
    expect(pack.completeness).toBe('完整');
    expect(pack.missingProvenanceFields).toEqual([]);
    expect(pack.missingReason).toBeUndefined();
  });

  it('任一证据缺字段即部分缺失，缺失清单取并集并按视图键序排列', () => {
    const object = evidence({}, { ...FULL, tracePath: undefined });
    const link = evidence({ evidenceKind: '链接实例', instanceCode: 'LNK-1' }, { ...FULL, schemaDigest: undefined });
    const pack = summarizeEvidencePack([object], [link]);
    expect(pack.completeness).toBe('部分缺失');
    expect(pack.missingProvenanceFields).toEqual(['schemaDigest', 'tracePath']);
    expect(pack.missingReason).toBe(`溯源字段缺失：schemaDigest${REP06_MISSING_FIELDS_SEPARATOR}tracePath`);
  });

  it('全部证据均无任何溯源字段时合并为缺失', () => {
    const pack = summarizeEvidencePack([evidence({}, {})], []);
    expect(pack.completeness).toBe('缺失');
    expect(pack.evidenceAvailable).toBe(true);
    expect(pack.missingProvenanceFields).toEqual([...ABOX_PROVENANCE_VIEW_FIELDS]);
  });
});

describe('CR-02 编译 Schema 摘要规范化（稳定可比）', () => {
  const base = {
    modelCode: 'MDL-1',
    releaseCode: 'REL-1',
    releaseVersionNo: 'v1.0',
    entityTypes: [
      {
        objectKey: 'Supplier',
        enabledStatus: '启用',
        definitionContent: '供应商',
        properties: [
          { propertyKey: 'city', enabledStatus: '启用', definitionContent: '城市' },
          { propertyKey: 'supplierName', enabledStatus: '启用', definitionContent: '名称' },
        ],
        implementedInterfaces: ['Named', 'Auditable'],
      },
      {
        objectKey: 'Material',
        enabledStatus: '启用',
        definitionContent: '物料',
        properties: [],
        implementedInterfaces: [],
      },
    ],
    relationTypes: [
      {
        linkKey: 'supplies',
        sourceObjectKey: 'Supplier',
        targetObjectKey: 'Material',
        enabledStatus: '启用',
        definitionContent: '供应',
      },
    ],
  };

  it('元素/属性/关系/接口插入顺序不影响摘要输入', () => {
    const shuffled = {
      ...base,
      entityTypes: [
        { ...base.entityTypes[1] },
        {
          ...base.entityTypes[0],
          properties: [...base.entityTypes[0].properties].reverse(),
          implementedInterfaces: [...base.entityTypes[0].implementedInterfaces].reverse(),
        },
      ],
      relationTypes: [...base.relationTypes],
    };
    expect(schemaDigestPayload(shuffled)).toBe(schemaDigestPayload(base));
    expect(createHash('sha256').update(schemaDigestPayload(shuffled), 'utf8').digest('hex')).toBe(
      createHash('sha256').update(schemaDigestPayload(base), 'utf8').digest('hex'),
    );
  });

  it('发布版本标识、启用状态与定义内容任一变化都改变摘要', () => {
    const digests = new Set([
      schemaDigestPayload(base),
      schemaDigestPayload({ ...base, releaseVersionNo: 'v2.0' }),
      schemaDigestPayload({ ...base, releaseCode: 'REL-2' }),
      schemaDigestPayload({ ...base, modelCode: 'MDL-2' }),
      schemaDigestPayload({
        ...base,
        entityTypes: [{ ...base.entityTypes[0], enabledStatus: '停用' }, base.entityTypes[1]],
      }),
      schemaDigestPayload({
        ...base,
        entityTypes: [{ ...base.entityTypes[0], definitionContent: '供应商（改）' }, base.entityTypes[1]],
      }),
      schemaDigestPayload({
        ...base,
        relationTypes: [{ ...base.relationTypes[0], enabledStatus: '停用' }],
      }),
    ]);
    expect(digests.size).toBe(7);
  });

  it('摘要输入不含 modelName 等非抽取事实，改名不改摘要', () => {
    expect(schemaDigestPayload({ ...base, modelName: '别名' } as typeof base)).toBe(schemaDigestPayload(base));
  });
});

describe('REP-06 溯源增补列：基准列不动，增补列追加并显式标注来源', () => {
  it('增补 11 列追加在 yaml 基准列之后，双工作表共用同一组增补列', () => {
    expect(REP06_SUPPLEMENT_PROVENANCE_COLUMNS).toHaveLength(11);
    expect(REP06_EXPORT_COLUMNS).toEqual([...REP06_RESULT_COLUMNS, ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS]);
    expect(REP06_LINK_EXPORT_COLUMNS).toEqual([
      ...REP06_LINK_RESULT_COLUMNS,
      ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
    ]);
    expect(REP06_EXPORT_COLUMNS.slice(0, 11)).toEqual([...REP06_RESULT_COLUMNS]);
    expect(REP06_LINK_EXPORT_COLUMNS.slice(0, 9)).toEqual([...REP06_LINK_RESULT_COLUMNS]);
  });

  it('标签表覆盖全部列且基准标签逐字不变', () => {
    for (const column of REP06_EXPORT_COLUMNS) {
      expect(REP06_EXPORT_COLUMN_LABELS[column]).toBeTypeOf('string');
    }
    for (const column of REP06_RESULT_COLUMNS) {
      expect(REP06_EXPORT_COLUMN_LABELS[column]).toBe(REP06_COLUMN_LABELS[column]);
    }
    for (const column of REP06_LINK_RESULT_COLUMNS) {
      expect(REP06_LINK_EXPORT_COLUMN_LABELS[column]).toBe(REP06_LINK_COLUMN_LABELS[column]);
    }
    expect(REP06_PROVENANCE_COLUMN_LABELS.provenanceCompleteness).toBe('溯源完整性');
    expect(REP06_PROVENANCE_COLUMN_LABELS.missingProvenanceFields).toBe('缺失溯源字段');
    expect(REP06_PROVENANCE_COLUMN_LABELS.ontologyReleaseId).not.toBe(
      REP06_PROVENANCE_COLUMN_LABELS.ontologyReleaseVersionNo,
    );
  });

  it('增补台账登记 sourceRef、追加位置与缺失标记方式', () => {
    expect(REP06_SUPPLEMENT_PROVENANCE.sourceRef).toBe(REP06_SUPPLEMENT_PROVENANCE_SOURCE_REF);
    expect(REP06_SUPPLEMENT_PROVENANCE.appendedAfter).toBe('resultColumns');
    expect(REP06_SUPPLEMENT_PROVENANCE.columns).toEqual(REP06_SUPPLEMENT_PROVENANCE_COLUMNS);
    expect(REP06_SUPPLEMENT_PROVENANCE.appliesTo).toEqual(['对象实例', '链接实例']);
    expect(REP06_SUPPLEMENT_PROVENANCE.missingMarker).toBe('provenanceCompleteness + missingProvenanceFields');
    expect(REP06_MISSING_FIELDS_SEPARATOR).toBe('、');
  });
});

describe('CR-01 终态收敛口径文案 Host 与 Client 共用', () => {
  it('四类收敛原因互不相同且均说明「任务无需执行」', () => {
    const reasons = [
      KB_VOID_CASCADE_SKIP_REASON,
      DOC_VOIDED_TASK_SKIP_REASON,
      DOC_MISSING_TASK_SKIP_REASON,
      STALE_TASK_SKIP_REASON,
    ];
    expect(new Set(reasons).size).toBe(4);
    for (const reason of reasons) {
      expect(reason).toContain('任务无需执行');
    }
    expect(KB_VOID_CASCADE_SKIP_REASON).toBe('文档已随知识库作废，任务无需执行');
    expect(DOC_VOIDED_TASK_SKIP_REASON).toBe('文档已作废，任务无需执行');
    expect(DOC_MISSING_TASK_SKIP_REASON).toBe('文档不存在或已删除，任务无需执行');
    expect(STALE_TASK_SKIP_REASON).toBe('文档状态或任务标识已变更，任务无需执行');
  });
});
