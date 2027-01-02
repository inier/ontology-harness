import type { ClientMenuContribution } from '@ontology-harness/contracts';

export const GOVERNANCE_MENU: ClientMenuContribution = {
  menuId: 'menu-governance',
  name: '治理观测',
  children: [
    { menuId: 'menu-gov-dashboard', name: '治理总览', screenRef: 'frmGovernanceDashboard' },
    { menuId: 'menu-gov-freshness', name: '知识保鲜', screenRef: 'frmKnowledgeFreshnessList' },
    { menuId: 'menu-gov-correction', name: '纠错记忆', screenRef: 'frmCorrectionMemoryList' },
  ],
};
