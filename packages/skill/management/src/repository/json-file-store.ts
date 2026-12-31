import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MemorySkillStore, type SkillStore } from './repository.js';
import type { SkillRecord } from '../models/skill.js';
import type { SkillSourceRecord } from '../models/skill-source.js';
import type { SkillVersionRecord } from '../models/skill-version.js';

export const DEFAULT_SKILL_DATA_FILE = 'data/skill-management.json';

interface PersistedShape {
  skills: SkillRecord[];
  sources: SkillSourceRecord[];
  versions: SkillVersionRecord[];
}

/**
 * JSON 文件适配器：零原生依赖，事务成功后原子写盘（临时文件 + rename）。
 * 所有服务操作都在 transaction 内执行，因此落盘时机与事务边界一致。
 */
export class JsonFileSkillStore extends MemorySkillStore {
  readonly filePath: string;

  constructor(filePath: string = DEFAULT_SKILL_DATA_FILE) {
    super();
    this.filePath = resolve(filePath);
    this.load();
  }

  override transaction<R>(work: (uow: SkillStore) => R): R {
    const result = super.transaction(work);
    this.flush();
    return result;
  }

  flush(): void {
    const payload: PersistedShape = {
      skills: this.skills.listAll(),
      sources: this.sources.listAll(),
      versions: this.versions.listAll(),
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
    this.skills.replaceAll(parsed.skills ?? []);
    this.sources.replaceAll(parsed.sources ?? []);
    this.versions.replaceAll(parsed.versions ?? []);
  }
}

export function createJsonFileSkillStore(filePath: string = DEFAULT_SKILL_DATA_FILE): JsonFileSkillStore {
  return new JsonFileSkillStore(filePath);
}