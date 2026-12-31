import { describe, expect, it } from 'vitest';
import { DSH_CATALOG_DESCRIPTION_MAX_LENGTH, ERROR_CODES } from '@ontology-harness/contracts';
import { checkInv11, checkInv12 } from '../src/rules/invariants.js';
import { evaluateR02 } from '../src/rules/r02.js';
import { checkRef10, checkRef11 } from '../src/rules/ref-rules.js';
import {
  checkInstructionPath,
  checkSkillDescription,
  checkSkillName,
  isDshSkillInstructionPath,
} from '../src/rules/skill-format.js';
import { messagesOf, throwIfViolations, violationsToError } from '../src/rules/types.js';
import { binding } from './helpers.js';

describe('REF 参照规则（yaml/m1 violationMessage 原文）', () => {
  it('REF-10 技能标识长度 2～64 字符', () => {
    expect(checkRef10('ab')).toEqual([]);
    expect(checkRef10('a'.repeat(64))).toEqual([]);
    expect(messagesOf(checkRef10('a'))).toEqual(['技能标识长度必须为 2～64 个字符']);
    expect(checkRef10('a'.repeat(65))[0]?.code).toBe(ERROR_CODES.REF_10);
    expect(checkRef10('技能')).toEqual([]);
  });

  it('REF-11 来源路径非空', () => {
    expect(checkRef11('.dsh/skills')).toEqual([]);
    expect(messagesOf(checkRef11(''))).toEqual(['来源路径不能为空']);
    expect(checkRef11('')[0]?.code).toBe(ERROR_CODES.REF_11);
  });
});

describe('INV 聚合不变式', () => {
  it('INV-11 同一技能下版本号不可重复，跨技能同版本号允许', () => {
    expect(checkInv11([{ skillCode: 'S1', versionNo: '1.0.0' }])).toEqual([]);
    expect(
      checkInv11([
        { skillCode: 'S1', versionNo: '1.0.0' },
        { skillCode: 'S2', versionNo: '1.0.0' },
      ]),
    ).toEqual([]);
    const violations = checkInv11([
      { skillCode: 'S1', versionNo: '1.0.0' },
      { skillCode: 'S1', versionNo: '1.0.0' },
    ]);
    expect(messagesOf(violations)).toEqual(['同一技能下版本号不可重复']);
    expect(violations[0]?.details).toMatchObject({ ruleRef: 'INV-11', skillCode: 'S1', versionNo: '1.0.0' });
  });

  it('INV-12 当前版本数为 0 / 1 / 多 都判定，且只看本技能', () => {
    const versions = [
      { skillCode: 'S1', versionNo: '1.0.0', isCurrentVersion: false },
      { skillCode: 'S1', versionNo: '2.0.0', isCurrentVersion: true },
      { skillCode: 'S2', versionNo: '1.0.0', isCurrentVersion: true },
    ];
    expect(checkInv12('S1', versions)).toEqual([]);
    expect(messagesOf(checkInv12('S3', versions))).toEqual(['同一技能下有且仅有一个当前版本']);
    expect(checkInv12('S3', versions)[0]?.details).toMatchObject({ currentVersionCount: 0 });
    const many = checkInv12('S1', [...versions, { skillCode: 'S1', versionNo: '3.0.0', isCurrentVersion: true }]);
    expect(many[0]?.details).toMatchObject({ currentVersionCount: 2, currentVersionNos: ['2.0.0', '3.0.0'] });
    expect(many[0]?.code).toBe(ERROR_CODES.INV_12);
  });
});

describe('R-02 技能下架引用校验（yaml/m3 表达式）', () => {
  it('无绑定或绑定已失效时通过', () => {
    expect(evaluateR02({ skillCode: 'S1' }, []).passed).toBe(true);
    expect(evaluateR02({ skillCode: 'S1' }, [binding('S1', { bindingStatus: '失效' })]).passed).toBe(true);
  });

  it('有效绑定阻止下架', () => {
    const result = evaluateR02({ skillCode: 'S1' }, [binding('S1')]);
    expect(result.passed).toBe(false);
    expect(result.blockingBindings).toHaveLength(1);
    expect(messagesOf(result.violations)).toEqual(['请先解除应用能力绑定或重新发布应用后再下架技能']);
    expect(result.violations[0]?.code).toBe(ERROR_CODES.R02);
    expect(result.violations[0]?.details).toMatchObject({
      ruleRef: 'R-02',
      behaviorRef: 'FUNC-16',
      blockingBindingCount: 1,
      blockingAppCodes: ['APP-1'],
    });
  });

  it('已发布应用 + 需重新发布 的失效绑定同样阻止下架', () => {
    const result = evaluateR02({ skillCode: 'S1' }, [
      binding('S1', { bindingStatus: '失效', appStatus: '已发布', refHealthStatus: '需重新发布' }),
    ]);
    expect(result.passed).toBe(false);
  });

  it('草稿应用的失效绑定、其他技能与其他绑定类型不阻止下架', () => {
    expect(
      evaluateR02({ skillCode: 'S1' }, [
        binding('S1', { bindingStatus: '失效', appStatus: '草稿', refHealthStatus: '需重新发布' }),
        binding('S2'),
        binding('S1', { bindingType: '知识库' }),
      ]).passed,
    ).toBe(true);
  });
});

describe('DSH 技能格式校验（硬要求 B）', () => {
  it('技能标识必须是 kebab-case', () => {
    expect(checkSkillName('report-helper')).toEqual([]);
    expect(checkSkillName('report2')).toEqual([]);
    for (const invalid of ['Report', 'report_helper', '-report', 'report-', 'report--helper', '报表', '']) {
      expect(checkSkillName(invalid)[0]?.code, invalid).toBe(ERROR_CODES.SKILL_NAME_INVALID);
    }
  });

  it('技能描述不得超过目录描述上限 500', () => {
    expect(checkSkillDescription('a'.repeat(DSH_CATALOG_DESCRIPTION_MAX_LENGTH))).toEqual([]);
    const violations = checkSkillDescription('a'.repeat(DSH_CATALOG_DESCRIPTION_MAX_LENGTH + 1));
    expect(violations[0]?.code).toBe(ERROR_CODES.SKILL_DESCRIPTION_TOO_LONG);
    expect(messagesOf(violations)).toEqual([`技能描述长度不得超过 ${DSH_CATALOG_DESCRIPTION_MAX_LENGTH} 个字符`]);
    expect(checkSkillDescription('技'.repeat(DSH_CATALOG_DESCRIPTION_MAX_LENGTH))).toEqual([]);
  });

  it('指令文件路径只接受 <技能标识>/SKILL.md 或 <技能标识>.md', () => {
    expect(isDshSkillInstructionPath('report-helper', 'report-helper/SKILL.md')).toBe(true);
    expect(isDshSkillInstructionPath('report-helper', 'report-helper.md')).toBe(true);
    expect(checkInstructionPath('report-helper', 'report-helper/SKILL.md')).toEqual([]);
    for (const invalid of ['report-helper/skill.md', 'other/SKILL.md', 'report-helper.txt', 'SKILL.md']) {
      expect(checkInstructionPath('report-helper', invalid)[0]?.code, invalid).toBe(ERROR_CODES.INVALID_SKILL_FORMAT);
    }
  });
});

describe('规则违反项出口', () => {
  it('throwIfViolations 空数组放行，非空抛首条并携带全部违反项', () => {
    expect(() => throwIfViolations([])).not.toThrow();
    const violations = checkRef10('a');
    expect(() => throwIfViolations(violations)).toThrowError('技能标识长度必须为 2～64 个字符');
    expect(violationsToError(violations).details['violations']).toEqual(violations);
    expect(() => violationsToError([])).toThrowError('violationsToError 需要至少一条违反项');
  });
});