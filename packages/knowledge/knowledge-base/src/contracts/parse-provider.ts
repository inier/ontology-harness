import type { DocType } from '@ontology-harness/contracts';

/** 多模态片段类别（需求 §2.2.7 B-07：PDF/表格/扫描件/图片/音视频） */
export const PARSE_MODALITIES = ['文本', '表格', '扫描件', '图片', '音频', '视频'] as const;
export type ParseModality = (typeof PARSE_MODALITIES)[number];

export interface ParsedSegment {
  readonly modality: ParseModality;
  readonly text: string;
}

export interface ParseRequest {
  readonly docCode: string;
  readonly docName: string;
  readonly docType: DocType;
  readonly fileSource: string;
  readonly content?: string;
}

export interface ParseOutcome {
  readonly segments: readonly ParsedSegment[];
  /** 合并后的可切分正文 */
  readonly text: string;
}

/** 解析 provider：可替换为真实多模态解析服务（jonex 链路解析层） */
export interface ParseProvider {
  readonly name: string;
  supports(docType: DocType): boolean;
  parse(request: ParseRequest): ParseOutcome;
}
