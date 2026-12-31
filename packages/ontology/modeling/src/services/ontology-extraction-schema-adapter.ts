import { createHash } from 'node:crypto';
import {
  schemaDigestPayload,
  type ExtractionSchemaSnapshot,
  type OntologyExtractionSchemaPort,
} from '@ontology-harness/contracts';
import type { OntologyStore } from '../repository/repository.js';
import { parseVersionSnapshot } from './ontology-release-service.js';
import { releasesOfModel } from './support.js';

/**
 * B-09 抽取输入端口的 D1 侧适配器：只消费「可用」发布版本的编译 Schema 快照，
 * 不读取草稿元素定义，也不重新编译（发布版本快照是冻结事实，需求 §2.2.7 B-09 步骤 1）。
 *
 * 由组合根注入知识库 Host 插件，两个 Host 包之间不产生直接依赖（C-03）。
 * 无可用版本时返回 null，调用方按 R-05 不通过降级跳过，不阻塞解析/索引/启用。
 */
export class PublishedReleaseExtractionSchemaAdapter implements OntologyExtractionSchemaPort {
  constructor(private readonly store: OntologyStore) {}

  resolveAvailableSchema(modelCode: string): ExtractionSchemaSnapshot | null {
    const available = releasesOfModel(this.store, modelCode)
      .filter((release) => release.releaseStatus === '可用')
      .sort((left, right) => {
        const byTime = right.releaseTime.localeCompare(left.releaseTime);
        return byTime !== 0 ? byTime : left.releaseCode.localeCompare(right.releaseCode);
      });
    const latest = available[0];
    if (!latest) return null;
    const snapshot = parseVersionSnapshot(latest);
    const base = {
      modelCode: snapshot.modelCode,
      releaseCode: latest.releaseCode,
      releaseVersionNo: latest.releaseVersionNo,
      entityTypes: snapshot.compiledSchema.entityTypes,
      relationTypes: snapshot.compiledSchema.relationTypes,
    };
    return {
      ...base,
      modelName: snapshot.modelName,
      // 摘要只覆盖参与抽取的元素/关系类型与发布版本标识，规范化后 sha256，保证同一冻结快照稳定可比
      schemaDigest: createHash('sha256').update(schemaDigestPayload(base), 'utf8').digest('hex'),
    };
  }
}
