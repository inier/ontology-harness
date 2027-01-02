import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MemoryPluginStore, type PluginStore } from './repository.js';
import type { PluginActivationRecord } from '../models/plugin-activation.js';
import type { PluginBundleRecord } from '../models/plugin-bundle.js';
import type { PluginPackageRecord } from '../models/plugin-package.js';

export const DEFAULT_PLUGIN_DATA_FILE = 'data/plugin-extension.json';

interface PersistedShape {
  packages: PluginPackageRecord[];
  bundles: PluginBundleRecord[];
  activations: PluginActivationRecord[];
}

/**
 * JSON 文件适配器：零原生依赖，事务成功后原子写盘（临时文件 + rename）。
 * 所有服务操作都在 transaction 内执行，因此落盘时机与事务边界一致。
 */
export class JsonFilePluginStore extends MemoryPluginStore {
  readonly filePath: string;

  constructor(filePath: string = DEFAULT_PLUGIN_DATA_FILE) {
    super();
    this.filePath = resolve(filePath);
    this.load();
  }

  override transaction<R>(work: (uow: PluginStore) => R): R {
    const result = super.transaction(work);
    this.flush();
    return result;
  }

  flush(): void {
    const payload: PersistedShape = {
      packages: this.packages.listAll(),
      bundles: this.bundles.listAll(),
      activations: this.activations.listAll(),
    };
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    renameSync(tempPath, this.filePath);
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    const raw = readFileSync(this.filePath, 'utf8');
    if (raw.trim().length === 0) return;
    const parsed = JSON.parse(raw) as Partial<PersistedShape>;
    this.packages.replaceAll(parsed.packages ?? []);
    this.bundles.replaceAll(parsed.bundles ?? []);
    this.activations.replaceAll(parsed.activations ?? []);
  }
}

export function createJsonFilePluginStore(filePath: string = DEFAULT_PLUGIN_DATA_FILE): JsonFilePluginStore {
  return new JsonFilePluginStore(filePath);
}
