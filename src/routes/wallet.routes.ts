import { Router, Response } from 'express';
import { WalletService } from '../services/wallet.service';
import { strictAuth, AuthRequest, ORGANIZATION_ID_REQUIRED_MESSAGE } from '../middleware/auth.middleware';
import { toHttpError } from '../utils/errorHandler';

const router = Router();
const walletService = new WalletService();

/**
 * @swagger
 * /api/wallets:
 *   post:
 *     summary: Create user and wallet for the organization
 *     description: Creates a user (if doesn't exist) and their wallet in the organization. Users are always under organizations in this wallet infrastructure. This is the primary endpoint for creating wallets - users are created implicitly.
 *     tags: [Wallets]
 *     security:
 *       - strictAuth: []
 *       - organizationId: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userEmail
 *             properties:
 *               userEmail:
 *                 type: string
 *                 format: email
 *                 example: "user@example.com"
 *                 description: "User email (required). User will be created if doesn't exist, then wallet will be created for the user."
 *               organizationId:
 *                 type: string
 *                 example: "123e4567-e89b-12d3-a456-426614174000"
 *                 description: "Organization ID (optional if provided in X-Organization-Id header)"
 *     responses:
 *       201:
 *         description: User and wallet created successfully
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
 *                     userId:
 *                       type: string
 *                       description: "User ID (created if didn't exist)"
 *                     userEmail:
 *                       type: string
 *                       description: "User email"
 *                     walletId:
 *                       type: string
 *                       description: "Unique wallet identifier"
 *                     address:
 *                       type: string
 *                       description: "Ethereum address (works on all EVM-compatible chains)"
 *       400:
 *         description: Invalid request
 *       401:
 *         description: Unauthorized
 *       409:
 *         description: User already has a wallet in this organization
 */
router.post('/', strictAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { userEmail } = req.body;
    const organizationId = req.organizationId;
    
    if (!organizationId) {
      res.status(400).json({
        success: false,
        status: 400,
        error: ORGANIZATION_ID_REQUIRED_MESSAGE,
      });
      return;
    }

    // userEmail is required - wallets belong to users in an organization
    if (!userEmail || typeof userEmail !== 'string' || !userEmail.includes('@')) {
      res.status(400).json({ 
        success: false,
        error: 'userEmail is required and must be a valid email address. Wallets belong to users in an organization.',
        status: 400
      });
      return;
    }

    // Ensure user exists in this organization (creates if doesn't exist)
    const { UserService } = await import('../services/user.service');
    const userService = new UserService();
    const user = await userService.ensureUser(userEmail, organizationId);
    const userId = user.userId;

    // Create wallet for the user in this organization
    // This will enforce one wallet per user per org
    const wallet = await walletService.createWallet(organizationId, userId);

    res.status(201).json({
      success: true,
      status: 201,
      data: {
        userId: user.userId,
        userEmail: user.email,
        walletId: wallet.walletId,
        address: wallet.address,
      },
    });
  } catch (error: any) {
    console.error('Error creating wallet:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

/**
 * @swagger
 * /api/wallets:
 *   get:
 *     summary: List all wallets for the organization
 *     tags: [Wallets]
 *     security:
 *       - strictAuth: []
 *       - organizationId: []
 *     responses:
 *       200:
 *         description: List of wallets
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 wallets:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       walletId:
 *                         type: string
 *                       address:
 *                         type: string
 *                       createdAt:
 *                         type: string
 *       401:
 *         description: Unauthorized
 */
router.get('/', strictAuth, async (req: AuthRequest, res: Response) => {
  try {
    const organizationId = req.organizationId;
    
    if (!organizationId) {
      res.status(400).json({
        success: false,
        status: 400,
        error: ORGANIZATION_ID_REQUIRED_MESSAGE,
      });
      return;
    }
    
    const wallets = await walletService.listWallets(organizationId);

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        wallets,
        count: wallets.length,
      },
    });
  } catch (error: any) {
    console.error('Error listing wallets:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

/**
 * @swagger
 * /api/wallets/{walletId}:
 *   get:
 *     summary: Get wallet details
 *     tags: [Wallets]
 *     security:
 *       - strictAuth: []
 *       - organizationId: []
 *     parameters:
 *       - in: path
 *         name: walletId
 *         required: true
 *         schema:
 *           type: string
 *         description: Wallet ID
 *     responses:
 *       200:
 *         description: Wallet details
 *       404:
 *         description: Wallet not found
 *       401:
 *         description: Unauthorized
 */
router.get('/:walletId', strictAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { walletId } = req.params;
    const organizationId = req.organizationId;
    
    if (!organizationId) {
      res.status(400).json({
        success: false,
        status: 400,
        error: ORGANIZATION_ID_REQUIRED_MESSAGE,
      });
      return;
    }

    if (!walletId || typeof walletId !== 'string') {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'walletId is required and must be a string',
      });
      return;
    }

    const wallet = await walletService.getWallet(walletId, organizationId);

    if (!wallet) {
      res.status(404).json({
        success: false,
        status: 404,
        error: 'Wallet not found',
      });
      return;
    }

    res.status(200).json({
      success: true,
      status: 200,
      data: wallet,
    });
  } catch (error: any) {
    console.error('Error fetching wallet:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

/**
 * SECURITY: Raw shards must never be exposed over HTTP.
 * GET /:walletId/shards was removed — it returned decrypted Shamir shards (2/3),
 * allowing full mnemonic reconstruction. Signing uses getShardsForSigning() internally only.
 */
router.get('/:walletId/shards', strictAuth, (_req: AuthRequest, res: Response) => {
  res.status(403).json({
    success: false,
    status: 403,
    error: 'Shards are not exposed over the API. Signing is performed internally by the Vault.',
  });
});

/**
 * @swagger
 * /api/users/{email}/wallets:
 *   get:
 *     summary: Get wallets for a specific user
 *     description: Returns all wallets belonging to a user in the organization. Users are created automatically when wallets are created via POST /api/wallets.
 *     tags: [Wallets, Users]
 *     security:
 *       - strictAuth: []
 *       - organizationId: []
 *     parameters:
 *       - in: path
 *         name: email
 *         required: true
 *         schema:
 *           type: string
 *         description: User email
 *     responses:
 *       200:
 *         description: User wallets retrieved successfully
 *       404:
 *         description: User not found in this organization
 *       401:
 *         description: Unauthorized
 */
router.get('/users/:email/wallets', strictAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { email } = req.params;
    const organizationId = req.organizationId;
    
    if (!organizationId) {
      res.status(400).json({
        success: false,
        status: 400,
        error: ORGANIZATION_ID_REQUIRED_MESSAGE,
      });
      return;
    }

    if (!email || typeof email !== 'string') {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'email is required and must be a string',
      });
      return;
    }

    // Get user first
    const { UserService } = await import('../services/user.service');
    const userService = new UserService();
    const user = await userService.getUserByEmail(email, organizationId);

    if (!user) {
      res.status(404).json({
        success: false,
        status: 404,
        error: 'User not found in this organization',
      });
      return;
    }

    // Get user's wallets
    const wallets = await walletService.getWalletsByUser(user.userId, organizationId);

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        user: {
          userId: user.userId,
          email: user.email,
          organizationId: user.organizationId,
        },
        wallets,
        count: wallets.length,
      },
    });
  } catch (error: any) {
    console.error('Error fetching user wallets:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

export default router;
