import type { ClientActorView, OntologyClientGateway } from './client-gateway.js';
import type { KnowledgeClientGateway } from './knowledge-client-gateway.js';
import type { GovernanceClientGateway } from './governance.js';

/** Host 侧 Typert Remote 命名空间，与 cordis 行 id 无关，由 @Remote 门面的类名决定。 */
export const ONTOLOGY_REMOTE_NAMESPACE = 'ontology';
export const KNOWLEDGE_REMOTE_NAMESPACE = 'knowledgeBase';
export const GOVERNANCE_REMOTE_NAMESPACE = 'governanceObservability';

/**
 * 官方 RemoteResult 的本地最小契约（上游 `@deepseek-ai/dsh-api-remotes/client`）。
 * 成功分支取 value，失败分支取 error；Remote 调用不 reject，故按 ok 分支而非 try/catch。
 */
export type RemoteResultLike<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RemoteFailureLike };

/** 官方 RemoteFailure 的本地最小契约：携带 Host code 与 details 的真实 Error。 */
export interface RemoteFailureLike {
  readonly code: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

type RemoteMethodOf<F> = F extends (...args: infer A) => infer R
  ? (input: NonNullable<A[0]>) => Promise<RemoteResultLike<R>>
  : never;

type RemoteMethodsOf<G> = {
  [K in keyof Omit<G, 'actor'>]: RemoteMethodOf<G[K]>;
};

/**
 * Host @Remote 门面的方法面。严格 Remote 要求具名必填简参，故进程内可选入参在此一律必填；
 * actor 无入参。方法名与既有网关端口逐字一致，便于适配器直接转发。
 */
export interface OntologyRemoteNamespace extends RemoteMethodsOf<OntologyClientGateway> {
  actor(): Promise<RemoteResultLike<ClientActorView>>;
}

export interface KnowledgeRemoteNamespace extends RemoteMethodsOf<KnowledgeClientGateway> {
  actor(): Promise<RemoteResultLike<ClientActorView>>;
}

export interface GovernanceRemoteNamespace extends RemoteMethodsOf<GovernanceClientGateway> {
  actor(): Promise<RemoteResultLike<ClientActorView>>;
}

/** Client ctx.remote 的本地最小契约：声明本仓三个域命名空间与官方挂载/事件面（治理观测可选以兼容旧替身）。 */
export interface ClientRemoteLike {
  readonly ontology: OntologyRemoteNamespace;
  readonly knowledgeBase: KnowledgeRemoteNamespace;
  /** 治理观测命名空间：可选以兼容既有 fake/测试替身，装载治理插件后注入 */
  readonly governanceObservability?: GovernanceRemoteNamespace;
  $mount(contribution: unknown): Promise<() => Promise<void>>;
  $on(event: string, listener: (payload: unknown) => void): () => void;
}

/** 把 Remote 失败折成业务 DomainError 时保留的 Host 原文信息。 */
export interface RemoteFailureInfo {
  readonly code: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export function remoteFailureInfo(error: RemoteFailureLike): RemoteFailureInfo {
  return { code: error.code, message: error.message, details: error.details ?? {} };
}