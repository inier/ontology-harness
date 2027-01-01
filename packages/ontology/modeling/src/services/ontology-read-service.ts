import type {
  OntologyElementView,
  OntologyModelView,
  OntologyReleaseView,
  PagedView,
} from '@ontology-harness/contracts';
import type { ListReleasesInput, ModelDetailInput, PageInput } from '../dtos/index.js';
import {
  activeElements,
  type OntologyElementDefinition,
  type OntologyModelRecord,
} from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';
import { normalizePage, requireModel } from './support.js';

/**
 * UI 支撑读接口（工单交付物 2 授权，不新增 M2 行为编号）：
 * listModels → MU S01 grdList / S03 pslModel 候选；
 * getModelDetail → MU S02 主表三属性 + grdElements 从表；
 * listReleases → MU S03 grdList。
 * 只返回 flag=0 记录，排序沿用 REP-01 的 updatedAt DESC + 业务编码 ASC。
 */
export class OntologyReadService {
  constructor(private readonly store: OntologyStore) {}

  listModels(input: PageInput = {}): PagedView<OntologyModelView> {
    const { page, pageSize } = normalizePage(input);
    const sorted = [...this.store.models.list()].sort((left, right) => {
      const byUpdated = right.updatedAt.localeCompare(left.updatedAt);
      return byUpdated !== 0 ? byUpdated : left.modelCode.localeCompare(right.modelCode);
    });
    return paginate(sorted.map(toModelView), page, pageSize);
  }

  getModelDetail(input: ModelDetailInput): OntologyModelView {
    return toModelView(requireModel(this.store, input.modelCode));
  }

  listReleases(input: ListReleasesInput = {}): PagedView<OntologyReleaseView> {
    const { page, pageSize } = normalizePage(input);
    const modelNames = new Map(
      this.store.models.list().map((model) => [model.modelCode, model.modelName]),
    );
    const releases = this.store.releases
      .list()
      .filter((release) => input.modelCode === undefined || release.modelCode === input.modelCode);
    const sorted = [...releases].sort((left, right) => {
      const byTime = right.releaseTime.localeCompare(left.releaseTime);
      return byTime !== 0 ? byTime : left.releaseCode.localeCompare(right.releaseCode);
    });
    const rows = sorted.map((release) => toReleaseView(release, modelNames.get(release.modelCode) ?? ''));
    return paginate(rows, page, pageSize);
  }
}

export function toModelView(model: OntologyModelRecord): OntologyModelView {
  return {
    modelCode: model.modelCode,
    modelName: model.modelName,
    businessDomain: model.businessDomain,
    modelDescription: model.modelDescription,
    currentStatus: model.currentStatus,
    currentVersionNo: model.currentVersionNo,
    latestValidationResult: model.latestValidationResult,
    businessOwner: model.businessOwner,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
    elementDefinitions: activeElements(model).map(toElementView),
  };
}

/** 元素视图投影：只暴露界面字段，演化标记未设置时不出现该键 */
export function toElementView(element: OntologyElementDefinition): OntologyElementView {
  return {
    definitionCode: element.definitionCode,
    elementType: element.elementType,
    elementKey: element.elementKey,
    elementName: element.elementName,
    parentDefKey: element.parentDefKey,
    relatedDefKey: element.relatedDefKey,
    definitionContent: element.definitionContent,
    enabledStatus: element.enabledStatus,
    sortOrder: element.sortOrder,
    ...(element.evolution === undefined ? {} : { evolution: element.evolution }),
  };
}

export function toReleaseView(
  release: OntologyReleaseRecord,
  modelName: string,
): OntologyReleaseView {
  return {
    releaseCode: release.releaseCode,
    modelCode: release.modelCode,
    modelName,
    releaseVersionNo: release.releaseVersionNo,
    releaseTime: release.releaseTime,
    releaseStatus: release.releaseStatus,
    releaseNote: release.releaseNote,
  };
}

function paginate<T>(rows: readonly T[], page: number, pageSize: number): PagedView<T> {
  const total = rows.length;
  const offset = (page - 1) * pageSize;
  return {
    rows: rows.slice(offset, offset + pageSize),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}