import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateFreshness,
  GOVERNANCE_SOURCE_REF,
  type FreshnessEvaluation,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../src/dtos/index.js';
import { GovernanceApi } from '../src/api/governance-api.js';
import { MemoryGovernanceStore } from '../src/repository/repository.js';
import { storeWithMemories } from './helpers.js';
import type { CorrectionMemoryRecord } from '../src/models/correction-memory.js';

interface FixtureCase {
  readonly caseId: string;
  readonly description: string;
  readonly input: Record<string, unknown>;
  readonly expected?: Record<string, unknown>;
  readonly steps?: readonly Record<string, unknown>[];
}

interface Fixtures {
  readonly sourceRef: string;
  readonly runnerNote: string;
  readonly cases: readonly FixtureCase[];
}

const fixturesPath = fileURLToPath(new URL('../eval/governance-fixtures.json', import.meta.url));
const fixtures = JSON.parse(readFileSync(fixturesPath, 'utf8')) as Fixtures;

describe('eval/governance-fixtures.json', () => {
  it('结构完整：3 组夹具、来源一致、runner 说明非空', () => {
    expect(fixtures.sourceRef).toBe(GOVERNANCE_SOURCE_REF);
    expect(fixtures.runnerNote).toContain('工单 10011');
    expect(fixtures.cases).toHaveLength(3);
    expect(fixtures.cases.map((item) => item.caseId)).toEqual([
      'gov-metrics-degraded',
      'correction-reuse-detection',
      'freshness-evaluate-unlabeled',
    ]);
    for (const item of fixtures.cases) {
      expect(item.description.length).toBeGreaterThan(0);
      expect(typeof item.input).toBe('object');
    }
  });

  it('gov-metrics-degraded：无端口时六指标诚实记 0', () => {
    const item = fixtures.cases[0] as FixtureCase;
    const actor = item.input.actor as ActorContext;
    const dashboardNow = item.input.dashboardNow as string;
    const expected = item.expected as {
      generatedAt: string;
      sourceRef: string;
      values: Record<string, number>;
    };
    const api = new GovernanceApi(new MemoryGovernanceStore());
    const dashboard = api.getGovernanceDashboard(actor, { now: dashboardNow });
    expect(dashboard.generatedAt).toBe(expected.generatedAt);
    expect(dashboard.sourceRef).toBe(expected.sourceRef);
    const actualById: Record<string, number> = {
      'ontology-scale': dashboard.metrics.ontologyScale.value,
      'confidence-distribution': dashboard.metrics.confidenceDistribution.value,
      freshness: dashboard.metrics.freshness.value,
      'interception': dashboard.metrics.interception.value,
      'pending-gaps': dashboard.metrics.pendingGaps.value,
      'version-drift': dashboard.metrics.versionDrift.value,
    };
    expect(actualById).toEqual(expected.values);
    expect(dashboard.metrics.ontologyScale.implementedInSlice).toBe(false);
    expect(dashboard.metrics.confidenceDistribution.implementedInSlice).toBe(false);
    expect(dashboard.metrics.freshness.implementedInSlice).toBe(false);
    expect(dashboard.metrics.interception.implementedInSlice).toBe(true);
    expect(dashboard.metrics.pendingGaps.implementedInSlice).toBe(false);
    expect(dashboard.metrics.versionDrift.implementedInSlice).toBe(false);
  });

  it('correction-reuse-detection：按夹具记忆与步骤得到确定复用决策', () => {
    const item = fixtures.cases[1] as FixtureCase;
    const actor = item.input.actor as ActorContext;
    const memories = item.input.memories as readonly {
      memoryId: string;
      question: string;
      wrongAnswer: string;
      correction: string;
      memoryType: CorrectionMemoryRecord['memoryType'];
    }[];
    const store = storeWithMemories(...memories.map((memory) => recordOf(actor, memory)));
    const api = new GovernanceApi(store);
    for (const step of item.steps ?? []) {
      const decision = api.reuseCorrectionMemory(actor, { question: step.question as string });
      expect(decision.action, String(step.question)).toBe(step.expectAction);
      if (step.expectMemoryId === undefined) {
        expect(decision.hit).toBeUndefined();
      } else {
        expect(decision.hit?.memory.memoryId).toBe(step.expectMemoryId);
      }
    }
    const reused = api.listCorrectionMemories(actor).rows;
    expect(reused.find((row) => row.memoryId === 'CM-0001')?.reuseCount).toBe(1);
    expect(reused.find((row) => row.memoryId === 'CM-0002')?.reuseCount).toBe(1);
  });

  it('freshness-evaluate-unlabeled：缺失保鲜按未标注，已标注到期按已过期', () => {
    const item = fixtures.cases[2] as FixtureCase;
    const now = item.input.now as string;
    const freshness = item.input.freshness as Parameters<typeof evaluateFreshness>[0];
    const expected = item.expected as {
      unlabeled: { status: string; missingData: boolean; expired: boolean; ttlDays: number };
      expired: { status: string; missingData: boolean; expired: boolean; ttlDays: number };
    };
    const unlabeled = evaluateFreshness(undefined, {}, now);
    expect(pick(unlabeled)).toEqual(expected.unlabeled);
    const expired = evaluateFreshness(freshness, {}, now);
    expect(pick(expired)).toEqual(expected.expired);
    expect(expired.verifiedAtCaliber).toBe('lastVerifiedAt');
  });
});

function pick(evaluation: FreshnessEvaluation): {
  status: string;
  missingData: boolean;
  expired: boolean;
  ttlDays: number;
} {
  return {
    status: evaluation.status,
    missingData: evaluation.missingData,
    expired: evaluation.expired,
    ttlDays: evaluation.ttlDays,
  };
}

function recordOf(
  actor: ActorContext,
  memory: {
    memoryId: string;
    question: string;
    wrongAnswer: string;
    correction: string;
    memoryType: CorrectionMemoryRecord['memoryType'];
  },
): CorrectionMemoryRecord {
  return {
    id: `cm-${memory.memoryId}`,
    flag: 0,
    createdAt: actor.now ?? '2027-01-02T00:00:00.000Z',
    updatedAt: actor.now ?? '2027-01-02T00:00:00.000Z',
    createdBy: actor.actorId,
    updatedBy: actor.actorId,
    memoryId: memory.memoryId,
    question: memory.question,
    wrongAnswer: memory.wrongAnswer,
    correction: memory.correction,
    memoryType: memory.memoryType,
    memoryStatus: '生效',
    submitterId: actor.actorId,
    submitterRole: actor.roles[0] ?? '',
    reuseCount: 0,
  };
}
