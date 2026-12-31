/**
 * Q-06 / REP-06 的 J02（obj.modelCode == model.modelCode）只读取数端口。
 *
 * AGG-ONTOLOGY-MODEL 属 D1 本体建模域，知识库 Host 包不得直接依赖 ontology-modeling（C-03），
 * 因此「本体模型名称」列经端口取数，由组合根注入 D1 适配器。
 * 抽取 Schema 端口只返回「可用」发布版本，不能覆盖模型已下线但历史 ABox 仍在的查询场景，故单独设端口。
 */
export const ONTOLOGY_MODEL_QUERY_PORT_KEY = 'ontologyModelQuery';

export interface OntologyModelQueryPort {
  /** LEFT JOIN 语义：模型不存在时返回 undefined，结果列 modelName 落 null，其余列与过滤不受影响 */
  findModelName(modelCode: string): string | undefined;
}

/** 默认端口：D1 未装配时 modelName 恒为 null，查询与导出不因此失败 */
export class EmptyOntologyModelQueryPort implements OntologyModelQueryPort {
  findModelName(): string | undefined {
    return undefined;
  }
}
