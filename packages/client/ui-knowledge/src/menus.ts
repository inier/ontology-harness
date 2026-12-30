import type { ClientMenuContribution, ClientMenuLeaf } from '@ontology-harness/contracts';

/**
 * menu-kb 及六个叶子菜单：逐字取自 yaml/mu-ui-model.yaml L22~L40。
 * KNOWLEDGE_MENU_MU 是 yaml 原样副本（保真核对用）；KNOWLEDGE_MENU 是实际贡献给宿主的菜单，
 * 剔除 Slice 4 非目标叶子 menu-kb-graph-query（frmOntologyGraphQuery / Q-06 本切片不实现），
 * 避免贡献一个没有屏幕的死菜单项。剔除项在 KNOWLEDGE_MENU_DEFERRED_LEAVES 中显式登记。
 */
export const KNOWLEDGE_MENU_MU: ClientMenuContribution = {
  menuId: 'menu-kb',
  name: '知识库',
  children: [
    { menuId: 'menu-kb-base', name: '知识库维护', screenRef: 'frmKbList' },
    { menuId: 'menu-kb-datasource', name: '知识数据源', screenRef: 'frmKbDataSourceList' },
    { menuId: 'menu-kb-document', name: '知识文档', screenRef: 'frmKbDocumentList' },
    { menuId: 'menu-kb-doc-query', name: '知识库查询', screenRef: 'frmKbDocQuery' },
    { menuId: 'menu-kb-search', name: '知识检索测试', screenRef: 'frmKbSearchTest' },
    { menuId: 'menu-kb-graph-query', name: '本体图谱查询', screenRef: 'frmOntologyGraphQuery' },
  ],
};

/** Slice 4 非目标叶子：Q-06 / REP-06 / S10 本体图谱查询 */
export const KNOWLEDGE_MENU_DEFERRED_LEAVES: readonly ClientMenuLeaf[] = [
  { menuId: 'menu-kb-graph-query', name: '本体图谱查询', screenRef: 'frmOntologyGraphQuery' },
];

export const KNOWLEDGE_MENU_DEFERRED_REASON = '本体图谱查询属 Slice 4（Q-06 / REP-06 / S10），本切片不实现';

const deferredIds = new Set(KNOWLEDGE_MENU_DEFERRED_LEAVES.map((leaf) => leaf.menuId));

/** 实际贡献菜单：menu-kb 的五个已实现叶子，顺序与 yaml 一致 */
export const KNOWLEDGE_MENU: ClientMenuContribution = {
  menuId: KNOWLEDGE_MENU_MU.menuId,
  name: KNOWLEDGE_MENU_MU.name,
  children: (KNOWLEDGE_MENU_MU.children ?? []).filter((leaf) => !deferredIds.has(leaf.menuId)),
};