import { describe, expect, it } from 'vitest';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  ERROR_CODES,
  REP06_COLUMN_LABELS,
  REP06_EXPORT_COLUMN_LABELS,
  REP06_EXPORT_COLUMNS,
  REP06_EXPORT_SHEETS,
  REP06_LINK_COLUMN_LABELS,
  REP06_LINK_EXPORT_COLUMN_LABELS,
  REP06_LINK_EXPORT_COLUMNS,
  REP06_LINK_RESULT_COLUMNS,
  REP06_PAGE_SIZE_OPTIONS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  createBaseRecord,
  type OntologyModelQueryPort,
  type Rep06LinkRow,
  type Rep06Row,
} from '@ontology-harness/contracts';
import type { DocumentChunkRecord } from '../src/models/document-chunk.js';
import type { OntologyLinkInstanceRecord } from '../src/models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../src/models/ontology-object-instance.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { OntologyGraphQueryService } from '../src/services/ontology-graph-query-service.js';
import { ExtractionWorker } from '../src/workers/extraction-worker.js';
import { ANNOTATED_CONTENT, StubExtractionSchemaPort, createOntologyKb, parseIndexedDoc } from './abox-helpers.js';
import {
  ACTOR,
  INDEXER,
  codeOf,
  createHarness,
  messageOf,
  patchDoc,
  readZipParts,
  sheetRows,
  uploadDoc,
  type Harness,
} from './helpers.js';

const CTX = { actorId: ACTOR.actorId, now: ACTOR.now };

/** D1 模型名称端口 Stub（C-03：knowledge-base 不依赖 ontology-modeling） */
class StubModelQueryPort implements OntologyModelQueryPort {
  private readonly names = new Map([
    ['MDL-1', '供应链本体'],
    ['MDL-2', '制造本体'],
  ]);

  findModelName(modelCode: string): string | undefined {
    return this.names.get(modelCode);
  }
}

function seedObject(
  harness: Harness,
  objectInstanceCode: string,
  fields: Partial<OntologyObjectInstanceRecord> &
    Pick<OntologyObjectInstanceRecord, 'kbCode' | 'objectTypeKey' | 'canonicalName'>,
): OntologyObjectInstanceRecord {
  return harness.store.objectInstances.insert({
    ...createBaseRecord(CTX, 'obj'),
    objectInstanceCode,
    modelCode: 'MDL-1',
    objectStatus: '有效',
    ...fields,
  });
}

function seedLink(
  harness: Harness,
  linkInstanceCode: string,
  fields: Partial<OntologyLinkInstanceRecord> &
    Pick<OntologyLinkInstanceRecord, 'kbCode' | 'srcObjectInstanceCode' | 'tgtObjectInstanceCode'>,
): OntologyLinkInstanceRecord {
  return harness.store.linkInstances.insert({
    ...createBaseRecord(CTX, 'lnk'),
    linkInstanceCode,
    linkTypeKey: 'supplies',
    linkStatus: '有效',
    ...fields,
  });
}

function seedChunk(
  harness: Harness,
  chunkCode: string,
  docCode: string,
  kbCode: string,
  chunkSeq: number,
): DocumentChunkRecord {
  return harness.store.chunks.insert({
    ...createBaseRecord(CTX, 'chunk'),
    chunkCode,
    docCode,
    kbCode,
    chunkSeq,
    chunkContent: '分块正文',
    charCount: 4,
  });
}

interface Fixture {
  harness: Harness;
  service: OntologyGraphQueryService;
  kbA: string;
  kbB: string;
}

/**
 * 两库五对象四链接夹具：
 * KB-A（MDL-1）Supplier acme / Material bolt / Material washer（失效），
 * KB-B（MDL-2）Supplier zeta / Material nut。
 * LNK-1 acme→bolt 有效、LNK-2 acme→washer 失效、LNK-3 zeta→nut 有效（produces）、
 * LNK-4 bolt→acme 有效（反向，验证「作为源对象」口径）。
 */
function seed(): Fixture {
  const harness = createHarness();
  const kbA = harness.api.saveKnowledgeBase(ACTOR, {
    kbName: 'alpha 本体库',
    ontologyEnabled: '启用',
    ontologyModelCode: 'MDL-1',
  }).kbCode;
  const kbB = harness.api.saveKnowledgeBase(ACTOR, {
    kbName: 'beta 本体库',
    ontologyEnabled: '启用',
    ontologyModelCode: 'MDL-2',
  }).kbCode;
  const doc1 = uploadDoc(harness, kbA, { docName: '供应链说明.pdf' }).docCode;
  const doc2 = uploadDoc(harness, kbA, { docName: '物料清单.pdf' }).docCode;
  patchDoc(harness, doc1, { docStatus: '已索引' });
  patchDoc(harness, doc2, { docStatus: '已索引' });
  seedChunk(harness, 'CHK-1', doc1, kbA, 3);
  seedChunk(harness, 'CHK-2', doc2, kbA, 7);

  seedObject(harness, 'OBJ-1', {
    kbCode: kbA,
    objectTypeKey: 'Supplier',
    canonicalName: 'acme',
    attributeValues: 'city=上海;supplierName=ACME 公司',
    sourceDocCode: doc1,
    sourceChunkCode: 'CHK-1',
  });
  seedObject(harness, 'OBJ-2', {
    kbCode: kbA,
    objectTypeKey: 'Material',
    canonicalName: 'bolt',
    attributeValues: 'materialCode=M-001',
    sourceDocCode: doc1,
    sourceChunkCode: 'CHK-1',
  });
  seedObject(harness, 'OBJ-3', {
    kbCode: kbA,
    objectTypeKey: 'Material',
    canonicalName: 'washer',
    sourceDocCode: doc2,
    sourceChunkCode: 'CHK-2',
    objectStatus: '失效',
  });
  seedObject(harness, 'OBJ-4', {
    kbCode: kbB,
    modelCode: 'MDL-2',
    objectTypeKey: 'Supplier',
    canonicalName: 'zeta',
    attributeValues: 'city=北京',
  });
  seedObject(harness, 'OBJ-5', { kbCode: kbB, modelCode: 'MDL-2', objectTypeKey: 'Material', canonicalName: 'nut' });

  seedLink(harness, 'LNK-1', {
    kbCode: kbA,
    srcObjectInstanceCode: 'OBJ-1',
    tgtObjectInstanceCode: 'OBJ-2',
    sourceDocCode: doc1,
    sourceChunkCode: 'CHK-1',
  });
  seedLink(harness, 'LNK-2', {
    kbCode: kbA,
    srcObjectInstanceCode: 'OBJ-1',
    tgtObjectInstanceCode: 'OBJ-3',
    sourceDocCode: doc2,
    sourceChunkCode: 'CHK-2',
    linkStatus: '失效',
  });
  seedLink(harness, 'LNK-3', {
    kbCode: kbB,
    linkTypeKey: 'produces',
    srcObjectInstanceCode: 'OBJ-4',
    tgtObjectInstanceCode: 'OBJ-5',
  });
  seedLink(harness, 'LNK-4', {
    kbCode: kbA,
    srcObjectInstanceCode: 'OBJ-2',
    tgtObjectInstanceCode: 'OBJ-1',
    sourceDocCode: doc1,
    sourceChunkCode: 'CHK-1',
  });

  return { harness, service: new OntologyGraphQueryService(harness.store, new StubModelQueryPort()), kbA, kbB };
}

function codes(rows: readonly { objectInstanceCode: string }[]): string[] {
  return rows.map((row) => row.objectInstanceCode);
}

/** 基准列与溯源增补列分开断言：yaml 11 基准列逐字锁死，增补列按新口径核对（CR-02） */
function baselineOf(row: Rep06Row | Rep06LinkRow): Record<string, unknown> {
  const cells: Record<string, unknown> = { ...row };
  for (const field of REP06_SUPPLEMENT_PROVENANCE_COLUMNS) delete cells[field];
  return cells;
}

const SUPPLEMENT_LABELS = REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map(
  (column) => REP06_PROVENANCE_COLUMN_LABELS[column],
);

describe('Q-06 / REP-06 查询口径', () => {
  it('返回 yaml 口径标识、11 列与默认分页 20', () => {
    const { service } = seed();
    const view = service.query();
    expect(view.reportRef).toBe('REP-06');
    expect(view.behaviorRef).toBe('Q-06');
    expect(view.columns).toEqual(REP06_RESULT_COLUMNS);
    expect(view.columns).toHaveLength(11);
    expect(view.supplementColumns).toEqual(REP06_SUPPLEMENT_PROVENANCE_COLUMNS);
    expect(view.pageSize).toBe(20);
    expect(view.page).toBe(1);
    expect(view.total).toBe(5);
    expect(view.totalPages).toBe(1);
    expect(REP06_COLUMN_LABELS.validLinkCount).toBe('有效链接数');
    expect(REP06_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
  });

  it('默认排序：知识库名称 ASC、对象类型标识 ASC、规范名称 ASC', () => {
    const { service } = seed();
    expect(codes(service.query().rows)).toEqual(['OBJ-2', 'OBJ-3', 'OBJ-1', 'OBJ-5', 'OBJ-4']);
    expect(service.query().rows.map((row) => row.kbName)).toEqual([
      'alpha 本体库',
      'alpha 本体库',
      'alpha 本体库',
      'beta 本体库',
      'beta 本体库',
    ]);
  });

  it('主行 11 列逐列取数（J01/J02/J04/J05 LEFT JOIN）', () => {
    const { service } = seed();
    const row = service
      .query({ objectTypeKey: 'Supplier' })
      .rows.find((item) => item.objectInstanceCode === 'OBJ-1');
    expect(baselineOf(row as Rep06Row)).toEqual({
      kbName: 'alpha 本体库',
      modelName: '供应链本体',
      objectTypeKey: 'Supplier',
      objectInstanceCode: 'OBJ-1',
      canonicalName: 'acme',
      objectStatus: '有效',
      attributeValues: 'city=上海;supplierName=ACME 公司',
      sourceDocName: '供应链说明.pdf',
      sourceChunkSeq: 3,
      validLinkCount: 1,
      linkSummary: 'supplies→bolt',
    });
  });

  it('有效链接数只统计作为源对象的有效链接（反向链接计入源侧）', () => {
    const { service } = seed();
    const rows = service.query().rows;
    const byCode = new Map(rows.map((row) => [row.objectInstanceCode, row]));
    expect(byCode.get('OBJ-1')?.validLinkCount).toBe(1);
    expect(byCode.get('OBJ-2')?.validLinkCount).toBe(1);
    expect(byCode.get('OBJ-3')?.validLinkCount).toBe(0);
    expect(byCode.get('OBJ-4')?.validLinkCount).toBe(1);
    // OBJ-5 只作为目标被引用，不作为源对象 → 0
    expect(byCode.get('OBJ-5')?.validLinkCount).toBe(0);
    expect(byCode.get('OBJ-3')?.linkSummary).toBeNull();
    expect(byCode.get('OBJ-5')?.linkSummary).toBeNull();
    expect(byCode.get('OBJ-4')?.linkSummary).toBe('produces→nut');
  });

  it('链接摘要按类型聚合去重，重复链接只增计数不增摘要项', () => {
    const { harness, service, kbA } = seed();
    seedLink(harness, 'LNK-5', { kbCode: kbA, srcObjectInstanceCode: 'OBJ-1', tgtObjectInstanceCode: 'OBJ-2' });
    seedLink(harness, 'LNK-6', {
      kbCode: kbA,
      linkTypeKey: 'produces',
      srcObjectInstanceCode: 'OBJ-1',
      tgtObjectInstanceCode: 'OBJ-3',
    });
    const row = service.query().rows.find((item) => item.objectInstanceCode === 'OBJ-1');
    expect(row?.validLinkCount).toBe(3);
    expect(row?.linkSummary).toBe('produces→washer；supplies→bolt');
  });

  it('顶部汇总基于过滤后全量结果集，与分页无关', () => {
    const { service } = seed();
    const view = service.query({ page: 1, pageSize: 2 });
    expect(view.rows).toHaveLength(2);
    expect(view.summary).toEqual({ objectInstanceCount: 5, validLinkInstanceCount: 3 });
    expect(view.links).toHaveLength(4);
  });

  it('链接明细随主行顺序输出，含失效链接与来源文档/分块', () => {
    const { service } = seed();
    const links = service.query().links;
    expect(links.map((link) => link.linkInstanceCode)).toEqual(['LNK-4', 'LNK-1', 'LNK-2', 'LNK-3']);
    expect(baselineOf(links[1] as Rep06LinkRow)).toEqual({
      linkInstanceCode: 'LNK-1',
      linkTypeKey: 'supplies',
      srcObjectInstanceCode: 'OBJ-1',
      srcCanonicalName: 'acme',
      tgtObjectInstanceCode: 'OBJ-2',
      tgtCanonicalName: 'bolt',
      linkStatus: '有效',
      sourceDocName: '供应链说明.pdf',
      sourceChunkSeq: 3,
    });
    expect(links[2]?.linkStatus).toBe('失效');
    expect(links[3]?.sourceDocName).toBeNull();
    expect(links[3]?.sourceChunkSeq).toBeNull();
  });

  it('目标对象缺失的链接不参与计数与摘要（参考 SQL INNER JOIN 目标口径）', () => {
    const { harness, service, kbA } = seed();
    seedLink(harness, 'LNK-9', { kbCode: kbA, srcObjectInstanceCode: 'OBJ-1', tgtObjectInstanceCode: 'OBJ-MISSING' });
    const view = service.query();
    const row = view.rows.find((item) => item.objectInstanceCode === 'OBJ-1');
    expect(row?.validLinkCount).toBe(1);
    expect(row?.linkSummary).toBe('supplies→bolt');
    expect(view.summary.validLinkInstanceCount).toBe(3);
    expect(view.links.find((link) => link.linkInstanceCode === 'LNK-9')?.tgtCanonicalName).toBeNull();
  });

  it('主表不分组：同一对象的多条链接不产生重复主行（§5.4 第 5 条）', () => {
    const { harness, service, kbA } = seed();
    seedLink(harness, 'LNK-7', { kbCode: kbA, srcObjectInstanceCode: 'OBJ-1', tgtObjectInstanceCode: 'OBJ-3' });
    seedLink(harness, 'LNK-8', { kbCode: kbA, srcObjectInstanceCode: 'OBJ-1', tgtObjectInstanceCode: 'OBJ-3' });
    const view = service.query();
    expect(view.total).toBe(5);
    expect(codes(view.rows).filter((code) => code === 'OBJ-1')).toHaveLength(1);
    expect(view.summary.validLinkInstanceCount).toBe(5);
  });
});

describe('Q-06 查询条件 C01~C09', () => {
  it('C01 知识库编码精确过滤', () => {
    const { service, kbB } = seed();
    expect(codes(service.query({ kbCode: kbB }).rows)).toEqual(['OBJ-5', 'OBJ-4']);
  });

  it('C02 本体模型编码精确过滤', () => {
    const { service } = seed();
    expect(codes(service.query({ modelCode: 'MDL-2' }).rows)).toEqual(['OBJ-5', 'OBJ-4']);
    expect(service.query({ modelCode: 'MDL-UNKNOWN' }).total).toBe(0);
  });

  it('C03 对象类型标识精确过滤', () => {
    const { service } = seed();
    expect(codes(service.query({ objectTypeKey: 'Material' }).rows)).toEqual(['OBJ-2', 'OBJ-3', 'OBJ-5']);
  });

  it('C04 规范名称模糊匹配且大小写不敏感', () => {
    const { service } = seed();
    expect(codes(service.query({ canonicalName: 'AC' }).rows)).toEqual(['OBJ-1']);
    expect(codes(service.query({ canonicalName: '  bo  ' }).rows)).toEqual(['OBJ-2']);
  });

  it('C05 对象状态 IN 过滤，非法值抛 INVALID_QUERY_PARAM', () => {
    const { service } = seed();
    expect(codes(service.query({ objectStatus: ['失效'] }).rows)).toEqual(['OBJ-3']);
    expect(service.query({ objectStatus: ['有效', '失效'] }).total).toBe(5);
    expect(codeOf(() => service.query({ objectStatus: ['已作废'] as never }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(messageOf(() => service.query({ objectStatus: ['已作废'] as never }))).toBe('对象状态不在允许范围内');
  });

  it('C06 关键词覆盖规范名称 OR 属性值摘要（V9 增补）', () => {
    const { service } = seed();
    expect(codes(service.query({ keyword: '上海' }).rows)).toEqual(['OBJ-1']);
    expect(codes(service.query({ keyword: 'ACME' }).rows)).toEqual(['OBJ-1']);
    expect(codes(service.query({ keyword: 'm-001' }).rows)).toEqual(['OBJ-2']);
    expect(codes(service.query({ keyword: '北京' }).rows)).toEqual(['OBJ-4']);
    expect(service.query({ keyword: '不存在' }).total).toBe(0);
  });

  it('C07 链接类型标识按 EXISTS 过滤，且只认有效链接', () => {
    const { service } = seed();
    expect(codes(service.query({ linkTypeKey: 'produces' }).rows)).toEqual(['OBJ-4']);
    expect(codes(service.query({ linkTypeKey: 'supplies' }).rows)).toEqual(['OBJ-2', 'OBJ-1']);
    expect(service.query({ linkTypeKey: 'unknown' }).total).toBe(0);
  });

  it('C08 链接状态按 EXISTS 过滤（含失效链接的源对象）', () => {
    const { service } = seed();
    expect(codes(service.query({ linkStatus: ['失效'] }).rows)).toEqual(['OBJ-1']);
    expect(codes(service.query({ linkStatus: ['有效'] }).rows)).toEqual(['OBJ-2', 'OBJ-1', 'OBJ-4']);
    expect(codeOf(() => service.query({ linkStatus: ['已作废'] as never }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(messageOf(() => service.query({ linkStatus: ['已作废'] as never }))).toBe('链接状态不在允许范围内');
  });

  it('C09 来源文档名称关键字过滤，无来源文档的对象不命中', () => {
    const { service } = seed();
    expect(codes(service.query({ sourceDocKeyword: '物料' }).rows)).toEqual(['OBJ-3']);
    expect(codes(service.query({ sourceDocKeyword: '供应链' }).rows)).toEqual(['OBJ-2', 'OBJ-1']);
    expect(service.query({ sourceDocKeyword: '说明', kbCode: 'KB-NONE' }).total).toBe(0);
  });

  it('C07 与 C08 同时给出时按 AND 组合', () => {
    const { service } = seed();
    expect(codes(service.query({ linkTypeKey: 'supplies', linkStatus: ['失效'] }).rows)).toEqual(['OBJ-1']);
    expect(service.query({ linkTypeKey: 'produces', linkStatus: ['失效'] }).total).toBe(0);
  });

  it('多条件 AND 组合并同步收敛汇总与链接明细', () => {
    const { service, kbA } = seed();
    const view = service.query({ kbCode: kbA, objectTypeKey: 'Supplier', objectStatus: ['有效'], keyword: '上海' });
    expect(codes(view.rows)).toEqual(['OBJ-1']);
    expect(view.summary).toEqual({ objectInstanceCount: 1, validLinkInstanceCount: 1 });
    expect(view.links.map((link) => link.linkInstanceCode)).toEqual(['LNK-1', 'LNK-2']);
  });

  it('空串与纯空白参数按未传处理（yaml skipWhenParameterEmpty）', () => {
    const { service } = seed();
    expect(service.query({ kbCode: '', modelCode: '', objectTypeKey: '', linkTypeKey: '' }).total).toBe(5);
    expect(service.query({ canonicalName: '   ', keyword: '   ', sourceDocKeyword: '   ' }).total).toBe(5);
  });

  it('链接明细沿用 C07/C08 过滤口径', () => {
    const { service } = seed();
    expect(service.query({ linkStatus: ['有效'] }).links.map((link) => link.linkInstanceCode)).toEqual([
      'LNK-4',
      'LNK-1',
      'LNK-3',
    ]);
    expect(service.query({ linkTypeKey: 'supplies' }).links.map((link) => link.linkInstanceCode)).toEqual([
      'LNK-4',
      'LNK-1',
    ]);
  });
});

describe('Q-06 分页与 LEFT JOIN 空值', () => {
  it('分页切片正确，可选每页条数 20/50/100', () => {
    const { service } = seed();
    expect(codes(service.query({ page: 2, pageSize: 2 }).rows)).toEqual(['OBJ-1', 'OBJ-5']);
    expect(service.query({ page: 3, pageSize: 2 }).totalPages).toBe(3);
    expect(codes(service.query({ page: 3, pageSize: 2 }).rows)).toEqual(['OBJ-4']);
    for (const pageSize of REP06_PAGE_SIZE_OPTIONS) {
      expect(service.query({ pageSize }).pageSize).toBe(pageSize);
    }
    expect(service.query({ page: 9, pageSize: 2 }).rows).toEqual([]);
  });

  it('非法分页参数抛 INVALID_QUERY_PARAM 并带 reportRef', () => {
    const { service } = seed();
    expect(messageOf(() => service.query({ pageSize: 101 }))).toBe('每页条数不得超过 100');
    expect(codeOf(() => service.query({ pageSize: 0 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(codeOf(() => service.query({ page: 0 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(codeOf(() => service.query({ page: 1.5 }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    try {
      service.query({ pageSize: 101 });
    } catch (error) {
      expect((error as { details: Record<string, unknown> }).details).toMatchObject({
        reportRef: 'REP-06',
        attribute: 'pageSize',
        value: 101,
      });
    }
  });

  it('知识库/模型/文档/分块缺失时对应列为 null，不影响其余列', () => {
    const { harness, service } = seed();
    seedObject(harness, 'OBJ-ORPHAN', {
      kbCode: 'KB-MISSING',
      modelCode: 'MDL-MISSING',
      objectTypeKey: 'Supplier',
      canonicalName: 'orphan',
      sourceDocCode: 'DOC-MISSING',
      sourceChunkCode: 'CHK-MISSING',
    });
    const row = service.query().rows.find((item) => item.objectInstanceCode === 'OBJ-ORPHAN');
    expect(baselineOf(row as Rep06Row)).toEqual({
      kbName: null,
      modelName: null,
      objectTypeKey: 'Supplier',
      objectInstanceCode: 'OBJ-ORPHAN',
      canonicalName: 'orphan',
      objectStatus: '有效',
      attributeValues: null,
      sourceDocName: null,
      sourceChunkSeq: null,
      validLinkCount: 0,
      linkSummary: null,
    });
  });

  it('未装配模型名称端口时 modelName 恒为 null（默认空端口）', () => {
    const { harness } = seed();
    const service = new OntologyGraphQueryService(harness.store);
    expect(service.query().rows.every((row) => row.modelName === null)).toBe(true);
    expect(service.query().total).toBe(5);
  });

  it('空结果集返回零汇总与空明细', () => {
    const { service } = seed();
    const view = service.query({ keyword: '不存在' });
    expect(view.rows).toEqual([]);
    expect(view.total).toBe(0);
    expect(view.totalPages).toBe(1);
    expect(view.summary).toEqual({ objectInstanceCount: 0, validLinkInstanceCount: 0 });
    expect(view.links).toEqual([]);
  });
});

describe('Q-06 导出（XLSX 双工作表 / CSV 仅主表）', () => {
  it('XLSX 含「对象实例」「链接实例」两个工作表与逐字中文表头', () => {
    const { service } = seed();
    const result = service.export({ format: 'XLSX' });
    expect(result.format).toBe('XLSX');
    expect(result.fileName).toBe('REP-06-本体对象实例与链接实例.xlsx');
    expect(result.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(result.rowCount).toBe(5);
    expect(result.linkRowCount).toBe(4);
    expect(Buffer.from(result.content).subarray(0, 2).toString('latin1')).toBe('PK');
    const parts = readZipParts(result.content);
    expect([...parts.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    const workbook = parts.get('xl/workbook.xml') as string;
    expect(workbook).toContain(`name="${REP06_EXPORT_SHEETS[0]}" sheetId="1" r:id="rId1"`);
    expect(workbook).toContain(`name="${REP06_EXPORT_SHEETS[1]}" sheetId="2" r:id="rId2"`);
    expect(parts.get('xl/_rels/workbook.xml.rels')).toContain('Target="worksheets/sheet2.xml"');
    expect(parts.get('[Content_Types].xml')).toContain('PartName="/xl/worksheets/sheet2.xml"');

    const objectRows = sheetRows(parts.get('xl/worksheets/sheet1.xml') as string);
    expect(objectRows[0]).toEqual([
      ...REP06_RESULT_COLUMNS.map((column) => REP06_COLUMN_LABELS[column]),
      ...SUPPLEMENT_LABELS,
    ]);
    expect(objectRows[0]).toEqual(REP06_EXPORT_COLUMNS.map((column) => REP06_EXPORT_COLUMN_LABELS[column]));
    expect(objectRows).toHaveLength(6);
    expect(objectRows[1]?.[3]).toBe('OBJ-2');
    expect(objectRows[1]?.[9]).toBe('1');
    expect(objectRows[3]?.[10]).toBe('supplies→bolt');

    const linkRows = sheetRows(parts.get('xl/worksheets/sheet2.xml') as string);
    expect(linkRows[0]).toEqual([
      ...REP06_LINK_RESULT_COLUMNS.map((column) => REP06_LINK_COLUMN_LABELS[column]),
      ...SUPPLEMENT_LABELS,
    ]);
    expect(linkRows[0]).toEqual(
      REP06_LINK_EXPORT_COLUMNS.map((column) => REP06_LINK_EXPORT_COLUMN_LABELS[column]),
    );
    expect(linkRows).toHaveLength(5);
    expect(linkRows[1]?.[0]).toBe('LNK-4');
    expect(linkRows[3]?.[6]).toBe('失效');
  });

  it('CSV 仅导出对象主表，带 BOM/CRLF，链接摘要为文本列', () => {
    const { service } = seed();
    const result = service.export({ format: 'CSV' });
    expect(result.fileName).toBe('REP-06-本体对象实例与链接实例.csv');
    expect(result.mimeType).toBe('text/csv;charset=utf-8');
    expect(result.rowCount).toBe(5);
    expect(result.linkRowCount).toBe(0);
    const text = Buffer.from(result.content).toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    const lines = text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe(
      [...REP06_RESULT_COLUMNS.map((column) => REP06_COLUMN_LABELS[column]), ...SUPPLEMENT_LABELS].join(','),
    );
    expect(lines).toHaveLength(6);
    expect(text).toContain('supplies→bolt');
    expect(text).not.toContain('链接实例编码');
  });

  it('导出为过滤后全量结果集，不受分页限制', () => {
    const { service, kbB } = seed();
    const paged = service.export({ format: 'CSV', page: 1, pageSize: 2 });
    expect(paged.rowCount).toBe(5);
    const filtered = service.export({ format: 'XLSX', kbCode: kbB });
    expect(filtered.rowCount).toBe(2);
    expect(filtered.linkRowCount).toBe(1);
  });

  it('非法导出格式抛 INVALID_QUERY_PARAM', () => {
    const { service } = seed();
    expect(codeOf(() => service.export({ format: 'PDF' as never }))).toBe(ERROR_CODES.INVALID_QUERY_PARAM);
    expect(messageOf(() => service.export({ format: 'PDF' as never }))).toBe('导出格式仅支持 XLSX 与 CSV');
  });

  it('空结果集仍产出两个工作表的表头行', () => {
    const { service } = seed();
    const result = service.export({ format: 'XLSX', keyword: '不存在' });
    expect(result.rowCount).toBe(0);
    expect(result.linkRowCount).toBe(0);
    const parts = readZipParts(result.content);
    expect(sheetRows(parts.get('xl/worksheets/sheet1.xml') as string)).toHaveLength(1);
    expect(sheetRows(parts.get('xl/worksheets/sheet2.xml') as string)).toHaveLength(1);
    expect(service.export({ format: 'CSV', keyword: '不存在' }).rowCount).toBe(0);
  });

  it('含逗号与引号的属性值按 RFC4180 转义', () => {
    const { harness, service, kbA } = seed();
    seedObject(harness, 'OBJ-CSV', {
      kbCode: kbA,
      objectTypeKey: 'Supplier',
      canonicalName: 'quoted',
      attributeValues: 'note=含,逗号与"引号"',
    });
    const text = Buffer.from(service.export({ format: 'CSV' }).content).toString('utf8');
    expect(text).toContain('"note=含,逗号与""引号"""');
  });
});

describe('Q-06 与 B-09/B-10 抽取产物集成', () => {
  it('真实抽取落库的对象与链接可被查询与导出', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode, ANNOTATED_CONTENT);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      undefined,
      harness.events,
    );
    worker.execute(INDEXER, worker.enqueueAfterParse(INDEXER, parsed.document.docCode).extractionTaskId);
    const service = new OntologyGraphQueryService(harness.store, new StubModelQueryPort());
    const view = service.query({ kbCode: kb.kbCode });
    expect(view.total).toBe(2);
    expect(view.summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
    const supplier = view.rows.find((row) => row.objectTypeKey === 'Supplier');
    expect(supplier?.canonicalName).toBe('acme');
    expect(supplier?.linkSummary).toBe('supplies→螺栓');
    expect(supplier?.validLinkCount).toBe(1);
    expect(supplier?.sourceDocName).toBe('供应链说明.pdf');
    expect(supplier?.sourceChunkSeq).toBe(1);
    expect(supplier?.modelName).toBeNull();
    expect(view.links).toHaveLength(1);
    expect(view.links[0]?.tgtCanonicalName).toBe('螺栓');
    expect(service.export({ format: 'XLSX', kbCode: kb.kbCode }).linkRowCount).toBe(1);
  });

  it('抽取落库的实例溯源增补列完整，导出双表同源（CR-02）', () => {
    const harness = createHarness();
    const kb = createOntologyKb(harness);
    const parsed = parseIndexedDoc(harness, kb.kbCode, ANNOTATED_CONTENT);
    const worker = new ExtractionWorker(
      harness.store,
      new StubExtractionSchemaPort(),
      new LocalRuleExtractionProvider(),
      undefined,
      harness.events,
    );
    const executed = worker.execute(
      INDEXER,
      worker.enqueueAfterParse(INDEXER, parsed.document.docCode).extractionTaskId,
    );
    const service = new OntologyGraphQueryService(harness.store, new StubModelQueryPort());
    const view = service.query({ kbCode: kb.kbCode });
    const docRecord = harness.store.documents.list()[0];
    for (const row of [...view.rows, ...view.links]) {
      expect(row.provenanceCompleteness).toBe('完整');
      expect(row.missingProvenanceFields).toBeNull();
      expect(row.ontologyReleaseId).toBe('REL-TEST-1');
      expect(row.ontologyReleaseVersionNo).toBe('v1.0');
      expect(row.schemaDigest).toBe('digest-rel-test-1');
      expect(row.sourceCaliber).toBe(ABOX_SOURCE_CALIBER_RULE);
      expect(row.confidence).toBe(ABOX_CONFIDENCE_DETERMINISTIC);
      expect(row.extractionTaskId).toBe(executed.task.extractionTaskId);
      expect(row.sourceVersion).toBe(docRecord?.lastIndexTime ?? docRecord?.updatedAt);
      expect(row.tracePath).toContain(`KB:${kb.kbCode} → DOC:${parsed.document.docCode} → CHUNK:`);
      expect(row.tracePath).toContain(` → EXT:${executed.task.extractionTaskId} → `);
    }
    const csv = Buffer.from(service.export({ format: 'CSV', kbCode: kb.kbCode }).content).toString('utf8');
    expect(csv).toContain('溯源完整性');
    expect(csv).toContain('完整');
    expect(csv).toContain(ABOX_SOURCE_CALIBER_RULE);
    const parts = readZipParts(service.export({ format: 'XLSX', kbCode: kb.kbCode }).content);
    const objectRows = sheetRows(parts.get('xl/worksheets/sheet1.xml') as string);
    const linkRows = sheetRows(parts.get('xl/worksheets/sheet2.xml') as string);
    const completenessIndex = REP06_EXPORT_COLUMNS.indexOf('provenanceCompleteness');
    const linkCompletenessIndex = REP06_LINK_EXPORT_COLUMNS.indexOf('provenanceCompleteness');
    expect(objectRows.slice(1).every((row) => row[completenessIndex] === '完整')).toBe(true);
    expect(linkRows.slice(1).every((row) => row[linkCompletenessIndex] === '完整')).toBe(true);
  });

  it('增补前落库的旧实例导出时显式标记缺失字段，不回填（CR-02）', () => {
    const { service } = seed();
    const view = service.query({ objectTypeKey: 'Supplier' });
    const row = view.rows.find((item) => item.objectInstanceCode === 'OBJ-1');
    expect(row?.provenanceCompleteness).toBe('部分缺失');
    expect(row?.missingProvenanceFields).toContain('schemaDigest');
    expect(row?.missingProvenanceFields).toContain('tracePath');
    expect(row?.schemaDigest).toBeNull();
    expect(row?.confidence).toBeNull();
    const csv = Buffer.from(service.export({ format: 'CSV', objectTypeKey: 'Supplier' }).content).toString('utf8');
    expect(csv).toContain('部分缺失');
    expect(csv).toContain('schemaDigest');
  });
});
