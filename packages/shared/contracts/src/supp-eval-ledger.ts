/**
 * SUPP-EVAL 能力问题评测与调用链可观测增补台账（工单 10011 阶段三 Slice 7.5 / Eval）。
 *
 * yaml 七模型与 V9 文档只读不改：本切片新增能力全部登记为 contracts 增补台账
 * SUPP-EVAL-01~05，与既有 ABOX_PROVENANCE / SUPP-D1-EVO 增补范式一致。
 *
 * 口径裁决：
 * - 评测只对真实 Host 服务与仓库既有确定性 provider 执行，替身逐条标注，不冒充真实外部 LLM/图库；
 * - 未实现能力（D4 工单 10006 / D5 工单 10007）判 FAIL_GAP 并归属前置工单，绝不伪造 PASS；
 * - 拒答与调用链均为纯追加：缺省关闭时既有工具与检索返回值逐字不变。
 */

/** 增补台账：编号 → 能力口径 → 需求来源 */
export const SUPP_EVAL_LEDGER = [
  {
    ref: 'SUPP-EVAL-01',
    title: '可配置拒答策略与中文拒答原因',
    caliber:
      '六类拒答原因（无依据/溯源不完整/绑定失效/越权/无可用发布版本/能力未装配）各配逐字中文文案，策略可配置最低溯源完整性、是否接受图降级与启用原因，判定为纯函数不改状态',
    sourceRef: '工单 10011 目标 4；宁可不答，绝不错答',
  },
  {
    ref: 'SUPP-EVAL-02',
    title: '运行时调用链证据字段与可选记录端口',
    caliber:
      '每次工具调用记录工具名/行为编号/主体角色/权限判定/成败与本体版本、编译摘要、命中对象类型与规则与操作、KB 文档与分块、技能与版本、降级与拒答原因；取不到的字段进 unavailableFields 如实标注',
    sourceRef: '工单 10011 目标 3；SUPP-D1-EVO-01 制品血缘与 ABOX_PROVENANCE 溯源',
  },
  {
    ref: 'SUPP-EVAL-03',
    title: '能力问题评测集与自动化运行器',
    caliber:
      '30 条能力问题覆盖八类场景，进程内装配真实 Host 服务逐条执行，输出 JSON 与 Markdown 逐条明细报告到 artifacts/output/evidence/；报告不写入评测生成时间戳，状态与指标口径确定，业务编码按既有生成器原样记录',
    sourceRef: '工单 10011 目标 1/目标 2',
  },
  {
    ref: 'SUPP-EVAL-04',
    title: '未实现能力如实登记缺口并判 FAIL',
    caliber:
      'D4 会话 appVersionId、D5 组合包能力撤销等未落地能力以可执行探针判 FAIL_GAP，登记 gapOwner 前置工单，不降低断言、不跳过用例、不以替代实现冒充',
    sourceRef: '工单 10011 目标 5 与验收标准；前置工单 10006（D4）/10007（D5）',
  },
  {
    ref: 'SUPP-EVAL-05',
    title: '评测发现的工具层缺口按最小改动补齐',
    caliber:
      'ontology_element_save 工具层原先丢弃 ElementInput.evolution，导致别名与废弃标记无法经工具入口写入；补齐为与 evolution_save 共用同一解析口径并透传，未给 evolution 时仍保持原标记，既有调用方返回值逐字不变',
    sourceRef: '工单 10011 目标 5；SUPP-D1-EVO-02 别名与替代承接',
  },
] as const;

export type SuppEvalRef = (typeof SUPP_EVAL_LEDGER)[number]['ref'];
