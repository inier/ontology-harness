import { describe, expect, it } from 'vitest';
import { ERROR_CODES, fromDshInvocationPolicy, toDshInvocationPolicy } from '@ontology-harness/contracts';
import {
  defaultInstructionPath,
  parseSkillDocument,
  renderSkillDocument,
  renderSkillDocumentForPolicy,
} from '../src/integrations/skill-document.js';

const BODY = '# 报表助手\n\n按用户口径生成周报。';

function document(frontmatter: string[], body = BODY): string {
  return ['---', ...frontmatter, '---', '', body, ''].join('\n');
}

describe('技能文件解析（rc.2 frontmatter 口径）', () => {
  it('无 frontmatter 时整段视为正文，调用策略取上游默认双 true', () => {
    const parsed = parseSkillDocument(BODY);
    expect(parsed.body).toBe(BODY);
    expect(parsed.name).toBeUndefined();
    expect(parsed.invocation).toEqual({ modelInvocable: true, userInvocable: true });
    expect(parsed.extraFrontmatterLines).toEqual([]);
  });

  it('解析 name/description/whenToUse 与调用策略键', () => {
    const parsed = parseSkillDocument(
      document([
        'name: report-helper',
        'description: 按口径生成周报的技能',
        'whenToUse: 需要生成周报时',
        'disable-model-invocation: true',
        'user-invocable: false',
      ]),
    );
    expect(parsed).toMatchObject({
      name: 'report-helper',
      description: '按口径生成周报的技能',
      whenToUse: '需要生成周报时',
      invocation: { modelInvocable: false, userInvocable: false },
      body: BODY,
    });
    expect(fromDshInvocationPolicy(parsed.invocation)).toBe('均不可调用');
  });

  it('布尔取值接受 true/false、1/0、yes/no、on/off（大小写不敏感）', () => {
    for (const raw of ['true', 'TRUE', '1', 'yes', 'on']) {
      const parsed = parseSkillDocument(document([`disable-model-invocation: ${raw}`]));
      expect(parsed.invocation.modelInvocable, raw).toBe(false);
    }
    for (const raw of ['false', 'FALSE', '0', 'no', 'off']) {
      const parsed = parseSkillDocument(document([`user-invocable: ${raw}`]));
      expect(parsed.invocation.userInvocable, raw).toBe(false);
    }
    expect(parseSkillDocument(document(['user-invocable: true'])).invocation.userInvocable).toBe(true);
  });

  it('非布尔取值报错', () => {
    expect(() => parseSkillDocument(document(['user-invocable: maybe']))).toThrowError(
      '技能文件 frontmatter 键「user-invocable」必须是布尔值',
    );
  });

  it('旧版调用策略键被拒绝并指向规范键（与上游一致）', () => {
    const cases: [string, string][] = [
      ['disableModelInvocation', 'disable-model-invocation'],
      ['modelInvocable', 'disable-model-invocation'],
      ['userInvocable', 'user-invocable'],
    ];
    for (const [legacy, canonical] of cases) {
      expect(() => parseSkillDocument(document([`${legacy}: true`]))).toThrowError(
        `技能文件不支持旧版调用策略键「${legacy}」，请改用「${canonical}」`,
      );
    }
  });

  it('frontmatter 未闭合报错；CRLF 与 BOM 均可解析', () => {
    expect(() => parseSkillDocument('---\nname: report-helper\n')).toThrowError(
      '技能文件的 YAML frontmatter 缺少结束的 --- 分隔行',
    );
    const crlf = document(['name: report-helper']).replace(/\n/g, '\r\n');
    expect(parseSkillDocument(`\uFEFF${crlf}`).name).toBe('report-helper');
  });

  it('引号包裹的取值去引号，未识别键与缩进行逐字保留', () => {
    const parsed = parseSkillDocument(
      document(['name: "report-helper"', 'description: "按口径生成周报的技能"', 'metadata:', '  owner: 数据组', '# 注释']),
    );
    expect(parsed.name).toBe('report-helper');
    expect(parsed.description).toBe('按口径生成周报的技能');
    expect(parsed.extraFrontmatterLines).toEqual(['metadata:', '  owner: 数据组', '# 注释']);
  });

  it('单行文本与空 frontmatter 值不产生 name/description', () => {
    expect(parseSkillDocument('只有一行').body).toBe('只有一行');
    const parsed = parseSkillDocument(document(['name:', 'description:']));
    expect(parsed.name).toBeUndefined();
    expect(parsed.description).toBeUndefined();
  });
});

describe('技能文件规范化渲染', () => {
  it('按策略输出调用开关，正文逐字保留', () => {
    const rendered = renderSkillDocument({
      name: 'report-helper',
      description: '按口径生成周报的技能',
      whenToUse: '需要生成周报时',
      invocation: toDshInvocationPolicy('仅用户调用'),
      body: `  ${BODY}  `,
    });
    expect(rendered).toContain('name: "report-helper"');
    expect(rendered).toContain('whenToUse: "需要生成周报时"');
    expect(rendered).toContain('disable-model-invocation: true');
    expect(rendered).not.toContain('user-invocable');
    expect(rendered.endsWith(`${BODY}\n`)).toBe(true);
    expect(fromDshInvocationPolicy(parseSkillDocument(rendered).invocation)).toBe('仅用户调用');
  });

  it('四种策略往返一致，双 true 不写任何调用开关', () => {
    for (const policy of ['模型与用户均可调用', '仅模型调用', '仅用户调用', '均不可调用'] as const) {
      const rendered = renderSkillDocument({
        name: 'report-helper',
        description: '描述',
        invocation: toDshInvocationPolicy(policy),
        body: BODY,
      });
      expect(fromDshInvocationPolicy(parseSkillDocument(rendered).invocation), policy).toBe(policy);
    }
    const both = renderSkillDocument({
      name: 'report-helper',
      description: '描述',
      invocation: toDshInvocationPolicy('模型与用户均可调用'),
      body: BODY,
    });
    expect(both).not.toContain('invocation');
    expect(both).not.toContain('user-invocable');
  });

  it('未识别 frontmatter 行原样写回，改策略不丢导入方元数据', () => {
    const imported = document(['name: report-helper', 'description: 描述', 'metadata:', '  owner: 数据组']);
    const rewritten = renderSkillDocumentForPolicy('report-helper', '描述', '仅模型调用', imported);
    expect(rewritten).toContain('metadata:');
    expect(rewritten).toContain('  owner: 数据组');
    expect(rewritten).toContain('user-invocable: false');
    expect(parseSkillDocument(rewritten).body).toBe(BODY);
  });

  it('纯 Markdown 正文补齐 frontmatter 后成为上游可识别的技能文件', () => {
    const rewritten = renderSkillDocumentForPolicy('report-helper', '描述', '模型与用户均可调用', BODY);
    const parsed = parseSkillDocument(rewritten);
    expect(parsed.name).toBe('report-helper');
    expect(parsed.description).toBe('描述');
    expect(parsed.body).toBe(BODY);
  });

  it('默认指令路径为目录形态', () => {
    expect(defaultInstructionPath('report-helper')).toBe('report-helper/SKILL.md');
  });

  it('渲染结果可再次解析（幂等）', () => {
    const once = renderSkillDocumentForPolicy('report-helper', '描述', '均不可调用', BODY);
    const twice = renderSkillDocumentForPolicy('report-helper', '描述', '均不可调用', once);
    expect(twice).toBe(once);
  });

  it('解析错误以 INVALID_SKILL_FORMAT 域错误抛出', () => {
    try {
      parseSkillDocument(document(['userInvocable: true']));
      throw new Error('应当抛出 INVALID_SKILL_FORMAT');
    } catch (error) {
      expect((error as { code: string }).code).toBe(ERROR_CODES.INVALID_SKILL_FORMAT);
    }
  });
});