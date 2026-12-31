import type { ClientActorView, PageCommand, PagedView } from './client-gateway.js';
import type { EnabledStatus, InvocationPolicy, SkillSourceType, SkillStatus } from './enums.js';
import type {
  Rep03ExportFormat,
  Rep03FullResultColumn,
  Rep03FullRow,
  Rep03Summary,
} from './report-rep03.js';

/**
 * D3 Client → Host 网关契约与中立视图 DTO。
 *
 * Client 界面插件（ui-skill）只依赖本契约，不依赖 Host 实现包（C-03 包独立性）。
 * 错误一律以 DomainError{code,message,details} 抛出，message 为 yaml violationMessage
 * 中文原文，Client 直接展示不另造文案。
 */

export interface SkillSourceView {
  readonly sourceCode: string;
  readonly sourceName: string;
  readonly sourceType: SkillSourceType;
  readonly sourcePath: string;
  readonly sourceStatus: EnabledStatus;
  readonly remark?: string;
  /** 该来源下未删除的技能数（S11 列表辅助列，不改变 M1 属性） */
  readonly skillCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SkillVersionView {
  readonly versionRecordCode: string;
  readonly skillCode: string;
  readonly versionNo: string;
  readonly changeNote?: string;
  readonly importTime: string;
  readonly isCurrentVersion: boolean;
  /** 指令内容（DSH 技能文件全文，含 frontmatter）；仅详情出口返回 */
  readonly instructionContent: string;
}

export interface SkillView {
  readonly skillCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillDescription: string;
  readonly sourceCode: string;
  readonly sourceName: string;
  readonly currentVersionNo: string;
  readonly invocationPolicy: InvocationPolicy;
  readonly skillStatus: SkillStatus;
  readonly enabledAt?: string;
  readonly instructionPath?: string;
  readonly versionCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SkillDetailView extends SkillView {
  readonly versions: readonly SkillVersionView[];
}

export interface ImportSkillView {
  readonly skill: SkillView;
  readonly version: SkillVersionView;
  readonly mode: '新建技能' | '追加版本';
}

/** FUNC-15 停用出口：B-06（LJ-08）联动计数由写侧端口返回，本域不落库绑定 */
export interface ToggleSkillView {
  readonly skillCode: string;
  readonly skillStatus: SkillStatus;
  readonly enabledAt?: string;
  readonly invalidatedBindingCount: number;
  readonly markedAppCodes: readonly string[];
}

export interface RemoveSkillView {
  readonly skillCode: string;
  readonly skillStatus: SkillStatus;
}

export interface DeleteSkillView {
  readonly skillCode: string;
  readonly deletedVersionCount: number;
}

export interface SkillCatalogQueryView extends PagedView<Rep03FullRow> {
  readonly reportRef: string;
  readonly behaviorRef: string;
  readonly columns: readonly Rep03FullResultColumn[];
  readonly summary: Rep03Summary;
}

export interface SkillCatalogExportView {
  readonly format: Rep03ExportFormat;
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Uint8Array;
  /** 导出行数＝过滤后全量结果集行数（不受分页限制） */
  readonly rowCount: number;
}

/** ── 命令（与 Host DTO 同构，字段名不变） ── */

export interface SkillSourceListCommand extends PageCommand {
  readonly sourceStatus?: EnabledStatus;
  readonly keyword?: string;
}

export interface SaveSkillSourceCommand {
  readonly sourceCode?: string;
  readonly sourceName: string;
  readonly sourceType: SkillSourceType;
  readonly sourcePath: string;
  readonly sourceStatus?: EnabledStatus;
  readonly remark?: string;
}

export interface ToggleSkillSourceCommand {
  readonly sourceCode: string;
  readonly action: '启用' | '停用';
}

export interface SkillListCommand extends PageCommand {
  readonly sourceCode?: string;
  readonly skillStatus?: readonly SkillStatus[];
  readonly keyword?: string;
}

export interface SkillRefCommand {
  readonly skillCode: string;
}

export interface ImportSkillCommand {
  readonly sourceCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillDescription: string;
  readonly versionNo: string;
  readonly changeNote?: string;
  /** 技能指令内容：DSH 技能文件全文（可含 frontmatter）或纯 Markdown 正文 */
  readonly instructionContent: string;
  /** 指令文件路径，缺省 `<skillKey>/SKILL.md`；只接受 DSH 技能格式 */
  readonly instructionPath?: string;
}

export interface SetSkillPolicyCommand {
  readonly skillCode: string;
  readonly invocationPolicy: InvocationPolicy;
}

export interface ToggleSkillCommand {
  readonly skillCode: string;
  readonly action: '启用' | '停用';
}

/** Q-03 查询条件：yaml C01~C04 + V9 §5.2.3 增补 C05/C06 与关键词覆盖技能标识 */
export interface SkillCatalogQueryCommand extends PageCommand {
  readonly sourceCode?: string;
  readonly skillStatus?: readonly SkillStatus[];
  readonly invocationPolicy?: readonly InvocationPolicy[];
  readonly hasValidBinding?: boolean;
  readonly boundAppCode?: string;
  readonly keyword?: string;
}

export interface SkillCatalogExportCommand extends SkillCatalogQueryCommand {
  readonly format: Rep03ExportFormat;
}

export interface SkillClientGateway {
  readonly actor: ClientActorView;
  listSkillSources(input?: SkillSourceListCommand): PagedView<SkillSourceView>;
  saveSkillSource(input: SaveSkillSourceCommand): SkillSourceView;
  toggleSkillSource(input: ToggleSkillSourceCommand): SkillSourceView;
  listSkills(input?: SkillListCommand): PagedView<SkillView>;
  getSkillDetail(input: SkillRefCommand): SkillDetailView;
  importSkill(input: ImportSkillCommand): ImportSkillView;
  setSkillPolicy(input: SetSkillPolicyCommand): SkillView;
  toggleSkill(input: ToggleSkillCommand): ToggleSkillView;
  removeSkill(input: SkillRefCommand): RemoveSkillView;
  deleteSkill(input: SkillRefCommand): DeleteSkillView;
  querySkillCatalog(input?: SkillCatalogQueryCommand): SkillCatalogQueryView;
  exportSkillCatalog(input: SkillCatalogExportCommand): SkillCatalogExportView;
}