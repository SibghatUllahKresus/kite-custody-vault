import { ethers } from 'ethers';
import { MnemonicService } from './mnemonic.service';
import { DynamoDBClient } from '../storage/dynamodb.client';
import { PostgresClient } from '../storage/postgres.client';
import { S3Client } from '../storage/s3.client';
import { v4 as uuidv4 } from 'uuid';

export class WalletService {
  private dynamodb: DynamoDBClient;
  private postgres: PostgresClient;
  private s3: S3Client;

  constructor() {
    this.dynamodb = new DynamoDBClient();
    this.postgres = new PostgresClient();
    this.s3 = new S3Client();
  }

  /**
   * Create a new wallet for a user in an organization
   * Generates mnemonic, splits into 3 shards, stores them separately
   * Returns wallet ID and address (never returns the full mnemonic)
   * Wallets are generic EVM-compatible (no chainId needed)
   * 
   * @param organizationId - Organization ID
   * @param userId - User ID (required - wallets belong to users)
   */
  async createWallet(organizationId: string, userId: string): Promise<{
    walletId: string;
    address: string;
    userId: string;
  }> {
    if (!userId) {
      throw new Error('userId is required. Wallets belong to users in an organization.');
    }
    // Check if user already has a wallet in this org (one wallet per user per org)
    const existingWallet = await this.postgres.getUserWalletInOrganization(userId, organizationId);
    if (existingWallet) {
      throw new Error(`User already has a wallet in this organization. One wallet per user per organization is allowed.`);
    }

    // Generate mnemonic and split into shards
    const { mnemonic, shards } = MnemonicService.generateAndSplitMnemonic();

    // Generate wallet address from mnemonic
    const wallet = ethers.Wallet.fromPhrase(mnemonic);
    const address = wallet.address;

    // Generate wallet ID
    const walletId = uuidv4();

    // Store all three shards in parallel (faster than sequential)
    await Promise.all([
      this.dynamodb.storeShard(walletId, shards[0], organizationId),
      this.postgres.storeShard(walletId, shards[1], organizationId),
      this.s3.storeShard(walletId, shards[2], organizationId),
    ]);

    // Store wallet metadata (no keys, no chainId - generic EVM wallet)
    await this.postgres.storeWallet(walletId, organizationId, address, userId);

    // Return wallet ID, address, and userId (never the mnemonic)
    return {
      walletId,
      address,
      userId,
    };
  }

  /**
   * Get wallet by ID (returns only metadata, no keys, with user info)
   */
  async getWallet(walletId: string, organizationId: string): Promise<{
    walletId: string;
    address: string;
    userId?: string;
    userEmail?: string;
    createdAt?: string;
  } | null> {
    const wallet = await this.postgres.getWallet(walletId);
    
    if (!wallet || wallet.organization_id !== organizationId) {
      return null;
    }

    // Get user info if wallet has userId
    let userEmail: string | undefined;
    if (wallet.user_id) {
      const user = await this.postgres.getUserById(wallet.user_id);
      userEmail = user?.email;
    }

    return {
      walletId: wallet.wallet_id,
      address: wallet.address,
      userId: wallet.user_id,
      userEmail,
      createdAt: wallet.created_at,
    };
  }

  /**
   * List wallets for an organization (with user information)
   */
  async listWallets(organizationId: string): Promise<Array<{
    walletId: string;
    address: string;
    userId?: string;
    userEmail?: string;
    createdAt?: string;
  }>> {
    const wallets = await this.postgres.getWalletsByOrganization(organizationId);
    
    return wallets.map(wallet => ({
      walletId: wallet.wallet_id,
      address: wallet.address,
      userId: wallet.user_id,
      userEmail: wallet.user_email,
      createdAt: wallet.created_at,
    }));
  }

  /**
   * Get wallets for a specific user in organization
   */
  async getWalletsByUser(userId: string, organizationId: string): Promise<Array<{
    walletId: string;
    address: string;
    userId: string;
    userEmail?: string;
    createdAt?: string;
  }>> {
    const wallets = await this.postgres.getWalletsByUser(userId, organizationId);
    
    return wallets.map(wallet => ({
      walletId: wallet.wallet_id,
      address: wallet.address,
      userId: wallet.user_id,
      userEmail: wallet.user_email,
      createdAt: wallet.created_at,
    }));
  }

  /**
   * Get shards for a wallet (for signing service)
   * Returns 2 out of 3 shards (DynamoDB and PostgreSQL)
   * Note: This service never returns all 3 shards together
   */
  async getShardsForSigning(walletId: string, organizationId: string): Promise<{
    shard1: string | null;
    shard2: string | null;
  }> {
    // Fetch both shards in parallel, then verify wallet belongs to organization
    const [shard1, shard2] = await Promise.all([
      this.dynamodb.getShard(walletId),
      this.postgres.getShard(walletId),
    ]);

    const wallet = await this.postgres.getWallet(walletId);
    if (!wallet || wallet.organization_id !== organizationId) {
      throw new Error('Wallet not found or access denied');
    }

    return {
      shard1,
      shard2,
    };
  }
}
