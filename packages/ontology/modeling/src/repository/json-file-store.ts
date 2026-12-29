import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MemoryOntologyStore, type OntologyStore } from './repository.js';
import type { OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyValidationRecord } from '../models/ontology-validation.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { SemanticEntryRecord } from '../models/semantic-entry.js';

export const DEFAULT_DATA_FILE = 'data/ontology-harness.json';

interface PersistedShape {
  models: OntologyModelRecord[];
  validations: OntologyValidationRecord[];
  releases: OntologyReleaseRecord[];
  entries: SemanticEntryRecord[];
}

/**
 * JSON 文件适配器：零原生依赖，事务成功后原子写盘（临时文件 + rename）。
 * 所有服务操作都在 transaction 内执行，因此落盘时机与事务边界一致。
 */
export class JsonFileOntologyStore extends MemoryOntologyStore {
  readonly filePath: string;

  constructor(filePath: string = DEFAULT_DATA_FILE) {
    super();
    this.filePath = resolve(filePath);
    this.load();
  }

  override transaction<R>(work: (uow: OntologyStore) => R): R {
    const result = super.transaction(work);
    this.flush();
    return result;
  }

  flush(): void {
    const payload: PersistedShape = {
      models: this.models.listAll(),
      validations: this.validations.listAll(),
      releases: this.releases.listAll(),
      entries: this.entries.listAll(),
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
    this.models.replaceAll(parsed.models ?? []);
    this.validations.replaceAll(parsed.validations ?? []);
    this.releases.replaceAll(parsed.releases ?? []);
    this.entries.replaceAll(parsed.entries ?? []);
  }
}

export function createJsonFileStore(filePath: string = DEFAULT_DATA_FILE): JsonFileOntologyStore {
  return new JsonFileOntologyStore(filePath);
}