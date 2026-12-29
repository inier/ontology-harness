import type { ClientScreenContribution } from '@ontology-harness/contracts';

/** S02 frmOntologyElementEdit：6 个操作点，逐字取自 yaml/mu-ui-model.yaml L207~L301 */
export const ONTOLOGY_ELEMENT_EDIT_SCREEN: ClientScreenContribution = {
  screenId: 'frmOntologyElementEdit',
  name: '本体元素定义',
  screenType: 'MASTER_DETAIL_FORM',
  prototypeRef: 'S02',
  actions: [
    { actionId: 'actElementSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actElementValidate', name: '校验', actionType: 'BUTTON', behaviorRef: 'FUNC-02', permissionRef: ['PERM-FUNC-02'] },
    { actionId: 'actElementPublish', name: '发布', actionType: 'BUTTON', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actElementArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-04', permissionRef: ['PERM-FUNC-04'] },
    { actionId: 'actElementImport', name: '导入', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
    { actionId: 'actElementExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
  ],
};