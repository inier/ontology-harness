/** 数据源凭据加解密端口（M1 accessConfig：凭据加密保存、展示脱敏） */
export interface CredentialCipher {
  readonly name: string;
  /** 密钥是否为进程内临时生成（重启后旧密文不可解密） */
  readonly ephemeral: boolean;
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}
