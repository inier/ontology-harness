import type { ClientScreenContribution } from '@ontology-harness/contracts';

/** S01 frmOntologyModelList：9 个操作点，逐字取自 yaml/mu-ui-model.yaml L80~L206 */
export const ONTOLOGY_MODEL_LIST_SCREEN: ClientScreenContribution = {
  screenId: 'frmOntologyModelList',
  name: '本体模型维护',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S01',
  actions: [
    { actionId: 'actOntoModelAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelDelete', name: '删除', actionType: 'BUTTON', behaviorRef: 'FUNC-28', permissionRef: ['PERM-FUNC-28'] },
    { actionId: 'actOntoModelValidate', name: '校验', actionType: 'BUTTON', behaviorRef: 'FUNC-02', permissionRef: ['PERM-FUNC-02'] },
    { actionId: 'actOntoModelPublish', name: '发布', actionType: 'BUTTON', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actOntoModelArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-04', permissionRef: ['PERM-FUNC-04'] },
    { actionId: 'actOntoModelImport', name: '导入', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
    { actionId: 'actOntoModelExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
  ],
};