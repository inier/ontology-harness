import {
  ELEMENT_TYPES,
  type ClientScreenSupplement,
  type ElementType,
  type OntologyEvolutionClientGateway,
  type OntologyEvolutionInput,
  type OntologyImpactView,
  type OntologyReleaseDiffView,
  type OntologyRuntimeArtifactView,
  type RuntimeArtifactExportView,
  type SaveEvolutionView,
} from '@ontology-harness/contracts';
import {
  ONTOLOGY_EVOLUTION_SUPPLEMENTS,
  supplementActionIdOfElement,
} from '../screens/evolution-supplement.js';
import type { ScreenRenderState } from '../render/html.js';
import {
  optionalText,
  requireText,
  runActionWithPermissions,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

/** 演化标记一览行：与增补表格 grdEvolutionMarks 的列一一对应 */
export interface EvolutionMarkRow {
  readonly elementType: string;
  readonly elementKey: string;
  readonly elementName: string;
  readonly deprecated: string;
  readonly supersededBy: string;
  readonly aliases: string;
  readonly changeSummary: string;
  readonly effectiveRelease: string;
}

export interface EvolutionSupplementState {
  readonly modelCode?: string;
  readonly elementType?: ElementType;
  readonly elementKey?: string;
  readonly releaseCode?: string;
  readonly fromReleaseCode?: string;
  readonly toReleaseCode?: string;
  readonly evolutionValues: Readonly<Record<string, string>>;
  readonly marks: readonly EvolutionMarkRow[];
  readonly artifact?: OntologyRuntimeArtifactView;
  readonly exportView?: RuntimeArtifactExportView;
  readonly diff?: OntologyReleaseDiffView;
  readonly impact?: OntologyImpactView;
  readonly message?: string;
}

const ARTIFACT_KIND_LABELS: Readonly<Record<string, string>> = {
  objectTypes: '对象类型',
  propertyTypes: '属性类型',
  linkTypes: '链接类型',
  interfaces: '接口',
  actionTypes: '操作类型',
  functions: '函数',
  rules: '规则',
  actionSpecs: '操作规格',
  toolSpecs: '工具规格',
  permissionMappings: '权限映射',
};

function markRowOf(view: SaveEvolutionView): EvolutionMarkRow {
  const evolution = view.evolution;
  return {
    elementType: view.elementType,
    elementKey: view.elementKey,
    elementName: view.element.elementName,
    deprecated: evolution?.deprecated === true ? '是' : '否',
    supersededBy: evolution?.supersededBy ?? '',
    aliases: (evolution?.aliases ?? []).join('、'),
    changeSummary: evolution?.changeSummary ?? '',
    effectiveRelease: evolution?.effectiveRelease ?? '',
  };
}

function evolutionInputOf(values: Readonly<Record<string, unknown>>): OntologyEvolutionInput {
  const aliases = (optionalText(values, 'aliases') ?? '')
    .split(/[;；]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const supersededBy = optionalText(values, 'supersededBy');
  const changeSummary = optionalText(values, 'changeSummary');
  const effectiveRelease = optionalText(values, 'effectiveRelease');
  const deprecated = values['deprecated'] === true || values['deprecated'] === 'true';
  return {
    ...(deprecated ? { deprecated: true } : {}),
    ...(supersededBy === undefined ? {} : { supersededBy }),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(changeSummary === undefined ? {} : { changeSummary }),
    ...(effectiveRelease === undefined ? {} : { effectiveRelease }),
  };
}

function elementTypeOf(value: string): ElementType {
  if (!ELEMENT_TYPES.includes(value as ElementType)) {
    throw uiPrecondition('元素类型取值不在模型枚举范围内', { field: 'elementType' });
  }
  return value as ElementType;
}

/**
 * SUPP-D1-EVO 增补区控制器：只依赖演化网关契约，宿主四屏控制器与 21 个行动点不受影响。
 * 业务失败一律透传 Host 的中文 DomainError.message；界面自身前置（未选模型/版本/元素）由本层提示。
 */
export function createEvolutionSupplementController(gateway: OntologyEvolutionClientGateway) {
  let state: EvolutionSupplementState = { evolutionValues: {}, marks: [] };

  function requireModelCode(form: Readonly<Record<string, unknown>>): string {
    const fromForm = optionalText(form, 'modelCode');
    const modelCode = fromForm ?? state.modelCode;
    if (modelCode === undefined) {
      throw uiPrecondition('请先选择本体模型', { field: 'modelCode' });
    }
    return modelCode;
  }

  function releasePair(
    form: Readonly<Record<string, unknown>>,
  ): { fromReleaseCode: string; toReleaseCode: string } {
    const values: Record<string, unknown> = {
      fromReleaseCode: state.fromReleaseCode,
      toReleaseCode: state.toReleaseCode,
      ...form,
    };
    return {
      fromReleaseCode: requireText(values, 'fromReleaseCode', '请选择起始发布版本'),
      toReleaseCode: requireText(values, 'toReleaseCode', '请选择目标发布版本'),
    };
  }

  function artifactRows(view: OntologyRuntimeArtifactView): readonly Record<string, unknown>[] {
    return Object.keys(view.elementCounts).map((kind) => ({
      elementKind: ARTIFACT_KIND_LABELS[kind] ?? kind,
      elementCount: view.elementCounts[kind] ?? 0,
      deprecatedKeys: view.deprecatedElementKeys
        .filter((key) => key.startsWith(`${ARTIFACT_KIND_LABELS[kind] ?? kind}::`))
        .join('、'),
    }));
  }

  function upsertMark(row: EvolutionMarkRow): readonly EvolutionMarkRow[] {
    const rest = state.marks.filter(
      (item) => !(item.elementType === row.elementType && item.elementKey === row.elementKey),
    );
    return [...rest, row].sort((left, right) => {
      const byType = left.elementType.localeCompare(right.elementType);
      return byType !== 0 ? byType : left.elementKey.localeCompare(right.elementKey);
    });
  }

  /** 增补区渲染状态：按 supplementId 提供字段值、行集与中文提示 */
  function renderStateOf(supplementId: string): ScreenRenderState {
    const permissions = gateway.actor.permissions;
    const message = state.message;
    const common = { permissions, ...(message === undefined ? {} : { message }) };
    switch (supplementId) {
      case 'supOntoEvolution':
        return {
          ...common,
          values: {
            elementKey: state.elementKey ?? '',
            ...state.evolutionValues,
          },
          rows: state.marks.map((row) => ({ ...row })),
        };
      case 'supOntoArtifact': {
        const artifact = state.artifact;
        return {
          ...common,
          values:
            artifact === undefined
              ? {}
              : {
                  artifactDigest: artifact.artifact.artifactDigest,
                  schemaVersion: artifact.artifact.schemaVersion,
                  releaseVersionNo: artifact.artifact.lineage.releaseVersionNo,
                  compiledFrom: artifact.artifact.lineage.compiledFrom,
                },
          rows: artifact === undefined ? [] : artifactRows(artifact),
        };
      }
      case 'supOntoArtifactExport': {
        const view = state.exportView;
        return {
          ...common,
          values:
            view === undefined
              ? {}
              : { fileName: view.fileName, mimeType: view.mimeType, content: view.content },
        };
      }
      case 'supOntoReleaseDiff':
        return {
          ...common,
          values: {
            fromReleaseCode: state.fromReleaseCode ?? '',
            toReleaseCode: state.toReleaseCode ?? '',
            diffSummary: state.diff?.summary ?? '',
          },
          rows: (state.diff?.changes ?? []).map((change) => ({
            ...change,
            changedFields: change.changedFields.join('、'),
          })),
        };
      case 'supOntoImpact': {
        const impact = state.impact;
        return {
          ...common,
          values: {
            fromReleaseCode: state.fromReleaseCode ?? '',
            toReleaseCode: state.toReleaseCode ?? '',
            impactSummary: impact?.summary ?? '',
            unavailableReasons: (impact?.unavailableReasons ?? []).join('；'),
          },
          gridRows: {
            grdImpactKnowledge: (impact?.knowledgeBases ?? []).map((item) => ({
              ...item,
              ontologyEnabled: item.ontologyEnabled ? '启用' : '停用',
            })),
            grdImpactInstances: (impact?.instanceUsage ?? []).map((item) => ({ ...item })),
            grdImpactApps: (impact?.agentApps ?? []).map((item) => ({ ...item })),
            grdImpactSuggestions: (impact?.suggestions ?? []).map((item) => ({ ...item })),
          },
        };
      }
      default:
        throw uiPrecondition('增补区不存在于本体建模域', { supplementId });
    }
  }

  return {
    supplements: ONTOLOGY_EVOLUTION_SUPPLEMENTS,
    state: (): EvolutionSupplementState => state,
    selectModel(modelCode: string): void {
      state = { ...state, modelCode };
    },
    selectElement(elementType: ElementType, elementKey: string): void {
      state = { ...state, elementType, elementKey };
    },
    selectRelease(releaseCode: string | undefined): void {
      state = { ...state, ...(releaseCode === undefined ? {} : { releaseCode }) };
    },
    selectReleasePair(fromReleaseCode: string, toReleaseCode: string): void {
      state = { ...state, fromReleaseCode, toReleaseCode };
    },
    setEvolutionValue(field: string, value: string): void {
      state = { ...state, evolutionValues: { ...state.evolutionValues, [field]: value } };
    },
    supplementOf(supplementId: string): ClientScreenSupplement {
      const found = ONTOLOGY_EVOLUTION_SUPPLEMENTS.find((item) => item.supplementId === supplementId);
      if (!found) throw uiPrecondition('增补区不存在于本体建模域', { supplementId });
      return found;
    },
    invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): UiActionResult {
      const supplement = ONTOLOGY_EVOLUTION_SUPPLEMENTS.find((item) =>
        item.actions.some((action) => action.actionId === actionId),
      );
      const result = runActionWithPermissions(
        gateway.actor.permissions,
        supplement?.actions ?? [],
        actionId,
        () => {
          switch (actionId) {
            case 'actOntoEvolutionSave': {
              const modelCode = requireModelCode(form);
              const values: Record<string, unknown> = { ...state.evolutionValues, ...form };
              const requestedType = optionalText(values, 'elementType') ?? state.elementType;
              if (requestedType === undefined) {
                throw uiPrecondition('请选择要维护演化标记的元素', { field: 'elementKey' });
              }
              const elementType = elementTypeOf(requestedType);
              const elementKey =
                optionalText(values, 'elementKey') ??
                (state.elementType === elementType ? state.elementKey : undefined);
              if (elementKey === undefined) {
                throw uiPrecondition('请选择要维护演化标记的元素', { field: 'elementKey' });
              }
              const evolution = evolutionInputOf(values);
              const saved = gateway.saveEvolution({ modelCode, elementType, elementKey, evolution });
              state = {
                ...state,
                modelCode,
                elementType,
                elementKey,
                marks: upsertMark(markRowOf(saved)),
                evolutionValues: {},
              };
              return {
                message:
                  saved.evolution === undefined
                    ? `已清除元素演化标记：${elementType}::${elementKey}`
                    : `已保存元素演化标记：${elementType}::${elementKey}`,
                data: saved,
              };
            }
            case 'actOntoArtifactView': {
              const modelCode = requireModelCode(form);
              const releaseCode = optionalText(form, 'releaseCode') ?? state.releaseCode;
              const view = gateway.getRuntimeArtifact({
                modelCode,
                ...(releaseCode === undefined ? {} : { releaseCode }),
              });
              state = { ...state, modelCode, artifact: view };
              return {
                message: `已编译运行时制品：版本 ${view.artifact.lineage.releaseVersionNo}，内容摘要 ${view.artifact.artifactDigest}`,
                data: view,
              };
            }
            case 'actOntoArtifactExport': {
              const modelCode = requireModelCode(form);
              const releaseCode = optionalText(form, 'releaseCode') ?? state.releaseCode;
              const view = gateway.exportRuntimeArtifact({
                modelCode,
                ...(releaseCode === undefined ? {} : { releaseCode }),
              });
              state = { ...state, modelCode, exportView: view };
              return {
                message: `已导出运行时制品 ${view.fileName}，内容摘要 ${view.artifactDigest}`,
                data: view,
              };
            }
            case 'actOntoReleaseDiff': {
              const modelCode = requireModelCode(form);
              const diff = gateway.diffReleases({ modelCode, ...releasePair(form) });
              state = {
                ...state,
                modelCode,
                fromReleaseCode: diff.fromReleaseCode,
                toReleaseCode: diff.toReleaseCode,
                diff,
              };
              return { message: diff.summary, data: diff };
            }
            case 'actOntoImpactAnalyze': {
              const modelCode = requireModelCode(form);
              const impact = gateway.analyzeImpact({ modelCode, ...releasePair(form) });
              state = {
                ...state,
                modelCode,
                fromReleaseCode: impact.fromReleaseCode,
                toReleaseCode: impact.toReleaseCode,
                impact,
              };
              return { message: impact.summary, data: impact };
            }
            default:
              throw uiPrecondition('操作点未在增补区实现', { actionId });
          }
        },
      );
      state = { ...state, message: result.message };
      return result;
    },
    renderStateOf,
    renderStates(): Readonly<Record<string, ScreenRenderState>> {
      const states: Record<string, ScreenRenderState> = {};
      for (const supplement of ONTOLOGY_EVOLUTION_SUPPLEMENTS) {
        states[supplement.supplementId] = renderStateOf(supplement.supplementId);
      }
      return states;
    },
    actionIdOfElement(supplementId: string, elementId: string): string | undefined {
      return supplementActionIdOfElement(supplementId, elementId);
    },
  };
}

export type EvolutionSupplementController = ReturnType<typeof createEvolutionSupplementController>;
