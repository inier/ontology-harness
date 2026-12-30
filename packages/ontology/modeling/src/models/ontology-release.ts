import {
  DomainError,
  ERROR_CODES,
  type BaseRecord,
  type ReleaseStatus,
} from '@ontology-harness/contracts';

/** AGG-ONTOLOGY-RELEASE（yaml/m1 L212~L264）：不可变版本快照 */
export interface OntologyReleaseRecord extends BaseRecord {
  releaseCode: string;
  modelCode: string;
  releaseVersionNo: string;
  versionSnapshot: string;
  releaseNote?: string;
  releaseTime: string;
  releaseStatus: ReleaseStatus;
}

/** 状态机 3.4.1：可用→已停用/已归档；已停用→已归档；不可恢复为可用 */
export const RELEASE_TRANSITIONS: Readonly<Record<ReleaseStatus, readonly ReleaseStatus[]>> = {
  可用: ['已停用', '已归档'],
  已停用: ['已归档'],
  已归档: [],
};

export function assertReleaseTransition(
  from: ReleaseStatus,
  to: ReleaseStatus,
  behaviorRef: string,
): void {
  if (!RELEASE_TRANSITIONS[from].includes(to)) {
    throw new DomainError(
      ERROR_CODES.INVALID_STATE_TRANSITION,
      `本体发布版本不允许从「${from}」迁移到「${to}」`,
      { aggregate: 'AGG-ONTOLOGY-RELEASE', behaviorRef, from, to },
    );
  }
}

/** 发布版本只允许下线/归档，不允许物理或逻辑删除（需求 3.4 删除策略） */
export function assertReleaseNotDeleted(release: OntologyReleaseRecord): void {
  if (release.flag !== 0) {
    throw new DomainError(
      ERROR_CODES.PRECONDITION_FAILED,
      '本体发布版本不允许删除，只能下线或归档',
      { aggregate: 'AGG-ONTOLOGY-RELEASE', releaseCode: release.releaseCode },
    );
  }
}