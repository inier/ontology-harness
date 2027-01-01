import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  GRAPH_STORE_NOT_CONFIGURED_REASON,
  GRAPH_STORE_UNAVAILABLE_REASON,
} from '@ontology-harness/knowledge-base';
import { KNOWLEDGE_SCREENS } from '@ontology-harness/ui-knowledge';
import { runKbDemo, type KbDemoReport, type KbDemoStep } from '../src/index.js';

const outDir = mkdtempSync(join(tmpdir(), 'knowledge-base-demo-test-'));
let report: KbDemoReport;

beforeAll(async () => {
  report = await runKbDemo(outDir);
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function step(name: string): KbDemoStep {
  const found = report.steps.find((item) => item.name === name);
  expect(found, `缺少步骤「${name}」`).toBeDefined();
  return found as KbDemoStep;
}

describe('知识库端到端演示（Client 控制器驱动真实 Host 服务）', () => {
  it('全部步骤通过并返回零退出码', () => {
    expect(report.steps.filter((item) => !item.passed).map((item) => `${item.name} :: ${item.message}`)).toEqual([]);
    expect(report.failedCount).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.passedCount).toBe(report.steps.length);
    expect(report.steps.length).toBeGreaterThan(100);
  });

  it('MU 19 个行动点逐个被执行', () => {
    const declared = KNOWLEDGE_SCREENS.flatMap((screen) => screen.actions.map((action) => action.actionId));
    expect(declared).toHaveLength(19);
    expect([...report.coveredActionIds].sort()).toEqual([...declared].sort());
  });

  it('关键异常与边界都被演示覆盖', () => {
    const codes = report.steps.filter((item) => !item.ok).map((item) => item.code);
    expect(codes).toContain(ERROR_CODES.REF_04);
    expect(codes).toContain(ERROR_CODES.REF_07);
    expect(codes).toContain(ERROR_CODES.DUPLICATE_CODE);
    expect(codes).toContain(ERROR_CODES.INV_20);
    expect(codes).toContain(ERROR_CODES.ACCESS_TYPE_UNSUPPORTED);
    expect(codes).toContain(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(codes).toContain(ERROR_CODES.PRECONDITION_FAILED);
    expect(codes).toContain(ERROR_CODES.PERMISSION_DENIED);
    for (const name of [
      'S06 未改配置保留原密文',
      'S07 解析失败置状态并记录原因',
      'S07 重新解析累加尝试次数',
      'S08 汇总按过滤后全量重算',
      'S08 分页控件回到首页',
      'S09 命中结果本地分页不再请求 Host',
      'LJ-07 只发事件且零计数（D4 未落地）',
      'LJ-09 R-05 不通过不阻塞索引',
      'B-09 降级跳过投影但 ABox 仍落库',
      '终态抽取任务不可重跑',
      'S05 R-01 有效绑定阻止作废',
      'INV-18 其他来源实例保持有效',
      'MU 19 个行动点全覆盖',
    ]) {
      expect(step(name).passed).toBe(true);
    }
  });

  it('FUNC-29/FUNC-10 真实作废：主路径成功、边界守卫与 Host 同文案', () => {
    const voidSteps = report.steps.filter(
      (item) => ['actKbVoid', 'actDocVoid'].includes(item.actionId) && !item.name.startsWith('权限拒绝'),
    );
    expect(voidSteps.every((item) => item.passed)).toBe(true);
    const succeeded = voidSteps.filter((item) => item.ok).map((item) => item.name);
    expect(succeeded).toEqual([
      'S07 作废解析失败文档（FUNC-29 + B-12）',
      'S05 作废已停用知识库（FUNC-10 + LJ-11）',
      'S07 作废标注文档（FUNC-29 → B-12 → B-11）',
      'S05 解除绑定后作废知识库（LJ-11）',
    ]);
    const guarded = voidSteps.filter((item) => !item.ok);
    expect(guarded.every((item) => item.code === ERROR_CODES.PRECONDITION_FAILED)).toBe(true);
    expect(guarded.map((item) => item.message)).toEqual([
      '仅草稿或已停用的知识库可作废',
      '仅待解析、已索引或解析失败的文档可作废',
      '仅待解析、已索引或解析失败的文档可作废',
      '仅草稿或已停用的知识库可作废',
      '请先解除应用能力绑定或重新发布应用后再作废知识库',
      '仅待解析、已索引或解析失败的文档可作废',
    ]);
    expect(step('S07 作废完成提示逐字核对').message).toBe(
      '作废完成：远端扫描件（已作废），失效对象实例 0 个、链接实例 0 个；知识库文档 2 篇、已索引 2 篇',
    );
    expect(step('S05 作废提示逐字核对').message).toBe(
      '知识库已作废：供应商知识库（已作废），级联作废文档 3 篇，失效对象实例 0 个、链接实例 0 个',
    );
    expect(step('S07 B-12 清理索引并重算计数').passed).toBe(true);
    expect(step('S05 级联作废文档并停用数据源').passed).toBe(true);
  });

  it('S-06 每次作废都先经确认态：首次不提交、二次才进 Host', () => {
    const confirms = report.steps.filter((item) => item.name.endsWith(' · 未确认不提交'));
    expect(confirms).toHaveLength(10);
    expect(confirms.every((item) => item.passed)).toBe(true);
    expect([...new Set(confirms.map((item) => item.actionId))].sort()).toEqual([
      'txtaDocVoidConfirm',
      'txtaKbVoidConfirm',
    ]);
    expect(step('S05 作废已停用知识库（FUNC-10 + LJ-11） · 未确认不提交').message).toBe(
      '作废不可恢复：「供应商知识库」的全部知识文档与分块将级联作废，其本体对象/链接实例同步失效。请再次点击「作废」确认（V9 FUNC-10 操作步骤3）',
    );
    expect(step('S07 作废解析失败文档（FUNC-29 + B-12） · 未确认不提交').message).toContain('请再次点击「作废」确认');
  });

  it('CR-01 级联作废同事务收敛遗留任务，作废后 drain 不再毒化整批', () => {
    expect(step('CR-01 作废前解析任务处于待执行').message).toBe('taskStatus=待执行 docStatus=解析中');
    expect(step('CR-01 级联作废同事务收敛遗留任务').message).toBe(
      'converged=1 taskStatus=成功 skipReason=文档已随知识库作废，任务无需执行',
    );
    expect(step('CR-01 作废后 drain 不再毒化整批').message).toBe('parse=0 void=0');
    for (const name of [
      'CR-01 作废前解析任务处于待执行',
      'CR-01 级联作废同事务收敛遗留任务',
      'CR-01 作废后 drain 不再毒化整批',
    ]) {
      expect(step(name).passed).toBe(true);
    }
  });

  it('CR-02 溯源全链路：写入 13 要素 → FUNC-11 证据包 → REP-06 增补列与导出', () => {
    for (const name of [
      'CR-02 对象/链接实例落齐 13 项溯源要素',
      'CR-02 溯源取自冻结快照/任务/分块事实',
      'CR-02 溯源路径贯通 KB→DOC→CHUNK→EXT→实例',
      'CR-02 FUNC-11 命中项返回上下文证据包',
      'CR-02 溯源缺失显式标记不伪造',
      'CR-02 增强路径同样返回证据包',
      'CR-02 REP-06 溯源增补列追加在基准列之后',
      'CR-02 导出表头含溯源增补列',
    ]) {
      expect(step(name).passed).toBe(true);
    }
    expect(step('CR-02 对象/链接实例落齐 13 项溯源要素').message).toBe('views=3 complete=3');
    expect(step('CR-02 FUNC-11 命中项返回上下文证据包').message).toBe('objects=2 links=1 completeness=完整');
    expect(step('CR-02 溯源缺失显式标记不伪造').message).toBe('completeness=缺失 missing=14');
    expect(step('CR-02 REP-06 溯源增补列追加在基准列之后').message).toBe('columns=11 supplement=11');
    expect(step('CR-02 溯源路径贯通 KB→DOC→CHUNK→EXT→实例').message).toContain(' → EXT:');
  });

  it('图谱增强降级原因与 Host 扩展点逐字一致', () => {
    expect(step('S09 降级原因逐字取自扩展点').message).toBe(`degradeReason=${GRAPH_ENHANCEMENT_PENDING_REASON}`);
    expect(step('S07 未装配图存储时记录跳过原因').message).toBe(`skipReason=${GRAPH_STORE_NOT_CONFIGURED_REASON}`);
    expect(step('B-09 降级跳过投影但 ABox 仍落库').message).toContain(GRAPH_STORE_UNAVAILABLE_REASON);
    expect(step('LJ-09 降级事件且投影未写入').message).toBe('nodes=2 degraded=1');
    expect(step('终态抽取任务不可重跑').message).toBe('本体抽取任务不处于待执行状态');
  });

  it('ABox 全链路：R-05 跳过 → D1 发布 → B-09/B-10 → 增强检索 → Q-06 → B-11 失效', () => {
    expect(step('D1 校验通过但无可用发布版本').passed).toBe(true);
    expect(step('B-09 跳过原因逐字取自 R-05').message).toContain(
      'skipReason=知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引',
    );
    expect(step('B-09 跳过原因逐字取自 R-05').message).toContain('；失败项：关联本体模型无可用发布版本（modelCode=MDL_');
    expect(step('D1 发布后端口取到冻结快照').message).toBe('releaseStatus=可用 entityTypes=2 relationTypes=1');
    expect(step('B-09/B-10 同事务生成 2 对象 1 链接').passed).toBe(true);
    expect(step('INV-18 规范名称归一化后落库').message).toBe('canonicalNames=acme 供应商,螺栓');
    expect(step('B-09 步骤 4 图谱投影镜像权威记录').message).toBe('nodes=2 edges=1');
    expect(step('S09 普通 RAG 命中 1 条').message).toBe('total=1');
    expect(step('S09 增强只增不减且未降级').message).toBe('检索完成：ACME，命中 2 条（本体图谱增强）');
    expect(step('S10 汇总为过滤后全量口径').message).toBe('total=3 summary=3/1');
    expect(step('S10 链接类型只保留有有效链接的对象').message).toBe('total=1');
    expect(step('S10 关键词命中隔离文档的实例').message).toBe('total=1');
    expect(step('S10 导出行数为过滤后全量').message).toBe('xlsx=3/1 csv=3/0');
    expect(step('LJ-12 失效 2 对象 1 链接并重算计数').message).toBe('invalidated=2/1 documents=2');
    expect(step('INV-18 其他来源实例保持有效').message).toBe('valid=宏远供应商');
    expect(step('B-11 图投影镜像失效状态').passed).toBe(true);
    expect(step('S10 有效链接汇总归零').message).toBe('total=1 validLinks=0');
    expect(step('S09 失效实例不参与一跳扩展').message).toBe('检索完成：ACME，命中 0 条（本体图谱增强）');
    expect(step('R-01 拒绝后状态与实例不变').message).toBe('kbStatus=已停用');
    expect(step('LJ-11 级联作废与 B-11 失效计数').message).toBe('voidedDocuments=2 invalidated=1/0');
    expect(step('LJ-11 事件与实例终态').passed).toBe(true);
  });

  it('输出离线 HTML，含六屏、真实数据与全部行动点，且不泄漏接入凭据', () => {
    expect(report.htmlPath).toBe(join(outDir, 'kb-demo.html'));
    expect(report.aboxHtmlPath).toBe(join(outDir, 'kb-demo-abox.html'));
    for (const path of [report.htmlPath, report.aboxHtmlPath]) {
      expect(existsSync(path)).toBe(true);
      const html = readFileSync(path, 'utf8');
      expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
      expect(html).toContain('供应商知识库');
      expect(html).toContain('供应商准入制度');
      expect(html).not.toContain('demo-placeholder-not-a-real-credential');
      for (const screen of KNOWLEDGE_SCREENS) {
        expect(html).toContain(`data-screen-id="${screen.screenId}"`);
        for (const action of screen.actions) {
          expect(html).toContain(`data-action-id="${action.actionId}"`);
        }
        for (const element of screen.elements) {
          expect(html).toContain(element.id);
        }
      }
    }
    const aboxHtml = readFileSync(report.aboxHtmlPath, 'utf8');
    expect(aboxHtml).toContain('<title>本体驱动 Harness 管理台 · 知识库域（ABox 全链路）</title>');
    expect(aboxHtml).toContain('宏远供应商');
    expect(aboxHtml).toContain('供应链本体');
    expect(aboxHtml).toContain('data-metric-id="validLinkInstanceCount"');
    expect(readFileSync(report.htmlPath, 'utf8')).toContain('知识库已作废：供应商知识库（已作废）');
  });

  it('输出逐步日志、JSON 报告与 REP-02/REP-06 导出文件', () => {
    const log = readFileSync(report.logPath, 'utf8');
    expect(log).toContain('PASS S05 保存新建知识库');
    expect(log).toContain('PASS S07 作废标注文档（FUNC-29 → B-12 → B-11）');
    expect(log.trimEnd().endsWith('exitCode=0')).toBe(true);

    const parsed = JSON.parse(readFileSync(report.reportPath, 'utf8')) as KbDemoReport;
    expect(parsed.exitCode).toBe(0);
    expect(parsed.steps).toHaveLength(report.steps.length);
    expect(parsed.coveredActionIds).toEqual(report.coveredActionIds);
    expect(parsed.aboxHtmlPath).toBe(report.aboxHtmlPath);

    expect(report.exportPaths).toEqual([
      join(outDir, 'REP-02-知识库文档与索引状态.csv'),
      join(outDir, 'REP-02-知识库文档与索引状态.xlsx'),
      join(outDir, 'REP-06-本体对象实例与链接实例.xlsx'),
      join(outDir, 'REP-06-本体对象实例与链接实例.csv'),
    ]);
    const csv = readFileSync(report.exportPaths[0] as string);
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.toString('utf8')).toContain('供应商准入制度');
    expect(csv.toString('utf8')).toContain('解析失败');
    const xlsx = readFileSync(report.exportPaths[1] as string);
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);

    const graphXlsx = readFileSync(report.exportPaths[2] as string);
    expect([...graphXlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);
    const graphCsv = readFileSync(report.exportPaths[3] as string);
    expect([...graphCsv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(graphCsv.toString('utf8')).toContain('acme 供应商');
    expect(graphCsv.toString('utf8')).toContain('宏远供应商');
    expect(graphCsv.toString('utf8')).toContain('供应链本体');
    expect(graphCsv.toString('utf8')).not.toContain('linkInstanceCode');
  });
});
