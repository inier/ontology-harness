import type { ClientMenuContribution } from '@ontology-harness/contracts';

/** menu-ontology 及四个叶子菜单：逐字取自 yaml/mu-ui-model.yaml L7~L21 */
export const ONTOLOGY_MENU: ClientMenuContribution = {
  menuId: 'menu-ontology',
  name: '本体建模',
  children: [
    { menuId: 'menu-onto-model', name: '本体模型维护', screenRef: 'frmOntologyModelList' },
    { menuId: 'menu-onto-element', name: '本体元素定义', screenRef: 'frmOntologyElementEdit' },
    { menuId: 'menu-onto-release', name: '本体发布版本', screenRef: 'frmOntologyReleaseList' },
    { menuId: 'menu-onto-query', name: '本体资产查询', screenRef: 'frmOntologyQuery' },
  ],
};
