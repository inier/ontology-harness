import type {
  DeleteSkillView,
  ImportSkillView,
  PagedView,
  RemoveSkillView,
  SkillBindingPort,
  SkillBindingQueryPort,
  SkillCatalogExportView,
  SkillCatalogQueryView,
  SkillDetailView,
  SkillDomainEventSink,
  SkillSourceView,
  SkillVersionView,
  SkillView,
  ToggleSkillView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  ImportSkillInput,
  SaveSkillSourceInput,
  SetSkillPolicyInput,
  SkillCatalogExportInput,
  SkillCatalogQueryInput,
  SkillListInput,
  SkillRefInput,
  SkillSourceListInput,
  ToggleSkillInput,
  ToggleSkillSourceInput,
} from '../dtos/index.js';
import type { SkillRecord } from '../models/skill.js';
import type { SkillSourceRecord } from '../models/skill-source.js';
import type { SkillVersionRecord } from '../models/skill-version.js';
import type { SkillStore } from '../repository/repository.js';
import type { SkillCatalogSignal } from '../integrations/skill-catalog.js';
import { SkillQueryService } from '../services/skill-query-service.js';
import { SkillService } from '../services/skill-service.js';
import { SkillSourceService } from '../services/skill-source-service.js';
import { skillsOfSource, versionsOfSkill } from '../services/support.js';
import { assertPermission } from './permission-guard.js';

export interface SkillApiDependencies {
  /** B-06 写侧端口（LJ-08）；缺省只发 SKILL_DISABLED 事件 */
  readonly bindingPort?: SkillBindingPort;
  /** R-02 与 REP-03 所需的 D4 只读端口；缺省空列表 */
  readonly bindingQueryPort?: SkillBindingQueryPort;
  readonly events?: SkillDomainEventSink;
  /** 目录变更信号：写事务提交后 notify，provider 侧转成 control.invalidate() */
  readonly catalogSignal?: SkillCatalogSignal;
}

/**
 * 应用服务编排层：权限守卫在事务外，同聚合联动（B-06）在同一事务内执行，
 * 任一强一致联动失败整体回滚；视图在本层出口映射。
 * 目录信号只在事务成功提交后 notify，避免回滚后误失效宿主缓存。
 */
export class SkillApi {
  constructor(
    private readonly store: SkillStore,
    private readonly deps: SkillApiDependencies = {},
  ) {}

  private skillService(uow: SkillStore): SkillService {
    return new SkillService(uow, this.deps.bindingPort, {
      bindingQueryPort: this.deps.bindingQueryPort,
      events: this.deps.events,
    });
  }

  private committed<R>(work: (uow: SkillStore) => R): R {
    const result = this.store.transaction(work);
    this.deps.catalogSignal?.notify();
    return result;
  }

  /** FUNC-12 */
  saveSkillSource(actor: ActorContext, input: SaveSkillSourceInput): SkillSourceView {
    assertPermission(actor, 'FUNC-12');
    return this.committed((uow) => {
      const record = new SkillSourceService(uow).saveSkillSource(actor, input);
      return toSkillSourceView(record, skillsOfSource(uow, record.sourceCode).length);
    });
  }

  /** FUNC-12 启用/停用来源（停用即切断该来源技能进入 ctx.skills 目录） */
  toggleSkillSource(actor: ActorContext, input: ToggleSkillSourceInput): SkillSourceView {
    assertPermission(actor, 'FUNC-12');
    return this.committed((uow) => {
      const record = new SkillSourceService(uow).toggleSkillSource(actor, input);
      return toSkillSourceView(record, skillsOfSource(uow, record.sourceCode).length);
    });
  }

  listSkillSources(actor: ActorContext, input: SkillSourceListInput = {}): PagedView<SkillSourceView> {
    assertPermission(actor, 'FUNC-12');
    const paged = new SkillSourceService(this.store).listSkillSources(input);
    return { ...paged, rows: paged.rows.map((item) => toSkillSourceView(item.source, item.skillCount)) };
  }

  /** FUNC-13 导入/安装技能（新建或追加版本） */
  importSkill(actor: ActorContext, input: ImportSkillInput): ImportSkillView {
    assertPermission(actor, 'FUNC-13');
    return this.committed((uow) => {
      const result = this.skillService(uow).importSkill(actor, input);
      return {
        skill: toSkillView(result.skill, sourceNameOf(uow, result.skill), versionsOfSkill(uow, result.skill.skillCode).length),
        version: toSkillVersionView(result.version),
        mode: result.mode,
      };
    });
  }

  /** FUNC-14 配置调用策略（同步规范化技能文件 frontmatter） */
  setSkillPolicy(actor: ActorContext, input: SetSkillPolicyInput): SkillView {
    assertPermission(actor, 'FUNC-14');
    return this.committed((uow) => {
      const record = this.skillService(uow).setSkillPolicy(actor, input);
      return toSkillView(record, sourceNameOf(uow, record), versionsOfSkill(uow, record.skillCode).length);
    });
  }

  /** FUNC-15 启用/停用（停用无条件同步触发 B-06 / LJ-08） */
  toggleSkill(actor: ActorContext, input: ToggleSkillInput): ToggleSkillView {
    assertPermission(actor, 'FUNC-15');
    return this.committed((uow) => {
      const result = this.skillService(uow).toggleSkill(actor, input);
      return {
        skillCode: result.skill.skillCode,
        skillStatus: result.skill.skillStatus,
        enabledAt: result.skill.enabledAt,
        invalidatedBindingCount: result.invalidatedBindingCount,
        markedAppCodes: result.markedAppCodes,
      };
    });
  }

  /** FUNC-16 下架（R-02 准入） */
  removeSkill(actor: ActorContext, input: SkillRefInput): RemoveSkillView {
    assertPermission(actor, 'FUNC-16');
    return this.committed((uow) => {
      const record = this.skillService(uow).removeSkill(actor, input);
      return { skillCode: record.skillCode, skillStatus: record.skillStatus };
    });
  }

  /** FUNC-30 删除已下架技能（级联逻辑删除版本） */
  deleteSkill(actor: ActorContext, input: SkillRefInput): DeleteSkillView {
    assertPermission(actor, 'FUNC-30');
    return this.committed((uow) => {
      const result = this.skillService(uow).deleteSkill(actor, input);
      return { skillCode: result.skill.skillCode, deletedVersionCount: result.deletedVersionCount };
    });
  }

  listSkills(actor: ActorContext, input: SkillListInput = {}): PagedView<SkillView> {
    assertPermission(actor, 'FUNC-13');
    const paged = new SkillService(this.store).listSkills(input);
    return {
      ...paged,
      rows: paged.rows.map((record) =>
        toSkillView(record, sourceNameOf(this.store, record), versionsOfSkill(this.store, record.skillCode).length),
      ),
    };
  }

  getSkillDetail(actor: ActorContext, input: SkillRefInput): SkillDetailView {
    assertPermission(actor, 'FUNC-13');
    const { skill, versions } = new SkillService(this.store).getSkillDetail(input);
    return {
      ...toSkillView(skill, sourceNameOf(this.store, skill), versions.length),
      versions: versions.map(toSkillVersionView),
    };
  }

  /** Q-03 / REP-03（只读，无事务） */
  querySkillCatalog(actor: ActorContext, input: SkillCatalogQueryInput = {}): SkillCatalogQueryView {
    assertPermission(actor, 'Q-03');
    return new SkillQueryService(this.store, this.deps.bindingQueryPort).query(input);
  }

  /** Q-03 导出：过滤后全量结果集，CSV/XLSX 真实字节 */
  exportSkillCatalog(actor: ActorContext, input: SkillCatalogExportInput): SkillCatalogExportView {
    assertPermission(actor, 'Q-03');
    return new SkillQueryService(this.store, this.deps.bindingQueryPort).export(input);
  }
}

function sourceNameOf(store: SkillStore, skill: SkillRecord): string {
  return store.sources.list().find((item) => item.sourceCode === skill.sourceCode)?.sourceName ?? '';
}

export function toSkillSourceView(record: SkillSourceRecord, skillCount: number): SkillSourceView {
  return {
    sourceCode: record.sourceCode,
    sourceName: record.sourceName,
    sourceType: record.sourceType,
    sourcePath: record.sourcePath,
    sourceStatus: record.sourceStatus,
    remark: record.remark,
    skillCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toSkillView(record: SkillRecord, sourceName: string, versionCount: number): SkillView {
  return {
    skillCode: record.skillCode,
    skillKey: record.skillKey,
    displayName: record.displayName,
    skillDescription: record.skillDescription,
    sourceCode: record.sourceCode,
    sourceName,
    currentVersionNo: record.currentVersionNo,
    invocationPolicy: record.invocationPolicy,
    skillStatus: record.skillStatus,
    enabledAt: record.enabledAt,
    instructionPath: record.instructionPath,
    versionCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toSkillVersionView(record: SkillVersionRecord): SkillVersionView {
  return {
    versionRecordCode: record.versionRecordCode,
    skillCode: record.skillCode,
    versionNo: record.versionNo,
    changeNote: record.changeNote,
    importTime: record.importTime,
    isCurrentVersion: record.isCurrentVersion,
    instructionContent: record.instructionContent,
  };
}