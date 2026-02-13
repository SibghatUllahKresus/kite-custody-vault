import { Pool, PoolClient } from 'pg';
import { config } from '../config';
import { KMSService } from '../services/kms.service';

export class PostgresClient {
  private pool: Pool;
  private kms: KMSService;

  constructor() {
    this.pool = new Pool({
      host: config.postgres.host,
      port: parseInt(config.postgres.port),
      database: config.postgres.database,
      user: config.postgres.user,
      password: config.postgres.password,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000, // Increased timeout
      ssl: {
        rejectUnauthorized: false, // RDS uses self-signed certificates, allow connection
      },
    });

    this.pool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL client', err);
    });

    this.kms = new KMSService();
  }

  /**
   * Retry connection with exponential backoff
   */
  private async retryConnection<T>(
    operation: () => Promise<T>,
    maxRetries: number = 3,
    delayMs: number = 1000
  ): Promise<T> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error: any) {
        lastError = error;
        const isConnectionError = 
          error.message?.includes('Connection terminated') ||
          error.message?.includes('timeout') ||
          error.message?.includes('ECONNREFUSED') ||
          error.code === 'ETIMEDOUT' ||
          error.code === 'ECONNREFUSED';

        if (isConnectionError && attempt < maxRetries) {
          const waitTime = delayMs * Math.pow(2, attempt - 1); // Exponential backoff
          console.log(`PostgreSQL connection failed (attempt ${attempt}/${maxRetries}), retrying in ${waitTime}ms...`);
          await new Promise(resolve => setTimeout(resolve, waitTime));
          continue;
        }
        throw error;
      }
    }
    
    throw lastError || new Error('Connection failed after retries');
  }

  /**
   * Initialize database tables
   */
  async initialize(): Promise<void> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        // Create shards table (stores shard 2)
      await client.query(`
        CREATE TABLE IF NOT EXISTS wallet_shards (
          wallet_id VARCHAR(255) PRIMARY KEY,
          shard_index INTEGER NOT NULL DEFAULT 2,
          shard TEXT NOT NULL,
          organization_id VARCHAR(255) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Create users table (email unique per organization)
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          user_id VARCHAR(255) PRIMARY KEY,
          organization_id VARCHAR(255) NOT NULL,
          email VARCHAR(255) NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (organization_id, email)
        )
      `);

        // Create wallets table (metadata only, no keys, generic EVM wallet)
        // user_id is optional - if provided, ensures one wallet per user per org
        await client.query(`
          CREATE TABLE IF NOT EXISTS wallets (
            wallet_id VARCHAR(255) PRIMARY KEY,
            organization_id VARCHAR(255) NOT NULL,
            address VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          )
        `);

        // Add user_id column if it doesn't exist (migration for existing tables)
        await client.query(`
          DO $$ 
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns 
              WHERE table_name = 'wallets' AND column_name = 'user_id'
            ) THEN
              ALTER TABLE wallets ADD COLUMN user_id VARCHAR(255);
            END IF;
          END $$;
        `);

        // Add unique constraint if it doesn't exist (migration for existing tables)
        await client.query(`
          DO $$ 
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint 
              WHERE conname = 'wallets_organization_id_user_id_key'
            ) THEN
              ALTER TABLE wallets ADD CONSTRAINT wallets_organization_id_user_id_key 
              UNIQUE (organization_id, user_id);
            END IF;
          EXCEPTION
            WHEN duplicate_object THEN NULL;
          END $$;
        `);

      // Create indexes
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_wallet_shards_org ON wallet_shards(organization_id)
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_users_org ON users(organization_id)
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_wallets_org ON wallets(organization_id)
      `);

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Store shard 2 in PostgreSQL (encrypted with KMS key 2)
   */
  async storeShard(walletId: string, shard: string, organizationId: string): Promise<void> {
    // Encrypt shard using KMS key 2
    const encryptedShard = await this.kms.encryptShard2(shard);

    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO wallet_shards (wallet_id, shard_index, shard, organization_id, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT (wallet_id) 
         DO UPDATE SET shard = $3, updated_at = CURRENT_TIMESTAMP`,
        [walletId, 2, encryptedShard, organizationId]
      );
    } finally {
      client.release();
    }
  }

  /**
   * Retrieve shard 2 from PostgreSQL (decrypted)
   */
  async getShard(walletId: string): Promise<string | null> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        'SELECT shard FROM wallet_shards WHERE wallet_id = $1',
        [walletId]
      );
      
      if (!result.rows[0]?.shard) {
        return null;
      }

      // Decrypt shard using KMS key 2
      const decryptedShard = await this.kms.decryptShard2(result.rows[0].shard);
      return decryptedShard;
    } finally {
      client.release();
    }
  }

  /**
   * Store user
   */
  async storeUser(userId: string, organizationId: string, email: string, passwordHash: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO users (user_id, organization_id, email, password_hash, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) 
         DO UPDATE SET email = $3, password_hash = $4, updated_at = CURRENT_TIMESTAMP`,
        [userId, organizationId, email, passwordHash]
      );
    } finally {
      client.release();
    }
  }

  /**
   * Get user by email (first match globally)
   */
  async getUserByEmail(email: string): Promise<any | null> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        'SELECT * FROM users WHERE email = $1 ORDER BY created_at ASC',
        [email]
      );
      return result.rows[0] || null;
    } finally {
      client.release();
    }
  }

  /**
   * Get user by email within an organization
   */
  async getUserByEmailAndOrganization(email: string, organizationId: string): Promise<any | null> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        const result = await client.query(
          'SELECT * FROM users WHERE email = $1 AND organization_id = $2 ORDER BY created_at ASC',
          [email, organizationId]
        );
        return result.rows[0] || null;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: string): Promise<any | null> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        const result = await client.query(
          'SELECT * FROM users WHERE user_id = $1',
          [userId]
        );
        return result.rows[0] || null;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Update user's organization
   */
  async updateUserOrganization(userId: string, organizationId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        'UPDATE users SET organization_id = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
        [organizationId, userId]
      );
    } finally {
      client.release();
    }
  }

  /**
   * Get users by organization
   */
  async getUsersByOrganization(organizationId: string): Promise<any[]> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        'SELECT * FROM users WHERE organization_id = $1 ORDER BY created_at DESC',
        [organizationId]
      );
      return result.rows;
    } finally {
      client.release();
    }
  }

  /**
   * Store wallet metadata (generic EVM wallet, no chainId)
   * user_id is optional - if provided, ensures one wallet per user per org
   */
  async storeWallet(walletId: string, organizationId: string, address: string, userId?: string): Promise<void> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        await client.query(
          `INSERT INTO wallets (wallet_id, organization_id, user_id, address, updated_at)
           VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
           ON CONFLICT (wallet_id) 
           DO UPDATE SET address = $4, updated_at = CURRENT_TIMESTAMP`,
          [walletId, organizationId, userId || null, address]
        );
      } finally {
        client.release();
      }
    });
  }

  /**
   * Check if user already has a wallet in the organization
   */
  async getUserWalletInOrganization(userId: string, organizationId: string): Promise<any | null> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        const result = await client.query(
          'SELECT * FROM wallets WHERE user_id = $1 AND organization_id = $2 LIMIT 1',
          [userId, organizationId]
        );
        return result.rows[0] || null;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Get wallet by ID
   */
  async getWallet(walletId: string): Promise<any | null> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        'SELECT * FROM wallets WHERE wallet_id = $1',
        [walletId]
      );
      return result.rows[0] || null;
    } finally {
      client.release();
    }
  }

  /**
   * Get wallets by organization (with user information)
   */
  async getWalletsByOrganization(organizationId: string): Promise<any[]> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        const result = await client.query(
          `SELECT w.*, u.email as user_email, u.user_id 
           FROM wallets w
           LEFT JOIN users u ON w.user_id = u.user_id
           WHERE w.organization_id = $1
           ORDER BY w.created_at DESC`,
          [organizationId]
        );
        return result.rows;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Get wallets by user in organization
   */
  async getWalletsByUser(userId: string, organizationId: string): Promise<any[]> {
    return this.retryConnection(async () => {
      const client = await this.pool.connect();
      try {
        const result = await client.query(
          `SELECT w.*, u.email as user_email
           FROM wallets w
           JOIN users u ON w.user_id = u.user_id
           WHERE w.user_id = $1 AND w.organization_id = $2
           ORDER BY w.created_at DESC`,
          [userId, organizationId]
        );
        return result.rows;
      } finally {
        client.release();
      }
    });
  }

  /**
   * Close the connection pool
   */
  async close(): Promise<void> {
    await this.pool.end();
  }
}
