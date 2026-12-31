import {
  DSH_CATALOG_DESCRIPTION_MAX_LENGTH,
  ERROR_CODES,
  isDshSkillName,
} from '@ontology-harness/contracts';
import type { RuleViolation } from './types.js';

/**
 * DSH 技能名称语法校验（硬要求 B）：技能标识即 ctx.skills 的 name，
 * 必须匹配上游 kebab-case 语法，否则 provider 候选会被宿主判 SKILL_INVALID_DEFINITION。
 */
export function checkSkillName(skillKey: string): RuleViolation[] {
  if (isDshSkillName(skillKey)) return [];
  return [
    {
      code: ERROR_CODES.SKILL_NAME_INVALID,
      message: '技能标识必须是小写字母、数字与连字符组成的 kebab-case 名称',
      details: { attribute: 'skillKey', value: skillKey, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
    },
  ];
}

/** DSH 技能目录描述长度上限（上游 tool-skill catalogDescriptionMaxLength 默认 500） */
export function checkSkillDescription(skillDescription: string): RuleViolation[] {
  const length = [...skillDescription].length;
  if (length <= DSH_CATALOG_DESCRIPTION_MAX_LENGTH) return [];
  return [
    {
      code: ERROR_CODES.SKILL_DESCRIPTION_TOO_LONG,
      message: `技能描述长度不得超过 ${DSH_CATALOG_DESCRIPTION_MAX_LENGTH} 个字符`,
      details: {
        attribute: 'skillDescription',
        length,
        maxLength: DSH_CATALOG_DESCRIPTION_MAX_LENGTH,
      },
    },
  ];
}

/** DSH 技能文件路径格式：`<name>/SKILL.md` 或 `<name>.md`（上游 skill-filesystem 判定口径） */
export function isDshSkillInstructionPath(skillKey: string, instructionPath: string): boolean {
  return instructionPath === `${skillKey}/SKILL.md` || instructionPath === `${skillKey}.md`;
}

export function checkInstructionPath(skillKey: string, instructionPath: string): RuleViolation[] {
  if (isDshSkillInstructionPath(skillKey, instructionPath)) return [];
  return [
    {
      code: ERROR_CODES.INVALID_SKILL_FORMAT,
      message: '指令文件路径必须符合 DSH 技能格式（<技能标识>/SKILL.md 或 <技能标识>.md）',
      details: {
        attribute: 'instructionPath',
        value: instructionPath,
        expected: [`${skillKey}/SKILL.md`, `${skillKey}.md`],
      },
    },
  ];
}