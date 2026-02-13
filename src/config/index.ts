import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// Required string — no defaults; throw with clear message if missing (avoids wrong-account risk)
const requiredEnv = (envKey: string) =>
  z.string().min(1, `${envKey} is required in .env (no default allowed for security)`);

const configSchema = z.object({
  port: z.string().default('3001'),
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
  // Strict authentication – only KITE Custody Orchestrator can call
  allowedTransactionServiceUrl: z.string().url().optional(),
  allowedApiKey: z.string().optional(), // API key for Orchestrator (must match WALLET_SERVICE_API_KEY there)
  allowedOrchestratorIps: z.string().optional(), // Comma-separated list of orchestrator IP addresses (REQUIRED in production)
  // AWS Configuration (all required — no defaults)
  aws: z.object({
    region: requiredEnv('AWS_REGION'),
    accessKeyId: requiredEnv('AWS_ACCESS_KEY_ID'),
    secretAccessKey: requiredEnv('AWS_SECRET_ACCESS_KEY'),
  }),
  // KMS Keys for encrypting/decrypting shards (required — no defaults to avoid wrong-account risk)
  kms: z.object({
    keys: z.object({
      shard1: requiredEnv('KMS_KEY_SHARD1'),
      shard2: requiredEnv('KMS_KEY_SHARD2'),
      shard3: requiredEnv('KMS_KEY_SHARD3'),
    }),
  }),
  // DynamoDB Configuration (required — no default table name)
  dynamodb: z.object({
    tableShards: requiredEnv('DYNAMODB_TABLE_SHARDS'),
  }),
  // S3 Configuration (required bucket — no default to avoid wrong-account risk)
  s3: z.object({
    bucketName: requiredEnv('S3_BUCKET_NAME'),
    shardPrefix: z.string().default('shards/'),
  }),
  // PostgreSQL Configuration
  postgres: z.object({
    host: requiredEnv('POSTGRES_HOST'),
    port: z.string().default('5432'),
    database: z.string().default('postgres'),
    user: requiredEnv('POSTGRES_USER'),
    password: requiredEnv('POSTGRES_PASSWORD'),
  }),
}).refine(
  (data) => data.nodeEnv !== 'production' || (data.allowedOrchestratorIps != null && String(data.allowedOrchestratorIps).trim().length > 0),
  { message: 'In production, ALLOWED_ORCHESTRATOR_IPS is required so the Vault only accepts requests from the Orchestrator. Set it in .env (e.g. ALLOWED_ORCHESTRATOR_IPS=98.93.62.99).', path: ['allowedOrchestratorIps'] }
);

export const config = configSchema.parse({
  port: process.env.PORT || '3001',
  nodeEnv: process.env.NODE_ENV || 'development',
  allowedTransactionServiceUrl: process.env.ALLOWED_TRANSACTION_SERVICE_URL,
  allowedApiKey: process.env.ALLOWED_API_KEY,
  allowedOrchestratorIps: process.env.ALLOWED_ORCHESTRATOR_IPS, // Comma-separated IPs
  aws: {
    region: process.env.AWS_REGION,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
  kms: {
    keys: {
      shard1: process.env.KMS_KEY_SHARD1,
      shard2: process.env.KMS_KEY_SHARD2,
      shard3: process.env.KMS_KEY_SHARD3,
    },
  },
  dynamodb: {
    tableShards: process.env.DYNAMODB_TABLE_SHARDS,
  },
  s3: {
    bucketName: process.env.S3_BUCKET_NAME,
    shardPrefix: process.env.S3_SHARD_PREFIX,
  },
  postgres: {
    host: process.env.POSTGRES_HOST,
    port: process.env.POSTGRES_PORT ?? undefined,
    database: process.env.POSTGRES_DB ?? undefined,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
  },
});

export type Config = typeof config;
