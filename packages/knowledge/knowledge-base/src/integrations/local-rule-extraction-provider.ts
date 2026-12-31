import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  type ExtractionSchemaSnapshot,
} from '@ontology-harness/contracts';
import type {
  ExtractionLinkCandidate,
  ExtractionObjectCandidate,
  ExtractionOutcome,
  ExtractionProvider,
  ExtractionRequest,
} from '../contracts/extraction-provider.js';
import { normalizeCanonicalName, parseAttributeValues } from '../models/ontology-object-instance.js';

export const OBJECT_ANNOTATION_PREFIX = '[对象]';
export const LINK_ANNOTATION_PREFIX = '[链接]';
export const ANNOTATION_FIELD_SEPARATOR = '|';
export const ANNOTATION_ENDPOINT_SEPARATOR = '->';
export const ANNOTATION_ENDPOINT_TYPE_SEPARATOR = ':';
export const LOCAL_RULE_EXTRACTION_UNAVAILABLE_REASON = '本体抽取服务当前不可用';

/**
 * 本地确定性本体抽取 provider（B-09 步骤 1）。
 *
 * 从分块正文的标注行抽取 ABox 候选，零外部依赖、结果可复算：
 * - `[对象] 对象类型标识 | 规范名称 | k=v;k=v`
 * - `[链接] 链接类型标识 | 源对象类型:源规范名称 -> 目标对象类型:目标规范名称`
 *
 * 只接受可用发布版本 Schema 中**已定义且启用**的对象类型/链接类型/属性；
 * 未定义或停用的候选跳过并计数，不抛错（抽取是异步增强，不得阻塞主链路）。
 * 链接端点必须能解析到本次抽取生成的对象候选（B-10 前置「本体对象实例已生成」）。
 * 可替换为真实 LLM 抽取服务，接口不变。
 */
export class LocalRuleExtractionProvider implements ExtractionProvider {
  readonly name = 'local-rule-extraction';
  readonly caliber = ABOX_SOURCE_CALIBER_RULE;
  /** 规则命中即确定，非 LLM 概率（口径裁决 D-02） */
  readonly confidence = ABOX_CONFIDENCE_DETERMINISTIC;

  available(): boolean {
    return true;
  }

  unavailableReason(): string {
    return LOCAL_RULE_EXTRACTION_UNAVAILABLE_REASON;
  }

  extract(request: ExtractionRequest): ExtractionOutcome {
    const skipped = new Map<string, number>();
    const skip = (reason: string): void => {
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
    };
    const objects: ExtractionObjectCandidate[] = [];
    const links: ExtractionLinkCandidate[] = [];
    let skippedObjectCount = 0;
    let skippedLinkCount = 0;

    const lines = request.chunks.flatMap((chunk) =>
      chunk.chunkContent
        .split(/\r?\n/)
        .map((line) => ({ chunkCode: chunk.chunkCode, text: line.trim() }))
        .filter((line) => line.text.length > 0),
    );

    // 先抽对象再抽链接：链接端点需引用本次已生成的对象候选，与标注行出现顺序无关
    for (const line of lines) {
      if (!line.text.startsWith(OBJECT_ANNOTATION_PREFIX)) continue;
      const candidate = this.parseObject(line, request.schema, skip);
      if (candidate === null) {
        skippedObjectCount += 1;
        continue;
      }
      objects.push(candidate);
    }

    const generated = new Set(
      objects.map((item) => `${item.objectTypeKey}#${normalizeCanonicalName(item.canonicalName)}`),
    );
    for (const line of lines) {
      if (!line.text.startsWith(LINK_ANNOTATION_PREFIX)) continue;
      const candidate = this.parseLink(line, request.schema, generated, skip);
      if (candidate === null) {
        skippedLinkCount += 1;
        continue;
      }
      links.push(candidate);
    }

    return {
      objects,
      links,
      skippedObjectCount,
      skippedLinkCount,
      skippedReasons: [...skipped].map(([reason, count]) => `${reason}（${count} 条）`),
    };
  }

  private parseObject(
    line: { chunkCode: string; text: string },
    schema: ExtractionSchemaSnapshot,
    skip: (reason: string) => void,
  ): ExtractionObjectCandidate | null {
    const fields = line.text
      .slice(OBJECT_ANNOTATION_PREFIX.length)
      .split(ANNOTATION_FIELD_SEPARATOR)
      .map((field) => field.trim());
    const objectTypeKey = fields[0] ?? '';
    const canonicalName = normalizeCanonicalName(fields[1] ?? '');
    if (objectTypeKey.length === 0 || canonicalName.length === 0) {
      skip('对象标注缺少对象类型标识或规范名称');
      return null;
    }
    const entityType = schema.entityTypes.find((entity) => entity.objectKey === objectTypeKey);
    if (!entityType) {
      skip(`对象类型「${objectTypeKey}」未在可用发布版本 Schema 中定义`);
      return null;
    }
    if (entityType.enabledStatus !== '启用') {
      skip(`对象类型「${objectTypeKey}」已停用`);
      return null;
    }
    const enabledProperties = new Set(
      entityType.properties
        .filter((property) => property.enabledStatus === '启用')
        .map((property) => property.propertyKey),
    );
    const raw = parseAttributeValues(fields[2]);
    const attributeValues: Record<string, string> = {};
    for (const key of Object.keys(raw)) {
      if (enabledProperties.has(key)) {
        attributeValues[key] = raw[key] as string;
      } else {
        skip(`对象类型「${objectTypeKey}」的属性「${key}」未定义或已停用`);
      }
    }
    return { objectTypeKey, canonicalName, attributeValues, chunkCode: line.chunkCode };
  }

  private parseLink(
    line: { chunkCode: string; text: string },
    schema: ExtractionSchemaSnapshot,
    generated: ReadonlySet<string>,
    skip: (reason: string) => void,
  ): ExtractionLinkCandidate | null {
    const fields = line.text
      .slice(LINK_ANNOTATION_PREFIX.length)
      .split(ANNOTATION_FIELD_SEPARATOR)
      .map((field) => field.trim());
    const linkTypeKey = fields[0] ?? '';
    const relationType = schema.relationTypes.find((relation) => relation.linkKey === linkTypeKey);
    if (!relationType) {
      skip(`链接类型「${linkTypeKey || '空'}」未在可用发布版本 Schema 中定义`);
      return null;
    }
    if (relationType.enabledStatus !== '启用') {
      skip(`链接类型「${linkTypeKey}」已停用`);
      return null;
    }
    const endpoints = (fields[1] ?? '')
      .split(ANNOTATION_ENDPOINT_SEPARATOR)
      .map((endpoint) => endpoint.trim());
    const source = this.parseEndpoint(endpoints[0]);
    const target = this.parseEndpoint(endpoints[1]);
    if (source === null || target === null) {
      skip(`链接类型「${linkTypeKey}」的标注缺少完整源/目标端点`);
      return null;
    }
    if (
      source.objectTypeKey !== relationType.sourceObjectKey ||
      target.objectTypeKey !== relationType.targetObjectKey
    ) {
      skip(`链接类型「${linkTypeKey}」的端点对象类型与定义不一致`);
      return null;
    }
    if (
      !generated.has(`${source.objectTypeKey}#${source.canonicalName}`) ||
      !generated.has(`${target.objectTypeKey}#${target.canonicalName}`)
    ) {
      skip(`链接类型「${linkTypeKey}」的端点对象实例未在本次抽取中生成`);
      return null;
    }
    return {
      linkTypeKey,
      sourceObjectKey: source.objectTypeKey,
      sourceCanonicalName: source.canonicalName,
      targetObjectKey: target.objectTypeKey,
      targetCanonicalName: target.canonicalName,
      chunkCode: line.chunkCode,
    };
  }

  private parseEndpoint(text: string | undefined): { objectTypeKey: string; canonicalName: string } | null {
    if (text === undefined) return null;
    const separator = text.indexOf(ANNOTATION_ENDPOINT_TYPE_SEPARATOR);
    if (separator <= 0) return null;
    const objectTypeKey = text.slice(0, separator).trim();
    const canonicalName = normalizeCanonicalName(text.slice(separator + 1));
    if (objectTypeKey.length === 0 || canonicalName.length === 0) return null;
    return { objectTypeKey, canonicalName };
  }
}
