import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_CHANGE_TYPES,
  ONTOLOGY_EVOLUTION_ACTIONS,
  ONTOLOGY_IMPACT_SUGGESTION_KINDS,
  ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  permissionsOfRoles,
  type OntologyEvolutionClientGateway,
  type OntologyImpactView,
  type OntologyReleaseDiffView,
  type OntologyRuntimeArtifact,
  type OntologyRuntimeArtifactView,
  type RuntimeArtifactExportView,
  type SaveEvolutionCommand,
  type SaveEvolutionView,
} from '@ontology-harness/contracts';
import { ONTOLOGY_SCREENS, ontologyClientManifest } from '../src/client.js';
import { createEvolutionSupplementController } from '../src/controllers/evolution.js';
import { renderSupplementHtml } from '../src/render/supplement-html.js';
import { renderWorkspaceHtml } from '../src/render/html.js';
import {
  ONTOLOGY_EVOLUTION_SUPPLEMENTS,
  SUPPLEMENT_ACTION_BINDINGS,
  supplementActionIdOfElement,
  supplementsOfScreen,
} from '../src/screens/evolution-supplement.js';
import { SCREEN_ACTION_BINDINGS } from '../src/screens/action-bindings.js';

const PERMISSIONS = permissionsOfRoles(['ROLE-01']);

const ARTIFACT: OntologyRuntimeArtifact = {
  schemaVersion: ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION,
  objectTypes: [],
  propertyTypes: [],
  linkTypes: [],
  interfaces: [],
  actionTypes: [],
  functions: [],
  rules: [],
  extractionSchema: { elementTypes: ['对象类型'], schemaDigest: 'schema-digest', entityTypes: [], relationTypes: [] },
  actionSpecs: [],
  toolSpecs: [],
  permissionMappings: [],
  lineage: {
    modelCode: 'MDL_1',
    modelName: '供应链本体',
    businessDomain: '供应链',
    releaseCode: 'REL_1',
    releaseVersionNo: 'v1.0',
    releaseTime: '2026-01-05T00:00:00.000Z',
    compiledFrom: 'frozen-version-snapshot',
    sourceElementCount: 8,
    extractionSchemaDigest: 'schema-digest',
  },
  artifactDigest: 'artifact-digest',
};

const ARTIFACT_VIEW: OntologyRuntimeArtifactView = {
  artifact: ARTIFACT,
  elementCounts: { objectTypes: 2, propertyTypes: 2, unknownKind: 1 },
  deprecatedElementKeys: ['对象类型::Supplier', '接口::ISupplier'],
};

const EXPORT_VIEW: RuntimeArtifactExportView = {
  modelCode: 'MDL_1',
  releaseCode: 'REL_1',
  releaseVersionNo: 'v1.0',
  fileName: 'ontology-artifact-REL_1.json',
  mimeType: 'application/json',
  artifactDigest: 'artifact-digest',
  content: '{\n  "schemaVersion": "ontology-runtime-artifact/v1"\n}\n',
};

const DIFF_VIEW: OntologyReleaseDiffView = {
  modelCode: 'MDL_1',
  fromReleaseCode: 'REL_1',
  fromReleaseVersionNo: 'v1.0',
  toReleaseCode: 'REL_2',
  toReleaseVersionNo: 'v2.0',
  changes: [
    {
      changeType: '重命名',
      elementType: '函数',
      elementKey: 'vendorLabel',
      previousElementKey: 'supplierLabel',
      elementName: '供应商标签（新标识）',
      changedFields: ['elementKey'],
      summary: '元素「supplierLabel」重命名为「vendorLabel」',
    },
  ],
  counts: { 新增: 0, 修改: 0, 废弃: 0, 重命名: 1 },
  summary: '共 1 项变更：新增 0、修改 0、废弃 0、重命名 1',
};

const IMPACT_VIEW: OntologyImpactView = {
  modelCode: 'MDL_1',
  fromReleaseCode: 'REL_1',
  toReleaseCode: 'REL_2',
  changes: DIFF_VIEW.changes,
  knowledgeBases: [
    { kbCode: 'KB_1', kbName: '供应链知识库', kbStatus: '已启用', ontologyEnabled: true, objectInstanceCount: 3, linkInstanceCount: 1 },
    { kbCode: 'KB_2', kbName: '未启用本体', kbStatus: '草稿', ontologyEnabled: false, objectInstanceCount: 0, linkInstanceCount: 0 },
  ],
  instanceUsage: [{ ontologyReleaseId: '未标注发布版本', objectInstanceCount: 2, linkInstanceCount: 0 }],
  agentApps: [],
  knowledgeSectionAvailable: true,
  agentAppSectionAvailable: false,
  unavailableReasons: ['Agent 应用域（D4）尚未落地，应用绑定影响段为空'],
  suggestions: [{ kind: '重建知识库抽取', targetRef: 'KB_1', reason: '建议按目标版本重新抽取' }],
  summary: '版本 v1.0 → v2.0：共 1 项变更；受影响知识库 2 个',
};

interface FakeEvolutionGateway {
  readonly gateway: OntologyEvolutionClientGateway;
  readonly calls: string[];
  readonly saved: SaveEvolutionCommand[];
  evolution: SaveEvolutionView['evolution'];
  failOn(method: string, error: Error): void;
}

function createFakeEvolutionGateway(permissions: readonly string[] = PERMISSIONS): FakeEvolutionGateway {
  const calls: string[] = [];
  const saved: SaveEvolutionCommand[] = [];
  const failures = new Map<string, Error>();
  const fake: FakeEvolutionGateway = {
    calls,
    saved,
    evolution: { aliases: ['oldKey'], changeSummary: '标识重命名' },
    failOn(method, error) {
      failures.set(method, error);
    },
    gateway: {
      actor: { actorId: 'tester', roles: ['ROLE-01'], permissions },
      saveEvolution(input) {
        calls.push('saveEvolution');
        saved.push(input);
        const failure = failures.get('saveEvolution');
        if (failure) throw failure;
        return {
          modelCode: input.modelCode,
          elementType: input.elementType,
          elementKey: input.elementKey,
          ...(fake.evolution === undefined ? {} : { evolution: fake.evolution }),
          element: {
            definitionCode: `DEF_${input.elementKey}`,
            elementType: input.elementType,
            elementKey: input.elementKey,
            elementName: '元素名称',
            definitionContent: '定义内容',
            enabledStatus: '启用',
            ...(fake.evolution === undefined ? {} : { evolution: fake.evolution }),
          },
        };
      },
      getRuntimeArtifact() {
        calls.push('getRuntimeArtifact');
        const failure = failures.get('getRuntimeArtifact');
        if (failure) throw failure;
        return ARTIFACT_VIEW;
      },
      exportRuntimeArtifact() {
        calls.push('exportRuntimeArtifact');
        return EXPORT_VIEW;
      },
      diffReleases() {
        calls.push('diffReleases');
        return DIFF_VIEW;
      },
      analyzeImpact() {
        calls.push('analyzeImpact');
        const failure = failures.get('analyzeImpact');
        if (failure) throw failure;
        return IMPACT_VIEW;
      },
    },
  };
  return fake;
}

function packageJsonSupplements(): unknown {
  const path = fileURLToPath(new URL('../package.json', import.meta.url));
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
    ontologyHarness: { client: { supplements: unknown } };
  };
  return parsed.ontologyHarness.client.supplements;
}

describe('SUPP-D1-EVO 界面增补契约', () => {
  it('不新增屏幕：宿主仍是四屏 21 个行动点，增补只挂在既有屏幕上', () => {
    expect(ONTOLOGY_SCREENS).toHaveLength(4);
    const hostActionIds = new Set<string>();
    for (const screen of ONTOLOGY_SCREENS) {
      const binding = SCREEN_ACTION_BINDINGS[screen.screenId];
      for (const id of Object.values(binding?.elementActionIds ?? {})) hostActionIds.add(id);
      for (const grid of screen.grids) for (const id of grid.rowActionIds) hostActionIds.add(id);
      for (const dialog of screen.dialogs) hostActionIds.add(dialog.submitActionId);
    }
    expect(hostActionIds.size).toBe(21);
    const screenIds = ONTOLOGY_SCREENS.map((screen) => screen.screenId);
    for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
      expect(screenIds).toContain(supplement.hostScreenId);
      expect(supplement.supplementRef).toMatch(/^SUPP-D1-EVO-0[1-4]$/);
      expect(supplement.dialogs).toEqual([]);
      for (const action of supplement.actions) expect(hostActionIds.has(action.actionId)).toBe(false);
    }
    expect(ONTOLOGY_EVOLUTION_SUPPLEMENTS).toHaveLength(5);
    expect(supplementsOfScreen('frmOntologyModelList').map((item) => item.supplementId)).toEqual(['supOntoImpact']);
    expect(supplementsOfScreen('frmOntologyElementEdit').map((item) => item.supplementId)).toEqual(['supOntoEvolution']);
    expect(supplementsOfScreen('frmOntologyReleaseList').map((item) => item.supplementId)).toEqual([
      'supOntoArtifact',
      'supOntoArtifactExport',
      'supOntoReleaseDiff',
    ]);
    expect(supplementsOfScreen('frmOntologyQuery')).toEqual([]);
  });

  it('增补元素与表格列逐项带 supplementRef，行动点元数据逐字取自台账', () => {
    for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
      for (const element of supplement.elements) {
        expect(element.supplementRef, element.id).toBe(supplement.supplementRef);
      }
      for (const grid of supplement.grids) {
        expect(supplement.elements.some((element) => element.id === grid.elementId)).toBe(true);
        expect(grid.inlineEditable).toBe(false);
        expect(grid.rowActionIds).toEqual([]);
        expect(new Set(grid.columns.map((column) => column.field)).size).toBe(grid.columns.length);
        for (const column of grid.columns) {
          expect(column.supplementRef, `${grid.elementId}.${column.field}`).toBe(supplement.supplementRef);
        }
      }
      for (const action of supplement.actions) {
        const ledger = ONTOLOGY_EVOLUTION_ACTIONS.find((item) => item.actionId === action.actionId);
        expect(ledger).toBeDefined();
        expect(action.name).toBe(ledger?.name);
        expect(action.actionType).toBe(ledger?.actionType);
        expect(action.behaviorRef).toBe(ledger?.behaviorRef);
        expect(action.permissionRef).toEqual([...(ledger?.permissionRef ?? [])]);
        expect(ledger?.hostScreenId).toBe(supplement.hostScreenId);
      }
    }
    const changeTypeColumn = ONTOLOGY_EVOLUTION_SUPPLEMENTS.flatMap((item) => item.grids)
      .flatMap((grid) => grid.columns)
      .find((column) => column.field === 'changeType');
    expect(changeTypeColumn?.optionValues).toEqual([...ONTOLOGY_CHANGE_TYPES]);
    const kindColumn = ONTOLOGY_EVOLUTION_SUPPLEMENTS.flatMap((item) => item.grids)
      .flatMap((grid) => grid.columns)
      .find((column) => column.field === 'kind');
    expect(kindColumn?.optionValues).toEqual([...ONTOLOGY_IMPACT_SUGGESTION_KINDS]);
  });

  it('每个增补按钮都接线到增补行动点，可达集合与声明集合一致', () => {
    for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
      const binding = SUPPLEMENT_ACTION_BINDINGS[supplement.supplementId];
      expect(binding).toBeDefined();
      expect(binding?.localElementIds).toEqual([]);
      const buttons = supplement.elements.filter((element) => element.type === 'BUTTON');
      expect(buttons).toHaveLength(1);
      for (const button of buttons) {
        expect(supplementActionIdOfElement(supplement.supplementId, button.id)).toBe(
          supplement.actions[0]?.actionId,
        );
      }
      expect(new Set(Object.values(binding?.elementActionIds ?? {}))).toEqual(
        new Set(supplement.actions.map((action) => action.actionId)),
      );
    }
    expect(supplementActionIdOfElement('supOntoEvolution', 'txtAliases')).toBeUndefined();
    expect(supplementActionIdOfElement('supUnknown', 'btnEvolutionSave')).toBeUndefined();
    const reachable = ONTOLOGY_EVOLUTION_SUPPLEMENTS.flatMap((item) =>
      item.actions.map((action) => action.actionId),
    );
    expect(reachable).toHaveLength(ONTOLOGY_EVOLUTION_ACTIONS.length);
    expect(new Set(reachable)).toEqual(
      new Set(ONTOLOGY_EVOLUTION_ACTIONS.map((action) => action.actionId)),
    );
  });

  it('插件清单与 package.json 的 ontologyHarness.client.supplements 逐字一致', () => {
    expect(ontologyClientManifest.supplements).toEqual(packageJsonSupplements());
    expect(ontologyClientManifest.screens).toBe(ONTOLOGY_SCREENS);
    expect(ontologyClientManifest.supplements?.map((item) => item.supplementId)).toEqual(
      ONTOLOGY_EVOLUTION_SUPPLEMENTS.map((item) => item.supplementId),
    );
  });
});

describe('增补区渲染器', () => {
  const supplement = ONTOLOGY_EVOLUTION_SUPPLEMENTS.find((item) => item.supplementId === 'supOntoEvolution')!;

  it('输出独立增补区块，不占用宿主 data-region，按钮带行动点与溯源', () => {
    const html = renderSupplementHtml(supplement, {
      permissions: PERMISSIONS,
      values: { elementKey: 'Supplier', aliases: 'OldSupplier' },
      rows: [{ elementType: '对象类型', elementKey: 'Supplier', aliases: ['OldSupplier'] }],
      message: '已保存元素演化标记：对象类型::Supplier',
    });
    expect(html).toContain('data-supplement-for="frmOntologyElementEdit"');
    expect(html).toContain('data-supplement-id="supOntoEvolution"');
    expect(html).toContain('data-supplement-ref="SUPP-D1-EVO-02"');
    expect(html).toContain('data-supplement-region="actions"');
    expect(html).toContain('data-action-id="actOntoEvolutionSave"');
    expect(html).toContain('data-behavior-ref="FUNC-01"');
    expect(html).not.toContain('data-region=');
    expect(html).toContain('data-message="true"');
    expect(html).toContain('<th>别名</th>');
    expect(html).toContain('OldSupplier');
    expect(html).toContain('增补 SUPP-D1-EVO-02');
  });

  it('缺少权限时按钮禁用并给出中文 title，与宿主门禁同口径', () => {
    const html = renderSupplementHtml(supplement, { permissions: [] });
    expect(html).toContain('disabled aria-disabled="true"');
    expect(html).toContain('title="缺少PERM-FUNC-01"');
    const granted = renderSupplementHtml(supplement, { permissions: PERMISSIONS });
    expect(granted).not.toContain('aria-disabled');
  });

  it('多表格增补区按 gridRows 分别取数，未提供的表格渲染空表体', () => {
    const impact = ONTOLOGY_EVOLUTION_SUPPLEMENTS.find((item) => item.supplementId === 'supOntoImpact')!;
    const html = renderSupplementHtml(impact, {
      permissions: PERMISSIONS,
      gridRows: {
        grdImpactKnowledge: [{ kbCode: 'KB_1', kbName: '供应链知识库', ontologyEnabled: '启用' }],
        grdImpactSuggestions: [{ kind: '重建知识库抽取', targetRef: 'KB_1', reason: '重新抽取' }],
      },
    });
    expect(html).toContain('data-element-id="grdImpactKnowledge"');
    expect(html).toContain('data-row-key="KB_1"');
    expect(html).toContain('重建知识库抽取');
    expect(html).toContain('<tbody></tbody>');
  });

  it('文本与单元格一律转义，不产生可执行片段', () => {
    const html = renderSupplementHtml(supplement, {
      permissions: PERMISSIONS,
      values: { changeSummary: '<script>alert(1)</script>' },
      rows: [{ elementKey: '<img src=x onerror=alert(1)>' }],
      message: '<b>提示</b>',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;提示&lt;/b&gt;');
  });

  it('宿主渲染默认不追加增补区，传入增补清单后按宿主屏幕追加', () => {
    const states = Object.fromEntries(
      ONTOLOGY_SCREENS.map((screen) => [screen.screenId, { permissions: PERMISSIONS }]),
    );
    const base = renderWorkspaceHtml(ONTOLOGY_SCREENS, states, '本体建模域');
    expect(renderWorkspaceHtml(ONTOLOGY_SCREENS, states, '本体建模域', [])).toBe(base);
    const withSupplements = renderWorkspaceHtml(ONTOLOGY_SCREENS, states, '本体建模域', ONTOLOGY_EVOLUTION_SUPPLEMENTS);
    expect(withSupplements.length).toBeGreaterThan(base.length);
    for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
      expect(withSupplements).toContain(`data-supplement-id="${supplement.supplementId}"`);
    }
    expect(withSupplements).toContain('.screen-supplement');
  });
});

describe('演化增补控制器', () => {
  let fake: FakeEvolutionGateway;
  let controller: ReturnType<typeof createEvolutionSupplementController>;

  beforeEach(() => {
    fake = createFakeEvolutionGateway();
    controller = createEvolutionSupplementController(fake.gateway);
  });

  it('主路径：保存演化标记，别名按中英文分号切分，deprecated 接受字符串 true', () => {
    controller.selectModel('MDL_1');
    controller.selectElement('函数', 'vendorLabel');
    const result = controller.invoke('actOntoEvolutionSave', {
      aliases: 'supplierLabel； oldLabel ;supplierLabel',
      deprecated: 'true',
      changeSummary: '标识重命名',
      effectiveRelease: 'v2.0',
    });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('已保存元素演化标记：函数::vendorLabel');
    expect(fake.saved[0]).toEqual({
      modelCode: 'MDL_1',
      elementType: '函数',
      elementKey: 'vendorLabel',
      evolution: {
        deprecated: true,
        aliases: ['supplierLabel', 'oldLabel', 'supplierLabel'],
        changeSummary: '标识重命名',
        effectiveRelease: 'v2.0',
      },
    });
    expect(controller.state().marks).toEqual([
      {
        elementType: '函数',
        elementKey: 'vendorLabel',
        elementName: '元素名称',
        deprecated: '否',
        supersededBy: '',
        aliases: 'oldKey',
        changeSummary: '标识重命名',
        effectiveRelease: '',
      },
    ]);
    expect(controller.state().evolutionValues).toEqual({});
    expect(controller.state().message).toBe(result.message);
  });

  it('同一元素重复保存只更新一行，多元素按类型与标识排序', () => {
    controller.selectModel('MDL_1');
    controller.selectElement('函数', 'vendorLabel');
    controller.invoke('actOntoEvolutionSave', { changeSummary: '第一次' });
    controller.invoke('actOntoEvolutionSave', { changeSummary: '第二次' });
    controller.selectElement('对象类型', 'Supplier');
    controller.invoke('actOntoEvolutionSave', { changeSummary: '对象' });
    expect(controller.state().marks).toHaveLength(2);
    expect(new Set(controller.state().marks.map((row) => row.elementKey))).toEqual(
      new Set(['Supplier', 'vendorLabel']),
    );
    expect(controller.state().marks.filter((row) => row.elementKey === 'vendorLabel')).toHaveLength(1);
  });

  it('清除标记时给出清除提示，空表单等价于清除', () => {
    fake.evolution = undefined;
    controller.selectModel('MDL_1');
    controller.selectElement('接口', 'ISupplier');
    const result = controller.invoke('actOntoEvolutionSave', {});
    expect(result.message).toBe('已清除元素演化标记：接口::ISupplier');
    expect(fake.saved[0]?.evolution).toEqual({});
    expect(controller.state().marks[0]?.deprecated).toBe('否');
    expect(controller.state().marks[0]?.aliases).toBe('');
  });

  it('界面自身前置：未选模型/未选元素/非法元素类型/未选版本均给中文提示', () => {
    expect(controller.invoke('actOntoEvolutionSave', {})).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请先选择本体模型',
    });
    controller.selectModel('MDL_1');
    expect(controller.invoke('actOntoEvolutionSave', {}).message).toBe('请选择要维护演化标记的元素');
    expect(controller.invoke('actOntoEvolutionSave', { elementType: '不存在' }).message).toBe(
      '元素类型取值不在模型枚举范围内',
    );
    expect(controller.invoke('actOntoReleaseDiff', {}).message).toBe('请选择起始发布版本');
    expect(controller.invoke('actOntoImpactAnalyze', {}).message).toBe('请选择起始发布版本');
    controller.selectReleasePair('REL_1', '');
    expect(controller.invoke('actOntoReleaseDiff', {}).message).toBe('请选择目标发布版本');
    expect(controller.invoke('actOntoImpactAnalyze', {}).message).toBe('请选择目标发布版本');
    expect(fake.calls).toEqual([]);
  });

  it('表单可覆盖已选模型与元素，非文本入参被拒绝', () => {
    controller.selectModel('MDL_1');
    controller.selectElement('函数', 'vendorLabel');
    const result = controller.invoke('actOntoEvolutionSave', {
      modelCode: 'MDL_2',
      elementType: '对象类型',
      elementKey: 'Supplier',
    });
    expect(result.ok).toBe(true);
    expect(fake.saved[0]).toMatchObject({ modelCode: 'MDL_2', elementType: '对象类型', elementKey: 'Supplier' });
    expect(controller.invoke('actOntoEvolutionSave', { aliases: 123 }).message).toBe('「aliases」必须是文本');
  });

  it('制品查看与导出：状态与渲染值来自网关视图，未知类别回落到原键名', () => {
    controller.selectModel('MDL_1');
    controller.selectRelease('REL_1');
    const viewed = controller.invoke('actOntoArtifactView', {});
    expect(viewed.ok).toBe(true);
    expect(viewed.message).toContain('内容摘要 artifact-digest');
    expect(controller.state().artifact).toEqual(ARTIFACT_VIEW);
    const exported = controller.invoke('actOntoArtifactExport', {});
    expect(exported.message).toBe('已导出运行时制品 ontology-artifact-REL_1.json，内容摘要 artifact-digest');
    const artifactState = controller.renderStateOf('supOntoArtifact');
    expect(artifactState.values).toMatchObject({ artifactDigest: 'artifact-digest', releaseVersionNo: 'v1.0' });
    expect(artifactState.rows).toEqual([
      { elementKind: '对象类型', elementCount: 2, deprecatedKeys: '对象类型::Supplier' },
      { elementKind: '属性类型', elementCount: 2, deprecatedKeys: '' },
      { elementKind: 'unknownKind', elementCount: 1, deprecatedKeys: '' },
    ]);
    expect(controller.renderStateOf('supOntoArtifactExport').values).toMatchObject({
      fileName: 'ontology-artifact-REL_1.json',
      mimeType: 'application/json',
    });
  });

  it('差异与影响：摘要进入渲染值，影响四段按 gridRows 分别提供', () => {
    controller.selectModel('MDL_1');
    controller.selectReleasePair('REL_1', 'REL_2');
    expect(controller.invoke('actOntoReleaseDiff', {}).message).toBe(DIFF_VIEW.summary);
    const diffState = controller.renderStateOf('supOntoReleaseDiff');
    expect(diffState.values).toMatchObject({ diffSummary: DIFF_VIEW.summary, fromReleaseCode: 'REL_1' });
    expect(diffState.rows?.[0]).toMatchObject({ changeType: '重命名', changedFields: 'elementKey' });

    expect(controller.invoke('actOntoImpactAnalyze', {}).message).toBe(IMPACT_VIEW.summary);
    const impactState = controller.renderStateOf('supOntoImpact');
    expect(impactState.values).toMatchObject({ impactSummary: IMPACT_VIEW.summary });
    expect(impactState.values?.['unavailableReasons']).toBe(IMPACT_VIEW.unavailableReasons.join('；'));
    expect(impactState.gridRows?.['grdImpactKnowledge']?.[0]).toMatchObject({ kbCode: 'KB_1', ontologyEnabled: '启用' });
    expect(impactState.gridRows?.['grdImpactKnowledge']?.[1]).toMatchObject({ ontologyEnabled: '停用' });
    expect(impactState.gridRows?.['grdImpactInstances']?.[0]).toMatchObject({ ontologyReleaseId: '未标注发布版本' });
    expect(impactState.gridRows?.['grdImpactApps']).toEqual([]);
    expect(impactState.gridRows?.['grdImpactSuggestions']?.[0]).toMatchObject({ kind: '重建知识库抽取' });
    expect(controller.state().fromReleaseCode).toBe('REL_1');
    expect(controller.state().toReleaseCode).toBe('REL_2');
  });

  it('未取数时渲染值为空串/空行，不伪造摘要', () => {
    const states = controller.renderStates();
    expect(Object.keys(states)).toEqual(ONTOLOGY_EVOLUTION_SUPPLEMENTS.map((item) => item.supplementId));
    expect(states['supOntoArtifact']?.rows).toEqual([]);
    expect(states['supOntoArtifact']?.values).toEqual({});
    expect(states['supOntoReleaseDiff']?.values).toMatchObject({ diffSummary: '' });
    expect(states['supOntoImpact']?.gridRows?.['grdImpactKnowledge']).toEqual([]);
    expect(states['supOntoEvolution']?.rows).toEqual([]);
  });

  it('业务失败透传 Host 中文提示，权限不足按 PERMISSION_DENIED 拒绝', () => {
    fake.failOn('saveEvolution', new DomainError(ERROR_CODES.EVOLUTION_CYCLE, '元素替代关系不得成环', {}));
    controller.selectModel('MDL_1');
    controller.selectElement('对象类型', 'Supplier');
    expect(controller.invoke('actOntoEvolutionSave', { supersededBy: 'Material' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.EVOLUTION_CYCLE,
      message: '元素替代关系不得成环',
    });
    fake.failOn('getRuntimeArtifact', new DomainError(ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE, '只能从已发布且可用的本体版本编译运行时制品', {}));
    expect(controller.invoke('actOntoArtifactView', {}).message).toBe(
      '只能从已发布且可用的本体版本编译运行时制品',
    );
    fake.failOn('analyzeImpact', new DomainError(ERROR_CODES.PRECONDITION_FAILED, '差异比对的两个发布版本必须属于同一本体模型', {}));
    controller.selectReleasePair('REL_1', 'REL_2');
    expect(controller.invoke('actOntoImpactAnalyze', {}).code).toBe(ERROR_CODES.PRECONDITION_FAILED);

    const denied = createEvolutionSupplementController(createFakeEvolutionGateway([]).gateway);
    denied.selectModel('MDL_1');
    denied.selectElement('对象类型', 'Supplier');
    expect(denied.invoke('actOntoEvolutionSave', {})).toMatchObject({
      ok: false,
      code: ERROR_CODES.PERMISSION_DENIED,
    });
    expect(denied.invoke('actOntoArtifactView', {}).code).toBe(ERROR_CODES.PERMISSION_DENIED);
  });

  it('未登记行动点与未知增补区显式报错，元素接线可反查', () => {
    expect(controller.invoke('actElementSave', {})).toMatchObject({
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
    expect(() => controller.supplementOf('supUnknown')).toThrowError('增补区不存在于本体建模域');
    expect(() => controller.renderStateOf('supUnknown')).toThrowError('增补区不存在于本体建模域');
    expect(controller.supplementOf('supOntoImpact').supplementId).toBe('supOntoImpact');
    expect(controller.actionIdOfElement('supOntoImpact', 'btnImpactAnalyze')).toBe('actOntoImpactAnalyze');
    expect(controller.actionIdOfElement('supOntoImpact', 'grdImpactApps')).toBeUndefined();
    expect(controller.supplements).toBe(ONTOLOGY_EVOLUTION_SUPPLEMENTS);
  });

  it('字段暂存值参与渲染与提交，保存成功后清空暂存', () => {
    controller.selectModel('MDL_1');
    controller.selectElement('函数', 'vendorLabel');
    controller.setEvolutionValue('aliases', 'supplierLabel');
    controller.setEvolutionValue('changeSummary', '标识重命名');
    controller.setEvolutionValue('deprecated', 'true');
    expect(controller.renderStateOf('supOntoEvolution').values).toMatchObject({
      elementKey: 'vendorLabel',
      aliases: 'supplierLabel',
      changeSummary: '标识重命名',
      deprecated: 'true',
    });
    const html = renderSupplementHtml(
      controller.supplementOf('supOntoEvolution'),
      controller.renderStateOf('supOntoEvolution'),
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain(' checked');
    expect(controller.invoke('actOntoEvolutionSave', {}).ok).toBe(true);
    expect(fake.saved[0]?.evolution).toEqual({
      deprecated: true,
      aliases: ['supplierLabel'],
      changeSummary: '标识重命名',
    });
    expect(controller.state().evolutionValues).toEqual({});
  });

  it('给出合法元素类型但未选元素时仍提示选择元素', () => {
    controller.selectModel('MDL_1');
    expect(controller.invoke('actOntoEvolutionSave', { elementType: '函数' })).toMatchObject({
      ok: false,
      code: ERROR_CODES.REQUIRED_FIELD_MISSING,
      message: '请选择要维护演化标记的元素',
    });
    expect(fake.calls).toEqual([]);
  });
});
