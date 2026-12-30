/**
 * 行为台账：逐条取自 yaml/m2-behavior-model.yaml（本切片范围）。
 * ownerAggregate / requiredPermissions / syncTriggers 与 yaml 一致，供权限守卫、
 * Client 屏幕元数据一致性断言与编排复核使用。
 */

export type BehaviorType = 'COMMAND' | 'QUERY';

export interface BehaviorDefinition {
  readonly id: string;
  readonly name: string;
  readonly ownerAggregate: string;
  readonly behaviorType: BehaviorType;
  readonly requiredPermissions: readonly string[];
  readonly syncTriggers: readonly string[];
  /** 本切片是否落地实现；B-06 属 Agent 应用域（D4），只声明契约 */
  readonly implementedInSlice: boolean;
  readonly queryReportRef?: string;
}

export const BEHAVIORS: readonly BehaviorDefinition[] = [
  {
    id: 'FUNC-01',
    name: '新建/维护本体模型',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-01'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-02',
    name: '校验本体模型一致性',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-02'],
    syncTriggers: ['B-03'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-03',
    name: '发布本体模型版本',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-03'],
    syncTriggers: ['B-01'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-04',
    name: '归档本体模型',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-04'],
    syncTriggers: ['B-04'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-05',
    name: '导入/导出本体定义 YAML',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-05'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-27',
    name: '下线/归档本体发布版本',
    ownerAggregate: 'AGG-ONTOLOGY-RELEASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-27'],
    syncTriggers: ['B-05', 'B-06'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-28',
    name: '删除草稿本体模型',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-28'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'Q-01',
    name: '查询本体模型资产清单',
    ownerAggregate: 'AGG-ONTOLOGY-MODEL',
    behaviorType: 'QUERY',
    requiredPermissions: ['PERM-Q-01'],
    syncTriggers: [],
    implementedInSlice: true,
    queryReportRef: 'REP-01',
  },
  {
    id: 'B-01',
    name: '创建并生效本体发布版本',
    ownerAggregate: 'AGG-ONTOLOGY-RELEASE',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: ['B-02'],
    implementedInSlice: true,
  },
  {
    id: 'B-02',
    name: '登记语义注册表条目',
    ownerAggregate: 'AGG-SEMANTIC-ENTRY',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'B-03',
    name: '写入本体校验记录',
    ownerAggregate: 'AGG-ONTOLOGY-VALIDATION',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'B-04',
    name: '归档本体模型发布版本',
    ownerAggregate: 'AGG-ONTOLOGY-RELEASE',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: ['B-05', 'B-06'],
    implementedInSlice: true,
  },
  {
    id: 'B-05',
    name: '失效语义注册表条目',
    ownerAggregate: 'AGG-SEMANTIC-ENTRY',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'B-06',
    name: '失效应用能力绑定并标记应用需重新发布',
    ownerAggregate: 'AGG-AGENT-APP',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: [],
    implementedInSlice: false,
  },
  /* ===== D2 知识库域（AGG-KNOWLEDGE-BASE） ===== */
  {
    id: 'FUNC-06',
    name: '新建/维护知识库',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-06'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-07',
    name: '上传/录入知识文档',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-07'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-08',
    name: '触发文档解析与索引',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-08'],
    syncTriggers: ['B-07'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-09',
    name: '启用/停用知识库',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-09'],
    syncTriggers: ['B-06'],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-11',
    name: '知识检索测试',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-11'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-33',
    name: '登记/维护知识数据源',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-33'],
    syncTriggers: [],
    implementedInSlice: true,
  },
  {
    id: 'FUNC-34',
    name: '触发数据源同步',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-34'],
    syncTriggers: ['B-13'],
    implementedInSlice: true,
  },
  {
    id: 'Q-02',
    name: '查询知识库文档与索引状态',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'QUERY',
    requiredPermissions: ['PERM-Q-02'],
    syncTriggers: [],
    implementedInSlice: true,
    queryReportRef: 'REP-02',
  },
  {
    id: 'B-07',
    name: '解析文档并生成分块',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    // yaml syncTriggers 经 R-05 触发 B-09（本体抽取），B-09 属 Slice 4，此处只登记联动编号
    syncTriggers: ['B-09'],
    implementedInSlice: true,
  },
  {
    id: 'B-13',
    name: '数据源文档入库',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: [],
    syncTriggers: [],
    implementedInSlice: true,
  },
  // FUNC-10/FUNC-29 作废属 Slice 4，本切片只登记台账供 Client 行动点禁用提示
  {
    id: 'FUNC-10',
    name: '作废知识库',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-10'],
    syncTriggers: ['B-11'],
    implementedInSlice: false,
  },
  {
    id: 'FUNC-29',
    name: '作废知识文档',
    ownerAggregate: 'AGG-KNOWLEDGE-BASE',
    behaviorType: 'COMMAND',
    requiredPermissions: ['PERM-FUNC-29'],
    syncTriggers: ['B-12'],
    implementedInSlice: false,
  },
];

export const BEHAVIOR_IDS: readonly string[] = BEHAVIORS.map((b) => b.id);

export function findBehavior(id: string): BehaviorDefinition | undefined {
  return BEHAVIORS.find((b) => b.id === id);
}