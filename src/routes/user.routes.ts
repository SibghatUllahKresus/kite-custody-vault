import { Router, Response } from 'express';
import { UserService } from '../services/user.service';
import { strictAuth, AuthRequest, ORGANIZATION_ID_REQUIRED_MESSAGE } from '../middleware/auth.middleware';
import { toHttpError } from '../utils/errorHandler';

const router = Router();
const userService = new UserService();

/**
 * @swagger
 * /api/users:
 *   post:
 *     summary: List users in organization (supports POST for KITE Custody Orchestrator compatibility)
 *     description: Returns all users belonging to the organization. Users are created automatically when wallets are created via POST /api/wallets.
 *     tags: [Users]
 *     security:
 *       - strictAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               organizationId:
 *                 type: string
 *                 description: Organization ID (can also be provided in X-Organization-Id header)
 *     responses:
 *       200:
 *         description: List of users with their wallet information
 *       401:
 *         description: Unauthorized
 */
router.post('/', strictAuth, async (req: AuthRequest, res: Response) => {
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
    
    const users = await userService.listUsersByOrganization(organizationId);

    // Get wallet count for each user
    const { WalletService } = await import('../services/wallet.service');
    const walletService = new WalletService();
    
    const usersWithWallets = await Promise.all(
      users.map(async (user) => {
        const wallets = await walletService.getWalletsByUser(user.userId, organizationId);
        return {
          ...user,
          walletCount: wallets.length,
          hasWallet: wallets.length > 0,
        };
      })
    );

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        users: usersWithWallets,
        count: usersWithWallets.length,
      },
    });
  } catch (error: any) {
    console.error('Error listing users:', error);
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
 * /api/users:
 *   get:
 *     summary: List users in organization (read-only)
 *     description: Returns all users belonging to the organization. Users are created automatically when wallets are created via POST /api/wallets. This is a read-only endpoint for viewing users.
 *     tags: [Users]
 *     security:
 *       - strictAuth: []
 *     responses:
 *       200:
 *         description: List of users with their wallet information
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
 *                     users:
 *                       type: array
 *                       items:
 *                         type: object
 *                     count:
 *                       type: number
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
    const users = await userService.listUsersByOrganization(organizationId);

    // Get wallet count for each user
    const { WalletService } = await import('../services/wallet.service');
    const walletService = new WalletService();
    
    const usersWithWallets = await Promise.all(
      users.map(async (user) => {
        const wallets = await walletService.getWalletsByUser(user.userId, organizationId);
        return {
          ...user,
          walletCount: wallets.length,
          hasWallet: wallets.length > 0,
        };
      })
    );

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        users: usersWithWallets,
        count: usersWithWallets.length,
      },
    });
  } catch (error: any) {
    console.error('Error listing users:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

// Handler for get user by email (supports both GET and POST)
const getUserHandler = async (req: AuthRequest, res: Response) => {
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
    const { WalletService } = await import('../services/wallet.service');
    const walletService = new WalletService();
    const wallets = await walletService.getWalletsByUser(user.userId, organizationId);

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        ...user,
        wallets,
        walletCount: wallets.length,
      },
    });
  } catch (error: any) {
    console.error('Error fetching user:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
};

/**
 * @swagger
 * /api/users/{email}:
 *   get:
 *     summary: Get user by email (read-only)
 *     description: Returns user details and their wallets if the user belongs to the organization. Users are created automatically when wallets are created via POST /api/wallets. This is a read-only endpoint.
 *     tags: [Users]
 *     security:
 *       - strictAuth: []
 *     parameters:
 *       - in: path
 *         name: email
 *         required: true
 *         schema:
 *           type: string
 *         description: User email
 *     responses:
 *       200:
 *         description: User details with wallets
 *       404:
 *         description: User not found in this organization
 *       401:
 *         description: Unauthorized
 */
router.get('/:email', strictAuth, getUserHandler);

/**
 * @swagger
 * /api/users/{email}:
 *   post:
 *     summary: Get user by email (POST method for KITE Custody Orchestrator compatibility)
 *     description: Returns user details and their wallets. Supports POST for compatibility with KITE Custody Orchestrator.
 *     tags: [Users]
 *     security:
 *       - strictAuth: []
 *     parameters:
 *       - in: path
 *         name: email
 *         required: true
 *         schema:
 *           type: string
 *         description: User email
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               organizationId:
 *                 type: string
 *                 description: Organization ID (can also be provided in X-Organization-Id header)
 *     responses:
 *       200:
 *         description: User details with wallets
 *       404:
 *         description: User not found in this organization
 *       401:
 *         description: Unauthorized
 */
router.post('/:email', strictAuth, getUserHandler);

export default router;
