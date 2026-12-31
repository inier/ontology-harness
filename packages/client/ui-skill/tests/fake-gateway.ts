import {
  DomainError,
  ERROR_CODES,
  fromDshInvocationPolicy,
  REP03_EXPORT_FORMATS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_ID,
  REP03_BEHAVIOR_REF,
  SKILL_SOURCE_STATUS_DEFAULT,
  SKILL_STATUS_DEFAULT,
  isDshSkillName,
  permissionsOfRoles,
  type DeleteSkillView,
  type ImportSkillCommand,
  type ImportSkillView,
  type PageCommand,
  type PagedView,
  type RemoveSkillView,
  type Rep03FullRow,
  type Rep03Summary,
  type SaveSkillSourceCommand,
  type SetSkillPolicyCommand,
  type SkillCatalogExportCommand,
  type SkillCatalogExportView,
  type SkillCatalogQueryCommand,
  type SkillCatalogQueryView,
  type SkillClientGateway,
  type SkillDetailView,
  type SkillListCommand,
  type SkillRefCommand,
  type SkillSourceListCommand,
  type SkillSourceView,
  type SkillVersionView,
  type SkillView,
  type ToggleSkillCommand,
  type ToggleSkillSourceCommand,
  type ToggleSkillView,
} from '@ontology-harness/contracts';

/**
 * 测试替身：按契约实现技能管理网关，供界面控制器单测使用（Client 运行期不依赖 Host 实现包，C-03）。
 * 规则判定与中文提示与 Host 服务同口径（REF-10/REF-11、INV-11、R-02、状态机前置），
 * 但不复刻技能文件解析与落盘；真实 Host 行为由 Host 包测试与 bundle 集成测试用真实网关核对。
 */
export interface FakeSkillGatewayOptions {
  readonly permissions?: readonly string[];
  readonly roles?: readonly string[];
  readonly now?: string;
  /** B-06 写侧端口替身回传的联动结果 */
  readonly invalidatedBindingCount?: number;
  readonly markedAppCodes?: readonly string[];
}

/** 应用能力绑定视图替身：只保留 R-02 判定与 REP-03 取数需要的字段 */
export interface FakeSkillBinding {
  readonly bindingTargetKey: string;
  readonly bindingType: '技能';
  readonly bindingStatus: '有效' | '失效';
  readonly appCode: string;
  readonly appName: string;
  readonly appStatus: '草稿' | '已发布' | '已归档';
  readonly refHealthStatus: '正常' | '需重新发布';
}

export interface FakeSkillGateway {
  readonly gateway: SkillClientGateway;
  readonly calls: string[];
  readonly sources: SkillSourceView[];
  readonly skills: SkillView[];
  readonly versions: SkillVersionView[];
  readonly bindings: FakeSkillBinding[];
  setBindings(bindings: readonly FakeSkillBinding[]): void;
  failOn(method: string, error: Error): void;
}

const NOW = '2027-01-01T00:00:00.000Z';
const DEFAULT_PAGE_SIZE = 20;

function notFound(message: string): DomainError {
  return new DomainError(ERROR_CODES.NOT_FOUND, message, {});
}

function precondition(message: string, details: Record<string, unknown>): DomainError {
  return new DomainError(ERROR_CODES.PRECONDITION_FAILED, message, details);
}

function required(value: string, message: string, attribute: string): string {
  if (value.trim().length === 0) {
    throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
  }
  return value;
}

export function createFakeSkillGateway(options: FakeSkillGatewayOptions = {}): FakeSkillGateway {
  const calls: string[] = [];
  const failures = new Map<string, Error>();
  const sources: SkillSourceView[] = [];
  const skills: SkillView[] = [];
  const versions: SkillVersionView[] = [];
  let bindings: FakeSkillBinding[] = [];
  const roles = options.roles ?? ['ROLE-03', 'ROLE-AUTO-03'];
  const now = options.now ?? NOW;
  let sourceSeq = 0;
  let skillSeq = 0;
  let versionSeq = 0;

  function track<T>(method: string, work: () => T): T {
    calls.push(method);
    const failure = failures.get(method);
    if (failure) throw failure;
    return work();
  }

  function paged<T>(rows: readonly T[], input: PageCommand): PagedView<T> {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? DEFAULT_PAGE_SIZE;
    return {
      rows: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      pageSize,
      totalPages: Math.ceil(rows.length / pageSize),
    };
  }

  function requireSource(sourceCode: string): SkillSourceView {
    const found = sources.find((item) => item.sourceCode === sourceCode);
    if (!found) throw notFound('技能来源不存在或已删除');
    return found;
  }

  function replaceSource(next: SkillSourceView): SkillSourceView {
    sources[sources.findIndex((item) => item.sourceCode === next.sourceCode)] = next;
    return next;
  }

  function requireSkill(skillCode: string): SkillView {
    const found = skills.find((item) => item.skillCode === skillCode);
    if (!found) throw notFound('技能不存在或已删除');
    return found;
  }

  function replaceSkill(next: SkillView): SkillView {
    skills[skills.findIndex((item) => item.skillCode === next.skillCode)] = next;
    return next;
  }

  function versionsOf(skillCode: string): SkillVersionView[] {
    return versions.filter((item) => item.skillCode === skillCode);
  }

  function skillCountOf(sourceCode: string): number {
    return skills.filter((item) => item.sourceCode === sourceCode).length;
  }

  function bindingsOf(skillCode: string): FakeSkillBinding[] {
    return bindings.filter(
      (item) => item.bindingType === '技能' && item.bindingTargetKey === skillCode,
    );
  }

  function validAppNamesOf(skillCode: string): string[] {
    return [
      ...new Set(
        bindingsOf(skillCode)
          .filter((item) => item.bindingStatus === '有效')
          .map((item) => item.appName),
      ),
    ].sort();
  }

  function countApps(skillCode: string, status: '有效' | '失效'): number {
    return new Set(
      bindingsOf(skillCode)
        .filter((item) => item.bindingStatus === status)
        .map((item) => item.appCode),
    ).size;
  }

  function rowOf(skill: SkillView): Rep03FullRow {
    const source = sources.find((item) => item.sourceCode === skill.sourceCode);
    return {
      skillCode: skill.skillCode,
      skillKey: skill.skillKey,
      displayName: skill.displayName,
      sourceName: source?.sourceName ?? null,
      currentVersionNo: skill.currentVersionNo,
      invocationPolicy: skill.invocationPolicy,
      skillStatus: skill.skillStatus,
      enabledAt: skill.enabledAt ?? null,
      validAppCount: countApps(skill.skillCode, '有效'),
      invalidAppCount: countApps(skill.skillCode, '失效'),
      boundAppNames: validAppNamesOf(skill.skillCode),
    };
  }

  function filteredRows(input: SkillCatalogQueryCommand): Rep03FullRow[] {
    const keyword = input.keyword?.trim().toLowerCase();
    return skills
      .filter((skill) => input.sourceCode === undefined || skill.sourceCode === input.sourceCode)
      .filter((skill) => !input.skillStatus?.length || input.skillStatus.includes(skill.skillStatus))
      .filter(
        (skill) => !input.invocationPolicy?.length || input.invocationPolicy.includes(skill.invocationPolicy),
      )
      .filter((skill) => {
        if (input.hasValidBinding === undefined) return true;
        return input.hasValidBinding ? countApps(skill.skillCode, '有效') > 0 : countApps(skill.skillCode, '有效') === 0;
      })
      .filter(
        (skill) =>
          input.boundAppCode === undefined ||
          bindingsOf(skill.skillCode).some(
            (item) => item.bindingStatus === '有效' && item.appCode === input.boundAppCode,
          ),
      )
      .filter(
        (skill) =>
          keyword === undefined ||
          keyword === '' ||
          skill.skillKey.toLowerCase().includes(keyword) ||
          skill.displayName.toLowerCase().includes(keyword),
      )
      .map(rowOf)
      .sort(
        (left, right) =>
          right.validAppCount - left.validAppCount || left.skillCode.localeCompare(right.skillCode),
      );
  }

  function summaryOf(rows: readonly Rep03FullRow[]): Rep03Summary {
    return {
      totalSkills: rows.length,
      enabledSkills: rows.filter((row) => row.skillStatus === '已启用').length,
      boundSkills: rows.filter((row) => row.validAppCount > 0).length,
    };
  }

  const gateway: SkillClientGateway = {
    actor: {
      actorId: 'skill-ui-tester',
      roles,
      permissions: options.permissions ?? permissionsOfRoles(roles),
    },
    listSkillSources: (input: SkillSourceListCommand = {}) =>
      track('listSkillSources', () => {
        const keyword = input.keyword?.trim().toLowerCase();
        return paged(
          sources
            .filter((item) => input.sourceStatus === undefined || item.sourceStatus === input.sourceStatus)
            .filter(
              (item) =>
                keyword === undefined ||
                keyword === '' ||
                item.sourceName.toLowerCase().includes(keyword) ||
                item.sourcePath.toLowerCase().includes(keyword),
            )
            .sort((left, right) => left.sourceCode.localeCompare(right.sourceCode))
            .map((item) => ({ ...item, skillCount: skillCountOf(item.sourceCode) })),
          input,
        );
      }),
    saveSkillSource: (input: SaveSkillSourceCommand) =>
      track('saveSkillSource', () => {
        const sourceName = required(input.sourceName, '技能来源名称不能为空', 'sourceName');
        const sourcePath = required(input.sourcePath, '来源路径不能为空', 'sourcePath');
        if (sources.some((item) => item.sourceName === sourceName && item.sourceCode !== input.sourceCode)) {
          throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '技能来源名称已存在', { sourceName });
        }
        if (input.sourceCode !== undefined) {
          const current = requireSource(input.sourceCode);
          // 维护不改状态：启停走 toggleSkillSource（与 Host 状态机唯一入口一致）
          return replaceSource({
            ...current,
            sourceName,
            sourceType: input.sourceType,
            sourcePath,
            remark: input.remark,
            updatedAt: now,
          });
        }
        sourceSeq += 1;
        const created: SkillSourceView = {
          sourceCode: `SKILLSRC-${sourceSeq}`,
          sourceName,
          sourceType: input.sourceType,
          sourcePath,
          sourceStatus: input.sourceStatus ?? SKILL_SOURCE_STATUS_DEFAULT,
          remark: input.remark,
          skillCount: 0,
          createdAt: now,
          updatedAt: now,
        };
        sources.push(created);
        return created;
      }),
    toggleSkillSource: (input: ToggleSkillSourceCommand) =>
      track('toggleSkillSource', () =>
        replaceSource({ ...requireSource(input.sourceCode), sourceStatus: input.action, updatedAt: now }),
      ),
    listSkills: (input: SkillListCommand = {}) =>
      track('listSkills', () => {
        const keyword = input.keyword?.trim().toLowerCase();
        return paged(
          skills
            .filter((item) => input.sourceCode === undefined || item.sourceCode === input.sourceCode)
            .filter((item) => !input.skillStatus?.length || input.skillStatus.includes(item.skillStatus))
            .filter(
              (item) =>
                keyword === undefined ||
                keyword === '' ||
                item.skillKey.toLowerCase().includes(keyword) ||
                item.displayName.toLowerCase().includes(keyword),
            )
            .sort((left, right) => left.skillCode.localeCompare(right.skillCode))
            .map((item) => ({ ...item, versionCount: versionsOf(item.skillCode).length })),
          input,
        );
      }),
    getSkillDetail: (input: SkillRefCommand): SkillDetailView =>
      track('getSkillDetail', () => {
        const skill = requireSkill(input.skillCode);
        return { ...skill, versions: versionsOf(skill.skillCode) };
      }),
    importSkill: (input: ImportSkillCommand): ImportSkillView =>
      track('importSkill', () => {
        const source = requireSource(input.sourceCode);
        if (source.sourceStatus !== '启用') {
          throw precondition('技能来源未启用，不允许导入技能', { behaviorRef: 'FUNC-13' });
        }
        const skillKey = required(input.skillKey, '技能标识不能为空', 'skillKey');
        required(input.displayName, '技能显示名称不能为空', 'displayName');
        required(input.skillDescription, '技能描述不能为空', 'skillDescription');
        const versionNo = required(input.versionNo, '版本号不能为空', 'versionNo');
        required(input.instructionContent, '技能指令内容不能为空', 'instructionContent');
        const length = [...skillKey].length;
        if (length < 2 || length > 64) {
          throw new DomainError(ERROR_CODES.REF_10, '技能标识长度必须为 2～64 个字符', { ruleRef: 'REF-10' });
        }
        if (!isDshSkillName(skillKey)) {
          throw new DomainError(ERROR_CODES.SKILL_NAME_INVALID, '技能标识必须是小写字母、数字与连字符组成的 kebab-case 名称', {
            skillKey,
          });
        }
        const existing = skills.find((item) => item.skillKey === skillKey);
        if (existing !== undefined && existing.skillStatus === '已下架') {
          throw precondition('已下架的技能不允许追加版本', { behaviorRef: 'FUNC-13' });
        }
        if (existing !== undefined && existing.sourceCode !== source.sourceCode) {
          throw precondition('技能标识已登记在其他来源下，不允许在该来源追加版本', { behaviorRef: 'FUNC-13' });
        }
        if (existing !== undefined && versionsOf(existing.skillCode).some((item) => item.versionNo === versionNo)) {
          throw new DomainError(ERROR_CODES.INV_11, '同一技能下版本号不可重复', { ruleRef: 'INV-11', versionNo });
        }
        let skill: SkillView;
        if (existing === undefined) {
          skillSeq += 1;
          skill = {
            skillCode: `SKILL-${skillSeq}`,
            skillKey,
            displayName: input.displayName,
            skillDescription: input.skillDescription,
            sourceCode: source.sourceCode,
            sourceName: source.sourceName,
            currentVersionNo: versionNo,
            invocationPolicy: fromDshInvocationPolicy({ modelInvocable: true, userInvocable: true }),
            skillStatus: SKILL_STATUS_DEFAULT,
            enabledAt: undefined,
            instructionPath: input.instructionPath ?? `${skillKey}/SKILL.md`,
            versionCount: 1,
            createdAt: now,
            updatedAt: now,
          };
          skills.push(skill);
        } else {
          skill = replaceSkill({ ...existing, currentVersionNo: versionNo, updatedAt: now });
        }
        for (const [index, prior] of versions.entries()) {
          if (prior.skillCode === skill.skillCode && prior.isCurrentVersion) {
            versions[index] = { ...prior, isCurrentVersion: false };
          }
        }
        versionSeq += 1;
        const version: SkillVersionView = {
          versionRecordCode: `SKILLVER-${versionSeq}`,
          skillCode: skill.skillCode,
          versionNo,
          changeNote: input.changeNote,
          importTime: now,
          isCurrentVersion: true,
          instructionContent: input.instructionContent,
        };
        versions.push(version);
        return { skill, version, mode: existing === undefined ? '新建技能' : '追加版本' };
      }),
    setSkillPolicy: (input: SetSkillPolicyCommand) =>
      track('setSkillPolicy', () => {
        const current = requireSkill(input.skillCode);
        if (current.skillStatus === '已下架') {
          throw precondition('已下架的技能不允许配置调用策略', { behaviorRef: 'FUNC-14' });
        }
        return replaceSkill({ ...current, invocationPolicy: input.invocationPolicy, updatedAt: now });
      }),
    toggleSkill: (input: ToggleSkillCommand): ToggleSkillView =>
      track('toggleSkill', () => {
        const current = requireSkill(input.skillCode);
        if (input.action === '启用' && current.skillStatus !== '已登记' && current.skillStatus !== '已停用') {
          throw precondition('仅已登记或已停用的技能可以启用', { behaviorRef: 'FUNC-15' });
        }
        if (input.action === '停用' && current.skillStatus !== '已启用') {
          throw precondition('仅已启用的技能可以停用', { behaviorRef: 'FUNC-15' });
        }
        const skillStatus = input.action === '启用' ? '已启用' : '已停用';
        const enabledAt = input.action === '启用' ? now : current.enabledAt;
        replaceSkill({ ...current, skillStatus, enabledAt, updatedAt: now });
        return {
          skillCode: current.skillCode,
          skillStatus,
          enabledAt,
          invalidatedBindingCount: input.action === '停用' ? (options.invalidatedBindingCount ?? 2) : 0,
          markedAppCodes: input.action === '停用' ? (options.markedAppCodes ?? ['APP-1', 'APP-2']) : [],
        };
      }),
    removeSkill: (input: SkillRefCommand): RemoveSkillView =>
      track('removeSkill', () => {
        const current = requireSkill(input.skillCode);
        if (current.skillStatus === '已下架') {
          throw precondition('已下架的技能不允许重复下架', { behaviorRef: 'FUNC-16' });
        }
        const blocking = bindingsOf(current.skillCode).filter(
          (item) =>
            item.bindingStatus === '有效' ||
            (item.appStatus === '已发布' && item.refHealthStatus === '需重新发布'),
        );
        if (blocking.length > 0) {
          throw new DomainError(ERROR_CODES.R02, '请先解除应用能力绑定或重新发布应用后再下架技能', {
            ruleRef: 'R-02',
            behaviorRef: 'FUNC-16',
            blockingAppCodes: blocking.map((item) => item.appCode),
          });
        }
        replaceSkill({ ...current, skillStatus: '已下架', updatedAt: now });
        return { skillCode: current.skillCode, skillStatus: '已下架' };
      }),
    deleteSkill: (input: SkillRefCommand): DeleteSkillView =>
      track('deleteSkill', () => {
        const current = requireSkill(input.skillCode);
        if (current.skillStatus !== '已下架') {
          throw precondition('仅已下架的技能可以删除', { behaviorRef: 'FUNC-30' });
        }
        const owned = versionsOf(current.skillCode);
        for (let index = versions.length - 1; index >= 0; index -= 1) {
          if (versions[index]?.skillCode === current.skillCode) versions.splice(index, 1);
        }
        skills.splice(skills.findIndex((item) => item.skillCode === current.skillCode), 1);
        return { skillCode: current.skillCode, deletedVersionCount: owned.length };
      }),
    querySkillCatalog: (input: SkillCatalogQueryCommand = {}): SkillCatalogQueryView =>
      track('querySkillCatalog', () => {
        const rows = filteredRows(input);
        return {
          ...paged(rows, input),
          reportRef: REP03_ID,
          behaviorRef: REP03_BEHAVIOR_REF,
          columns: REP03_FULL_RESULT_COLUMNS,
          summary: summaryOf(rows),
        };
      }),
    exportSkillCatalog: (input: SkillCatalogExportCommand): SkillCatalogExportView =>
      track('exportSkillCatalog', () => {
        const spec = REP03_EXPORT_FORMATS.find((item) => item.format === input.format);
        if (!spec) {
          throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式仅支持 XLSX 与 CSV', { format: input.format });
        }
        const rows = filteredRows(input);
        const text = rows.map((row) => REP03_FULL_RESULT_COLUMNS.map((field) => String(row[field] ?? '')).join(',')).join('\n');
        const content = new TextEncoder().encode(input.format === 'XLSX' ? `PK${text}` : text);
        return {
          format: spec.format,
          fileName: `${REP03_ID}-技能目录与绑定情况.${spec.extension}`,
          mimeType: spec.mimeType,
          content,
          rowCount: rows.length,
        };
      }),
  };

  return {
    gateway,
    calls,
    sources,
    skills,
    versions,
    get bindings(): FakeSkillBinding[] {
      return bindings;
    },
    setBindings(next: readonly FakeSkillBinding[]): void {
      bindings = [...next];
    },
    failOn(method: string, error: Error): void {
      failures.set(method, error);
    },
  };
}

export const SKILL_FULL_PERMISSIONS = permissionsOfRoles(['ROLE-03', 'ROLE-AUTO-03']);

/** 有效绑定夹具：默认应用已发布且引用健康正常 */
export function skillBinding(skillCode: string, overrides: Partial<FakeSkillBinding> = {}): FakeSkillBinding {
  return {
    bindingTargetKey: skillCode,
    bindingType: '技能',
    bindingStatus: '有效',
    appCode: 'APP-1',
    appName: '周报应用',
    appStatus: '已发布',
    refHealthStatus: '正常',
    ...overrides,
  };
}

/** 建来源→导入技能的最小夹具 */
export function seedSkill(fake: FakeSkillGateway, skillKey = 'report-helper') {
  const source = fake.gateway.saveSkillSource({
    sourceName: '项目技能目录',
    sourceType: '项目目录',
    sourcePath: '.dsh/skills',
  });
  const imported = fake.gateway.importSkill({
    sourceCode: source.sourceCode,
    skillKey,
    displayName: '报表助手',
    skillDescription: '按口径生成周报的技能',
    versionNo: '1.0.0',
    instructionContent: '# 报表助手\n\n按用户口径生成周报。',
  });
  return { source, imported, skill: imported.skill };
}