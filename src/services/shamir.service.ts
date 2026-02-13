import * as secrets from 'secrets.js-grempe';

/**
 * Shamir Secret Sharing Service
 * Implements 2/3 threshold secret sharing
 */
export class ShamirService {
  /**
   * Split a secret into 3 shards with threshold of 2
   * @param secret - The secret to split (mnemonic phrase)
   * @returns Array of 3 shard hex strings
   */
  static splitSecret(secret: string): string[] {
    const secretBuffer = Buffer.from(secret, 'utf-8');
    const secretHex = secretBuffer.toString('hex');
    
    // Split into 3 shares with threshold of 2
    const shares = secrets.share(secretHex, 3, 2);
    return shares;
  }

  /**
   * Combine shards to reconstruct the secret
   * Requires at least 2 out of 3 shards
   * @param shards - Array of shard hex strings (minimum 2 required)
   * @returns Reconstructed secret as string
   */
  static combineShards(shards: string[]): string {
    if (shards.length < 2) {
      throw new Error('At least 2 shards are required to reconstruct the secret');
    }
    
    if (shards.length > 3) {
      throw new Error('Maximum 3 shards allowed');
    }

    const secretHex = secrets.combine(shards);
    const secretBuffer = Buffer.from(secretHex, 'hex');
    return secretBuffer.toString('utf-8');
  }

  /**
   * Convert shard hex string to base64 string for storage
   */
  static shardToBase64(shard: string): string {
    return Buffer.from(shard, 'hex').toString('base64');
  }

  /**
   * Convert base64 string back to shard hex string
   */
  static base64ToShard(base64: string): string {
    return Buffer.from(base64, 'base64').toString('hex');
  }
}
