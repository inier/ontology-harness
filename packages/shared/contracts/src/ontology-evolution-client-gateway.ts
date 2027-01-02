import type { ElementType } from './enums.js';
import type { ClientActorView, OntologyElementView } from './client-gateway.js';
import type {
  OntologyEvolutionInput,
  OntologyEvolutionMetadata,
  OntologyImpactView,
  OntologyReleaseDiffView,
  OntologyRuntimeArtifactView,
} from './ontology-evolution.js';

/**
 * SUPP-D1-EVO-04 Client → Host 演化治理网关契约。
 *
 * 与既有 OntologyClientGateway 分开声明：既有 15 个方法签名与四屏控制器不动，
 * 增补能力由同一 Host 网关类额外实现本接口，Client 增补控制器只依赖本契约。
 */

export interface SaveEvolutionCommand {
  readonly modelCode: string;
  readonly elementType: ElementType;
  readonly elementKey: string;
  /** 省略表示保留既有标记；空对象表示清除该元素的全部演化标记 */
  readonly evolution?: OntologyEvolutionInput;
}

export interface SaveEvolutionView {
  readonly modelCode: string;
  readonly elementType: ElementType;
  readonly elementKey: string;
  readonly evolution?: OntologyEvolutionMetadata;
  readonly element: OntologyElementView;
}

export interface RuntimeArtifactQueryCommand {
  readonly modelCode: string;
  /** 省略时取该模型最新「可用」发布版本 */
  readonly releaseCode?: string;
}

export interface RuntimeArtifactExportView {
  readonly modelCode: string;
  readonly releaseCode: string;
  readonly releaseVersionNo: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly artifactDigest: string;
  /** 规范化 JSON 文本：同一冻结快照重复导出字节一致 */
  readonly content: string;
}

export interface ReleaseDiffCommand {
  readonly modelCode: string;
  readonly fromReleaseCode: string;
  readonly toReleaseCode: string;
}

export type ImpactAnalyzeCommand = ReleaseDiffCommand;

export interface OntologyEvolutionClientGateway {
  readonly actor: ClientActorView;
  saveEvolution(input: SaveEvolutionCommand): SaveEvolutionView;
  getRuntimeArtifact(input: RuntimeArtifactQueryCommand): OntologyRuntimeArtifactView;
  exportRuntimeArtifact(input: RuntimeArtifactQueryCommand): RuntimeArtifactExportView;
  diffReleases(input: ReleaseDiffCommand): OntologyReleaseDiffView;
  analyzeImpact(input: ImpactAnalyzeCommand): OntologyImpactView;
}
