import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { CorrectionMemoryRecord } from '../models/correction-memory.js';
import { MemoryGovernanceStore, type GovernanceStore } from './repository.js';

export const DEFAULT_GOVERNANCE_DATA_FILE = 'data/governance-observability.json';

interface PersistedShape {
  correctionMemories: CorrectionMemoryRecord[];
}

/**
 * JSON 文件适配器：零原生依赖，事务成功后原子写盘（临时文件 + rename）。
 */
export class JsonFileGovernanceStore extends MemoryGovernanceStore {
  readonly filePath: string;

  constructor(filePath: string = DEFAULT_GOVERNANCE_DATA_FILE) {
    super();
    this.filePath = resolve(filePath);
    this.load();
  }

  override transaction<R>(work: (uow: GovernanceStore) => R): R {
    const result = super.transaction(work);
    this.flush();
    return result;
  }

  flush(): void {
    const payload: PersistedShape = {
      correctionMemories: this.correctionMemories.listAll(),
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
    this.correctionMemories.replaceAll(parsed.correctionMemories ?? []);
  }
}

export function createJsonFileGovernanceStore(
  filePath: string = DEFAULT_GOVERNANCE_DATA_FILE,
): JsonFileGovernanceStore {
  return new JsonFileGovernanceStore(filePath);
}
