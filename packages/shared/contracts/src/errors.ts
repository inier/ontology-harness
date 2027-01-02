/** 统一错误结构：code / message / details（工单架构约束 5） */
export interface DomainErrorDetails {
  readonly [key: string]: unknown;
}

export const ERROR_CODES = {
  REF_01: 'REF_01_VIOLATION',
  REF_02: 'REF_02_VIOLATION',
  REF_03: 'REF_03_VIOLATION',
  INV_01: 'INV_01_VIOLATION',
  INV_02: 'INV_02_VIOLATION',
  INV_03: 'INV_03_VIOLATION',
  INV_04: 'INV_04_VIOLATION',
  INV_05: 'INV_05_VIOLATION',
  INV_06: 'INV_06_VIOLATION',
  INV_16: 'INV_16_VIOLATION',
  INV_17: 'INV_17_VIOLATION',
  REF_04: 'REF_04_VIOLATION',
  REF_05: 'REF_05_VIOLATION',
  REF_06: 'REF_06_VIOLATION',
  REF_07: 'REF_07_VIOLATION',
  REF_08: 'REF_08_VIOLATION',
  REF_09: 'REF_09_VIOLATION',
  INV_07: 'INV_07_VIOLATION',
  INV_08: 'INV_08_VIOLATION',
  INV_09: 'INV_09_VIOLATION',
  INV_10: 'INV_10_VIOLATION',
  INV_20: 'INV_20_VIOLATION',
  INV_18: 'INV_18_VIOLATION',
  INV_19: 'INV_19_VIOLATION',
  R06: 'R06_NOT_PASSED',
  R01: 'R01_NOT_PASSED',
  R02: 'R02_NOT_PASSED',
  REF_10: 'REF_10_VIOLATION',
  REF_11: 'REF_11_VIOLATION',
  INV_11: 'INV_11_VIOLATION',
  INV_12: 'INV_12_VIOLATION',
  R05: 'R05_NOT_PASSED',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  PRECONDITION_FAILED: 'PRECONDITION_FAILED',
  REQUIRED_FIELD_MISSING: 'REQUIRED_FIELD_MISSING',
  DUPLICATE_CODE: 'DUPLICATE_CODE',
  NOT_FOUND: 'NOT_FOUND',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  INVALID_YAML: 'INVALID_YAML',
  INVALID_QUERY_PARAM: 'INVALID_QUERY_PARAM',
  /** 解析/索引/检索 provider 不可用或调用失败（B-07 失败分支、检索降级） */
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  /** 数据源凭据缺失或无法解密 */
  CREDENTIAL_INVALID: 'CREDENTIAL_INVALID',
  /** API 推送接入的 ingest key 校验失败 */
  INGEST_KEY_INVALID: 'INGEST_KEY_INVALID',
  /** 不支持的接入方式（FUNC-34 仅支持 API 拉取/对象存储） */
  ACCESS_TYPE_UNSUPPORTED: 'ACCESS_TYPE_UNSUPPORTED',
  /** 技能标识不符合 DSH kebab-case 语法（ctx.skills 名称语法） */
  SKILL_NAME_INVALID: 'SKILL_NAME_INVALID',
  /** 技能描述超出 DSH 目录描述长度上限（catalogDescriptionMaxLength，默认 500） */
  SKILL_DESCRIPTION_TOO_LONG: 'SKILL_DESCRIPTION_TOO_LONG',
  /** 技能包内容不符合 DSH 技能格式（<name>/SKILL.md 或 <name>.md 的 frontmatter + 正文） */
  INVALID_SKILL_FORMAT: 'INVALID_SKILL_FORMAT',
  /** DSH plugin-manager 桥接端口不可用或调用失败 */
  PLUGIN_MANAGER_UNAVAILABLE: 'PLUGIN_MANAGER_UNAVAILABLE',
  /** 插件包未安装或兼容状态不为「兼容」，不允许启用/停用（FUNC-25 前置） */
  PLUGIN_INCOMPATIBLE: 'PLUGIN_INCOMPATIBLE',
  /** 组合包安装失败（PluginManagerPort.installBundle 失败） */
  PLUGIN_BUNDLE_INSTALL_FAILED: 'PLUGIN_BUNDLE_INSTALL_FAILED',
  /** 组合包未安装，不允许卸载或刷新插件投影（FUNC-24 前置） */
  PLUGIN_BUNDLE_NOT_INSTALLED: 'PLUGIN_BUNDLE_NOT_INSTALLED',
  /* ===== SUPP-D1-EVO 本体演化治理与运行时制品 ===== */
  /** EVO-01：supersededBy 指向不存在/跨模型/跨类型/自身的元素 */
  EVOLUTION_REF_INVALID: 'EVOLUTION_REF_INVALID',
  /** EVO-02：替代关系成环 */
  EVOLUTION_CYCLE: 'EVOLUTION_CYCLE',
  /** EVO-03：别名为空、与自身标识相同或与其他元素标识/别名冲突 */
  EVOLUTION_ALIAS_INVALID: 'EVOLUTION_ALIAS_INVALID',
  /** 制品只能从「已发布且可用」版本编译：草稿或不可用版本拒绝 */
  ARTIFACT_RELEASE_UNAVAILABLE: 'ARTIFACT_RELEASE_UNAVAILABLE',
  /** 制品内容与摘要不一致（冻结快照被篡改或编译口径漂移） */
  ARTIFACT_DIGEST_MISMATCH: 'ARTIFACT_DIGEST_MISMATCH',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export class DomainError extends Error {
  readonly code: string;
  readonly details: DomainErrorDetails;

  constructor(code: string, message: string, details: DomainErrorDetails = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }

  toJSON(): { code: string; message: string; details: DomainErrorDetails } {
    return { code: this.code, message: this.message, details: this.details };
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
