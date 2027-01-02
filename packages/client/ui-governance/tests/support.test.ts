import { describe, expect, it } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  type ClientActionContribution,
} from '@ontology-harness/contracts';
import {
  assertActionPermission,
  assertGovernanceExportFormat,
  enumValue,
  failureOf,
  optionalText,
  requireEnum,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
} from '../src/controllers/support.js';
import {
  ADMIN_ACTOR,
  NO_PERMISSION_ACTOR,
  createFakeGovernanceGateway,
} from './fake-gateway.js';

function capture(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error('预期抛出 DomainError，但函数正常返回');
}

const EXPORT_ACTION: ClientActionContribution = {
  actionId: 'actExport',
  name: '导出',
  actionType: 'BUTTON',
  behaviorRef: 'GOV-04',
  permissionRef: ['PERM-GOV-04'],
};

const CORRECTION_ACTION: ClientActionContribution = {
  actionId: 'actCorrection',
  name: '保存',
  actionType: 'BUTTON',
  behaviorRef: 'GOV-03',
  permissionRef: ['PERM-GOV-03'],
};

describe('support 前置校验 helper', () => {
  it('uiPrecondition 产出 REQUIRED_FIELD_MISSING 的 DomainError，details 缺省为空对象', () => {
    const plain = uiPrecondition('参数缺失');
    expect(plain).toBeInstanceOf(DomainError);
    expect(plain.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(plain.message).toBe('参数缺失');
    expect(plain.details).toEqual({});

    const detailed = uiPrecondition('参数缺失', { field: 'question' });
    expect(detailed.details).toEqual({ field: 'question' });
  });

  it('requireSelection 拒绝空值、空串与纯空白，原样返回非空值', () => {
    expect(() => requireSelection(undefined, '请先选择')).toThrow('请先选择');
    expect(() => requireSelection('', '请先选择')).toThrow('请先选择');
    expect(() => requireSelection('   ', '请先选择')).toThrow('请先选择');
    expect(requireSelection('DOC-1', '请先选择')).toBe('DOC-1');
    expect(requireSelection(' DOC-1 ', '请先选择')).toBe(' DOC-1 ');
  });

  it('requireText 拒绝缺失/非文本/空白，保留原始文本不裁剪', () => {
    const missing = capture(() => requireText({}, 'question', '问题不能为空'));
    expect(missing.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(missing.message).toBe('问题不能为空');
    expect(missing.details).toEqual({ field: 'question' });
    expect(capture(() => requireText({ question: 42 }, 'question', '问题不能为空')).message).toBe('问题不能为空');
    expect(capture(() => requireText({ question: '   ' }, 'question', '问题不能为空')).message).toBe('问题不能为空');
    expect(requireText({ question: ' 保留原样 ' }, 'question', '问题不能为空')).toBe(' 保留原样 ');
  });

  it('optionalText 对空值/空串/空白返回 undefined，非文本报字段级错误', () => {
    expect(optionalText({}, 'keyword')).toBeUndefined();
    expect(optionalText({ keyword: null }, 'keyword')).toBeUndefined();
    expect(optionalText({ keyword: '' }, 'keyword')).toBeUndefined();
    expect(optionalText({ keyword: '   ' }, 'keyword')).toBeUndefined();
    expect(optionalText({ keyword: ' ACME ' }, 'keyword')).toBe(' ACME ');
    const invalid = capture(() => optionalText({ keyword: 12 }, 'keyword'));
    expect(invalid.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(invalid.message).toBe('「keyword」必须是文本');
    expect(invalid.details).toEqual({ field: 'keyword' });
  });

  it('enumValue 接受空值/空数组/数组首项，非法值报枚举错误', () => {
    expect(enumValue(undefined, ['纠错', '拒答'], '记忆类型')).toBeUndefined();
    expect(enumValue(null, ['纠错', '拒答'], '记忆类型')).toBeUndefined();
    expect(enumValue('', ['纠错', '拒答'], '记忆类型')).toBeUndefined();
    expect(enumValue([], ['纠错', '拒答'], '记忆类型')).toBeUndefined();
    expect(enumValue(['拒答', '纠错'], ['纠错', '拒答'], '记忆类型')).toBe('拒答');
    expect(enumValue('纠错', ['纠错', '拒答'], '记忆类型')).toBe('纠错');
    const notInEnum = capture(() => enumValue('未知', ['纠错', '拒答'], '记忆类型'));
    expect(notInEnum.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(notInEnum.message).toBe('记忆类型取值不在模型枚举范围内');
    expect(notInEnum.details).toEqual({ value: '未知' });
    const numeric = capture(() => enumValue([7], ['纠错', '拒答'], '记忆类型'));
    expect(numeric.message).toBe('记忆类型取值不在模型枚举范围内');
    expect(numeric.details).toEqual({ value: 7 });
  });

  it('requireEnum 拒绝空值并透传枚举非法错误', () => {
    const missing = capture(() => requireEnum(undefined, ['纠错', '拒答'], '记忆类型'));
    expect(missing.message).toBe('记忆类型不能为空');
    expect(missing.details).toEqual({ value: undefined });
    expect(capture(() => requireEnum('', ['纠错', '拒答'], '记忆类型')).message).toBe('记忆类型不能为空');
    expect(capture(() => requireEnum(null, ['纠错', '拒答'], '记忆类型')).message).toBe('记忆类型不能为空');
    expect(capture(() => requireEnum('未知', ['纠错', '拒答'], '记忆类型')).message).toBe(
      '记忆类型取值不在模型枚举范围内',
    );
    expect(requireEnum('拒答', ['纠错', '拒答'], '记忆类型')).toBe('拒答');
  });

  it('assertGovernanceExportFormat 只放行 CSV 与 XLSX', () => {
    expect(assertGovernanceExportFormat('CSV')).toBe('CSV');
    expect(assertGovernanceExportFormat('XLSX')).toBe('XLSX');
    const invalid = capture(() => assertGovernanceExportFormat('PDF'));
    expect(invalid.code).toBe(ERROR_CODES.REQUIRED_FIELD_MISSING);
    expect(invalid.message).toBe('导出格式仅支持 XLSX 与 CSV');
    expect(invalid.details).toEqual({ format: 'PDF' });
  });
});

describe('assertActionPermission 权限判定', () => {
  it('已授予权限时放行', () => {
    const fake = createFakeGovernanceGateway({ actor: ADMIN_ACTOR });
    expect(() => assertActionPermission(fake.gateway, CORRECTION_ACTION)).not.toThrow();
    expect(() => assertActionPermission(fake.gateway, EXPORT_ACTION)).not.toThrow();
  });

  it('缺权限时报 PERMISSION_DENIED 并带行为/行动点/缺失权限明细', () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR });
    const denied = capture(() => assertActionPermission(fake.gateway, CORRECTION_ACTION));
    expect(denied.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(denied.message).toBe('缺少执行「纠错记忆维护与复用」所需的权限');
    expect(denied.details).toEqual({
      behaviorRef: 'GOV-03',
      actionId: 'actCorrection',
      missingPermissions: ['PERM-GOV-03'],
    });
  });

  it('行为台账中查不到 behaviorRef 时以 behaviorRef 本身作为文案主体', () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR });
    const action: ClientActionContribution = {
      ...EXPORT_ACTION,
      actionId: 'actUnknown',
      behaviorRef: 'GOV-99',
      permissionRef: ['PERM-GOV-99'],
    };
    expect(() => assertActionPermission(fake.gateway, action)).toThrow(
      '缺少执行「GOV-99」所需的权限',
    );
  });
});

describe('failureOf 错误归一化', () => {
  it('DomainError 保留 code 与 message', () => {
    const failure = failureOf('actX', new DomainError(ERROR_CODES.NOT_FOUND, '对象不存在'));
    expect(failure).toEqual({
      actionId: 'actX',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '对象不存在',
    });
  });

  it('非 DomainError 统一折成 PRECONDITION_FAILED 并取 message/String', () => {
    expect(failureOf('actX', new Error('底层异常'))).toEqual({
      actionId: 'actX',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '底层异常',
    });
    expect(failureOf('actX', '字符串异常')).toEqual({
      actionId: 'actX',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '字符串异常',
    });
    expect(failureOf('actX', 500).message).toBe('500');
  });
});

describe('runAction 统一执行管道', () => {
  it('行动点不存在时报 NOT_FOUND，不执行 work', async () => {
    const fake = createFakeGovernanceGateway();
    let executed = false;
    const result = await runAction(fake.gateway, [EXPORT_ACTION], 'actMissing', () => {
      executed = true;
      return { message: '不会执行' };
    });
    expect(executed).toBe(false);
    expect(result).toEqual({
      actionId: 'actMissing',
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: '操作点不存在于当前界面',
    });
  });

  it('权限不足时不执行 work，返回 PERMISSION_DENIED', async () => {
    const fake = createFakeGovernanceGateway({ actor: NO_PERMISSION_ACTOR });
    let executed = false;
    const result = await runAction(fake.gateway, [CORRECTION_ACTION], 'actCorrection', () => {
      executed = true;
      return { message: '不会执行' };
    });
    expect(executed).toBe(false);
    expect(result.actionId).toBe('actCorrection');
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect(result.message).toBe('缺少执行「纠错记忆维护与复用」所需的权限');
  });

  it('成功时透传消息与数据', async () => {
    const fake = createFakeGovernanceGateway();
    const result = await runAction(fake.gateway, [EXPORT_ACTION], 'actExport', async () => ({
      message: '导出成功',
      data: { rows: 6 },
    }));
    expect(result).toEqual({
      actionId: 'actExport',
      ok: true,
      message: '导出成功',
      data: { rows: 6 },
    });
  });

  it('work 同步抛错或异步拒绝都归一到 failureOf，不向调用方冒泡', async () => {
    const fake = createFakeGovernanceGateway();
    const domain = await runAction(fake.gateway, [EXPORT_ACTION], 'actExport', () => {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出参数非法');
    });
    expect(domain).toMatchObject({
      actionId: 'actExport',
      ok: false,
      code: ERROR_CODES.INVALID_QUERY_PARAM,
      message: '导出参数非法',
    });

    const rejected = await runAction(fake.gateway, [EXPORT_ACTION], 'actExport', async () => {
      throw new Error('端口未装配');
    });
    expect(rejected).toMatchObject({
      actionId: 'actExport',
      ok: false,
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '端口未装配',
    });

    const thrown = await runAction(fake.gateway, [EXPORT_ACTION], 'actExport', () => {
      throw '纯字符串错误';
    });
    expect(thrown).toMatchObject({
      code: ERROR_CODES.PRECONDITION_FAILED,
      message: '纯字符串错误',
    });
  });
});
