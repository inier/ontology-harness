import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DomainError,
  ERROR_CODES,
  InMemoryEventSink,
  ONTOLOGY_RELEASE_INVALIDATED,
  REP01_COLUMN_LABELS,
  REP01_RESULT_COLUMNS,
  isDomainError,
  type AgentAppBindingPort,
  type InvalidateBindingsCommand,
  type InvalidateBindingsOutcome,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { OntologyApi } from './api/ontology-api.js';
import { createJsonFileStore } from './repository/json-file-store.js';

export interface SmokeStep {
  name: string;
  passed: boolean;
  detail: string;
}

export interface SmokeReport {
  steps: SmokeStep[];
  passedCount: number;
  failedCount: number;
  exitCode: number;
}

const ACTOR: ActorContext = { actorId: 'smoke-actor', roles: ['ROLE-01'] };

const ELEMENTS = [
  { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '供应商对象类型' },
  { elementType: '对象类型', elementKey: 'Material', elementName: '物料', definitionContent: '物料对象类型' },
  { elementType: '属性类型', elementKey: 'supplierName', elementName: '供应商名称', parentDefKey: 'Supplier', definitionContent: '供应商名称属性' },
  { elementType: '属性类型', elementKey: 'materialCode', elementName: '物料编码', parentDefKey: 'Material', definitionContent: '物料编码属性' },
  { elementType: '链接类型', elementKey: 'supplies', elementName: '供应关系', relatedDefKey: 'Supplier->Material', definitionContent: '供应商供应物料' },
  { elementType: '接口', elementKey: 'ISupplier', elementName: '供应商接口', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '供应商接口契约' },
  { elementType: '操作类型', elementKey: 'renameSupplier', elementName: '重命名供应商', parentDefKey: 'Supplier', relatedDefKey: 'supplierName', definitionContent: '写回供应商名称' },
  { elementType: '函数', elementKey: 'supplierLabel', elementName: '供应商标签', relatedDefKey: 'supplierName', definitionContent: '拼接供应商标签' },
] as const;

/** 端到端 smoke：真实断言每一步结果，任一步失败即返回非零退出码 */
export function runSmoke(): SmokeReport {
  const steps: SmokeStep[] = [];
  const check = (name: string, passed: boolean, detail: string): void => {
    steps.push({ name, passed, detail });
    console.log(`${passed ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
  };

  const dir = mkdtempSync(join(tmpdir(), 'ontology-harness-smoke-'));
  try {
    const store = createJsonFileStore(join(dir, 'ontology-harness.json'));
    const api = new OntologyApi(store);

    const model = api.createModel(ACTOR, {
      modelName: '供应链本体',
      businessDomain: '供应链',
      modelDescription: 'smoke 端到端模型',
    });
    check('FUNC-01 新建草稿', model.currentStatus === '草稿' && model.latestValidationResult === '未校验', `modelCode=${model.modelCode}`);

    const withElements = api.saveElements(ACTOR, {
      modelCode: model.modelCode,
      elementDefinitions: ELEMENTS.map((element) => ({ ...element })),
    });
    check('FUNC-01 维护六类元素', withElements.elementDefinitions.length === ELEMENTS.length, `elementCount=${withElements.elementDefinitions.length}`);

    const validation = api.validateModel(ACTOR, { modelCode: model.modelCode });
    check(
      'FUNC-02 校验通过',
      validation.validationConclusion === '通过' && validation.passedCheckItems === validation.totalCheckItems,
      `${validation.passedCheckItems}/${validation.totalCheckItems}`,
    );

    const published = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    const entriesV1 = store.entries.list().filter((entry) => entry.releaseCode === published.release.releaseCode);
    check(
      'FUNC-03 发布 v1.0 并登记语义条目',
      published.release.releaseStatus === '可用' &&
        published.model.currentStatus === '已发布' &&
        entriesV1.length === ELEMENTS.length &&
        entriesV1.every((entry) => entry.entryStatus === '有效'),
      `releaseCode=${published.release.releaseCode} entries=${entriesV1.length}`,
    );

    let duplicateRejected = false;
    let duplicateCode = '';
    try {
      api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.0' });
    } catch (error) {
      duplicateRejected = isDomainError(error) && error.code === ERROR_CODES.INV_04;
      duplicateCode = isDomainError(error) ? error.code : String(error);
    }
    const afterDuplicate = store.models.list().find((item) => item.modelCode === model.modelCode);
    check(
      'INV-04 重复版本号拒绝且事务回滚',
      duplicateRejected && afterDuplicate?.currentVersionNo === 'v1.0',
      `code=${duplicateCode} currentVersionNo=${afterDuplicate?.currentVersionNo ?? 'null'}`,
    );

    const offline = api.transitionRelease(ACTOR, { releaseCode: published.release.releaseCode, action: '下线' });
    const entriesAfterOffline = store.entries.list().filter((entry) => entry.releaseCode === published.release.releaseCode);
    check(
      'FUNC-27 下线 v1.0 并失效语义条目',
      offline.releaseStatus === '已停用' && entriesAfterOffline.every((entry) => entry.entryStatus === '失效'),
      `invalidated=${offline.invalidatedEntryCount}`,
    );

    const publishedV11 = api.publishModel(ACTOR, { modelCode: model.modelCode, releaseVersionNo: 'v1.1' });
    check('FUNC-03 再发布 v1.1', publishedV11.release.releaseStatus === '可用', `releaseCode=${publishedV11.release.releaseCode}`);

    const archived = api.archiveModel(ACTOR, { modelCode: model.modelCode });
    const releases = store.releases.list().filter((release) => release.modelCode === model.modelCode);
    const allEntries = store.entries.list().filter((entry) => entry.modelCode === model.modelCode);
    check(
      'FUNC-04 归档模型联动归档全部版本',
      archived.model.currentStatus === '已归档' &&
        releases.every((release) => release.releaseStatus === '已归档') &&
        allEntries.every((entry) => entry.entryStatus === '失效'),
      `archivedReleases=${archived.archivedReleaseCodes.length} invalidated=${archived.invalidatedEntryCount}`,
    );

    const query = api.queryAssetList(ACTOR, { businessDomain: '供应链', page: 1, pageSize: 20 });
    const row = query.rows.find((item) => item.modelCode === model.modelCode);
    check(
      'Q-01/REP-01 资产清单查询',
      query.columns.length === REP01_RESULT_COLUMNS.length &&
        row !== undefined &&
        row.elementCount === ELEMENTS.length &&
        row.releaseCount === 2 &&
        row.currentStatus === '已归档',
      `columns=${query.columns.join(',')} total=${query.total} elementCount=${row?.elementCount ?? -1} releaseCount=${row?.releaseCount ?? -1}`,
    );

    const draft = api.createModel(ACTOR, { modelName: '待删除草稿', businessDomain: '供应链' });
    const deleted = api.deleteDraft(ACTOR, { modelCode: draft.modelCode });
    const stillListed = store.models.list().some((item) => item.modelCode === draft.modelCode);
    const logicallyDeleted = store.models.listAll().find((item) => item.modelCode === draft.modelCode)?.flag === 1;
    check(
      'FUNC-28 删除草稿逻辑删除',
      !stillListed && logicallyDeleted && deleted.modelCode === draft.modelCode,
      `flag=1=${logicallyDeleted} visible=${stillListed}`,
    );

    const reloaded = createJsonFileStore(join(dir, 'ontology-harness.json'));
    check(
      'JSON 文件仓储持久化往返',
      reloaded.models.list().some((item) => item.modelCode === model.modelCode) &&
        reloaded.releases.list().length === 2,
      `models=${reloaded.models.list().length} releases=${reloaded.releases.list().length}`,
    );

    const keywordModel = api.createModel(ACTOR, { modelName: '关键词口径本体', businessDomain: '供应链' });
    const byName = api.queryAssetList(ACTOR, { modelKeyword: '关键词口径', page: 1, pageSize: 20 });
    const byCode = api.queryAssetList(ACTOR, { modelKeyword: keywordModel.modelCode, page: 1, pageSize: 20 });
    const byMiss = api.queryAssetList(ACTOR, { modelKeyword: '不存在的关键词', page: 1, pageSize: 20 });
    check(
      'REP-01 OPEN-01 关键词同时匹配名称与编码',
      byName.rows.some((item) => item.modelCode === keywordModel.modelCode) &&
        byCode.rows.some((item) => item.modelCode === keywordModel.modelCode) &&
        byMiss.total === 0,
      `byName=${byName.total} byCode=${byCode.total} byMiss=${byMiss.total}`,
    );

    const failedValidation = api.validateModel(ACTOR, { modelCode: keywordModel.modelCode });
    check(
      'FUNC-02 空元素模型校验不通过',
      failedValidation.validationConclusion === '不通过' &&
        failedValidation.passedCheckItems < failedValidation.totalCheckItems,
      `${failedValidation.passedCheckItems}/${failedValidation.totalCheckItems}`,
    );

    const releaseModel = api.createModel(ACTOR, {
      modelName: '发布时间口径本体',
      businessDomain: '供应链',
      elementDefinitions: ELEMENTS.map((element) => ({ ...element })),
    });
    api.validateModel(ACTOR, { modelCode: releaseModel.modelCode });
    const releaseV2 = api.publishModel(ACTOR, { modelCode: releaseModel.modelCode, releaseVersionNo: 'v2.0' });
    const wideRange = api.queryAssetList(ACTOR, {
      releasedFrom: '2000-01-01T00:00:00.000Z',
      releasedTo: '2999-12-31T23:59:59.999Z',
      page: 1,
      pageSize: 20,
    });
    const pastRange = api.queryAssetList(ACTOR, { releasedTo: '2000-01-01T00:00:00.000Z', page: 1, pageSize: 20 });
    check(
      'REP-01 OPEN-02 最近发布时间范围过滤',
      wideRange.rows.some((item) => item.modelCode === releaseModel.modelCode) &&
        !wideRange.rows.some((item) => item.modelCode === keywordModel.modelCode) &&
        pastRange.total === 0,
      `wide=${wideRange.total} past=${pastRange.total}`,
    );

    const allModels = store.models.list();
    const paged = api.queryAssetList(ACTOR, { page: 1, pageSize: 1 });
    const expectedPublished = allModels.filter((item) => item.currentStatus === '已发布').length;
    const expectedFailed = allModels.filter((item) => item.latestValidationResult === '不通过').length;
    check(
      'REP-01 OPEN-03 顶部汇总基于过滤后全量结果集',
      paged.rows.length === 1 &&
        paged.total === allModels.length &&
        paged.summary.totalModels === allModels.length &&
        paged.summary.publishedModels === expectedPublished &&
        paged.summary.validationFailedModels === expectedFailed,
      `totalModels=${paged.summary.totalModels} published=${paged.summary.publishedModels} failed=${paged.summary.validationFailedModels}`,
    );

    const csv = api.exportAssetList(ACTOR, { format: 'CSV', page: 1, pageSize: 1 });
    const xlsx = api.exportAssetList(ACTOR, { format: 'XLSX', page: 1, pageSize: 1 });
    const csvText = Buffer.from(csv.content).toString('utf8');
    let badFormatCode = '';
    try {
      api.exportAssetList(ACTOR, { format: 'PDF' as never, page: 1, pageSize: 1 });
    } catch (error) {
      badFormatCode = isDomainError(error) ? error.code : String(error);
    }
    check(
      'REP-01 OPEN-04 CSV/XLSX 导出过滤后全量结果集',
      csv.rowCount === allModels.length &&
        xlsx.rowCount === allModels.length &&
        csv.content[0] === 0xef && csv.content[1] === 0xbb && csv.content[2] === 0xbf &&
        csvText.includes(REP01_COLUMN_LABELS.modelCode) &&
        csvText.includes('发布时间口径本体') &&
        xlsx.content[0] === 0x50 && xlsx.content[1] === 0x4b &&
        csv.fileName.endsWith('.csv') && xlsx.fileName.endsWith('.xlsx') &&
        badFormatCode === ERROR_CODES.INVALID_QUERY_PARAM,
      `csvRows=${csv.rowCount} xlsxRows=${xlsx.rowCount} badFormat=${badFormatCode}`,
    );

    const modelsPage = api.listModels(ACTOR, { page: 1, pageSize: 20 });
    const detail = api.getModelDetail(ACTOR, { modelCode: releaseModel.modelCode });
    const releasesPage = api.listReleases(ACTOR, { modelCode: releaseModel.modelCode, page: 1, pageSize: 20 });
    check(
      'UI 支撑读接口 listModels/getModelDetail/listReleases',
      modelsPage.rows.some((item) => item.modelCode === releaseModel.modelCode) &&
        detail.modelName === '发布时间口径本体' &&
        detail.elementDefinitions.length === ELEMENTS.length &&
        releasesPage.total === 1 &&
        releasesPage.rows[0]?.releaseVersionNo === 'v2.0',
      `models=${modelsPage.total} elements=${detail.elementDefinitions.length} releases=${releasesPage.total}`,
    );

    const sink = new InMemoryEventSink();
    const eventApi = new OntologyApi(store, sink);
    const offlineV2 = eventApi.transitionRelease(ACTOR, { releaseCode: releaseV2.release.releaseCode, action: '下线' });
    const invalidatedEvents = sink.events.filter((event) => event.releaseCode === releaseV2.release.releaseCode);
    check(
      'B-06 默认端口发出 ONTOLOGY_RELEASE_INVALIDATED 事件',
      offlineV2.releaseStatus === '已停用' &&
        invalidatedEvents.length === 1 &&
        invalidatedEvents[0]?.eventName === ONTOLOGY_RELEASE_INVALIDATED &&
        invalidatedEvents[0]?.behaviorRef === 'B-06' &&
        invalidatedEvents[0]?.triggeredBy === 'FUNC-27',
      `events=${sink.events.length} status=${offlineV2.releaseStatus}`,
    );

    const failingPort: AgentAppBindingPort = {
      invalidateBindings(command: InvalidateBindingsCommand): InvalidateBindingsOutcome {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, 'Agent 应用域绑定失效失败', {
          releaseCode: command.releaseCode,
        });
      },
    };
    const guardedApi = new OntologyApi(store, new InMemoryEventSink(), failingPort);
    let portRejected = false;
    try {
      guardedApi.transitionRelease(ACTOR, { releaseCode: releaseV2.release.releaseCode, action: '归档' });
    } catch {
      portRejected = true;
    }
    const afterPortFailure = store.releases.list().find((item) => item.releaseCode === releaseV2.release.releaseCode);
    check(
      'B-06 端口失败整体回滚',
      portRejected && afterPortFailure?.releaseStatus === '已停用',
      `rejected=${portRejected} status=${afterPortFailure?.releaseStatus ?? 'null'}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  console.log(`smoke 汇总：${passedCount}/${steps.length} 通过，exitCode=${exitCode}`);
  return { steps, passedCount, failedCount, exitCode };
}