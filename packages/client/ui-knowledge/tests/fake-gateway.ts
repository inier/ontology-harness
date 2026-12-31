import {
  ABOX_CONFIDENCE_DETERMINISTIC,
  ABOX_SOURCE_CALIBER_RULE,
  DomainError,
  ERROR_CODES,
  KB_VOID_CASCADE_SKIP_REASON,
  ONTOLOGY_ENABLED_DEFAULT,
  REP02_EXPORT_FORMATS,
  REP02_RESULT_COLUMNS,
  REP06_EXPORT_FORMATS,
  REP06_LINK_SUMMARY_ARROW,
  REP06_LINK_SUMMARY_SEPARATOR,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  REP06_MISSING_FIELDS_SEPARATOR,
  assessProvenance,
  summarizeEvidencePack,
  permissionsOfRoles,
  type DataSourceListCommand,
  type DataSourceRefCommand,
  type DocExportCommand,
  type DocExportView,
  type DocQueryCommand,
  type DocQueryView,
  type DocumentDetailView,
  type DocumentListCommand,
  type DocumentRefCommand,
  type DocumentChunkView,
  type ExtractionResultView,
  type ExtractionTaskView,
  type GraphExportCommand,
  type GraphExportView,
  type GraphQueryCommand,
  type GraphQueryView,
  type KbListCommand,
  type KbRefCommand,
  type KbSearchCommand,
  type KbSearchHitView,
  type KbSearchView,
  type KnowledgeBaseView,
  type KnowledgeClientGateway,
  type KnowledgeDataSourceView,
  type KnowledgeDocumentView,
  type LinkStatus,
  type ObjectStatus,
  type PageCommand,
  type ParseDocumentView,
  type ParseTaskView,
  type PushDocumentCommand,
  type Rep02KbGroupSummary,
  type Rep02Row,
  type Rep02Summary,
  type AboxContextEvidence,
  type AboxProvenance,
  type AboxProvenanceView,
  type Rep06LinkRow,
  type Rep06ProvenanceCells,
  type Rep06Row,
  type Rep06Summary,
  type RunExtractionTaskCommand,
  type RunParseTaskCommand,
  type RunVoidTaskCommand,
  type SaveDataSourceCommand,
  type SaveKnowledgeBaseCommand,
  type SyncDataSourceView,
  type ToggleDataSourceCommand,
  type ToggleKnowledgeBaseCommand,
  type ToggleKnowledgeBaseView,
  type TriggerParseView,
  type UploadDocumentCommand,
  type UploadDocumentView,
  type VoidDocumentResultView,
  type VoidDocumentView,
  type VoidKnowledgeBaseView,
  type VoidTaskView,
} from '@ontology-harness/contracts';

/**
 * 测试替身：按契约实现知识库网关，供界面控制器单测使用（Client 运行期不依赖 Host 实现包，C-03）。
 * 只覆盖控制器会走到的分支；真实 Host 行为、状态机与 yaml 中文文案由 bundle 集成测试用真实网关核对。
 */
export interface FakeKnowledgeGatewayOptions {
  readonly permissions?: readonly string[];
  readonly roles?: readonly string[];
  readonly now?: string;
  /** 图谱增强 provider 是否可用；默认不可用（与 Host 默认实现一致） */
  readonly graphAvailable?: boolean;
  /** 解析失败注入：正文包含该串时解析失败 */
  readonly parseFailureMarker?: string;
  /** 向量索引服务是否可用；不可用时 B-12 清理任务落失败（与 Host PROVIDER_UNAVAILABLE 同口径） */
  readonly vectorAvailable?: boolean;
}

/** ABox 对象实例的视图化替身：只保留 REP-06 取数与 B-11 失效需要的字段 */
export interface FakeObjectInstance extends AboxProvenance {
  objectInstanceCode: string;
  kbCode: string;
  modelCode: string;
  modelName: string;
  objectTypeKey: string;
  canonicalName: string;
  objectStatus: ObjectStatus;
  attributeValues?: string;
  sourceDocCode?: string;
  sourceChunkCode?: string;
  sourceChunkSeq?: number;
}

/** ABox 链接实例的视图化替身 */
export interface FakeLinkInstance extends AboxProvenance {
  linkInstanceCode: string;
  kbCode: string;
  linkTypeKey: string;
  srcObjectInstanceCode: string;
  tgtObjectInstanceCode: string;
  linkStatus: LinkStatus;
  sourceDocCode?: string;
  sourceChunkCode?: string;
  sourceChunkSeq?: number;
}

export interface FakeKnowledgeGateway {
  readonly gateway: KnowledgeClientGateway;
  readonly calls: string[];
  readonly knowledgeBases: KnowledgeBaseView[];
  readonly dataSources: KnowledgeDataSourceView[];
  readonly documents: KnowledgeDocumentView[];
  readonly chunks: DocumentChunkView[];
  readonly tasks: ParseTaskView[];
  readonly objectInstances: FakeObjectInstance[];
  readonly linkInstances: FakeLinkInstance[];
  readonly extractionTasks: ExtractionTaskView[];
  readonly voidTasks: VoidTaskView[];
  failOn(method: string, error: Error): void;
}

const NOW = '2026-01-01T00:00:00.000Z';
const GRAPH_PENDING_REASON = '本体图谱增强检索当前不可用，已降级普通 RAG';
const GRAPH_PROJECTION_SKIP_REASON = '未装配本体图存储，已跳过图谱投影';
const DEFAULT_TOP_K = 5;
const MASK = '***';

function notFound(message: string): DomainError {
  return new DomainError(ERROR_CODES.NOT_FOUND, message, {});
}

/** 与 Host credential-mask 同口径的最小脱敏：敏感键名的值替换为 ***，非结构化配置整体脱敏 */
function mask(plain: string): string {
  const trimmed = plain.trim();
  if (trimmed.length === 0) return '';
  if (!trimmed.includes('=')) return MASK;
  return trimmed
    .split(/[;&\n]/)
    .map((segment) => {
      const index = segment.indexOf('=');
      if (index < 0) return segment;
      const key = segment.slice(0, index);
      return /(key|secret|token|password|credential|passwd)/i.test(key) ? `${key}=${MASK}` : segment;
    })
    .join(';');
}

function judgeParseResult(docStatus: string): string {
  if (docStatus === '已索引') return '已索引';
  if (docStatus === '解析失败') return '解析失败';
  return '解析中';
}

export function createFakeKnowledgeGateway(
  options: FakeKnowledgeGatewayOptions = {},
): FakeKnowledgeGateway {
  const calls: string[] = [];
  const failures = new Map<string, Error>();
  const knowledgeBases: KnowledgeBaseView[] = [];
  const dataSources: KnowledgeDataSourceView[] = [];
  const documents: KnowledgeDocumentView[] = [];
  const chunks: DocumentChunkView[] = [];
  const tasks: ParseTaskView[] = [];
  const objectInstances: FakeObjectInstance[] = [];
  const linkInstances: FakeLinkInstance[] = [];
  const extractionTasks: ExtractionTaskView[] = [];
  const voidTasks: VoidTaskView[] = [];
  const cipherTexts = new Map<string, string>();
  const contents = new Map<string, string>();
  const roles = options.roles ?? ['ROLE-02', 'ROLE-AUTO-02'];
  const now = options.now ?? NOW;
  const failureMarker = options.parseFailureMarker ?? '解析失败样本';
  let kbSeq = 0;
  let dsSeq = 0;
  let docSeq = 0;
  let taskSeq = 0;
  let voidSeq = 0;

  function track<T>(method: string, work: () => T): T {
    calls.push(method);
    const failure = failures.get(method);
    if (failure) throw failure;
    return work();
  }

  function paged<T>(rows: readonly T[], input: PageCommand) {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    return {
      rows: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      pageSize,
      totalPages: Math.ceil(rows.length / pageSize),
    };
  }

  function requireKb(kbCode: string): KnowledgeBaseView {
    const found = knowledgeBases.find((kb) => kb.kbCode === kbCode);
    if (!found) throw notFound('知识库不存在或已删除');
    return found;
  }

  function replaceKb(next: KnowledgeBaseView): KnowledgeBaseView {
    knowledgeBases[knowledgeBases.findIndex((kb) => kb.kbCode === next.kbCode)] = next;
    return next;
  }

  function requireDataSource(dataSourceCode: string): KnowledgeDataSourceView {
    const found = dataSources.find((item) => item.dataSourceCode === dataSourceCode);
    if (!found) throw notFound('知识数据源不存在或已删除');
    return found;
  }

  function replaceDataSource(next: KnowledgeDataSourceView): KnowledgeDataSourceView {
    dataSources[dataSources.findIndex((item) => item.dataSourceCode === next.dataSourceCode)] = next;
    return next;
  }

  function requireDocument(docCode: string): KnowledgeDocumentView {
    const found = documents.find((doc) => doc.docCode === docCode);
    if (!found) throw notFound('知识文档不存在或已删除');
    return found;
  }

  function replaceDocument(next: KnowledgeDocumentView): KnowledgeDocumentView {
    documents[documents.findIndex((doc) => doc.docCode === next.docCode)] = next;
    return next;
  }

  function replaceTask(next: ParseTaskView): ParseTaskView {
    tasks[tasks.findIndex((task) => task.parseTaskId === next.parseTaskId)] = next;
    return next;
  }

  /** 与 Host recomputeKbCounts 同口径：已作废文档不计入知识库统计（INV-07） */
  function recomputeKb(kbCode: string): KnowledgeBaseView {
    const own = documents.filter((doc) => doc.kbCode === kbCode && doc.docStatus !== '已作废');
    return replaceKb({
      ...requireKb(kbCode),
      documentCount: own.length,
      indexedDocumentCount: own.filter((doc) => doc.docStatus === '已索引').length,
      updatedAt: now,
    });
  }

  function replaceVoidTask(next: VoidTaskView): VoidTaskView {
    voidTasks[voidTasks.findIndex((task) => task.voidTaskId === next.voidTaskId)] = next;
    return next;
  }

  function replaceExtractionTask(next: ExtractionTaskView): ExtractionTaskView {
    extractionTasks[extractionTasks.findIndex((task) => task.extractionTaskId === next.extractionTaskId)] = next;
    return next;
  }

  /** 与 Host convergePendingTasksOfDocument 同口径：待执行任务收敛为「成功 + skipReason」（CR-01） */
  function convergePendingTasks(docCode: string, skipReason: string): number {
    let converged = 0;
    for (const task of tasks) {
      if (task.docCode !== docCode || task.taskStatus !== '待执行') continue;
      replaceTask({ ...task, taskStatus: '成功', finishedAt: now, failureReason: undefined, skipReason });
      converged += 1;
    }
    for (const task of voidTasks) {
      if (task.docCode !== docCode || task.taskStatus !== '待执行') continue;
      replaceVoidTask({ ...task, taskStatus: '成功', finishedAt: now, failureReason: undefined, skipReason });
      converged += 1;
    }
    for (const task of extractionTasks) {
      if (task.docCode !== docCode || task.taskStatus !== '待执行') continue;
      replaceExtractionTask({ ...task, taskStatus: '成功', finishedAt: now, failureReason: undefined, skipReason });
      converged += 1;
    }
    return converged;
  }

  /** B-11 口径：先失效范围内有效链接，再失效不再被任何有效链接引用的对象实例 */
  function invalidateInstances(kbCode: string, docCode?: string): { objectCount: number; linkCount: number } {
    const inScope = (record: { kbCode: string; sourceDocCode?: string }): boolean =>
      record.kbCode === kbCode && (docCode === undefined || record.sourceDocCode === docCode);
    let linkCount = 0;
    linkInstances.forEach((link, index) => {
      if (!inScope(link) || link.linkStatus !== '有效') return;
      linkInstances[index] = { ...link, linkStatus: '失效' };
      linkCount += 1;
    });
    const stillReferenced = new Set<string>();
    for (const link of linkInstances) {
      if (link.kbCode !== kbCode || link.linkStatus !== '有效') continue;
      stillReferenced.add(link.srcObjectInstanceCode);
      stillReferenced.add(link.tgtObjectInstanceCode);
    }
    let objectCount = 0;
    objectInstances.forEach((object, index) => {
      if (!inScope(object) || object.objectStatus !== '有效') return;
      if (stillReferenced.has(object.objectInstanceCode)) return;
      objectInstances[index] = { ...object, objectStatus: '失效' };
      objectCount += 1;
    });
    return { objectCount, linkCount };
  }

  function dropChunks(kbCode: string, docCode?: string): void {
    for (let index = chunks.length - 1; index >= 0; index -= 1) {
      const chunk = chunks[index]!;
      if (chunk.kbCode !== kbCode) continue;
      if (docCode !== undefined && chunk.docCode !== docCode) continue;
      chunks.splice(index, 1);
    }
  }

  function ingest(input: {
    kbCode: string;
    dataSourceCode?: string;
    docName: string;
    docType: UploadDocumentCommand['docType'];
    fileSource: string;
    fileSizeKb: number;
    contentSummary?: string;
    content?: string;
  }): KnowledgeDocumentView {
    const kb = requireKb(input.kbCode);
    const source = input.dataSourceCode ? requireDataSource(input.dataSourceCode) : undefined;
    docSeq += 1;
    const created: KnowledgeDocumentView = {
      docCode: `DOC-${docSeq}`,
      kbCode: kb.kbCode,
      kbName: kb.kbName,
      ...(source === undefined ? {} : { dataSourceCode: source.dataSourceCode, dataSourceName: source.dataSourceName }),
      docName: input.docName,
      docType: input.docType,
      fileSource: input.fileSource,
      fileSizeKb: input.fileSizeKb,
      ...(input.contentSummary === undefined ? {} : { contentSummary: input.contentSummary }),
      docStatus: '待解析',
      chunkCount: 0,
    };
    documents.push(created);
    contents.set(created.docCode, input.content ?? '');
    recomputeKb(kb.kbCode);
    return created;
  }

  function rowOf(doc: KnowledgeDocumentView): Rep02Row {
    return {
      kbName: doc.kbName,
      dataSourceName: doc.dataSourceName ?? null,
      docCode: doc.docCode,
      docName: doc.docName,
      docType: doc.docType,
      docStatus: doc.docStatus,
      parseTaskId: doc.parseTaskId ?? null,
      indexDocId: doc.indexDocId ?? null,
      fileSizeKb: doc.fileSizeKb,
      lastIndexTime: doc.lastIndexTime ?? null,
      parseFailureReason: doc.parseFailureReason ?? null,
    };
  }

  function matched(input: DocQueryCommand): Rep02Row[] {
    const keyword = input.keyword?.trim();
    return documents
      .filter((doc) => {
        if (input.kbCode && doc.kbCode !== input.kbCode) return false;
        if (input.dataSourceCode && doc.dataSourceCode !== input.dataSourceCode) return false;
        if (input.docStatus?.length && !input.docStatus.includes(doc.docStatus)) return false;
        if (input.docType?.length && !input.docType.includes(doc.docType)) return false;
        if (keyword && !doc.docName.includes(keyword)) return false;
        if (input.fileSizeFrom !== undefined && doc.fileSizeKb < input.fileSizeFrom) return false;
        if (input.fileSizeTo !== undefined && doc.fileSizeKb > input.fileSizeTo) return false;
        if (input.indexFrom || input.indexTo) {
          if (!doc.lastIndexTime) return false;
          const time = Date.parse(doc.lastIndexTime);
          if (input.indexFrom && time < Date.parse(input.indexFrom)) return false;
          if (input.indexTo && time > Date.parse(input.indexTo)) return false;
        }
        return true;
      })
      .map(rowOf)
      .sort((left, right) => {
        const byKb = (left.kbName ?? '').localeCompare(right.kbName ?? '');
        if (byKb !== 0) return byKb;
        const leftTime = left.lastIndexTime === null ? -1 : Date.parse(left.lastIndexTime);
        const rightTime = right.lastIndexTime === null ? -1 : Date.parse(right.lastIndexTime);
        if (leftTime !== rightTime) return rightTime - leftTime;
        return left.docCode.localeCompare(right.docCode);
      });
  }

  function summaryOf(rows: readonly Rep02Row[]): Rep02Summary {
    return {
      totalDocs: rows.length,
      indexedDocs: rows.filter((row) => row.docStatus === '已索引').length,
      parsingDocs: rows.filter((row) => row.docStatus === '解析中').length,
      failedDocs: rows.filter((row) => row.docStatus === '解析失败').length,
      deletingDocs: rows.filter((row) => row.docStatus === '作废中').length,
    };
  }

  function likeText(value: string | undefined): string | undefined {
    const normalized = value?.trim().toLowerCase();
    return normalized === undefined || normalized.length === 0 ? undefined : normalized;
  }

  function optionalText(value: string | undefined): string | undefined {
    return value === undefined || value.length === 0 ? undefined : value;
  }

  function byText(left: string, right: string): number {
    return left.localeCompare(right, 'zh-Hans-CN');
  }

  function docNameOf(docCode: string | undefined): string | undefined {
    return docCode === undefined ? undefined : documents.find((doc) => doc.docCode === docCode)?.docName;
  }

  function objectNameOf(objectInstanceCode: string): string | null {
    return objectInstances.find((item) => item.objectInstanceCode === objectInstanceCode)?.canonicalName ?? null;
  }

  function kbNameOf(kbCode: string): string {
    return knowledgeBases.find((kb) => kb.kbCode === kbCode)?.kbName ?? '';
  }

  /** C07/C08 的 EXISTS 谓词：链接类型额外要求链接有效（与 Host 参考 SQL 一致） */
  function matchesLinkFilters(link: FakeLinkInstance, input: GraphQueryCommand): boolean {
    const linkTypeKey = optionalText(input.linkTypeKey);
    if (linkTypeKey !== undefined && (link.linkTypeKey !== linkTypeKey || link.linkStatus !== '有效')) {
      return false;
    }
    return input.linkStatus === undefined || input.linkStatus.includes(link.linkStatus);
  }

  /** 溯源视图 → 增补列单元格（与 Host provenanceCells 同口径：缺失落 null，完整性显式成列） */
  function provenanceCellsOf(view: AboxProvenanceView): Rep06ProvenanceCells {
    const assessment = assessProvenance(view);
    return {
      ontologyReleaseId: view.ontologyReleaseId ?? null,
      ontologyReleaseVersionNo: view.ontologyReleaseVersionNo ?? null,
      schemaDigest: view.schemaDigest ?? null,
      sourceCaliber: view.sourceCaliber ?? null,
      sourceVersion: view.sourceVersion ?? null,
      extractedAt: view.extractedAt ?? null,
      confidence: view.confidence ?? null,
      extractionTaskId: view.extractionTaskId ?? null,
      tracePath: view.tracePath ?? null,
      provenanceCompleteness: assessment.completeness,
      missingProvenanceFields:
        assessment.missingProvenanceFields.length === 0
          ? null
          : assessment.missingProvenanceFields.join(REP06_MISSING_FIELDS_SEPARATOR),
    };
  }

  function objectView(object: FakeObjectInstance): AboxProvenanceView {
    return {
      ontologyReleaseId: object.ontologyReleaseId,
      ontologyReleaseVersionNo: object.ontologyReleaseVersionNo,
      schemaDigest: object.schemaDigest,
      typeKey: object.objectTypeKey,
      canonicalName: object.canonicalName,
      sourceDocId: object.sourceDocCode,
      sourceChunkId: object.sourceChunkCode,
      chunkOrdinal: object.chunkOrdinal ?? object.sourceChunkSeq,
      sourceCaliber: object.sourceCaliber,
      sourceVersion: object.sourceVersion,
      extractedAt: object.extractedAt,
      confidence: object.confidence,
      extractionTaskId: object.extractionTaskId,
      tracePath: object.tracePath,
    };
  }

  function linkView(link: FakeLinkInstance): AboxProvenanceView {
    const src = objectNameOf(link.srcObjectInstanceCode);
    const tgt = objectNameOf(link.tgtObjectInstanceCode);
    return {
      ontologyReleaseId: link.ontologyReleaseId,
      ontologyReleaseVersionNo: link.ontologyReleaseVersionNo,
      schemaDigest: link.schemaDigest,
      typeKey: link.linkTypeKey,
      canonicalName: src === null || tgt === null ? undefined : `${src}${REP06_LINK_SUMMARY_ARROW}${tgt}`,
      sourceDocId: link.sourceDocCode,
      sourceChunkId: link.sourceChunkCode,
      chunkOrdinal: link.chunkOrdinal ?? link.sourceChunkSeq,
      sourceCaliber: link.sourceCaliber,
      sourceVersion: link.sourceVersion,
      extractedAt: link.extractedAt,
      confidence: link.confidence,
      extractionTaskId: link.extractionTaskId,
      tracePath: link.tracePath,
    };
  }

  function evidenceOf(
    kind: '对象实例' | '链接实例',
    instanceCode: string,
    kbCode: string,
    view: AboxProvenanceView,
  ): AboxContextEvidence {
    const assessment = assessProvenance(view);
    return {
      evidenceKind: kind,
      instanceCode,
      kbCode,
      provenance: view,
      completeness: assessment.completeness,
      missingProvenanceFields: assessment.missingProvenanceFields,
    };
  }

  /** REP-06 取数：主行 obj + 链接预聚合，口径与 Host OntologyGraphQueryService 一致 */
  function joinedGraph(input: GraphQueryCommand): { rows: Rep06Row[]; links: Rep06LinkRow[] } {
    const kbCode = optionalText(input.kbCode);
    const modelCode = optionalText(input.modelCode);
    const objectTypeKey = optionalText(input.objectTypeKey);
    const canonicalName = likeText(input.canonicalName);
    const sourceDocKeyword = likeText(input.sourceDocKeyword);
    const keyword = likeText(input.keyword);
    const hasLinkFilter = optionalText(input.linkTypeKey) !== undefined || input.linkStatus !== undefined;
    const objects = objectInstances
      .filter((object) => kbCode === undefined || object.kbCode === kbCode)
      .filter((object) => modelCode === undefined || object.modelCode === modelCode)
      .filter((object) => objectTypeKey === undefined || object.objectTypeKey === objectTypeKey)
      .filter((object) => canonicalName === undefined || object.canonicalName.toLowerCase().includes(canonicalName))
      .filter((object) => input.objectStatus === undefined || input.objectStatus.includes(object.objectStatus))
      .filter((object) => {
        if (keyword === undefined) return true;
        return (
          object.canonicalName.toLowerCase().includes(keyword) ||
          (object.attributeValues ?? '').toLowerCase().includes(keyword)
        );
      })
      .filter((object) => {
        if (sourceDocKeyword === undefined) return true;
        const docName = docNameOf(object.sourceDocCode);
        return docName !== undefined && docName.toLowerCase().includes(sourceDocKeyword);
      })
      .filter((object) => {
        if (!hasLinkFilter) return true;
        return linkInstances.some(
          (link) => link.srcObjectInstanceCode === object.objectInstanceCode && matchesLinkFilters(link, input),
        );
      })
      .sort(
        (left, right) =>
          byText(kbNameOf(left.kbCode), kbNameOf(right.kbCode)) ||
          byText(left.objectTypeKey, right.objectTypeKey) ||
          byText(left.canonicalName, right.canonicalName) ||
          left.objectInstanceCode.localeCompare(right.objectInstanceCode),
      );

    const rows: Rep06Row[] = [];
    const links: Rep06LinkRow[] = [];
    for (const object of objects) {
      const own = linkInstances.filter((link) => link.srcObjectInstanceCode === object.objectInstanceCode);
      const valid = own.filter(
        (link) => link.linkStatus === '有效' && objectNameOf(link.tgtObjectInstanceCode) !== null,
      );
      const summaries = valid.map(
        (link) => `${link.linkTypeKey}${REP06_LINK_SUMMARY_ARROW}${objectNameOf(link.tgtObjectInstanceCode)}`,
      );
      const texts = [...new Set(summaries)].sort(byText);
      rows.push({
        kbName: knowledgeBases.find((kb) => kb.kbCode === object.kbCode)?.kbName ?? null,
        modelName: object.modelName,
        objectTypeKey: object.objectTypeKey,
        objectInstanceCode: object.objectInstanceCode,
        canonicalName: object.canonicalName,
        objectStatus: object.objectStatus,
        attributeValues: object.attributeValues ?? null,
        sourceDocName: docNameOf(object.sourceDocCode) ?? null,
        sourceChunkSeq: object.sourceChunkSeq ?? null,
        validLinkCount: new Set(valid.map((link) => link.linkInstanceCode)).size,
        linkSummary: texts.length === 0 ? null : texts.join(REP06_LINK_SUMMARY_SEPARATOR),
        ...provenanceCellsOf(objectView(object)),
      });
      const detail = own
        .filter((link) => matchesLinkFilters(link, input))
        .sort(
          (left, right) =>
            byText(left.linkTypeKey, right.linkTypeKey) || left.linkInstanceCode.localeCompare(right.linkInstanceCode),
        );
      for (const link of detail) {
        links.push({
          linkInstanceCode: link.linkInstanceCode,
          linkTypeKey: link.linkTypeKey,
          srcObjectInstanceCode: link.srcObjectInstanceCode,
          srcCanonicalName: objectNameOf(link.srcObjectInstanceCode),
          tgtObjectInstanceCode: link.tgtObjectInstanceCode,
          tgtCanonicalName: objectNameOf(link.tgtObjectInstanceCode),
          linkStatus: link.linkStatus,
          sourceDocName: docNameOf(link.sourceDocCode) ?? null,
          sourceChunkSeq: link.sourceChunkSeq ?? null,
          ...provenanceCellsOf(linkView(link)),
        });
      }
    }
    return { rows, links };
  }

  function graphSummary(rows: readonly Rep06Row[]): Rep06Summary {
    return {
      objectInstanceCount: rows.length,
      validLinkInstanceCount: rows.reduce((total, row) => total + row.validLinkCount, 0),
    };
  }

  const gateway: KnowledgeClientGateway = {
    actor: {
      actorId: 'kb-ui-tester',
      roles,
      permissions: options.permissions ?? permissionsOfRoles(roles),
    },
    listKnowledgeBases: (input: KbListCommand = {}) =>
      track('listKnowledgeBases', () =>
        paged(
          knowledgeBases.filter((kb) => {
            if (input.kbName && !kb.kbName.includes(input.kbName)) return false;
            if (input.kbStatus?.length && !input.kbStatus.includes(kb.kbStatus)) return false;
            return true;
          }),
          input,
        ),
      ),
    getKnowledgeBase: (input: KbRefCommand) => track('getKnowledgeBase', () => requireKb(input.kbCode)),
    saveKnowledgeBase: (input: SaveKnowledgeBaseCommand) =>
      track('saveKnowledgeBase', () => {
        if (input.kbName.trim().length === 0) {
          throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '知识库名称不能为空', {});
        }
        if (knowledgeBases.some((kb) => kb.kbName === input.kbName && kb.kbCode !== input.kbCode)) {
          throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '知识库名称已存在', {});
        }
        if (input.kbCode) {
          const current = requireKb(input.kbCode);
          return replaceKb({
            ...current,
            kbName: input.kbName,
            kbDescription: input.kbDescription,
            ontologyModelCode: input.ontologyModelCode,
            ontologyEnabled: input.ontologyEnabled ?? current.ontologyEnabled,
            updatedAt: now,
          });
        }
        kbSeq += 1;
        const created: KnowledgeBaseView = {
          kbCode: `KB-${kbSeq}`,
          kbName: input.kbName,
          ...(input.kbDescription === undefined ? {} : { kbDescription: input.kbDescription }),
          ...(input.ontologyModelCode === undefined ? {} : { ontologyModelCode: input.ontologyModelCode }),
          ontologyEnabled: input.ontologyEnabled ?? ONTOLOGY_ENABLED_DEFAULT,
          documentCount: 0,
          indexedDocumentCount: 0,
          kbStatus: '草稿',
          createdAt: now,
          updatedAt: now,
        };
        knowledgeBases.push(created);
        return created;
      }),
    toggleKnowledgeBase: (input: ToggleKnowledgeBaseCommand): ToggleKnowledgeBaseView =>
      track('toggleKnowledgeBase', () => {
        const current = requireKb(input.kbCode);
        const target = input.action === '启用' ? '已启用' : '已停用';
        const allowed = input.action === '启用' ? current.kbStatus !== '已启用' : current.kbStatus === '已启用';
        if (!allowed) {
          throw new DomainError(
            ERROR_CODES.INVALID_STATE_TRANSITION,
            `知识库不允许从「${current.kbStatus}」迁移到「${target}」`,
            {},
          );
        }
        replaceKb({
          ...current,
          kbStatus: target,
          ...(input.action === '启用' ? { enabledAt: now } : {}),
          updatedAt: now,
        });
        return {
          kbCode: current.kbCode,
          kbStatus: target,
          ...(input.action === '启用' ? { enabledAt: now } : {}),
          invalidatedBindingCount: input.action === '停用' ? 2 : 0,
          markedAppCodes: input.action === '停用' ? ['APP-1', 'APP-2'] : [],
        };
      }),
    voidKnowledgeBase: (input: KbRefCommand): VoidKnowledgeBaseView =>
      track('voidKnowledgeBase', () => {
        const current = requireKb(input.kbCode);
        if (current.kbStatus !== '草稿' && current.kbStatus !== '已停用') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅草稿或已停用的知识库可作废', {
            behaviorRef: 'FUNC-10',
            kbCode: current.kbCode,
            kbStatus: current.kbStatus,
          });
        }
        let voidedDocumentCount = 0;
        let convergedTaskCount = 0;
        for (const doc of documents.filter((item) => item.kbCode === current.kbCode)) {
          if (doc.docStatus !== '已作废') {
            replaceDocument({ ...doc, docStatus: '已作废', indexDocId: undefined });
            voidedDocumentCount += 1;
          }
          convergedTaskCount += convergePendingTasks(doc.docCode, KB_VOID_CASCADE_SKIP_REASON);
        }
        dropChunks(current.kbCode);
        for (const source of dataSources.filter((item) => item.kbCode === current.kbCode)) {
          if (source.enabledStatus !== '启用') continue;
          replaceDataSource({ ...source, enabledStatus: '停用' });
        }
        const invalidated = invalidateInstances(current.kbCode);
        replaceKb({ ...current, kbStatus: '已作废', updatedAt: now });
        return {
          kbCode: current.kbCode,
          kbStatus: '已作废',
          voidedDocumentCount,
          convergedTaskCount,
          invalidatedObjectCount: invalidated.objectCount,
          invalidatedLinkCount: invalidated.linkCount,
        };
      }),
    listDataSources: (input: DataSourceListCommand = {}) =>
      track('listDataSources', () =>
        paged(
          dataSources.filter((item) => {
            if (input.kbCode && item.kbCode !== input.kbCode) return false;
            if (input.accessType && item.accessType !== input.accessType) return false;
            if (input.enabledStatus && item.enabledStatus !== input.enabledStatus) return false;
            return true;
          }),
          input,
        ),
      ),
    saveDataSource: (input: SaveDataSourceCommand) =>
      track('saveDataSource', () => {
        const kb = requireKb(input.kbCode);
        if (input.dataSourceName.trim().length === 0) {
          throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '数据源名称不能为空', {});
        }
        if (
          dataSources.some(
            (item) =>
              item.kbCode === input.kbCode &&
              item.dataSourceName === input.dataSourceName &&
              item.dataSourceCode !== input.dataSourceCode,
          )
        ) {
          throw new DomainError(ERROR_CODES.INV_20, '同一知识库下数据源名称必须唯一', {});
        }
        if (input.dataSourceCode) {
          const current = requireDataSource(input.dataSourceCode);
          if (input.accessConfig !== undefined) cipherTexts.set(current.dataSourceCode, input.accessConfig);
          const plain = cipherTexts.get(current.dataSourceCode) ?? '';
          return replaceDataSource({
            ...current,
            dataSourceName: input.dataSourceName,
            accessType: input.accessType,
            accessConfigMasked: mask(plain),
            enabledStatus: input.enabledStatus ?? current.enabledStatus,
            ...(input.remark === undefined ? {} : { remark: input.remark }),
          });
        }
        if (input.accessConfig === undefined || input.accessConfig.trim().length === 0) {
          throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '接入配置不能为空', {});
        }
        dsSeq += 1;
        const dataSourceCode = `DS-${dsSeq}`;
        cipherTexts.set(dataSourceCode, input.accessConfig);
        const created: KnowledgeDataSourceView = {
          dataSourceCode,
          kbCode: kb.kbCode,
          kbName: kb.kbName,
          dataSourceName: input.dataSourceName,
          accessType: input.accessType,
          accessConfigMasked: mask(input.accessConfig),
          enabledStatus: input.enabledStatus ?? '启用',
          ...(input.remark === undefined ? {} : { remark: input.remark }),
        };
        dataSources.push(created);
        return created;
      }),
    toggleDataSource: (input: ToggleDataSourceCommand) =>
      track('toggleDataSource', () => {
        const current = requireDataSource(input.dataSourceCode);
        const target = input.action === '启用' ? '启用' : '停用';
        if (current.enabledStatus === target) {
          throw new DomainError(
            ERROR_CODES.INVALID_STATE_TRANSITION,
            `知识数据源不允许从「${current.enabledStatus}」迁移到「${target}」`,
            {},
          );
        }
        return replaceDataSource({ ...current, enabledStatus: target });
      }),
    syncDataSource: (input: DataSourceRefCommand): SyncDataSourceView =>
      track('syncDataSource', () => {
        const current = requireDataSource(input.dataSourceCode);
        if (current.enabledStatus !== '启用') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅启用的知识数据源可执行同步', {});
        }
        const ingested = ingest({
          kbCode: current.kbCode,
          dataSourceCode: current.dataSourceCode,
          docName: `${current.dataSourceName}-拉取文档`,
          docType: 'MARKDOWN',
          fileSource: `${current.accessType}://${current.dataSourceCode}`,
          fileSizeKb: 12,
          content: '供应商准入要求包含资质证明与质量承诺。',
        });
        const synced = replaceDataSource({ ...current, lastSyncTime: now });
        return {
          dataSource: synced,
          ingestedDocuments: [ingested],
          documentCount: requireKb(current.kbCode).documentCount,
        };
      }),
    listDocuments: (input: DocumentListCommand = {}) =>
      track('listDocuments', () =>
        paged(
          documents
            .filter((doc) => {
              if (input.kbCode && doc.kbCode !== input.kbCode) return false;
              if (input.dataSourceCode && doc.dataSourceCode !== input.dataSourceCode) return false;
              if (input.docStatus?.length && !input.docStatus.includes(doc.docStatus)) return false;
              return true;
            })
            .sort((left, right) => left.docCode.localeCompare(right.docCode)),
          input,
        ),
      ),
    getDocumentDetail: (input: DocumentRefCommand): DocumentDetailView =>
      track('getDocumentDetail', () => {
        const document = requireDocument(input.docCode);
        const task = tasks.find((item) => item.parseTaskId === document.parseTaskId);
        return {
          document,
          chunks: chunks.filter((chunk) => chunk.docCode === document.docCode),
          ...(task === undefined ? {} : { task }),
        };
      }),
    uploadDocument: (input: UploadDocumentCommand): UploadDocumentView =>
      track('uploadDocument', () => {
        const document = ingest(input);
        return { document, documentCount: requireKb(input.kbCode).documentCount };
      }),
    triggerParse: (input: DocumentRefCommand): TriggerParseView =>
      track('triggerParse', () => {
        const current = requireDocument(input.docCode);
        if (current.docStatus === '解析中') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档正在解析中，请勿重复触发', {});
        }
        taskSeq += 1;
        const task: ParseTaskView = {
          parseTaskId: `TASK-${taskSeq}`,
          docCode: current.docCode,
          kbCode: current.kbCode,
          taskStatus: '待执行',
          attemptCount: 0,
        };
        tasks.push(task);
        const document = replaceDocument({ ...current, docStatus: '解析中', parseTaskId: task.parseTaskId });
        return { document, task };
      }),
    runParseTask: (input: RunParseTaskCommand): ParseDocumentView =>
      track('runParseTask', () => {
        const task = tasks.find((item) => item.parseTaskId === input.parseTaskId);
        if (!task) throw notFound('解析任务不存在');
        const current = requireDocument(task.docCode);
        const content = contents.get(current.docCode) ?? '';
        const started = replaceTask({ ...task, taskStatus: '执行中', attemptCount: task.attemptCount + 1, startedAt: now });
        if (content.trim().length === 0 || content.includes(failureMarker)) {
          const reason = content.trim().length === 0 ? '文档正文为空，无法解析' : '解析器不支持该文档内容';
          const document = replaceDocument({ ...current, docStatus: '解析失败', parseFailureReason: reason });
          const failed = replaceTask({ ...started, taskStatus: '失败', finishedAt: now, failureReason: reason });
          const kb = recomputeKb(document.kbCode);
          return {
            document,
            task: failed,
            chunkCount: 0,
            indexedDocumentCount: kb.indexedDocumentCount,
            parseResult: judgeParseResult(document.docStatus),
          };
        }
        const indexDocId = `IDX-${current.docCode}`;
        const created: DocumentChunkView[] = [{
          chunkCode: `${current.docCode}-C1`,
          docCode: current.docCode,
          kbCode: current.kbCode,
          chunkSeq: 1,
          chunkContent: content,
          charCount: [...content].length,
          indexRef: `${indexDocId}#1`,
        }];
        chunks.push(...created);
        const document = replaceDocument({
          ...current,
          docStatus: '已索引',
          indexDocId,
          lastIndexTime: now,
          chunkCount: created.length,
          parseFailureReason: undefined,
        });
        const succeeded = replaceTask({ ...started, taskStatus: '成功', finishedAt: now, indexDocId });
        const kb = recomputeKb(document.kbCode);
        return {
          document,
          task: succeeded,
          chunkCount: created.length,
          indexedDocumentCount: kb.indexedDocumentCount,
          parseResult: judgeParseResult(document.docStatus),
        };
      }),
    voidKnowledgeDocument: (input: DocumentRefCommand): VoidDocumentView =>
      track('voidKnowledgeDocument', () => {
        const current = requireDocument(input.docCode);
        if (!['待解析', '已索引', '解析失败'].includes(current.docStatus)) {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅待解析、已索引或解析失败的文档可作废', {
            behaviorRef: 'FUNC-29',
            docCode: current.docCode,
            docStatus: current.docStatus,
          });
        }
        const kb = requireKb(current.kbCode);
        if (kb.kbStatus === '已作废') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '所属知识库已作废，不能作废文档', {
            behaviorRef: 'FUNC-29',
            kbCode: kb.kbCode,
          });
        }
        dropChunks(current.kbCode, current.docCode);
        voidSeq += 1;
        const task: VoidTaskView = {
          voidTaskId: `VTASK-${voidSeq}`,
          docCode: current.docCode,
          kbCode: current.kbCode,
          taskStatus: '待执行',
          attemptCount: voidTasks.filter((item) => item.docCode === current.docCode).length,
        };
        voidTasks.push(task);
        const document = replaceDocument({ ...current, docStatus: '作废中' });
        return { document, task };
      }),
    runVoidTask: (input: RunVoidTaskCommand): VoidDocumentResultView =>
      track('runVoidTask', () => {
        const task = voidTasks.find((item) => item.voidTaskId === input.voidTaskId);
        if (!task) throw notFound('作废清理任务不存在');
        if (task.taskStatus !== '待执行') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '作废清理任务不处于待执行状态', {
            behaviorRef: 'B-12',
            voidTaskId: task.voidTaskId,
          });
        }
        const current = requireDocument(task.docCode);
        if (current.docStatus !== '作废中') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档不处于作废中状态', {
            behaviorRef: 'B-12',
            docCode: current.docCode,
          });
        }
        const started = replaceVoidTask({
          ...task,
          taskStatus: '执行中',
          attemptCount: task.attemptCount + 1,
          startedAt: now,
        });
        if (options.vectorAvailable === false) {
          const reason = '向量索引服务不可用，无法清理文档索引';
          const failedDocument = replaceDocument({ ...current, docStatus: '解析失败', parseFailureReason: reason });
          const failedTask = replaceVoidTask({ ...started, taskStatus: '失败', failureReason: reason, finishedAt: now });
          const failedKb = recomputeKb(current.kbCode);
          return {
            document: failedDocument,
            task: failedTask,
            invalidatedObjectCount: 0,
            invalidatedLinkCount: 0,
            documentCount: failedKb.documentCount,
            indexedDocumentCount: failedKb.indexedDocumentCount,
          };
        }
        const invalidated = invalidateInstances(current.kbCode, current.docCode);
        const document = replaceDocument({
          ...current,
          docStatus: '已作废',
          indexDocId: undefined,
          parseFailureReason: undefined,
        });
        const kb = recomputeKb(current.kbCode);
        const projected = options.graphAvailable ?? false;
        const succeeded = replaceVoidTask({
          ...started,
          taskStatus: '成功',
          finishedAt: now,
          ...(projected ? {} : { skipReason: GRAPH_PROJECTION_SKIP_REASON }),
        });
        return {
          document,
          task: succeeded,
          invalidatedObjectCount: invalidated.objectCount,
          invalidatedLinkCount: invalidated.linkCount,
          documentCount: kb.documentCount,
          indexedDocumentCount: kb.indexedDocumentCount,
        };
      }),
    runExtractionTask: (input: RunExtractionTaskCommand): ExtractionResultView =>
      track('runExtractionTask', () => {
        const task = extractionTasks.find((item) => item.extractionTaskId === input.extractionTaskId);
        if (!task) throw notFound('本体抽取任务不存在');
        if (task.taskStatus !== '待执行') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '本体抽取任务不处于待执行状态', {
            behaviorRef: 'B-09',
            extractionTaskId: task.extractionTaskId,
          });
        }
        const document = requireDocument(task.docCode);
        const objectCount = objectInstances.filter((item) => item.sourceDocCode === task.docCode).length;
        const linkCount = linkInstances.filter((item) => item.sourceDocCode === task.docCode).length;
        const projected = options.graphAvailable ?? false;
        const succeeded = replaceExtractionTask({
          ...task,
          taskStatus: '成功',
          attemptCount: task.attemptCount + 1,
          objectCount,
          linkCount,
          startedAt: now,
          finishedAt: now,
          ...(projected ? {} : { skipReason: GRAPH_PROJECTION_SKIP_REASON }),
        });
        return {
          document,
          task: succeeded,
          objectCount,
          linkCount,
          degraded: !projected,
          ...(projected ? {} : { degradeReason: GRAPH_PROJECTION_SKIP_REASON }),
        };
      }),
    pushDocument: (input: PushDocumentCommand) =>
      track('pushDocument', () => {
        const source = requireDataSource(input.dataSourceCode);
        if (input.ingestKey.trim().length === 0) {
          throw new DomainError(ERROR_CODES.INGEST_KEY_INVALID, '入库校验 key 无效', {});
        }
        const document = ingest({
          kbCode: source.kbCode,
          dataSourceCode: source.dataSourceCode,
          docName: input.docName,
          docType: input.docType,
          fileSource: input.fileSource,
          fileSizeKb: input.fileSizeKb,
          contentSummary: input.contentSummary,
          content: input.content,
        });
        return { document, documentCount: requireKb(source.kbCode).documentCount };
      }),
    queryDocuments: (input: DocQueryCommand = {}): DocQueryView =>
      track('queryDocuments', () => {
        const rows = matched(input);
        const kbCodes = [...new Set(rows.map((row) => documents.find((doc) => doc.docCode === row.docCode)?.kbCode ?? ''))];
        const groups: Rep02KbGroupSummary[] = kbCodes.map((kbCode) => {
          const own = rows.filter((row) => documents.find((doc) => doc.docCode === row.docCode)?.kbCode === kbCode);
          return {
            kbCode,
            kbName: own[0]?.kbName ?? null,
            ...summaryOf(own),
          };
        });
        return {
          ...paged(rows, input),
          reportRef: 'REP-02',
          behaviorRef: 'Q-02',
          columns: REP02_RESULT_COLUMNS,
          summary: summaryOf(rows),
          groups,
        };
      }),
    exportDocuments: (input: DocExportCommand): DocExportView =>
      track('exportDocuments', () => {
        const format = REP02_EXPORT_FORMATS.find((item) => item.format === input.format);
        if (!format) {
          throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式只支持 XLSX 或 CSV', {});
        }
        return {
          format: format.format,
          fileName: `kb-document-index-status.${format.extension}`,
          mimeType: format.mimeType,
          content: new Uint8Array([1, 2, 3]),
          rowCount: matched(input).length,
        };
      }),
    queryOntologyGraph: (input: GraphQueryCommand = {}): GraphQueryView =>
      track('queryOntologyGraph', () => {
        const joined = joinedGraph(input);
        return {
          ...paged(joined.rows, input),
          reportRef: 'REP-06',
          behaviorRef: 'Q-06',
          columns: REP06_RESULT_COLUMNS,
          supplementColumns: REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
          summary: graphSummary(joined.rows),
          links: joined.links,
        };
      }),
    exportOntologyGraph: (input: GraphExportCommand): GraphExportView =>
      track('exportOntologyGraph', () => {
        const format = REP06_EXPORT_FORMATS.find((item) => item.format === input.format);
        if (!format) {
          throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式仅支持 XLSX 与 CSV', {
            reportRef: 'REP-06',
            attribute: 'format',
            value: input.format,
          });
        }
        const joined = joinedGraph(input);
        return {
          format: format.format,
          fileName: `REP-06-本体对象实例与链接实例.${format.extension}`,
          mimeType: format.mimeType,
          content: new Uint8Array([1, 2, 3]),
          rowCount: joined.rows.length,
          linkRowCount: format.format === 'CSV' ? 0 : joined.links.length,
        };
      }),
    searchKnowledge: (input: KbSearchCommand): KbSearchView =>
      track('searchKnowledge', () => {
        const kb = requireKb(input.kbCode);
        if (kb.kbStatus !== '已启用') {
          throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已启用的知识库可执行检索测试', {});
        }
        if (input.keyword.trim().length === 0) {
          throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, '检索关键词不能为空', {});
        }
        const topK = input.topK ?? DEFAULT_TOP_K;
        const hits: KbSearchHitView[] = chunks
          .filter((chunk) => chunk.kbCode === kb.kbCode && chunk.chunkContent.includes(input.keyword))
          .filter((chunk) => {
            const doc = documents.find((item) => item.docCode === chunk.docCode);
            if (!doc || doc.docStatus !== '已索引') return false;
            return input.docType === undefined || doc.docType === input.docType;
          })
          .slice(0, topK)
          .map((chunk) => {
            const doc = requireDocument(chunk.docCode);
            return {
              chunkCode: chunk.chunkCode,
              chunkSeq: chunk.chunkSeq,
              docCode: doc.docCode,
              docName: doc.docName,
              chunkSummary: chunk.chunkContent,
              score: 1,
              ...(chunk.indexRef === undefined ? {} : { indexRef: chunk.indexRef }),
              evidence: summarizeEvidencePack(
                objectInstances
                  .filter(
                    (object) =>
                      object.kbCode === kb.kbCode &&
                      object.objectStatus === '有效' &&
                      object.sourceChunkCode === chunk.chunkCode,
                  )
                  .map((object) =>
                    evidenceOf('对象实例', object.objectInstanceCode, object.kbCode, objectView(object)),
                  ),
                linkInstances
                  .filter(
                    (link) =>
                      link.kbCode === kb.kbCode &&
                      link.linkStatus === '有效' &&
                      link.sourceChunkCode === chunk.chunkCode,
                  )
                  .map((link) => evidenceOf('链接实例', link.linkInstanceCode, link.kbCode, linkView(link))),
              ),
            };
          });
        const graphEnhanced = input.graphEnhanced === true;
        const graphAvailable = options.graphAvailable ?? false;
        return {
          kbCode: kb.kbCode,
          keyword: input.keyword,
          hits,
          totalHits: hits.length,
          retrievalMode: graphEnhanced && graphAvailable ? '本体图谱增强' : '普通 RAG',
          degraded: graphEnhanced && !graphAvailable,
          ...(graphEnhanced && !graphAvailable ? { degradeReason: GRAPH_PENDING_REASON } : {}),
        };
      }),
  };

  return {
    gateway,
    calls,
    knowledgeBases,
    dataSources,
    documents,
    chunks,
    tasks,
    objectInstances,
    linkInstances,
    extractionTasks,
    voidTasks,
    failOn(method: string, error: Error): void {
      failures.set(method, error);
    },
  };
}

export const KB_FULL_PERMISSIONS = permissionsOfRoles(['ROLE-02', 'ROLE-AUTO-02']);
export const KB_GRAPH_PENDING_REASON = GRAPH_PENDING_REASON;

/** 建库→启用→建源→录入→解析→启用检索的最小可用夹具，返回各实体编码 */
export function seedIndexedKnowledgeBase(fake: FakeKnowledgeGateway, content = '供应商准入要求包含资质证明与质量承诺。') {
  const kb = fake.gateway.saveKnowledgeBase({ kbName: '供应商知识库', ontologyEnabled: '启用' });
  fake.gateway.toggleKnowledgeBase({ kbCode: kb.kbCode, action: '启用' });
  const dataSource = fake.gateway.saveDataSource({
    kbCode: kb.kbCode,
    dataSourceName: '制度文件库',
    accessType: '文件上传',
    accessConfig: 'bucket=kb;token=secret-value',
  });
  const uploaded = fake.gateway.uploadDocument({
    kbCode: kb.kbCode,
    dataSourceCode: dataSource.dataSourceCode,
    docName: '供应商准入制度',
    docType: 'MARKDOWN',
    fileSource: 'upload://supplier.md',
    fileSizeKb: 12,
    content,
  });
  const queued = fake.gateway.triggerParse({ docCode: uploaded.document.docCode });
  const parsed = fake.gateway.runParseTask({ parseTaskId: queued.task.parseTaskId });
  return { kb, dataSource, document: parsed.document, task: parsed.task };
}

/**
 * B-09/B-10 抽取产物的最小夹具：两个对象实例 + 一条有效链接 + 一条待执行抽取任务。
 * 实例编码沿用本替身的 `OBJ-n` / `LNK-n` 风格（真实 Host 用 `OBJ_<base36>` 生成码）。
 */
export function seedOntologyInstances(fake: FakeKnowledgeGateway, kbCode: string, docCode: string) {
  const kb = fake.knowledgeBases.find((item) => item.kbCode === kbCode);
  const modelCode = kb?.ontologyModelCode ?? 'MDL-1';
  const srcCode = `OBJ-${fake.objectInstances.length + 1}`;
  const tgtCode = `OBJ-${fake.objectInstances.length + 2}`;
  const chunkCode = fake.chunks.find((chunk) => chunk.docCode === docCode)?.chunkCode;
  const taskId = `ETASK-${fake.extractionTasks.length + 1}`;
  const provenanceOf = (kind: 'OBJ' | 'LINK', code: string): AboxProvenance => ({
    ontologyReleaseId: 'REL-1',
    ontologyReleaseVersionNo: 'v1.0',
    schemaDigest: 'fake-schema-digest',
    chunkOrdinal: 1,
    sourceCaliber: ABOX_SOURCE_CALIBER_RULE,
    sourceVersion: NOW,
    extractedAt: NOW,
    confidence: ABOX_CONFIDENCE_DETERMINISTIC,
    extractionTaskId: taskId,
    tracePath: `KB:${kbCode} → DOC:${docCode} → CHUNK:${chunkCode ?? '未记录'} → EXT:${taskId} → ${kind}:${code}`,
  });
  const supplier: FakeObjectInstance = {
    objectInstanceCode: srcCode,
    kbCode,
    modelCode,
    modelName: '供应链本体',
    objectTypeKey: 'Supplier',
    canonicalName: 'ACME 供应商',
    objectStatus: '有效',
    attributeValues: '资质等级=A级；合作年限=5',
    sourceDocCode: docCode,
    sourceChunkCode: chunkCode,
    sourceChunkSeq: 1,
    ...provenanceOf('OBJ', srcCode),
  };
  const material: FakeObjectInstance = {
    objectInstanceCode: tgtCode,
    kbCode,
    modelCode,
    modelName: '供应链本体',
    objectTypeKey: 'Material',
    canonicalName: '螺栓',
    objectStatus: '有效',
    attributeValues: '规格=M8；材质=碳钢',
    sourceDocCode: docCode,
    sourceChunkCode: chunkCode,
    sourceChunkSeq: 1,
    ...provenanceOf('OBJ', tgtCode),
  };
  const link: FakeLinkInstance = {
    linkInstanceCode: `LNK-${fake.linkInstances.length + 1}`,
    kbCode,
    linkTypeKey: 'supplies',
    srcObjectInstanceCode: srcCode,
    tgtObjectInstanceCode: tgtCode,
    linkStatus: '有效',
    sourceDocCode: docCode,
    sourceChunkCode: chunkCode,
    sourceChunkSeq: 1,
    ...provenanceOf('LINK', `LNK-${fake.linkInstances.length + 1}`),
  };
  fake.objectInstances.push(supplier, material);
  fake.linkInstances.push(link);
  const task: ExtractionTaskView = {
    extractionTaskId: taskId,
    docCode,
    kbCode,
    modelCode,
    taskStatus: '待执行',
    attemptCount: 0,
    objectCount: 0,
    linkCount: 0,
  };
  fake.extractionTasks.push(task);
  return { objects: [supplier, material], links: [link], task };
}
