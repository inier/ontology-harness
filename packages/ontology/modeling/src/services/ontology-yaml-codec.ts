import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';

/**
 * 受限结构化 YAML 子集编解码器（纯 TS，无运行时 YAML 依赖）。
 * 支持：块状映射、块状序列、单/双引号与plain标量、整数/小数、null、整行注释。
 * 不支持：流式集合、锚点/别名、标签、块标量、多文档、Tab 缩进 —— 一律报错而非静默降级。
 */

interface YamlLine {
  indent: number;
  content: string;
  lineNumber: number;
}

function invalid(message: string, lineNumber?: number): DomainError {
  return new DomainError(ERROR_CODES.INVALID_YAML, message, {
    ...(lineNumber === undefined ? {} : { lineNumber }),
  });
}

function tokenize(text: string): YamlLine[] {
  const lines: YamlLine[] = [];
  const rawLines = text.split(/\r?\n/);
  for (let index = 0; index < rawLines.length; index += 1) {
    const raw = rawLines[index] as string;
    if (raw.includes('\t')) {
      throw invalid('YAML 不允许使用 Tab 缩进', index + 1);
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    if (trimmed === '---' || trimmed === '...') {
      throw invalid('YAML 子集不支持多文档分隔符', index + 1);
    }
    const indent = raw.length - raw.trimStart().length;
    lines.push({ indent, content: trimmed, lineNumber: index + 1 });
  }
  return lines;
}

const UNSUPPORTED_PREFIXES = ['{', '[', '|', '>', '&', '*', '!'];

function parseScalar(text: string, lineNumber: number): unknown {
  const value = text.trim();
  if (value.length === 0) return null;
  // 仅允许空集合的紧凑写法，非空流式集合仍拒绝
  if (value === '[]') return [];
  if (value === '{}') return {};
  if (UNSUPPORTED_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    throw invalid('YAML 子集不支持流式集合、块标量、锚点、别名或标签', lineNumber);
  }
  if (value.startsWith('"')) {
    if (!value.endsWith('"') || value.length < 2) {
      throw invalid('YAML 双引号标量未正确闭合', lineNumber);
    }
    try {
      return JSON.parse(value) as unknown;
    } catch {
      throw invalid('YAML 双引号标量转义非法', lineNumber);
    }
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'") || value.length < 2) {
      throw invalid('YAML 单引号标量未正确闭合', lineNumber);
    }
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return Number.parseFloat(value);
  return value;
}

function splitMappingEntry(content: string, lineNumber: number): [string, string] {
  const separator = content.indexOf(':');
  if (separator < 0) {
    throw invalid('YAML 映射行缺少「:」分隔符', lineNumber);
  }
  const key = content.slice(0, separator).trim();
  const rest = content.slice(separator + 1).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    throw invalid('YAML 键只允许字母、数字与下划线，且不能以数字开头', lineNumber);
  }
  if (rest.length > 0 && !rest.startsWith('"') && !rest.startsWith("'") && rest.includes(' #')) {
    throw invalid('YAML 子集不支持行尾注释，请改用整行注释', lineNumber);
  }
  return [key, rest];
}

class BlockParser {
  private index = 0;

  constructor(private readonly lines: YamlLine[]) {}

  parseDocument(): unknown {
    if (this.lines.length === 0) return null;
    const first = this.lines[0] as YamlLine;
    if (first.indent !== 0) {
      throw invalid('YAML 顶层内容必须从第 0 列开始', first.lineNumber);
    }
    const value = this.parseNode(first.indent);
    if (this.index < this.lines.length) {
      const rest = this.lines[this.index] as YamlLine;
      throw invalid('YAML 存在无法归入结构的多余内容', rest.lineNumber);
    }
    return value;
  }

  private parseNode(indent: number): unknown {
    const line = this.lines[this.index] as YamlLine;
    return line.content === '-' || line.content.startsWith('- ')
      ? this.parseSequence(indent)
      : this.parseMapping(indent);
  }

  private parseMapping(indent: number): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    while (this.index < this.lines.length) {
      const line = this.lines[this.index] as YamlLine;
      if (line.indent < indent) break;
      if (line.indent > indent) {
        throw invalid('YAML 缩进不一致，映射项必须同列对齐', line.lineNumber);
      }
      if (line.content === '-' || line.content.startsWith('- ')) break;

      const [key, rest] = splitMappingEntry(line.content, line.lineNumber);
      if (Object.prototype.hasOwnProperty.call(result, key)) {
        throw invalid(`YAML 存在重复键「${key}」`, line.lineNumber);
      }
      this.index += 1;
      if (rest.length > 0) {
        result[key] = parseScalar(rest, line.lineNumber);
        continue;
      }
      const next = this.lines[this.index];
      result[key] = next && next.indent > indent ? this.parseNode(next.indent) : null;
    }
    return result;
  }

  private parseSequence(indent: number): unknown[] {
    const items: unknown[] = [];
    while (this.index < this.lines.length) {
      const line = this.lines[this.index] as YamlLine;
      if (line.indent !== indent) break;
      if (line.content !== '-' && !line.content.startsWith('- ')) break;

      const remainder = line.content === '-' ? '' : line.content.slice(2).trim();
      if (remainder.length === 0) {
        this.index += 1;
        const next = this.lines[this.index];
        items.push(next && next.indent > indent ? this.parseNode(next.indent) : null);
        continue;
      }
      if (remainder.includes(':') && !remainder.startsWith('"') && !remainder.startsWith("'")) {
        // 「- key: value」等价于在该列开始的映射，重写当前行后按映射解析
        const itemIndent = indent + 2;
        this.lines[this.index] = { indent: itemIndent, content: remainder, lineNumber: line.lineNumber };
        items.push(this.parseMapping(itemIndent));
        continue;
      }
      items.push(parseScalar(remainder, line.lineNumber));
      this.index += 1;
    }
    return items;
  }
}

export function parseRestrictedYaml(text: string): unknown {
  return new BlockParser(tokenize(text)).parseDocument();
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function scalarToYaml(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return quote(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  throw invalid('YAML 序列化只支持标量、映射与序列');
}

export function stringifyRestrictedYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]\n`;
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const nested = stringifyRestrictedYaml(item, indent + 2);
          if (nested.trim() === '[]' || nested.trim() === '{}') {
            throw invalid('YAML 子集不支持序列中的空集合项');
          }
          const nestedLines = nested.split('\n').filter((line) => line.length > 0);
          return (
            nestedLines
              .map((line, index) => (index === 0 ? `${pad}- ${line.slice(indent + 2)}` : line))
              .join('\n') + '\n'
          );
        }
        return `${pad}- ${scalarToYaml(item)}\n`;
      })
      .join('');
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, item]) => item !== undefined,
    );
    if (entries.length === 0) return `${pad}{}\n`;
    return entries
      .map(([key, item]) => {
        if (item !== null && typeof item === 'object') {
          const nested = stringifyRestrictedYaml(item, indent + 2);
          if (nested.trim() === '[]' || nested.trim() === '{}') {
            return `${pad}${key}: ${nested.trim()}\n`;
          }
          return `${pad}${key}:\n${nested}`;
        }
        return `${pad}${key}: ${scalarToYaml(item)}\n`;
      })
      .join('');
  }
  return `${pad}${scalarToYaml(value)}\n`;
}