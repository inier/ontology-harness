import {
  DomainError,
  ERROR_CODES,
  GOVERNANCE_REMOTE_NAMESPACE,
  remoteFailureInfo,
  type AsyncGovernanceClientGateway,
  type ClientRemoteLike,
  type RemoteFailureLike,
  type RemoteResultLike,
} from '@ontology-harness/contracts';

function toDomainError(error: RemoteFailureLike): DomainError {
  const info = remoteFailureInfo(error);
  return new DomainError(info.code, info.message, info.details);
}

function unwrap<T>(result: RemoteResultLike<T>): T {
  if (!result.ok) throw toDomainError(result.error);
  return result.value;
}

export async function createGovernanceRemoteGateway(
  remote: ClientRemoteLike,
): Promise<AsyncGovernanceClientGateway> {
  const ns = remote.governanceObservability;
  if (ns === undefined) {
    throw new DomainError(
      ERROR_CODES.PRECONDITION_FAILED,
      `治理观测 Remote 命名空间尚未就绪：remote:${GOVERNANCE_REMOTE_NAMESPACE}`,
      { namespace: GOVERNANCE_REMOTE_NAMESPACE },
    );
  }
  const actor = unwrap(await ns.actor());
  return {
    actor,
    getGovernanceDashboard: async (input) => unwrap(await ns.getGovernanceDashboard(input ?? {})),
    listFreshnessAssets: async (input) => unwrap(await ns.listFreshnessAssets(input ?? {})),
    scanFreshness: async (input) => unwrap(await ns.scanFreshness(input ?? {})),
    refreshFreshness: async (input) => unwrap(await ns.refreshFreshness(input)),
    runRefreshTasks: async (input) => unwrap(await ns.runRefreshTasks(input ?? {})),
    listCorrectionMemories: async (input) => unwrap(await ns.listCorrectionMemories(input ?? {})),
    saveCorrectionMemory: async (input) => unwrap(await ns.saveCorrectionMemory(input)),
    voidCorrectionMemory: async (input) => unwrap(await ns.voidCorrectionMemory(input)),
    reuseCorrectionMemory: async (input) => unwrap(await ns.reuseCorrectionMemory(input)),
    exportGovernanceReport: async (input) => unwrap(await ns.exportGovernanceReport(input)),
  };
}
