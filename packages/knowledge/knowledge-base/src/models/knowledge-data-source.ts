import type { AccessType, BaseRecord, EnabledStatus } from '@ontology-harness/contracts';

/** 子实体 知识数据源（yaml/m1 KnowledgeDataSource，OBJ-20） */
export interface KnowledgeDataSourceRecord extends BaseRecord {
  dataSourceCode: string;
  kbCode: string;
  dataSourceName: string;
  accessType: AccessType;
  /** 密文：凭据加密保存，出口一律脱敏（M1 accessConfig 约束） */
  accessConfigCipher: string;
  enabledStatus: EnabledStatus;
  lastSyncTime?: string;
  remark?: string;
}

/** FUNC-34 / B-13 支持的出站接入类型（yaml 前置：接入类型∈{API 拉取,对象存储}） */
export const SYNCABLE_ACCESS_TYPES: readonly AccessType[] = ['API 拉取', '对象存储'];
