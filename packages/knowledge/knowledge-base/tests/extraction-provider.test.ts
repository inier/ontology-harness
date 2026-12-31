import { describe, expect, it } from 'vitest';
import type { ExtractionSchemaSnapshot } from '@ontology-harness/contracts';
import type { ExtractionRequest } from '../src/contracts/extraction-provider.js';
import {
  LINK_ANNOTATION_PREFIX,
  LOCAL_RULE_EXTRACTION_UNAVAILABLE_REASON,
  LocalRuleExtractionProvider,
  OBJECT_ANNOTATION_PREFIX,
} from '../src/integrations/local-rule-extraction-provider.js';
import { ANNOTATED_CONTENT, MODEL_CODE, SCHEMA } from './abox-helpers.js';

function request(content: string, schema: ExtractionSchemaSnapshot = SCHEMA): ExtractionRequest {
  return {
    kbCode: 'KB-1',
    docCode: 'DOC-1',
    schema,
    chunks: [{ chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: content }],
  };
}

function withSupplierStatus(enabledStatus: string): ExtractionSchemaSnapshot {
  return {
    ...SCHEMA,
    entityTypes: SCHEMA.entityTypes.map((entity) =>
      entity.objectKey === 'Supplier' ? { ...entity, enabledStatus } : entity,
    ),
  };
}

function withCityDisabled(): ExtractionSchemaSnapshot {
  return {
    ...SCHEMA,
    entityTypes: SCHEMA.entityTypes.map((entity) =>
      entity.objectKey === 'Supplier'
        ? {
            ...entity,
            properties: entity.properties.map((property) =>
              property.propertyKey === 'city' ? { ...property, enabledStatus: '停用' } : property,
            ),
          }
        : entity,
    ),
  };
}

function withRelationStatus(enabledStatus: string): ExtractionSchemaSnapshot {
  return {
    ...SCHEMA,
    relationTypes: SCHEMA.relationTypes.map((relation) => ({ ...relation, enabledStatus })),
  };
}

const provider = new LocalRuleExtractionProvider();

describe('LocalRuleExtractionProvider 确定性标注行抽取（B-09 步骤 1）', () => {
  it('主路径：抽出对象与链接候选，名称归一化、属性按 Schema 过滤', () => {
    const outcome = provider.extract(request(ANNOTATED_CONTENT));
    expect(outcome.objects).toEqual([
      {
        objectTypeKey: 'Supplier',
        canonicalName: 'acme',
        attributeValues: { supplierName: 'ACME 公司', city: '上海' },
        chunkCode: 'CHK-1',
      },
      {
        objectTypeKey: 'Material',
        canonicalName: '螺栓',
        attributeValues: { materialCode: 'M-001' },
        chunkCode: 'CHK-1',
      },
    ]);
    expect(outcome.links).toEqual([
      {
        linkTypeKey: 'supplies',
        sourceObjectKey: 'Supplier',
        sourceCanonicalName: 'acme',
        targetObjectKey: 'Material',
        targetCanonicalName: '螺栓',
        chunkCode: 'CHK-1',
      },
    ]);
    expect(outcome.skippedObjectCount).toBe(0);
    expect(outcome.skippedLinkCount).toBe(0);
    expect(outcome.skippedReasons).toEqual([]);
  });

  it('标注约定常量与 README 一致', () => {
    expect(OBJECT_ANNOTATION_PREFIX).toBe('[对象]');
    expect(LINK_ANNOTATION_PREFIX).toBe('[链接]');
    expect(provider.name).toBe('local-rule-extraction');
    expect(provider.available()).toBe(true);
    expect(provider.unavailableReason()).toBe(LOCAL_RULE_EXTRACTION_UNAVAILABLE_REASON);
  });

  it('链接标注先于对象标注出现仍能解析端点（两遍扫描，与行序无关）', () => {
    const content = [
      '[链接] supplies | Supplier:ACME -> Material:螺栓',
      '[对象] Supplier | ACME | supplierName=ACME 公司',
      '[对象] Material | 螺栓 | materialCode=M-001',
    ].join('\n');
    const outcome = provider.extract(request(content));
    expect(outcome.objects).toHaveLength(2);
    expect(outcome.links).toHaveLength(1);
    expect(outcome.skippedLinkCount).toBe(0);
  });

  it('全角/大小写变体归一化到同一规范名称（INV-18 合并键稳定）', () => {
    const outcome = provider.extract(request('[对象] Supplier |  ＡＣＭＥ  | city=上海'));
    expect(outcome.objects[0]?.canonicalName).toBe('acme');
  });

  it('CRLF、空行与普通正文行被忽略，只解析标注行', () => {
    const content = '普通正文\r\n\r\n[对象] Supplier | ACME | city=上海\r\n另一段正文\r\n';
    const outcome = provider.extract(request(content));
    expect(outcome.objects).toHaveLength(1);
    expect(outcome.skippedObjectCount).toBe(0);
  });

  it('多分块时来源分块编码逐块归属', () => {
    const outcome = provider.extract({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      schema: SCHEMA,
      chunks: [
        { chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: '[对象] Supplier | ACME | city=上海' },
        { chunkCode: 'CHK-2', chunkSeq: 2, chunkContent: '[对象] Material | 螺栓 | materialCode=M-001' },
        {
          chunkCode: 'CHK-2',
          chunkSeq: 2,
          chunkContent: '[链接] supplies | Supplier:ACME -> Material:螺栓',
        },
      ],
    });
    expect(outcome.objects.map((item) => item.chunkCode)).toEqual(['CHK-1', 'CHK-2']);
    expect(outcome.links[0]?.chunkCode).toBe('CHK-2');
  });

  it('无标注行时返回空结果且不抛错', () => {
    const outcome = provider.extract(request('这是一段没有任何标注的正文。'));
    expect(outcome.objects).toEqual([]);
    expect(outcome.links).toEqual([]);
    expect(outcome.skippedObjectCount).toBe(0);
    expect(outcome.skippedLinkCount).toBe(0);
  });

  it('Schema 未定义的对象类型跳过并计数', () => {
    const outcome = provider.extract(request('[对象] Warehouse | 仓库 | city=上海'));
    expect(outcome.objects).toEqual([]);
    expect(outcome.skippedObjectCount).toBe(1);
    expect(outcome.skippedReasons).toEqual([
      '对象类型「Warehouse」未在可用发布版本 Schema 中定义（1 条）',
    ]);
  });

  it('已停用的对象类型跳过', () => {
    const schema = withSupplierStatus('停用');
    const outcome = provider.extract(request('[对象] Supplier | ACME | city=上海', schema));
    expect(outcome.objects).toEqual([]);
    expect(outcome.skippedReasons).toEqual(['对象类型「Supplier」已停用（1 条）']);
  });

  it('未定义或已停用的属性被剔除但对象仍产出', () => {
    const schema = withCityDisabled();
    const outcome = provider.extract(
      request('[对象] Supplier | ACME | supplierName=ACME 公司;city=上海;unknown=1', schema),
    );
    expect(outcome.objects[0]?.attributeValues).toEqual({ supplierName: 'ACME 公司' });
    expect(outcome.skippedObjectCount).toBe(0);
    expect(outcome.skippedReasons).toEqual([
      '对象类型「Supplier」的属性「city」未定义或已停用（1 条）',
      '对象类型「Supplier」的属性「unknown」未定义或已停用（1 条）',
    ]);
  });

  it('缺少对象类型标识或规范名称的标注跳过', () => {
    const outcome = provider.extract(request('[对象] | ACME | city=上海\n[对象] Supplier |  | city=上海'));
    expect(outcome.objects).toEqual([]);
    expect(outcome.skippedObjectCount).toBe(2);
    expect(outcome.skippedReasons).toEqual(['对象标注缺少对象类型标识或规范名称（2 条）']);
  });

  it('无属性段的对象标注产出空属性集合', () => {
    const outcome = provider.extract(request('[对象] Supplier | ACME'));
    expect(outcome.objects[0]?.attributeValues).toEqual({});
  });

  it('Schema 未定义或已停用的链接类型跳过', () => {
    const unknown = provider.extract(request('[链接] produces | Supplier:ACME -> Material:螺栓'));
    expect(unknown.links).toEqual([]);
    expect(unknown.skippedReasons).toEqual([
      '链接类型「produces」未在可用发布版本 Schema 中定义（1 条）',
    ]);
    const schema = withRelationStatus('停用');
    const disabled = provider.extract(
      request('[链接] supplies | Supplier:ACME -> Material:螺栓', schema),
    );
    expect(disabled.links).toEqual([]);
    expect(disabled.skippedReasons).toEqual(['链接类型「supplies」已停用（1 条）']);
  });

  it('端点对象类型与链接定义不一致时跳过', () => {
    const outcome = provider.extract(
      request(
        [
          '[对象] Supplier | ACME | city=上海',
          '[对象] Material | 螺栓 | materialCode=M-001',
          '[链接] supplies | Material:螺栓 -> Supplier:ACME',
        ].join('\n'),
      ),
    );
    expect(outcome.links).toEqual([]);
    expect(outcome.skippedReasons).toEqual([
      '链接类型「supplies」的端点对象类型与定义不一致（1 条）',
    ]);
  });

  it('端点未在本次抽取中生成时跳过（B-10 前置：对象实例已生成）', () => {
    const outcome = provider.extract(
      request('[对象] Supplier | ACME | city=上海\n[链接] supplies | Supplier:ACME -> Material:螺栓'),
    );
    expect(outcome.links).toEqual([]);
    expect(outcome.skippedLinkCount).toBe(1);
    expect(outcome.skippedReasons).toEqual([
      '链接类型「supplies」的端点对象实例未在本次抽取中生成（1 条）',
    ]);
  });

  it('端点标注残缺（缺分隔符/缺名称/缺目标）时跳过', () => {
    const content = [
      '[对象] Supplier | ACME | city=上海',
      '[对象] Material | 螺栓 | materialCode=M-001',
      '[链接] supplies | SupplierACME -> Material:螺栓',
      '[链接] supplies | Supplier: -> Material:螺栓',
      '[链接] supplies | Supplier:ACME',
      '[链接] | Supplier:ACME -> Material:螺栓',
    ].join('\n');
    const outcome = provider.extract(request(content));
    expect(outcome.links).toEqual([]);
    expect(outcome.skippedLinkCount).toBe(4);
    expect(outcome.skippedReasons).toEqual([
      '链接类型「supplies」的标注缺少完整源/目标端点（3 条）',
      '链接类型「空」未在可用发布版本 Schema 中定义（1 条）',
    ]);
  });

  it('同一类型重复标注不去重（去重由 B-09/B-10 合并键负责）', () => {
    const outcome = provider.extract(
      request('[对象] Supplier | ACME | city=上海\n[对象] Supplier | acme | city=北京'),
    );
    expect(outcome.objects).toHaveLength(2);
    expect(outcome.objects.map((item) => item.canonicalName)).toEqual(['acme', 'acme']);
  });

  it('Schema 模型编码与请求知识库无关，端口只按模型取版本', () => {
    expect(SCHEMA.modelCode).toBe(MODEL_CODE);
    const outcome = provider.extract(request(ANNOTATED_CONTENT));
    expect(outcome.objects).toHaveLength(2);
  });
});
