import { describe, expect, it } from 'vitest';
import {
  CORRECTION_MEMORY_DEFAULT_STATUS,
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  CORRECTION_REUSE_ACTIONS,
  CORRECTION_REUSE_SOURCE_REF,
  DEFAULT_FRESHNESS_TTL_DAYS,
  FRESHNESS_MISSING_CALIBER,
  FRESHNESS_REFRESH_SCOPES,
  FRESHNESS_STATUSES,
  FRESHNESS_TRIGGER_TYPES,
  FRESHNESS_UNLABELED,
  GOVERNANCE_METRIC_DEFINITIONS,
  GOVERNANCE_REPORT_IDS,
  GOVERNANCE_SOURCE_REF,
  REP_SUPP_S9_01_GOVERNANCE_DASHBOARD,
  REP_SUPP_S9_02_FRESHNESS_LIST,
  REP_SUPP_S9_03_CORRECTION_MEMORY,
  REP_SUPP_S9_EXPORT_FORMATS,
  REP_SUPP_S9_PAGINATION,
  REP_SUPP_S9_REPORTS,
  REP_SUPP_S9_SOURCE_REF,
  SUPPLEMENT_BEHAVIORS,
  SUPPLEMENT_BEHAVIOR_IDS,
  SUPPLEMENT_PERMISSIONS,
  SUPPLEMENT_PERMISSION_IDS,
  SUPPLEMENT_ROLE_DEFINITIONS,
  SUPPLEMENT_ROLE_GRANTS,
  SUPPLEMENT_SOURCE_REF,
  evaluateFreshness,
  findAnyBehavior,
  findRepSuppS9Report,
  findSupplementBehavior,
  freshMetadata,
  freshnessDisplayStatus,
  permissionsOfRolesWithSupplements,
  resolveFreshnessTtlDays,
  scoreCorrectionOverlap,
  supplementPermissionsOfRoles,
  tokenizeCorrectionQuestion,
} from '../src/index.js';

describe('知识保鲜契约', () => {
  it('常量口径：状态、触发类型、刷新范围与默认 TTL', () => {
    expect(FRESHNESS_STATUSES).toEqual(['新鲜', '待刷新', '已过期']);
    expect(FRESHNESS_UNLABELED).toBe('未标注');
    expect(FRESHNESS_TRIGGER_TYPES).toEqual(['到期', '本体变更', '人工']);
    expect(FRESHNESS_REFRESH_SCOPES).toEqual(['重新解析', '重新抽取']);
    expect(DEFAULT_FRESHNESS_TTL_DAYS).toBe(90);
    expect(FRESHNESS_MISSING_CALIBER).toContain('未标注');
  });

  it('resolveFreshnessTtlDays 仅接受正整数，否则回落默认值', () => {
    expect(resolveFreshnessTtlDays(undefined)).toBe(DEFAULT_FRESHNESS_TTL_DAYS);
    expect(resolveFreshnessTtlDays({})).toBe(DEFAULT_FRESHNESS_TTL_DAYS);
    expect(resolveFreshnessTtlDays({ freshnessTtlDays: 30 })).toBe(30);
    expect(resolveFreshnessTtlDays({ freshnessTtlDays: 0 })).toBe(DEFAULT_FRESHNESS_TTL_DAYS);
    expect(resolveFreshnessTtlDays({ freshnessTtlDays: -5 })).toBe(DEFAULT_FRESHNESS_TTL_DAYS);
    expect(resolveFreshnessTtlDays({ freshnessTtlDays: 1.5 })).toBe(DEFAULT_FRESHNESS_TTL_DAYS);
  });

  it('freshnessDisplayStatus 缺失状态归入未标注，显式状态原样返回', () => {
    expect(freshnessDisplayStatus(undefined)).toBe('未标注');
    expect(freshnessDisplayStatus({})).toBe('未标注');
    expect(freshnessDisplayStatus({ freshnessStatus: '新鲜' })).toBe('新鲜');
    expect(freshnessDisplayStatus({ freshnessStatus: '待刷新' })).toBe('待刷新');
    expect(freshnessDisplayStatus({ freshnessStatus: '已过期' })).toBe('已过期');
  });

  it('evaluateFreshness：缺失 freshness 或 freshnessStatus 按未标注且 missingData', () => {
    const missing = evaluateFreshness(undefined, { lastIndexTime: '2026-01-01T00:00:00.000Z' }, '2026-12-01T00:00:00.000Z');
    expect(missing).toEqual({
      status: '未标注',
      effectiveVerifiedAt: undefined,
      verifiedAtCaliber: '无',
      ttlDays: 90,
      expired: false,
      missingData: true,
    });
    const noStatus = evaluateFreshness({ lastVerifiedAt: '2026-01-01T00:00:00.000Z' }, {}, '2026-12-01T00:00:00.000Z');
    expect(noStatus.status).toBe('未标注');
    expect(noStatus.missingData).toBe(true);
  });

  it('evaluateFreshness：显式新鲜按 TTL 边界判定到期（now 恰好等于 TTL 节点即过期）', () => {
    const freshness = { freshnessStatus: '新鲜' as const, lastVerifiedAt: '2026-01-01T00:00:00.000Z' };
    const before = evaluateFreshness(freshness, {}, '2026-03-31T23:59:59.999Z');
    expect(before).toMatchObject({ status: '新鲜', expired: false, verifiedAtCaliber: 'lastVerifiedAt', missingData: false });
    const exact = evaluateFreshness(freshness, {}, '2026-04-01T00:00:00.000Z');
    expect(exact).toMatchObject({ status: '已过期', expired: true, ttlDays: 90 });
    const custom = evaluateFreshness(
      { ...freshness, freshnessTtlDays: 1 },
      {},
      '2026-01-02T00:00:00.000Z',
    );
    expect(custom.status).toBe('已过期');
  });

  it('evaluateFreshness：校验时间口径优先 lastVerifiedAt，其次 lastIndexTime，再 updatedAt', () => {
    const base = { freshnessStatus: '新鲜' as const };
    const fallback = {
      lastIndexTime: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
    };
    expect(evaluateFreshness({ ...base, lastVerifiedAt: '2026-01-01T00:00:00.000Z' }, fallback, '2026-01-05T00:00:00.000Z'))
      .toMatchObject({ effectiveVerifiedAt: '2026-01-01T00:00:00.000Z', verifiedAtCaliber: 'lastVerifiedAt' });
    expect(evaluateFreshness(base, fallback, '2026-01-05T00:00:00.000Z'))
      .toMatchObject({ effectiveVerifiedAt: '2026-01-02T00:00:00.000Z', verifiedAtCaliber: 'lastIndexTime' });
    expect(evaluateFreshness(base, { updatedAt: '2026-01-03T00:00:00.000Z' }, '2026-01-05T00:00:00.000Z'))
      .toMatchObject({ effectiveVerifiedAt: '2026-01-03T00:00:00.000Z', verifiedAtCaliber: 'updatedAt' });
    expect(evaluateFreshness(base, {}, '2026-01-05T00:00:00.000Z'))
      .toMatchObject({ effectiveVerifiedAt: undefined, verifiedAtCaliber: '无', status: '新鲜', expired: false });
  });

  it('evaluateFreshness：显式待刷新保持待刷新，但 expired 反映 TTL；显式已过期恒过期', () => {
    const pending = evaluateFreshness(
      { freshnessStatus: '待刷新', lastVerifiedAt: '2026-01-01T00:00:00.000Z', freshnessTtlDays: 10 },
      {},
      '2026-01-05T00:00:00.000Z',
    );
    expect(pending).toMatchObject({ status: '待刷新', expired: false, missingData: false });
    const pendingExpired = evaluateFreshness(
      { freshnessStatus: '待刷新', lastVerifiedAt: '2026-01-01T00:00:00.000Z', freshnessTtlDays: 10 },
      {},
      '2026-01-20T00:00:00.000Z',
    );
    expect(pendingExpired).toMatchObject({ status: '待刷新', expired: true });
    const explicitExpired = evaluateFreshness({ freshnessStatus: '已过期' }, {}, '2026-01-20T00:00:00.000Z');
    expect(explicitExpired).toMatchObject({ status: '已过期', expired: true, missingData: false });
  });

  it('evaluateFreshness：非法时间字符串不判到期', () => {
    const invalid = evaluateFreshness(
      { freshnessStatus: '新鲜', lastVerifiedAt: 'not-a-date' },
      {},
      '2026-01-20T00:00:00.000Z',
    );
    expect(invalid).toMatchObject({ status: '新鲜', expired: false, effectiveVerifiedAt: 'not-a-date' });
  });

  it('freshMetadata 清理失鲜原因与刷新任务号并保留传入基线', () => {
    const meta = freshMetadata({
      now: '2026-02-01T00:00:00.000Z',
      ttlDays: 30,
      ontologyReleaseId: 'REL-1',
      schemaDigest: 'digest-1',
    });
    expect(meta).toEqual({
      lastVerifiedAt: '2026-02-01T00:00:00.000Z',
      freshnessStatus: '新鲜',
      freshnessTtlDays: 30,
      ontologyReleaseId: 'REL-1',
      schemaDigest: 'digest-1',
    });
    expect(meta.staleReason).toBeUndefined();
    expect(meta.refreshTaskId).toBeUndefined();
    expect(freshMetadata({ now: '2026-02-01T00:00:00.000Z' })).toEqual({
      lastVerifiedAt: '2026-02-01T00:00:00.000Z',
      freshnessStatus: '新鲜',
      freshnessTtlDays: DEFAULT_FRESHNESS_TTL_DAYS,
    });
  });
});

describe('纠错记忆契约', () => {
  it('常量与分词：小写、按空白及中英文标点切分、去重保序、去空串', () => {
    expect(CORRECTION_MEMORY_TYPES).toEqual(['纠错', '拒答', '反馈']);
    expect(CORRECTION_MEMORY_STATUSES).toEqual(['待复核', '生效', '停用']);
    expect(CORRECTION_MEMORY_DEFAULT_STATUS).toBe('生效');
    expect(CORRECTION_REUSE_ACTIONS).toEqual(['采用纠错', '触发拒答', '无命中']);
    expect(CORRECTION_REUSE_SOURCE_REF).toContain('Slice 9');
    expect(tokenizeCorrectionQuestion('  ACME 供应商，Acme 供应！？  ')).toEqual(['acme', '供应商', '供应']);
    expect(tokenizeCorrectionQuestion('...！！！')).toEqual([]);
    expect(tokenizeCorrectionQuestion('')).toEqual([]);
  });

  it('scoreCorrectionOverlap 返回交集大小与命中 token（保持问题 token 顺序）', () => {
    expect(scoreCorrectionOverlap(['acme', '供应商', '城市'], ['供应商', 'acme', '物料'])).toEqual({
      score: 2,
      matchedTokens: ['acme', '供应商'],
    });
    expect(scoreCorrectionOverlap(['x'], ['y'])).toEqual({ score: 0, matchedTokens: [] });
    expect(scoreCorrectionOverlap([], ['y'])).toEqual({ score: 0, matchedTokens: [] });
  });
});

describe('Slice 9 增补权限与行为台账', () => {
  it('增补权限编号唯一且连续，引用来来源标识', () => {
    expect(SUPPLEMENT_SOURCE_REF).toBe(GOVERNANCE_SOURCE_REF);
    expect(SUPPLEMENT_PERMISSION_IDS).toEqual(['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-03', 'PERM-GOV-04']);
    expect(SUPPLEMENT_PERMISSIONS).toHaveLength(4);
    expect(new Set(SUPPLEMENT_PERMISSION_IDS).size).toBe(4);
  });

  it('角色增补授权与并集解析：保持顺序、去重、未知角色为空', () => {
    expect(Object.keys(SUPPLEMENT_ROLE_GRANTS)).toEqual(['ROLE-01', 'ROLE-02', 'ROLE-03', 'ROLE-04']);
    expect(supplementPermissionsOfRoles(['ROLE-01'])).toEqual(['PERM-GOV-01', 'PERM-GOV-02', 'PERM-GOV-04']);
    expect(supplementPermissionsOfRoles(['ROLE-02', 'ROLE-01'])).toEqual([
      'PERM-GOV-01',
      'PERM-GOV-02',
      'PERM-GOV-03',
      'PERM-GOV-04',
    ]);
    expect(supplementPermissionsOfRoles(['ROLE-UNKNOWN'])).toEqual([]);
    expect(SUPPLEMENT_ROLE_DEFINITIONS.map((role) => role.roleId)).toEqual([
      'ROLE-01',
      'ROLE-02',
      'ROLE-03',
      'ROLE-04',
    ]);
    const merged = permissionsOfRolesWithSupplements(['ROLE-02']);
    expect(merged).toContain('PERM-GOV-03');
    expect(merged).toContain('PERM-FUNC-06');
    expect(new Set(merged).size).toBe(merged.length);
    expect(permissionsOfRolesWithSupplements(['ROLE-AUTO-02']).some((item) => item.startsWith('PERM-GOV-'))).toBe(false);
  });

  it('行为台账 GOV-01..04 均为本切片已实现且必需权限单一', () => {
    expect(SUPPLEMENT_BEHAVIOR_IDS).toEqual(['GOV-01', 'GOV-02', 'GOV-03', 'GOV-04']);
    for (const behavior of SUPPLEMENT_BEHAVIORS) {
      expect(behavior.implementedInSlice).toBe(true);
      expect(behavior.requiredPermissions).toHaveLength(1);
      expect(behavior.requiredPermissions[0]).toMatch(/^PERM-GOV-0[1-4]$/);
    }
    expect(findSupplementBehavior('GOV-01')).toMatchObject({ queryReportRef: 'REP-SUPP-S9-01', behaviorType: 'QUERY' });
    expect(findSupplementBehavior('GOV-02')?.syncTriggers).toEqual(['失鲜标记', '刷新任务入队', '刷新执行']);
    expect(findSupplementBehavior('GOV-03')?.syncTriggers).toEqual(['纠错记忆保存', '纠错记忆停用']);
    expect(findSupplementBehavior('GOV-04')?.queryReportRef).toBe('REP-SUPP-S9-01/02/03');
    expect(findSupplementBehavior('GOV-99')).toBeUndefined();
  });

  it('findAnyBehavior 先查既有行为台账再查增补台账', () => {
    expect(findAnyBehavior('FUNC-06')).toBeDefined();
    expect(findAnyBehavior('GOV-03')?.id).toBe('GOV-03');
    expect(findAnyBehavior('BIZ-00')).toBeUndefined();
  });
});

describe('REP-SUPP-S9 报表契约', () => {
  it('三张报表定义：列与列标签等长且不重复，来源标识统一', () => {
    expect(REP_SUPP_S9_SOURCE_REF).toBe('工单 10012');
    expect(GOVERNANCE_REPORT_IDS).toEqual(['REP-SUPP-S9-01', 'REP-SUPP-S9-02', 'REP-SUPP-S9-03']);
    expect(REP_SUPP_S9_REPORTS.map((report) => report.reportId)).toEqual([...GOVERNANCE_REPORT_IDS]);
    for (const report of REP_SUPP_S9_REPORTS) {
      expect(report.columns.length).toBe(report.columnLabels.length);
      expect(new Set(report.columns).size).toBe(report.columns.length);
      expect(report.sourceRef).toBe(REP_SUPP_S9_SOURCE_REF);
    }
    expect(REP_SUPP_S9_01_GOVERNANCE_DASHBOARD.columns).toHaveLength(7);
    expect(REP_SUPP_S9_02_FRESHNESS_LIST.columns).toHaveLength(14);
    expect(REP_SUPP_S9_03_CORRECTION_MEMORY.columns).toHaveLength(16);
    expect(findRepSuppS9Report('REP-SUPP-S9-02')?.reportName).toBe('知识保鲜清单');
    expect(findRepSuppS9Report('REP-02')).toBeUndefined();
  });

  it('分页与导出格式：默认 20 最大 100，CSV/XLSX 的 MIME 与扩展名', () => {
    expect(REP_SUPP_S9_PAGINATION).toEqual({ enabled: true, defaultPageSize: 20, maxPageSize: 100 });
    expect(REP_SUPP_S9_EXPORT_FORMATS.map((item) => item.format)).toEqual(['XLSX', 'CSV']);
    expect(REP_SUPP_S9_EXPORT_FORMATS[0]).toEqual({
      format: 'XLSX',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    });
    expect(REP_SUPP_S9_EXPORT_FORMATS[1]).toEqual({
      format: 'CSV',
      mimeType: 'text/csv;charset=utf-8',
      extension: 'csv',
    });
  });

  it('六项指标定义均给出 label / formula / dataPath', () => {
    expect(Object.keys(GOVERNANCE_METRIC_DEFINITIONS)).toEqual([
      'ontologyScale',
      'confidenceDistribution',
      'freshness',
      'interception',
      'pendingGaps',
      'versionDrift',
    ]);
    for (const definition of Object.values(GOVERNANCE_METRIC_DEFINITIONS)) {
      expect(definition.label.length).toBeGreaterThan(0);
      expect(definition.formula.length).toBeGreaterThan(0);
      expect(definition.dataPath.length).toBeGreaterThan(0);
    }
  });
});
