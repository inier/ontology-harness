import { describe, expect, it } from 'vitest';
import { ERROR_CODES, FRESHNESS_MISSING_CALIBER } from '@ontology-harness/contracts';
import {
  EMPTY_FRESHNESS_SNAPSHOT_CALIBER,
  EmptyGovernanceOntologyReadPort,
  EmptyKnowledgeFreshnessReadPort,
  UnavailableGovernanceAppBindingReadPort,
  UnavailableGovernanceRefusalReadPort,
} from '../src/ports/unavailable-ports.js';
import { codeOf, detailsOf, emptySnapshot, messageOf } from './helpers.js';

const NOW = '2027-01-02T00:00:00.000Z';

describe('缺省不可用端口', () => {
  it('EmptyGovernanceOntologyReadPort 返回全 0 空快照', () => {
    const snapshot = new EmptyGovernanceOntologyReadPort().snapshot();
    expect(snapshot).toEqual({
      modelCount: 0,
      publishedModelCount: 0,
      archivedModelCount: 0,
      elementCount: 0,
      availableReleaseCount: 0,
      validationFailureCount: 0,
      models: [],
    });
  });

  it('D4 应用绑定缺省端口声明不可用并给出降级原因', () => {
    const port = new UnavailableGovernanceAppBindingReadPort();
    expect(port.available()).toBe(false);
    expect(port.listBindings()).toEqual([]);
    expect(port.unavailableReason()).toBe('D4 应用能力绑定尚未在 Slice 9 落地，受影响应用数按 0 降级');
  });

  it('D4/D5 拒答缺省端口声明不可用并给出降级原因', () => {
    const port = new UnavailableGovernanceRefusalReadPort();
    expect(port.available()).toBe(false);
    expect(port.refusalCount()).toBe(0);
    expect(port.unavailableReason()).toBe('D4 拒答策略尚未在 Slice 9 落地，拒答次数按 0 降级');
  });

  it('D2 缺省保鲜端口快照全 0、列表空页、扫描为 0，写操作前置条件失败', () => {
    const port = new EmptyKnowledgeFreshnessReadPort();
    expect(port.snapshot()).toEqual(emptySnapshot());
    expect(port.snapshot({ now: NOW })).toEqual(emptySnapshot());
    expect(port.listAssets({})).toEqual({ rows: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
    expect(port.listAssets({ page: 3, pageSize: 7 })).toEqual({
      rows: [],
      total: 0,
      page: 3,
      pageSize: 7,
      totalPages: 1,
    });
    expect(port.scan({ now: NOW })).toEqual({
      scannedAt: NOW,
      scannedCount: 0,
      freshCount: 0,
      pendingCount: 0,
      expiredCount: 0,
      unlabeledCount: 0,
      updatedAssetIds: [],
    });
    expect(port.scan({}).scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    for (const call of [() => port.refresh({ docCode: 'DOC-0001' }), () => port.runRefreshTasks({})]) {
      expect(codeOf(call)).toBe(ERROR_CODES.PRECONDITION_FAILED);
      expect(messageOf(call)).toBe('D2 知识保鲜端口未装配，保鲜/置信度/漂移指标按 0 降级');
      expect(detailsOf(call)).toEqual({ behaviorRef: 'GOV-02' });
    }
    expect(EMPTY_FRESHNESS_SNAPSHOT_CALIBER).toBe(FRESHNESS_MISSING_CALIBER);
  });
});
