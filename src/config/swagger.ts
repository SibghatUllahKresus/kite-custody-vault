import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'KITE Custody Vault API',
      version: '1.0.0',
      description: 'KITE Custody Vault – internal custody backend for the KITE custody solution. Handles wallet creation, key management, shard storage (DynamoDB, PostgreSQL, S3), and transaction signing. Never stores full keys. Only KITE Custody Orchestrator should call this API. Standalone deployable.',
      contact: {
        name: 'KITE Support',
      },
    },
    servers: [
      {
        url: 'http://localhost:3001',
        description: 'Development server',
      },
    ],
    components: {
      securitySchemes: {
        strictAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'API key for Vault authentication (ALLOWED_API_KEY). Must match WALLET_SERVICE_API_KEY in KITE Custody Orchestrator.',
        },
        organizationId: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Organization-Id',
          description: 'Organization ID – required for all wallet operations. Provided by KITE Custody Orchestrator.',
        },
      },
    },
    tags: [
      {
        name: 'Wallets',
        description: 'Wallet creation and management endpoints',
      },
      {
        name: 'Users',
        description: 'User management endpoints',
      },
      {
        name: 'Signing',
        description: 'Transaction signing endpoints',
      },
      {
        name: 'Health',
        description: 'Health check endpoints',
      },
    ],
  },
  apis: ['./src/routes/*.ts', './src/index.ts'],
};

export const swaggerSpec = swaggerJsdoc(options);
