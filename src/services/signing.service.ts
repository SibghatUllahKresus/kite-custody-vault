import { ethers } from 'ethers';
import { DynamoDBClient } from '../storage/dynamodb.client';
import { PostgresClient } from '../storage/postgres.client';
import { ShamirService } from './shamir.service';

export class SigningService {
  private dynamodb: DynamoDBClient;
  private postgres: PostgresClient;

  constructor() {
    this.dynamodb = new DynamoDBClient();
    this.postgres = new PostgresClient();
  }

  /**
   * Retrieve 2 shards (DynamoDB and PostgreSQL) and reconstruct mnemonic
   * Shamir Secret Sharing uses 2/3 threshold, so only 2 shards are needed
   */
  async reconstructMnemonic(walletId: string, organizationId: string): Promise<string> {
    // Retrieve 2 shards (sufficient for 2/3 threshold)
    // Handle both old format (base64) and new format (hex)
    const [shard1Raw, shard2Raw] = await Promise.all([
      this.dynamodb.getShard(walletId),
      this.postgres.getShard(walletId),
    ]);

    if (!shard1Raw || !shard2Raw) {
      throw new Error('Failed to retrieve shards. Both DynamoDB and PostgreSQL shards are required.');
    }

    // Convert to hex - handle both base64 (old format) and hex (new format)
    let shard1Hex: string;
    let shard2Hex: string;
    
    try {
      // Check if shard is base64 (old format) or hex (new format)
      // Base64 strings contain A-Z, a-z, 0-9, +, /, = and are typically longer
      // Hex strings contain only 0-9, a-f, A-F
      const isBase64_1 = /^[A-Za-z0-9+/=]+$/.test(shard1Raw) && !/^[0-9a-fA-F]+$/.test(shard1Raw);
      const isBase64_2 = /^[A-Za-z0-9+/=]+$/.test(shard2Raw) && !/^[0-9a-fA-F]+$/.test(shard2Raw);
      
      if (isBase64_1) {
        shard1Hex = ShamirService.base64ToShard(shard1Raw);
      } else {
        shard1Hex = shard1Raw;
      }
      
      if (isBase64_2) {
        shard2Hex = ShamirService.base64ToShard(shard2Raw);
      } else {
        shard2Hex = shard2Raw;
      }
      
      // Validate hex format
      if (!/^[0-9a-fA-F]+$/.test(shard1Hex) || !/^[0-9a-fA-F]+$/.test(shard2Hex)) {
        throw new Error('Invalid shard format. Shards must be valid hex strings.');
      }
    } catch (error: any) {
      throw new Error('Failed to convert shards to hex. Shards may be invalid or corrupted.');
    }

    // Combine 2 shards to reconstruct mnemonic (2/3 threshold - only need 2)
    // Let secrets.js-grempe handle validation - it will throw if shards are invalid
    let mnemonic: string;
    try {
      const shards = [shard1Hex, shard2Hex];
      mnemonic = ShamirService.combineShards(shards);
      
      // Validate mnemonic length (should be a space-separated string of words)
      if (!mnemonic || mnemonic.trim().length === 0) {
        throw new Error('Reconstructed mnemonic is empty');
      }
      
      // Check if mnemonic looks valid (should contain spaces for word separation)
      const words = mnemonic.trim().split(/\s+/);
      if (words.length < 12 || words.length > 24) {
        throw new Error(`Invalid mnemonic word count: ${words.length} (expected 12-24 words). Mnemonic length: ${mnemonic.length} chars`);
      }
    } catch (error: any) {
      // Do not include shard content in errors (logs must not contain secret material)
      throw new Error('Failed to combine shards. Shards may be corrupted, from different wallets, or stored incorrectly.');
    }

    return mnemonic;
  }

  /**
   * Sign a transaction from unsignedRaw hex string
   */
  async signTransactionFromHex(
    walletId: string,
    organizationId: string,
    unsignedRaw: string
  ): Promise<{
    signedTransaction: ethers.Transaction;
    signedHex: string;
    transactionHash: string;
    r: string;
    s: string;
    v: number;
  }> {
    // Parse unsigned transaction from hex
    const unsignedTx = ethers.Transaction.from(unsignedRaw);

    // Reconstruct mnemonic from shards
    const mnemonic = await this.reconstructMnemonic(walletId, organizationId);

    // Derive wallet from mnemonic
    const wallet = ethers.Wallet.fromPhrase(mnemonic);

    // Sign the transaction
    const signedTx = await wallet.signTransaction(unsignedTx);

    // Parse signed transaction to extract details
    const tx = ethers.Transaction.from(signedTx);

    return {
      signedTransaction: tx,
      signedHex: signedTx,
      transactionHash: tx.hash || '',
      r: tx.signature?.r || '',
      s: tx.signature?.s || '',
      v: tx.signature?.v || 0,
    };
  }

  /**
   * Sign a transaction (legacy method - kept for backward compatibility)
   */
  async signTransaction(
    walletId: string,
    organizationId: string,
    unsignedTransaction: ethers.TransactionRequest
  ): Promise<{
    signedTransaction: ethers.Transaction;
    signedHex: string;
    transactionHash: string;
    r: string;
    s: string;
    v: number;
  }> {
    // Reconstruct mnemonic from shards
    const mnemonic = await this.reconstructMnemonic(walletId, organizationId);

    // Derive wallet from mnemonic
    const wallet = ethers.Wallet.fromPhrase(mnemonic);

    // Sign the transaction
    const signedTx = await wallet.signTransaction(unsignedTransaction);

    // Parse signed transaction to extract details
    const tx = ethers.Transaction.from(signedTx);

    return {
      signedTransaction: tx,
      signedHex: signedTx,
      transactionHash: tx.hash || '',
      r: tx.signature?.r || '',
      s: tx.signature?.s || '',
      v: tx.signature?.v || 0,
    };
  }

  /**
   * Clean up resources
   */
  async close(): Promise<void> {
    await this.postgres.close();
  }
}
