import type { BaseRecord, LinkStatus } from '@ontology-harness/contracts';

/**
 * 聚合根 本体链接实例（yaml/m1 L653~L707，AGG-ONTOLOGY-LINK-INSTANCE，ABox Link）。
 * 字段与 INV-19 逐字取自 yaml；端点引用对象实例编码（ASSOC-LINK-SRC-OBJ / ASSOC-LINK-TGT-OBJ）。
 */
export interface OntologyLinkInstanceRecord extends BaseRecord {
  linkInstanceCode: string;
  kbCode: string;
  linkTypeKey: string;
  srcObjectInstanceCode: string;
  tgtObjectInstanceCode: string;
  sourceDocCode?: string;
  sourceChunkCode?: string;
  linkStatus: LinkStatus;
}

/**
 * B-10 匹配键：同一知识库下按（链接类型标识、源对象实例、目标对象实例）去重，
 * 重复抽取更新既有链接而非新增（需求 §2.2.7 B-10 后置「新增/更新为有效」）。
 */
export function linkMergeKey(
  kbCode: string,
  linkTypeKey: string,
  srcObjectInstanceCode: string,
  tgtObjectInstanceCode: string,
): string {
  return `${kbCode}#${linkTypeKey}#${srcObjectInstanceCode}#${tgtObjectInstanceCode}`;
}