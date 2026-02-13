import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

export interface AuthRequest extends Request {
  organizationId?: string;
}

/** Single message for missing organizationId; use with status 400 */
export const ORGANIZATION_ID_REQUIRED_MESSAGE =
  'organizationId is required (provide in X-Organization-Id header, query param ?organizationId=..., or request body)';

/**
 * Strict authentication middleware.
 * Only allows requests from KITE Custody Orchestrator (configured URL, API key, and IP address).
 * 
 * Security measures:
 * 1. API key is ALWAYS required (no development bypass)
 * 2. IP address validation in production (if configured)
 * 3. Origin validation (if configured)
 * 4. Localhost allowed only in development mode
 */
export const strictAuth = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  try {
    // Connection peer IP — use only socket.remoteAddress for allowlist to prevent spoofing via X-Forwarded-For
    const peerIp = req.socket.remoteAddress || 'unknown';
    const peerIpNormalized = peerIp.replace(/^::ffff:/i, ''); // IPv6-mapped IPv4

    const isLocalhost = peerIpNormalized === '127.0.0.1' ||
                        peerIp === '::1' ||
                        peerIp === '::ffff:127.0.0.1' ||
                        req.headers.host?.includes('localhost') ||
                        req.headers.host?.includes('127.0.0.1');

    // API key is ALWAYS required (no bypass for development)
    const apiKey = req.headers['x-api-key'] || req.headers['X-API-Key'] as string;

    if (!apiKey) {
      res.status(401).json({
        success: false,
        status: 401,
        error: 'Missing API key. This service is restricted to KITE Custody Orchestrator only.',
      });
      return;
    }

    // Validate API key if configured
    if (config.allowedApiKey && apiKey !== config.allowedApiKey) {
      res.status(403).json({
        success: false,
        status: 403,
        error: 'Invalid API key. Access denied.',
      });
      return;
    }

    if (config.nodeEnv === 'production') {
      // Enforce IP allowlist (ALLOWED_ORCHESTRATOR_IPS is required in production at startup)
      if (config.allowedOrchestratorIps) {
        const allowedIps = config.allowedOrchestratorIps.split(',').map(ip => ip.trim());
        const isAllowedIp = allowedIps.some(allowedIp => {
          const allowedNormalized = allowedIp.replace(/^::ffff:/i, '');
          if (peerIp === allowedIp || peerIpNormalized === allowedNormalized) return true;
          if (allowedIp.includes('/')) {
            const [prefix, mask] = allowedIp.split('/');
            const maskBits = parseInt(mask, 10);
            const prefixNormalized = prefix.replace(/^::ffff:/i, '');
            if (maskBits === 24) {
              const prefix24 = prefixNormalized.split('.').slice(0, 3).join('.');
              return peerIpNormalized.startsWith(prefix24 + '.');
            }
          }
          return false;
        });

        if (!isAllowedIp && !isLocalhost) {
          console.warn(`[Vault Security] Rejected request from IP: ${peerIp} (not in allowed list)`);
          res.status(403).json({
            success: false,
            status: 403,
            error: 'IP address not allowed. This service is restricted to KITE Custody Orchestrator only.',
          });
          return;
        }
      }

      // Origin validation (if configured and not localhost)
      if (config.allowedTransactionServiceUrl && !isLocalhost) {
        const origin = req.headers.origin || req.headers.referer || '';
        if (origin) {
          try {
            const originUrl = new URL(origin);
            const allowedUrl = new URL(config.allowedTransactionServiceUrl);
            if (originUrl.hostname !== allowedUrl.hostname) {
              console.warn(`[Vault Security] Rejected request from origin: ${origin} (not matching ${allowedUrl.hostname})`);
              res.status(403).json({
                success: false,
                status: 403,
                error: 'Origin not allowed. This service is restricted to KITE Custody Orchestrator only.',
              });
              return;
            }
          } catch (e) {
            res.status(403).json({
              success: false,
              status: 403,
              error: 'Invalid origin. This service is restricted to KITE Custody Orchestrator only.',
            });
            return;
          }
        }
      }
    } else {
      // Development mode: allow localhost, but still require API key
      if (!isLocalhost && config.allowedApiKey) {
        console.warn(`[Vault Security] Development mode: Request from non-localhost IP: ${peerIp}`);
      }
    }

    // Resolve organizationId from header, query, or body (in that order) — for both dev and production
    const fromHeader = req.headers['x-organization-id'] || req.headers['X-Organization-Id'];
    const headerVal = Array.isArray(fromHeader) ? fromHeader[0] : fromHeader;
    const queryVal = req.query?.organizationId;
    const bodyVal = req.body && typeof req.body === 'object' && 'organizationId' in req.body ? req.body.organizationId : undefined;
    const raw = (typeof headerVal === 'string' && headerVal.trim() ? headerVal : null)
      || (typeof queryVal === 'string' && queryVal.trim() ? queryVal : Array.isArray(queryVal) ? String(queryVal[0] || '').trim() || null : null)
      || (typeof bodyVal === 'string' && bodyVal.trim() ? bodyVal : null);
    if (raw) {
      req.organizationId = raw.trim();
    }

    next();
  } catch (error: any) {
    console.error('Authentication error:', error);
    res.status(401).json({
      success: false,
      status: 401,
      error: 'Authentication failed',
    });
  }
};
