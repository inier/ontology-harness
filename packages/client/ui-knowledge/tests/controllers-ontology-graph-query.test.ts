import { describe, expect, it } from 'vitest';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  DomainError,
  ERROR_CODES,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  type Rep06LinkRow,
  type Rep06ProvenanceCells,
  type Rep06Row,
} from '@ontology-harness/contracts';
import { createOntologyGraphQueryController } from '../src/controllers/ontology-graph-query.js';
import { createFakeKnowledgeGateway, seedIndexedKnowledgeBase, seedOntologyInstances } from './fake-gateway.js';

/** 基准 11 列与溯源增补列分开断言：基准列逐字锁死，增补列按新口径显式核对（CR-02） */
function baselineOf(row: Rep06Row | Rep06LinkRow): Record<string, unknown> {
  const cells: Record<string, unknown> = { ...row };
  for (const field of REP06_SUPPLEMENT_PROVENANCE_COLUMNS) delete cells[field];
  return cells;
}

const SEEDED_PROVENANCE: Rep06ProvenanceCells = {
  ontologyReleaseId: 'REL-1',
  ontologyReleaseVersionNo: 'v1.0',
  schemaDigest: 'fake-schema-digest',
  sourceCaliber: ABOX_SOURCE_CALIBER_RULE,
  sourceVersion: '2026-01-01T00:00:00.000Z',
  extractedAt: '2026-01-01T00:00:00.000Z',
  confidence: ABOX_CONFIDENCE_DETERMINISTIC,
  extractionTaskId: 'ETASK-1',
  tracePath: 'KB:KB-1 → DOC:DOC-1 → CHUNK:DOC-1-C1 → EXT:ETASK-1 → OBJ:OBJ-1',
  provenanceCompleteness: '完整',
  missingProvenanceFields: null,
};

describe('S10 本体图谱查询控制器', () => {
  async function seeded() {
    const fake = createFakeKnowledgeGateway();
    const base = seedIndexedKnowledgeBase(fake);
    seedOntologyInstances(fake, base.kb.kbCode, base.document.docCode);
    const controller = await createOntologyGraphQueryController(fake.gateway);
    return { fake, controller, kbCode: base.kb.kbCode, docCode: base.document.docCode };
  }

  it('初始态取 REP-06 列定义与零汇总，默认导出格式 XLSX、每页 20 条', async () => {
    const { controller } = await seeded();
    expect(controller.screen.screenId).toBe('frmOntologyGraphQuery');
    expect(controller.state().columns).toEqual(REP06_RESULT_COLUMNS);
    expect(controller.state().supplementColumns).toEqual(REP06_SUPPLEMENT_PROVENANCE_COLUMNS);
    expect(controller.state().summary).toEqual({ objectInstanceCount: 0, validLinkInstanceCount: 0 });
    expect(controller.state().rows).toEqual([]);
    expect(controller.state().links).toEqual([]);
    expect(controller.state().exportFormat).toBe('XLSX');
    expect(controller.state().pageSize).toBe(20);
    expect(controller.state().conditions).toEqual({});
  });

  it('actGraphQuery 返回 REP-06 结果、链接明细与两项汇总提示', async () => {
    const { controller } = await seeded();
    const result = await controller.invoke('actGraphQuery');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('查询完成：共 2 条，第 1/1 页；对象实例数 2、有效链接实例数 1');
    expect(controller.state().rows.map((row) => row.objectInstanceCode)).toEqual(['OBJ-2', 'OBJ-1']);
    expect(baselineOf(controller.state().rows[1] as Rep06Row)).toEqual({
      kbName: '供应商知识库',
      modelName: '供应链本体',
      objectTypeKey: 'Supplier',
      objectInstanceCode: 'OBJ-1',
      canonicalName: 'ACME 供应商',
      objectStatus: '有效',
      attributeValues: '资质等级=A级；合作年限=5',
      sourceDocName: '供应商准入制度',
      sourceChunkSeq: 1,
      validLinkCount: 1,
      linkSummary: 'supplies→螺栓',
    });
    expect(controller.state().rows[0]?.linkSummary).toBeNull();
    expect(controller.state().links.map(baselineOf)).toEqual([
      {
        linkInstanceCode: 'LNK-1',
        linkTypeKey: 'supplies',
        srcObjectInstanceCode: 'OBJ-1',
        srcCanonicalName: 'ACME 供应商',
        tgtObjectInstanceCode: 'OBJ-2',
        tgtCanonicalName: '螺栓',
        linkStatus: '有效',
        sourceDocName: '供应商准入制度',
        sourceChunkSeq: 1,
      },
    ]);
    expect(controller.state().summary).toEqual({ objectInstanceCount: 2, validLinkInstanceCount: 1 });
  });

  it('结果行与链接明细都带 11 项溯源增补列，完整性显式成列（CR-02）', async () => {
    const { controller, kbCode, docCode } = await seeded();
    const result = await controller.invoke('actGraphQuery');
    expect(result.ok).toBe(true);
    expect(controller.state().supplementColumns).toEqual(REP06_SUPPLEMENT_PROVENANCE_COLUMNS);
    const supplier = controller.state().rows.find((row) => row.objectInstanceCode === 'OBJ-1');
    expect(supplier).toMatchObject(SEEDED_PROVENANCE);
    expect(supplier?.tracePath).toBe(`KB:${kbCode} → DOC:${docCode} → CHUNK:DOC-1-C1 → EXT:ETASK-1 → OBJ:OBJ-1`);
    const link = controller.state().links[0];
    expect(link).toMatchObject({
      ...SEEDED_PROVENANCE,
      tracePath: `KB:${kbCode} → DOC:${docCode} → CHUNK:DOC-1-C1 → EXT:ETASK-1 → LINK:LNK-1`,
    });
    for (const row of [...controller.state().rows, ...controller.state().links]) {
      expect(row.provenanceCompleteness).toBe('完整');
      expect(row.missingProvenanceFields).toBeNull();
      expect(row.confidence).toBe(ABOX_CONFIDENCE_DETERMINISTIC);
      expect(row.sourceCaliber).toBe(ABOX_SOURCE_CALIBER_RULE);
    }
  });

  it('增补前落库的旧实例按缺失显式标记，不回填不伪造（CR-02）', async () => {
    const fake = createFakeKnowledgeGateway();
    const base = seedIndexedKnowledgeBase(fake);
    const seededInstances = seedOntologyInstances(fake, base.kb.kbCode, base.document.docCode);
    const legacy = fake.objectInstances[0];
    if (legacy) {
      for (const field of [
        'ontologyReleaseId',
        'ontologyReleaseVersionNo',
        'schemaDigest',
        'chunkOrdinal',
        'sourceCaliber',
        'sourceVersion',
        'extractedAt',
        'confidence',
        'extractionTaskId',
        'tracePath',
      ] as const) {
        delete legacy[field];
      }
      legacy.sourceChunkCode = undefined;
    }
    const controller = await createOntologyGraphQueryController(fake.gateway);
    await controller.invoke('actGraphQuery');
    const row = controller.state().rows.find((item) => item.objectInstanceCode === seededInstances.objects[0]?.objectInstanceCode);
    expect(row?.provenanceCompleteness).toBe('部分缺失');
    expect(row?.missingProvenanceFields).toContain('schemaDigest');
    expect(row?.missingProvenanceFields).toContain('tracePath');
    expect(row?.missingProvenanceFields).toContain('sourceChunkId');
    expect(row?.ontologyReleaseId).toBeNull();
    expect(row?.confidence).toBeNull();
    expect(row?.tracePath).toBeNull();
    expect(controller.state().rows.find((item) => item.objectInstanceCode === 'OBJ-2')?.provenanceCompleteness).toBe('完整');
  });

  it('查询条件：知识库、模型、对象类型、规范名称与对象状态单值/多值', async () => {
    const { controller, kbCode } = await seeded();
    controller.setCondition('kbCode', kbCode);
    controller.setCondition('modelCode', 'MDL-1');
    controller.setCondition('objectTypeKey', 'Supplier');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(1);
    expect(controller.state().rows[0]?.canonicalName).toBe('ACME 供应商');

    controller.setCondition('objectTypeKey', undefined);
    controller.setCondition('canonicalName', '螺栓');
    await controller.invoke('actGraphQuery');
    expect(controller.state().rows[0]?.objectInstanceCode).toBe('OBJ-2');

    controller.setCondition('canonicalName', '');
    controller.setCondition('objectStatus', '失效');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(0);

    controller.setCondition('objectStatus', ['有效', '失效']);
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(2);

    controller.setCondition('kbCode', 'KB-404');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(0);
  });

  it('增补条件 C07/C08/C09 与关键词：链接类型、链接状态、来源文档与属性值命中', async () => {
    const { controller } = await seeded();
    controller.setCondition('linkTypeKey', 'supplies');
    await controller.invoke('actGraphQuery');
    expect(controller.state().rows.map((row) => row.objectInstanceCode)).toEqual(['OBJ-1']);
    expect(controller.state().links).toHaveLength(1);

    controller.setCondition('linkStatus', '失效');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(0);

    controller.setCondition('linkTypeKey', undefined);
    controller.setCondition('linkStatus', ['有效']);
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(1);

    controller.setCondition('linkStatus', []);
    controller.setCondition('sourceDocKeyword', '准入');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(2);

    controller.setCondition('sourceDocKeyword', '质量协议');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(0);

    controller.setCondition('sourceDocKeyword', undefined);
    controller.setCondition('keyword', '资质');
    await controller.invoke('actGraphQuery');
    expect(controller.state().rows[0]?.objectInstanceCode).toBe('OBJ-1');

    controller.setCondition('keyword', '碳钢');
    await controller.invoke('actGraphQuery');
    expect(controller.state().rows[0]?.objectInstanceCode).toBe('OBJ-2');
  });

  it('非法条件取值给出中文提示', async () => {
    const { controller } = await seeded();
    expect(() => controller.setCondition('objectStatus', ['已删除'])).toThrowError('对象状态取值不在模型枚举范围内');
    expect(() => controller.setCondition('linkStatus', '失效中')).toThrowError('链接状态取值不在模型枚举范围内');
    expect(() => controller.setCondition('kbCode', 42)).toThrowError('「kbCode」必须是文本');
    expect(() => controller.setCondition('keyword', null)).not.toThrow();
  });

  it('分页与每页条数走 Host 查询，汇总仍是过滤后全量口径', async () => {
    const { fake, controller } = await seeded();
    await controller.invoke('actGraphQuery');
    await controller.setPageSize(1);
    expect(controller.state().rows).toHaveLength(1);
    expect(controller.state().totalPages).toBe(2);
    expect(controller.state().summary.objectInstanceCount).toBe(2);
    await controller.gotoPage(2);
    expect(controller.state().rows[0]?.objectInstanceCode).toBe('OBJ-1');
    expect(fake.calls.filter((name) => name === 'queryOntologyGraph')).toHaveLength(3);
  });

  it('actGraphQueryExport 默认 XLSX 双表，行数为过滤后全量而非当页', async () => {
    const { controller } = await seeded();
    await controller.setPageSize(1);
    await controller.invoke('actGraphQuery');
    const result = await controller.invoke('actGraphQueryExport');
    expect(result.ok).toBe(true);
    expect(result.message).toBe(
      '已导出 2 行对象实例与 1 行链接实例（XLSX）：REP-06-本体对象实例与链接实例.xlsx',
    );
    expect(controller.state().lastExport).toMatchObject({
      format: 'XLSX',
      rowCount: 2,
      linkRowCount: 1,
      fileName: 'REP-06-本体对象实例与链接实例.xlsx',
    });
    expect(controller.state().lastExport?.mimeType).toContain('spreadsheetml');
    expect(controller.state().lastExport?.content).toBeInstanceOf(Uint8Array);
  });

  it('导出格式可由 setExportFormat 或 form 指定，CSV 只导对象实例，非法格式拒绝', async () => {
    const { controller } = await seeded();
    controller.setExportFormat('CSV');
    expect((await controller.invoke('actGraphQueryExport')).message).toBe(
      '已导出 2 行对象实例与 0 行链接实例（CSV）：REP-06-本体对象实例与链接实例.csv',
    );
    expect(controller.state().lastExport?.mimeType).toContain('text/csv');
    expect((await controller.invoke('actGraphQueryExport', { format: 'XLSX' })).message).toContain('（XLSX）');
    expect(controller.state().exportFormat).toBe('CSV');
    expect(() => controller.setExportFormat('PDF')).toThrowError('导出格式仅支持 XLSX 与 CSV');
    expect(await controller.invoke('actGraphQueryExport', { format: 'PDF' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
  });

  it('文档作废后实例与链接失效，有效口径查询为空且汇总归零', async () => {
    const { fake, controller, docCode } = await seeded();
    const queued = fake.gateway.voidKnowledgeDocument({ docCode });
    fake.gateway.runVoidTask({ voidTaskId: queued.task.voidTaskId });
    controller.setCondition('objectStatus', '有效');
    const result = await controller.invoke('actGraphQuery');
    expect(result.message).toBe('查询完成：共 0 条，第 1/1 页；对象实例数 0、有效链接实例数 0');
    expect(controller.state().summary).toEqual({ objectInstanceCount: 0, validLinkInstanceCount: 0 });

    controller.setCondition('objectStatus', '失效');
    await controller.invoke('actGraphQuery');
    expect(controller.state().total).toBe(2);
    expect(controller.state().rows.every((row) => row.validLinkCount === 0)).toBe(true);
    expect(controller.state().links[0]?.linkStatus).toBe('失效');
  });

  it('权限不足时与 Host 守卫同文案，且不发起 Host 调用', async () => {
    const fake = createFakeKnowledgeGateway({ permissions: [] });
    const controller = await createOntologyGraphQueryController(fake.gateway);
    const before = fake.calls.length;
    expect(await controller.invoke('actGraphQuery')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
      message: '缺少执行「查询本体对象实例与链接实例」所需的权限',
    });
    expect((await controller.invoke('actGraphQueryExport')).message).toBe('缺少执行「查询本体对象实例与链接实例」所需的权限');
    expect(fake.calls.length).toBe(before);
  });

  it('Host DomainError 原样透传，未知行动点落到 NOT_FOUND', async () => {
    const { fake, controller } = await seeded();
    fake.failOn(
      'queryOntologyGraph',
      new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '对象状态不在允许范围内', { attribute: 'objectStatus' }),
    );
    expect(await controller.invoke('actGraphQuery')).toMatchObject({
      ok: false,
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '对象状态不在允许范围内',
    });
    expect((await controller.invoke('actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
  });
});
