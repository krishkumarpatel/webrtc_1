import express from 'express';
const router = express.Router();

// Health check endpoint
router.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString()
  });
});

// Get server stats (optional - for monitoring)
router.get('/stats', (req, res) => {
  res.json({
    success: true,
    data: {
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      timestamp: new Date().toISOString()
    }
  });
});

// Get ICE servers (STUN/TURN) configuration
// This prevents exposing credentials in frontend code
router.get('/ice-servers', (req, res) => {
  try {
    const turnUsername = process.env.TURN_USERNAME;
    const turnCredential = process.env.TURN_CREDENTIAL;
    const turnUrls = process.env.TURN_URLS;

    // Fallback STUN servers if TURN is not configured
    const defaultServers = [
      { urls: 'stun:stun.stunprotocol.org' },
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
    ];

    // If TURN credentials are configured, use them
    if (turnUsername && turnCredential && turnUrls) {
      const urls = turnUrls.split(',').map(url => url.trim());
      const iceServers = urls.map(url => {
        if (url.startsWith('turn')) {
          return {
            urls: url,
            username: turnUsername,
            credential: turnCredential
          };
        }
        return { urls: url };
      });

      console.log(`✅ Serving ${iceServers.length} ICE servers (STUN + TURN)`);
      return res.json({
        success: true,
        iceServers
      });
    }

    // Fallback to STUN only
    console.log('⚠️  TURN not configured, serving STUN-only servers');
    res.json({
      success: true,
      iceServers: defaultServers
    });
  } catch (error) {
    console.error('❌ Error generating ICE servers:', error.message);
    // Return basic STUN servers as fallback
    res.json({
      success: true,
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' }
      ]
    });
  }
});

export default router;
