import type { BaseRecord } from '@ontology-harness/contracts';

/** AGG-SKILL 实体 技能版本（yaml/m1 entities，localId versionRecordCode，cascadeDelete） */
export interface SkillVersionRecord extends BaseRecord {
  versionRecordCode: string;
  skillCode: string;
  versionNo: string;
  changeNote?: string;
  /** DSH 技能文件全文（frontmatter + Markdown 正文），provider.get 直接返回该正文 */
  instructionContent: string;
  importTime: string;
  isCurrentVersion: boolean;
}
