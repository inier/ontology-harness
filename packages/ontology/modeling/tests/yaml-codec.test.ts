import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isDomainError } from '@ontology-harness/contracts';
import { parseRestrictedYaml, stringifyRestrictedYaml } from '../src/services/ontology-yaml-codec.js';

function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return isDomainError(error) ? error.code : String(error);
  }
  return 'NO_ERROR';
}

describe('受限 YAML 子集解析', () => {
  it('解析块状映射与标量类型', () => {
    const parsed = parseRestrictedYaml(
      [
        '# 注释行',
        '',
        'name: "供应链本体"',
        "alias: '本体别名'",
        'plain: 供应链',
        'count: 8',
        'ratio: 1.5',
        'negative: -3',
        'enabled: true',
        'disabled: false',
        'empty: null',
        'tilde: ~',
        'blank:',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      name: '供应链本体',
      alias: '本体别名',
      plain: '供应链',
      count: 8,
      ratio: 1.5,
      negative: -3,
      enabled: true,
      disabled: false,
      empty: null,
      tilde: null,
      blank: null,
    });
  });

  it('解析嵌套映射、映射序列与标量序列', () => {
    const parsed = parseRestrictedYaml(
      [
        'model:',
        '  modelName: "供应链本体"',
        '  businessDomain: "供应链"',
        'elementDefinitions:',
        '  - elementType: "对象类型"',
        '    elementKey: "Supplier"',
        '    sortOrder: 1',
        '  - elementType: "属性类型"',
        '    elementKey: "supplierName"',
        'tags:',
        '  - 1',
        '  - 2',
        'nested:',
        '  -',
        '    key: "值"',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      model: { modelName: '供应链本体', businessDomain: '供应链' },
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', sortOrder: 1 },
        { elementType: '属性类型', elementKey: 'supplierName' },
      ],
      tags: [1, 2],
      nested: [{ key: '值' }],
    });
  });

  it('支持空集合紧凑写法与空文档', () => {
    expect(parseRestrictedYaml('elementDefinitions: []')).toEqual({ elementDefinitions: [] });
    expect(parseRestrictedYaml('model: {}')).toEqual({ model: {} });
    expect(parseRestrictedYaml('')).toBeNull();
    expect(parseRestrictedYaml('# 只有注释')).toBeNull();
  });

  it('双引号标量支持转义，单引号支持双写转义', () => {
    expect(parseRestrictedYaml('a: "第一行\\n第二行"')).toEqual({ a: '第一行\n第二行' });
    expect(parseRestrictedYaml("a: '它''s'")).toEqual({ a: "它's" });
  });

  it.each([
    ['Tab 缩进', 'a:\n\tb: 1', 'YAML 不允许使用 Tab 缩进'],
    ['多文档分隔符', 'a: 1\n---\nb: 2', 'YAML 子集不支持多文档分隔符'],
    ['流式集合', 'a: {b: 1}', 'YAML 子集不支持流式集合、块标量、锚点、别名或标签'],
    ['块标量', 'a: |', 'YAML 子集不支持流式集合、块标量、锚点、别名或标签'],
    ['锚点', 'a: &anchor', 'YAML 子集不支持流式集合、块标量、锚点、别名或标签'],
    ['别名', 'a: *ref', 'YAML 子集不支持流式集合、块标量、锚点、别名或标签'],
    ['标签', 'a: !tag x', 'YAML 子集不支持流式集合、块标量、锚点、别名或标签'],
    ['双引号未闭合', 'a: "unclosed', 'YAML 双引号标量未正确闭合'],
    ['双引号非法转义', 'a: "bad\\q"', 'YAML 双引号标量转义非法'],
    ['单引号未闭合', "a: 'unclosed", 'YAML 单引号标量未正确闭合'],
    ['重复键', 'a: 1\na: 2', 'YAML 存在重复键「a」'],
    ['缺少冒号', 'justtext', 'YAML 映射行缺少「:」分隔符'],
    ['非法键名', '1bad: x', 'YAML 键只允许字母、数字与下划线，且不能以数字开头'],
    ['缩进不一致', 'a: 1\n  b: 2', 'YAML 缩进不一致，映射项必须同列对齐'],
    ['顶层缩进', '  a: 1', 'YAML 顶层内容必须从第 0 列开始'],
    ['多余内容', 'a: 1\n- b', 'YAML 存在无法归入结构的多余内容'],
    ['行尾注释', 'a: 1 # 注释', 'YAML 子集不支持行尾注释，请改用整行注释'],
  ])('%s 报中文错误', (_label, text, message) => {
    expect(() => parseRestrictedYaml(text as string)).toThrowError(message as string);
    expect(codeOf(() => parseRestrictedYaml(text as string))).toBe(ERROR_CODES.INVALID_YAML);
  });
});

describe('受限 YAML 子集序列化', () => {
  it('映射/序列/标量往返等价', () => {
    const document = {
      model: { modelName: '供应链本体', businessDomain: '供应链', modelDescription: undefined },
      elementDefinitions: [
        { elementType: '对象类型', elementKey: 'Supplier', elementName: '供应商', definitionContent: '含"引号"与\n换行', sortOrder: 1 },
        { elementType: '链接类型', elementKey: 'supplies', relatedDefKey: 'Supplier->Material', enabled: true },
      ],
      emptyList: [],
      emptyMap: {},
      count: 0,
      flag: false,
      nothing: null,
    };
    const text = stringifyRestrictedYaml(document);
    expect(parseRestrictedYaml(text)).toEqual(document);
  });

  it('标量序列与空集合项的处理', () => {
    expect(parseRestrictedYaml(stringifyRestrictedYaml({ tags: ['a', 'b', 1] }))).toEqual({ tags: ['a', 'b', 1] });
    expect(() => stringifyRestrictedYaml([{}])).toThrowError('YAML 子集不支持序列中的空集合项');
    expect(() => stringifyRestrictedYaml(() => undefined)).toThrowError('YAML 序列化只支持标量、映射与序列');
  });

  it('顶层标量与空映射序列化', () => {
    expect(stringifyRestrictedYaml('文本')).toBe('"文本"\n');
    expect(stringifyRestrictedYaml(3)).toBe('3\n');
    expect(stringifyRestrictedYaml(null)).toBe('null\n');
    expect(stringifyRestrictedYaml({})).toBe('{}\n');
    expect(stringifyRestrictedYaml([])).toBe('[]\n');
  });
});