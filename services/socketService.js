import {
  joinRoomSchema,
  chatSchema,
  mediaToggleSchema,
  initialMediaStateSchema,
  screenShareSchema,
  webrtcSignalSchema,
  validate
} from '../middleware/validation.js';
import meetingService from './meetingService.js';
import User from '../models/User.js';
import { getRedisClient } from '../config/redis.js';

class SocketService {
  constructor(io, roomController) {
    this.io = io;
    this.roomController = roomController;
    this.socketUserMap = new Map(); // socket.id -> user info (auth/guest)
    this.meetingEndTimers = new Map(); // roomId -> timeoutId (for grace period)
    this.recentJoins = new Map(); // roomId -> Set of socketIds with recent joins
  }

  /**
   * Track recent join to prevent duplicate DB writes during disconnect storms
   */
  markRecentJoin(roomId, socketId) {
    if (!this.recentJoins.has(roomId)) {
      this.recentJoins.set(roomId, new Set());
    }
    
    const joins = this.recentJoins.get(roomId);
    
    // If already marked, it's a duplicate
    if (joins.has(socketId)) {
      return false; // Duplicate
    }
    
    joins.add(socketId);
    
    // Clean up after 5 seconds
    setTimeout(() => {
      const currentJoins = this.recentJoins.get(roomId);
      if (currentJoins) {
        currentJoins.delete(socketId);
        if (currentJoins.size === 0) {
          this.recentJoins.delete(roomId);
        }
      }
    }, 5000);
    
    return true; // New join
  }

  /**
   * Store socket-user mapping
   */
  async storeSocketUserMapping(socketId, userData) {
    this.socketUserMap.set(socketId, userData);
    
    // Also store in Redis if available
    const redis = getRedisClient();
    if (redis) {
      try {
        // Ensure avatar is always set (fallback for safety)
        const avatar = userData.avatar || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(userData.username)}`;
        
        await redis.hset(
          `socket:${socketId}`,
          'userId', userData.userId || 'null',
          'clerkId', userData.clerkId || 'null',
          'username', userData.username,
          'avatar', avatar,
          'isGuest', userData.isGuest ? 'true' : 'false',
          'roomId', userData.roomId || ''
        );
        await redis.expire(`socket:${socketId}`, 5400); // 1.5 hours TTL (1hr meeting + buffer)
      } catch (error) {
        console.error('⚠️ Redis error storing socket mapping:', error.message);
      }
    }
  }

  /**
   * Get user data from socket mapping
   */
  getSocketUserData(socketId) {
    return this.socketUserMap.get(socketId) || null;
  }

  /**
   * Get user info (async version with Redis fallback)
   */
  async getUserInfo(socketId) {
    // Try memory first
    const memData = this.socketUserMap.get(socketId);
    if (memData) {
      return memData;
    }

    // Fallback to Redis
    const redis = getRedisClient();
    if (redis) {
      try {
        const redisData = await redis.hgetall(`socket:${socketId}`);
        if (redisData && redisData.username) {
          // Ensure avatar is always set (fallback for legacy data)
          const avatar = redisData.avatar || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(redisData.username)}`;
          
          return {
            userId: redisData.userId !== 'null' ? redisData.userId : null,
            clerkId: redisData.clerkId !== 'null' ? redisData.clerkId : null,
            username: redisData.username,
            avatar: avatar,
            isGuest: redisData.isGuest === 'true',
            roomId: redisData.roomId || null
          };
        }
      } catch (error) {
        console.error('⚠️ Redis error getting user info:', error.message);
      }
    }

    return null;
  }

  /**
   * Remove socket mapping
   */
  async removeSocketUserMapping(socketId) {
    this.socketUserMap.delete(socketId);
    
    const redis = getRedisClient();
    if (redis) {
      try {
        await redis.del(`socket:${socketId}`);
      } catch (error) {
        console.error('⚠️ Redis error removing socket mapping:', error.message);
      }
    }
  }

  /**
   * Schedule meeting end with grace period
   * Prevents premature ending during disconnect storms
   */
  scheduleMeetingEnd(roomId, delayMs = 10000) {
    // Cancel any existing timer for this room
    this.cancelMeetingEnd(roomId);

    console.log(`⏰ Scheduled meeting end for ${roomId} in ${delayMs / 1000}s`);
    
    const timerId = setTimeout(async () => {
      // Double-check room is still empty
      const roomUsers = this.roomController.getRoomUsers(roomId);
      
      if (roomUsers.length === 0) {
        try {
          await meetingService.endMeeting(roomId);
          console.log(`🏁 Meeting ended after grace period: ${roomId}`);
        } catch (error) {
          console.error('⚠️ Error ending meeting:', error.message);
        }
      } else {
        console.log(`♻️  Meeting ${roomId} NOT ended - users rejoined during grace period`);
      }
      
      // Clean up timer reference
      this.meetingEndTimers.delete(roomId);
    }, delayMs);

    this.meetingEndTimers.set(roomId, timerId);
  }

  /**
   * Cancel scheduled meeting end
   * Called when user rejoins during grace period
   */
  cancelMeetingEnd(roomId) {
    const timerId = this.meetingEndTimers.get(roomId);
    
    if (timerId) {
      clearTimeout(timerId);
      this.meetingEndTimers.delete(roomId);
      console.log(`✅ Canceled meeting end timer for ${roomId}`);
    }
  }

  /**
   * Store chat message in Redis
   */
  async storeChatMessage(roomId, message) {
    const redis = getRedisClient();
    if (!redis) {
      console.log('⚠️ Redis not available, message not stored');
      return;
    }

    try {
      await redis.lpush(`chat:${roomId}`, JSON.stringify(message));
      // Keep only last 100 messages
      await redis.ltrim(`chat:${roomId}`, 0, 99);
      // Set TTL for 2 hours (1hr meeting + buffer)
      await redis.expire(`chat:${roomId}`, 7200);
    } catch (error) {
      console.error('⚠️ Redis error storing chat message:', error.message);
    }
  }

  /**
   * Get chat history from Redis
   */
  async getChatHistory(roomId) {
    const redis = getRedisClient();
    if (!redis) return [];

    try {
      const messages = await redis.lrange(`chat:${roomId}`, 0, 99);
      return messages.map(msg => JSON.parse(msg)).reverse(); // Oldest first
    } catch (error) {
      console.error('⚠️ Redis error getting chat history:', error.message);
      return [];
    }
  }

  initializeSocket(socket) {
    console.log('✅ User Connected:', socket.id);

    // Send socket ID to client
    socket.emit('hello', { id: socket.id });

    // Handle authentication (optional - for tracking authenticated users)
    socket.on('auth:identify', async (data) => {
      const { clerkId, username, avatar, isGuest } = data;
      
      let userId = null;
      if (!isGuest && clerkId) {
        try {
          const user = await User.findOne({ clerkId });
          userId = user?._id?.toString();
        } catch (error) {
          console.error('❌ Error finding user:', error);
        }
      }

      await this.storeSocketUserMapping(socket.id, {
        userId,
        clerkId: clerkId || null,
        username,
        avatar: avatar || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(username)}`,
        isGuest: isGuest || false,
        roomId: null, // Will be set when joining room
      });

      console.log(`🔐 User identified: ${username} (guest: ${isGuest})`);
    });

    // Handle room joining with validation
    socket.on('join-room', async (data) => {
      console.log('📥 Join room request:', data);
      const validation = validate(joinRoomSchema)(data);
      
      if (!validation.success) {
        console.error('❌ Room validation failed:', validation.errors);
        socket.emit('error', { 
          message: 'Invalid room data', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId } = validation.data;
      
      // Prevent duplicate joins from same socket
      const userData = this.getSocketUserData(socket.id);
      if (userData && userData.roomId === roomId) {
        console.log(`⚠️ Socket ${socket.id} already in room ${roomId}, ignoring duplicate join`);
        return;
      }
      
      console.log('✅ Room validation passed, joining:', roomId);
      
      // Cancel any scheduled meeting end (user rejoining during grace period)
      this.cancelMeetingEnd(roomId);
      
      const result = await this.roomController.joinRoom(socket, roomId);
      
      // Check if room is full
      if (result.error) {
        console.error('⛔ Room full:', roomId);
        socket.emit('room-full', { 
          message: 'This meeting room is full (maximum 2 participants)',
          roomId 
        });
        return;
      }
      
      const existingUsers = result;

      // Update socket user mapping with roomId (reuse userData from above)
      if (userData) {
        userData.roomId = roomId;
        await this.storeSocketUserMapping(socket.id, userData);
      }

      // Add participant to meeting (if meeting exists)
      // Use markRecentJoin to prevent duplicate DB writes during rapid reconnects
      if (userData && this.markRecentJoin(roomId, socket.id)) {
        try {
          await meetingService.addParticipant(
            roomId,
            userData.userId,
            userData.username,
            userData.avatar,
            userData.isGuest
          );
        } catch (error) {
          console.error('⚠️ Error adding participant to meeting:', error.message);
          // Continue - guest might be joining without meeting record
        }
      }

      // Send existing users to the new joiner
      socket.emit('room-users', { users: existingUsers });

      // Notify existing users about the new participant
      socket.to(roomId).emit('user-joined', { socketId: socket.id });

      // Send existing chat messages from Redis
      const chatHistory = await this.getChatHistory(roomId);
      if (chatHistory.length > 0) {
        socket.emit('chat:history', { messages: chatHistory });
      }
    });

    // WebRTC Signaling Events with validation
    socket.on('outgoing:call', (data) => {
      const validation = validate(webrtcSignalSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid call data', 
          errors: validation.errors 
        });
        return;
      }

      console.log(`📞 Call from ${socket.id} to ${validation.data.to}`);
      this.io.to(validation.data.to).emit('incoming:call', {
        from: socket.id,
        offer: data.fromOffer
      });
    });

    socket.on('call:accepted', (data) => {
      const validation = validate(webrtcSignalSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid call acceptance data', 
          errors: validation.errors 
        });
        return;
      }

      console.log(`✅ Call accepted by ${socket.id} to ${validation.data.to}`);
      this.io.to(validation.data.to).emit('incoming:answer', {
        from: socket.id,
        answer: data.answer
      });
    });

    socket.on('ice-candidate', (data) => {
      const validation = validate(webrtcSignalSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid ICE candidate data', 
          errors: validation.errors 
        });
        return;
      }

      this.io.to(validation.data.to).emit('ice-candidate', {
        from: socket.id,
        candidate: data.candidate
      });
    });

    // Media state sync events with validation
    socket.on('media:toggle', (data) => {
      const validation = validate(mediaToggleSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid media toggle data', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId, type, enabled } = validation.data;
      console.log(`🎛️ ${socket.id} toggled ${type}: ${enabled}`);
      socket.to(roomId).emit('media:toggled', {
        from: socket.id,
        type,
        enabled
      });
    });

    // Initial media state broadcast (when user joins)
    socket.on('media:initial-state', (data) => {
      const validation = validate(initialMediaStateSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid initial media state data', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId, isMicOn, isCameraOn } = validation.data;
      console.log(`📡 ${socket.id} initial media state - mic: ${isMicOn}, camera: ${isCameraOn}`);
      socket.to(roomId).emit('media:initial-state', {
        from: socket.id,
        isMicOn,
        isCameraOn
      });
    });

    // Screen share events with validation
    socket.on('screen:start', (data) => {
      const validation = validate(screenShareSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid screen share data', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId } = validation.data;
      console.log(`🖥️ ${socket.id} started screen share`);
      socket.to(roomId).emit('screen:started', {
        from: socket.id
      });
    });

    socket.on('screen:stop', (data) => {
      const validation = validate(screenShareSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid screen share data', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId } = validation.data;
      console.log(`🖥️ ${socket.id} stopped screen share`);
      socket.to(roomId).emit('screen:stopped', {
        from: socket.id
      });
    });

    // Chat message handling with validation
    socket.on('chat:message', async (data) => {
      const validation = validate(chatSchema)(data);
      
      if (!validation.success) {
        socket.emit('error', { 
          message: 'Invalid chat message', 
          errors: validation.errors 
        });
        return;
      }

      const { roomId, message, sender } = validation.data;
      
      const chatMessage = {
        id: `${socket.id}-${Date.now()}`,
        senderId: socket.id,
        sender: sender,
        data: message,
        timestamp: Date.now()
      };

      // Store message in Redis (session-only)
      await this.storeChatMessage(roomId, chatMessage);

      console.log(`💬 [${roomId}] ${sender}: ${message}`);

      // Broadcast to everyone in the room (including sender for confirmation)
      this.io.to(roomId).emit('chat:message', chatMessage);
    });

    // Handle get-user-info request
    socket.on('get-user-info', async (data) => {
      const { socketId } = data;
      
      if (!socketId) {
        return;
      }

      // Retrieve user info from Redis
      try {
        const userInfo = await this.getUserInfo(socketId);
        
        // Send back to requesting socket
        socket.emit('user-info', {
          socketId,
          userInfo: userInfo || { username: 'Participant', isGuest: true }
        });

        console.log(`👤 Sent user info for ${socketId}:`, userInfo);
      } catch (error) {
        console.error('Error retrieving user info:', error);
        socket.emit('user-info', {
          socketId,
          userInfo: { username: 'Participant', isGuest: true }
        });
      }
    });

    // Handle disconnect
    socket.on('disconnect', async () => {
      console.log('❌ User Disconnected:', socket.id);

      const userData = this.getSocketUserData(socket.id);
      const leftRooms = await this.roomController.leaveRoom(socket);

      // Handle meeting end if room becomes empty (with grace period)
      for (const roomId of leftRooms) {
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        const roomUsers = this.roomController.getRoomUsers(roomId);
        
        // Clean up recent join tracking
        const joins = this.recentJoins.get(roomId);
        if (joins) {
          joins.delete(socket.id);
          if (joins.size === 0) {
            this.recentJoins.delete(roomId);
          }
        }
        
        // If room is now empty, schedule meeting end after grace period
        // This prevents premature ending during refresh/reconnect
        if (roomUsers.length === 0) {
          this.scheduleMeetingEnd(roomId, 10000); // 10 second grace period
        }
      }

      // Remove socket user mapping
      await this.removeSocketUserMapping(socket.id);

      console.log(`📊 Active rooms: ${this.roomController.getRoomCount()}`);
    });
  }
}

export default SocketService;
