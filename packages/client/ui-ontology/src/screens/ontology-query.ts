import type { ClientScreenContribution } from '@ontology-harness/contracts';

/** S04 frmOntologyQuery：2 个操作点，逐字取自 yaml/mu-ui-model.yaml L382~L458 */
export const ONTOLOGY_QUERY_SCREEN: ClientScreenContribution = {
  screenId: 'frmOntologyQuery',
  name: '本体资产查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S04',
  actions: [
    { actionId: 'actOntoQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-01', permissionRef: ['PERM-Q-01'] },
    { actionId: 'actOntoQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-01', permissionRef: ['PERM-Q-01'] },
  ],
};