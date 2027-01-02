import type { KnowledgeClientGateway } from './knowledge-client-gateway.js';
import type { GovernanceClientGateway } from './governance.js';
import type { OntologyClientGateway } from './client-gateway.js';

/** 传输无关的返回值：进程内适配器同步返回，浏览器 Remote 适配器返回 Promise。 */
export type Awaitable<T> = T | Promise<T>;

type Awaitify<F> = F extends (...args: infer A) => infer R ? (...args: A) => Awaitable<R> : F;
type Promisify<F> = F extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : F;

/**
 * 控制器依赖的端口。既有同步契约 OntologyClientGateway 与异步实现都可赋值给它，
 * 因此 Host 进程内适配器、fake 网关与离线 demo 无需改动。
 */
export type OntologyClientGatewayPort = {
  [K in keyof OntologyClientGateway]: Awaitify<OntologyClientGateway[K]>;
};

/** 浏览器 Typert Remote 适配器的返回形状：除 actor 外全部方法异步。 */
export type AsyncOntologyClientGateway = {
  [K in keyof OntologyClientGateway]: Promisify<OntologyClientGateway[K]>;
};

export type KnowledgeClientGatewayPort = {
  [K in keyof KnowledgeClientGateway]: Awaitify<KnowledgeClientGateway[K]>;
};

export type AsyncKnowledgeClientGateway = {
  [K in keyof KnowledgeClientGateway]: Promisify<KnowledgeClientGateway[K]>;
};

export type GovernanceClientGatewayPort = {
  [K in keyof GovernanceClientGateway]: Awaitify<GovernanceClientGateway[K]>;
};

export type AsyncGovernanceClientGateway = {
  [K in keyof GovernanceClientGateway]: Promisify<GovernanceClientGateway[K]>;
};