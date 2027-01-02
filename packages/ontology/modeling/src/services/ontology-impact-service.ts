import {
  ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON,
  ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON,
  EmptyAgentAppOntologyBindingQueryPort,
  EmptyKnowledgeOntologyImpactQueryPort,
  type AgentAppOntologyBindingQueryPort,
  type KnowledgeOntologyImpactQueryPort,
  type OntologyImpactSuggestion,
  type OntologyImpactView,
} from '@ontology-harness/contracts';
import type { ImpactAnalyzeInput } from '../dtos/index.js';
import type { OntologyDiffService } from './ontology-diff-service.js';

/**
 * SUPP-D1-EVO-03 变更影响分析。
 *
 * 类型层变更来自两个发布版本的冻结快照差异；实例层与绑定层通过跨域只读端口取数，
 * Host 包之间不产生直接依赖（C-03）。端口未装配时对应段为空并显式标注原因，不伪造计数。
 * 建议只给口径与理由，不自动执行迁移或重新发布（工单非目标：不做自动大规模数据迁移）。
 */
export class OntologyImpactService {
  private readonly knowledgePort: KnowledgeOntologyImpactQueryPort;
  private readonly agentAppPort: AgentAppOntologyBindingQueryPort;

  constructor(
    private readonly diffService: OntologyDiffService,
    knowledgePort?: KnowledgeOntologyImpactQueryPort,
    agentAppPort?: AgentAppOntologyBindingQueryPort,
  ) {
    this.knowledgePort = knowledgePort ?? new EmptyKnowledgeOntologyImpactQueryPort();
    this.agentAppPort = agentAppPort ?? new EmptyAgentAppOntologyBindingQueryPort();
  }

  analyzeImpact(input: ImpactAnalyzeInput): OntologyImpactView {
    const diff = this.diffService.diffReleases(input);
    const knowledgeBases = this.knowledgePort.listKnowledgeBasesByModel(diff.modelCode);
    const instanceUsage = this.knowledgePort.listInstanceReleaseUsage(diff.modelCode);
    const agentApps = this.agentAppPort.listOntologyBindings(diff.modelCode);

    const unavailableReasons: string[] = [];
    if (!this.knowledgePort.available) unavailableReasons.push(ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON);
    if (!this.agentAppPort.available) unavailableReasons.push(ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON);

    const suggestions: OntologyImpactSuggestion[] = [];
    const versionRange = `${diff.fromReleaseVersionNo} → ${diff.toReleaseVersionNo}`;

    if (diff.changes.length > 0) {
      for (const kb of knowledgeBases) {
        if (!kb.ontologyEnabled) continue;
        suggestions.push({
          kind: '重建知识库抽取',
          targetRef: kb.kbCode,
          reason: `本体版本 ${versionRange} 存在 ${diff.changes.length} 项类型层变更，知识库「${kb.kbName}」已启用本体，建议按目标版本重新抽取`,
        });
      }
      for (const usage of instanceUsage) {
        if (usage.ontologyReleaseId === diff.toReleaseCode) continue;
        const total = usage.objectInstanceCount + usage.linkInstanceCount;
        if (total === 0) continue;
        suggestions.push({
          kind: '重建知识库抽取',
          targetRef: usage.ontologyReleaseId,
          reason: `仍有 ${usage.objectInstanceCount} 个对象实例与 ${usage.linkInstanceCount} 个链接实例绑定「${usage.ontologyReleaseId}」，类型层已冻结，建议按目标版本重建抽取`,
        });
      }
      for (const binding of agentApps) {
        if (binding.bindingStatus !== '有效') continue;
        suggestions.push({
          kind: '重新发布Agent应用',
          targetRef: binding.appCode,
          reason: `应用「${binding.appCode}」的本体绑定目标为「${binding.bindingTargetKey}」，版本 ${versionRange} 变更后能力快照需重新发布（当前健康度：${binding.refHealthStatus}）`,
        });
      }
    }

    if (suggestions.length === 0) {
      suggestions.push({
        kind: '无需处理',
        targetRef: diff.modelCode,
        reason:
          diff.changes.length === 0
            ? '两个发布版本之间无类型层变更，实例层与应用绑定无需处理'
            : '存在类型层变更，但未识别到已启用本体的知识库、旧版本实例或有效应用绑定',
      });
    }

    const staleInstanceCount = instanceUsage
      .filter((usage) => usage.ontologyReleaseId !== diff.toReleaseCode)
      .reduce((total, usage) => total + usage.objectInstanceCount + usage.linkInstanceCount, 0);

    return {
      modelCode: diff.modelCode,
      fromReleaseCode: diff.fromReleaseCode,
      toReleaseCode: diff.toReleaseCode,
      changes: diff.changes,
      knowledgeBases,
      instanceUsage,
      agentApps,
      knowledgeSectionAvailable: this.knowledgePort.available,
      agentAppSectionAvailable: this.agentAppPort.available,
      unavailableReasons,
      suggestions,
      summary: `版本 ${versionRange}：${diff.summary}；受影响知识库 ${knowledgeBases.length} 个、非目标版本实例 ${staleInstanceCount} 个、应用绑定 ${agentApps.length} 条；建议 ${suggestions.length} 条`,
    };
  }
}
