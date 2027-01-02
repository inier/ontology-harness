/**
 * SUPP-EVAL-03 评测装配：进程内装载**真实 Host 服务**（OntologyApi / KnowledgeApi / SkillApi），
 * 注入仓库既有确定性本地 provider 与契约级宿主替身，并把每次工具调用记入调用链。
 *
 * 边界（如实标注，不冒充真机）：
 * - cordis 六面与技能注册表来自组合包演示替身 mountSkillHost / DemoSkillRegistry；
 * - D4 应用能力绑定端口为替身，用于验 R-01/R-02 阻断分支与「如实降级」两种口径；
 * - 不引入真实外部 LLM、真实图数据库、真机 DSH 运行时。
 */

import {
  EventOnlyKnowledgeBaseBindingPort,
  InMemoryKnowledgeEventSink,
  InMemorySkillEventSink,
  createRuntimeTraceRecorder,
  toolTraceEntry,
  type AgentAppBindingQueryPort,
  type AnswerPolicyConfig,
  type DocType,
  type KnowledgeBaseBindingView,
  type RuntimeTraceContext,
  type RuntimeTraceRecord,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  KnowledgeApi,
  KnowledgeOntologyImpactQueryAdapter,
  LocalCredentialCipher,
  LocalDataSourceProvider,
  LocalGraphStoreProvider,
  LocalIndexStore,
  LocalParseProvider,
  LocalRetrievalProvider,
  LocalRuleExtractionProvider,
  LocalVectorIndexProvider,
  adaptKnowledgeTool,
  createKnowledgeTools,
  createMemoryKnowledgeStore,
  type MemoryKnowledgeStore,
} from '@ontology-harness/knowledge-base';
import {
  OntologyApi,
  OntologyModelQueryAdapter,
  PublishedReleaseExtractionSchemaAdapter,
  adaptOntologyTool,
  createMemoryStore,
  createOntologyEvolutionTools,
  createOntologyTools,
  type ActorContext,
  type MemoryOntologyStore,
} from '@ontology-harness/ontology-modeling';
import { adaptSkillTool, createSkillTools } from '@ontology-harness/skill-management';
import {
  DemoSkillBindingPort,
  DemoSkillBindingQueryPort,
  mountSkillHost,
  type MountedSkillHost,
} from '@ontology-harness/skill-management-bundle';
import {
  EVAL_ACTORS,
  EVAL_ABOX_DOC_TEXT,
  EVAL_BUSINESS_DOMAIN,
  EVAL_CHUNK_SIZE,
  EVAL_DOC_NAME,
  EVAL_ELEMENTS,
  EVAL_FIXTURE_CIPHER_SECRET,
  EVAL_KB_NAME,
  EVAL_MODEL_NAME,
  EVAL_RELEASE_VERSION_NO,
  EVAL_SKILL_DESCRIPTION,
  EVAL_SKILL_INSTRUCTION,
  EVAL_SKILL_KEY,
  EVAL_SKILL_NAME,
  EVAL_SKILL_SOURCE_NAME,
  EVAL_SKILL_SOURCE_PATH,
  EVAL_SKILL_VERSION_NO,
  type EvalActors,
} from './fixtures.js';

/**
 * D4 应用能力绑定只读端口替身：按注入数据回答 R-01 查询。
 * 不实现 D4 业务，不落库应用绑定；缺省空列表即「端口未装配 → 如实降级」。
 */
export class EvalBindingQueryPort implements AgentAppBindingQueryPort {
  private bindings: readonly KnowledgeBaseBindingView[] = [];

  set(bindings: readonly KnowledgeBaseBindingView[]): void {
    this.bindings = [...bindings];
  }

  listKnowledgeBaseBindings(kbCode: string): readonly KnowledgeBaseBindingView[] {
    return this.bindings.filter(
      (binding) => binding.bindingType === '知识库' && binding.bindingTargetKey === kbCode,
    );
  }
}

export interface EvalHarnessOptions {
  readonly answerPolicy?: AnswerPolicyConfig;
  /** true 时不装配抽取链与图投影，用于验「未装配 → 如实降级」 */
  readonly withoutExtractionChain?: boolean;
}

export interface EvalOntologySeed {
  readonly modelCode: string;
  readonly releaseCode: string;
  readonly releaseVersionNo: string;
}

export interface EvalOntologySeedOptions {
  readonly modelName?: string;
}

export interface EvalKnowledgeSeed {
  readonly kbCode: string;
  readonly docCode: string;
  readonly parseTaskId: string;
}

export interface EvalSkillSeed {
  readonly sourceCode: string;
  readonly skillCode: string;
  readonly versionNo: string;
}

export interface EvalKbSeedOptions {
  /** 给出模型编码即置本体启用，R-05 才可能通过并触发 B-09/B-10 */
  readonly ontologyModelCode?: string;
  readonly kbName?: string;
}

export interface EvalDocSeedOptions {
  readonly docName?: string;
  readonly content?: string;
  readonly docType?: DocType;
}

export interface EvalTraceStep {
  readonly toolName: string;
  readonly behaviorRef: string;
  readonly actor?: ActorContext;
}

export interface EvalHarness {
  readonly actors: EvalActors;
  readonly ontologyStore: MemoryOntologyStore;
  readonly ontologyApi: OntologyApi;
  readonly knowledgeStore: MemoryKnowledgeStore;
  readonly knowledgeApi: KnowledgeApi;
  readonly skillHost: MountedSkillHost;
  readonly skillEvents: InMemorySkillEventSink;
  readonly knowledgeEvents: InMemoryKnowledgeEventSink;
  readonly indexStore: LocalIndexStore;
  readonly graphStore: LocalGraphStoreProvider;
  readonly bindingQuery: EvalBindingQueryPort;
  readonly skillBindingQuery: DemoSkillBindingQueryPort;
  /** 调用链记录（按调用顺序只增不改） */
  readonly trace: RuntimeTraceRecord[];
  /** 经适配层执行工具：成功与失败各记一条调用链，异常原样上抛 */
  invoke(toolName: string, args?: Record<string, unknown>, actor?: ActorContext): Promise<unknown>;
  /** 无对应工具的直接服务调用接缝：同样留一条调用链，保证逐跳可追溯 */
  call<T>(step: EvalTraceStep, action: () => T): T;
  seedOntology(options?: EvalOntologySeedOptions, actor?: ActorContext): Promise<EvalOntologySeed>;
  seedKnowledgeBase(options?: EvalKbSeedOptions, actor?: ActorContext): Promise<string>;
  seedIndexedDoc(
    kbCode: string,
    options?: EvalDocSeedOptions,
    actor?: ActorContext,
  ): Promise<EvalKnowledgeSeed>;
  seedSkill(actor?: ActorContext): Promise<EvalSkillSeed>;
  dispose(): void;
}

type EvalToolSpec = Omit<ToolDefinitionLike, 'output' | 'execute'>;

function specOf(tool: ToolDefinitionLike): EvalToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    behaviorRef: tool.behaviorRef,
    parameters: tool.parameters,
    handler: tool.handler,
  };
}

export function createEvalHarness(options: EvalHarnessOptions = {}): EvalHarness {
  const actors = EVAL_ACTORS;
  const recorder = createRuntimeTraceRecorder();

  const ontologyStore = createMemoryStore();
  const knowledgeStore = createMemoryKnowledgeStore();
  // D2 影响段用真实只读适配器；D4 段不注入，按契约显式标注不可用（不伪造应用绑定）
  const ontologyApi = new OntologyApi(ontologyStore, undefined, undefined, {
    knowledge: new KnowledgeOntologyImpactQueryAdapter(knowledgeStore),
  });

  const knowledgeEvents = new InMemoryKnowledgeEventSink();
  const indexStore = new LocalIndexStore();
  const docTypeOf = (docCode: string): DocType | undefined =>
    knowledgeStore.documents.list().find((doc) => doc.docCode === docCode)?.docType;
  const graphStore = new LocalGraphStoreProvider(indexStore, docTypeOf);
  const bindingQuery = new EvalBindingQueryPort();
  const extractionChain =
    options.withoutExtractionChain === true
      ? {}
      : {
          graphStore,
          modelQueryPort: new OntologyModelQueryAdapter(ontologyStore),
          extractionSchemaPort: new PublishedReleaseExtractionSchemaAdapter(ontologyStore),
          extractionProvider: new LocalRuleExtractionProvider(),
        };
  const knowledgeApi = new KnowledgeApi(knowledgeStore, {
    cipher: new LocalCredentialCipher(EVAL_FIXTURE_CIPHER_SECRET),
    parseProvider: new LocalParseProvider(),
    indexProvider: new LocalVectorIndexProvider(indexStore),
    dataSourceProvider: new LocalDataSourceProvider(),
    retrievalProvider: new LocalRetrievalProvider(indexStore, docTypeOf),
    graphProvider: graphStore,
    bindingPort: new EventOnlyKnowledgeBaseBindingPort(knowledgeEvents),
    bindingQueryPort: bindingQuery,
    events: knowledgeEvents,
    chunkOptions: { chunkSize: EVAL_CHUNK_SIZE },
    ...extractionChain,
    ...(options.answerPolicy === undefined ? {} : { answerPolicy: options.answerPolicy }),
  });

  const skillEvents = new InMemorySkillEventSink();
  const skillBindingQuery = new DemoSkillBindingQueryPort();
  const skillHost = mountSkillHost({
    config: {
      actor: actors.skillAdmin,
      events: skillEvents,
      bindingPort: new DemoSkillBindingPort(skillBindingQuery, skillEvents),
      skillBindingQueryPort: skillBindingQuery,
    },
  });

  const cache = new Map<string, Map<string, ToolDefinitionLike>>();
  function toolsFor(actor: ActorContext): Map<string, ToolDefinitionLike> {
    const key = `${actor.actorId}|${actor.roles.join(',')}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const trace: RuntimeTraceContext = { sink: recorder.sink, actorRoles: actor.roles };
    const map = new Map<string, ToolDefinitionLike>();
    for (const tool of [
      ...createOntologyTools(ontologyApi, actor),
      ...createOntologyEvolutionTools(ontologyApi, actor),
    ]) {
      map.set(tool.name, adaptOntologyTool(specOf(tool), trace));
    }
    for (const tool of createKnowledgeTools(knowledgeApi, actor)) {
      map.set(tool.name, adaptKnowledgeTool(specOf(tool), trace));
    }
    for (const tool of createSkillTools(skillHost.api, actor)) {
      map.set(tool.name, adaptSkillTool(specOf(tool), trace));
    }
    cache.set(key, map);
    return map;
  }

  const harness: EvalHarness = {
    actors,
    ontologyStore,
    ontologyApi,
    knowledgeStore,
    knowledgeApi,
    skillHost,
    skillEvents,
    knowledgeEvents,
    indexStore,
    graphStore,
    bindingQuery,
    skillBindingQuery,
    trace: recorder.records,
    async invoke(toolName, args = {}, actor = actors.operator) {
      const tool = toolsFor(actor).get(toolName);
      if (tool === undefined) throw new Error(`评测装配中不存在工具：${toolName}`);
      return tool.execute(args);
    },
    call(step, action) {
      const actorRoles = (step.actor ?? actors.operator).roles;
      const base = { toolName: step.toolName, behaviorRef: step.behaviorRef, actorRoles };
      try {
        const result = action();
        recorder.sink.record(toolTraceEntry({ ...base, result }));
        return result;
      } catch (error) {
        recorder.sink.record(toolTraceEntry({ ...base, error }));
        throw error;
      }
    },
    async seedOntology(seedOptions = {}, actor = actors.operator) {
      const model = (await harness.invoke(
        'ontology_model_save',
        {
          modelName: seedOptions.modelName ?? EVAL_MODEL_NAME,
          businessDomain: EVAL_BUSINESS_DOMAIN,
        },
        actor,
      )) as { modelCode: string };
      await harness.invoke(
        'ontology_element_save',
        { modelCode: model.modelCode, elementDefinitions: EVAL_ELEMENTS },
        actor,
      );
      await harness.invoke('ontology_model_validate', { modelCode: model.modelCode }, actor);
      const published = (await harness.invoke(
        'ontology_model_publish',
        { modelCode: model.modelCode, releaseVersionNo: EVAL_RELEASE_VERSION_NO },
        actor,
      )) as { release: { releaseCode: string; releaseVersionNo: string } };
      return {
        modelCode: model.modelCode,
        releaseCode: published.release.releaseCode,
        releaseVersionNo: published.release.releaseVersionNo,
      };
    },
    async seedKnowledgeBase(seedOptions = {}, actor = actors.operator) {
      const modelCode = seedOptions.ontologyModelCode;
      const kb = (await harness.invoke(
        'kb_save',
        {
          kbName: seedOptions.kbName ?? EVAL_KB_NAME,
          ...(modelCode === undefined
            ? {}
            : { ontologyEnabled: '启用', ontologyModelCode: modelCode }),
        },
        actor,
      )) as { kbCode: string };
      await harness.invoke('kb_toggle', { kbCode: kb.kbCode, action: '启用' }, actor);
      return kb.kbCode;
    },
    async seedIndexedDoc(kbCode, docOptions = {}, actor = actors.operator) {
      const uploaded = (await harness.invoke(
        'kb_document_upload',
        {
          kbCode,
          docName: docOptions.docName ?? EVAL_DOC_NAME,
          docType: docOptions.docType ?? 'MARKDOWN',
          fileSource: 'local/eval-fixture.md',
          fileSizeKb: 16,
          content: docOptions.content ?? EVAL_ABOX_DOC_TEXT,
        },
        actor,
      )) as { document: { docCode: string } };
      const triggered = (await harness.invoke(
        'kb_document_parse',
        { docCode: uploaded.document.docCode },
        actor,
      )) as { task: { parseTaskId: string } };
      await harness.invoke('kb_parse_task_run', {}, actor);
      return {
        kbCode,
        docCode: uploaded.document.docCode,
        parseTaskId: triggered.task.parseTaskId,
      };
    },
    async seedSkill(actor = actors.operator) {
      const source = (await harness.invoke(
        'skill_source_save',
        {
          sourceName: EVAL_SKILL_SOURCE_NAME,
          sourceType: '项目目录',
          sourcePath: EVAL_SKILL_SOURCE_PATH,
        },
        actor,
      )) as { sourceCode: string };
      const imported = (await harness.invoke(
        'skill_import',
        {
          sourceCode: source.sourceCode,
          skillKey: EVAL_SKILL_KEY,
          displayName: EVAL_SKILL_NAME,
          skillDescription: EVAL_SKILL_DESCRIPTION,
          versionNo: EVAL_SKILL_VERSION_NO,
          instructionContent: EVAL_SKILL_INSTRUCTION,
        },
        actor,
      )) as { skill: { skillCode: string }; version: { versionNo: string } };
      await harness.invoke('skill_toggle', { skillCode: imported.skill.skillCode, action: '启用' }, actor);
      return {
        sourceCode: source.sourceCode,
        skillCode: imported.skill.skillCode,
        versionNo: imported.version.versionNo,
      };
    },
    dispose() {
      skillHost.dispose();
    },
  };
  return harness;
}
