# KITE Custody Vault

Internal custody backend for the KITE custody solution. Handles mnemonic generation, Shamir Secret Sharing (2/3), shard storage (DynamoDB, PostgreSQL, S3), key reconstruction, and transaction signing. **Never stores full keys.** Only the **KITE Custody Orchestrator** should call this service.

**Standalone:** deploy on its own instance (e.g. EC2). Not for direct client access.

## Prerequisites

- Node.js 18+
- PostgreSQL (shard 2 + user/wallet metadata)
- AWS (DynamoDB, S3, KMS)

## Environment

Copy `env.example` to `.env`. All of the following are required (no defaults for security):

| Variable | Description |
|----------|-------------|
| `PORT` | Server port (e.g. `8001`) |
| `NODE_ENV` | `production` or `development` |
| **`ALLOWED_ORCHESTRATOR_IPS`** | **Required in production.** Comma-separated IPs allowed to call the Vault (e.g. `98.93.62.99`). Vault refuses to start in production if missing. |
| `ALLOWED_API_KEY` | API key; must match Orchestrator’s `WALLET_SERVICE_API_KEY` |
| `ALLOWED_TRANSACTION_SERVICE_URL` | Orchestrator base URL (e.g. `http://98.93.62.99:8000`) for origin check |
| `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | AWS credentials |
| `KMS_KEY_SHARD1`, `KMS_KEY_SHARD2`, `KMS_KEY_SHARD3` | Full KMS key ARNs (no defaults) |
| `DYNAMODB_TABLE_SHARDS` | DynamoDB table for shards |
| `S3_BUCKET_NAME`, `S3_SHARD_PREFIX` | S3 bucket and prefix |
| `POSTGRES_HOST`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | PostgreSQL (and optional `POSTGRES_PORT`, `POSTGRES_DB`) |

## Build and run

```bash
npm install
npm run build
npm start
```

Development: `npm run dev`. Default port `3001`. Swagger: `http://localhost:3001/api-docs`.

## Deployment

- Run on a dedicated instance. Do not expose the Vault to the public internet.
- **Security group:** Allow the Vault port (e.g. 8001) **only** from the Orchestrator IP (e.g. `98.93.62.99/32`). Remove any `0.0.0.0/0` rule for that port.
- Configure the Orchestrator with this service’s URL (`WALLET_SERVICE_URL`) and the same secret as `ALLOWED_API_KEY` (`WALLET_SERVICE_API_KEY`).
- Ensure PostgreSQL and AWS (DynamoDB, S3, KMS) are reachable.

## Related

- **KITE Custody Orchestrator** – client-facing API; calls this Vault.
- **KITE Custodial SDK** – clients use the SDK with the Orchestrator only, not the Vault.
