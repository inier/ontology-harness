import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  RUNTIME_TRACE_EVIDENCE_FIELDS,
  RUNTIME_TRACE_FIELD_LEDGER,
  RUNTIME_TRACE_PERMISSION_DECISIONS,
  RUNTIME_TRACE_PORT_KEY,
  createRuntimeTraceRecorder,
  toolTraceEntry,
  type RuntimeTraceEntry,
} from '../src/index.js';

const FULL_ENTRY_KEYS = [
  'toolName',
  'behaviorRef',
  'actorRoles',
  'permissionDecision',
  'ok',
  'ontologyReleaseId',
  'schemaDigest',
  'artifactDigest',
  'appVersionId',
  'objectTypeKeys',
  'ruleIds',
  'actionKeys',
  'sourceDocId',
  'sourceChunkId',
  'skillId',
  'skillVersionNo',
  'degraded',
  'degradeReason',
  'refusalReason',
  'refusalMessage',
  'errorCode',
  'errorMessage',
  'unavailableFields',
];

describe('SUPP-EVAL-02 字段台账与端口', () => {
  it('服务键与权限判定取值域固定', () => {
    expect(RUNTIME_TRACE_PORT_KEY).toBe('runtimeTrace');
    expect(RUNTIME_TRACE_PERMISSION_DECISIONS).toEqual(['允许', '拒绝', '未校验']);
  });

  it('台账逐字段覆盖证据条目，且每条都有来源与口径', () => {
    expect(RUNTIME_TRACE_FIELD_LEDGER.map((item) => item.field).sort()).toEqual(
      [...FULL_ENTRY_KEYS].sort(),
    );
    for (const item of RUNTIME_TRACE_FIELD_LEDGER) {
      expect(item.sourceRef.length).toBeGreaterThan(0);
      expect(item.caliber.length).toBeGreaterThan(0);
    }
  });

  it('appVersionId 口径明确登记为 D4 未实现', () => {
    const item = RUNTIME_TRACE_FIELD_LEDGER.find((entry) => entry.field === 'appVersionId');
    expect(item?.sourceRef).toContain('10006');
    expect(item?.caliber).toContain('恒缺失');
  });
});

describe('SUPP-EVAL-02 内存记录器', () => {
  it('按调用顺序编号，从 1 开始，clear 后重新计数', () => {
    const recorder = createRuntimeTraceRecorder();
    const entry = toolTraceEntry({ toolName: 'ontology_model_validate', behaviorRef: 'FUNC-02' });
    recorder.sink.record(entry);
    recorder.sink.record(entry);
    expect(recorder.records.map((record) => record.seq)).toEqual([1, 2]);
    expect(recorder.records[0]?.toolName).toBe('ontology_model_validate');
    recorder.clear();
    expect(recorder.records).toEqual([]);
    recorder.sink.record(entry);
    expect(recorder.records[0]?.seq).toBe(1);
  });
});

describe('SUPP-EVAL-02 成功调用的证据抽取', () => {
  it('从嵌套返回值取本体版本、摘要、文档分块、技能与命中类型/规则/操作', () => {
    const result = {
      release: { releaseCode: 'REL-0001', releaseVersionNo: 'v1.0' },
      artifact: { artifactDigest: 'artifact-digest-0001', schemaDigest: 'schema-digest-0001' },
      hits: [
        {
          docCode: 'DOC-0001',
          chunkCode: 'CHK-0001',
          evidence: {
            objects: [{ provenance: { typeKey: 'Supplier', ontologyReleaseId: 'REL-0001' } }],
          },
        },
      ],
      skill: { skillCode: 'SKL-0001', versionNo: 'v1.0' },
      ruleRef: 'R-01',
      actionKey: 'renameSupplier',
      degraded: true,
      degradeReason: '本体图存储不可用，已跳过图谱投影并降级普通 RAG',
      refusal: { reason: 'NO_EVIDENCE', message: '知识库中没有可支撑该问题的依据，已拒答，不编造答案' },
    };
    const entry = toolTraceEntry({
      toolName: 'kb_search',
      behaviorRef: 'FUNC-11',
      actorRoles: ['ROLE-02'],
      result,
    });
    expect(entry.ok).toBe(true);
    expect(entry.permissionDecision).toBe('允许');
    expect(entry.actorRoles).toEqual(['ROLE-02']);
    expect(entry.ontologyReleaseId).toBe('REL-0001');
    expect(entry.schemaDigest).toBe('schema-digest-0001');
    expect(entry.artifactDigest).toBe('artifact-digest-0001');
    expect(entry.sourceDocId).toBe('DOC-0001');
    expect(entry.sourceChunkId).toBe('CHK-0001');
    expect(entry.skillId).toBe('SKL-0001');
    expect(entry.skillVersionNo).toBe('v1.0');
    expect(entry.objectTypeKeys).toEqual(['Supplier']);
    expect(entry.ruleIds).toEqual(['R-01']);
    expect(entry.actionKeys).toEqual(['renameSupplier']);
    expect(entry.degraded).toBe(true);
    expect(entry.degradeReason).toBe('本体图存储不可用，已跳过图谱投影并降级普通 RAG');
    expect(entry.refusalReason).toBe('NO_EVIDENCE');
    expect(entry.refusalMessage).toBe('知识库中没有可支撑该问题的依据，已拒答，不编造答案');
    expect(entry.errorCode).toBeUndefined();
    expect(entry.unavailableFields).toEqual(['appVersionId']);
  });

  it('列表字段去重且保持遍历顺序', () => {
    const entry = toolTraceEntry({
      toolName: 'kb_graph_query',
      behaviorRef: 'Q-06',
      result: {
        rows: [
          { typeKey: 'Supplier', ruleRef: 'R-01' },
          { typeKey: 'Material', ruleRef: 'R-01' },
          { typeKey: 'Supplier', ruleId: 'INV-02' },
        ],
      },
    });
    expect(entry.objectTypeKeys).toEqual(['Supplier', 'Material']);
    expect(entry.ruleIds).toEqual(['R-01', 'INV-02']);
  });

  it('同一对象内 ontologyReleaseId 优先于 releaseCode，跨对象取首次出现', () => {
    const entry = toolTraceEntry({
      toolName: 'ontology_runtime_artifact_get',
      behaviorRef: 'Q-01',
      result: {
        lineage: { releaseCode: 'REL-0002', ontologyReleaseId: 'REL-0001' },
        other: { releaseCode: 'REL-0003' },
      },
    });
    expect(entry.ontologyReleaseId).toBe('REL-0001');
  });

  it('取不到的证据字段如实进 unavailableFields，不填默认值', () => {
    const entry = toolTraceEntry({ toolName: 'ontology_asset_query', behaviorRef: 'Q-01', result: { total: 0 } });
    expect(entry.unavailableFields).toEqual([...RUNTIME_TRACE_EVIDENCE_FIELDS]);
    expect(entry.ontologyReleaseId).toBeUndefined();
    expect(entry.appVersionId).toBeUndefined();
    expect(entry.objectTypeKeys).toEqual([]);
    expect(entry.degraded).toBeUndefined();
  });

  it('空字符串不算取到证据', () => {
    const entry = toolTraceEntry({
      toolName: 'kb_search',
      behaviorRef: 'FUNC-11',
      result: { docCode: '', chunkCode: 'CHK-0002', typeKey: '' },
    });
    expect(entry.sourceDocId).toBeUndefined();
    expect(entry.sourceChunkId).toBe('CHK-0002');
    expect(entry.objectTypeKeys).toEqual([]);
  });

  it('字节流导出内容不参与遍历，也不影响其他字段', () => {
    const entry = toolTraceEntry({
      toolName: 'kb_graph_export',
      behaviorRef: 'Q-06',
      result: { content: new Uint8Array([1, 2, 3]), rowCount: 2, docCode: 'DOC-0003' },
    });
    expect(entry.sourceDocId).toBe('DOC-0003');
    expect(entry.ok).toBe(true);
  });

  it('非普通对象（类实例/日期）不参与遍历', () => {
    class Weird {
      readonly releaseCode = 'REL-9999';
    }
    const entry = toolTraceEntry({
      toolName: 'kb_search',
      behaviorRef: 'FUNC-11',
      result: { weird: new Weird(), when: new Date(0), docCode: 'DOC-0004' },
    });
    expect(entry.ontologyReleaseId).toBeUndefined();
    expect(entry.sourceDocId).toBe('DOC-0004');
  });

  it('遍历深度有界：超过 6 层的字段不采集', () => {
    function wrap(depth: number, leaf: Record<string, unknown>): Record<string, unknown> {
      let value = leaf;
      for (let index = 0; index < depth; index += 1) value = { nested: value };
      return value;
    }
    expect(
      toolTraceEntry({ toolName: 't', behaviorRef: 'Q-01', result: wrap(5, { releaseCode: 'REL-0005' }) })
        .ontologyReleaseId,
    ).toBe('REL-0005');
    expect(
      toolTraceEntry({ toolName: 't', behaviorRef: 'Q-01', result: wrap(8, { releaseCode: 'REL-0008' }) })
        .ontologyReleaseId,
    ).toBeUndefined();
  });

  it('循环引用不导致无限递归', () => {
    const cyclic: Record<string, unknown> = { docCode: 'DOC-0006' };
    cyclic['self'] = cyclic;
    const list: unknown[] = [cyclic];
    list.push(list);
    const entry = toolTraceEntry({ toolName: 't', behaviorRef: 'Q-01', result: { cyclic, list } });
    expect(entry.sourceDocId).toBe('DOC-0006');
  });

  it('不修改返回值', () => {
    const result = Object.freeze({ docCode: 'DOC-0007', hits: Object.freeze([{ chunkCode: 'CHK-0007' }]) });
    const entry = toolTraceEntry({ toolName: 't', behaviorRef: 'Q-01', result });
    expect(entry.sourceDocId).toBe('DOC-0007');
    expect(result.docCode).toBe('DOC-0007');
  });
});

describe('SUPP-EVAL-02 失败调用与权限判定', () => {
  it('越权异常记拒绝，中文原文与规则编号原样保留', () => {
    const error = new DomainError(ERROR_CODES.PERMISSION_DENIED, '缺少执行「发布本体模型版本」所需的权限', {
      behaviorRef: 'FUNC-03',
      requiredPermissions: ['PERM-FUNC-03'],
      missingPermissions: ['PERM-FUNC-03'],
      roles: ['ROLE-02'],
    });
    const entry = toolTraceEntry({
      toolName: 'ontology_model_publish',
      behaviorRef: 'FUNC-03',
      actorRoles: ['ROLE-02'],
      error,
    });
    expect(entry.ok).toBe(false);
    expect(entry.permissionDecision).toBe('拒绝');
    expect(entry.errorCode).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(entry.errorMessage).toBe('缺少执行「发布本体模型版本」所需的权限');
    expect(entry.unavailableFields).toEqual([...RUNTIME_TRACE_EVIDENCE_FIELDS]);
  });

  it('规则失败分支从异常 details 取规则编号与发布版本', () => {
    const error = new DomainError(ERROR_CODES.R01, '请先解除应用能力绑定或重新发布应用后再作废知识库', {
      ruleRef: 'R-01',
      behaviorRef: 'FUNC-10',
      kbCode: 'KB-0001',
      releaseCode: 'REL-0009',
    });
    const entry = toolTraceEntry({ toolName: 'kb_void', behaviorRef: 'FUNC-10', error });
    expect(entry.ruleIds).toEqual(['R-01']);
    expect(entry.ontologyReleaseId).toBe('REL-0009');
    expect(entry.permissionDecision).toBe('允许');
    expect(entry.errorMessage).toBe('请先解除应用能力绑定或重新发布应用后再作废知识库');
  });

  it('系统行为（requiredPermissions 为空）记未校验', () => {
    const entry = toolTraceEntry({ toolName: 'kb_extraction_task_run', behaviorRef: 'B-09' });
    expect(entry.permissionDecision).toBe('未校验');
    expect(entry.ok).toBe(true);
  });

  it('台账无此行为编号时记未校验，不冒充已校验', () => {
    const entry = toolTraceEntry({ toolName: 'agent_session_run', behaviorRef: 'B-08' });
    expect(entry.permissionDecision).toBe('未校验');
  });

  it('非 DomainError 记 UNKNOWN_ERROR，非 Error 抛出物转字符串', () => {
    const plain = toolTraceEntry({
      toolName: 't',
      behaviorRef: 'FUNC-03',
      error: new Error('运行时意外失败'),
    });
    expect(plain.errorCode).toBe('UNKNOWN_ERROR');
    expect(plain.errorMessage).toBe('运行时意外失败');
    expect(plain.permissionDecision).toBe('允许');
    const thrown = toolTraceEntry({ toolName: 't', behaviorRef: 'FUNC-03', error: '字符串异常' });
    expect(thrown.errorCode).toBe('UNKNOWN_ERROR');
    expect(thrown.errorMessage).toBe('字符串异常');
  });

  it('未传主体角色时记空数组，不推断角色', () => {
    const entry = toolTraceEntry({ toolName: 't', behaviorRef: 'FUNC-03' });
    expect(entry.actorRoles).toEqual([]);
  });
});

describe('SUPP-EVAL-02 证据条目形状', () => {
  it('成功条目不含错误字段，失败条目不含成功证据伪造', () => {
    const success: RuntimeTraceEntry = toolTraceEntry({
      toolName: 'ontology_model_publish',
      behaviorRef: 'FUNC-03',
      result: { release: { releaseCode: 'REL-0010' } },
    });
    expect(success.errorCode).toBeUndefined();
    expect(success.errorMessage).toBeUndefined();
    const failure = toolTraceEntry({
      toolName: 'ontology_model_publish',
      behaviorRef: 'FUNC-03',
      error: new DomainError(ERROR_CODES.NOT_FOUND, '本体模型不存在'),
    });
    expect(failure.ontologyReleaseId).toBeUndefined();
    expect(failure.ok).toBe(false);
  });
});
