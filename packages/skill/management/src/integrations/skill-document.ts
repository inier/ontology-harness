import {
  DomainError,
  ERROR_CODES,
  toDshInvocationPolicy,
  type InvocationPolicy,
  type SkillInvocationPolicyLike,
} from '@ontology-harness/contracts';

/**
 * DSH 技能文件（frontmatter + Markdown 正文）的解析与规范化渲染。
 *
 * 口径对齐 `@deepseek-ai/dsh-skill-filesystem@0.4.0-rc.2`：
 *   - frontmatter 以单独一行 `---` 开始与结束；调用策略键为
 *     `disable-model-invocation`（true ⇒ modelInvocable=false）与 `user-invocable`（false ⇒ userInvocable=false）
 *   - 旧版键 `disableModelInvocation` / `modelInvocable` / `userInvocable` 被上游拒绝，这里同样拒绝
 *   - 布尔取值接受 true/false、1/0、'1'/'0'、yes/no、on/off（大小写不敏感）
 * 差异（README 显式登记）：上游要求文件必须带 frontmatter 且含 name/description，缺失即忽略；
 * 本平台允许导入纯 Markdown 正文，入库时由 renderSkillDocument 补齐 frontmatter，
 * 因此落库内容始终是上游可识别的合法技能文件。
 */

const FRONTMATTER_DELIMITER = '---';

const LEGACY_INVOCATION_KEYS: Readonly<Record<string, string>> = {
  disableModelInvocation: 'disable-model-invocation',
  modelInvocable: 'disable-model-invocation',
  userInvocable: 'user-invocable',
};

const KNOWN_KEYS = new Set([
  'name',
  'description',
  'whenToUse',
  'disable-model-invocation',
  'user-invocable',
]);

export interface ParsedSkillDocument {
  readonly name?: string;
  readonly description?: string;
  readonly whenToUse?: string;
  /** 缺省即上游默认：模型与用户均可调用 */
  readonly invocation: SkillInvocationPolicyLike;
  /** 未识别的 frontmatter 行逐字保留，渲染时原样写回，避免丢失导入方自带的元数据 */
  readonly extraFrontmatterLines: readonly string[];
  readonly body: string;
}

export interface SkillDocumentInput {
  readonly name: string;
  readonly description: string;
  readonly whenToUse?: string | undefined;
  readonly invocation: SkillInvocationPolicyLike;
  readonly extraFrontmatterLines?: readonly string[] | undefined;
  readonly body: string;
}

function formatError(message: string, details: Record<string, unknown>): DomainError {
  return new DomainError(ERROR_CODES.INVALID_SKILL_FORMAT, message, details);
}

function frontmatterBoolean(key: string, value: string): boolean {
  const normalized = value.toLowerCase();
  if (value === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') return true;
  if (value === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') return false;
  throw formatError(`技能文件 frontmatter 键「${key}」必须是布尔值`, { key, value });
}

function unquote(value: string): string {
  if (value.length >= 2 && (value.startsWith('"') || value.startsWith("'"))) {
    const quote = value.charAt(0);
    if (value.endsWith(quote)) {
      const inner = value.slice(1, -1);
      return quote === '"' ? inner.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner;
    }
  }
  return value;
}

function splitFrontmatter(raw: string): { lines: string[]; body: string } | undefined {
  const text = raw.replace(/^\uFEFF/, '');
  const firstLineEnd = text.indexOf('\n');
  if (firstLineEnd < 0) return undefined;
  if (text.slice(0, firstLineEnd).replace(/\r$/, '') !== FRONTMATTER_DELIMITER) return undefined;
  let lineStart = firstLineEnd + 1;
  const lines: string[] = [];
  while (lineStart <= text.length) {
    const nextNewline = text.indexOf('\n', lineStart);
    const lineEnd = nextNewline < 0 ? text.length : nextNewline;
    const line = text.slice(lineStart, lineEnd).replace(/\r$/, '');
    if (line === FRONTMATTER_DELIMITER) {
      return { lines, body: nextNewline < 0 ? '' : text.slice(nextNewline + 1) };
    }
    if (nextNewline < 0) {
      throw formatError('技能文件的 YAML frontmatter 缺少结束的 --- 分隔行', {
        expectedDelimiter: FRONTMATTER_DELIMITER,
      });
    }
    lines.push(line);
    lineStart = nextNewline + 1;
  }
  throw formatError('技能文件的 YAML frontmatter 缺少结束的 --- 分隔行', {
    expectedDelimiter: FRONTMATTER_DELIMITER,
  });
}

/** 解析导入的技能文件；无 frontmatter 时整段视为正文 */
export function parseSkillDocument(raw: string): ParsedSkillDocument {
  const split = splitFrontmatter(raw);
  if (split === undefined) {
    return { invocation: toDshInvocationPolicy('模型与用户均可调用'), extraFrontmatterLines: [], body: raw.trim() };
  }
  let name: string | undefined;
  let description: string | undefined;
  let whenToUse: string | undefined;
  let disableModelInvocation = false;
  let userInvocable = true;
  const extraFrontmatterLines: string[] = [];
  for (const line of split.lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      extraFrontmatterLines.push(line);
      continue;
    }
    const separator = trimmed.indexOf(':');
    const key = separator < 0 ? '' : trimmed.slice(0, separator).trim();
    const canonical = LEGACY_INVOCATION_KEYS[key];
    if (canonical !== undefined) {
      throw formatError(`技能文件不支持旧版调用策略键「${key}」，请改用「${canonical}」`, {
        legacyKey: key,
        canonicalKey: canonical,
      });
    }
    if (separator < 0 || line.startsWith(' ') || line.startsWith('\t') || !KNOWN_KEYS.has(key)) {
      extraFrontmatterLines.push(line);
      continue;
    }
    const value = unquote(trimmed.slice(separator + 1).trim());
    switch (key) {
      case 'name':
        name = value;
        break;
      case 'description':
        description = value;
        break;
      case 'whenToUse':
        whenToUse = value;
        break;
      case 'disable-model-invocation':
        disableModelInvocation = frontmatterBoolean(key, value);
        break;
      default:
        userInvocable = frontmatterBoolean(key, value);
        break;
    }
  }
  return {
    ...(name === undefined || name === '' ? {} : { name }),
    ...(description === undefined || description === '' ? {} : { description }),
    ...(whenToUse === undefined || whenToUse === '' ? {} : { whenToUse }),
    invocation: { modelInvocable: !disableModelInvocation, userInvocable },
    extraFrontmatterLines,
    body: split.body.trim(),
  };
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

/** 按当前调用策略规范化渲染技能文件；正文逐字保留（仅去首尾空白） */
export function renderSkillDocument(input: SkillDocumentInput): string {
  const lines = [
    FRONTMATTER_DELIMITER,
    `name: ${yamlString(input.name)}`,
    `description: ${yamlString(input.description)}`,
  ];
  if (input.whenToUse !== undefined && input.whenToUse !== '') {
    lines.push(`whenToUse: ${yamlString(input.whenToUse)}`);
  }
  if (!input.invocation.modelInvocable) lines.push('disable-model-invocation: true');
  if (!input.invocation.userInvocable) lines.push('user-invocable: false');
  lines.push(...(input.extraFrontmatterLines ?? []));
  lines.push(FRONTMATTER_DELIMITER, '', input.body.trim(), '');
  return lines.join('\n');
}

export function renderSkillDocumentForPolicy(
  skillKey: string,
  skillDescription: string,
  policy: InvocationPolicy,
  content: string,
): string {
  const parsed = parseSkillDocument(content);
  return renderSkillDocument({
    name: skillKey,
    description: skillDescription,
    whenToUse: parsed.whenToUse,
    invocation: toDshInvocationPolicy(policy),
    extraFrontmatterLines: parsed.extraFrontmatterLines,
    body: parsed.body,
  });
}

/** 技能指令文件的默认相对路径（DSH 目录形态） */
export function defaultInstructionPath(skillKey: string): string {
  return `${skillKey}/SKILL.md`;
}