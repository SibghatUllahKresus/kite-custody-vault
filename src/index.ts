import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { config } from './config';
import { swaggerSpec } from './config/swagger';
import { toHttpError, DEFAULT_SERVER_MESSAGE } from './utils/errorHandler';
import walletRoutes from './routes/wallet.routes';
import userRoutes from './routes/user.routes';
import signingRoutes from './routes/signing.routes';

const app: Express = express();

// Middleware
// Trust proxy to get real client IP
app.set('trust proxy', true);

app.use(cors({
  origin: config.allowedTransactionServiceUrl || (config.nodeEnv === 'production' ? false : '*'), // Strict in production
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Swagger UI
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'KITE Custody Vault API',
}));

// Health check
/**
 * @swagger
 * /health:
 *   get:
 *     summary: Health check endpoint
 *     tags: [Health]
 *     responses:
 *       200:
 *         description: Service is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 status:
 *                   type: number
 *                 data:
 *                   type: object
 *                   properties:
 *                     status:
 *                       type: string
 *                     service:
 *                       type: string
 *                     environment:
 *                       type: string
 */
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    status: 200,
    data: {
      status: 'ok',
      service: 'kite-custody-vault',
      environment: config.nodeEnv,
    },
  });
});

// API Routes
app.use('/api/wallets', walletRoutes);
app.use('/api/users', userRoutes);
app.use('/api/sign', signingRoutes);

// Error handling middleware — never throws so the process keeps running
app.use((err: any, req: Request, res: Response, next: any) => {
  try {
    console.error('[Vault] Request error:', err?.message || err);
    if (res.headersSent) return;
    const { statusCode, message } = toHttpError(err);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message || DEFAULT_SERVER_MESSAGE,
    });
  } catch (e) {
    console.error('[Vault] Error middleware threw:', e);
    if (!res.headersSent) {
      try {
        res.status(500).json({ success: false, status: 500, error: DEFAULT_SERVER_MESSAGE });
      } catch (_) {}
    }
  }
});

// Initialize database and start server
async function startServer() {
  try {
    // Initialize PostgreSQL tables
    const { PostgresClient } = await import('./storage/postgres.client');
    const postgres = new PostgresClient();
    await postgres.initialize();
    console.log('✅ PostgreSQL initialized');

// Start server
const port = parseInt(config.port) || 3001;
app.listen(port, () => {
      console.log(`✅ KITE Custody Vault running on port ${port}`);
  console.log(`Environment: ${config.nodeEnv}`);
  console.log(`Strict Auth: ${config.allowedApiKey ? 'ENABLED' : 'DISABLED (development mode)'}`);
      if (config.allowedTransactionServiceUrl) {
        console.log(`Allowed Orchestrator URL: ${config.allowedTransactionServiceUrl}`);
  }
});
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Keep process running on errors — log and continue
process.on('uncaughtException', (err) => {
  console.error('[Vault] uncaughtException (process kept running):', err?.message || err);
  if (err?.stack) console.error(err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Vault] unhandledRejection (process kept running):', reason);
});

startServer().catch((err) => {
  console.error('[Vault] startServer failed:', err);
  process.exit(1);
});
