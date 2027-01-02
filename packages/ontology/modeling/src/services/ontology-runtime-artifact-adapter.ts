import type {
  OntologyRuntimeArtifact,
  OntologyRuntimeArtifactPort,
} from '@ontology-harness/contracts';
import type { OntologyStore } from '../repository/repository.js';
import { compileRuntimeArtifact } from './ontology-artifact-compiler.js';
import { latestAvailableRelease } from './ontology-artifact-service.js';
import { parseVersionSnapshot } from './ontology-release-service.js';

/**
 * SUPP-D1-EVO-01 运行时制品只读端口的 D1 侧适配器：供 D2 抽取与 D4 运行时按发布版本消费制品。
 *
 * 与 OntologyArtifactService 共用同一编译口径，但按跨域降级约定返回 null 而非抛错：
 * 无可用版本、版本不属于该模型、版本已停用/已归档时返回 null，调用方自行决定跳过或提示。
 * 由组合根注入，两个 Host 包之间不产生直接依赖（C-03）。
 */
export class PublishedReleaseRuntimeArtifactAdapter implements OntologyRuntimeArtifactPort {
  constructor(private readonly store: OntologyStore) {}

  resolveArtifact(modelCode: string, releaseCode?: string): OntologyRuntimeArtifact | null {
    const release =
      releaseCode === undefined
        ? latestAvailableRelease(this.store, modelCode)
        : this.store.releases
            .list()
            .find((item) => item.releaseCode === releaseCode && item.modelCode === modelCode);
    if (!release || release.releaseStatus !== '可用') return null;
    return compileRuntimeArtifact(release, parseVersionSnapshot(release));
  }
}
