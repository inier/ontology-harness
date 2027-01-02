import { describe, expect, it } from 'vitest';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import { createGovernanceUiController } from '../src/controllers/index.js';
import { GOVERNANCE_DASHBOARD_SCREEN } from '../src/screens/governance-dashboard.js';
import { KNOWLEDGE_FRESHNESS_LIST_SCREEN } from '../src/screens/knowledge-freshness-list.js';
import { CORRECTION_MEMORY_LIST_SCREEN } from '../src/screens/correction-memory-list.js';
import {
  createFakeGovernanceGateway,
  freshnessAsset,
  correctionMemory,
} from './fake-gateway.js';

function capture(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error('预期抛出 DomainError，但函数正常返回');
}

describe('治理观测界面控制器聚合', () => {
  it('聚合三屏控制器并各自完成首轮刷新，screens 顺序与菜单一致', async () => {
    const fake = createFakeGovernanceGateway({
      assets: [freshnessAsset()],
      memories: [correctionMemory({ memoryId: 'CM-0001' })],
    });
    const controller = await createGovernanceUiController(fake.gateway);
    expect(fake.calls.map((call) => call.method)).toEqual([
      'getGovernanceDashboard',
      'listFreshnessAssets',
      'listCorrectionMemories',
    ]);
    expect(controller.screens).toEqual([
      GOVERNANCE_DASHBOARD_SCREEN,
      KNOWLEDGE_FRESHNESS_LIST_SCREEN,
      CORRECTION_MEMORY_LIST_SCREEN,
    ]);
    expect(controller.dashboard.screen).toBe(GOVERNANCE_DASHBOARD_SCREEN);
    expect(controller.freshness.screen).toBe(KNOWLEDGE_FRESHNESS_LIST_SCREEN);
    expect(controller.correctionMemory.screen).toBe(CORRECTION_MEMORY_LIST_SCREEN);
  });

  it('screenOf 按标识返回屏幕规格，未知标识抛 NOT_FOUND', async () => {
    const fake = createFakeGovernanceGateway();
    const controller = await createGovernanceUiController(fake.gateway);
    expect(controller.screenOf('frmGovernanceDashboard')).toBe(GOVERNANCE_DASHBOARD_SCREEN);
    expect(controller.screenOf('frmKnowledgeFreshnessList')).toBe(KNOWLEDGE_FRESHNESS_LIST_SCREEN);
    expect(controller.screenOf('frmCorrectionMemoryList')).toBe(CORRECTION_MEMORY_LIST_SCREEN);
    const error = capture(() => controller.screenOf('frmMissing'));
    expect(error.code).toBe(ERROR_CODES.NOT_FOUND);
    expect(error.message).toBe('界面不存在于治理观测域');
    expect(error.details).toEqual({ screenId: 'frmMissing' });
  });

  it('invoke 按屏幕路由到对应控制器，未知屏幕与未知行动点返回 NOT_FOUND 文案', async () => {
    const fake = createFakeGovernanceGateway({
      assets: [freshnessAsset()],
      memories: [correctionMemory({ memoryId: 'CM-0001' })],
    });
    const controller = await createGovernanceUiController(fake.gateway);
    const dashboard = await controller.invoke('frmGovernanceDashboard', 'actGovDashboardQuery');
    expect(dashboard).toMatchObject({
      actionId: 'actGovDashboardQuery',
      ok: true,
      message: '治理观测总览已更新：6 项指标（2027-01-02T00:00:00.000Z）',
    });
    const freshness = await controller.invoke('frmKnowledgeFreshnessList', 'actFreshnessQuery');
    expect(freshness).toMatchObject({
      actionId: 'actFreshnessQuery',
      ok: true,
      message: '查询完成：共 1 条，第 1/1 页',
    });
    const correction = await controller.invoke('frmCorrectionMemoryList', 'actCorrectionQuery');
    expect(correction).toMatchObject({
      actionId: 'actCorrectionQuery',
      ok: true,
      message: '查询完成：共 1 条，第 1/1 页',
    });

    const unknownScreen = await controller.invoke('frmMissing', 'actGovDashboardQuery');
    expect(unknownScreen).toEqual({
      actionId: 'actGovDashboardQuery',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '界面不存在于治理观测域',
    });
    for (const screenId of [
      'frmGovernanceDashboard',
      'frmKnowledgeFreshnessList',
      'frmCorrectionMemoryList',
    ]) {
      const unknownAction = await controller.invoke(screenId, 'actUnknown');
      expect(unknownAction).toEqual({
        actionId: 'actUnknown',
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: '操作点不存在于当前界面',
      });
    }
  });
});
