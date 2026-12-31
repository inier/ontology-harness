import type { ClientMenuContribution } from '@ontology-harness/contracts';

/**
 * menu-skill 及三个叶子菜单：逐字取自 yaml/mu-ui-model.yaml L43~L54。
 * 三个叶子在 Slice 5 全部有屏幕，贡献菜单与 yaml 副本一致，不剔除任何叶子。
 */
export const SKILL_MENU: ClientMenuContribution = {
  menuId: 'menu-skill',
  name: '技能管理',
  children: [
    { menuId: 'menu-skill-source', name: '技能来源', screenRef: 'frmSkillSourceList' },
    { menuId: 'menu-skill-catalog', name: '技能目录', screenRef: 'frmSkillList' },
    { menuId: 'menu-skill-query', name: '技能绑定查询', screenRef: 'frmSkillQuery' },
  ],
};