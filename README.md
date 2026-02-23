# KITE Custody Vault

Internal custody backend for the KITE custody platform.

This service is designed to be called only by KITE Custody Orchestrator. It handles key material workflows and transaction signing without exposing private keys.

## What the Vault does

- Generates mnemonics
- Splits secrets with Shamir 2-of-3 shares
- Encrypts shares with KMS
- Stores shares in separate systems (DynamoDB, PostgreSQL, S3)
- Reconstructs keys in memory for signing
- Returns signed transactions only

## Security boundary

- Not intended for direct client/public access
- Every API route uses strict auth (`x-api-key` + organization context)
- Optional production controls: orchestrator IP allow list and origin checks
- Raw shard endpoint is blocked (`/api/wallets/:walletId/shards` returns 403)

## Prerequisites

- Node.js 18+
- PostgreSQL
- AWS access to DynamoDB, S3, and KMS

## Environment

Copy `.env.example` (or `env.example`) to `.env`.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `3001` | HTTP port |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `ALLOWED_TRANSACTION_SERVICE_URL` | No | - | Allowed origin (typically orchestrator URL) |
| `ALLOWED_API_KEY` | No but recommended | - | Shared secret expected from orchestrator |
| `ALLOWED_ORCHESTRATOR_IPS` | Required in production | - | Comma-separated allow list of orchestrator IPs |
| `AWS_REGION` | Yes | - | AWS region |
| `AWS_ACCESS_KEY_ID` | Yes | - | AWS access key |
| `AWS_SECRET_ACCESS_KEY` | Yes | - | AWS secret key |
| `KMS_KEY_SHARD1` | Yes | - | KMS key ARN for shard 1 |
| `KMS_KEY_SHARD2` | Yes | - | KMS key ARN for shard 2 |
| `KMS_KEY_SHARD3` | Yes | - | KMS key ARN for shard 3 |
| `DYNAMODB_TABLE_SHARDS` | Yes | - | DynamoDB table for shard storage |
| `S3_BUCKET_NAME` | Yes | - | Bucket for shard 3 |
| `S3_SHARD_PREFIX` | No | `shards/` | Prefix for S3 shard paths |
| `POSTGRES_HOST` | Yes | - | Postgres host |
| `POSTGRES_PORT` | No | `5432` | Postgres port |
| `POSTGRES_DB` | No | `postgres` | Postgres database |
| `POSTGRES_USER` | Yes | - | Postgres user |
| `POSTGRES_PASSWORD` | Yes | - | Postgres password |

## API surface (internal)

All endpoints below require strict auth.

- Health/docs:
`GET /health`
`GET /api-docs`
- Wallets:
`POST /api/wallets`
`GET /api/wallets`
`GET /api/wallets/:walletId`
`GET /api/wallets/users/:email/wallets`
`GET /api/wallets/:walletId/shards` (always forbidden)
- Users:
`POST /api/users`
`GET /api/users`
`GET /api/users/:email`
`POST /api/users/:email`
- Signing:
`POST /api/sign`

## Core flows

### Wallet creation

1. Validate auth and organization context.
2. Ensure/create user in Postgres.
3. Generate mnemonic and split into 3 Shamir shares (threshold 2).
4. Encrypt shares with dedicated KMS keys.
5. Store shard1 in DynamoDB, shard2 in Postgres, shard3 in S3.
6. Store wallet metadata and return wallet ID/address.

### Signing

1. Validate `walletId` and `unsignedRaw`.
2. Load shard1 (DynamoDB) + shard2 (Postgres).
3. Reconstruct mnemonic in memory.
4. Derive wallet and sign unsigned transaction.
5. Return signed hex + signature details.

## Storage model

- PostgreSQL:
user records, wallet metadata, encrypted shard2
- DynamoDB:
encrypted shard1
- S3:
encrypted shard3 backup path by organization/wallet
- KMS:
encryption/decryption operations for each shard

## Build and run

```bash
npm install
npm run build
npm start
```

Development mode:

```bash
npm run dev
```

Local docs:

- [http://localhost:3001/api-docs](http://localhost:3001/api-docs)

## Deployment notes

- Deploy on a dedicated private host.
- Restrict inbound access to orchestrator only.
- Share a secret between orchestrator `WALLET_SERVICE_API_KEY` and vault `ALLOWED_API_KEY`.
- Verify DB and AWS services are reachable before starting.

## Related services

- KITE Custody Orchestrator (client-facing API that calls Vault)
- KITE Custodial SDK (client library that talks to Orchestrator)
