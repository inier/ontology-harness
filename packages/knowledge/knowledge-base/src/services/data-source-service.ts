import {
  ACCESS_TYPES,
  DomainError,
  ERROR_CODES,
  createBaseRecord,
  touchRecord,
  type KnowledgeDataSourceView,
  type PagedView,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  DataSourceListInput,
  DataSourceRefInput,
  SaveDataSourceInput,
  ToggleDataSourceInput,
} from '../dtos/index.js';
import {
  SYNCABLE_ACCESS_TYPES,
  type KnowledgeDataSourceRecord,
} from '../models/knowledge-data-source.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { CredentialCipher } from '../contracts/credential-cipher.js';
import type { DataSourceProvider } from '../contracts/data-source-provider.js';
import { maskAccessConfig } from '../integrations/credential-mask.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv20 } from '../rules/invariants.js';
import { throwIfViolations } from '../rules/types.js';
import { DocumentService, recomputeKbCounts } from './document-service.js';
import {
  contextOf,
  dataSourcesOfKb,
  normalizePage,
  nowOf,
  paginate,
  requireDataSource,
  requireKb,
  requireNonEmpty,
  uniqueCode,
} from './support.js';

export interface SyncDataSourceResult {
  dataSource: KnowledgeDataSourceRecord;
  ingestedDocuments: KnowledgeDocumentRecord[];
  documentCount: number;
}

/** FUNC-33 登记/维护知识数据源、FUNC-34 触发同步（同步内联 B-13 文档入库） */
export class DataSourceService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly cipher: CredentialCipher,
    private readonly provider: DataSourceProvider,
  ) {}

  saveDataSource(actor: ActorContext, input: SaveDataSourceInput): KnowledgeDataSourceRecord {
    const kb = requireKb(this.store, input.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已作废的知识库不允许维护数据源', {
        behaviorRef: 'FUNC-33',
        kbCode: kb.kbCode,
      });
    }
    const dataSourceName = requireNonEmpty(input.dataSourceName, '数据源名称不能为空', 'dataSourceName');
    if (!ACCESS_TYPES.includes(input.accessType)) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '接入类型不在允许范围内', {
        attribute: 'accessType',
        value: input.accessType,
      });
    }
    const existing =
      input.dataSourceCode === undefined ? undefined : requireDataSource(this.store, input.dataSourceCode);
    if (existing !== undefined && existing.kbCode !== kb.kbCode) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '数据源不属于该知识库', {
        behaviorRef: 'FUNC-33',
        dataSourceCode: existing.dataSourceCode,
        kbCode: kb.kbCode,
      });
    }
    throwIfViolations(
      checkInv20(dataSourcesOfKb(this.store, kb.kbCode), kb.kbCode, dataSourceName, input.dataSourceCode),
    );
    const ctx = contextOf(actor);

    if (existing === undefined) {
      const accessConfig = requireNonEmpty(input.accessConfig, '接入配置不能为空', 'accessConfig');
      const record: KnowledgeDataSourceRecord = {
        ...createBaseRecord(ctx, 'ds'),
        dataSourceCode: uniqueCode('DS', this.store.dataSources.listAll().map((item) => item.dataSourceCode)),
        kbCode: kb.kbCode,
        dataSourceName,
        accessType: input.accessType,
        accessConfigCipher: this.cipher.encrypt(accessConfig),
        enabledStatus: input.enabledStatus ?? '启用',
        remark: input.remark,
      };
      return this.store.dataSources.insert(record);
    }

    // 维护不级联已入库文档（yaml FUNC-33 后置）；省略 accessConfig 表示保留原凭据
    return this.store.dataSources.update(
      touchRecord(
        {
          ...existing,
          dataSourceName,
          accessType: input.accessType,
          accessConfigCipher:
            input.accessConfig === undefined
              ? existing.accessConfigCipher
              : this.cipher.encrypt(requireNonEmpty(input.accessConfig, '接入配置不能为空', 'accessConfig')),
          enabledStatus: input.enabledStatus ?? existing.enabledStatus,
          remark: input.remark,
        },
        ctx,
      ),
    );
  }

  toggleDataSource(actor: ActorContext, input: ToggleDataSourceInput): KnowledgeDataSourceRecord {
    const dataSource = requireDataSource(this.store, input.dataSourceCode);
    const kb = requireKb(this.store, dataSource.kbCode);
    if (kb.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已作废的知识库不允许维护数据源', {
        behaviorRef: 'FUNC-33',
        kbCode: kb.kbCode,
      });
    }
    return this.store.dataSources.update(
      touchRecord(
        { ...dataSource, enabledStatus: input.action === '启用' ? '启用' : '停用' },
        contextOf(actor),
      ),
    );
  }

  /** FUNC-34 → B-13：拉取远端文档并入库，回填 lastSyncTime */
  syncDataSource(actor: ActorContext, input: DataSourceRefInput): SyncDataSourceResult {
    const dataSource = requireDataSource(this.store, input.dataSourceCode);
    if (dataSource.enabledStatus !== '启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '数据源未启用，不能触发同步', {
        behaviorRef: 'FUNC-34',
        dataSourceCode: dataSource.dataSourceCode,
        enabledStatus: dataSource.enabledStatus,
      });
    }
    if (!SYNCABLE_ACCESS_TYPES.includes(dataSource.accessType)) {
      throw new DomainError(ERROR_CODES.ACCESS_TYPE_UNSUPPORTED, '仅 API 拉取与对象存储支持触发同步', {
        behaviorRef: 'FUNC-34',
        dataSourceCode: dataSource.dataSourceCode,
        accessType: dataSource.accessType,
      });
    }
    const accessConfig = this.cipher.decrypt(dataSource.accessConfigCipher);
    const remoteDocuments = this.provider.pull({
      dataSourceCode: dataSource.dataSourceCode,
      accessType: dataSource.accessType,
      accessConfig,
      lastSyncTime: dataSource.lastSyncTime,
    });
    const ingestedDocuments = new DocumentService(this.store, this.cipher).ingestRemoteDocuments(
      actor,
      dataSource,
      remoteDocuments,
    );
    const kb = recomputeKbCounts(this.store, dataSource.kbCode);
    const updated = this.store.dataSources.update(
      touchRecord({ ...dataSource, lastSyncTime: nowOf(actor) }, contextOf(actor)),
    );
    return { dataSource: updated, ingestedDocuments, documentCount: kb.documentCount };
  }

  listDataSources(input: DataSourceListInput = {}): PagedView<KnowledgeDataSourceView> {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'FUNC-33' });
    const rows = this.store.dataSources
      .list()
      .filter((item) => input.kbCode === undefined || item.kbCode === input.kbCode)
      .filter((item) => input.accessType === undefined || item.accessType === input.accessType)
      .filter((item) => input.enabledStatus === undefined || item.enabledStatus === input.enabledStatus)
      .sort((left, right) => left.dataSourceCode.localeCompare(right.dataSourceCode))
      .map((item) => this.toView(item));
    return paginate(rows, page, pageSize);
  }

  toView(record: KnowledgeDataSourceRecord): KnowledgeDataSourceView {
    const kb = this.store.knowledgeBases.list().find((item) => item.kbCode === record.kbCode);
    return {
      dataSourceCode: record.dataSourceCode,
      kbCode: record.kbCode,
      kbName: kb?.kbName ?? '',
      dataSourceName: record.dataSourceName,
      accessType: record.accessType,
      accessConfigMasked: maskAccessConfig(this.cipher.decrypt(record.accessConfigCipher)),
      enabledStatus: record.enabledStatus,
      lastSyncTime: record.lastSyncTime,
      remark: record.remark,
    };
  }
}
