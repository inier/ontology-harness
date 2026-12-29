import type { ClientScreenContribution } from '@ontology-harness/contracts';

/** S03 frmOntologyReleaseList：4 个操作点，逐字取自 yaml/mu-ui-model.yaml L302~L381 */
export const ONTOLOGY_RELEASE_LIST_SCREEN: ClientScreenContribution = {
  screenId: 'frmOntologyReleaseList',
  name: '本体发布版本',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S03',
  actions: [
    { actionId: 'actReleaseNew', name: '发布新版本', actionType: 'SUBMIT', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actReleaseConfirm', name: '确认发布', actionType: 'SUBMIT', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actReleaseOffline', name: '下线', actionType: 'BUTTON', behaviorRef: 'FUNC-27', permissionRef: ['PERM-FUNC-27'] },
    { actionId: 'actReleaseArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-27', permissionRef: ['PERM-FUNC-27'] },
  ],
};