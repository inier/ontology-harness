import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_CHANGE_TYPES,
  type OntologyChangeCounts,
  type OntologyElementChange,
  type OntologyEvolutionMetadata,
  type OntologyReleaseDiffView,
} from '@ontology-harness/contracts';
import type { ReleaseDiffInput } from '../dtos/index.js';
import type { OntologyElementDefinition } from '../models/ontology-model.js';
import type { OntologyStore } from '../repository/repository.js';
import { parseVersionSnapshot } from './ontology-release-service.js';
import { requireModel, requireNonEmpty, requireRelease } from './support.js';

/**
 * SUPP-D1-EVO-03 版本差异比对。
 *
 * 只比对两个发布版本的冻结快照，不读取草稿；变更类型口径：
 * - 新增：目标版本独有的元素标识，且无法与源版本被移除元素构成替代/别名关系；
 * - 修改：同一元素标识的定义字段或演化标记发生变化；
 * - 废弃：源版本独有且无替代关系的元素，或同一标识在目标版本被标记 deprecated；
 * - 重命名：源版本被移除元素由目标版本新增元素通过 supersededBy 或 aliases 承接。
 * 已停用/已归档版本同样可比对（历史分析口径），与制品编译只接受「可用」版本区分。
 */

const COMPARED_FIELDS = [
  'elementName',
  'parentDefKey',
  'relatedDefKey',
  'definitionContent',
  'enabledStatus',
  'sortOrder',
] as const;

const EVOLUTION_FIELDS = [
  'deprecated',
  'supersededBy',
  'aliases',
  'changeSummary',
  'effectiveRelease',
] as const;

function identityOf(element: OntologyElementDefinition): string {
  return `${element.elementType}::${element.elementKey}`;
}

function evolutionValue(
  evolution: OntologyEvolutionMetadata | undefined,
  field: (typeof EVOLUTION_FIELDS)[number],
): string {
  const value = evolution?.[field];
  if (value === undefined) return '';
  return Array.isArray(value) ? [...value].sort((left, right) => left.localeCompare(right)).join('|') : String(value);
}

function changedFieldsOf(
  from: OntologyElementDefinition,
  to: OntologyElementDefinition,
): string[] {
  const fields: string[] = [];
  for (const field of COMPARED_FIELDS) {
    if ((from[field] ?? '') !== (to[field] ?? '')) fields.push(field);
  }
  for (const field of EVOLUTION_FIELDS) {
    if (evolutionValue(from.evolution, field) !== evolutionValue(to.evolution, field)) {
      fields.push(`evolution.${field}`);
    }
  }
  return fields.sort((left, right) => left.localeCompare(right));
}

/** 纯函数差异比对：供服务与测试共用，输出按元素类型 + 标识升序，保证可重复 */
export function diffElementDefinitions(
  from: readonly OntologyElementDefinition[],
  to: readonly OntologyElementDefinition[],
): OntologyElementChange[] {
  const fromMap = new Map(from.map((element) => [identityOf(element), element]));
  const toMap = new Map(to.map((element) => [identityOf(element), element]));
  const removed = from.filter((element) => !toMap.has(identityOf(element)));
  const added = to.filter((element) => !fromMap.has(identityOf(element)));
  const consumedRemoved = new Set<string>();
  const changes: OntologyElementChange[] = [];

  for (const element of to) {
    const previous = fromMap.get(identityOf(element));
    if (!previous) continue;
    const fields = changedFieldsOf(previous, element);
    if (fields.length === 0) continue;
    const newlyDeprecated =
      element.evolution?.deprecated === true && previous.evolution?.deprecated !== true;
    changes.push({
      changeType: newlyDeprecated ? '废弃' : '修改',
      elementType: element.elementType,
      elementKey: element.elementKey,
      elementName: element.elementName,
      changedFields: fields,
      summary: newlyDeprecated
        ? `元素「${element.elementKey}」在目标版本被标记废弃`
        : `元素「${element.elementKey}」变更字段：${fields.join('、')}`,
    });
  }

  for (const element of added) {
    const successor = removed.find((candidate) => {
      if (candidate.elementType !== element.elementType) return false;
      if (consumedRemoved.has(identityOf(candidate))) return false;
      return (
        candidate.evolution?.supersededBy === element.elementKey ||
        (element.evolution?.aliases ?? []).includes(candidate.elementKey)
      );
    });
    if (successor) {
      consumedRemoved.add(identityOf(successor));
      changes.push({
        changeType: '重命名',
        elementType: element.elementType,
        elementKey: element.elementKey,
        previousElementKey: successor.elementKey,
        elementName: element.elementName,
        changedFields: ['elementKey'],
        summary: `元素「${successor.elementKey}」重命名为「${element.elementKey}」`,
      });
      continue;
    }
    changes.push({
      changeType: '新增',
      elementType: element.elementType,
      elementKey: element.elementKey,
      elementName: element.elementName,
      changedFields: [],
      summary: `新增元素「${element.elementKey}」（${element.elementType}）`,
    });
  }

  for (const element of removed) {
    if (consumedRemoved.has(identityOf(element))) continue;
    changes.push({
      changeType: '废弃',
      elementType: element.elementType,
      elementKey: element.elementKey,
      elementName: element.elementName,
      changedFields: [],
      summary: `元素「${element.elementKey}」在目标版本不再存在`,
    });
  }

  return changes.sort((left, right) => {
    const byType = left.elementType.localeCompare(right.elementType);
    return byType !== 0 ? byType : left.elementKey.localeCompare(right.elementKey);
  });
}

export function changeCountsOf(changes: readonly OntologyElementChange[]): OntologyChangeCounts {
  const counts: Record<string, number> = {};
  for (const changeType of ONTOLOGY_CHANGE_TYPES) counts[changeType] = 0;
  for (const change of changes) counts[change.changeType] = (counts[change.changeType] ?? 0) + 1;
  return counts as OntologyChangeCounts;
}

export function diffSummaryOf(changes: readonly OntologyElementChange[]): string {
  const counts = changeCountsOf(changes);
  const parts = ONTOLOGY_CHANGE_TYPES.map((changeType) => `${changeType} ${counts[changeType]}`);
  return `共 ${changes.length} 项变更：${parts.join('、')}`;
}

export class OntologyDiffService {
  constructor(private readonly store: OntologyStore) {}

  diffReleases(input: ReleaseDiffInput): OntologyReleaseDiffView {
    const model = requireModel(this.store, input.modelCode);
    const fromReleaseCode = requireNonEmpty(input.fromReleaseCode, '源发布版本编码不能为空', 'fromReleaseCode');
    const toReleaseCode = requireNonEmpty(input.toReleaseCode, '目标发布版本编码不能为空', 'toReleaseCode');
    if (fromReleaseCode === toReleaseCode) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '差异比对的两个发布版本不能相同', {
        modelCode: model.modelCode,
        releaseCode: fromReleaseCode,
      });
    }
    const from = requireRelease(this.store, fromReleaseCode);
    const to = requireRelease(this.store, toReleaseCode);
    for (const release of [from, to]) {
      if (release.modelCode !== model.modelCode) {
        throw new DomainError(
          ERROR_CODES.PRECONDITION_FAILED,
          '差异比对的两个发布版本必须属于同一本体模型',
          { modelCode: model.modelCode, releaseCode: release.releaseCode, releaseModelCode: release.modelCode },
        );
      }
    }

    const changes = diffElementDefinitions(
      parseVersionSnapshot(from).elementDefinitions,
      parseVersionSnapshot(to).elementDefinitions,
    );
    return {
      modelCode: model.modelCode,
      fromReleaseCode: from.releaseCode,
      fromReleaseVersionNo: from.releaseVersionNo,
      toReleaseCode: to.releaseCode,
      toReleaseVersionNo: to.releaseVersionNo,
      changes,
      counts: changeCountsOf(changes),
      summary: diffSummaryOf(changes),
    };
  }
}
