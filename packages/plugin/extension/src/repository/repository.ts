import { DomainError, ERROR_CODES, type BaseRecord } from '@ontology-harness/contracts';
import type { PluginActivationRecord } from '../models/plugin-activation.js';
import type { PluginBundleRecord } from '../models/plugin-bundle.js';
import type { PluginPackageRecord } from '../models/plugin-package.js';

/** 仓储接口：零原生依赖，便于后续替换 SQLite（工单架构约束 7） */
export interface Repository<T extends BaseRecord> {
  insert(record: T): T;
  update(record: T): T;
  get(id: string): T | undefined;
  /** 只返回 flag=0 的有效记录 */
  list(): T[];
  /** 含逻辑删除记录，供快照/回滚与审计使用 */
  listAll(): T[];
  replaceAll(records: readonly T[]): void;
}

export interface PluginStore {
  readonly packages: Repository<PluginPackageRecord>;
  readonly bundles: Repository<PluginBundleRecord>;
  readonly activations: Repository<PluginActivationRecord>;
  /** 强一致工作单元：同聚合联动失败整体回滚（工单架构约束 4） */
  transaction<R>(work: (uow: PluginStore) => R): R;
}

export class MemoryRepository<T extends BaseRecord> implements Repository<T> {
  private records: T[] = [];

  insert(record: T): T {
    this.records.push(structuredClone(record));
    return record;
  }

  update(record: T): T {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index < 0) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '待更新的业务记录不存在', { id: record.id });
    }
    this.records[index] = structuredClone(record);
    return record;
  }

  get(id: string): T | undefined {
    const found = this.records.find((item) => item.id === id);
    return found ? structuredClone(found) : undefined;
  }

  list(): T[] {
    return structuredClone(this.records.filter((item) => item.flag === 0));
  }

  listAll(): T[] {
    return structuredClone(this.records);
  }

  replaceAll(records: readonly T[]): void {
    this.records = structuredClone(records) as T[];
  }
}

interface StoreSnapshot {
  packages: PluginPackageRecord[];
  bundles: PluginBundleRecord[];
  activations: PluginActivationRecord[];
}

export class MemoryPluginStore implements PluginStore {
  readonly packages = new MemoryRepository<PluginPackageRecord>();
  readonly bundles = new MemoryRepository<PluginBundleRecord>();
  readonly activations = new MemoryRepository<PluginActivationRecord>();

  transaction<R>(work: (uow: PluginStore) => R): R {
    const snapshot = this.snapshot();
    try {
      return work(this);
    } catch (error) {
      this.restore(snapshot);
      throw error;
    }
  }

  protected snapshot(): StoreSnapshot {
    return {
      packages: this.packages.listAll(),
      bundles: this.bundles.listAll(),
      activations: this.activations.listAll(),
    };
  }

  protected restore(snapshot: StoreSnapshot): void {
    this.packages.replaceAll(snapshot.packages);
    this.bundles.replaceAll(snapshot.bundles);
    this.activations.replaceAll(snapshot.activations);
  }
}

export function createMemoryPluginStore(): MemoryPluginStore {
  return new MemoryPluginStore();
}
