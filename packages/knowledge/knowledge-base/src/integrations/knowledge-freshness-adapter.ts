import type {
  FreshnessAssetView,
  FreshnessListCommand,
  FreshnessRefreshCommand,
  FreshnessRefreshView,
  FreshnessRunTaskCommand,
  FreshnessRunTaskView,
  FreshnessScanResult,
  KnowledgeFreshnessReadPort,
  KnowledgeFreshnessSnapshot,
  KnowledgeFreshnessSnapshotCommand,
  PagedView,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { KnowledgeApi } from '../api/knowledge-api.js';

/** 治理域跨包消费保鲜数据的默认主体：知识库管理员（经增补台账获得 PERM-GOV-*） */
export const KNOWLEDGE_FRESHNESS_ADAPTER_ACTOR: ActorContext = {
  actorId: 'governance-host',
  roles: ['ROLE-02'],
};

/**
 * KnowledgeFreshnessReadPort 的 D2 实现（工单 10012 §4.1，C-03：跨域只经 contracts 端口）。
 * 治理包只拿到本适配器，不直接 import 知识库仓储或内部服务。
 */
export class KnowledgeFreshnessAdapter implements KnowledgeFreshnessReadPort {
  constructor(
    private readonly api: KnowledgeApi,
    private readonly actor: ActorContext = KNOWLEDGE_FRESHNESS_ADAPTER_ACTOR,
  ) {}

  snapshot(input?: KnowledgeFreshnessSnapshotCommand): KnowledgeFreshnessSnapshot {
    return this.api.getFreshnessSnapshot(this.actor, input ?? {});
  }

  listAssets(input: FreshnessListCommand): PagedView<FreshnessAssetView> {
    return this.api.listFreshnessAssets(this.actor, input);
  }

  scan(input: { readonly now?: string }): FreshnessScanResult {
    return this.api.scanFreshness(this.actor, input);
  }

  refresh(input: FreshnessRefreshCommand): FreshnessRefreshView {
    return this.api.refreshFreshness(this.actor, input);
  }

  runRefreshTasks(input: FreshnessRunTaskCommand): FreshnessRunTaskView {
    return this.api.runRefreshTasks(this.actor, input);
  }
}
