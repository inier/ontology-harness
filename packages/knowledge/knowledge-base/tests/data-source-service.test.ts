import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@ontology-harness/contracts';
import { LocalCredentialCipher } from '../src/integrations/credential-cipher.js';
import {
  ACTOR,
  TEST_SECRET,
  codeOf,
  createEnabledKb,
  createHarness,
  createPullDataSource,
  createUploadDataSource,
  messageOf,
  patchKb,
} from './helpers.js';

describe('FUNC-33 登记/维护知识数据源', () => {
  it('新建默认启用，凭据加密落库、视图只出脱敏值', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode);
    expect(ds.enabledStatus).toBe('启用');
    expect(ds.kbName).toBe('产品知识库');
    expect(ds.accessConfigMasked).toContain('"token":"***"');
    expect(ds.accessConfigMasked).not.toContain('secret-token');
    const stored = harness.store.dataSources.list()[0];
    expect(stored?.accessConfigCipher).not.toContain('secret-token');
    expect(new LocalCredentialCipher(TEST_SECRET).decrypt(stored?.accessConfigCipher as string)).toContain('secret-token');
  });

  it('四种接入类型均可登记', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const types = ['文件上传', 'API 拉取', '对象存储', 'API 推送'] as const;
    types.forEach((accessType, index) => {
      const ds = harness.api.saveDataSource(ACTOR, {
        kbCode: kb.kbCode,
        dataSourceName: `通道-${index}`,
        accessType,
        accessConfig: '{}',
      });
      expect(ds.accessType).toBe(accessType);
    });
    expect(harness.api.listDataSources(ACTOR, { kbCode: kb.kbCode }).total).toBe(4);
  });

  it('名称必填、接入类型须在字典内、同库名称唯一（INV-20）', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    createUploadDataSource(harness, kb.kbCode);
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { kbCode: kb.kbCode, dataSourceName: ' ', accessType: '文件上传', accessConfig: '{}' }))).toBe(
      '数据源名称不能为空',
    );
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { kbCode: kb.kbCode, dataSourceName: '新通道', accessType: 'FTP' as never, accessConfig: '{}' }))).toBe(
      '接入类型不在允许范围内',
    );
    expect(messageOf(() => createUploadDataSource(harness, kb.kbCode))).toBe('同一知识库下数据源名称不可重复');
    expect(codeOf(() => createUploadDataSource(harness, kb.kbCode))).toBe(ERROR_CODES.INV_20);
    const other = createEnabledKb(harness, '另一个库');
    expect(createUploadDataSource(harness, other.kbCode).dataSourceName).toBe('手工上传');
  });

  it('新建时接入配置必填；知识库不存在或已作废拒绝登记', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { kbCode: kb.kbCode, dataSourceName: '缺配置', accessType: '文件上传' }))).toBe(
      '接入配置不能为空',
    );
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { kbCode: 'KB-缺失', dataSourceName: '任意', accessType: '文件上传', accessConfig: '{}' }))).toBe(
      '知识库不存在或已删除',
    );
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => createUploadDataSource(harness, kb.kbCode))).toBe('已作废的知识库不允许维护数据源');
  });

  it('维护省略 accessConfig 保留原凭据，提供新配置则重新加密', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode);
    const before = harness.store.dataSources.list()[0]?.accessConfigCipher;
    const renamed = harness.api.saveDataSource(ACTOR, {
      dataSourceCode: ds.dataSourceCode,
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取-改名',
      accessType: 'API 拉取',
      remark: '维护备注',
    });
    expect(renamed.dataSourceName).toBe('远端拉取-改名');
    expect(renamed.remark).toBe('维护备注');
    expect(harness.store.dataSources.list()[0]?.accessConfigCipher).toBe(before);
    harness.api.saveDataSource(ACTOR, {
      dataSourceCode: ds.dataSourceCode,
      kbCode: kb.kbCode,
      dataSourceName: '远端拉取-改名',
      accessType: 'API 拉取',
      accessConfig: '{"token":"new-token"}',
    });
    const after = harness.store.dataSources.list()[0]?.accessConfigCipher as string;
    expect(after).not.toBe(before);
    expect(new LocalCredentialCipher(TEST_SECRET).decrypt(after)).toBe('{"token":"new-token"}');
  });

  it('维护时数据源不属于该知识库则拒绝，空白新配置拒绝', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const other = createEnabledKb(harness, '另一个库');
    const ds = createUploadDataSource(harness, kb.kbCode);
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, kbCode: other.kbCode, dataSourceName: '手工上传', accessType: '文件上传' }))).toBe(
      '数据源不属于该知识库',
    );
    expect(messageOf(() => harness.api.saveDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, kbCode: kb.kbCode, dataSourceName: '手工上传', accessType: '文件上传', accessConfig: '  ' }))).toBe(
      '接入配置不能为空',
    );
    expect(codeOf(() => harness.api.saveDataSource(ACTOR, { dataSourceCode: 'DS-缺失', kbCode: kb.kbCode, dataSourceName: '手工上传', accessType: '文件上传' }))).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('启停维护改 enabledStatus，已作废知识库拒绝维护', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createUploadDataSource(harness, kb.kbCode);
    expect(harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '停用' }).enabledStatus).toBe('停用');
    expect(harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '启用' }).enabledStatus).toBe('启用');
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '停用' }))).toBe(
      '已作废的知识库不允许维护数据源',
    );
    expect(codeOf(() => harness.api.toggleDataSource(ACTOR, { dataSourceCode: 'DS-缺失', action: '停用' }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('列表按知识库/接入类型/启用状态过滤并分页', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    createUploadDataSource(harness, kb.kbCode);
    createPullDataSource(harness, kb.kbCode);
    expect(harness.api.listDataSources(ACTOR, { accessType: 'API 拉取' }).total).toBe(1);
    expect(harness.api.listDataSources(ACTOR, { enabledStatus: '停用' }).total).toBe(0);
    const page = harness.api.listDataSources(ACTOR, { page: 1, pageSize: 1 });
    expect(page.total).toBe(2);
    expect(page.rows).toHaveLength(1);
    expect(messageOf(() => harness.api.listDataSources(ACTOR, { pageSize: 200 }))).toBe('每页条数不得超过 100');
  });
});

describe('FUNC-34 触发数据源同步（内联 B-13 入库）', () => {
  const remote = [
    { docName: '远端一.pdf', docType: 'PDF' as const, fileSource: 'https://example.invalid/1.pdf', fileSizeKb: 5, content: '远端正文一' },
    { docName: '远端二.txt', docType: 'TXT' as const, fileSource: 'https://example.invalid/2.txt', fileSizeKb: 2, content: '远端正文二' },
  ];

  it('拉取入库置待解析、回填 lastSyncTime 与知识库统计', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, remote);
    const result = harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode });
    expect(result.ingestedDocuments).toHaveLength(2);
    expect(result.ingestedDocuments.every((doc) => doc.docStatus === '待解析')).toBe(true);
    expect(result.ingestedDocuments[0]?.dataSourceCode).toBe(ds.dataSourceCode);
    expect(result.documentCount).toBe(2);
    expect(result.dataSource.lastSyncTime).toBe('2026-12-30T10:00:00.000Z');
    expect(result.dataSource.accessConfigMasked).not.toContain('secret-token');
  });

  it('空清单同步成功但零入库', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, []);
    const result = harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode });
    expect(result.ingestedDocuments).toEqual([]);
    expect(result.documentCount).toBe(0);
  });

  it('数据源未启用/接入类型不可同步/不存在时前置失败', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, remote);
    harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '停用' });
    expect(messageOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }))).toBe(
      '数据源未启用，不能触发同步',
    );
    harness.api.toggleDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode, action: '启用' });
    const upload = createUploadDataSource(harness, kb.kbCode);
    expect(messageOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: upload.dataSourceCode }))).toBe(
      '仅 API 拉取与对象存储支持触发同步',
    );
    expect(codeOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: upload.dataSourceCode }))).toBe(
      ERROR_CODES.ACCESS_TYPE_UNSUPPORTED,
    );
    expect(codeOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: 'DS-缺失' }))).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('对象存储接入类型同样可同步', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = harness.api.saveDataSource(ACTOR, {
      kbCode: kb.kbCode,
      dataSourceName: '对象存储桶',
      accessType: '对象存储',
      accessConfig: JSON.stringify({ bucket: 'kb', documents: remote }),
    });
    expect(harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }).documentCount).toBe(2);
  });

  it('provider 拉取失败整体回滚：文档与 lastSyncTime 都不落库', () => {
    const harness = createHarness({
      dataSourceProvider: {
        name: 'broken',
        supports: () => true,
        pull: () => {
          throw new Error('远端不可达');
        },
      },
    });
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, remote);
    expect(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode })).toThrowError('远端不可达');
    expect(harness.api.listDocuments(ACTOR).total).toBe(0);
    expect(harness.api.listDataSources(ACTOR).rows[0]?.lastSyncTime).toBeUndefined();
  });

  it('远端文档字段非法时整批回滚（不留半批文档）', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, [remote[0], { ...remote[1], fileSizeKb: 0 }]);
    expect(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode })).toThrowError(
      '文件大小必须大于 0',
    );
    expect(harness.api.listDocuments(ACTOR).total).toBe(0);
  });

  it('知识库已作废时 B-13 拒绝入库', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, remote);
    patchKb(harness, kb.kbCode, { kbStatus: '已作废' });
    expect(messageOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }))).toBe(
      '所属知识库已作废，不能入库文档',
    );
  });

  it('接入配置非法 JSON 时 provider 报凭据错误', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = harness.api.saveDataSource(ACTOR, {
      kbCode: kb.kbCode,
      dataSourceName: '坏配置',
      accessType: 'API 拉取',
      accessConfig: 'not-json',
    });
    expect(codeOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }))).toBe(
      ERROR_CODES.CREDENTIAL_INVALID,
    );
  });

  it('接入配置缺 documents 清单时 provider 不可用', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = harness.api.saveDataSource(ACTOR, {
      kbCode: kb.kbCode,
      dataSourceName: '无清单',
      accessType: 'API 拉取',
      accessConfig: '{"endpoint":"https://example.invalid"}',
    });
    expect(codeOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }))).toBe(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
    );
  });

  it('凭据无法解密时同步失败并给出中文提示', () => {
    const harness = createHarness();
    const kb = createEnabledKb(harness);
    const ds = createPullDataSource(harness, kb.kbCode, remote);
    const record = harness.store.dataSources.list()[0];
    harness.store.dataSources.update({ ...(record as typeof record), accessConfigCipher: 'broken-cipher' });
    expect(messageOf(() => harness.api.syncDataSource(ACTOR, { dataSourceCode: ds.dataSourceCode }))).toBe(
      '数据源凭据密文格式不正确',
    );
  });
});
