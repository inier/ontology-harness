import { describe, expect, it } from 'vitest';
import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  CONTEXT_EVIDENCE_UNAVAILABLE_REASON,
  DEFAULT_ANSWER_POLICY,
  REFUSAL_BINDING_INVALID_MESSAGE,
  REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE,
  REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE,
  REFUSAL_MESSAGES,
  REFUSAL_MISSING_FIELDS_PREFIX,
  REFUSAL_MISSING_FIELDS_UNKNOWN,
  REFUSAL_NO_EVIDENCE_MESSAGE,
  REFUSAL_PERMISSION_DENIED_MESSAGE,
  REFUSAL_RELEASE_UNAVAILABLE_MESSAGE,
  REFUSAL_REASONS,
  assessProvenance,
  evaluateAnswerability,
  summarizeEvidencePack,
  type AboxContextEvidence,
  type AboxProvenanceView,
  type AnswerPolicyConfig,
  type ContextEvidencePack,
  type RefusalReason,
} from '../src/index.js';

function provenanceView(overrides: Partial<AboxProvenanceView> = {}): AboxProvenanceView {
  return {
    ontologyReleaseId: 'REL-0001',
    ontologyReleaseVersionNo: 'v1.0',
    schemaDigest: 'schema-digest-0001',
    typeKey: 'Supplier',
    canonicalName: 'acme 供应商',
    sourceDocId: 'DOC-0001',
    sourceChunkId: 'CHK-0001',
    chunkOrdinal: 1,
    sourceCaliber: ABOX_SOURCE_CALIBER_RULE,
    sourceVersion: 'v1.0',
    extractedAt: '2027-01-02T00:00:00.000Z',
    confidence: ABOX_CONFIDENCE_DETERMINISTIC,
    extractionTaskId: 'EXT-0001',
    tracePath: 'KB:KB-0001 → DOC:DOC-0001 → CHUNK:CHK-0001 → EXT:EXT-0001 → OBJ:OBJ-0001',
    ...overrides,
  };
}

function evidenceOf(view: AboxProvenanceView): AboxContextEvidence {
  const assessment = assessProvenance(view);
  return {
    evidenceKind: '对象实例',
    instanceCode: 'OBJ-0001',
    kbCode: 'KB-0001',
    provenance: view,
    completeness: assessment.completeness,
    missingProvenanceFields: assessment.missingProvenanceFields,
  };
}

function packOf(view: AboxProvenanceView): ContextEvidencePack {
  return summarizeEvidencePack([evidenceOf(view)], []);
}

function policyOf(overrides: Partial<AnswerPolicyConfig> = {}): AnswerPolicyConfig {
  return { ...DEFAULT_ANSWER_POLICY, ...overrides };
}

function withoutReason(reason: RefusalReason): AnswerPolicyConfig {
  return policyOf({ refusalReasons: REFUSAL_REASONS.filter((item) => item !== reason) });
}

describe('SUPP-EVAL-01 拒答原因与中文文案', () => {
  it('六类原因各有逐字中文文案，且默认策略全部启用', () => {
    expect(REFUSAL_REASONS).toEqual([
      'NO_EVIDENCE',
      'EVIDENCE_INCOMPLETE',
      'BINDING_INVALID',
      'PERMISSION_DENIED',
      'RELEASE_UNAVAILABLE',
      'CAPABILITY_UNAVAILABLE',
    ]);
    for (const reason of REFUSAL_REASONS) {
      expect(REFUSAL_MESSAGES[reason].length).toBeGreaterThan(0);
      expect(REFUSAL_MESSAGES[reason]).toMatch(/[一-龥]/);
    }
    expect(DEFAULT_ANSWER_POLICY).toEqual({
      requireProvenance: true,
      minCompleteness: '完整',
      allowDegradedGraph: true,
      refusalReasons: REFUSAL_REASONS,
    });
  });
});

describe('SUPP-EVAL-01 判定优先级', () => {
  it('能力未装配优先于越权与无依据', () => {
    const decision = evaluateAnswerability({
      hitCount: 0,
      capabilityAvailable: false,
      permissionDenied: true,
      releaseAvailable: false,
      bindingInvalid: true,
    });
    expect(decision.answerable).toBe(false);
    expect(decision.refusal).toEqual({
      reason: 'CAPABILITY_UNAVAILABLE',
      message: REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE,
    });
  });

  it('越权优先于无可用发布版本，且宿主中文原文原样透传', () => {
    const hostMessage = '缺少执行「发布本体模型版本」所需的权限';
    const decision = evaluateAnswerability({
      hitCount: 0,
      permissionDenied: true,
      releaseAvailable: false,
      hostMessage,
    });
    expect(decision.refusal).toEqual({ reason: 'PERMISSION_DENIED', message: hostMessage });
  });

  it('无可用发布版本优先于绑定失效与无依据', () => {
    const decision = evaluateAnswerability({
      hitCount: 0,
      releaseAvailable: false,
      bindingInvalid: true,
    });
    expect(decision.refusal?.reason).toBe('RELEASE_UNAVAILABLE');
    expect(decision.refusal?.message).toBe(REFUSAL_RELEASE_UNAVAILABLE_MESSAGE);
  });

  it('绑定失效优先于无依据，宿主规则文案原样透传', () => {
    const hostMessage = '请先解除应用能力绑定或重新发布应用后再作废知识库';
    const decision = evaluateAnswerability({ hitCount: 0, bindingInvalid: true, hostMessage });
    expect(decision.refusal).toEqual({ reason: 'BINDING_INVALID', message: hostMessage });
    expect(evaluateAnswerability({ hitCount: 0, bindingInvalid: true }).refusal?.message).toBe(
      REFUSAL_BINDING_INVALID_MESSAGE,
    );
  });

  it('零命中与负命中都判无依据，不编造答案', () => {
    for (const hitCount of [0, -1]) {
      const decision = evaluateAnswerability({ hitCount });
      expect(decision.answerable).toBe(false);
      expect(decision.refusal).toEqual({
        reason: 'NO_EVIDENCE',
        message: REFUSAL_NO_EVIDENCE_MESSAGE,
      });
    }
  });

  it('有命中且无其他事实时可答', () => {
    expect(evaluateAnswerability({ hitCount: 3 })).toEqual({ answerable: true });
  });
});

describe('SUPP-EVAL-01 图存储降级口径', () => {
  it('默认接受降级，与既有普通 RAG 降级语义一致', () => {
    const decision = evaluateAnswerability({
      hitCount: 2,
      degraded: true,
      degradeReason: '本体图存储不可用，已跳过图谱投影并降级普通 RAG',
    });
    expect(decision.answerable).toBe(true);
  });

  it('策略拒绝降级时给出能力未装配原因并附降级原文', () => {
    const degradeReason = '本体图谱增强检索当前不可用，已降级普通 RAG';
    const decision = evaluateAnswerability(
      { hitCount: 2, degraded: true, degradeReason },
      policyOf({ allowDegradedGraph: false }),
    );
    expect(decision.refusal).toEqual({
      reason: 'CAPABILITY_UNAVAILABLE',
      message: `${REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE}；${degradeReason}`,
    });
  });

  it('拒绝降级但无降级原因时只给默认文案', () => {
    for (const degradeReason of [undefined, '']) {
      const decision = evaluateAnswerability(
        { hitCount: 2, degraded: true, ...(degradeReason === undefined ? {} : { degradeReason }) },
        policyOf({ allowDegradedGraph: false }),
      );
      expect(decision.refusal?.message).toBe(REFUSAL_CAPABILITY_UNAVAILABLE_MESSAGE);
    }
  });

  it('未降级时不受 allowDegradedGraph 影响', () => {
    expect(
      evaluateAnswerability({ hitCount: 1, degraded: false }, policyOf({ allowDegradedGraph: false }))
        .answerable,
    ).toBe(true);
  });
});

describe('SUPP-EVAL-01 溯源完整性门槛', () => {
  it('完整溯源可答，并原样回传证据包', () => {
    const evidence = packOf(provenanceView());
    const decision = evaluateAnswerability({ hitCount: 1, evidence });
    expect(decision.answerable).toBe(true);
    expect(decision.evidence).toBe(evidence);
  });

  it('部分缺失低于默认门槛即拒答，并列出缺失字段', () => {
    const evidence = packOf(provenanceView({ tracePath: undefined, sourceVersion: undefined }));
    expect(evidence.completeness).toBe('部分缺失');
    const decision = evaluateAnswerability({ hitCount: 1, evidence });
    expect(decision.refusal).toEqual({
      reason: 'EVIDENCE_INCOMPLETE',
      message: `${REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE}${REFUSAL_MISSING_FIELDS_PREFIX}sourceVersion、tracePath`,
    });
    expect(decision.evidence).toBe(evidence);
  });

  it('无本体实例证据时拒答并附既有原因文案', () => {
    const evidence = summarizeEvidencePack([], []);
    expect(evidence.evidenceAvailable).toBe(false);
    const decision = evaluateAnswerability({ hitCount: 1, evidence });
    expect(decision.refusal?.message).toBe(
      `${REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE}${REFUSAL_MISSING_FIELDS_PREFIX}${CONTEXT_EVIDENCE_UNAVAILABLE_REASON}`,
    );
  });

  it('无证据且无原因文案时如实说明未提供明细', () => {
    const evidence: ContextEvidencePack = { ...summarizeEvidencePack([], []), missingReason: undefined };
    const decision = evaluateAnswerability({ hitCount: 1, evidence });
    expect(decision.refusal?.message).toBe(
      `${REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE}${REFUSAL_MISSING_FIELDS_PREFIX}${REFUSAL_MISSING_FIELDS_UNKNOWN}`,
    );
  });

  it('全缺失且门槛为缺失时可答（门槛可配置）', () => {
    const empty = summarizeEvidencePack(
      [
        {
          evidenceKind: '对象实例',
          instanceCode: 'OBJ-0002',
          kbCode: 'KB-0001',
          provenance: {},
          completeness: '缺失',
          missingProvenanceFields: assessProvenance({}).missingProvenanceFields,
        },
      ],
      [],
    );
    expect(empty.completeness).toBe('缺失');
    expect(empty.evidenceAvailable).toBe(true);
    expect(
      evaluateAnswerability({ hitCount: 1, evidence: empty }, policyOf({ minCompleteness: '缺失' }))
        .answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability({ hitCount: 1, evidence: empty }, policyOf({ minCompleteness: '部分缺失' }))
        .refusal?.reason,
    ).toBe('EVIDENCE_INCOMPLETE');
  });

  it('部分缺失在门槛为部分缺失时可答', () => {
    const evidence = packOf(provenanceView({ tracePath: undefined }));
    expect(
      evaluateAnswerability({ hitCount: 1, evidence }, policyOf({ minCompleteness: '部分缺失' }))
        .answerable,
    ).toBe(true);
  });

  it('缺失字段明细为空时不伪造字段名', () => {
    const evidence: ContextEvidencePack = {
      ...packOf(provenanceView()),
      completeness: '部分缺失',
      missingProvenanceFields: [],
    };
    expect(evaluateAnswerability({ hitCount: 1, evidence }).refusal?.message).toBe(
      `${REFUSAL_EVIDENCE_INCOMPLETE_MESSAGE}${REFUSAL_MISSING_FIELDS_PREFIX}${REFUSAL_MISSING_FIELDS_UNKNOWN}`,
    );
  });

  it('关闭溯源要求后不完整证据也可答', () => {
    const evidence = packOf(provenanceView({ tracePath: undefined }));
    expect(
      evaluateAnswerability({ hitCount: 1, evidence }, policyOf({ requireProvenance: false })).answerable,
    ).toBe(true);
  });

  it('未提供证据包时不做溯源判定，也不写 evidence 字段', () => {
    const decision = evaluateAnswerability({ hitCount: 1 });
    expect(decision.answerable).toBe(true);
    expect('evidence' in decision).toBe(false);
  });
});

describe('SUPP-EVAL-01 策略可配置：关闭的原因不参与判定', () => {
  it('关闭无依据原因后零命中按可答处理', () => {
    expect(evaluateAnswerability({ hitCount: 0 }, withoutReason('NO_EVIDENCE')).answerable).toBe(true);
  });

  it('关闭越权/发布/绑定/能力/溯源原因后各自场景按可答处理', () => {
    expect(
      evaluateAnswerability({ hitCount: 1, permissionDenied: true }, withoutReason('PERMISSION_DENIED'))
        .answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability({ hitCount: 1, releaseAvailable: false }, withoutReason('RELEASE_UNAVAILABLE'))
        .answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability({ hitCount: 1, bindingInvalid: true }, withoutReason('BINDING_INVALID'))
        .answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability({ hitCount: 1, capabilityAvailable: false }, withoutReason('CAPABILITY_UNAVAILABLE'))
        .answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability(
        { hitCount: 1, degraded: true },
        policyOf({ allowDegradedGraph: false, refusalReasons: [] }),
      ).answerable,
    ).toBe(true);
    expect(
      evaluateAnswerability(
        { hitCount: 1, evidence: summarizeEvidencePack([], []) },
        withoutReason('EVIDENCE_INCOMPLETE'),
      ).answerable,
    ).toBe(true);
  });

  it('关闭高优先级原因后按次序落到下一个启用原因', () => {
    const decision = evaluateAnswerability(
      { hitCount: 0, capabilityAvailable: false, permissionDenied: true },
      withoutReason('CAPABILITY_UNAVAILABLE'),
    );
    expect(decision.refusal?.reason).toBe('PERMISSION_DENIED');
  });
});

describe('SUPP-EVAL-01 纯函数口径', () => {
  it('同输入同输出，且不修改入参', () => {
    const input = Object.freeze({
      hitCount: 1,
      evidence: packOf(provenanceView({ tracePath: undefined })),
      degraded: true,
      degradeReason: '本体图存储不可用，已跳过图谱投影并降级普通 RAG',
    });
    const first = evaluateAnswerability(input);
    const second = evaluateAnswerability(input);
    expect(first).toEqual(second);
    expect(input.hitCount).toBe(1);
    expect(input.degraded).toBe(true);
  });
});
