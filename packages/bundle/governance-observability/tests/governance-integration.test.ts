import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  GOVERNANCE_SOURCE_REF,
  InMemoryEventSink,
  REP_SUPP_S9_SOURCE_REF,
  type CordisContextLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  GOVERNANCE_SERVICE_KEY,
  createGovernancePlugin,
  createMemoryGovernanceStore,
  type GovernanceApi,
  type GovernancePluginConfig,
} from '@ontology-harness/governance-observability';
import {
  KNOWLEDGE_SERVICE_KEY,
  KnowledgeFreshnessAdapter,
  createKnowledgePlugin,
  createMemoryKnowledgeStore,
  type KnowledgeApi,
} from '@ontology-harness/knowledge-base';
import {
  GovernanceOntologyReadAdapter,
  OntologyApi,
  PublishedReleaseExtractionSchemaAdapter,
  createMemoryStore,
  type ElementInput,
} from '@ontology-harness/ontology-modeling';

const GOV_ADMIN = {
  actorId: 'bundle-gov-admin',
  roles: ['ROLE-02'],
  now: '2099-01-01T00:00:00.000Z',
};
const GOV_GUEST = { actorId: 'bundle-guest', roles: [] };
const ONTOLOGY_ACTOR = {
  actorId: 'bundle-ontology',
  roles: ['ROLE-01'],
  now: '2026-01-01T00:00:00.000Z',
};
const KB_ADMIN = {
  actorId: 'bundle-kb-admin',
  roles: ['ROLE-02'],
  now: '2026-01-01T00:00:00.000Z',
};
const KB_INDEXER = {
  actorId: 'bundle-kb-indexer',
  roles: ['ROLE-AUTO-02'],
  now: '2026-01-01T00:05:00.000Z',
};

const VERIFY_NOW = '2099-01-01T00:00:00.000Z';
const DASH_NOW = '2099-01-05T00:00:00.000Z';
const SCAN_FRESH_NOW = '2099-01-10T00:00:00.000Z';
const SCAN_EXPIRED_NOW = '2099-06-01T00:00:00.000Z';
const REFRESH_NOW = '2099-06-01T01:00:00.000Z';
const RUN_NOW = '2099-06-01T02:00:00.000Z';

const VALID_ELEMENTS: ElementInput[] = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签' },
];

const ANNOTATED_CONTENT = [
  '供应链知识库正文。',
  '[对象] Supplier | ACME | supplierName=ACME 公司',
  '[对象] Material | 螺栓 | materialCode=M-001',
  '[链接] supplies | Supplier:ACME -> Material:螺栓',
].join('\n');

function applyGovernancePlugin(config: GovernancePluginConfig = {}) {
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const ctx = {
    provide(name: string, service: unknown) {
      provided.set(name, service);
    },
    tools: { register: (tool: ToolDefinitionLike) => tools.push(tool) },
    logger: { info() {} },
  } as unknown as CordisContextLike;
  createGovernancePlugin(config).apply(ctx);
  const api = provided.get(GOVERNANCE_SERVICE_KEY);
  expect(api).toBeDefined();
  return { api: api as GovernanceApi, provided, tools };
}

function createKnowledgeApiWith(ontologyStore: ReturnType<typeof createMemoryStore>): KnowledgeApi {
  const provided = new Map<string, unknown>();
  const ctx = {
    provide(name: string, service: unknown) {
      provided.set(name, service);
    },
    logger: { info() {} },
  } as unknown as CordisContextLike;
  createKnowledgePlugin({
    store: createMemoryKnowledgeStore(),
    credentialSecret: 'bundle-integration-secret',
    extractionSchemaPort: new PublishedReleaseExtractionSchemaAdapter(ontologyStore),
  }).apply(ctx);
  const api = provided.get(KNOWLEDGE_SERVICE_KEY);
  expect(api).toBeDefined();
  return api as KnowledgeApi;
}

function domainErrorOf(action: () => unknown): { code?: string; message?: string } {
  try {
    action();
  } catch (error) {
    const record = error as { code?: string; message?: string };
    return { code: record.code, message: record.message };
  }
  return {};
}

describe('治理观测组合包集成：D1/D2 共享端口 + 保鲜刷新 + REP-SUPP-S9 导出', () => {
  it('真实装配 D1/D2 适配器：指标重算、权限拦截、扫描到期、刷新回写新鲜与报表导出', () => {
    const ontologyStore = createMemoryStore();
    const ontologyApi = new OntologyApi(ontologyStore, new InMemoryEventSink());
    const model = ontologyApi.createModel(ONTOLOGY_ACTOR, {
      modelName: '供应链本体',
      businessDomain: '供应链',
      elementDefinitions: VALID_ELEMENTS,
    });
    ontologyApi.validateModel(ONTOLOGY_ACTOR, { modelCode: model.modelCode });
    const published = ontologyApi.publishModel(ONTOLOGY_ACTOR, {
      modelCode: model.modelCode,
      releaseVersionNo: 'v1.0',
    });

    const kbApi = createKnowledgeApiWith(ontologyStore);
    const kb = kbApi.saveKnowledgeBase(KB_ADMIN, {
      kbName: '供应链知识库',
      ontologyEnabled: '启用',
      ontologyModelCode: model.modelCode,
    });
    kbApi.toggleKnowledgeBase(KB_ADMIN, { kbCode: kb.kbCode, action: '启用' });
    const uploaded = kbApi.uploadDocument(KB_ADMIN, {
      kbCode: kb.kbCode,
      docName: '供应链说明.pdf',
      docType: 'PDF',
      fileSource: 'local/supply.pdf',
      fileSizeKb: 8,
      content: ANNOTATED_CONTENT,
    });
    const docCode = uploaded.document.docCode;
    const triggered = kbApi.triggerParse(KB_ADMIN, { docCode });
    const parsed = kbApi.runParseTask(KB_INDEXER, { parseTaskId: triggered.task.parseTaskId });
    expect(parsed.document.docStatus).toBe('已索引');
    expect(parsed.extractionTask?.taskStatus).toBe('成功');

    const verified = kbApi.verifyFreshness(KB_ADMIN, { docCode, now: VERIFY_NOW });
    expect(verified.verifiedCount).toBeGreaterThanOrEqual(5);

    const { api, tools } = applyGovernancePlugin({
      store: createMemoryGovernanceStore(),
      ontologyPort: new GovernanceOntologyReadAdapter(ontologyStore),
      freshnessPort: new KnowledgeFreshnessAdapter(kbApi),
    });
    expect(tools).toHaveLength(6);

    const listedBefore = api.listFreshnessAssets(GOV_ADMIN, { page: 1, pageSize: 100 });
    expect(listedBefore.total).toBeGreaterThanOrEqual(verified.verifiedCount);
    const listedDoc = listedBefore.rows.find(
      (row) => row.assetType === '文档' && row.assetId === docCode,
    );
    expect(listedDoc).toMatchObject({
      assetType: '文档',
      assetId: docCode,
      assetName: '供应链说明.pdf',
      kbCode: kb.kbCode,
      status: '新鲜',
      lastVerifiedAt: VERIFY_NOW,
      verifiedAtCaliber: 'lastVerifiedAt',
      missingData: false,
    });

    const dashboard = api.getGovernanceDashboard(GOV_ADMIN, { now: DASH_NOW });
    expect(dashboard.generatedAt).toBe(DASH_NOW);
    expect(dashboard.sourceRef).toBe(GOVERNANCE_SOURCE_REF);
    expect(dashboard.metrics.ontologyScale).toMatchObject({
      metricId: 'ontology-scale',
      value: 1,
      modelCount: 1,
      publishedModelCount: 1,
      archivedModelCount: 0,
      elementCount: 8,
      availableReleaseCount: 1,
      implementedInSlice: true,
    });
    expect(dashboard.metrics.ontologyScale.degradationReason).toBeUndefined();
    expect(dashboard.metrics.confidenceDistribution).toMatchObject({
      metricId: 'confidence-distribution',
      value: 3,
      totalLabeled: 3,
      unlabeledCount: 0,
      implementedInSlice: true,
    });
    expect(
      dashboard.metrics.confidenceDistribution.buckets.find((bucket) => bucket.bucket === '=1'),
    ).toEqual({ bucket: '=1', count: 3, ratio: 1 });
    expect(dashboard.metrics.freshness).toMatchObject({
      metricId: 'freshness',
      value: 0,
      totalAssets: listedBefore.total,
      labeledAssets: verified.verifiedCount,
      freshCount: verified.verifiedCount,
      pendingCount: 0,
      expiredCount: 0,
      unlabeledCount: listedBefore.total - verified.verifiedCount,
      staleRatio: 0,
      pendingRefreshTaskCount: 0,
      implementedInSlice: true,
    });
    expect(dashboard.metrics.interception).toMatchObject({
      metricId: 'interception',
      value: 0,
      refusalCount: 0,
      unauthorizedCount: 0,
      refusalImplemented: false,
      unauthorizedImplemented: true,
      implementedInSlice: true,
      degradationReason: 'D4 拒答策略端口未装配，拒答次数按 0 降级',
    });
    expect(dashboard.metrics.pendingGaps).toMatchObject({
      metricId: 'pending-gaps',
      value: 0,
      pendingCorrectionMemoryCount: 0,
      staleAssetCount: 0,
      validationFailureCount: 0,
      implementedInSlice: true,
    });
    expect(dashboard.metrics.pendingGaps.degradationReason).toBeUndefined();
    expect(dashboard.metrics.versionDrift).toMatchObject({
      metricId: 'version-drift',
      value: 0,
      driftedAssetCount: 0,
      basisAssetCount: 3,
      driftRatio: 0,
      affectedAppCount: 0,
      appBindingImplemented: false,
      implementedInSlice: true,
      degradationReason: 'D4 应用能力绑定端口未装配，受影响应用数按 0 降级',
    });
    expect(dashboard.notes).toContain(
      '拦截指标降级：D4 拒答策略端口未装配，拒答次数按 0 降级',
    );
    expect(dashboard.notes).toContain(
      '版本漂移受影响应用降级：D4 应用能力绑定端口未装配，受影响应用数按 0 降级',
    );

    const denied = domainErrorOf(() => api.listFreshnessAssets(GOV_GUEST));
    expect(denied.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    const afterDenied = api.getGovernanceDashboard(GOV_ADMIN, { now: DASH_NOW });
    expect(afterDenied.metrics.interception).toMatchObject({
      value: 1,
      unauthorizedCount: 1,
      refusalCount: 0,
    });

    const freshScan = api.scanFreshness(GOV_ADMIN, { now: SCAN_FRESH_NOW });
    expect(freshScan).toMatchObject({
      scannedAt: SCAN_FRESH_NOW,
      scannedCount: listedBefore.total,
      freshCount: verified.verifiedCount,
      pendingCount: 0,
      expiredCount: 0,
      unlabeledCount: listedBefore.total - verified.verifiedCount,
      updatedAssetIds: [],
    });

    const expiredScan = api.scanFreshness(GOV_ADMIN, { now: SCAN_EXPIRED_NOW });
    expect(expiredScan).toMatchObject({
      scannedAt: SCAN_EXPIRED_NOW,
      scannedCount: listedBefore.total,
      freshCount: 0,
      pendingCount: 0,
      expiredCount: verified.verifiedCount,
      unlabeledCount: listedBefore.total - verified.verifiedCount,
    });
    expect(expiredScan.updatedAssetIds).toHaveLength(verified.verifiedCount);

    const expiredDashboard = api.getGovernanceDashboard(GOV_ADMIN, { now: SCAN_EXPIRED_NOW });
    expect(expiredDashboard.metrics.freshness).toMatchObject({
      value: 1,
      labeledAssets: verified.verifiedCount,
      freshCount: 0,
      expiredCount: verified.verifiedCount,
      staleRatio: 1,
    });
    expect(expiredDashboard.metrics.pendingGaps).toMatchObject({
      value: verified.verifiedCount,
      staleAssetCount: verified.verifiedCount,
      pendingCorrectionMemoryCount: 0,
      validationFailureCount: 0,
    });

    const queued = api.refreshFreshness(GOV_ADMIN, {
      docCode,
      triggerType: '到期',
      now: REFRESH_NOW,
    });
    expect(queued.status).toBe('待刷新');
    expect(queued.task.refreshScope).toBe('重新抽取');
    expect(queued.task.taskStatus).toBe('待执行');
    expect(queued.task.triggerType).toBe('到期');
    expect(queued.affectedAssetCount).toBe(verified.verifiedCount);
    expect(queued.task.assetIds).toHaveLength(verified.verifiedCount);

    const ran = api.runRefreshTasks(GOV_ADMIN, {
      refreshTaskId: queued.task.refreshTaskId,
      now: RUN_NOW,
    });
    expect(ran).toMatchObject({ failedCount: 0, skippedCount: 0, refreshedCount: 1 });
    expect(ran.tasks).toHaveLength(1);
    expect(ran.tasks[0]?.taskStatus).toBe('成功');

    const listedAfter = api.listFreshnessAssets(GOV_ADMIN, { page: 1, pageSize: 100 });
    const refreshedDoc = listedAfter.rows.find(
      (row) => row.assetType === '文档' && row.assetId === docCode,
    );
    expect(refreshedDoc).toMatchObject({
      status: '新鲜',
      lastVerifiedAt: RUN_NOW,
      ontologyReleaseId: published.release.releaseCode,
    });
    expect(refreshedDoc?.schemaDigest).toMatch(/^[0-9a-f]{64}$/);

    const csv01 = api.exportGovernanceReport(GOV_ADMIN, {
      reportId: 'REP-SUPP-S9-01',
      format: 'CSV',
      now: DASH_NOW,
    });
    expect(csv01).toMatchObject({
      reportId: 'REP-SUPP-S9-01',
      reportName: '治理总览',
      format: 'CSV',
      fileName: 'REP-SUPP-S9-01.csv',
      mimeType: 'text/csv;charset=utf-8',
      rowCount: 6,
      sourceRef: REP_SUPP_S9_SOURCE_REF,
      generatedAt: DASH_NOW,
    });
    const csv01Bytes = Buffer.from(csv01.contentBase64, 'base64');
    expect(csv01.byteLength).toBe(csv01Bytes.length);
    const csv01Text = csv01Bytes.toString('utf8');
    expect(csv01Text.charCodeAt(0)).toBe(0xfeff);
    expect(csv01Text).toContain('指标标识,指标名称,指标值,计算公式,数据路径,本切片已实现,降级说明\r\n');
    expect(csv01Text).toContain('ontology-scale');
    expect(csv01Text).toContain('interception');

    const xlsx01 = api.exportGovernanceReport(GOV_ADMIN, {
      reportId: 'REP-SUPP-S9-01',
      format: 'XLSX',
      now: DASH_NOW,
    });
    expect(xlsx01).toMatchObject({
      reportId: 'REP-SUPP-S9-01',
      reportName: '治理总览',
      format: 'XLSX',
      fileName: 'REP-SUPP-S9-01.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      rowCount: 6,
      sourceRef: REP_SUPP_S9_SOURCE_REF,
      generatedAt: DASH_NOW,
    });
    const xlsxBytes = Buffer.from(xlsx01.contentBase64, 'base64');
    expect(xlsx01.byteLength).toBe(xlsxBytes.length);
    expect(xlsxBytes.subarray(0, 2).toString('latin1')).toBe('PK');

    const csv02 = api.exportGovernanceReport(GOV_ADMIN, {
      reportId: 'REP-SUPP-S9-02',
      format: 'CSV',
      now: DASH_NOW,
    });
    expect(csv02).toMatchObject({
      reportId: 'REP-SUPP-S9-02',
      reportName: '知识保鲜清单',
      format: 'CSV',
      fileName: 'REP-SUPP-S9-02.csv',
      mimeType: 'text/csv;charset=utf-8',
      rowCount: listedAfter.total,
      sourceRef: REP_SUPP_S9_SOURCE_REF,
      generatedAt: DASH_NOW,
    });
    const csv02Bytes = Buffer.from(csv02.contentBase64, 'base64');
    expect(csv02.byteLength).toBe(csv02Bytes.length);
    const csv02Text = csv02Bytes.toString('utf8');
    expect(csv02Text.charCodeAt(0)).toBe(0xfeff);
    expect(csv02Text).toContain(
      '资产类型,资产标识,资产名称,知识库编码,文档编码,保鲜状态,最近校验时间,生效校验时间,校验时间口径,保鲜有效期(天),失鲜原因,刷新任务号,本体发布编码,Schema 摘要\r\n',
    );
    expect(csv02Text).toContain(docCode);
  });
});

describe('治理观测组合包集成：纠错记忆确定性复用与 JSON 仓储跨实例重载', () => {
  it('保存/查询/复用/停用/导出后经文件重载恢复，停用记忆不再参与检索', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gov-bundle-'));
    const file = join(dir, 'governance-observability.json');
    try {
      const first = applyGovernancePlugin({ dataFile: file });
      const saved = first.api.saveCorrectionMemory(GOV_ADMIN, {
        question: 'ACME 供应商所在城市',
        wrongAnswer: '北京',
        correction: '上海',
        memoryType: '纠错',
        memoryStatus: '生效',
        ontologyReleaseId: 'REL-1',
        schemaDigest: 'digest-1',
      });
      expect(saved).toMatchObject({
        memoryId: 'CM-0001',
        question: 'ACME 供应商所在城市',
        wrongAnswer: '北京',
        correction: '上海',
        memoryType: '纠错',
        memoryStatus: '生效',
        ontologyReleaseId: 'REL-1',
        schemaDigest: 'digest-1',
        submitterId: 'bundle-gov-admin',
        submitterRole: 'ROLE-02',
        reuseCount: 0,
        createdAt: '2099-01-01T00:00:00.000Z',
        updatedAt: '2099-01-01T00:00:00.000Z',
      });
      const refused = first.api.saveCorrectionMemory(GOV_ADMIN, {
        question: '内部薪酬数据是多少',
        wrongAnswer: '不对外',
        correction: '按权限策略拒答',
        memoryType: '拒答',
        memoryStatus: '生效',
      });
      expect(refused.memoryId).toBe('CM-0002');

      const keywordList = first.api.listCorrectionMemories(GOV_ADMIN, {
        keyword: 'ACME',
        page: 1,
        pageSize: 20,
      });
      expect(keywordList.total).toBe(1);
      expect(keywordList.rows[0]?.memoryId).toBe(saved.memoryId);
      expect(
        first.api.listCorrectionMemories(GOV_ADMIN, { memoryType: '拒答' }).total,
      ).toBe(1);
      expect(
        first.api.listCorrectionMemories(GOV_ADMIN, { memoryStatus: '待复核' }).total,
      ).toBe(0);

      const port = first.api.correctionReusePort();
      expect(port.retrieve('ACME 供应商所在城市').map((hit) => hit.memory.memoryId)).toEqual([
        saved.memoryId,
      ]);
      expect(port.evaluateReuse('ACME 供应商所在城市')).toMatchObject({
        action: '采用纠错',
        answerHint: '上海',
      });
      expect(port.evaluateReuse('完全无关的问题')).toMatchObject({ action: '无命中' });

      const decision = first.api.reuseCorrectionMemory(GOV_ADMIN, {
        question: 'ACME 供应商所在城市',
      });
      expect(decision).toMatchObject({
        question: 'ACME 供应商所在城市',
        action: '采用纠错',
        answerHint: '上海',
        reason: '命中纠错记忆 CM-0001（重叠分 2），采用纠正结果',
      });
      expect(decision.hit?.memory.memoryId).toBe(saved.memoryId);
      expect(decision.hit?.score).toBe(2);
      expect(decision.hit?.matchedTokens).toEqual(['acme', '供应商所在城市']);

      const refusedDecision = first.api.reuseCorrectionMemory(GOV_ADMIN, {
        question: '内部薪酬数据是多少',
      });
      expect(refusedDecision).toMatchObject({
        action: '触发拒答',
        answerHint: '按权限策略拒答',
        reason: '命中拒答记忆 CM-0002（重叠分 1），触发拒答',
      });

      const afterReuse = first.api.listCorrectionMemories(GOV_ADMIN, { keyword: 'ACME' });
      expect(afterReuse.rows[0]).toMatchObject({
        memoryId: saved.memoryId,
        reuseCount: 1,
        lastReusedAt: '2099-01-01T00:00:00.000Z',
      });

      const voided = first.api.voidCorrectionMemory(GOV_ADMIN, { memoryId: refused.memoryId });
      expect(voided).toMatchObject({ memoryId: refused.memoryId, memoryStatus: '停用' });
      const afterVoidDecision = first.api.reuseCorrectionMemory(GOV_ADMIN, {
        question: '内部薪酬数据是多少',
      });
      expect(afterVoidDecision.action).toBe('无命中');
      expect(afterVoidDecision.hit).toBeUndefined();

      const csv03 = first.api.exportGovernanceReport(GOV_ADMIN, {
        reportId: 'REP-SUPP-S9-03',
        format: 'CSV',
        now: '2099-01-01T00:00:00.000Z',
      });
      expect(csv03).toMatchObject({
        reportId: 'REP-SUPP-S9-03',
        reportName: '纠错记忆台账',
        format: 'CSV',
        fileName: 'REP-SUPP-S9-03.csv',
        mimeType: 'text/csv;charset=utf-8',
        rowCount: 2,
        sourceRef: REP_SUPP_S9_SOURCE_REF,
        generatedAt: '2099-01-01T00:00:00.000Z',
      });
      const csv03Bytes = Buffer.from(csv03.contentBase64, 'base64');
      expect(csv03.byteLength).toBe(csv03Bytes.length);
      const csv03Text = csv03Bytes.toString('utf8');
      expect(csv03Text.charCodeAt(0)).toBe(0xfeff);
      expect(csv03Text).toContain(
        '记忆标识,问题,错误答案,纠正结果,记忆类型,记忆状态,本体发布编码,Schema 摘要,来源文档,来源分块,提交人,提交角色,复用次数,最近复用时间,创建时间,更新时间\r\n',
      );
      expect(csv03Text).toContain('CM-0001');
      expect(csv03Text).toContain('上海');

      expect(existsSync(file)).toBe(true);

      const reloaded = applyGovernancePlugin({ dataFile: file });
      const reloadedRows = reloaded.api.listCorrectionMemories(GOV_ADMIN, {
        page: 1,
        pageSize: 20,
      });
      expect(reloadedRows.total).toBe(2);
      expect(
        reloadedRows.rows.find((row) => row.memoryId === saved.memoryId),
      ).toMatchObject({
        question: 'ACME 供应商所在城市',
        correction: '上海',
        reuseCount: 1,
        lastReusedAt: '2099-01-01T00:00:00.000Z',
      });
      expect(
        reloadedRows.rows.find((row) => row.memoryId === refused.memoryId)?.memoryStatus,
      ).toBe('停用');
      expect(reloaded.api.correctionReusePort().retrieve('内部薪酬数据是多少')).toEqual([]);
      expect(
        reloaded.api.correctionReusePort().retrieve('ACME 供应商所在城市').map((hit) => hit.memory.memoryId),
      ).toEqual([saved.memoryId]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
