import { ERROR_CODES, type DocStatus } from '@ontology-harness/contracts';
import { normalizeCanonicalName } from '../models/ontology-object-instance.js';
import type { RuleViolation } from './types.js';

/** INV-07 已索引文档数不得大于文档数量 */
export function checkInv07(indexedDocumentCount: number, documentCount: number): RuleViolation[] {
  if (indexedDocumentCount <= documentCount) return [];
  return [
    {
      code: ERROR_CODES.INV_07,
      message: '已索引文档数不得大于文档数量',
      details: { ruleRef: 'INV-07', indexedDocumentCount, documentCount },
    },
  ];
}

/** INV-08 解析失败时失败原因必填 */
export function checkInv08(docStatus: DocStatus, parseFailureReason?: string): RuleViolation[] {
  if (docStatus !== '解析失败' || (parseFailureReason ?? '').trim().length > 0) return [];
  return [
    {
      code: ERROR_CODES.INV_08,
      message: '文档状态为解析失败时解析失败原因必填',
      details: { ruleRef: 'INV-08', attribute: 'parseFailureReason', docStatus },
    },
  ];
}

/** INV-09 同一文档内分块序号不可重复 */
export function checkInv09(
  chunks: readonly { docCode: string; chunkSeq: number }[],
): RuleViolation[] {
  const seen = new Set<string>();
  const violations: RuleViolation[] = [];
  for (const chunk of chunks) {
    const key = `${chunk.docCode}#${chunk.chunkSeq}`;
    if (seen.has(key)) {
      violations.push({
        code: ERROR_CODES.INV_09,
        message: '同一文档内分块序号不可重复',
        details: { ruleRef: 'INV-09', docCode: chunk.docCode, chunkSeq: chunk.chunkSeq },
      });
      continue;
    }
    seen.add(key);
  }
  return violations;
}

/** INV-10 分块所属知识库必须等于所属文档的所属知识库 */
export function checkInv10(chunkKbCode: string, documentKbCode: string): RuleViolation[] {
  if (chunkKbCode === documentKbCode) return [];
  return [
    {
      code: ERROR_CODES.INV_10,
      message: '分块所属知识库必须等于所属文档的所属知识库',
      details: { ruleRef: 'INV-10', chunkKbCode, documentKbCode },
    },
  ];
}

/** INV-20 同一知识库下数据源名称不可重复（excludeCode 用于维护自身时排除） */
export function checkInv20(
  dataSources: readonly { dataSourceCode: string; kbCode: string; dataSourceName: string }[],
  kbCode: string,
  dataSourceName: string,
  excludeCode?: string,
): RuleViolation[] {
  const duplicated = dataSources.some(
    (item) =>
      item.kbCode === kbCode &&
      item.dataSourceName === dataSourceName &&
      item.dataSourceCode !== excludeCode,
  );
  if (!duplicated) return [];
  return [
    {
      code: ERROR_CODES.INV_20,
      message: '同一知识库下数据源名称不可重复',
      details: { ruleRef: 'INV-20', kbCode, dataSourceName },
    },
  ];
}

/**
 * INV-18 对象实例唯一（yaml/m1 L649~L652）：UNIQUE(kbCode, objectTypeKey, canonicalName)。
 * 规范名称按归一化口径比较；excludeCode 用于 B-09 合并自身时排除。
 */
export function checkInv18(
  objects: readonly {
    objectInstanceCode: string;
    kbCode: string;
    objectTypeKey: string;
    canonicalName: string;
  }[],
  kbCode: string,
  objectTypeKey: string,
  canonicalName: string,
  excludeCode?: string,
): RuleViolation[] {
  const normalized = normalizeCanonicalName(canonicalName);
  const duplicated = objects.some(
    (item) =>
      item.kbCode === kbCode &&
      item.objectTypeKey === objectTypeKey &&
      normalizeCanonicalName(item.canonicalName) === normalized &&
      item.objectInstanceCode !== excludeCode,
  );
  if (!duplicated) return [];
  return [
    {
      code: ERROR_CODES.INV_18,
      message: '同一知识库下对象类型标识+规范名称不可重复',
      details: { ruleRef: 'INV-18', kbCode, objectTypeKey, canonicalName },
    },
  ];
}

/**
 * INV-19 链接实例归属一致（yaml/m1 L704~L707）：
 * srcObjectInstance.kbCode == kbCode AND tgtObjectInstance.kbCode == kbCode，且两端端点必须存在。
 * 每个不合规端点输出一条违反项，message 为 yaml 逐字文案。
 */
export function checkInv19(
  link: {
    linkInstanceCode: string;
    kbCode: string;
    srcObjectInstanceCode: string;
    tgtObjectInstanceCode: string;
  },
  endpoints: readonly { objectInstanceCode: string; kbCode: string }[],
): RuleViolation[] {
  const violations: RuleViolation[] = [];
  const sides = [
    { endpoint: 'src', objectInstanceCode: link.srcObjectInstanceCode },
    { endpoint: 'tgt', objectInstanceCode: link.tgtObjectInstanceCode },
  ] as const;
  for (const side of sides) {
    const found = endpoints.find((item) => item.objectInstanceCode === side.objectInstanceCode);
    const reason = found === undefined ? '端点不存在' : found.kbCode === link.kbCode ? undefined : '端点所属知识库不一致';
    if (reason === undefined) continue;
    violations.push({
      code: ERROR_CODES.INV_19,
      message: '所属知识库与源/目标对象实例一致且端点存在',
      details: {
        ruleRef: 'INV-19',
        linkInstanceCode: link.linkInstanceCode,
        endpoint: side.endpoint,
        objectInstanceCode: side.objectInstanceCode,
        kbCode: link.kbCode,
        endpointKbCode: found?.kbCode,
        reason,
      },
    });
  }
  return violations;
}
