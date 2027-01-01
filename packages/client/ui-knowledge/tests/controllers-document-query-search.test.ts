import { describe, expect, it } from 'vitest';
import {
  ABOX_PROVENANCE_VIEW_FIELDS,
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  DomainError,
  ERROR_CODES,
  REP02_RESULT_COLUMNS,
  REP06_MISSING_FIELDS_SEPARATOR,
  type KbSearchHitView,
} from '@ontology-harness/contracts';
import { createDocQueryController } from '../src/controllers/doc-query.js';
import { createDocumentListController } from '../src/controllers/document-list.js';
import { createSearchTestController, toSearchHitRow } from '../src/controllers/search-test.js';
import {
  KB_GRAPH_PENDING_REASON,
  createFakeKnowledgeGateway,
  seedIndexedKnowledgeBase,
  seedOntologyInstances,
} from './fake-gateway.js';

const CONTENT = '供应商准入要求包含资质证明与质量承诺。';

function withKb() {
  const fake = createFakeKnowledgeGateway();
  const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
  return { fake, kb };
}

async function uploadDoc(
  controller: Awaited<ReturnType<typeof createDocumentListController>>,
  kbCode: string,
  form: Record<string, unknown> = { fileSizeKb: 12, content: CONTENT },
  docName = '供应商准入制度',
): Promise<void> {
  await controller.invoke('actDocUpload');
  controller.setDialogValue('kbCode', kbCode);
  controller.setDialogValue('docName', docName);
  controller.setDialogValue('docType', 'MARKDOWN');
  controller.setDialogValue('fileSource', 'upload://supplier.md');
  await controller.invoke('actDocSave', form);
}

describe('S07 知识文档控制器', () => {
  it('actDocUpload 只打开对话框，不调用 Host', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    const before = fake.calls.length;
    const result = await controller.invoke('actDocUpload');
    expect(result.message).toBe('已打开上传/录入知识文档对话框');
    expect(controller.state().dialog).toEqual({ values: {} });
    expect(fake.calls.length).toBe(before);
    expect(kb.kbCode).toBe('KB-1');
  });

  it('actDocSave 录入成功，文件大小与正文由 form 载荷传入', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await controller.invoke('actDocUpload');
    controller.setDialogValue('kbCode', kb.kbCode);
    controller.setDialogValue('dataSourceCode', '');
    controller.setDialogValue('docName', '供应商准入制度');
    controller.setDialogValue('docType', 'MARKDOWN');
    controller.setDialogValue('fileSource', 'upload://supplier.md');
    const result = await controller.invoke('actDocSave', {
      fileSizeKb: '12',
      content: CONTENT,
      contentSummary: '准入制度摘要',
    });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('知识文档已录入：供应商准入制度（待解析），知识库文档总数 1');
    expect(controller.state().dialog).toBeUndefined();
    expect(controller.state().selectedDocCode).toBe('DOC-1');
    expect(fake.documents[0]).toMatchObject({ fileSizeKb: 12, contentSummary: '准入制度摘要' });
    expect(fake.documents[0]?.dataSourceCode).toBeUndefined();
  });

  it('必填校验：知识库、名称、类型、来源、文件大小逐项提示', async () => {
    const { fake, kb } = withKb();
    const list = await createDocumentListController(fake.gateway);
    await list.invoke('actDocUpload');
    expect((await list.invoke('actDocSave')).message).toBe('所属知识库不能为空');
    list.setDialogValue('kbCode', kb.kbCode);
    expect((await list.invoke('actDocSave')).message).toBe('文档名称不能为空');
    list.setDialogValue('docName', '供应商准入制度');
    expect((await list.invoke('actDocSave')).message).toBe('文档类型不能为空');
    list.setDialogValue('docType', 'PDF');
    expect((await list.invoke('actDocSave')).message).toBe('文件来源不能为空');
    list.setDialogValue('fileSource', 'upload://supplier.pdf');
    expect((await list.invoke('actDocSave')).message).toBe('文件大小不能为空');
    expect((await list.invoke('actDocSave', { fileSizeKb: 'abc' })).message).toBe('「fileSizeKb」必须是数值');
    expect((await list.invoke('actDocSave', { fileSizeKb: 12, content: 42 })).message).toBe('「content」必须是文本');
  });

  it('文档类型非法枚举给出中文提示', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await controller.invoke('actDocUpload');
    controller.setDialogValue('kbCode', kb.kbCode);
    controller.setDialogValue('docName', '供应商准入制度');
    controller.setDialogValue('docType', '蓝图');
    controller.setDialogValue('fileSource', 'upload://x');
    expect((await controller.invoke('actDocSave', { fileSizeKb: 1 })).message).toBe('文档类型取值不在模型枚举范围内');
  });

  it('actDocParse 先入队（FUNC-08）再驱动 B-07 执行，成功回写已索引', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    const result = await controller.invoke('actDocParse');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('解析完成：供应商准入制度（已索引），分块 1 个，已索引文档 1 篇；已索引');
    const triggerIndex = fake.calls.indexOf('triggerParse');
    const runIndex = fake.calls.indexOf('runParseTask');
    expect(triggerIndex).toBeGreaterThan(-1);
    expect(runIndex).toBeGreaterThan(triggerIndex);
    expect(controller.state().lastParse?.task.taskStatus).toBe('成功');
    expect(controller.state().rows[0]?.docStatus).toBe('已索引');
  });

  it('解析失败时提示失败原因，文档落到解析失败', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode, { fileSizeKb: 12, content: '解析失败样本内容' });
    const result = await controller.invoke('actDocParse');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('解析失败：供应商准入制度，原因 解析器不支持该文档内容');
    expect(controller.state().rows[0]?.docStatus).toBe('解析失败');
    expect(controller.state().lastParse?.parseResult).toBe('解析失败');
  });

  it('正文为空导致解析失败时提示对应原因', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode, { fileSizeKb: 1 });
    expect((await controller.invoke('actDocParse')).message).toBe('解析失败：供应商准入制度，原因 文档正文为空，无法解析');
  });

  it('未选行时解析与查看明细分别给出前置提示', async () => {
    const { fake } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    expect((await controller.invoke('actDocParse')).message).toBe('请先在列表中选择一行知识文档');
    await expect(controller.loadDetail()).rejects.toThrowError('请先在列表中选择一行知识文档');
  });

  it('loadDetail 返回分块与解析任务', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    await controller.invoke('actDocParse');
    const detail = await controller.loadDetail();
    expect(detail.chunks).toHaveLength(1);
    expect(detail.chunks[0]?.chunkSeq).toBe(1);
    expect(detail.task?.taskStatus).toBe('成功');
    expect(controller.state().lastDetail?.document.docCode).toBe('DOC-1');
  });

  it('actDocVoid 首次触发只提示不可恢复且不提交，二次触发才入队 FUNC-29 并驱动 B-12/B-11（S-06）', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    seedOntologyInstances(fake, kb.kbCode, 'DOC-1');
    const pending = await controller.invoke('actDocVoid');
    expect(pending.ok).toBe(true);
    expect(pending.data).toBeUndefined();
    expect(pending.message).toBe(
      '作废不可恢复：「供应商准入制度」的向量索引与分块将被清理，其来源的本体对象/链接实例同步失效。请再次点击「作废」确认（V9 FUNC-29 操作步骤2）',
    );
    expect(fake.calls).not.toContain('voidKnowledgeDocument');
    expect(fake.voidTasks).toHaveLength(0);
    expect(controller.state().rows[0]?.docStatus).toBe('待解析');
    expect(controller.state().voidConfirmDocCode).toBe('DOC-1');
    expect(controller.state().voidConfirmMessage).toBe(pending.message);

    const result = await controller.invoke('actDocVoid');
    expect(result.ok).toBe(true);
    expect(controller.state().voidConfirmDocCode).toBeUndefined();
    expect(controller.state().voidConfirmMessage).toBeUndefined();
    expect(result.message).toBe(
      '作废完成：供应商准入制度（已作废），失效对象实例 2 个、链接实例 1 个；知识库文档 0 篇、已索引 0 篇',
    );
    const voidIndex = fake.calls.indexOf('voidKnowledgeDocument');
    const runIndex = fake.calls.indexOf('runVoidTask');
    expect(voidIndex).toBeGreaterThan(-1);
    expect(runIndex).toBeGreaterThan(voidIndex);
    expect(controller.state().lastVoid?.task).toMatchObject({ taskStatus: '成功', attemptCount: 1 });
    expect(controller.state().rows[0]?.docStatus).toBe('已作废');
    expect(fake.objectInstances.every((item) => item.objectStatus === '失效')).toBe(true);
    expect(fake.linkInstances[0]?.linkStatus).toBe('失效');
  });

  it('B-12 清理失败时透出原因，文档回落解析失败且实例不失效', async () => {
    const fake = createFakeKnowledgeGateway({ vectorAvailable: false });
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库' });
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    seedOntologyInstances(fake, kb.kbCode, 'DOC-1');
    await controller.invoke('actDocVoid');
    const result = await controller.invoke('actDocVoid');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('作废失败：供应商准入制度，原因 向量索引服务不可用，无法清理文档索引');
    expect(controller.state().lastVoid).toMatchObject({ invalidatedObjectCount: 0, invalidatedLinkCount: 0 });
    expect(controller.state().rows[0]?.docStatus).toBe('解析失败');
    expect(fake.objectInstances.every((item) => item.objectStatus === '有效')).toBe(true);
  });

  it('已作废文档不能重复作废，Host 中文前置条件原样透出', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    await controller.invoke('actDocVoid');
    expect((await controller.invoke('actDocVoid')).ok).toBe(true);
    await controller.invoke('actDocVoid');
    expect(await controller.invoke('actDocVoid')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '仅待解析、已索引或解析失败的文档可作废',
    });
    expect(fake.voidTasks).toHaveLength(1);
  });

  it('切换选中行撤销文档作废待确认态（S-06）', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    await uploadDoc(controller, kb.kbCode, { fileSizeKb: 12, content: CONTENT }, '备件清单');
    controller.select('DOC-1');
    await controller.invoke('actDocVoid');
    controller.select('DOC-2');
    expect(controller.state().voidConfirmDocCode).toBeUndefined();
    const pending = await controller.invoke('actDocVoid');
    expect(pending.data).toBeUndefined();
    expect(pending.message).toContain('「备件清单」');
    expect(fake.calls).not.toContain('voidKnowledgeDocument');
    controller.select(undefined);
    expect(controller.state().voidConfirmMessage).toBeUndefined();
    expect(await controller.invoke('actDocVoid')).toMatchObject({ ok: false, message: '请先在列表中选择一行知识文档' });
  });

  it('权限不足、Host 错误透传与未知行动点', async () => {
    const denied = createFakeKnowledgeGateway({ permissions: [] });
    const deniedController = await createDocumentListController(denied.gateway);
    expect((await deniedController.invoke('actDocUpload')).message).toBe('缺少执行「上传/录入知识文档」所需的权限');
    expect((await deniedController.invoke('actDocParse')).message).toBe('缺少执行「触发文档解析与索引」所需的权限');
    expect((await deniedController.invoke('actDocVoid')).message).toBe('缺少执行「作废知识文档」所需的权限');

    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    fake.failOn('triggerParse', new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档正在解析中，请勿重复触发', {}));
    expect(await controller.invoke('actDocParse')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '文档正在解析中，请勿重复触发',
    });
    expect((await controller.invoke('actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
    controller.closeDialog();
    expect(controller.state().dialog).toBeUndefined();
    expect((await controller.invoke('actDocSave')).message).toBe('请先打开上传/录入知识文档对话框');
  });

  it('分页操作走 Host 列表查询', async () => {
    const { fake, kb } = withKb();
    const controller = await createDocumentListController(fake.gateway);
    await uploadDoc(controller, kb.kbCode);
    await controller.setPageSize(50);
    expect(controller.state().pageSize).toBe(50);
    await controller.gotoPage(1);
    expect(controller.state().rows).toHaveLength(1);
  });
});

describe('S08 知识库查询控制器', () => {
  async function seeded() {
    const fake = createFakeKnowledgeGateway();
    const seededKb = seedIndexedKnowledgeBase(fake);
    fake.gateway.uploadDocument({
      kbCode: seededKb.kb.kbCode,
      docName: '质量协议',
      docType: 'PDF',
      fileSource: 'upload://quality.pdf',
      fileSizeKb: 300,
      content: '解析失败样本',
    });
    const queued = fake.gateway.triggerParse({ docCode: 'DOC-2' });
    fake.gateway.runParseTask({ parseTaskId: queued.task.parseTaskId });
    const controller = await createDocQueryController(fake.gateway);
    return { fake, controller, kbCode: seededKb.kb.kbCode };
  }

  it('初始态取 REP-02 列定义与零汇总，默认导出格式 XLSX', async () => {
    const { controller } = await seeded();
    expect(controller.state().columns).toEqual(REP02_RESULT_COLUMNS);
    expect(controller.state().summary).toEqual({
      totalDocs: 0,
      indexedDocs: 0,
      parsingDocs: 0,
      failedDocs: 0,
      deletingDocs: 0,
    });
    expect(controller.state().exportFormat).toBe('XLSX');
    expect(controller.state().pageSize).toBe(20);
  });

  it('actDocQuery 返回 REP-02 结果与五项汇总提示', async () => {
    const { controller } = await seeded();
    const result = await controller.invoke('actDocQuery');
    expect(result.ok).toBe(true);
    expect(result.message).toBe(
      '查询完成：共 2 条，第 1/1 页；文档总数 2、已索引 1、解析中 0、解析失败 1、作废中 0',
    );
    expect(controller.state().rows.map((row) => row.docCode)).toEqual(['DOC-1', 'DOC-2']);
    expect(controller.state().rows[0]?.indexDocId).toBe('IDX-DOC-1');
    expect(controller.state().groups).toHaveLength(1);
  });

  it('查询条件：枚举单值/多值、数值区间、关键词与索引时间区间', async () => {
    const { controller, kbCode } = await seeded();
    controller.setCondition('kbCode', kbCode);
    controller.setCondition('docStatus', '已索引');
    await controller.invoke('actDocQuery');
    expect(controller.state().total).toBe(1);

    controller.setCondition('docStatus', ['已索引', '解析失败']);
    await controller.invoke('actDocQuery');
    expect(controller.state().total).toBe(2);

    controller.setCondition('docStatus', undefined);
    controller.setCondition('docType', ['PDF']);
    await controller.invoke('actDocQuery');
    expect(controller.state().rows[0]?.docCode).toBe('DOC-2');

    controller.setCondition('docType', []);
    controller.setCondition('fileSizeFrom', '100');
    controller.setCondition('fileSizeTo', 400);
    await controller.invoke('actDocQuery');
    expect(controller.state().total).toBe(1);

    controller.setCondition('fileSizeFrom', undefined);
    controller.setCondition('fileSizeTo', undefined);
    controller.setCondition('keyword', '质量');
    await controller.invoke('actDocQuery');
    expect(controller.state().rows[0]?.docName).toBe('质量协议');

    controller.setCondition('keyword', '');
    controller.setCondition('indexFrom', '2025-01-01T00:00:00.000Z');
    controller.setCondition('indexTo', '2027-01-01T00:00:00.000Z');
    await controller.invoke('actDocQuery');
    expect(controller.state().total).toBe(1);
  });

  it('非法条件取值给出中文提示', async () => {
    const { controller } = await seeded();
    expect(() => controller.setCondition('docStatus', ['已删除'])).toThrowError('文档状态取值不在模型枚举范围内');
    expect(() => controller.setCondition('docType', '蓝图')).toThrowError('文档类型取值不在模型枚举范围内');
    expect(() => controller.setCondition('fileSizeFrom', 'abc')).toThrowError('「fileSizeFrom」必须是数值');
    expect(() => controller.setCondition('kbCode', 42)).toThrowError('「kbCode」必须是文本');
  });

  it('分页与每页条数走 Host 查询', async () => {
    const { fake, controller } = await seeded();
    await controller.invoke('actDocQuery');
    await controller.setPageSize(1);
    expect(controller.state().rows).toHaveLength(1);
    expect(controller.state().totalPages).toBe(2);
    await controller.gotoPage(2);
    expect(controller.state().rows[0]?.docCode).toBe('DOC-2');
    expect(fake.calls.filter((name) => name === 'queryDocuments').length).toBe(3);
  });

  it('actDocQueryExport 默认 XLSX，导出行数为过滤后全量而非当页', async () => {
    const { controller } = await seeded();
    await controller.setPageSize(1);
    await controller.invoke('actDocQuery');
    const result = await controller.invoke('actDocQueryExport');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已导出 2 行（XLSX）：kb-document-index-status.xlsx');
    expect(controller.state().lastExport?.rowCount).toBe(2);
    expect(controller.state().lastExport?.mimeType).toContain('spreadsheetml');
  });

  it('导出格式可由 setExportFormat 或 form 指定，非法格式拒绝', async () => {
    const { controller } = await seeded();
    controller.setExportFormat('CSV');
    expect((await controller.invoke('actDocQueryExport')).message).toBe('已导出 2 行（CSV）：kb-document-index-status.csv');
    expect((await controller.invoke('actDocQueryExport', { format: 'XLSX' })).message).toContain('（XLSX）');
    expect(() => controller.setExportFormat('PDF')).toThrowError('导出格式仅支持 XLSX 与 CSV');
    expect(await controller.invoke('actDocQueryExport', { format: 'PDF' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '导出格式仅支持 XLSX 与 CSV',
    });
  });

  it('权限不足与未知行动点', async () => {
    const denied = createFakeKnowledgeGateway({ permissions: [] });
    const controller = await createDocQueryController(denied.gateway);
    expect((await controller.invoke('actDocQuery')).message).toBe('缺少执行「查询知识库文档与索引状态」所需的权限');
    expect((await controller.invoke('actDocQueryExport')).message).toBe('缺少执行「查询知识库文档与索引状态」所需的权限');
    expect((await controller.invoke('actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
  });
});

describe('S09 知识检索测试控制器', () => {
  async function searchable() {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const controller = await createSearchTestController(fake.gateway);
    controller.setKb(seeded.kb.kbCode);
    controller.setKeyword('供应商');
    return { fake, controller, kbCode: seeded.kb.kbCode };
  }

  it('actKbSearch 普通 RAG 命中并提示模式', async () => {
    const { controller } = await searchable();
    const result = await controller.invoke('actKbSearch');
    expect(result.ok).toBe(true);
    expect(result.message).toBe('检索完成：供应商，命中 1 条（普通 RAG）');
    expect(controller.state().retrievalMode).toBe('普通 RAG');
    expect(controller.state().degraded).toBe(false);
    expect(controller.state().rows[0]?.docName).toBe('供应商准入制度');
  });

  it('命中分块无本体实例时三列证据显式标记缺失，不伪造溯源（CR-02）', async () => {
    const { controller } = await searchable();
    await controller.invoke('actKbSearch');
    const row = controller.state().rows[0];
    expect(row?.provenanceCompleteness).toBe('缺失');
    expect(row?.missingProvenanceFields).toBe(
      ABOX_PROVENANCE_VIEW_FIELDS.join(REP06_MISSING_FIELDS_SEPARATOR),
    );
    expect(row?.evidenceTrace).toBe(CONTEXT_EVIDENCE_UNAVAILABLE_REASON);
    expect(row?.evidence?.evidenceAvailable).toBe(false);
  });

  it('命中分块有本体实例时三列证据透出完整性与逐条溯源路径（CR-02）', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    const instances = seedOntologyInstances(fake, seeded.kb.kbCode, seeded.document.docCode);
    const controller = await createSearchTestController(fake.gateway);
    controller.setKb(seeded.kb.kbCode);
    controller.setKeyword('供应商');
    await controller.invoke('actKbSearch');
    const row = controller.state().rows[0];
    expect(row?.provenanceCompleteness).toBe('完整');
    expect(row?.missingProvenanceFields).toBe('');
    expect(row?.evidence?.objects).toHaveLength(2);
    expect(row?.evidence?.links).toHaveLength(1);
    for (const object of instances.objects) {
      expect(row?.evidenceTrace).toContain(`${object.objectInstanceCode}（对象实例）KB:${seeded.kb.kbCode}`);
    }
    expect(row?.evidenceTrace).toContain(`${instances.links[0]?.linkInstanceCode}（链接实例）`);
    expect(row?.evidenceTrace).toContain(`EXT:${instances.task.extractionTaskId}`);
  });

  it('证据包缺省/部分缺失/溯源路径缺失时展示行按缺失口径回退（CR-02）', async () => {
    const hit: KbSearchHitView = {
      chunkCode: 'CHK-1',
      chunkSeq: 1,
      docCode: 'DOC-1',
      docName: '制度',
      chunkSummary: '正文',
      score: 1,
    };
    const bare = toSearchHitRow(hit);
    expect(bare.provenanceCompleteness).toBe('缺失');
    expect(bare.evidenceTrace).toBe(CONTEXT_EVIDENCE_UNAVAILABLE_REASON);
    expect(bare.missingProvenanceFields).toBe('');

    const partial = toSearchHitRow({
      ...hit,
      evidence: {
        objects: [
          {
            evidenceKind: '对象实例',
            instanceCode: 'OBJ-1',
            kbCode: 'KB-1',
            provenance: { typeKey: 'Supplier' },
            completeness: '部分缺失',
            missingProvenanceFields: ['tracePath'],
          },
        ],
        links: [],
        completeness: '部分缺失',
        missingProvenanceFields: ['tracePath'],
        evidenceAvailable: true,
        missingReason: '溯源字段缺失：tracePath',
      },
    });
    expect(partial.provenanceCompleteness).toBe('部分缺失');
    expect(partial.missingProvenanceFields).toBe('tracePath');
    expect(partial.evidenceTrace).toBe('OBJ-1（对象实例）溯源路径缺失');
  });

  it('请求图谱增强但图存储不可用时降级并提示原因', async () => {
    const { controller } = await searchable();
    controller.setGraphEnhanced(true);
    const result = await controller.invoke('actKbSearch');
    expect(result.message).toBe(`检索完成：供应商，命中 1 条（普通 RAG）；已降级普通 RAG：${KB_GRAPH_PENDING_REASON}`);
    expect(controller.state().degraded).toBe(true);
    expect(controller.state().degradeReason).toBe(KB_GRAPH_PENDING_REASON);
  });

  it('图 provider 可用时走本体图谱增强且不降级', async () => {
    const fake = createFakeKnowledgeGateway({ graphAvailable: true });
    const seeded = seedIndexedKnowledgeBase(fake);
    const controller = await createSearchTestController(fake.gateway);
    controller.setKb(seeded.kb.kbCode);
    controller.setKeyword('供应商');
    controller.setGraphEnhanced(true);
    const result = await controller.invoke('actKbSearch');
    expect(result.message).toBe('检索完成：供应商，命中 1 条（本体图谱增强）');
    expect(controller.state().degraded).toBe(false);
  });

  it('必填前置：未选知识库与空关键词', async () => {
    const fake = createFakeKnowledgeGateway();
    const controller = await createSearchTestController(fake.gateway);
    expect((await controller.invoke('actKbSearch')).message).toBe('请先选择知识库');
    controller.setKb('KB-1');
    expect((await controller.invoke('actKbSearch')).message).toBe('检索关键词不能为空');
    controller.setKeyword('   ');
    expect((await controller.invoke('actKbSearch')).message).toBe('检索关键词不能为空');
  });

  it('返回条数必须是 1～50 的整数，文档类型走枚举校验', async () => {
    const { controller } = await searchable();
    expect(() => controller.setTopK(0)).toThrowError('返回条数必须是 1～50 的整数');
    expect(() => controller.setTopK(51)).toThrowError('返回条数必须是 1～50 的整数');
    expect(() => controller.setTopK(1.5)).toThrowError('返回条数必须是 1～50 的整数');
    controller.setTopK(3);
    expect(controller.state().topK).toBe(3);
    expect(() => controller.setDocType('蓝图')).toThrowError('文档类型取值不在模型枚举范围内');
    controller.setDocType('PDF');
    expect((await controller.invoke('actKbSearch')).message).toBe('检索完成：供应商，命中 0 条（普通 RAG）');
  });

  it('命中结果本地分页：翻页与改每页条数不再调用 Host', async () => {
    const fake = createFakeKnowledgeGateway();
    const seeded = seedIndexedKnowledgeBase(fake);
    for (const index of [2, 3]) {
      const uploaded = fake.gateway.uploadDocument({
        kbCode: seeded.kb.kbCode,
        docName: `供应商附录${index}`,
        docType: 'MARKDOWN',
        fileSource: `upload://appendix${index}.md`,
        fileSizeKb: 8,
        content: `供应商附录${index}正文`,
      });
      const queued = fake.gateway.triggerParse({ docCode: uploaded.document.docCode });
      fake.gateway.runParseTask({ parseTaskId: queued.task.parseTaskId });
    }
    const controller = await createSearchTestController(fake.gateway);
    controller.setKb(seeded.kb.kbCode);
    controller.setKeyword('供应商');
    controller.setTopK(10);
    const searched = await controller.invoke('actKbSearch');
    expect(searched.message).toBe('检索完成：供应商，命中 3 条（普通 RAG）');
    expect(controller.state().total).toBe(3);
    const callsAfterSearch = fake.calls.length;
    controller.setPageSize(2);
    expect(controller.state().totalPages).toBe(2);
    expect(controller.state().rows).toHaveLength(2);
    controller.gotoPage(2);
    expect(controller.state().rows).toHaveLength(1);
    expect(controller.state().page).toBe(2);
    controller.setPageSize(1);
    expect(controller.state().totalPages).toBe(3);
    expect(controller.state().page).toBe(1);
    expect(fake.calls.length).toBe(callsAfterSearch);
  });

  it('未检索就翻页时给出前置提示', async () => {
    const { controller } = await searchable();
    expect(() => controller.gotoPage(2)).toThrowError('请先执行检索');
    expect(() => controller.setPageSize(50)).toThrowError('请先执行检索');
  });

  it('未启用知识库的 Host 前置错误原样透传', async () => {
    const fake = createFakeKnowledgeGateway();
    const kb = fake.gateway.saveKnowledgeBase({ kbName: '草稿库' });
    const controller = await createSearchTestController(fake.gateway);
    controller.setKb(kb.kbCode);
    controller.setKeyword('供应商');
    expect(await controller.invoke('actKbSearch')).toMatchObject({
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '仅已启用的知识库可执行检索测试',
    });
  });

  it('权限不足与未知行动点', async () => {
    const denied = createFakeKnowledgeGateway({ permissions: [] });
    const controller = await createSearchTestController(denied.gateway);
    expect((await controller.invoke('actKbSearch')).message).toBe('缺少执行「知识检索测试」所需的权限');
    expect((await controller.invoke('actNotExist')).code).toBe(ERROR_CODES.NOT_FOUND);
  });
});
