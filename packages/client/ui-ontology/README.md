# @ontology-harness/ui-ontology

本体建模域 **Client 界面插件包**。本切片只交付 MU 元数据（菜单、屏幕、操作点），**不做完整页面渲染**。

## 贡献内容

- 菜单 `menu-ontology`「本体建模」及 4 个叶子菜单（yaml/mu L7~L21）。
- 4 个屏幕与 21 个操作点，`prototypeRef` 对应 UI 原型 S01~S04：

| 屏幕 | 名称 | 类型 | 原型 | 操作点数 |
| --- | --- | --- | --- | --- |
| `frmOntologyModelList` | 本体模型维护 | LIST_MAINTENANCE | S01 | 9 |
| `frmOntologyElementEdit` | 本体元素定义 | MASTER_DETAIL_FORM | S02 | 6 |
| `frmOntologyReleaseList` | 本体发布版本 | LIST_MAINTENANCE | S03 | 4 |
| `frmOntologyQuery` | 本体资产查询 | QUERY_LIST | S04 | 2 |

每个操作点的 `behaviorRef` 必须存在于 `@ontology-harness/contracts` 行为台账，
`permissionRef` 必须与该行为的 `requiredPermissions` 完全一致；`tests/ui-ontology.test.ts` 对此逐项断言。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-ontology`、`runtime=client`、`entry=./dist/client.js`，
并列出菜单与 4 个屏幕；`exports["./client"]` 指向同一入口。
`apply(ctx)` 通过 `ctx.provide('ontology-ui', ontologyClientManifest)` 贡献清单。

DSH 运行时未引入（仅 optional peerDependency 声明），**未在真实 DSH 运行时中装载验证**。

`actOntoQueryExport` 只登记操作点元数据，XLSX/CSV 导出未实现（根 README OPEN-04）。

```bash
pnpm --filter @ontology-harness/ui-ontology test
pnpm --filter @ontology-harness/ui-ontology build
```
