import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  ONTOLOGY_SKILL_SOURCE,
  REP03_ID,
} from '@ontology-harness/contracts';
import { SKILL_SCREENS } from '@ontology-harness/ui-skill';
import { runSkillDemo, type SkillDemoReport, type SkillDemoStep } from '../src/index.js';

const outDir = mkdtempSync(join(tmpdir(), 'skill-management-demo-test-'));
let report: SkillDemoReport;

beforeAll(async () => {
  report = await runSkillDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function step(name: string): SkillDemoStep {
  const found = report.steps.find((item) => item.name === name);
  expect(found, `缺少步骤「${name}」`).toBeDefined();
  return found as SkillDemoStep;
}

describe('技能管理端到端演示（Client 控制器驱动真实 Host 服务）', () => {
  it('全部步骤通过并返回零退出码', () => {
    expect(report.steps.filter((item) => !item.passed).map((item) => `${item.name} :: ${item.message}`)).toEqual([]);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.passedCount).toBe(report.steps.length);
    expect(report.steps.length).toBeGreaterThan(100);
  });

  it('MU 13 个行动点逐个被执行', () => {
    const declared = SKILL_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(declared).toHaveLength(13);
    expect([...report.coveredActionIds].sort()).toEqual([...declared].sort());
    expect(step('MU 13 个行动点全覆盖').message).toBe('covered=13/13 missing=无');
  });

  it('关键异常与边界都被演示覆盖', () => {
    const codes = report.steps.filter((item) => !item.ok).map((item) => item.code);
    for (const code of [
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      ERROR_CODES.DUPLICATE_CODE,
      ERROR_CODES.PRECONDITION_FAILED,
      ERROR_CODES.PERMISSION_DENIED,
      ERROR_CODES.REF_10,
      ERROR_CODES.INV_11,
      ERROR_CODES.SKILL_NAME_INVALID,
      ERROR_CODES.SKILL_DESCRIPTION_TOO_LONG,
      ERROR_CODES.INVALID_SKILL_FORMAT,
      ERROR_CODES.R02,
    ]) {
      expect(codes).toContain(code);
    }
  });

  it('FUNC-12 来源登记/维护/启停：维护不改状态、停用不级联技能', () => {
    expect(step('S11 新增来源默认启用').message).toBe('sourceStatus=启用');
    expect(step('S11 维护入口不改来源状态').passed).toBe(true);
    expect(step('S11 来源名称必填拒绝').message).toBe('来源名称不能为空');
    expect(step('S11 来源名称重复拒绝').message).toBe('技能来源名称已存在');
    expect(step('S11 来源停用不级联变更已登记技能').message).toBe('skillStatus=已登记');
    expect(step('S12 来源停用拒绝导入').message).toBe('技能来源未启用，不允许导入技能');
  });

  it('FUNC-13 导入/追加版本：DSH 技能格式与 INV-11/INV-12 守卫', () => {
    expect(step('S12 新建技能置已登记并自动选中').message).toContain('mode=新建技能 skillStatus=已登记 path=report-helper/SKILL.md');
    expect(step('S12 入库正文规范化为合法 DSH 技能文件').passed).toBe(true);
    expect(step('INV-12 有且仅有一个当前版本').message).toBe('mode=追加版本 currentVersionNo=1.1.0 versionCount=2');
    expect(step('S12 INV-11 版本号重复拒绝').message).toBe('同一技能下版本号不可重复');
    expect(step('S12 REF-10 技能标识长度下限拒绝').message).toBe('技能标识长度必须为 2～64 个字符');
    expect(step('S12 DSH kebab-case 命名拒绝').message).toBe(
      '技能标识必须是小写字母、数字与连字符组成的 kebab-case 名称',
    );
    expect(step('S12 技能描述超目录上限拒绝').message).toBe('技能描述长度不得超过 500 个字符');
    expect(step('S12 frontmatter name 与技能标识不一致拒绝').message).toBe(
      '技能文件 frontmatter 的 name 与技能标识不一致',
    );
    expect(step('S12 跨来源追加版本拒绝').message).toBe(
      '技能标识已登记在其他来源下，不允许在该来源追加版本',
    );
  });

  it('FUNC-14 调用策略同步规范化 DSH frontmatter 开关', () => {
    expect(step('S12 策略弹窗回填当前策略与版本数').message).toBe('policy=模型与用户均可调用 versions=2');
    expect(step('S12 保存调用策略').message).toBe('调用策略已保存：报表助手（仅模型调用）');
    expect(step('S12 策略同步规范化技能文件调用开关').passed).toBe(true);
    expect(step('S12 非法调用策略拒绝').message).toBe('调用策略取值不在模型枚举范围内');
  });

  it('硬性要求 B：唯一 provider、rank 350、双布尔映射、opaque 资源基址与失效广播', () => {
    expect(step('A 装载注册唯一自定义 provider').message).toBe(`providers=${ONTOLOGY_SKILL_PROVIDER_NAME}`);
    expect(step('B provider 只贡献已启用技能').message).toBe('names=report-helper');
    expect(step('B 候选 rank 350 与 source/provider 自洽').message).toBe(
      `rank=${ONTOLOGY_SKILL_PROVIDER_RANK} provider=${ONTOLOGY_SKILL_PROVIDER_NAME} source=${ONTOLOGY_SKILL_SOURCE}`,
    );
    expect(step('B 仅模型调用映射为双布尔').message).toBe(
      'invocation={"modelInvocable":true,"userInvocable":false}',
    );
    expect(step('B 平台库内正文用 opaque 资源基址').message).toContain('"kind":"opaque"');
    expect(step('B get 返回当前版本正文与 whenToUse').message).toBe('whenToUse=用户要求生成周报时使用');
    expect(step('B 每次写变更都失效宿主目录缓存').passed).toBe(true);
    expect(step('B 停用后目录不再贡献该技能').passed).toBe(true);
    expect(step('B 来源停用后目录不贡献该来源技能').passed).toBe(true);
    expect(step('B 来源恢复后目录重新贡献技能').message).toBe('names=weekly-digest');
  });

  it('硬性要求 B：rank 合并 precedence 与作用域销毁', () => {
    expect(step('B rank 300 项目目录技能覆盖平台 350').message).toBe('provider=filesystem-300');
    expect(step('B 平台 350 覆盖 rank 400 用户目录技能').message).toBe(
      `provider=${ONTOLOGY_SKILL_PROVIDER_NAME}`,
    );
    expect(step('B 作用域销毁注销 provider 注册').message).toBe('providers=无');
  });

  it('FUNC-15 → B-06（LJ-08）：默认端口零计数，注入端口回传真实计数', () => {
    expect(step('S12 启用回填启用时间且无联动').passed).toBe(true);
    expect(step('LJ-08 默认端口只发事件且零计数（D4 未落地）').message).toContain('invalidated=0');
    expect(step('S12 停用技能（LJ-08 → B-06）').message).toBe(
      '技能已停用：报表助手（已停用），联动失效应用能力绑定 0 个、标记需重新发布应用 0 个',
    );
    expect(step('LJ-08 端口回传失效绑定数与需重新发布应用').message).toBe('invalidated=2 apps=APP-1,APP-2');
    expect(step('B/S12 停用技能触发 B-06（端口注入）').message).toBe(
      '技能已停用：报表助手（已停用），联动失效应用能力绑定 2 个、标记需重新发布应用 2 个',
    );
    expect(step('B-06 事件经组合根事件通道发出').passed).toBe(true);
    expect(step('B-06 演示桩不落库绑定（D4 属 Slice 6）').message).toBe('valid=2');
  });

  it('FUNC-16 R-02 两条阻断分支与解绑后放行', () => {
    const blocked = report.steps.filter((item) => item.code === ERROR_CODES.R02);
    expect(blocked).toHaveLength(2);
    expect(blocked.every((item) => item.message === '请先解除应用能力绑定或重新发布应用后再下架技能')).toBe(true);
    expect(step('R-02 拒绝后技能状态不变').message).toBe('skillStatus=已停用');
    expect(step('R-02 通过后技能置已下架').message).toBe('skillStatus=已下架');
    expect(step('S12 已下架技能不可重复下架').message).toBe('已下架的技能不允许重复下架');
    expect(step('S12 已下架技能不可再启用').message).toBe('仅已登记或已停用的技能可以启用');
  });

  it('FUNC-30 只删除已下架技能，并逻辑删除其全部版本', () => {
    expect(step('S12 未下架技能不可删除').message).toBe('仅已下架的技能可以删除');
    expect(step('FUNC-30 逻辑删除技能与全部版本').message).toBe('deletedVersionCount=2');
    expect(step('S12 删除已下架技能（二次确认）').message).toBe('技能已删除：报表助手，同时删除技能版本 2 个');
    expect(step('FUNC-30 删除回传技能版本数').message).toBe('deletedVersionCount=1');
  });

  it('S-06 先例：下架/删除首次不提交、二次才进 Host，换行撤销确认态', () => {
    const confirms = report.steps.filter((item) => item.name.endsWith(' · 未确认不提交'));
    expect(confirms).toHaveLength(8);
    expect(confirms.every((item) => item.passed)).toBe(true);
    expect([...new Set(confirms.map((item) => item.actionId))]).toEqual(['txtaSkillConfirm']);
    expect(step('S12 下架技能（二次确认） · 未确认不提交').message).toBe(
      '下架后「报表助手」退出技能目录，技能与版本只读保留且不可再启用。请再次点击「下架」确认（V9 FUNC-16 操作步骤3）',
    );
    expect(step('S12 删除已下架技能（二次确认） · 未确认不提交').message).toBe(
      '删除将逻辑删除「报表助手」及其 2 个技能版本。请再次点击「删除」确认（V9 FUNC-30 操作步骤2）',
    );
    expect(step('S12 下架首次触发不进 Host').message).toBe('confirmActionId=actSkillRemove');
    expect(step('S12 切换选中行撤销待确认态').message).toBe('confirmActionId=null');
  });

  it('Q-03 / REP-03：11 列、三项汇总、C01~C06 条件与导出取数', () => {
    expect(step('S13 初始态不自动查询').message).toBe('total=0');
    expect(step('REP-03 报表编号、11 列与三项汇总').message).toBe(
      `reportRef=${REP03_ID} columns=11 summary={"totalSkills":2,"enabledSkills":1,"boundSkills":0}`,
    );
    expect(step('REP-03 默认端口下绑定统计恒为 0').passed).toBe(true);
    expect(step('S13 汇总按过滤后全量重算').message).toBe(
      'total=1 summary={"totalSkills":1,"enabledSkills":1,"boundSkills":0}',
    );
    expect(step('§5.2.3 关键词覆盖技能标识与显示名称').message).toBe('total=1');
    expect(step('REP-03 有效/失效应用数按 appCode 去重').message).toBe('valid=2 invalid=1 apps=月报应用,周报应用');
    expect(step('REP-03 排序按有效绑定应用数降序').message).toBe('order=report-helper,weekly-digest');
    expect(step('REP-03 汇总被有效绑定技能数').message).toBe(
      'summary={"totalSkills":2,"enabledSkills":2,"boundSkills":2}',
    );
    expect(step('§5.2.3 C05 是/否在界面层转布尔').message).toBe('total=0');
    expect(step('§5.2.3 C06 绑定应用编码筛选').message).toBe('total=1');
    expect(step('S13 非法导出格式拒绝').message).toBe('导出格式仅支持 XLSX 与 CSV');
    expect(step('REP-03 导出行数为过滤后全量且文件名取报表口径').message).toBe(
      `xlsx=2/${REP03_ID}-技能目录与绑定情况.xlsx csv=2/${REP03_ID}-技能目录与绑定情况.csv`,
    );
  });

  it('权限门禁与 Host 同文案，只读角色可查询不可写', () => {
    expect(step('权限拒绝：无角色导入技能').message).toBe('缺少执行「导入/安装技能」所需的权限');
    expect(step('权限拒绝：只读角色不可停用技能').message).toBe('缺少执行「启用/停用技能」所需的权限');
    expect(step('ROLE-04 只读角色可查询技能目录').ok).toBe(true);
  });

  it('输出两套组合的离线 HTML，含三屏、真实数据与全部行动点', () => {
    expect(report.htmlPath).toBe(join(outDir, 'skill-demo.html'));
    expect(report.bindingHtmlPath).toBe(join(outDir, 'skill-demo-binding.html'));
    for (const path of [report.htmlPath, report.bindingHtmlPath]) {
      expect(existsSync(path)).toBe(true);
      const html = readFileSync(path, 'utf8');
      expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
      expect(html).toContain('项目技能目录');
      expect(html).toContain('周报摘要');
      for (const screen of SKILL_SCREENS) {
        expect(html).toContain(`data-screen-id="${screen.screenId}"`);
        for (const action of screen.actions) {
          expect(html).toContain(`data-action-id="${action.actionId}"`);
        }
        for (const element of screen.elements) {
          expect(html).toContain(element.id);
        }
      }
    }
    const html = readFileSync(report.htmlPath, 'utf8');
    expect(html).toContain('<title>本体驱动 Harness 管理台 · 技能管理域</title>');
    expect(html).toContain('data-metric-id="boundSkills"');
    const bindingHtml = readFileSync(report.bindingHtmlPath, 'utf8');
    expect(bindingHtml).toContain('<title>本体驱动 Harness 管理台 · 技能管理域（D4 端口注入）</title>');
    expect(bindingHtml).toContain('周报应用');
    expect(bindingHtml).toContain('月报应用');
  });

  it('输出逐步日志、JSON 报告与 REP-03 导出文件', () => {
    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('PASS S11 保存新建技能来源');
    expect(log).toContain('PASS S12 确认导入新建技能');
    expect(log).toContain('PASS B/S12 R-02 有效绑定阻断下架');
    expect(log.trimEnd().endsWith('exitCode=0')).toBe(true);

    const parsed = JSON.parse(readFileSync(report.reportPath, 'utf8')) as SkillDemoReport;
    expect(parsed.exitCode).toBe(0);
    expect(parsed.steps).toHaveLength(report.steps.length);
    expect(parsed.coveredActionIds).toEqual(report.coveredActionIds);
    expect(parsed.bindingHtmlPath).toBe(report.bindingHtmlPath);

    expect(report.exportPaths).toEqual([
      join(outDir, `${REP03_ID}-技能目录与绑定情况.xlsx`),
      join(outDir, `${REP03_ID}-技能目录与绑定情况.csv`),
      join(outDir, `binding-${REP03_ID}-技能目录与绑定情况.csv`),
    ]);
    const xlsx = readFileSync(report.exportPaths[0] as string);
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);
    const csv = readFileSync(report.exportPaths[1] as string);
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.toString('utf8')).toContain('周报摘要');
    expect(csv.toString('utf8')).toContain('绑定应用');
    const bindingCsv = readFileSync(report.exportPaths[2] as string).toString('utf8');
    expect(bindingCsv).toContain('"月报应用,周报应用"');
    expect(bindingCsv).toContain('report-helper');
  });
});