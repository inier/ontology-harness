import type { OntologyModelQueryPort } from '@ontology-harness/contracts';
import type { OntologyStore } from '../repository/repository.js';

/**
 * Q-06 J02 的 D1 侧适配器：只读模型名称，不暴露草稿元素定义或发布版本细节。
 * 由组合根注入知识库 Host 插件，两个 Host 包之间不产生直接依赖（C-03）。
 */
export class OntologyModelQueryAdapter implements OntologyModelQueryPort {
  constructor(private readonly store: OntologyStore) {}

  findModelName(modelCode: string): string | undefined {
    return this.store.models.list().find((model) => model.modelCode === modelCode)?.modelName;
  }
}
