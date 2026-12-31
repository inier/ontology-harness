import type { ClientMenuContribution } from '@ontology-harness/contracts';

/**
 * menu-kb 及六个叶子菜单：逐字取自 yaml/mu-ui-model.yaml L22~L42。
 * Slice 4 补齐 S10（frmOntologyGraphQuery / Q-06）后六个叶子全部有屏幕，
 * 贡献菜单与 yaml 副本一致，不再剔除任何叶子。
 */
export const KNOWLEDGE_MENU: ClientMenuContribution = {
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
