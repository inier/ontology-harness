import { FLAG_ACTIVE, FLAG_DELETED } from './enums.js';

/** 业务记录默认字段（工单架构约束 3） */
export interface BaseRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  /** flag=0 有效，逻辑删除置 1 */
  flag: number;
}

export interface RecordContext {
  actorId: string;
  now?: string;
}

let idSequence = 0;

function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSequence.toString(36)}`;
}

/** 生成业务编码；唯一性由调用方在聚合内校验（INV-01/INV-04/INV-06 等） */
export function generateCode(prefix: string): string {
  return nextId(prefix);
}

export function createBaseRecord(ctx: RecordContext, prefix = 'rec'): BaseRecord {
  const now = ctx.now ?? new Date().toISOString();
  const id = nextId(prefix);
  return {
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.actorId,
    updatedBy: ctx.actorId,
    flag: FLAG_ACTIVE,
  };
}

export function touchRecord<T extends BaseRecord>(record: T, ctx: RecordContext): T {
  return {
    ...record,
    updatedAt: ctx.now ?? new Date().toISOString(),
    updatedBy: ctx.actorId,
  };
}

export function markDeleted<T extends BaseRecord>(record: T, ctx: RecordContext): T {
  return { ...touchRecord(record, ctx), flag: FLAG_DELETED };
}

export function isActive(record: BaseRecord): boolean {
  return record.flag === FLAG_ACTIVE;
}