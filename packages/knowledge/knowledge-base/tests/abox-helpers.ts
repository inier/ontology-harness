import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  EventOnlyKnowledgeBaseBindingPort,
  InMemoryKnowledgeEventSink,
  createBaseRecord,
  type ExtractionSchemaSnapshot,
  type KnowledgeBaseView,
  type OntologyExtractionSchemaPort,
  type ParseDocumentView,
} from '@ontology-harness/contracts';
import { KnowledgeApi, type KnowledgeApiDependencies } from '../src/api/knowledge-api.js';
import type { AboxProvenanceContext } from '../src/services/abox-provenance.js';
import type { VoidTaskRecord } from '../src/models/void-task.js';
import { LocalCredentialCipher } from '../src/integrations/credential-cipher.js';
import { LocalDataSourceProvider } from '../src/integrations/local-data-source-provider.js';
import { LocalGraphStoreProvider } from '../src/integrations/local-graph-store-provider.js';
import { LocalVectorIndexProvider } from '../src/integrations/local-index-provider.js';
import { LocalIndexStore } from '../src/integrations/local-index-store.js';
import { LocalParseProvider } from '../src/integrations/local-parse-provider.js';
import { LocalRetrievalProvider } from '../src/integrations/local-retrieval-provider.js';
import { LocalRuleExtractionProvider } from '../src/integrations/local-rule-extraction-provider.js';
import { createMemoryKnowledgeStore } from '../src/repository/repository.js';
import { uniqueCode } from '../src/services/support.js';
import { ACTOR, INDEXER, TEST_SECRET, uploadDoc, type Harness } from './helpers.js';

/** 测试用本体模型编码：与 D1 发布版本无关，由 Stub 端口直接提供编译 Schema */
export const MODEL_CODE = 'MDL-TEST-1';

/**
 * 可用发布版本的编译 Schema 夹具（结构与 D1 CompiledOntologySchema 兼容）。
 * knowledge-base 不依赖 ontology-modeling（C-03），故以端口 Stub 注入。
 */
export const SCHEMA: ExtractionSchemaSnapshot = {
  modelCode: MODEL_CODE,
  modelName: '供应链本体',
  releaseCode: 'REL-TEST-1',
  releaseVersionNo: 'v1.0',
  schemaDigest: 'digest-rel-test-1',
  entityTypes: [
    {
      objectKey: 'Supplier',
      objectName: '供应商',
      definitionContent: '供应商对象类型',
      enabledStatus: '启用',
      properties: [
        {
          propertyKey: 'supplierName',
          propertyName: '供应商名称',
          ownerObjectKey: 'Supplier',
          definitionContent: '供应商名称属性',
          enabledStatus: '启用',
        },
        {
          propertyKey: 'city',
          propertyName: '所在城市',
          ownerObjectKey: 'Supplier',
          definitionContent: '所在城市属性',
          enabledStatus: '启用',
        },
      ],
      implementedInterfaces: [],
    },
    {
      objectKey: 'Material',
      objectName: '物料',
      definitionContent: '物料对象类型',
      enabledStatus: '启用',
      properties: [
        {
          propertyKey: 'materialCode',
          propertyName: '物料编码',
          ownerObjectKey: 'Material',
          definitionContent: '物料编码属性',
          enabledStatus: '启用',
        },
      ],
      implementedInterfaces: [],
    },
  ],
  relationTypes: [
    {
      linkKey: 'supplies',
      linkName: '供应',
      sourceObjectKey: 'Supplier',
      targetObjectKey: 'Material',
      definitionContent: '供应商供应物料',
      enabledStatus: '启用',
    },
  ],
};

/** 抽取溯源事实夹具：本地确定性规则适配器口径（confidence 恒为 1） */
export const PROVENANCE: AboxProvenanceContext = {
  extractionTaskId: 'ETASK-TEST-1',
  extractedAt: ACTOR.now,
  sourceVersion: ACTOR.now,
  sourceCaliber: ABOX_SOURCE_CALIBER_RULE,
  confidence: ABOX_CONFIDENCE_DETERMINISTIC,
};

/** 确定性标注行夹具：一个供应商、一个物料、一条供应链接 */
export const ANNOTATED_CONTENT = [
  '供应链知识库正文。',
  '[对象] Supplier | ACME | supplierName=ACME 公司;city=上海',
  '[对象] Material | 螺栓 | materialCode=M-001',
  '[链接] supplies | Supplier:ACME -> Material:螺栓',
].join('\n');

/** 重解析夹具：ACME 属性变更、螺栓不再出现、新增物料垫片 */
export const REPARSE_CONTENT = [
  '[对象] Supplier | ＡＣＭＥ | city=北京',
  '[对象] Material | 垫片 | materialCode=M-002',
  '[链接] supplies | Supplier:ACME -> Material:垫片',
].join('\n');

export class StubExtractionSchemaPort implements OntologyExtractionSchemaPort {
  constructor(private schema: ExtractionSchemaSnapshot | null = SCHEMA) {}

  resolveAvailableSchema(modelCode: string): ExtractionSchemaSnapshot | null {
    return this.schema !== null && this.schema.modelCode === modelCode ? this.schema : null;
  }

  /** 模拟发布版本下线/归档：端口不再返回可用 Schema */
  setSchema(schema: ExtractionSchemaSnapshot | null): void {
    this.schema = schema;
  }
}

/** 启用本体并关联模型的知识库（R-05 前两项成立） */
export function createOntologyKb(harness: Harness, kbName = '供应链知识库'): KnowledgeBaseView {
  const kb = harness.api.saveKnowledgeBase(ACTOR, {
    kbName,
    ontologyEnabled: '启用',
    ontologyModelCode: MODEL_CODE,
  });
  harness.api.toggleKnowledgeBase(ACTOR, { kbCode: kb.kbCode, action: '启用' });
  return harness.api.getKnowledgeBase(ACTOR, { kbCode: kb.kbCode });
}

/** 上传 → 触发解析 → 执行解析任务，返回已索引文档（R-05 第三项成立） */
export function parseIndexedDoc(
  harness: Harness,
  kbCode: string,
  content: string = ANNOTATED_CONTENT,
  docName = '供应链说明.pdf',
): ParseDocumentView {
  const doc = uploadDoc(harness, kbCode, { docName, content });
  const triggered = harness.api.triggerParse(ACTOR, { docCode: doc.docCode });
  return harness.api.runParseTask(INDEXER, { parseTaskId: triggered.task.parseTaskId });
}

/** 与 harness 共用同一索引仓储的向量索引 provider（B-12 清理可被断言） */
export function indexOf(harness: Harness): LocalVectorIndexProvider {
  return new LocalVectorIndexProvider(harness.indexStore);
}

/** 直接登记待执行作废清理任务（跳过 FUNC-29，单独测 B-12 worker） */
export function enqueueVoidTask(harness: Harness, docCode: string, kbCode: string): VoidTaskRecord {
  return harness.store.voidTasks.insert({
    ...createBaseRecord({ actorId: ACTOR.actorId, now: ACTOR.now }, 'voidtask'),
    voidTaskId: uniqueCode('VOID', harness.store.voidTasks.listAll().map((item) => item.voidTaskId)),
    docCode,
    kbCode,
    taskStatus: '待执行',
    attemptCount: 0,
  });
}

export interface Slice4Harness extends Harness {
  graph: LocalGraphStoreProvider;
  schemaPort: StubExtractionSchemaPort;
}

/**
 * 装配 Slice 4 全链路的 harness：LJ-09 抽取链 + 图存储投影 + 事件出口。
 * 图存储与向量索引共用同一索引仓储，图谱增强检索的命中结果可复算。
 */
export function createSlice4Harness(overrides: Partial<KnowledgeApiDependencies> = {}): Slice4Harness {
  const store = createMemoryKnowledgeStore();
  const events = new InMemoryKnowledgeEventSink();
  const indexStore = new LocalIndexStore();
  const resolveDocType = (docCode: string) =>
    store.documents.list().find((doc) => doc.docCode === docCode)?.docType;
  const graph = new LocalGraphStoreProvider(indexStore, resolveDocType);
  const schemaPort = new StubExtractionSchemaPort();
  const api = new KnowledgeApi(store, {
    cipher: new LocalCredentialCipher(TEST_SECRET),
    parseProvider: new LocalParseProvider(),
    indexProvider: new LocalVectorIndexProvider(indexStore),
    dataSourceProvider: new LocalDataSourceProvider(),
    retrievalProvider: new LocalRetrievalProvider(indexStore, resolveDocType),
    graphProvider: graph,
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(events),
    events,
    extractionSchemaPort: schemaPort,
    extractionProvider: new LocalRuleExtractionProvider(),
    graphStore: graph,
    ...overrides,
  });
  return { store, api, events, indexStore, graph, schemaPort };
}
