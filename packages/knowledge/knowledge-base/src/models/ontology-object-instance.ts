import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type ObjectStatus,
} from '@ontology-harness/contracts';

/**
 * 聚合根 本体对象实例（yaml/m1 L595~L652，AGG-ONTOLOGY-OBJECT-INSTANCE，ABox Object）。
 * 字段与 INV-18 逐字取自 yaml；attributeValues 为「k=v;k=v」文本（yaml type String）。
 */
export interface OntologyObjectInstanceRecord extends BaseRecord {
  objectInstanceCode: string;
  kbCode: string;
  modelCode: string;
  objectTypeKey: string;
  canonicalName: string;
  attributeValues?: string;
  sourceDocCode?: string;
  sourceChunkCode?: string;
  objectStatus: ObjectStatus;
}

/**
 * 对象实例生命周期（yaml/m1 lifecycle 只有「有效/失效」两态）。
 * 有效→失效 来自 B-11；失效→有效 来自 B-09 重抽取合并（需求 §2.2.7 B-09「新增/更新为有效」）。
 * 两态间的迁移均由行为驱动，不提供手工迁移入口。
 */
export const OBJECT_TRANSITIONS: Readonly<Record<ObjectStatus, readonly ObjectStatus[]>> = {
  有效: ['失效'],
  失效: ['有效'],
};

export function assertObjectTransition(
  from: ObjectStatus,
  to: ObjectStatus,
  behaviorRef: string,
): void {
  if (from === to || OBJECT_TRANSITIONS[from].includes(to)) return;
  throw new DomainError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `本体对象实例不允许从「${from}」迁移到「${to}」`,
    { behaviorRef, from, to },
  );
}

/**
 * 规范名称归一化：去首尾空白 → 全角转半角 → 小写。
 * INV-18 按（知识库、对象类型标识、规范名称）合并，归一化后大小写/全半角变体命中同一实例。
 */
export function normalizeCanonicalName(raw: string): string {
  return raw
    .trim()
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .toLowerCase();
}

/** INV-18 合并键：UNIQUE(kbCode, objectTypeKey, canonicalName) */
export function objectMergeKey(
  kbCode: string,
  objectTypeKey: string,
  canonicalName: string,
): string {
  return `${kbCode}#${objectTypeKey}#${normalizeCanonicalName(canonicalName)}`;
}

/** 属性值文本序列化：按键升序拼「k=v;k=v」，保证同一对象重复抽取结果稳定可比 */
export function serializeAttributeValues(values: Readonly<Record<string, string>>): string {
  return Object.keys(values)
    .sort()
    .map((key) => `${key}=${values[key]}`)
    .join(';');
}

/** 属性值文本反序列化：非法片段跳过，不抛错（抽取结果可能含残缺标注） */
export function parseAttributeValues(text: string | undefined): Record<string, string> {
  const values: Record<string, string> = {};
  if (text === undefined || text.trim().length === 0) return values;
  for (const segment of text.split(';')) {
    const separator = segment.indexOf('=');
    if (separator <= 0) continue;
    const key = segment.slice(0, separator).trim();
    if (key.length === 0) continue;
    values[key] = segment.slice(separator + 1).trim();
  }
  return values;
}