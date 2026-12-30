import type { AccessType, DocType } from '@ontology-harness/contracts';

export interface RemoteDocument {
  readonly docName: string;
  readonly docType: DocType;
  readonly fileSource: string;
  readonly fileSizeKb: number;
  readonly content?: string;
  readonly contentSummary?: string;
}

export interface PullRequest {
  readonly dataSourceCode: string;
  readonly accessType: AccessType;
  /** 已解密的接入配置明文，仅在 provider 调用期间存在 */
  readonly accessConfig: string;
  readonly lastSyncTime?: string;
}

/** 出站拉取 provider：API 拉取 / 对象存储（落平台存储后复用文档入库 B-13） */
export interface DataSourceProvider {
  readonly name: string;
  supports(accessType: AccessType): boolean;
  pull(request: PullRequest): readonly RemoteDocument[];
}
