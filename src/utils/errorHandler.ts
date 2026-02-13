/**
 * Centralized error handling for KITE Custody Vault.
 * Maps errors to proper HTTP status codes and safe, user-facing messages.
 */

export interface HttpErrorResponse {
  statusCode: number;
  message: string;
}

/** Default message for unexpected server errors (never expose internal details). */
export const DEFAULT_SERVER_MESSAGE = 'An unexpected error occurred. Please try again.';

/**
 * Returns HTTP status code and a clear, safe error message for the client.
 * Log the original error server-side; never send stack traces or AWS/internal messages.
 */
export function toHttpError(error: unknown): HttpErrorResponse {
  const err = error as any;
  const msg = typeof err?.message === 'string' ? err.message : '';
  const name = err?.name || '';
  const type = err?.__type || '';

  // AWS KMS / encryption errors — do not expose "Unknown" or raw AWS messages
  if (
    name === 'InvalidCiphertextException' ||
    type === 'InvalidCiphertextException' ||
    msg?.toLowerCase().includes('invalidciphertext')
  ) {
    return {
      statusCode: 500,
      message: 'Shard decryption failed. The key or encrypted data may be incorrect or from a different environment.',
    };
  }

  // AWS / storage errors — generic safe message
  if (
    name?.startsWith('AccessDenied') ||
    name?.startsWith('ResourceNotFound') ||
    type?.includes('AccessDenied') ||
    type?.includes('NotFound') ||
    msg?.includes('ECONNREFUSED') ||
    msg?.includes('timeout') ||
    msg?.includes('Connection terminated')
  ) {
    return {
      statusCode: 500,
      message: 'A storage or external service error occurred. Please try again later.',
    };
  }

  // Not found / access denied (our own errors)
  if (
    msg?.toLowerCase().includes('not found') ||
    msg?.toLowerCase().includes('access denied')
  ) {
    return {
      statusCode: 404,
      message: msg || 'Resource not found.',
    };
  }

  // Conflict (e.g. already has a wallet)
  if (msg?.toLowerCase().includes('already has a wallet')) {
    return {
      statusCode: 409,
      message: msg || 'User already has a wallet in this organization.',
    };
  }

  // Shard / key reconstruction errors — safe message only
  if (
    msg?.toLowerCase().includes('combine shards') ||
    msg?.toLowerCase().includes('shards are corrupted') ||
    msg?.toLowerCase().includes('convert shards to hex')
  ) {
    return {
      statusCode: 500,
      message: 'Failed to reconstruct key from shards. Shards may be invalid or from different wallets.',
    };
  }

  // Client/bad request
  if (
    msg?.toLowerCase().includes('required') ||
    msg?.toLowerCase().includes('invalid') ||
    msg?.toLowerCase().includes('missing') ||
    msg?.toLowerCase().includes('must be')
  ) {
    return {
      statusCode: 400,
      message: msg || 'Invalid request.',
    };
  }

  // Unknown or empty message — never send "Unknown" to client
  if (!msg || msg === 'Unknown' || msg.length > 200) {
    return {
      statusCode: 500,
      message: DEFAULT_SERVER_MESSAGE,
    };
  }

  // Known safe message (e.g. our own validation) — pass through with 500 if not client-ish
  return {
    statusCode: 500,
    message: msg,
  };
}

/**
 * Send a consistent error JSON response. Use in catch blocks.
 */
export function sendErrorResponse(res: { status: (code: number) => { json: (body: object) => void } }, error: unknown): void {
  const { statusCode, message } = toHttpError(error);
  res.status(statusCode).json({
    success: false,
    status: statusCode,
    error: message,
  });
}
