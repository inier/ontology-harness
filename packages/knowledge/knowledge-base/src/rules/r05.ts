import { ERROR_CODES } from '@ontology-harness/contracts';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { RuleViolation } from './types.js';

export interface R05Result {
  /** true 表示 R-05 通过，LJ-09 条件联动成立（B-07 解析成功 → B-09 本体抽取） */
  passed: boolean;
  violations: RuleViolation[];
}

/**
 * 跳过原因 = 规则提示 + 具体失败项。任务台账只存字符串，不带失败项就无法对账定位是哪一项准入不成立。
 */
export function r05SkipReason(result: R05Result): string {
  const base = result.violations.map((violation) => violation.message).join('；');
  const failedItems = result.violations.flatMap((violation) => {
    const items = violation.details.failedItems;
    return Array.isArray(items) ? items.map((item) => String(item)) : [];
  });
  return failedItems.length > 0 ? `${base}；失败项：${failedItems.join('、')}` : base;
}

/**
 * R-05 知识库本体抽取条件校验（yaml/m3 L106~L127，VALIDATION，outputType Boolean，reusedBy B-07）：
 *   knowledgeBase.ontologyEnabled == '启用'
 *     and exists r in ontologyRelease where r.modelCode == knowledgeBase.ontologyModelCode
 *       and r.releaseStatus == '可用'
 *     and knowledgeDocument.docStatus == '已索引'
 * `hasAvailableRelease` 由调用方经 OntologyExtractionSchemaPort 解析关联模型的可用发布版本得出，
 * 规则本身保持纯函数。不通过时 B-09 降级跳过并记录原因，不阻塞解析/索引/启用（需求 §2.2.7 B-09 步骤 4）。
 * yaml 未给 R 规则配置 violationMessage，提示按 m3 description 与需求 2.3.3 表述生成。
 */
export function evaluateR05(
  kb: Pick<KnowledgeBaseRecord, 'kbCode' | 'ontologyEnabled' | 'ontologyModelCode'>,
  doc: Pick<KnowledgeDocumentRecord, 'docCode' | 'docStatus'>,
  hasAvailableRelease: boolean,
): R05Result {
  const enabledOk = kb.ontologyEnabled === '启用';
  const releaseOk = hasAvailableRelease;
  const docOk = doc.docStatus === '已索引';
  if (enabledOk && releaseOk && docOk) return { passed: true, violations: [] };

  const failedItems: string[] = [];
  if (!enabledOk) failedItems.push(`本体启用状态=${kb.ontologyEnabled}（要求启用）`);
  if (!releaseOk) {
    failedItems.push(`关联本体模型无可用发布版本（modelCode=${kb.ontologyModelCode ?? '未关联'}）`);
  }
  if (!docOk) failedItems.push(`文档状态=${doc.docStatus}（要求已索引）`);

  return {
    passed: false,
    violations: [
      {
        code: ERROR_CODES.R05,
        message:
          '知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引',
        details: {
          ruleRef: 'R-05',
          behaviorRef: 'B-09',
          kbCode: kb.kbCode,
          docCode: doc.docCode,
          ontologyEnabled: kb.ontologyEnabled,
          ontologyModelCode: kb.ontologyModelCode,
          docStatus: doc.docStatus,
          hasAvailableRelease,
          failedItems,
        },
      },
    ],
  };
}
