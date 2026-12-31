import type { ExtractionSchemaSnapshot } from '@ontology-harness/contracts';

/** 抽取出的对象候选（尚未落库，由 B-09 按 INV-18 合并） */
export interface ExtractionObjectCandidate {
  readonly objectTypeKey: string;
  readonly canonicalName: string;
  readonly attributeValues: Readonly<Record<string, string>>;
  readonly chunkCode: string;
}

/** 抽取出的链接候选（端点以「对象类型标识 + 规范名称」表达，由 B-10 解析为实例编码） */
export interface ExtractionLinkCandidate {
  readonly linkTypeKey: string;
  readonly sourceObjectKey: string;
  readonly sourceCanonicalName: string;
  readonly targetObjectKey: string;
  readonly targetCanonicalName: string;
  readonly chunkCode: string;
}

export interface ExtractionChunkInput {
  readonly chunkCode: string;
  readonly chunkSeq: number;
  readonly chunkContent: string;
}

export interface ExtractionRequest {
  readonly kbCode: string;
  readonly docCode: string;
  readonly schema: ExtractionSchemaSnapshot;
  readonly chunks: readonly ExtractionChunkInput[];
}

export interface ExtractionOutcome {
  readonly objects: readonly ExtractionObjectCandidate[];
  readonly links: readonly ExtractionLinkCandidate[];
  /** 未在可用 Schema 中定义/启用而被跳过的候选数（不抛错，只计数） */
  readonly skippedObjectCount: number;
  readonly skippedLinkCount: number;
  readonly skippedReasons: readonly string[];
}

/**
 * 本体抽取 provider（B-09 步骤 1）：按可用发布版本的编译 Schema 从分块正文抽取 ABox 候选。
 * 可替换为真实 LLM 抽取服务；本仓库默认实现为确定性标注行解析，零外部依赖。
 */
export interface ExtractionProvider {
  readonly name: string;
  /**
   * 抽取口径说明（写入实例溯源 sourceCaliber）。未声明时留空并按溯源缺失显式标记，
   * 不由调用方猜测口径（工单 L26「不得伪造」）。
   */
  readonly caliber?: string;
  /**
   * provider 级置信度（写入实例溯源 confidence）。确定性规则适配器为 1；
   * 真实 LLM provider 若只能给出逐候选置信度，本切片不支持，留空并标记缺失。
   */
  readonly confidence?: number;
  available(): boolean;
  unavailableReason(): string;
  extract(request: ExtractionRequest): ExtractionOutcome;
}
