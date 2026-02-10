import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import RoomController from './controllers/roomController.js';
import SocketService from './services/socketService.js';
import errorHandler from './middleware/errorHandler.js';
import apiRoutes from './routes/api.js';
import webhookRoutes from './routes/webhooks.js';
import { connectDB } from './config/database.js';
import { connectRedis, onRedisReady } from './config/redis.js';
import { verifyClerkConfig } from './config/clerk.js';

const app = express();
const server = createServer(app);

// Trust proxy - required for rate limiting behind proxies/ngrok
app.set('trust proxy', 1);

// Environment variables with defaults
const PORT = process.env.PORT || 3000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
const NODE_ENV = process.env.NODE_ENV || 'development';
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 900000; // 15 minutes
const RATE_LIMIT_MAX_REQUESTS = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100;

// CORS Configuration
const io = new Server(server, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Rate Limiting Middleware
const limiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_REQUESTS,
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Middleware
app.use(cors({
  origin: CORS_ORIGIN,
  credentials: true
}));

// Webhook routes (MUST be before express.json() to get raw body)
app.use('/api/webhooks', webhookRoutes);

// JSON parsing (after webhooks)
app.use(express.json());
app.use(limiter);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    environment: NODE_ENV,
    timestamp: new Date().toISOString() 
  });
});

// API Routes
app.use('/api', apiRoutes);

// Meeting Routes
import meetingRoutes from './routes/meetings.js';
app.use('/api/meetings', meetingRoutes);

// Initialize Controllers & Services
const roomController = new RoomController();
const socketService = new SocketService(io, roomController);

// Socket.IO Connection Handler
io.on('connection', (socket) => {
  socketService.initializeSocket(socket);
});

// Error Handler (must be last)
app.use(errorHandler);

// Initialize connections and start server
async function startServer() {
  try {
    // Verify Clerk configuration
    verifyClerkConfig();
    
    // Connect to MongoDB
    await connectDB();
    
    // Connect to Redis (optional - app continues without it)
    connectRedis();
    
    // Recover room state from Redis when connection is ready
    // Uses callback pattern to avoid race conditions
    onRedisReady(async () => {
      try {
        await roomController.recoverFromRedis();
      } catch (error) {
        console.error('⚠️  Room recovery failed:', error.message);
        console.log('⚠️  Starting with empty room state');
      }
    });
    
    // Start server
    server.listen(PORT, () => {
      console.log(`🚀 WebRTC signaling server running on http://localhost:${PORT}`);
      console.log(`📡 Room-based architecture enabled`);
      console.log(`🌍 Environment: ${NODE_ENV}`);
      console.log(`🔒 CORS origin: ${CORS_ORIGIN}`);
      console.log(`⏱️  Rate limit: ${RATE_LIMIT_MAX_REQUESTS} requests per ${RATE_LIMIT_WINDOW_MS / 60000} minutes`);
      console.log(`\n📝 Webhook endpoint: http://localhost:${PORT}/api/webhooks/clerk`);
      console.log(`💡 Use ngrok to expose this endpoint for Clerk webhooks\n`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
