import { clerkClient } from '@clerk/clerk-sdk-node';

/**
 * Middleware to verify Clerk session token
 * Extracts userId from Authorization header and attaches to req.auth
 */
export async function requireAuth(req, res, next) {
  try {
    // Get token from Authorization header
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required. Please sign in.',
      });
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix

    try {
      // Verify the token with Clerk (with clock skew tolerance)
      const verifiedToken = await clerkClient.verifyToken(token, {
        secretKey: process.env.CLERK_SECRET_KEY,
        clockSkewInMs: 60000, // Allow 60 seconds clock skew
      });

      // Attach user info to request
      req.auth = {
        userId: verifiedToken.sub, // Clerk user ID
      };

      next();
    } catch (verifyError) {
      console.error('Token verification failed:', verifyError.message);
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token. Please sign in again.',
      });
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({
      success: false,
      error: 'Authentication error',
    });
  }
}

/**
 * Optional auth middleware - allows both authenticated and unauthenticated requests
 * If token is present and valid, attaches user info to req.auth
 */
export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      // No token, continue without auth
      req.auth = null;
      return next();
    }

    const token = authHeader.substring(7);

    try {
      const verifiedToken = await clerkClient.verifyToken(token, {
        secretKey: process.env.CLERK_SECRET_KEY,
        clockSkewInMs: 60000, // Allow 60 seconds clock skew
      });

      req.auth = {
        userId: verifiedToken.sub,
      };
    } catch (verifyError) {
      // Invalid token, continue without auth
      req.auth = null;
    }

    next();
  } catch (error) {
    console.error('Optional auth middleware error:', error);
    req.auth = null;
    next();
  }
}
