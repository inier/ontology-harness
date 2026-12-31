/**
 * 技能目录变更信号：服务层每次成功提交写事务后 notify()，
 * provider 注册侧把订阅转成上游 `control.invalidate()`，由宿主失效缓存并广播 `skills/change`。
 * 平台不自建技能运行时，也不自行广播 DSH 事件。
 */
export interface SkillCatalogSignal {
  readonly revision: number;
  subscribe(listener: () => void): () => void;
  notify(): void;
}

class CatalogSignal implements SkillCatalogSignal {
  private readonly listeners = new Set<() => void>();
  private currentRevision = 0;

  get revision(): number {
    return this.currentRevision;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    this.currentRevision += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

export function createSkillCatalogSignal(): SkillCatalogSignal {
  return new CatalogSignal();
}