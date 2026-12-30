import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_ENABLED_DEFAULT,
  REP02_EXPORT_FORMATS,
  REP02_RESULT_COLUMNS,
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
  type KbListCommand,
  type KbRefCommand,
  type KbSearchCommand,
  type KbSearchHitView,
  type KbSearchView,
  type KnowledgeBaseView,
  type KnowledgeClientGateway,
  type KnowledgeDataSourceView,
  type KnowledgeDocumentView,
  type PageCommand,
  type ParseDocumentView,
  type ParseTaskView,
  type PushDocumentCommand,
  type Rep02KbGroupSummary,
  type Rep02Row,
  type Rep02Summary,
  type RunParseTaskCommand,
  type SaveDataSourceCommand,
  type SaveKnowledgeBaseCommand,
  type SyncDataSourceView,
  type ToggleDataSourceCommand,
  type ToggleKnowledgeBaseCommand,
  type ToggleKnowledgeBaseView,
  type TriggerParseView,
  type UploadDocumentCommand,
  type UploadDocumentView,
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
}

export interface FakeKnowledgeGateway {
  readonly gateway: KnowledgeClientGateway;
  readonly calls: string[];
  readonly knowledgeBases: KnowledgeBaseView[];
  readonly dataSources: KnowledgeDataSourceView[];
  readonly documents: KnowledgeDocumentView[];
  readonly chunks: DocumentChunkView[];
  readonly tasks: ParseTaskView[];
  failOn(method: string, error: Error): void;
}

const NOW = '2026-01-01T00:00:00.000Z';
const GRAPH_PENDING_REASON = '本体图谱增强检索属 Slice 4，当前不可用，已降级普通 RAG';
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
  const cipherTexts = new Map<string, string>();
  const contents = new Map<string, string>();
  const roles = options.roles ?? ['ROLE-02', 'ROLE-AUTO-02'];
  const now = options.now ?? NOW;
  const failureMarker = options.parseFailureMarker ?? '解析失败样本';
  let kbSeq = 0;
  let dsSeq = 0;
  let docSeq = 0;
  let taskSeq = 0;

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

  function recomputeKb(kbCode: string): KnowledgeBaseView {
    const own = documents.filter((doc) => doc.kbCode === kbCode);
    return replaceKb({
      ...requireKb(kbCode),
      documentCount: own.length,
      indexedDocumentCount: own.filter((doc) => doc.docStatus === '已索引').length,
      updatedAt: now,
    });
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