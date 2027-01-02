import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_IDS,
  DSH_BUNDLED_SKILL_RANK,
  DSH_CATALOG_DESCRIPTION_MAX_LENGTH,
  DSH_FILESYSTEM_SKILL_RANKS,
  DSH_SKILLS_CHANGE_EVENT,
  ERROR_CODES,
  EventOnlySkillBindingPort,
  EmptySkillBindingQueryPort,
  findBehavior,
  findRole,
  fromDshInvocationPolicy,
  INVOCATION_POLICIES,
  INVOCATION_POLICY_MAP,
  InMemorySkillEventSink,
  isDshSkillName,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  ONTOLOGY_SKILL_SOURCE,
  PERMISSION_IDS,
  permissionsOfRoles,
  REP03_BEHAVIOR_REF,
  REP03_COLUMN_LABELS,
  REP03_EXPORT_FORMATS,
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_ID,
  REP03_JOINS,
  REP03_ORDER_BY,
  REP03_PAGINATION,
  REP03_PAGE_SIZE_OPTIONS,
  REP03_PARAMETERS,
  REP03_PRE_AGGREGATION,
  REP03_RESULT_COLUMNS,
  REP03_SOURCES,
  REP03_SUPPLEMENT_BOUND_APP,
  REP03_SUPPLEMENT_COLUMN,
  REP03_SUPPLEMENT_HAS_VALID_BINDING,
  REP03_SUPPLEMENT_KEYWORD_FIELDS,
  REP03_SUPPLEMENT_SOURCE_REF,
  REP03_SUMMARY_METRICS,
  SKILL_DISABLED,
  SKILL_SOURCE_STATUS_DEFAULT,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  SKILL_STATUS_DEFAULT,
  toDshInvocationPolicy,
  type SkillDisabledEvent,
} from '../src/index.js';

const M1_PATH = new URL('../../../../yaml/m1-object-model.yaml', import.meta.url);
const M3_PATH = new URL('../../../../yaml/m3-rule-model.yaml', import.meta.url);
const M5_PATH = new URL('../../../../yaml/m5-actor-model.yaml', import.meta.url);
const M7_PATH = new URL('../../../../yaml/m7-report-model.yaml', import.meta.url);

/** 取 yaml 中某个顶层 id 块的行区间（受限解析：只按 "- id:" 边界切块，不引入 YAML 依赖） */
function yamlBlock(path: URL, id: string): string {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => line === `- id: ${id}`);
  expect(start, `${id} 应存在于 ${path.pathname}`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('- id: '));
  return [lines[start], ...(end < 0 ? rest : rest.slice(0, end))].join('\n');
}

describe('Slice 5 技能域枚举与默认值逐字对齐 yaml/m1', () => {
  it('技能状态与调用策略枚举逐字取自 AGG-SKILL', () => {
    const block = yamlBlock(M1_PATH, 'AGG-SKILL');
    for (const status of SKILL_STATUSES) expect(block).toContain(`- ${status}`);
    for (const policy of INVOCATION_POLICIES) expect(block).toContain(`- ${policy}`);
    expect(SKILL_STATUSES).toEqual(['已登记', '已启用', '已停用', '已下架']);
    expect(INVOCATION_POLICIES).toEqual(['模型与用户均可调用', '仅模型调用', '仅用户调用', '均不可调用']);
    expect(block).toContain('defaultValue: 已登记');
    expect(SKILL_STATUS_DEFAULT).toBe('已登记');
  });

  it('技能来源类型与默认状态逐字取自 AGG-SKILL-SOURCE', () => {
    const block = yamlBlock(M1_PATH, 'AGG-SKILL-SOURCE');
    for (const type of SKILL_SOURCE_TYPES) expect(block).toContain(`- ${type}`);
    expect(SKILL_SOURCE_TYPES).toEqual(['项目目录', '用户目录', '自定义目录', '内置', '远程仓库']);
    expect(block).toContain('defaultValue: 启用');
    expect(SKILL_SOURCE_STATUS_DEFAULT).toBe('启用');
  });

  it('REF-10/REF-11/INV-11/INV-12/R-02 错误码齐备且消息取自 yaml', () => {
    expect(ERROR_CODES.REF_10).toBe('REF_10_VIOLATION');
    expect(ERROR_CODES.REF_11).toBe('REF_11_VIOLATION');
    expect(ERROR_CODES.INV_11).toBe('INV_11_VIOLATION');
    expect(ERROR_CODES.INV_12).toBe('INV_12_VIOLATION');
    expect(ERROR_CODES.R02).toBe('R02_NOT_PASSED');
    const skill = yamlBlock(M1_PATH, 'AGG-SKILL');
    expect(skill).toContain('violationMessage: 技能标识长度必须为 2～64 个字符');
    expect(skill).toContain('violationMessage: 同一技能下版本号不可重复');
    expect(skill).toContain('violationMessage: 同一技能下有且仅有一个当前版本');
    expect(yamlBlock(M1_PATH, 'AGG-SKILL-SOURCE')).toContain('violationMessage: 来源路径不能为空');
    expect(yamlBlock(M3_PATH, 'R-02')).toContain("b.bindingType == '技能'");
  });

  it('技能格式相关错误码独立于既有校验码', () => {
    expect(ERROR_CODES.SKILL_NAME_INVALID).toBe('SKILL_NAME_INVALID');
    expect(ERROR_CODES.SKILL_DESCRIPTION_TOO_LONG).toBe('SKILL_DESCRIPTION_TOO_LONG');
    expect(ERROR_CODES.INVALID_SKILL_FORMAT).toBe('INVALID_SKILL_FORMAT');
  });
});

describe('Slice 5 行为与权限台账对齐 yaml/m2、m5', () => {
  it('FUNC-12~16/30 与 Q-03 已登记且归属聚合正确', () => {
    for (const id of ['FUNC-12', 'FUNC-13', 'FUNC-14', 'FUNC-15', 'FUNC-16', 'FUNC-30', 'Q-03']) {
      expect(BEHAVIOR_IDS).toContain(id);
    }
    expect(findBehavior('FUNC-12')?.ownerAggregate).toBe('AGG-SKILL-SOURCE');
    expect(findBehavior('FUNC-13')?.ownerAggregate).toBe('AGG-SKILL');
    expect(findBehavior('FUNC-15')?.syncTriggers).toEqual(['B-06']);
    expect(findBehavior('FUNC-16')?.syncTriggers).toEqual([]);
    expect(findBehavior('Q-03')?.behaviorType).toBe('QUERY');
    expect(findBehavior('Q-03')?.queryReportRef).toBe('REP-03');
  });

  it('技能域行为按加法追加在台账尾部，不改写既有顺序', () => {
    const skillIds = ['FUNC-12', 'FUNC-13', 'FUNC-14', 'FUNC-15', 'FUNC-16', 'FUNC-30', 'Q-03'];
    const start = BEHAVIOR_IDS.indexOf(skillIds[0] ?? '');
    expect(BEHAVIOR_IDS.slice(start, start + skillIds.length)).toEqual(skillIds);
    expect(BEHAVIOR_IDS).toHaveLength(44);
  });

  it('B-06 只声明一次且仍属 D4 未实现', () => {
    expect(BEHAVIOR_IDS.filter((id) => id === 'B-06')).toHaveLength(1);
    expect(findBehavior('B-06')?.implementedInSlice).toBe(false);
    expect(findBehavior('B-06')?.ownerAggregate).toBe('AGG-AGENT-APP');
  });

  it('ROLE-03 权限与 yaml/m5 逐字一致', () => {
    const yaml = readFileSync(M5_PATH, 'utf8');
    const roleBlock = yaml.slice(yaml.indexOf('- roleId: ROLE-03'), yaml.indexOf('- roleId: ROLE-04'));
    const declared = [...roleBlock.matchAll(/- (PERM-[A-Z0-9-]+)/g)].map((m) => m[1] ?? '');
    expect(findRole('ROLE-03')?.name).toBe('技能管理员');
    expect([...(findRole('ROLE-03')?.permissions ?? [])].sort()).toEqual(declared.sort());
    expect(permissionsOfRoles(['ROLE-03'])).toContain('PERM-Q-03');
  });

  it('ROLE-04 与 ROLE-AUTO-03 只登记本切片相交权限', () => {
    expect(findRole('ROLE-04')?.permissions).toEqual(['PERM-Q-03']);
    expect(findRole('ROLE-AUTO-03')?.permissions).toEqual(['PERM-B-06']);
    expect(permissionsOfRoles(['ROLE-04', 'ROLE-AUTO-03'])).toEqual(['PERM-Q-03', 'PERM-B-06']);
    for (const id of ['PERM-FUNC-12', 'PERM-FUNC-13', 'PERM-FUNC-14', 'PERM-FUNC-15', 'PERM-FUNC-16', 'PERM-FUNC-30', 'PERM-Q-03', 'PERM-B-06']) {
      expect(PERMISSION_IDS).toContain(id);
    }
  });

  it('未授权角色不获得技能域权限', () => {
    expect(permissionsOfRoles(['ROLE-01'])).not.toContain('PERM-FUNC-13');
    expect(permissionsOfRoles(['ROLE-UNKNOWN'])).toEqual([]);
  });
});

describe('DSH ctx.skills 契约形状与常量', () => {
  it('技能名称语法为 kebab-case，拒绝大写/下划线/前后连字符', () => {
    for (const name of ['pdf', 'pdf-form-fill', 'a1', 'skill-2-x']) expect(isDshSkillName(name)).toBe(true);
    for (const name of ['', 'PDF', 'pdf_form', '-pdf', 'pdf-', 'pdf--form', 'pdf form', '技能']) {
      expect(isDshSkillName(name)).toBe(false);
    }
  });

  it('rank 阶梯与上游 filesystem provider 一致，本体 provider 显式落在 custom 与 user-dsh 之间', () => {
    expect(DSH_FILESYSTEM_SKILL_RANKS).toEqual({
      'project-dsh': 100,
      'project-agents': 200,
      custom: 300,
      'user-dsh': 400,
      'user-agents': 500,
      bundled: 600,
    });
    expect(DSH_BUNDLED_SKILL_RANK).toBe(600);
    expect(ONTOLOGY_SKILL_PROVIDER_RANK).toBe(350);
    expect(ONTOLOGY_SKILL_PROVIDER_RANK).toBeGreaterThan(DSH_FILESYSTEM_SKILL_RANKS.custom);
    expect(ONTOLOGY_SKILL_PROVIDER_RANK).toBeLessThan(DSH_FILESYSTEM_SKILL_RANKS['user-dsh']);
  });

  it('provider 名称不占用上游保留名，目录描述长度上限为 500', () => {
    expect(ONTOLOGY_SKILL_PROVIDER_NAME).toBe('ontology-harness-skills');
    expect(ONTOLOGY_SKILL_PROVIDER_NAME).not.toBe('runtime');
    expect(DSH_CATALOG_DESCRIPTION_MAX_LENGTH).toBe(500);
    expect(DSH_SKILLS_CHANGE_EVENT).toBe('skills/change');
    expect(ONTOLOGY_SKILL_SOURCE).toBe('ontology-harness');
  });

  it('四种调用策略与双布尔一一映射且往返一致', () => {
    expect(INVOCATION_POLICY_MAP).toEqual({
      模型与用户均可调用: { modelInvocable: true, userInvocable: true },
      仅模型调用: { modelInvocable: true, userInvocable: false },
      仅用户调用: { modelInvocable: false, userInvocable: true },
      均不可调用: { modelInvocable: false, userInvocable: false },
    });
    for (const policy of INVOCATION_POLICIES) {
      expect(fromDshInvocationPolicy(toDshInvocationPolicy(policy))).toBe(policy);
    }
    expect(toDshInvocationPolicy('均不可调用')).toEqual({ modelInvocable: false, userInvocable: false });
  });
});

describe('技能侧 B-06 写端口与 R-02 读端口默认实现', () => {
  const command = {
    behaviorRef: 'B-06',
    triggeredBy: 'FUNC-15',
    linkageRef: 'LJ-08',
    skillCode: 'skill_1',
    skillKey: 'pdf-form-fill',
    displayName: 'PDF 表单填写',
    skillStatus: '已停用',
    occurredAt: '2026-12-31T00:00:00.000Z',
  } as const;

  it('默认写端口只发事件并返回零计数', () => {
    const sink = new InMemorySkillEventSink();
    const port = new EventOnlySkillBindingPort(sink);
    expect(port.invalidateSkillBindings(command)).toEqual({
      skillCode: 'skill_1',
      invalidatedBindingCount: 0,
      markedAppCodes: [],
    });
    expect(sink.events).toHaveLength(1);
    const event = sink.events[0] as SkillDisabledEvent;
    expect(event.eventName).toBe(SKILL_DISABLED);
    expect(event.behaviorRef).toBe('B-06');
    expect(event.triggeredBy).toBe('FUNC-15');
    expect(event.linkageRef).toBe('LJ-08');
    expect(event.skillStatus).toBe('已停用');
  });

  it('未注入 sink 时默认写端口自建收集器且不抛错', () => {
    expect(new EventOnlySkillBindingPort().invalidateSkillBindings(command).invalidatedBindingCount).toBe(0);
  });

  it('默认读端口无绑定可查（R-02 恒通过、REP-03 统计恒为 0）', () => {
    const port = new EmptySkillBindingQueryPort();
    expect(port.listSkillBindings('skill_1')).toEqual([]);
    expect(port.listAllSkillBindings()).toEqual([]);
  });
});

describe('REP-03 口径：yaml 原口径 + §5.2.3 显式增补', () => {
  it('报表标识、来源与关联逐字取自 yaml/m7', () => {
    const block = yamlBlock(M7_PATH, 'REP-03');
    expect(REP03_ID).toBe('REP-03');
    expect(REP03_BEHAVIOR_REF).toBe('Q-03');
    expect(block).toContain('alias: skillCatalogBinding');
    expect(block).toContain('behaviorRef: Q-03');
    expect(REP03_SOURCES.map((s) => s.alias)).toEqual(['skill', 'src', 'bindingAgg']);
    expect(REP03_JOINS.map((j) => j.conditionExpression)).toEqual([
      'skill.sourceCode == src.sourceCode',
      'bindingAgg.bindingTargetKey == skill.skillCode',
    ]);
    for (const join of REP03_JOINS) expect(block).toContain(join.conditionExpression);
    expect(REP03_PRE_AGGREGATION.groupBy).toEqual(['bindingTargetKey']);
    expect(REP03_PRE_AGGREGATION.columns.every((c) => c.aggregateFunction === 'COUNT_DISTINCT')).toBe(true);
  });

  it('C01~C04 参数与条件、10 结果列与标签逐字对齐', () => {
    const block = yamlBlock(M7_PATH, 'REP-03');
    expect(REP03_PARAMETERS.map((p) => p.conditionId)).toEqual(['C01', 'C02', 'C03', 'C04']);
    for (const param of REP03_PARAMETERS) {
      expect(block).toContain(`name: ${param.name}`);
      expect(block).toContain(`sourceField: ${param.sourceField}`);
      expect(block).toContain(`label: ${param.label}`);
    }
    expect(REP03_RESULT_COLUMNS).toHaveLength(10);
    for (const column of REP03_RESULT_COLUMNS) {
      expect(block).toContain(`- name: ${column}`);
      expect(block).toContain(`label: ${REP03_COLUMN_LABELS[column]}`);
    }
  });

  it('排序与分页取自 yaml（有效绑定数 DESC、技能编码 ASC、20/100）', () => {
    expect(REP03_ORDER_BY).toEqual([
      { expression: 'bindingAgg.validAppCount', direction: 'DESC' },
      { expression: 'skill.skillCode', direction: 'ASC' },
    ]);
    expect(REP03_PAGINATION).toEqual({ enabled: true, defaultPageSize: 20, maxPageSize: 100 });
  });

  it('§5.2.3 增补项标注 sourceRef 且不覆盖 yaml 原口径', () => {
    expect(REP03_SUPPLEMENT_SOURCE_REF).toBe('需求规格说明书-V9 §5.2.3');
    expect(REP03_SUPPLEMENT_HAS_VALID_BINDING.name).toBe('hasValidBinding');
    expect(REP03_SUPPLEMENT_HAS_VALID_BINDING.conditionId).toBe('C05');
    expect(REP03_SUPPLEMENT_BOUND_APP.name).toBe('boundAppCode');
    expect(REP03_SUPPLEMENT_BOUND_APP.conditionId).toBe('C06');
    expect(REP03_SUPPLEMENT_KEYWORD_FIELDS).toEqual(['skill.skillKey', 'skill.displayName']);
    expect(REP03_SUPPLEMENT_COLUMN.name).toBe('boundAppNames');
    expect(REP03_FULL_RESULT_COLUMNS).toEqual([...REP03_RESULT_COLUMNS, 'boundAppNames']);
    expect(REP03_FULL_COLUMN_LABELS.boundAppNames).toBe('绑定应用');
    expect(REP03_RESULT_COLUMNS).not.toContain('boundAppNames');
    for (const item of [REP03_SUPPLEMENT_HAS_VALID_BINDING, REP03_SUPPLEMENT_BOUND_APP, REP03_SUPPLEMENT_COLUMN]) {
      expect(item.sourceRef).toBe(REP03_SUPPLEMENT_SOURCE_REF);
    }
  });

  it('顶部汇总三指标与导出格式、可选每页条数按 §5.2.3', () => {
    expect(REP03_SUMMARY_METRICS.map((m) => m.id)).toEqual(['totalSkills', 'enabledSkills', 'boundSkills']);
    expect(REP03_SUMMARY_METRICS.map((m) => m.label)).toEqual(['技能总数', '已启用技能数', '被有效绑定技能数']);
    expect(REP03_SUMMARY_METRICS.every((m) => m.sourceRef === REP03_SUPPLEMENT_SOURCE_REF)).toBe(true);
    expect(REP03_EXPORT_FORMATS.map((f) => f.format)).toEqual(['XLSX', 'CSV']);
    expect(REP03_EXPORT_FORMATS[0]?.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(REP03_EXPORT_FORMATS[1]?.mimeType).toBe('text/csv;charset=utf-8');
    expect(REP03_PAGE_SIZE_OPTIONS).toEqual([20, 50, 100]);
  });
});