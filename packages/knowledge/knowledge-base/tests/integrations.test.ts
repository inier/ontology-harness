import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type DocType } from '@ontology-harness/contracts';
import { LocalCredentialCipher } from '../src/integrations/credential-cipher.js';
import { maskAccessConfig } from '../src/integrations/credential-mask.js';
import { LocalDataSourceProvider } from '../src/integrations/local-data-source-provider.js';
import { LocalVectorIndexProvider } from '../src/integrations/local-index-provider.js';
import { LocalIndexStore, tokenize } from '../src/integrations/local-index-store.js';
import { LocalParseProvider } from '../src/integrations/local-parse-provider.js';
import { LocalRetrievalProvider } from '../src/integrations/local-retrieval-provider.js';
import {
  GRAPH_ENHANCEMENT_PENDING_REASON,
  UnavailableGraphRetrievalProvider,
} from '../src/integrations/unavailable-graph-provider.js';
import { codeOf, messageOf } from './helpers.js';

describe('本地凭据加密适配器', () => {
  it('同口令可往返，密文不含明文且每次 IV 不同', () => {
    const cipher = new LocalCredentialCipher('pass-phrase');
    const plain = '{"token":"abc"}';
    const first = cipher.encrypt(plain);
    const second = cipher.encrypt(plain);
    expect(first).not.toBe(second);
    expect(first).not.toContain('abc');
    expect(cipher.decrypt(first)).toBe(plain);
    expect(new LocalCredentialCipher('pass-phrase').decrypt(first)).toBe(plain);
    expect(cipher.ephemeral).toBe(false);
  });

  it('不同口令无法解密，抛 CREDENTIAL_INVALID 中文提示', () => {
    const cipher = new LocalCredentialCipher('pass-phrase');
    const other = new LocalCredentialCipher('another-pass');
    expect(messageOf(() => other.decrypt(cipher.encrypt('secret')))).toBe(
      '数据源凭据无法解密，请重新登记接入配置',
    );
    expect(codeOf(() => other.decrypt(cipher.encrypt('secret')))).toBe(ERROR_CODES.CREDENTIAL_INVALID);
  });

  it('密文格式非法直接拒绝', () => {
    const cipher = new LocalCredentialCipher('pass-phrase');
    expect(messageOf(() => cipher.decrypt('only-one-part'))).toBe('数据源凭据密文格式不正确');
    expect(messageOf(() => cipher.decrypt('a.b'))).toBe('数据源凭据密文格式不正确');
  });

  it('未提供口令时使用进程内随机密钥并标记 ephemeral', () => {
    const previous = process.env['ONTOLOGY_HARNESS_KB_SECRET'];
    delete process.env['ONTOLOGY_HARNESS_KB_SECRET'];
    try {
      const cipher = new LocalCredentialCipher();
      expect(cipher.ephemeral).toBe(true);
      expect(cipher.decrypt(cipher.encrypt('临时凭据'))).toBe('临时凭据');
      expect(codeOf(() => new LocalCredentialCipher().decrypt(cipher.encrypt('临时凭据')))).toBe(
        ERROR_CODES.CREDENTIAL_INVALID,
      );
    } finally {
      if (previous !== undefined) process.env['ONTOLOGY_HARNESS_KB_SECRET'] = previous;
    }
  });

  it('环境变量口令优先于随机密钥，空口令视为未提供', () => {
    const previous = process.env['ONTOLOGY_HARNESS_KB_SECRET'];
    process.env['ONTOLOGY_HARNESS_KB_SECRET'] = 'env-pass';
    try {
      expect(new LocalCredentialCipher().ephemeral).toBe(false);
      expect(new LocalCredentialCipher('').ephemeral).toBe(true);
    } finally {
      if (previous === undefined) delete process.env['ONTOLOGY_HARNESS_KB_SECRET'];
      else process.env['ONTOLOGY_HARNESS_KB_SECRET'] = previous;
    }
  });
});

describe('接入配置脱敏', () => {
  it('JSON 对象按键名脱敏，嵌套与数组同样处理', () => {
    const masked = maskAccessConfig(
      '{"endpoint":"https://example.invalid","token":"t","nested":{"password":"p","keep":1},"list":[{"apiKey":"k"},2]}',
    );
    expect(masked).toContain('"token":"***"');
    expect(masked).toContain('"password":"***"');
    expect(masked).toContain('"apiKey":"***"');
    expect(masked).toContain('"keep":1');
    expect(masked).toContain('"endpoint":"https://example.invalid"');
    expect(masked).not.toContain('"p"');
  });

  it('k=v 串按段脱敏，非敏感段保留', () => {
    expect(maskAccessConfig('endpoint=https://example.invalid;token=abc;password=xyz')).toBe(
      'endpoint=https://example.invalid;token=***;password=***',
    );
    expect(maskAccessConfig('a=1\nb=2')).toBe('a=1;b=2');
  });

  it('空串返回空，无法识别结构整体脱敏，坏 JSON 整体脱敏', () => {
    expect(maskAccessConfig('   ')).toBe('');
    expect(maskAccessConfig('plain-secret-text')).toBe('***');
    expect(maskAccessConfig('{bad json')).toBe('***');
    expect(maskAccessConfig('[1,2]')).toBe('[1,2]');
  });
});

describe('本地多模态解析适配器', () => {
  const provider = new LocalParseProvider();

  it('十种文档类型均支持，片段类别按类型映射', () => {
    const expected: Record<DocType, string> = {
      PDF: '文本',
      WORD: '文本',
      MARKDOWN: '文本',
      TXT: '文本',
      HTML: '文本',
      URL: '文本',
      EXCEL: '表格',
      IMAGE: '图片',
      AUDIO: '音频',
      VIDEO: '视频',
    };
    for (const [docType, modality] of Object.entries(expected)) {
      expect(provider.supports(docType as DocType)).toBe(true);
      const outcome = provider.parse({
        docCode: 'DOC-1',
        docName: '文档',
        docType: docType as DocType,
        fileSource: 'local',
        content: '正文',
      });
      expect(outcome.segments[0]?.modality).toBe(modality);
      expect(outcome.text).toBe('正文');
    }
  });

  it('正文缺失或全空白时抛 PROVIDER_UNAVAILABLE', () => {
    expect(codeOf(() => provider.parse({ docCode: 'DOC-1', docName: '文档', docType: 'PDF', fileSource: 'remote' }))).toBe(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
    );
    expect(messageOf(() => provider.parse({ docCode: 'DOC-1', docName: '产品说明', docType: 'PDF', fileSource: 'remote', content: '   ' }))).toBe(
      '本地解析适配器未取到文档正文，无法解析「产品说明」',
    );
  });
});

describe('本地索引存储与向量索引适配器', () => {
  it('tokenize 中英混排切分，索引 upsert 可复算 indexDocId/indexRef', () => {
    expect(tokenize('知识库 RAG 2026')).toEqual(['知', '识', '库', 'rag', '2026']);
    const store = new LocalIndexStore();
    const provider = new LocalVectorIndexProvider(store);
    expect(provider.available()).toBe(true);
    const result = provider.upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      chunks: [{ chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: '知识库检索', charCount: 5 }],
    });
    expect(result.indexDocId).toBe('idx_KB-1_DOC-1');
    expect(result.indexRefs).toEqual(['vec_CHK-1']);
    expect(store.indexDocIdOf('DOC-1')).toBe('idx_KB-1_DOC-1');
    expect(store.list('KB-1')).toHaveLength(1);
    expect(store.list('KB-2')).toHaveLength(0);
    expect(store.list()).toHaveLength(1);
  });

  it('重复 upsert 替换旧分块，removeDocument 清空文档索引', () => {
    const store = new LocalIndexStore();
    const provider = new LocalVectorIndexProvider(store);
    provider.upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      chunks: [
        { chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: '旧一', charCount: 2 },
        { chunkCode: 'CHK-2', chunkSeq: 2, chunkContent: '旧二', charCount: 2 },
      ],
    });
    provider.upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      chunks: [{ chunkCode: 'CHK-3', chunkSeq: 1, chunkContent: '新一', charCount: 2 }],
    });
    expect(store.list().map((chunk) => chunk.chunkCode)).toEqual(['CHK-3']);
    store.removeDocument('DOC-1');
    expect(store.list()).toHaveLength(0);
    expect(store.indexDocIdOf('DOC-1')).toBeUndefined();
  });

  it('默认构造自带独立存储', () => {
    const provider = new LocalVectorIndexProvider();
    expect(provider.upsertDocument({ kbCode: 'KB-1', docCode: 'DOC-1', chunks: [] }).indexDocId).toBe('idx_KB-1_DOC-1');
  });
});

describe('本地普通 RAG 检索适配器', () => {
  function seeded(): { store: LocalIndexStore; provider: LocalRetrievalProvider } {
    const store = new LocalIndexStore();
    new LocalVectorIndexProvider(store).upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      chunks: [
        { chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: '知识库检索链路', charCount: 7 },
        { chunkCode: 'CHK-2', chunkSeq: 2, chunkContent: '无关内容', charCount: 4 },
      ],
    });
    new LocalVectorIndexProvider(store).upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-2',
      chunks: [{ chunkCode: 'CHK-3', chunkSeq: 1, chunkContent: '检索', charCount: 2 }],
    });
    const provider = new LocalRetrievalProvider(store, (docCode) => (docCode === 'DOC-1' ? 'PDF' : 'TXT'));
    return { store, provider };
  }

  it('按词项重叠打分降序，同分按分块序号升序，topK 截断', () => {
    const { provider } = seeded();
    expect(provider.available()).toBe(true);
    const hits = provider.search({ kbCode: 'KB-1', keyword: '检索', topK: 5 });
    expect(hits.map((hit) => hit.chunkCode)).toEqual(['CHK-1', 'CHK-3']);
    expect(hits[0]?.score).toBe(1);
    expect(provider.search({ kbCode: 'KB-1', keyword: '检索', topK: 1 })).toHaveLength(1);
  });

  it('docType 过滤生效，无命中与空关键词返回空', () => {
    const { provider } = seeded();
    expect(provider.search({ kbCode: 'KB-1', keyword: '检索', docType: 'TXT', topK: 5 }).map((hit) => hit.docCode)).toEqual([
      'DOC-2',
    ]);
    expect(provider.search({ kbCode: 'KB-1', keyword: '不存在的词', topK: 5 })).toEqual([]);
    expect(provider.search({ kbCode: 'KB-1', keyword: '!!!', topK: 5 })).toEqual([]);
    expect(provider.search({ kbCode: 'KB-其他', keyword: '检索', topK: 5 })).toEqual([]);
  });

  it('未提供类型解析器时 docType 过滤不命中', () => {
    const store = new LocalIndexStore();
    new LocalVectorIndexProvider(store).upsertDocument({
      kbCode: 'KB-1',
      docCode: 'DOC-1',
      chunks: [{ chunkCode: 'CHK-1', chunkSeq: 1, chunkContent: '检索', charCount: 2 }],
    });
    const provider = new LocalRetrievalProvider(store);
    expect(provider.search({ kbCode: 'KB-1', keyword: '检索', docType: 'PDF', topK: 5 })).toEqual([]);
    expect(provider.search({ kbCode: 'KB-1', keyword: '检索', topK: 5 })).toHaveLength(1);
  });
});

describe('图谱增强检索扩展点（Slice 4）', () => {
  it('默认实现始终不可用并给出降级原因', () => {
    const provider = new UnavailableGraphRetrievalProvider();
    expect(provider.available()).toBe(false);
    expect(provider.unavailableReason()).toBe(GRAPH_ENHANCEMENT_PENDING_REASON);
    expect(codeOf(() => provider.search({ kbCode: 'KB-1', keyword: '检索', topK: 5 }))).toBe(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
    );
  });
});

describe('本地出站拉取适配器', () => {
  const provider = new LocalDataSourceProvider();

  it('supports 仅覆盖 API 拉取与对象存储', () => {
    expect(provider.supports('API 拉取')).toBe(true);
    expect(provider.supports('对象存储')).toBe(true);
    expect(provider.supports('文件上传')).toBe(false);
    expect(provider.supports('API 推送')).toBe(false);
  });

  it('从配置 documents 清单取回文档，不发起外网请求', () => {
    const documents = [{ docName: '远端.pdf', docType: 'PDF' as const, fileSource: 'https://example.invalid/a', fileSizeKb: 1 }];
    expect(
      provider.pull({
        dataSourceCode: 'DS-1',
        accessType: 'API 拉取',
        accessConfig: JSON.stringify({ documents }),
      }),
    ).toEqual(documents);
  });
});
