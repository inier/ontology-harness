import type { ActionInputRequirement } from '@ontology-harness/client-kit';

const ASSET_ROW_REQUIRED = '请先在列表中选择一行知识资产';
const MEMORY_ROW_REQUIRED = '请先在列表中选择一行纠错记忆';

const assetRow: ActionInputRequirement = { binding: 'assetId', kind: 'selection', message: ASSET_ROW_REQUIRED };
const memoryRow: ActionInputRequirement = { binding: 'memoryId', kind: 'selection', message: MEMORY_ROW_REQUIRED };

export const GOVERNANCE_DASHBOARD_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actGovDashboardQuery: [],
  actGovFreshnessScan: [],
  actGovDashboardExport: [],
};

export const KNOWLEDGE_FRESHNESS_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actFreshnessQuery: [],
  actFreshnessScan: [],
  actFreshnessRefresh: [assetRow],
  actFreshnessRunTasks: [],
  actFreshnessExport: [],
};

export const CORRECTION_MEMORY_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actCorrectionAdd: [],
  actCorrectionSave: [
    { binding: 'question', kind: 'field', message: '问题不能为空' },
    { binding: 'wrongAnswer', kind: 'field', message: '错误答案不能为空' },
    { binding: 'correction', kind: 'field', message: '纠正结果不能为空' },
    { binding: 'memoryType', kind: 'field', message: '记忆类型不能为空' },
  ],
  actCorrectionVoid: [memoryRow],
  actCorrectionQuery: [],
  actCorrectionReuse: [
    { binding: 'reuseQuestion', kind: 'field', message: '请输入用于复用测试的问题' },
  ],
  actCorrectionExport: [],
};

const INPUTS_BY_SCREEN: Readonly<Record<string, Readonly<Record<string, readonly ActionInputRequirement[]>>>> = {
  frmGovernanceDashboard: GOVERNANCE_DASHBOARD_INPUTS,
  frmKnowledgeFreshnessList: KNOWLEDGE_FRESHNESS_INPUTS,
  frmCorrectionMemoryList: CORRECTION_MEMORY_INPUTS,
};

export function governanceActionInputs(
  screenId: string,
  actionId: string,
): readonly ActionInputRequirement[] {
  return INPUTS_BY_SCREEN[screenId]?.[actionId] ?? [];
}
