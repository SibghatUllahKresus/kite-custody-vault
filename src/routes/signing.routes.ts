import { Router, Response } from 'express';
import { SigningService } from '../services/signing.service';
import { strictAuth, AuthRequest, ORGANIZATION_ID_REQUIRED_MESSAGE } from '../middleware/auth.middleware';
import { toHttpError } from '../utils/errorHandler';
import { ethers } from 'ethers';

const router = Router();
const signingService = new SigningService();

/**
 * @swagger
 * /api/sign:
 *   post:
 *     summary: Sign a transaction
 *     description: Accepts unsignedRaw hex string, validates it, retrieves shards, reconstructs mnemonic, derives private key, and signs the transaction. Never stores full keys.
 *     tags: [Signing]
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
 *               - walletId
 *               - unsignedRaw
 *             properties:
 *               walletId:
 *                 type: string
 *                 description: "Wallet ID"
 *                 example: "97ab8ed9-bdc1-4364-8e16-7ac95135e1ed"
 *               unsignedRaw:
 *                 type: string
 *                 description: "Unsigned transaction in hex format (0x...)"
 *                 example: "0x02ee0180830186a0840d2f1eb482d22194de5a4b1360c0d40825099a7b3eafc1e5b9ce1a2a880de0b6b3a764000080c0"
 *               transaction:
 *                 type: object
 *                 description: "Optional transaction object for validation (if provided, will be validated against unsignedRaw)"
 *     responses:
 *       200:
 *         description: Transaction signed successfully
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
 *                     walletId:
 *                       type: string
 *                     organizationId:
 *                       type: string
 *                     signedTransaction:
 *                       type: object
 *                       description: "Parsed signed transaction object"
 *                     signedHex:
 *                       type: string
 *                       description: "Signed transaction in hex format (0x...)"
 *                     transactionHash:
 *                       type: string
 *                       description: "Transaction hash"
 *                     signature:
 *                       type: object
 *                       properties:
 *                         r:
 *                           type: string
 *                         s:
 *                           type: string
 *                         v:
 *                           type: number
 *       400:
 *         description: Invalid request (invalid hex, missing fields, etc.)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden (not from allowed service)
 */
router.post('/', strictAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { walletId, unsignedRaw, transaction } = req.body;
    const organizationId = req.organizationId;

    // Validation
    if (!walletId || typeof walletId !== 'string') {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'walletId is required and must be a string',
      });
      return;
    }

    if (!organizationId) {
      res.status(400).json({
        success: false,
        status: 400,
        error: ORGANIZATION_ID_REQUIRED_MESSAGE,
      });
      return;
    }

    if (!unsignedRaw || typeof unsignedRaw !== 'string' || !unsignedRaw.startsWith('0x')) {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'unsignedRaw is required and must be a valid hex string starting with 0x',
      });
      return;
    }

    // Parse unsigned transaction from hex
    let unsignedTransaction: ethers.TransactionRequest;
    try {
      const tx = ethers.Transaction.from(unsignedRaw);
      unsignedTransaction = {
        to: tx.to,
        value: tx.value,
        data: tx.data,
        gasLimit: tx.gasLimit,
        gasPrice: tx.gasPrice,
        maxFeePerGas: tx.maxFeePerGas,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
        nonce: tx.nonce,
        chainId: tx.chainId,
        type: tx.type,
      };
    } catch (error: any) {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'Invalid unsignedRaw: must be a valid hex string starting with 0x.',
      });
      return;
    }

    // If transaction object is provided, validate it matches the parsed transaction
    if (transaction) {
      const validationErrors: string[] = [];
      
      if (transaction.to && String(transaction.to).toLowerCase() !== String(unsignedTransaction.to || '').toLowerCase()) {
        validationErrors.push('transaction.to does not match unsignedRaw');
      }
      // Handle BigInt comparison for chainId
      if (transaction.chainId !== undefined) {
        const txChainId = typeof unsignedTransaction.chainId === 'bigint' 
          ? Number(unsignedTransaction.chainId) 
          : unsignedTransaction.chainId;
        const providedChainId = typeof transaction.chainId === 'bigint'
          ? Number(transaction.chainId)
          : transaction.chainId;
        if (txChainId !== providedChainId) {
          validationErrors.push(`transaction.chainId does not match unsignedRaw (expected ${txChainId}, got ${providedChainId})`);
        }
      }
      // Handle BigInt comparison for nonce
      if (transaction.nonce !== undefined) {
        const txNonce = typeof unsignedTransaction.nonce === 'bigint'
          ? Number(unsignedTransaction.nonce)
          : unsignedTransaction.nonce;
        if (txNonce !== transaction.nonce) {
          validationErrors.push(`transaction.nonce does not match unsignedRaw (expected ${txNonce}, got ${transaction.nonce})`);
        }
      }
      if (transaction.type !== undefined && transaction.type !== unsignedTransaction.type) {
        validationErrors.push('transaction.type does not match unsignedRaw');
      }

      if (validationErrors.length > 0) {
        res.status(400).json({
          success: false,
          status: 400,
          error: 'Transaction validation failed: ' + validationErrors.join(', '),
          validationErrors,
        });
        return;
      }
    }

    // Validate unsigned transaction structure
    const validationErrors: string[] = [];

    // Check required fields
    if (!unsignedTransaction.to) {
      validationErrors.push('unsignedTransaction.to is required');
    } else if (!ethers.isAddress(unsignedTransaction.to)) {
      validationErrors.push('unsignedTransaction.to must be a valid Ethereum address');
    }

    if (unsignedTransaction.value !== undefined && typeof unsignedTransaction.value !== 'string' && typeof unsignedTransaction.value !== 'bigint') {
      validationErrors.push('unsignedTransaction.value must be a string or bigint');
    }

    if (unsignedTransaction.chainId === undefined || unsignedTransaction.chainId === null) {
      validationErrors.push('unsignedTransaction.chainId is required');
    }

    if (unsignedTransaction.nonce === undefined || unsignedTransaction.nonce === null) {
      validationErrors.push('unsignedTransaction.nonce is required');
    }

    // Validate transaction type
    const txType = unsignedTransaction.type;
    if (txType !== undefined && txType !== 0 && txType !== 1 && txType !== 2) {
      validationErrors.push('unsignedTransaction.type must be 0, 1 (Legacy), or 2 (EIP-1559)');
    }

    // Type-specific validation
    if (txType === 0 || txType === 1) {
      // Type 1 (Legacy) - must have gasPrice, must NOT have EIP-1559 fields
      if (!unsignedTransaction.gasPrice) {
        validationErrors.push('unsignedTransaction.gasPrice is required for Type 1 (Legacy) transactions');
      }
      if (unsignedTransaction.maxFeePerGas || unsignedTransaction.maxPriorityFeePerGas) {
        validationErrors.push('unsignedTransaction.maxFeePerGas and maxPriorityFeePerGas are not allowed for Type 1 (Legacy) transactions');
      }
    } else if (txType === 2) {
      // Type 2 (EIP-1559) - must have maxFeePerGas and maxPriorityFeePerGas
      if (!unsignedTransaction.maxFeePerGas) {
        validationErrors.push('unsignedTransaction.maxFeePerGas is required for Type 2 (EIP-1559) transactions');
      }
      if (!unsignedTransaction.maxPriorityFeePerGas) {
        validationErrors.push('unsignedTransaction.maxPriorityFeePerGas is required for Type 2 (EIP-1559) transactions');
      }
      if (unsignedTransaction.gasPrice) {
        validationErrors.push('unsignedTransaction.gasPrice is not allowed for Type 2 (EIP-1559) transactions');
      }
    }

    // Gas limit validation
    if (!unsignedTransaction.gasLimit) {
      validationErrors.push('unsignedTransaction.gasLimit is required');
    }

    if (validationErrors.length > 0) {
      res.status(400).json({
        success: false,
        status: 400,
        error: 'Invalid unsigned transaction: ' + validationErrors.join(', '),
        validationErrors,
      });
      return;
    }

    // Sign the transaction using unsignedRaw
    const result = await signingService.signTransactionFromHex(
      walletId,
      organizationId,
      unsignedRaw
    );

    res.status(200).json({
      success: true,
      status: 200,
      data: {
        walletId,
        organizationId,
        signedTransaction: {
          to: result.signedTransaction.to,
          value: result.signedTransaction.value?.toString(),
          data: result.signedTransaction.data,
          gasLimit: result.signedTransaction.gasLimit?.toString(),
          gasPrice: result.signedTransaction.gasPrice?.toString(),
          maxFeePerGas: result.signedTransaction.maxFeePerGas?.toString(),
          maxPriorityFeePerGas: result.signedTransaction.maxPriorityFeePerGas?.toString(),
          nonce: typeof result.signedTransaction.nonce === 'bigint' 
            ? Number(result.signedTransaction.nonce) 
            : result.signedTransaction.nonce,
          chainId: typeof result.signedTransaction.chainId === 'bigint'
            ? Number(result.signedTransaction.chainId)
            : result.signedTransaction.chainId,
          type: result.signedTransaction.type,
        },
        signedHex: result.signedHex,
        transactionHash: result.transactionHash,
        signature: {
          r: result.r,
          s: result.s,
          v: result.v,
        },
      },
    });
  } catch (error: any) {
    console.error('Error signing transaction:', error);
    const { statusCode, message } = toHttpError(error);
    res.status(statusCode).json({
      success: false,
      status: statusCode,
      error: message,
    });
  }
});

export default router;
