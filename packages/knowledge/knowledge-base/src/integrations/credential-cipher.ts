import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { DomainError, ERROR_CODES } from '@ontology-harness/contracts';
import type { CredentialCipher } from '../contracts/credential-cipher.js';

const ALGORITHM = 'aes-256-gcm';
const SALT = 'ontology-harness-kb-credential';

/**
 * 本地凭据加密：AES-256-GCM，密钥由配置口令经 scrypt 派生。
 * 未提供口令时生成进程内随机密钥（ephemeral=true），重启后旧密文不可解密——
 * 不在代码中硬编码任何密钥；生产部署必须由宿主注入口令。
 */
export class LocalCredentialCipher implements CredentialCipher {
  readonly name = 'local-aes-256-gcm';
  readonly ephemeral: boolean;
  private readonly key: Buffer;

  constructor(secret?: string) {
    const provided = secret ?? process.env['ONTOLOGY_HARNESS_KB_SECRET'];
    if (provided === undefined || provided.length === 0) {
      this.ephemeral = true;
      this.key = randomBytes(32);
    } else {
      this.ephemeral = false;
      this.key = scryptSync(provided, SALT, 32);
    }
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.');
  }

  decrypt(cipherText: string): string {
    const parts = cipherText.split('.');
    if (parts.length !== 3) {
      throw new DomainError(ERROR_CODES.CREDENTIAL_INVALID, '数据源凭据密文格式不正确', {
        attribute: 'accessConfig',
      });
    }
    try {
      const [iv, tag, payload] = parts as [string, string, string];
      const decipher = createDecipheriv(ALGORITHM, this.key, Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(payload, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new DomainError(ERROR_CODES.CREDENTIAL_INVALID, '数据源凭据无法解密，请重新登记接入配置', {
        attribute: 'accessConfig',
        ephemeral: this.ephemeral,
      });
    }
  }
}
