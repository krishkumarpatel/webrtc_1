import Redis from 'ioredis';

let redisClient = null;
let connectionCallbacks = [];

export function connectRedis() {
  try {
    // Option 1: Use REDIS_URL (Upstash, Redis Cloud, etc.)
    if (process.env.REDIS_URL) {
      console.log('📡 Connecting to Redis via REDIS_URL (Upstash/Cloud)...');
      redisClient = new Redis(process.env.REDIS_URL, {
        retryStrategy: (times) => {
          const delay = Math.min(times * 50, 2000);
          return delay;
        },
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
      });
    } 
    // Option 2: Use individual config (local Redis)
    else {
      console.log('📡 Connecting to Redis via host/port (local)...');
      const redisConfig = {
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT) || 6379,
        password: process.env.REDIS_PASSWORD || undefined,
        retryStrategy: (times) => {
          const delay = Math.min(times * 50, 2000);
          return delay;
        },
      };

      // Enable TLS if specified
      if (process.env.REDIS_TLS === 'true') {
        redisConfig.tls = {};
      }

      redisClient = new Redis(redisConfig);
    }

    redisClient.on('connect', () => {
      console.log('✅ Redis connected successfully');
      // Trigger any pending callbacks
      connectionCallbacks.forEach(cb => cb());
      connectionCallbacks = [];
    });

    redisClient.on('error', (err) => {
      console.error('❌ Redis error:', err.message);
      console.log('⚠️  App will continue without Redis (degraded functionality)');
    });

    redisClient.on('close', () => {
      console.log('⚠️  Redis connection closed');
    });

    return redisClient;
  } catch (error) {
    console.error('❌ Redis connection failed:', error.message);
    console.log('⚠️  Continuing without Redis (chat history & room recovery disabled)...');
    return null;
  }
}

export function getRedisClient() {
  return redisClient;
}

/**
 * Execute callback when Redis is connected
 * If Redis is unavailable, callback won't be called (graceful degradation)
 */
export function onRedisReady(callback) {
  if (!redisClient) {
    console.log('⚠️  Redis not configured, skipping Redis-dependent operation');
    return;
  }

  if (redisClient.status === 'ready' || redisClient.status === 'connect') {
    callback();
  } else {
    connectionCallbacks.push(callback);
  }
}
