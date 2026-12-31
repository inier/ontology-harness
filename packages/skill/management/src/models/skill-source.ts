import type {
  BaseRecord,
  EnabledStatus,
  SkillSourceType,
} from '@ontology-harness/contracts';

/** AGG-SKILL-SOURCE 聚合根 技能来源（yaml/m1 AGG-SKILL-SOURCE） */
export interface SkillSourceRecord extends BaseRecord {
  sourceCode: string;
  sourceName: string;
  sourceType: SkillSourceType;
  sourcePath: string;
  sourceStatus: EnabledStatus;
  remark?: string;
}

/** 来源状态机（yaml/m1 lifecycle 启用↔停用，需求 §3.6.1「技能来源 启用↔停用 FUNC-12」） */
export const SKILL_SOURCE_TRANSITIONS: Readonly<Record<EnabledStatus, readonly EnabledStatus[]>> = {
  启用: ['停用'],
  停用: ['启用'],
};
