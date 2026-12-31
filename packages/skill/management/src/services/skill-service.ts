import {
  DomainError,
  ERROR_CODES,
  EventOnlySkillBindingPort,
  EmptySkillBindingQueryPort,
  SKILL_STATUS_DEFAULT,
  createBaseRecord,
  fromDshInvocationPolicy,
  markDeleted,
  touchRecord,
  type SkillBindingPort,
  type SkillBindingQueryPort,
  type SkillDomainEventSink,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  ImportSkillInput,
  SetSkillPolicyInput,
  SkillListInput,
  SkillRefInput,
  ToggleSkillInput,
} from '../dtos/index.js';
import {
  SKILL_POLICY_EDITABLE_STATUSES,
  SKILL_TRANSITIONS,
  SKILL_VERSION_ACCEPTING_STATUSES,
  assertSkillTransition,
  type SkillRecord,
} from '../models/skill.js';
import type { SkillVersionRecord } from '../models/skill-version.js';
import type { SkillStore } from '../repository/repository.js';
import { checkInv11, checkInv12 } from '../rules/invariants.js';
import { evaluateR02 } from '../rules/r02.js';
import { checkRef10 } from '../rules/ref-rules.js';
import { checkInstructionPath, checkSkillDescription, checkSkillName } from '../rules/skill-format.js';
import { throwIfViolations } from '../rules/types.js';
import {
  defaultInstructionPath,
  parseSkillDocument,
  renderSkillDocument,
  renderSkillDocumentForPolicy,
} from '../integrations/skill-document.js';
import {
  contextOf,
  currentVersionOf,
  findSkillByKey,
  normalizePage,
  nowOf,
  paginate,
  requireNonEmpty,
  requireSkill,
  requireSource,
  uniqueCode,
  versionsOfSkill,
} from './support.js';

export interface ImportSkillResult {
  skill: SkillRecord;
  version: SkillVersionRecord;
  mode: '新建技能' | '追加版本';
}

/** FUNC-15 停用出口：B-06（LJ-08）联动计数由写侧端口返回 */
export interface ToggleSkillResult {
  skill: SkillRecord;
  invalidatedBindingCount: number;
  markedAppCodes: readonly string[];
}

export interface DeleteSkillResult {
  skill: SkillRecord;
  deletedVersionCount: number;
}

export interface SkillServiceOptions {
  readonly bindingQueryPort?: SkillBindingQueryPort;
  readonly events?: SkillDomainEventSink;
}

/**
 * FUNC-13 导入/安装技能与版本、FUNC-14 调用策略、FUNC-15 启用/停用（停用同步 B-06）、
 * FUNC-16 下架（R-02）、FUNC-30 删除已下架技能（级联逻辑删除版本）。
 */
export class SkillService {
  private readonly bindingQueryPort: SkillBindingQueryPort;
  private readonly bindingPort: SkillBindingPort;

  constructor(
    private readonly store: SkillStore,
    bindingPort?: SkillBindingPort,
    options: SkillServiceOptions = {},
  ) {
    this.bindingQueryPort = options.bindingQueryPort ?? new EmptySkillBindingQueryPort();
    this.bindingPort = bindingPort ?? new EventOnlySkillBindingPort(options.events);
  }

  importSkill(actor: ActorContext, input: ImportSkillInput): ImportSkillResult {
    const source = requireSource(this.store, input.sourceCode);
    if (source.sourceStatus !== '启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '技能来源未启用，不允许导入技能', {
        behaviorRef: 'FUNC-13',
        sourceCode: source.sourceCode,
        sourceStatus: source.sourceStatus,
      });
    }
    const skillKey = requireNonEmpty(input.skillKey, '技能标识不能为空', 'skillKey');
    const displayName = requireNonEmpty(input.displayName, '技能显示名称不能为空', 'displayName');
    const skillDescription = requireNonEmpty(input.skillDescription, '技能描述不能为空', 'skillDescription');
    const versionNo = requireNonEmpty(input.versionNo, '版本号不能为空', 'versionNo');
    const instructionContent = requireNonEmpty(input.instructionContent, '技能指令内容不能为空', 'instructionContent');
    const instructionPath = input.instructionPath ?? defaultInstructionPath(skillKey);
    throwIfViolations([
      ...checkRef10(skillKey),
      ...checkSkillName(skillKey),
      ...checkSkillDescription(skillDescription),
      ...checkInstructionPath(skillKey, instructionPath),
    ], 'FUNC-13');

    const parsed = parseSkillDocument(instructionContent);
    if (parsed.name !== undefined && parsed.name !== skillKey) {
      throw new DomainError(ERROR_CODES.INVALID_SKILL_FORMAT, '技能文件 frontmatter 的 name 与技能标识不一致', {
        skillKey,
        frontmatterName: parsed.name,
      });
    }
    if (parsed.description !== undefined && parsed.description !== skillDescription) {
      throw new DomainError(
        ERROR_CODES.INVALID_SKILL_FORMAT,
        '技能文件 frontmatter 的 description 与技能描述不一致',
        { skillKey, frontmatterDescription: parsed.description },
      );
    }

    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const existing = findSkillByKey(this.store, skillKey);
    if (existing !== undefined && !SKILL_VERSION_ACCEPTING_STATUSES.includes(existing.skillStatus)) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已下架的技能不允许追加版本', {
        behaviorRef: 'FUNC-13',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    if (existing !== undefined && existing.sourceCode !== source.sourceCode) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '技能标识已登记在其他来源下，不允许在该来源追加版本', {
        behaviorRef: 'FUNC-13',
        skillKey,
        skillCode: existing.skillCode,
        sourceCode: existing.sourceCode,
        requestedSourceCode: source.sourceCode,
      });
    }

    const skill: SkillRecord =
      existing ??
      ({
        ...createBaseRecord(ctx, 'skill'),
        skillCode: uniqueCode('SKILL', this.store.skills.listAll().map((item) => item.skillCode)),
        skillKey,
        displayName,
        skillDescription,
        sourceCode: source.sourceCode,
        currentVersionNo: versionNo,
        invocationPolicy: fromDshInvocationPolicy(parsed.invocation),
        skillStatus: SKILL_STATUS_DEFAULT,
        instructionPath,
      } satisfies SkillRecord);

    const priorVersions = versionsOfSkill(this.store, skill.skillCode);
    throwIfViolations(
      checkInv11([...priorVersions, { skillCode: skill.skillCode, versionNo }]),
      'FUNC-13',
    );
    const version: SkillVersionRecord = {
      ...createBaseRecord(ctx, 'skillver'),
      versionRecordCode: uniqueCode('SKILLVER', this.store.versions.listAll().map((item) => item.versionRecordCode)),
      skillCode: skill.skillCode,
      versionNo,
      ...(input.changeNote === undefined ? {} : { changeNote: input.changeNote }),
      instructionContent: renderSkillDocument({
        name: skill.skillKey,
        description: skill.skillDescription,
        whenToUse: parsed.whenToUse,
        invocation: parsed.invocation,
        extraFrontmatterLines: parsed.extraFrontmatterLines,
        body: parsed.body,
      }),
      importTime: now,
      isCurrentVersion: true,
    };

    // INV-12：旧当前版本先降级，再插入新当前版本，落库前后都保证「有且仅有一个」
    for (const prior of priorVersions) {
      if (prior.isCurrentVersion) {
        this.store.versions.update(touchRecord({ ...prior, isCurrentVersion: false }, ctx));
      }
    }
    this.store.versions.insert(version);
    const savedSkill =
      existing === undefined
        ? this.store.skills.insert(skill)
        : this.store.skills.update(touchRecord({ ...existing, currentVersionNo: versionNo }, ctx));
    throwIfViolations(
      checkInv12(savedSkill.skillCode, versionsOfSkill(this.store, savedSkill.skillCode)),
      'FUNC-13',
    );
    return {
      skill: savedSkill,
      version,
      mode: existing === undefined ? '新建技能' : '追加版本',
    };
  }

  setSkillPolicy(actor: ActorContext, input: SetSkillPolicyInput): SkillRecord {
    const existing = requireSkill(this.store, input.skillCode);
    if (!SKILL_POLICY_EDITABLE_STATUSES.includes(existing.skillStatus)) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已下架的技能不允许配置调用策略', {
        behaviorRef: 'FUNC-14',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    const ctx = contextOf(actor);
    const current = currentVersionOf(this.store, existing.skillCode);
    if (current !== undefined) {
      // 策略即 DSH frontmatter 的调用开关，正文随之规范化，保证宿主读到的与库内策略一致
      this.store.versions.update(
        touchRecord(
          {
            ...current,
            instructionContent: renderSkillDocumentForPolicy(
              existing.skillKey,
              existing.skillDescription,
              input.invocationPolicy,
              current.instructionContent,
            ),
          },
          ctx,
        ),
      );
    }
    return this.store.skills.update(
      touchRecord({ ...existing, invocationPolicy: input.invocationPolicy }, ctx),
    );
  }

  toggleSkill(actor: ActorContext, input: ToggleSkillInput): ToggleSkillResult {
    const existing = requireSkill(this.store, input.skillCode);
    const target = input.action === '启用' ? '已启用' : '已停用';
    if (input.action === '启用' && existing.skillStatus !== '已登记' && existing.skillStatus !== '已停用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已登记或已停用的技能可以启用', {
        behaviorRef: 'FUNC-15',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    if (input.action === '停用' && existing.skillStatus !== '已启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已启用的技能可以停用', {
        behaviorRef: 'FUNC-15',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    assertSkillTransition(existing.skillStatus, target, 'FUNC-15');
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const updated = this.store.skills.update(
      touchRecord(
        {
          ...existing,
          skillStatus: target,
          ...(input.action === '启用' ? { enabledAt: now } : {}),
        },
        ctx,
      ),
    );
    if (input.action !== '停用') {
      return { skill: updated, invalidatedBindingCount: 0, markedAppCodes: [] };
    }
    // LJ-08：停用无条件同步触发 B-06；同事务内失败整体回滚
    const outcome = this.bindingPort.invalidateSkillBindings({
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-15',
      linkageRef: 'LJ-08',
      skillCode: updated.skillCode,
      skillKey: updated.skillKey,
      displayName: updated.displayName,
      skillStatus: updated.skillStatus,
      occurredAt: now,
    });
    return {
      skill: updated,
      invalidatedBindingCount: outcome.invalidatedBindingCount,
      markedAppCodes: outcome.markedAppCodes,
    };
  }

  removeSkill(actor: ActorContext, input: SkillRefInput): SkillRecord {
    const existing = requireSkill(this.store, input.skillCode);
    if (!SKILL_TRANSITIONS[existing.skillStatus].includes('已下架')) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已下架的技能不允许重复下架', {
        behaviorRef: 'FUNC-16',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    const r02 = evaluateR02(existing, this.bindingQueryPort.listSkillBindings(existing.skillCode));
    throwIfViolations(r02.violations, 'FUNC-16');
    assertSkillTransition(existing.skillStatus, '已下架', 'FUNC-16');
    return this.store.skills.update(touchRecord({ ...existing, skillStatus: '已下架' }, contextOf(actor)));
  }

  deleteSkill(actor: ActorContext, input: SkillRefInput): DeleteSkillResult {
    const existing = requireSkill(this.store, input.skillCode);
    if (existing.skillStatus !== '已下架') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已下架的技能可以删除', {
        behaviorRef: 'FUNC-30',
        skillCode: existing.skillCode,
        skillStatus: existing.skillStatus,
      });
    }
    const ctx = contextOf(actor);
    const versions = versionsOfSkill(this.store, existing.skillCode);
    // M1 技能版本 cascadeDelete=true：随技能一并逻辑删除
    for (const version of versions) {
      this.store.versions.update(markDeleted(version, ctx));
    }
    const deleted = this.store.skills.update(markDeleted(existing, ctx));
    return { skill: deleted, deletedVersionCount: versions.length };
  }

  listSkills(input: SkillListInput = {}) {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'FUNC-13' });
    const keyword = input.keyword?.trim().toLowerCase();
    const statuses = input.skillStatus;
    const rows = this.store.skills
      .list()
      .filter((item) => input.sourceCode === undefined || item.sourceCode === input.sourceCode)
      .filter((item) => statuses === undefined || statuses.length === 0 || statuses.includes(item.skillStatus))
      .filter(
        (item) =>
          keyword === undefined ||
          keyword === '' ||
          item.skillKey.toLowerCase().includes(keyword) ||
          item.displayName.toLowerCase().includes(keyword),
      )
      .sort((left, right) => left.skillCode.localeCompare(right.skillCode));
    return paginate(rows, page, pageSize);
  }

  getSkillDetail(input: SkillRefInput): { skill: SkillRecord; versions: SkillVersionRecord[] } {
    const skill = requireSkill(this.store, input.skillCode);
    return { skill, versions: versionsOfSkill(this.store, skill.skillCode) };
  }
}