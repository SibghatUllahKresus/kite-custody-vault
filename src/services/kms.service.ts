import { KMSClient, EncryptCommand, DecryptCommand } from '@aws-sdk/client-kms';
import { config } from '../config';

export class KMSService {
  private client: KMSClient;

  constructor() {
    this.client = new KMSClient({
      region: config.aws.region,
      credentials: {
        accessKeyId: config.aws.accessKeyId,
        secretAccessKey: config.aws.secretAccessKey,
      },
    });
  }

  async encrypt(keyId: string, plaintext: string): Promise<string> {
    // plaintext is hex-encoded shard string
    // Handle odd-length hex strings by padding with '0' at the end
    // Store original length to restore it during decryption
    const isOddLength = plaintext.length % 2 !== 0;
    const paddedHex = isOddLength ? plaintext + '0' : plaintext;
    
    // Convert hex to binary for KMS encryption
    const plaintextBuffer = Buffer.from(paddedHex, 'hex');
    
    const command = new EncryptCommand({
      KeyId: keyId,
      Plaintext: plaintextBuffer,
    });

    const response = await this.client.send(command);
    
    if (!response.CiphertextBlob) {
      throw new Error('Encryption failed: No ciphertext returned');
    }

    // Return encrypted data as base64 for storage
    // Also prepend a marker if original was odd length
    const encryptedBase64 = Buffer.from(response.CiphertextBlob).toString('base64');
    return isOddLength ? 'O' + encryptedBase64 : 'E' + encryptedBase64;
  }

  async decrypt(ciphertext: string): Promise<string> {
    // ciphertext format: 'O' or 'E' + base64-encoded encrypted data
    // 'O' = odd length, 'E' = even length
    const isOddLength = ciphertext[0] === 'O';
    const encryptedBase64 = ciphertext.substring(1);
    
    const ciphertextBuffer = Buffer.from(encryptedBase64, 'base64');
    
    const command = new DecryptCommand({
      CiphertextBlob: ciphertextBuffer,
    });

    const response = await this.client.send(command);
    
    if (!response.Plaintext) {
      throw new Error('Decryption failed: No plaintext returned');
    }

    // response.Plaintext is Uint8Array - convert to Buffer then to hex
    const plaintextBuffer = Buffer.from(response.Plaintext);
    let hexString = plaintextBuffer.toString('hex');
    
    // Remove padding if original was odd length
    if (isOddLength && hexString.length > 0) {
      hexString = hexString.substring(0, hexString.length - 1);
    }
    
    return hexString;
  }

  async encryptShard1(shard: string): Promise<string> {
    return this.encrypt(config.kms.keys.shard1, shard);
  }

  async decryptShard1(encryptedShard: string): Promise<string> {
    return this.decrypt(encryptedShard);
  }

  async encryptShard2(shard: string): Promise<string> {
    return this.encrypt(config.kms.keys.shard2, shard);
  }

  async decryptShard2(encryptedShard: string): Promise<string> {
    return this.decrypt(encryptedShard);
  }

  async encryptShard3(shard: string): Promise<string> {
    return this.encrypt(config.kms.keys.shard3, shard);
  }

  async decryptShard3(encryptedShard: string): Promise<string> {
    return this.decrypt(encryptedShard);
  }
}
