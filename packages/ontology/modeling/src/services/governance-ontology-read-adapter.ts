import { createHash } from 'node:crypto';
import {
  schemaDigestPayload,
  type GovernanceModelBasis,
  type GovernanceOntologyReadPort,
  type GovernanceOntologySnapshot,
} from '@ontology-harness/contracts';
import { activeElements } from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';
import { parseVersionSnapshot } from './ontology-release-service.js';

function schemaDigestOf(release: OntologyReleaseRecord): string {
  const snapshot = parseVersionSnapshot(release);
  const base = {
    modelCode: snapshot.modelCode,
    releaseCode: release.releaseCode,
    releaseVersionNo: release.releaseVersionNo,
    entityTypes: snapshot.compiledSchema.entityTypes,
    relationTypes: snapshot.compiledSchema.relationTypes,
  };
  return createHash('sha256').update(schemaDigestPayload(base), 'utf8').digest('hex');
}

function latestAvailableRelease(releases: readonly OntologyReleaseRecord[]): OntologyReleaseRecord | undefined {
  return [...releases]
    .filter((release) => release.releaseStatus === '可用')
    .sort((left, right) => {
      const byTime = right.releaseTime.localeCompare(left.releaseTime);
      return byTime !== 0 ? byTime : left.releaseCode.localeCompare(right.releaseCode);
    })[0];
}

/**
 * D1 本体只读快照适配器（GOV-01）：只消费本体模型/发布/校验仓储的有效记录，
 * 模型当前可用发布基线口径与 B-09 PublishedReleaseExtractionSchemaAdapter 完全一致。
 * 经 GovernanceOntologyReadPort 注入治理观测 Host 插件，两个 Host 包之间不产生直接依赖（C-03）。
 */
export class GovernanceOntologyReadAdapter implements GovernanceOntologyReadPort {
  constructor(private readonly store: OntologyStore) {}

  snapshot(): GovernanceOntologySnapshot {
    const models = this.store.models.list().sort((left, right) => left.modelCode.localeCompare(right.modelCode));
    const releases = this.store.releases.list();
    const bases: GovernanceModelBasis[] = [];
    let elementCount = 0;
    for (const model of models) {
      const modelReleases = releases.filter((release) => release.modelCode === model.modelCode);
      const latest = latestAvailableRelease(modelReleases);
      const modelElementCount = activeElements(model).length;
      elementCount += modelElementCount;
      const basis: GovernanceModelBasis = {
        modelCode: model.modelCode,
        modelName: model.modelName,
        currentStatus: model.currentStatus,
        ...(model.currentVersionNo === undefined ? {} : { currentVersionNo: model.currentVersionNo }),
        elementCount: modelElementCount,
        availableReleaseCount: modelReleases.filter((release) => release.releaseStatus === '可用').length,
        ...(latest === undefined
          ? {}
          : { currentReleaseCode: latest.releaseCode, currentSchemaDigest: schemaDigestOf(latest) }),
      };
      bases.push(basis);
    }
    return {
      modelCount: models.length,
      publishedModelCount: models.filter((model) => model.currentStatus === '已发布').length,
      archivedModelCount: models.filter((model) => model.currentStatus === '已归档').length,
      elementCount,
      availableReleaseCount: releases.filter((release) => release.releaseStatus === '可用').length,
      validationFailureCount: models.filter((model) => model.latestValidationResult === '不通过').length,
      models: bases,
    };
  }
}
