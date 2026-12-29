import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_CODES, REP01_RESULT_COLUMNS, isDomainError } from '@ontology-harness/contracts';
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const passedCount = steps.filter((step) => step.passed).length;
  const failedCount = steps.length - passedCount;
  const exitCode = failedCount === 0 ? 0 : 1;
  console.log(`smoke 汇总：${passedCount}/${steps.length} 通过，exitCode=${exitCode}`);
  return { steps, passedCount, failedCount, exitCode };
}