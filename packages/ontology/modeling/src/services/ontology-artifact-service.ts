import {
  DomainError,
  ERROR_CODES,
  type OntologyRuntimeArtifact,
  type OntologyRuntimeArtifactView,
} from '@ontology-harness/contracts';
import type { RuntimeArtifactInput } from '../dtos/index.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';
import {
  assertArtifactDigest,
  compileRuntimeArtifact,
  runtimeArtifactExportText,
  summarizeRuntimeArtifact,
} from './ontology-artifact-compiler.js';
import { parseVersionSnapshot } from './ontology-release-service.js';
import { releasesOfModel, requireModel, requireRelease } from './support.js';

export interface RuntimeArtifactExportResult {
  modelCode: string;
  releaseCode: string;
  releaseVersionNo: string;
  fileName: string;
  mimeType: string;
  artifactDigest: string;
  content: string;
}

/** 最新「可用」版本选取口径：发布时间倒序，同时间按版本编码升序（与 D2 抽取适配器一致） */
export function latestAvailableRelease(
  store: OntologyStore,
  modelCode: string,
): OntologyReleaseRecord | undefined {
  return releasesOfModel(store, modelCode)
    .filter((release) => release.releaseStatus === '可用')
    .sort((left, right) => {
      const byTime = right.releaseTime.localeCompare(left.releaseTime);
      return byTime !== 0 ? byTime : left.releaseCode.localeCompare(right.releaseCode);
    })[0];
}

/**
 * SUPP-D1-EVO-01/04 运行时制品查询与导出。
 *
 * 制品只能从「已发布且可用」版本的冻结快照编译：草稿模型、已停用/已归档版本一律拒绝，
 * 错误为中文 DomainError。跨域只读端口（D2/D4）走同一编译口径，但按降级约定返回 null。
 */
export class OntologyArtifactService {
  constructor(private readonly store: OntologyStore) {}

  getArtifact(input: RuntimeArtifactInput): OntologyRuntimeArtifactView {
    const release = this.resolveAvailableRelease(input);
    const artifact = this.compile(release);
    return summarizeRuntimeArtifact(artifact);
  }

  exportArtifact(input: RuntimeArtifactInput): RuntimeArtifactExportResult {
    const release = this.resolveAvailableRelease(input);
    const artifact = this.compile(release);
    return {
      modelCode: release.modelCode,
      releaseCode: release.releaseCode,
      releaseVersionNo: release.releaseVersionNo,
      fileName: `ontology-artifact-${release.releaseCode}.json`,
      mimeType: 'application/json',
      artifactDigest: artifact.artifactDigest,
      content: runtimeArtifactExportText(artifact),
    };
  }

  private compile(release: OntologyReleaseRecord): OntologyRuntimeArtifact {
    const artifact = compileRuntimeArtifact(release, parseVersionSnapshot(release));
    assertArtifactDigest(artifact);
    return artifact;
  }

  private resolveAvailableRelease(input: RuntimeArtifactInput): OntologyReleaseRecord {
    const model = requireModel(this.store, input.modelCode);
    if (input.releaseCode !== undefined) {
      const release = requireRelease(this.store, input.releaseCode);
      if (release.modelCode !== model.modelCode) {
        throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '发布版本不属于该本体模型', {
          modelCode: model.modelCode,
          releaseCode: release.releaseCode,
          releaseModelCode: release.modelCode,
        });
      }
      if (release.releaseStatus !== '可用') {
        throw new DomainError(
          ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
          '只能从已发布且可用的本体版本编译运行时制品',
          { modelCode: model.modelCode, releaseCode: release.releaseCode, releaseStatus: release.releaseStatus },
        );
      }
      return release;
    }

    const latest = latestAvailableRelease(this.store, model.modelCode);
    if (!latest) {
      throw new DomainError(
        ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE,
        '本体模型暂无可用的发布版本，无法编译运行时制品',
        { modelCode: model.modelCode, currentStatus: model.currentStatus },
      );
    }
    return latest;
  }
}
