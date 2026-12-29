# 本体驱动 Harness UI 原型（V9 MU UI 模型·阶段七补充交付物）

| 项目 | 内容 |
|---|---|
| 交付物性质 | 业务需求文档之外的补充交付物（不改变《本体驱动Harness-需求规格说明书-V9.md》正文结构） |
| 系统名称 | 本体驱动 Harness 管理台 |
| 依据 | 《ontology_modeling_framework_v9.md》第八章 MU UI 模型；需求规格说明书 V9（FUNC/Q/REP/ROLE/OBJ） |
| 阶段 | 已确认（阶段七 Q-7-01~04 按 AI 建议确认） |
| 审批双按钮 | 不适用：无带审批流的功能（Q-0-04、4.3），所有录入/维护屏仅使用单一保存/发布按钮 |

## 1. 总体界面与菜单树（两级：一级菜单 → 二级菜单 → 屏幕）

| 一级菜单 menuId | 一级菜单名称 | 二级菜单 menuId | 二级菜单名称 | screenRef | 屏幕类型 |
|---|---|---|---|---|---|
| menu-ontology | 本体建模 | menu-onto-model | 本体模型维护 | frmOntologyModelList | LIST_MAINTENANCE |
| menu-ontology | 本体建模 | menu-onto-element | 本体元素定义 | frmOntologyElementEdit | MASTER_DETAIL_FORM |
| menu-ontology | 本体建模 | menu-onto-release | 本体发布版本 | frmOntologyReleaseList | LIST_MAINTENANCE |
| menu-ontology | 本体建模 | menu-onto-query | 本体资产查询 | frmOntologyQuery | QUERY_LIST |
| menu-kb | 知识库 | menu-kb-base | 知识库维护 | frmKbList | LIST_MAINTENANCE |
| menu-kb | 知识库 | menu-kb-datasource | 知识数据源 | frmKbDataSourceList | LIST_MAINTENANCE |
| menu-kb | 知识库 | menu-kb-document | 知识文档 | frmKbDocumentList | LIST_MAINTENANCE |
| menu-kb | 知识库 | menu-kb-doc-query | 知识库查询 | frmKbDocQuery | QUERY_LIST |
| menu-kb | 知识库 | menu-kb-search | 知识检索测试 | frmKbSearchTest | QUERY_LIST |
| menu-kb | 知识库 | menu-kb-graph-query | 本体图谱查询 | frmOntologyGraphQuery | QUERY_LIST |
| menu-skill | 技能管理 | menu-skill-source | 技能来源 | frmSkillSourceList | LIST_MAINTENANCE |
| menu-skill | 技能管理 | menu-skill-catalog | 技能目录 | frmSkillList | LIST_MAINTENANCE |
| menu-skill | 技能管理 | menu-skill-query | 技能绑定查询 | frmSkillQuery | QUERY_LIST |
| menu-agent | Agent 应用 | menu-agent-app | Agent 应用维护 | frmAgentAppList | LIST_MAINTENANCE |
| menu-agent | Agent 应用 | menu-agent-config | 应用配置与发布 | frmAgentAppConfig | MASTER_DETAIL_FORM |
| menu-agent | Agent 应用 | menu-agent-query | Agent 应用查询 | frmAgentAppQuery | QUERY_LIST |
| menu-agent | Agent 应用 | menu-agent-run | 应用运行 | frmAgentRun | SINGLE_FORM |
| menu-plugin | 插件扩展 | menu-plugin-manage | 组合包与插件 | frmPluginManager | LIST_MAINTENANCE |
| menu-plugin | 插件扩展 | menu-plugin-query | 插件状态查询 | frmPluginQuery | QUERY_LIST |

> 约束核对：一级菜单 5 个，每个一级菜单至少 1 个二级菜单；仅二级菜单关联屏幕；二级菜单与屏幕一对一。

## 2. 布局基础规则（待确认 Q-7-01）

1. **单表维护界面（SINGLE_FORM）**：一行布置两个属性控件，标签右对齐、控件左对齐；备注/会话输入等长文本可占整行。
2. **列表维护界面（LIST_MAINTENANCE）**：页面仅工具栏 + 列表表格（含行内操作）；新增/编辑通过弹出对话框完成，页面不直接展示表单；弹窗内一行 2 个控件。
3. **主从表维护界面（MASTER_DETAIL_FORM）**：主表一行 3 个属性控件；从表在下方表格化，新增/维护/删除在表格内动态完成。
4. **查询列表界面（QUERY_LIST）**：查询条件区在上（一行 3 个属性控件），结果表格在下并支持分页。
5. **控件类型映射（强制）**：日期/时间→DATEPICKER；枚举/数据字典→COMBO；对象引用→POPUP_SELECT；长文本→TEXTAREA；布尔→CHECKBOX；其他标量→TEXTBOX/NUMBER。
6. **审批双按钮**：不适用（无审批流）；录入/维护屏使用单一保存/发布按钮。

## 3. 屏幕清单与角色/行为概览

| screenId | 名称 | 类型 | 关联角色 | 主要关联行为 |
|---|---|---|---|---|
| frmOntologyModelList | 本体模型维护 | LIST_MAINTENANCE | ROLE-01 | FUNC-01、FUNC-02、FUNC-03、FUNC-04、FUNC-05、FUNC-28 |
| frmOntologyElementEdit | 本体元素定义 | MASTER_DETAIL_FORM | ROLE-01 | FUNC-01、FUNC-02、FUNC-03、FUNC-04、FUNC-05 |
| frmOntologyReleaseList | 本体发布版本 | LIST_MAINTENANCE | ROLE-01 | FUNC-03、FUNC-27 |
| frmOntologyQuery | 本体资产查询 | QUERY_LIST | ROLE-01 | Q-01 |
| frmKbList | 知识库维护 | LIST_MAINTENANCE | ROLE-02 | FUNC-06、FUNC-09、FUNC-10 |
| frmKbDataSourceList | 知识数据源 | LIST_MAINTENANCE | ROLE-02 | FUNC-33、FUNC-34 |
| frmKbDocumentList | 知识文档 | LIST_MAINTENANCE | ROLE-02 | FUNC-07、FUNC-08、FUNC-29 |
| frmKbDocQuery | 知识库查询 | QUERY_LIST | ROLE-02 | Q-02 |
| frmKbSearchTest | 知识检索测试 | QUERY_LIST | ROLE-02 | FUNC-11 |
| frmOntologyGraphQuery | 本体图谱查询 | QUERY_LIST | ROLE-01、ROLE-02 | Q-06 |
| frmSkillSourceList | 技能来源 | LIST_MAINTENANCE | ROLE-03 | FUNC-12 |
| frmSkillList | 技能目录 | LIST_MAINTENANCE | ROLE-03 | FUNC-13、FUNC-14、FUNC-15、FUNC-16、FUNC-30 |
| frmSkillQuery | 技能绑定查询 | QUERY_LIST | ROLE-03、ROLE-04 | Q-03 |
| frmAgentAppList | Agent 应用维护 | LIST_MAINTENANCE | ROLE-04 | FUNC-17、FUNC-21、FUNC-22、FUNC-31 |
| frmAgentAppConfig | 应用配置与发布 | MASTER_DETAIL_FORM | ROLE-04 | FUNC-17、FUNC-18、FUNC-19、FUNC-20 |
| frmAgentAppQuery | Agent 应用查询 | QUERY_LIST | ROLE-04、ROLE-06 | Q-04 |
| frmAgentRun | 应用运行 | SINGLE_FORM | ROLE-06 | FUNC-32 |
| frmPluginManager | 组合包与插件 | LIST_MAINTENANCE | ROLE-05 | FUNC-23、FUNC-24、FUNC-25、FUNC-26 |
| frmPluginQuery | 插件状态查询 | QUERY_LIST | ROLE-05 | Q-05 |

---

## 4. 屏幕详细定义

### S01 frmOntologyModelList 本体模型维护

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmOntologyModelList / LIST_MAINTENANCE |
| 关联角色 | ROLE-01 本体建模师 |
| 关联行为 | FUNC-01、FUNC-02、FUNC-03、FUNC-04、FUNC-05、FUNC-28 |
| 说明 | 列表 + 新增/编辑弹窗；校验、发布、归档为行内操作；弹窗保存调用 FUNC-01 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnAdd | BUTTON | 新增 | — | — | 打开新增本体模型弹窗 |
| btnImport | BUTTON | 导入 | — | — | 导入本体定义 YAML（FUNC-05） |
| btnExport | BUTTON | 导出 | — | — | 导出草稿/版本快照（FUNC-05） |
| grdList | GRID | 本体模型列表 | O | — | 列：模型编码、模型名称、业务域、当前状态、当前版本号、最近校验结论、操作 |
| txtModelCode | TEXTBOX | 模型编码 | O | 否 | 弹窗内只读（系统生成） |
| txtModelName | TEXTBOX | 模型名称 | I_O | 是 | 本体模型.模型名称，REF-01 |
| txtBusinessDomain | TEXTBOX | 业务域 | I_O | 是 | 本体模型.业务域 |
| txtOwner | TEXTBOX | 业务负责人 | I_O | 否 | 本体模型.业务负责人 |
| txtaModelDesc | TEXTAREA | 模型说明 | I_O | 否 | 本体模型.模型说明 |
| btnSaveModel | BUTTON | 保存 | — | — | 保存弹窗（FUNC-01） |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗（无业务行为） |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actOntoModelAdd | 新增 | FUNC-01 | BUTTON | ROLE-01 |
| actOntoModelEdit | 编辑 | FUNC-01 | BUTTON | ROLE-01 |
| actOntoModelSave | 保存 | FUNC-01 | BUTTON | ROLE-01 |
| actOntoModelDelete | 删除 | FUNC-28 | BUTTON | ROLE-01 |
| actOntoModelValidate | 校验 | FUNC-02 | BUTTON | ROLE-01 |
| actOntoModelPublish | 发布 | FUNC-03 | BUTTON | ROLE-01 |
| actOntoModelArchive | 归档 | FUNC-04 | BUTTON | ROLE-01 |
| actOntoModelImport | 导入 | FUNC-05 | BUTTON | ROLE-01 |
| actOntoModelExport | 导出 | FUNC-05 | BUTTON | ROLE-01 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 本体模型维护                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnAdd 新增] [btnImport 导入] [btnExport 导出]                           │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 模型编码 | 模型名称 | 业务域 | 当前状态 | 当前版本号 | 最近校验结论 | 操作 │
│ ...... | [编辑][删除][校验][发布][归档]                                    │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（点击新增/编辑弹出对话框，页面不直接展示以下表单）
┌──────────────────────────────────────────────────────────────┐
│ 新增/编辑本体模型                                 [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 模型编码: [txtModelCode](只读)   模型名称: [txtModelName]     │
│ 业务域:   [txtBusinessDomain]    业务负责人: [txtOwner]       │
│ 模型说明: [txtaModelDesc]                                     │
├──────────────────────────────────────────────────────────────┤
│                                                [btnSaveModel] │
└──────────────────────────────────────────────────────────────┘
```

### S02 frmOntologyElementEdit 本体元素定义（主从表）

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmOntologyElementEdit / MASTER_DETAIL_FORM |
| 关联角色 | ROLE-01 本体建模师 |
| 关联行为 | FUNC-01、FUNC-02、FUNC-03、FUNC-04、FUNC-05 |
| 说明 | 主表展示本体模型信息（一行 3 个只读属性）；从表本体元素定义在表格内动态新增/删除/维护，支持 Palantir 六类元素（对象类型/属性类型/链接类型/操作类型/函数/接口） |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| txtModelName | TEXTBOX | 模型名称 | O | — | 本体模型.模型名称 |
| txtBusinessDomain | TEXTBOX | 业务域 | O | — | 本体模型.业务域 |
| txtOwner | TEXTBOX | 业务负责人 | O | — | 本体模型.业务负责人 |
| grdElements | GRID | 本体元素定义（从表） | I_O | — | 列：元素类型、元素标识、元素名称、上级定义标识、关联定义标识、定义内容、启停状态、[删除] |
| btnAddRow | BUTTON | 增加行 | — | — | 从表增加一行（行内编辑） |
| btnSaveElements | BUTTON | 保存 | — | — | FUNC-01 |
| btnValidate | BUTTON | 校验 | — | — | FUNC-02 |
| btnPublish | BUTTON | 发布 | — | — | FUNC-03 |
| btnArchive | BUTTON | 归档 | — | — | FUNC-04 |
| btnImport | BUTTON | 导入 | — | — | FUNC-05 |
| btnExport | BUTTON | 导出 | — | — | FUNC-05 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actElementSave | 保存 | FUNC-01 | BUTTON | ROLE-01 |
| actElementValidate | 校验 | FUNC-02 | BUTTON | ROLE-01 |
| actElementPublish | 发布 | FUNC-03 | BUTTON | ROLE-01 |
| actElementArchive | 归档 | FUNC-04 | BUTTON | ROLE-01 |
| actElementImport | 导入 | FUNC-05 | BUTTON | ROLE-01 |
| actElementExport | 导出 | FUNC-05 | BUTTON | ROLE-01 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 本体元素定义（主从表）                                          [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 模型名称: [txtModelName]  业务域: [txtBusinessDomain]  业务负责人: [txtOwner] │
├──────────────────────────────────────────────────────────────────────────┤
│ 本体元素定义（从表，表格内动态维护）                                      │
│ @grdElements                                                              │
│ 元素类型 | 元素标识 | 元素名称 | 上级定义 | 关联定义 | 定义内容 | 启停 | [删除] │
│ [btnAddRow 增加行]                                                        │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnSaveElements 保存] [btnValidate 校验] [btnPublish 发布] [btnArchive 归档] │
│ [btnImport 导入] [btnExport 导出]                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

### S03 frmOntologyReleaseList 本体发布版本

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmOntologyReleaseList / LIST_MAINTENANCE |
| 关联角色 | ROLE-01 本体建模师 |
| 关联行为 | FUNC-03、FUNC-27 |
| 说明 | 工具栏"发布新版本"打开弹窗选择本体模型并录入版本号；行的"下线/归档"调用 FUNC-27 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnPublishNew | BUTTON | 发布新版本 | — | — | 打开发布弹窗（FUNC-03） |
| grdList | GRID | 发布版本列表 | O | — | 列：发布版本号、所属本体模型、发布时间、版本状态、发布说明、操作[下线][归档] |
| pslModel | POPUP_SELECT | 本体模型 | I | 是 | 弹窗内选择本体模型（对象引用） |
| txtVersionNo | TEXTBOX | 发布版本号 | I | 是 | 本体发布版本.发布版本号 |
| txtaReleaseNote | TEXTAREA | 发布说明 | I | 否 | 本体发布版本.发布说明 |
| btnConfirmPublish | BUTTON | 确认发布 | — | — | FUNC-03 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actReleaseNew | 发布新版本 | FUNC-03 | SUBMIT | ROLE-01 |
| actReleaseConfirm | 确认发布 | FUNC-03 | SUBMIT | ROLE-01 |
| actReleaseOffline | 下线 | FUNC-27 | BUTTON | ROLE-01 |
| actReleaseArchive | 归档 | FUNC-27 | BUTTON | ROLE-01 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 本体发布版本                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnPublishNew 发布新版本]                                                │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 发布版本号 | 所属本体模型 | 发布时间 | 版本状态 | 发布说明 | 操作          │
│ ...... | [下线] [归档]                                                    │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（点击发布新版本弹出对话框）
┌──────────────────────────────────────────────────────────────┐
│ 发布本体模型版本                                  [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 本体模型: [pslModel…]        发布版本号: [txtVersionNo]       │
│ 发布说明: [txtaReleaseNote]                                   │
├──────────────────────────────────────────────────────────────┤
│                                            [btnConfirmPublish] │
└──────────────────────────────────────────────────────────────┘
```

### S04 frmOntologyQuery 本体资产查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmOntologyQuery / QUERY_LIST |
| 关联角色 | ROLE-01 本体建模师 |
| 关联行为/报表 | Q-01 / REP-01 |
| 说明 | 查询条件区 2 行×3 列；结果表格分页；支持导出 XLSX/CSV |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| txtModelKeyword | TEXTBOX | 模型关键词 | I | 否 | 模糊匹配模型编码/名称 |
| txtBusinessDomain | TEXTBOX | 业务域 | I | 否 | 精确/模糊匹配 |
| cboModelStatus | COMBO | 当前状态 | I | 否 | 草稿/已发布/已归档 |
| cboValidationResult | COMBO | 最近校验结论 | I | 否 | 未校验/通过/不通过 |
| dtpCreatedFrom | DATEPICKER | 创建时间从 | I | 否 | 创建时间起 |
| dtpCreatedTo | DATEPICKER | 创建时间到 | I | 否 | 创建时间止 |
| btnQuery | BUTTON | 查询 | — | — | Q-01 |
| btnReset | BUTTON | 重置 | — | — | 清空条件（无业务行为） |
| btnExport | BUTTON | 导出 | — | — | Q-01 结果导出 XLSX/CSV |
| grdResult | GRID | 查询结果 | O | — | 列见 REP-01 结果列 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actOntoQuery | 查询 | Q-01 | BUTTON | ROLE-01 |
| actOntoQueryExport | 导出 | Q-01 | BUTTON | ROLE-01 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 本体资产查询                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 模型关键词:[txtModelKeyword]  业务域:[txtBusinessDomain]  当前状态:(cboModelStatus) │
│ 最近校验结论:(cboValidationResult)  创建时间从:{dtpCreatedFrom}  到:{dtpCreatedTo} │
│ [btnQuery 查询] [btnReset 重置] [btnExport 导出]                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 模型编码 | 模型名称 | 业务域 | 当前状态 | 当前版本号 | 最近校验结论 | 元素数 │
│ | 发布版本数 | 业务负责人 | 最近更新时间                                  │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S05 frmKbList 知识库维护

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmKbList / LIST_MAINTENANCE |
| 关联角色 | ROLE-02 知识库管理员 |
| 关联行为 | FUNC-06、FUNC-09、FUNC-10 |
| 说明 | 列表 + 新增/编辑弹窗；行内启用/停用、作废 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnAdd | BUTTON | 新增 | — | — | 打开新增知识库弹窗 |
| grdList | GRID | 知识库列表 | O | — | 列：知识库编码、名称、关联本体模型、本体启用状态、文档数量、已索引文档数、知识库状态、操作 |
| txtKbCode | TEXTBOX | 知识库编码 | O | 否 | 只读（系统生成） |
| txtKbName | TEXTBOX | 知识库名称 | I_O | 是 | 知识库.知识库名称，REF-04 |
| txtaKbDesc | TEXTAREA | 知识库说明 | I_O | 否 | 知识库.知识库说明 |
| pslOntologyModel | POPUP_SELECT | 关联本体模型 | I_O | 否 | 知识库.关联本体模型（本体启用=启用时必填） |
| cboOntologyEnabled | COMBO | 本体启用状态 | I_O | 是 | 启用/停用 |
| btnSaveKb | BUTTON | 保存 | — | — | FUNC-06 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actKbAdd | 新增 | FUNC-06 | BUTTON | ROLE-02 |
| actKbEdit | 编辑 | FUNC-06 | BUTTON | ROLE-02 |
| actKbSave | 保存 | FUNC-06 | BUTTON | ROLE-02 |
| actKbToggle | 启用/停用 | FUNC-09 | BUTTON | ROLE-02 |
| actKbVoid | 作废 | FUNC-10 | BUTTON | ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 知识库维护                                                      [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnAdd 新增]                                                             │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 知识库编码 | 名称 | 关联本体模型 | 本体启用 | 文档数 | 已索引数 | 状态 | 操作 │
│ ...... | [编辑] [启用/停用] [作废]                                        │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（弹窗）┌──────────────────────────────────────────────────────────────┐
│ 新增/编辑知识库                                   [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 知识库编码:[txtKbCode](只读)   知识库名称:[txtKbName]         │
│ 关联本体模型:[pslOntologyModel…]  本体启用状态:(cboOntologyEnabled) │
│ 知识库说明:[txtaKbDesc]                                      │
├──────────────────────────────────────────────────────────────┤
│                                                   [btnSaveKb] │
└──────────────────────────────────────────────────────────────┘
```

### S06 frmKbDataSourceList 知识数据源

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmKbDataSourceList / LIST_MAINTENANCE |
| 关联角色 | ROLE-02 知识库管理员 |
| 关联行为 | FUNC-33、FUNC-34 |
| 说明 | 列表 + 新增/编辑弹窗；行内同步/启用停用。凭据加密保存、弹窗展示脱敏 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnAdd | BUTTON | 新增 | — | — | 打开新增数据源弹窗 |
| grdList | GRID | 知识数据源列表 | O | — | 列：所属知识库、数据源名称、接入类型、启用状态、最后同步时间、操作 |
| pslKb | POPUP_SELECT | 所属知识库 | I_O | 是 | 知识库引用 |
| txtDataSourceName | TEXTBOX | 数据源名称 | I_O | 是 | 知识数据源.数据源名称，INV-20 |
| cboAccessType | COMBO | 接入类型 | I_O | 是 | 文件上传/API拉取/对象存储/API推送 |
| txtaAccessConfig | TEXTAREA | 接入配置 | I_O | 是 | 凭据脱敏展示 |
| cboEnabled | COMBO | 启用状态 | I_O | 是 | 启用/停用 |
| btnSaveDataSource | BUTTON | 保存 | — | — | FUNC-33 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actDsAdd | 新增 | FUNC-33 | BUTTON | ROLE-02 |
| actDsEdit | 编辑 | FUNC-33 | BUTTON | ROLE-02 |
| actDsSave | 保存 | FUNC-33 | BUTTON | ROLE-02 |
| actDsToggle | 启用/停用 | FUNC-33 | BUTTON | ROLE-02 |
| actDsSync | 同步 | FUNC-34 | BUTTON | ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 知识数据源                                                      [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnAdd 新增]                                                             │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 所属知识库 | 数据源名称 | 接入类型 | 启用状态 | 最后同步时间 | 操作        │
│ ...... | [编辑] [同步] [启用/停用]                                        │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（弹窗）┌──────────────────────────────────────────────────────────────┐
│ 新增/编辑知识数据源                               [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 所属知识库:[pslKb…]            数据源名称:[txtDataSourceName] │
│ 接入类型:(cboAccessType)        启用状态:(cboEnabled)          │
│ 接入配置:[txtaAccessConfig]                                   │
├──────────────────────────────────────────────────────────────┤
│                                                [btnSaveDataSource] │
└──────────────────────────────────────────────────────────────┘
```

### S07 frmKbDocumentList 知识文档

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmKbDocumentList / LIST_MAINTENANCE |
| 关联角色 | ROLE-02 知识库管理员 |
| 关联行为 | FUNC-07、FUNC-08、FUNC-29 |
| 说明 | 列表 + 上传/录入弹窗；行内解析/重新解析、作废；展示解析任务标识/索引标识/失败原因 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnUpload | BUTTON | 上传/录入 | — | — | 打开上传/录入弹窗（FUNC-07） |
| grdList | GRID | 知识文档列表 | O | — | 列：所属知识库、文档名称、文档类型、文档状态、解析任务标识、最后索引时间、操作[解析][作废] |
| pslKb | POPUP_SELECT | 所属知识库 | I | 是 | 知识库引用 |
| pslDataSource | POPUP_SELECT | 来源数据源 | I | 否 | 可选；数据源同步生成时自动带出 |
| txtDocName | TEXTBOX | 文档名称 | I | 是 | 知识文档.文档名称 |
| cboDocType | COMBO | 文档类型 | I | 是 | 数据字典 DOC_TYPE |
| txtFileSource | TEXTBOX | 文件来源 | I | 是 | 上传文件标识或 URL |
| btnSaveDoc | BUTTON | 保存 | — | — | FUNC-07 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actDocUpload | 上传/录入 | FUNC-07 | BUTTON | ROLE-02 |
| actDocSave | 保存 | FUNC-07 | BUTTON | ROLE-02 |
| actDocParse | 解析/重新解析 | FUNC-08 | BUTTON | ROLE-02 |
| actDocVoid | 作废 | FUNC-29 | BUTTON | ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 知识文档                                                        [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnUpload 上传/录入]                                                     │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 所属知识库 | 文档名称 | 文档类型 | 文档状态 | 解析任务标识 | 最后索引时间 | 操作 │
│ ...... | [解析] [作废]                                                    │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（弹窗）┌──────────────────────────────────────────────────────────────┐
│ 上传/录入知识文档                                 [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 所属知识库:[pslKb…]            来源数据源:[pslDataSource…]    │
│ 文档名称:[txtDocName]          文档类型:(cboDocType)          │
│ 文件来源:[txtFileSource]                                      │
├──────────────────────────────────────────────────────────────┤
│                                                    [btnSaveDoc] │
└──────────────────────────────────────────────────────────────┘
```

### S08 frmKbDocQuery 知识库查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmKbDocQuery / QUERY_LIST |
| 关联角色 | ROLE-02 知识库管理员 |
| 关联行为/报表 | Q-02 / REP-02 |
| 说明 | 查询条件 2 行×3 列；结果表格分页 + 按知识库汇总；支持导出 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| pslKb | POPUP_SELECT | 知识库 | I | 否 | 选择知识库 |
| pslDataSource | POPUP_SELECT | 来源数据源 | I | 否 | 选择数据源 |
| cboDocStatus | COMBO | 文档状态 | I | 否 | 待解析/解析中/已索引/解析失败/作废中/已作废 |
| cboDocType | COMBO | 文档类型 | I | 否 | DOC_TYPE |
| dtpIndexFrom | DATEPICKER | 索引时间从 | I | 否 | 最后索引时间起 |
| dtpIndexTo | DATEPICKER | 索引时间到 | I | 否 | 最后索引时间止 |
| btnQuery | BUTTON | 查询 | — | — | Q-02 |
| btnExport | BUTTON | 导出 | — | — | Q-02 |
| grdResult | GRID | 查询结果 | O | — | 列见 REP-02 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actDocQuery | 查询 | Q-02 | BUTTON | ROLE-02 |
| actDocQueryExport | 导出 | Q-02 | BUTTON | ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 知识库查询                                                      [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 知识库:[pslKb…]          来源数据源:[pslDataSource…]  文档状态:(cboDocStatus) │
│ 文档类型:(cboDocType)    索引时间从:{dtpIndexFrom}    到:{dtpIndexTo}      │
│ [btnQuery 查询] [btnExport 导出]                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 知识库名称 | 数据源名称 | 文档编码 | 文档名称 | 文档类型 | 文档状态 | 解析任务标识 │
│ | 索引文档标识 | 文件大小KB | 最后索引时间 | 解析失败原因                 │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S09 frmKbSearchTest 知识检索测试

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmKbSearchTest / QUERY_LIST |
| 关联角色 | ROLE-02 知识库管理员 |
| 关联行为 | FUNC-11 |
| 说明 | 条件区 1 行×3 列；结果表格展示命中分块与来源文档（启用本体时可结合本体图谱增强检索，图不可用降级普通检索） |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| pslKb | POPUP_SELECT | 知识库 | I | 是 | 仅可选已启用知识库 |
| txtKeyword | TEXTBOX | 检索关键词/问题 | I | 是 | 检索输入 |
| cboDocType | COMBO | 文档类型 | I | 否 | DOC_TYPE（可选过滤） |
| btnSearch | BUTTON | 检索 | — | — | FUNC-11 |
| grdResult | GRID | 检索结果 | O | — | 列：分块序号、来源文档、命中分块摘要 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actKbSearch | 检索 | FUNC-11 | BUTTON | ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 知识检索测试                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 知识库:[pslKb…]  检索关键词:[txtKeyword]  文档类型:(cboDocType)           │
│ [btnSearch 检索]                                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 分块序号 | 来源文档 | 命中分块摘要                                         │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S10 frmOntologyGraphQuery 本体图谱查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmOntologyGraphQuery / QUERY_LIST |
| 关联角色 | ROLE-01 本体建模师、ROLE-02 知识库管理员 |
| 关联行为/报表 | Q-06 / REP-06 |
| 说明 | 对象实例为主行，链接摘要为计算列；支持 XLSX（双工作表）/CSV 导出 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| pslKb | POPUP_SELECT | 知识库 | I | 否 | 知识库筛选 |
| txtObjectTypeKey | TEXTBOX | 对象类型标识 | I | 否 | 对应对象类型元素标识 |
| txtCanonicalName | TEXTBOX | 规范名称 | I | 否 | 模糊匹配 |
| txtLinkTypeKey | TEXTBOX | 链接类型标识 | I | 否 | 对应链接类型元素标识 |
| cboObjectStatus | COMBO | 对象状态 | I | 否 | 有效/失效 |
| cboLinkStatus | COMBO | 链接状态 | I | 否 | 有效/失效 |
| btnQuery | BUTTON | 查询 | — | — | Q-06 |
| btnExport | BUTTON | 导出 | — | — | Q-06 |
| grdResult | GRID | 对象实例与链接结果 | O | — | 列见 REP-06 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actGraphQuery | 查询 | Q-06 | BUTTON | ROLE-01 / ROLE-02 |
| actGraphQueryExport | 导出 | Q-06 | BUTTON | ROLE-01 / ROLE-02 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 本体图谱查询                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 知识库:[pslKb…]  对象类型标识:[txtObjectTypeKey]  规范名称:[txtCanonicalName] │
│ 链接类型标识:[txtLinkTypeKey]  对象状态:(cboObjectStatus)  链接状态:(cboLinkStatus) │
│ [btnQuery 查询] [btnExport 导出]                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 知识库 | 本体模型 | 对象类型标识 | 对象实例编码 | 规范名称 | 对象状态 | 属性值摘要 │
│ | 来源文档 | 来源分块 | 有效链接数 | 链接摘要                              │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S11 frmSkillSourceList 技能来源

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmSkillSourceList / LIST_MAINTENANCE |
| 关联角色 | ROLE-03 技能管理员 |
| 关联行为 | FUNC-12 |
| 说明 | 列表 + 新增/编辑弹窗；行内启用/停用（均调用 FUNC-12） |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnAdd | BUTTON | 新增 | — | — | 打开新增弹窗 |
| grdList | GRID | 技能来源列表 | O | — | 列：来源编码、来源名称、来源类型、来源路径、来源状态、操作[编辑][启用/停用] |
| txtSourceName | TEXTBOX | 来源名称 | I_O | 是 | 技能来源.来源名称 |
| cboSourceType | COMBO | 来源类型 | I_O | 是 | 项目目录/用户目录/自定义目录/内置/远程仓库 |
| txtSourcePath | TEXTBOX | 来源路径 | I_O | 是 | REF-11 非空 |
| cboSourceStatus | COMBO | 来源状态 | I_O | 是 | 启用/停用 |
| txtaRemark | TEXTAREA | 备注 | I_O | 否 | 技能来源.备注 |
| btnSaveSource | BUTTON | 保存 | — | — | FUNC-12 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actSourceAdd | 新增 | FUNC-12 | BUTTON | ROLE-03 |
| actSourceEdit | 编辑 | FUNC-12 | BUTTON | ROLE-03 |
| actSourceSave | 保存 | FUNC-12 | BUTTON | ROLE-03 |
| actSourceToggle | 启用/停用 | FUNC-12 | BUTTON | ROLE-03 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 技能来源                                                        [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnAdd 新增]                                                             │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 来源编码 | 来源名称 | 来源类型 | 来源路径 | 来源状态 | 操作                │
│ ...... | [编辑] [启用/停用]                                               │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（弹窗）┌──────────────────────────────────────────────────────────────┐
│ 新增/编辑技能来源                                 [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 来源名称:[txtSourceName]        来源类型:(cboSourceType)      │
│ 来源路径:[txtSourcePath]        来源状态:(cboSourceStatus)    │
│ 备注:[txtaRemark]                                            │
├──────────────────────────────────────────────────────────────┤
│                                                 [btnSaveSource] │
└──────────────────────────────────────────────────────────────┘
```

### S12 frmSkillList 技能目录

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmSkillList / LIST_MAINTENANCE |
| 关联角色 | ROLE-03 技能管理员 |
| 关联行为 | FUNC-13、FUNC-14、FUNC-15、FUNC-16、FUNC-30 |
| 说明 | 工具栏导入技能；行内配置调用策略、启用/停用、下架、删除；导入/策略配置采用弹窗 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnImport | BUTTON | 导入技能 | — | — | 打开导入弹窗（FUNC-13） |
| grdList | GRID | 技能列表 | O | — | 列：技能标识、显示名称、来源、当前版本号、调用策略、技能状态、操作[调用策略][启用/停用][下架][删除] |
| pslSource | POPUP_SELECT | 技能来源 | I | 是 | 弹窗选择启用来源 |
| txtSkillKey | TEXTBOX | 技能标识 | I | 是 | REF-10 |
| txtSkillName | TEXTBOX | 显示名称 | I | 是 | 技能.显示名称 |
| txtVersionNo | TEXTBOX | 版本号 | I | 是 | 技能版本.版本号 |
| txtaSkillDesc | TEXTAREA | 技能描述 | I | 是 | 技能.技能描述 |
| txtaInstruction | TEXTAREA | 指令内容 | I | 是 | 技能版本.指令内容（SKILL.md 正文） |
| btnImportConfirm | BUTTON | 确认导入 | — | — | FUNC-13 |
| cboInvocationPolicy | COMBO | 调用策略 | I | 是 | 模型与用户均可调用/仅模型调用/仅用户调用/均不可调用 |
| btnSavePolicy | BUTTON | 保存策略 | — | — | FUNC-14 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actSkillImport | 导入技能 | FUNC-13 | BUTTON | ROLE-03 |
| actSkillImportConfirm | 确认导入 | FUNC-13 | BUTTON | ROLE-03 |
| actSkillPolicy | 调用策略 | FUNC-14 | BUTTON | ROLE-03 |
| actSkillPolicySave | 保存策略 | FUNC-14 | BUTTON | ROLE-03 |
| actSkillToggle | 启用/停用 | FUNC-15 | BUTTON | ROLE-03 |
| actSkillRemove | 下架 | FUNC-16 | BUTTON | ROLE-03 |
| actSkillDelete | 删除 | FUNC-30 | BUTTON | ROLE-03 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 技能目录                                                        [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnImport 导入技能]                                                      │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 技能标识 | 显示名称 | 来源 | 当前版本号 | 调用策略 | 技能状态 | 操作      │
│ ...... | [调用策略] [启用/停用] [下架] [删除]                             │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（导入弹窗）┌──────────────────────────────────────────────────────────┐
│ 导入技能                                          [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 技能来源:[pslSource…]          版本号:[txtVersionNo]          │
│ 技能标识:[txtSkillKey]         显示名称:[txtSkillName]        │
│ 技能描述:[txtaSkillDesc]                                      │
│ 指令内容:[txtaInstruction]                                    │
├──────────────────────────────────────────────────────────────┤
│                                             [btnImportConfirm] │
└──────────────────────────────────────────────────────────────┘
（策略弹窗）┌────────────────────────────────────────────────┐
│ 调用策略                                          [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 调用策略:(cboInvocationPolicy)                               │
├──────────────────────────────────────────────────────────────┤
│                                               [btnSavePolicy] │
└──────────────────────────────────────────────────────────────┘
```

### S13 frmSkillQuery 技能绑定查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmSkillQuery / QUERY_LIST |
| 关联角色 | ROLE-03 技能管理员、ROLE-04 Agent 应用管理员 |
| 关联行为/报表 | Q-03 / REP-03 |
| 说明 | 条件区 2 行×3 列；结果展示绑定统计与绑定应用列表；支持导出 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| pslSource | POPUP_SELECT | 技能来源 | I | 否 | 来源筛选 |
| cboSkillStatus | COMBO | 技能状态 | I | 否 | 已登记/已启用/已停用/已下架 |
| cboInvocationPolicy | COMBO | 调用策略 | I | 否 | 四种策略 |
| cboHasValidBinding | COMBO | 是否被有效绑定 | I | 否 | 是/否 |
| pslBoundApp | POPUP_SELECT | 绑定应用 | I | 否 | 选择 Agent 应用 |
| txtKeyword | TEXTBOX | 技能关键词 | I | 否 | 技能标识/显示名称模糊 |
| btnQuery | BUTTON | 查询 | — | — | Q-03 |
| btnExport | BUTTON | 导出 | — | — | Q-03 |
| grdResult | GRID | 查询结果 | O | — | 列见 REP-03 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actSkillQuery | 查询 | Q-03 | BUTTON | ROLE-03 / ROLE-04 |
| actSkillQueryExport | 导出 | Q-03 | BUTTON | ROLE-03 / ROLE-04 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 技能绑定查询                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 技能来源:[pslSource…]  技能状态:(cboSkillStatus)  调用策略:(cboInvocationPolicy) │
│ 是否被有效绑定:(cboHasValidBinding)  绑定应用:[pslBoundApp…]  技能关键词:[txtKeyword] │
│ [btnQuery 查询] [btnExport 导出]                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 技能编码 | 技能标识 | 显示名称 | 所属来源 | 当前版本号 | 调用策略 | 技能状态 │
│ | 启用时间 | 有效绑定应用数 | 失效绑定应用数 | 绑定应用                   │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S14 frmAgentAppList Agent 应用维护

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmAgentAppList / LIST_MAINTENANCE |
| 关联角色 | ROLE-04 Agent 应用管理员 |
| 关联行为 | FUNC-17、FUNC-21、FUNC-22、FUNC-31 |
| 说明 | 列表 + 新增/编辑弹窗；行内停用/归档/删除草稿 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnAdd | BUTTON | 新增 | — | — | 打开新增应用弹窗 |
| grdList | GRID | Agent 应用列表 | O | — | 列：应用标识、应用名称、默认模型、应用状态、引用健康状态、当前版本号、操作 |
| txtAppKey | TEXTBOX | 应用标识 | I_O | 是 | REF-12 |
| txtAppName | TEXTBOX | 应用名称 | I_O | 是 | Agent 应用.应用名称 |
| txtDefaultModel | TEXTBOX | 默认模型 | I_O | 是 | Agent 应用.默认模型 |
| txtaAppDesc | TEXTAREA | 应用说明 | I_O | 否 | Agent 应用.应用说明 |
| btnSaveApp | BUTTON | 保存 | — | — | FUNC-17 |
| btnCancel | BUTTON | 取消 | — | — | 关闭弹窗 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actAppAdd | 新增 | FUNC-17 | BUTTON | ROLE-04 |
| actAppEdit | 编辑 | FUNC-17 | BUTTON | ROLE-04 |
| actAppSave | 保存 | FUNC-17 | BUTTON | ROLE-04 |
| actAppDisable | 停用 | FUNC-21 | BUTTON | ROLE-04 |
| actAppArchive | 归档 | FUNC-22 | BUTTON | ROLE-04 |
| actAppDelete | 删除 | FUNC-31 | BUTTON | ROLE-04 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Agent 应用维护                                                  [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnAdd 新增]                                                             │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 应用标识 | 应用名称 | 默认模型 | 应用状态 | 引用健康状态 | 当前版本号 | 操作 │
│ ...... | [编辑] [停用] [归档] [删除]                                      │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（弹窗）┌──────────────────────────────────────────────────────────────┐
│ 新增/编辑 Agent 应用                              [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 应用标识:[txtAppKey]            应用名称:[txtAppName]         │
│ 默认模型:[txtDefaultModel]                                    │
│ 应用说明:[txtaAppDesc]                                        │
├──────────────────────────────────────────────────────────────┤
│                                                    [btnSaveApp] │
└──────────────────────────────────────────────────────────────┘
```

### S15 frmAgentAppConfig 应用配置与发布（主从表）

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmAgentAppConfig / MASTER_DETAIL_FORM |
| 关联角色 | ROLE-04 Agent 应用管理员 |
| 关联行为 | FUNC-17、FUNC-18、FUNC-19、FUNC-20 |
| 说明 | 主表展示应用信息（一行 3 个控件）；从表应用能力绑定表格内动态维护；底部测试运行/发布按钮 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| txtAppKey | TEXTBOX | 应用标识 | O | — | 只读 |
| txtAppName | TEXTBOX | 应用名称 | I_O | 是 | Agent 应用.应用名称 |
| txtDefaultModel | TEXTBOX | 默认模型 | I_O | 是 | Agent 应用.默认模型 |
| txtAppStatus | TEXTBOX | 应用状态 | O | — | 只读展示 |
| txtRefHealth | TEXTBOX | 引用健康状态 | O | — | 只读展示（正常/需重新发布） |
| txtCurrentVersion | TEXTBOX | 当前版本号 | O | — | 只读展示 |
| grdBinding | GRID | 应用能力绑定（从表） | I_O | — | 列：绑定类型、绑定目标、绑定状态、绑定说明、[删除] |
| btnAddRow | BUTTON | 增加绑定行 | — | — | 从表增加一行（行内选择绑定类型/目标） |
| btnSaveBinding | BUTTON | 保存绑定 | — | — | FUNC-18 |
| btnSaveApp | BUTTON | 保存应用 | — | — | FUNC-17 |
| btnTestRun | BUTTON | 测试运行 | — | — | FUNC-19 |
| btnPublish | BUTTON | 发布 | — | — | FUNC-20 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actAppCfgSaveApp | 保存应用 | FUNC-17 | BUTTON | ROLE-04 |
| actAppCfgSaveBinding | 保存绑定 | FUNC-18 | BUTTON | ROLE-04 |
| actAppCfgTestRun | 测试运行 | FUNC-19 | BUTTON | ROLE-04 |
| actAppCfgPublish | 发布 | FUNC-20 | SUBMIT | ROLE-04 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 应用配置与发布（主从表）                                        [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 应用标识:[txtAppKey]  应用名称:[txtAppName]  默认模型:[txtDefaultModel]   │
│ 应用状态:[txtAppStatus]  引用健康:[txtRefHealth]  当前版本号:[txtCurrentVersion] │
├──────────────────────────────────────────────────────────────────────────┤
│ 应用能力绑定（从表，表格内动态维护）                                      │
│ @grdBinding                                                               │
│ 绑定类型 | 绑定目标 | 绑定状态 | 绑定说明 | [删除]                       │
│ [btnAddRow 增加绑定行]                                                    │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnSaveApp 保存应用] [btnSaveBinding 保存绑定] [btnTestRun 测试运行]     │
│ [btnPublish 发布]                                                         │
└──────────────────────────────────────────────────────────────────────────┘
```

### S16 frmAgentAppQuery Agent 应用查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmAgentAppQuery / QUERY_LIST |
| 关联角色 | ROLE-04 Agent 应用管理员、ROLE-06 应用使用者 |
| 关联行为/报表 | Q-04 / REP-04 |
| 说明 | 条件区 2 行×3 列；结果表格分页；需重新发布优先排序；支持导出 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| cboAppStatus | COMBO | 应用状态 | I | 否 | 草稿/已发布/已停用/已归档 |
| cboRefHealth | COMBO | 引用健康状态 | I | 否 | 正常/需重新发布 |
| txtDefaultModel | TEXTBOX | 默认模型 | I | 否 | 精确匹配 |
| cboVersionStatus | COMBO | 版本状态 | I | 否 | 生效中/已停用/已归档 |
| dtpReleaseFrom | DATEPICKER | 生效版本发布时间从 | I | 否 | 起 |
| dtpReleaseTo | DATEPICKER | 生效版本发布时间到 | I | 否 | 止 |
| btnQuery | BUTTON | 查询 | — | — | Q-04 |
| btnExport | BUTTON | 导出 | — | — | Q-04 |
| grdResult | GRID | 查询结果 | O | — | 列见 REP-04 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actAppQuery | 查询 | Q-04 | BUTTON | ROLE-04 / ROLE-06 |
| actAppQueryExport | 导出 | Q-04 | BUTTON | ROLE-04 / ROLE-06 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Agent 应用查询                                                  [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 应用状态:(cboAppStatus)  引用健康状态:(cboRefHealth)  默认模型:[txtDefaultModel] │
│ 版本状态:(cboVersionStatus)  发布时间从:{dtpReleaseFrom}  到:{dtpReleaseTo} │
│ [btnQuery 查询] [btnExport 导出]                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 应用编码 | 应用标识 | 应用名称 | 默认模型 | 应用状态 | 引用健康状态 | 当前版本号 │
│ | 生效版本号 | 生效版本发布时间 | 版本总数 | 生效中版本数 | 有效绑定数 | 失效绑定数 │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### S17 frmAgentRun 应用运行（单表）

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmAgentRun / SINGLE_FORM |
| 关联角色 | ROLE-06 应用使用者 |
| 关联行为 | FUNC-32 |
| 说明 | 选择已发布应用发起会话；一行 2 个属性控件，会话输入占整行 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| pslApp | POPUP_SELECT | 选择应用 | I | 是 | 仅可选已发布应用（对象引用） |
| txtActiveVersion | TEXTBOX | 当前生效版本 | O | — | 只读回显 |
| txtDefaultModel | TEXTBOX | 默认模型 | O | — | 只读回显 |
| txtRefHealth | TEXTBOX | 引用健康状态 | O | — | 只读回显；正常才可运行 |
| txtaSessionInput | TEXTAREA | 会话输入 | I | 是 | 会话内容/问题 |
| btnStartSession | BUTTON | 发起会话 | — | — | FUNC-32 |
| btnCancel | BUTTON | 取消 | — | — | 清空/关闭（无业务行为） |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actAgentRunStart | 发起会话 | FUNC-32 | SUBMIT | ROLE-06 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 应用运行                                                        [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 选择应用:[pslApp…]              当前生效版本:[txtActiveVersion]           │
│ 默认模型:[txtDefaultModel]      引用健康状态:[txtRefHealth]               │
│ 会话输入:[txtaSessionInput]                                               │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnStartSession 发起会话] [btnCancel 取消]                               │
└──────────────────────────────────────────────────────────────────────────┘
```

### S18 frmPluginManager 组合包与插件

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmPluginManager / LIST_MAINTENANCE |
| 关联角色 | ROLE-05 平台管理员 |
| 关联行为 | FUNC-23、FUNC-24、FUNC-25、FUNC-26 |
| 说明 | 工具栏刷新（浏览清单）/安装组合包；行内卸载、启用/停用插件项、查看兼容性与配置；复用 DSH plugin-manager/plugin-market |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| btnRefresh | BUTTON | 浏览/刷新清单 | — | — | FUNC-23 |
| btnInstall | BUTTON | 安装组合包 | — | — | 打开安装组合包弹窗（FUNC-24） |
| grdList | GRID | 组合包与插件列表 | O | — | 列：组合包名称、版本、安装状态、启用状态、插件名称、插件版本、兼容状态、插件项启用状态、操作[卸载][启用/停用][兼容与配置] |
| txtBundleName | TEXTBOX | 组合包名称 | I | 是 | 待安装组合包标识 |
| txtBundleVersion | TEXTBOX | 组合包版本 | I | 否 | 待安装组合包版本（空为最新） |
| btnConfirmInstall | BUTTON | 确认安装 | — | — | FUNC-24 |
| btnCancel | BUTTON | 取消/关闭 | — | — | 无业务行为（关闭弹窗） |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actPluginRefresh | 浏览/刷新清单 | FUNC-23 | BUTTON | ROLE-05 |
| actPluginInstall | 安装组合包 | FUNC-24 | BUTTON | ROLE-05 |
| actPluginInstallConfirm | 确认安装 | FUNC-24 | SUBMIT | ROLE-05 |
| actPluginUninstall | 卸载组合包 | FUNC-24 | BUTTON | ROLE-05 |
| actPluginToggle | 启用/停用插件项 | FUNC-25 | BUTTON | ROLE-05 |
| actPluginViewCompat | 查看兼容性与配置 | FUNC-26 | BUTTON | ROLE-05 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 组合包与插件                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ [btnRefresh 浏览/刷新清单] [btnInstall 安装组合包]                        │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdList                                                                  │
│ 组合包名称 | 版本 | 安装状态 | 启用状态 | 插件名称 | 插件版本 | 兼容状态 │
│ | 插件项启用状态 | 操作[卸载][启用/停用][兼容与配置]                      │
│ [分页: 共N条 | 上一页 | 下一页]                                           │
└──────────────────────────────────────────────────────────────────────────┘
（点击"安装组合包"弹出对话框）
┌──────────────────────────────────────────────────────────────┐
│ 安装组合包                                        [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 组合包名称:[txtBundleName]    组合包版本:[txtBundleVersion]  │
├──────────────────────────────────────────────────────────────┤
│                                              [btnConfirmInstall] │
└──────────────────────────────────────────────────────────────┘
（点击"兼容与配置"弹出只读详情对话框）
┌──────────────────────────────────────────────────────────────┐
│ 插件兼容性与配置                                  [btnCancel] │
├──────────────────────────────────────────────────────────────┤
│ 插件名称 / 版本 / 所属组合包 / 兼容状态 / 启用配置摘要        │
└──────────────────────────────────────────────────────────────┘
```

### S19 frmPluginQuery 插件状态查询

| 项目 | 内容 |
|---|---|
| screenId / screenType | frmPluginQuery / QUERY_LIST |
| 关联角色 | ROLE-05 平台管理员 |
| 关联行为/报表 | Q-05 / REP-05 |
| 说明 | 条件区 2 行×3 列；结果表格分页；支持导出 |

**界面元素**：

| id | type | label | io | required | dataBinding / 说明 |
|---|---|---|---|---|---|
| cboInstallStatus | COMBO | 安装状态 | I | 否 | 已安装/未安装/安装失败 |
| cboBundleEnableStatus | COMBO | 组合包启用状态 | I | 否 | 已启用/未启用 |
| cboCompatStatus | COMBO | 插件兼容状态 | I | 否 | 兼容/不兼容/未知 |
| cboPluginEnabledStatus | COMBO | 插件项启用状态 | I | 否 | 启用/禁用/未配置 |
| txtBundleKeyword | TEXTBOX | 组合包关键词 | I | 否 | 组合包名称模糊 |
| txtPluginKeyword | TEXTBOX | 插件关键词 | I | 否 | 插件名称模糊 |
| btnQuery | BUTTON | 查询 | — | — | Q-05 |
| btnExport | BUTTON | 导出 | — | — | Q-05 |
| grdResult | GRID | 查询结果 | O | — | 列见 REP-05 |

**操作功能点**：

| actionId | name | behaviorRef | actionType | permissionRef |
|---|---|---|---|---|
| actPluginQuery | 查询 | Q-05 | BUTTON | ROLE-05 |
| actPluginQueryExport | 导出 | Q-05 | BUTTON | ROLE-05 |

**ASCII 布局**：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ 插件状态查询                                                    [btnExit] │
├──────────────────────────────────────────────────────────────────────────┤
│ 安装状态:(cboInstallStatus)  组合包启用状态:(cboBundleEnableStatus)  插件兼容状态:(cboCompatStatus) │
│ 插件项启用状态:(cboPluginEnabledStatus)  组合包关键词:[txtBundleKeyword]  插件关键词:[txtPluginKeyword] │
│ [btnQuery 查询] [btnExport 导出]                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ @grdResult                                                                │
│ 组合包名称 | 组合包版本 | 安装状态 | 启用状态 | 插件总数 | 兼容插件数 | 不兼容插件数 │
│ | 插件名称 | 插件版本 | 插件说明 | 兼容状态 | 启用状态 | 配置来源 | 最后修改时间 │
│ [分页: 共N条 | 第1/20页 | 上一页 | 下一页]                                │
└──────────────────────────────────────────────────────────────────────────┘
```

## 5. 操作功能点—M2 行为覆盖核对表（34 FUNC + 6 Q）

| 行为编号 | 覆盖屏幕/操作功能点 |
|---|---|
| FUNC-01 | S01 actOntoModelAdd/Edit/Save；S02 actElementSave |
| FUNC-02 | S01 actOntoModelValidate；S02 actElementValidate |
| FUNC-03 | S01 actOntoModelPublish；S02 actElementPublish；S03 actReleaseNew/Confirm |
| FUNC-04 | S01 actOntoModelArchive；S02 actElementArchive |
| FUNC-05 | S01 actOntoModelImport/Export；S02 actElementImport/Export |
| FUNC-27 | S03 actReleaseOffline/Archive |
| FUNC-28 | S01 actOntoModelDelete |
| Q-01 | S04 actOntoQuery/Export |
| FUNC-06 | S05 actKbAdd/Edit/Save |
| FUNC-07 | S07 actDocUpload/Save |
| FUNC-08 | S07 actDocParse |
| FUNC-09 | S05 actKbToggle |
| FUNC-10 | S05 actKbVoid |
| FUNC-29 | S07 actDocVoid |
| FUNC-11 | S09 actKbSearch |
| FUNC-33 | S06 actDsAdd/Edit/Save/Toggle |
| FUNC-34 | S06 actDsSync |
| Q-02 | S08 actDocQuery/Export |
| Q-06 | S10 actGraphQuery/Export |
| FUNC-12 | S11 actSourceAdd/Edit/Save/Toggle |
| FUNC-13 | S12 actSkillImport/ImportConfirm |
| FUNC-14 | S12 actSkillPolicy/PolicySave |
| FUNC-15 | S12 actSkillToggle |
| FUNC-16 | S12 actSkillRemove |
| FUNC-30 | S12 actSkillDelete |
| Q-03 | S13 actSkillQuery/Export |
| FUNC-17 | S14 actAppAdd/Edit/Save；S15 actAppCfgSaveApp |
| FUNC-18 | S15 actAppCfgSaveBinding |
| FUNC-19 | S15 actAppCfgTestRun |
| FUNC-20 | S15 actAppCfgPublish |
| FUNC-21 | S14 actAppDisable |
| FUNC-22 | S14 actAppArchive |
| FUNC-31 | S14 actAppDelete |
| FUNC-32 | S17 actAgentRunStart |
| Q-04 | S16 actAppQuery/Export |
| FUNC-23 | S18 actPluginRefresh |
| FUNC-24 | S18 actPluginInstall/Uninstall |
| FUNC-25 | S18 actPluginToggle |
| FUNC-26 | S18 actPluginViewCompat |
| Q-05 | S19 actPluginQuery/Export |

> 核对结论：34 个 FUNC 与 6 个 Q 均至少被 1 个 MU 操作功能点引用（无孤儿 USER_ACTION 行为）；所有 ActionPoint 的 behaviorRef 均指向已定义的 M2 行为；无审批功能界面，故不适用保存草稿/提交双按钮；控件类型映射与布局规则符合 V9 第 8 章（待 Q-7 确认）。
