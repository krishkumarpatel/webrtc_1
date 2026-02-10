import { getRedisClient } from '../config/redis.js';

class RoomController {
  constructor() {
    this.rooms = new Map(); // In-memory cache for fast lookups
    this.recovering = false;
  }

  /**
   * Recover room state from Redis on server startup
   * Call this after Redis connection is established
   */
  async recoverFromRedis() {
    const redis = getRedisClient();
    if (!redis) {
      console.log('⚠️  Redis not available, starting with empty room state');
      return;
    }

    try {
      this.recovering = true;
      console.log('🔄 Recovering room state from Redis...');
      
      const roomKeys = await redis.keys('room:*');
      let recoveredRooms = 0;

      for (const key of roomKeys) {
        const roomId = key.replace('room:', '');
        const socketIds = await redis.smembers(key);
        
        if (socketIds.length > 0) {
          this.rooms.set(roomId, new Set(socketIds));
          recoveredRooms++;
          console.log(`  ✅ Recovered room ${roomId} with ${socketIds.length} participant(s)`);
        }
      }

      console.log(`🎉 Room recovery complete: ${recoveredRooms} active room(s) restored`);
      this.recovering = false;
    } catch (error) {
      console.error('❌ Error recovering rooms from Redis:', error.message);
      this.recovering = false;
    }
  }

  async joinRoom(socket, roomId) {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, new Set());
    }

    const room = this.rooms.get(roomId);
    
    // Enforce 2-user limit for P2P architecture
    if (room.size >= 2) {
      console.log(`⛔ ${socket.id} denied: Room ${roomId} is full (2/2 users)`);
      return { error: 'Room is full', maxUsers: 2, currentUsers: room.size };
    }

    const existingUsers = Array.from(room);
    room.add(socket.id);
    socket.join(roomId);

    // Persist to Redis
    await this.syncRoomToRedis(roomId);

    console.log(`📏 ${socket.id} joining room: ${roomId}`);
    console.log(`👥 Room ${roomId} now has ${room.size}/2 participants`);

    return existingUsers;
  }

  async leaveRoom(socket) {
    const leftRooms = [];

    this.rooms.forEach((users, roomId) => {
      if (users.has(socket.id)) {
        users.delete(socket.id);
        leftRooms.push(roomId);

        console.log(`🚪 ${socket.id} left room: ${roomId}`);

        if (users.size === 0) {
          this.rooms.delete(roomId);
          console.log(`🗑️  Room ${roomId} deleted (empty)`);
        }
      }
    });

    // Update Redis for all affected rooms
    for (const roomId of leftRooms) {
      await this.syncRoomToRedis(roomId);
    }

    return leftRooms;
  }

  /**
   * Sync room state to Redis
   * If room is empty, delete from Redis. Otherwise, update the set.
   */
  async syncRoomToRedis(roomId) {
    const redis = getRedisClient();
    if (!redis) return;

    try {
      const room = this.rooms.get(roomId);
      
      if (!room || room.size === 0) {
        // Room is empty, remove from Redis
        await redis.del(`room:${roomId}`);
      } else {
        // Update Redis with current participants
        const socketIds = Array.from(room);
        await redis.del(`room:${roomId}`); // Clear old members
        await redis.sadd(`room:${roomId}`, ...socketIds);
        await redis.expire(`room:${roomId}`, 7200); // 2 hour TTL (1hr meeting + buffer)
      }
    } catch (error) {
      console.error(`⚠️  Redis error syncing room ${roomId}:`, error.message);
    }
  }

  getRoomUsers(roomId) {
    if (!this.rooms.has(roomId)) {
      return [];
    }
    return Array.from(this.rooms.get(roomId));
  }

  getRoomCount() {
    return this.rooms.size;
  }

  getActiveRooms() {
    const activeRooms = [];
    this.rooms.forEach((users, roomId) => {
      activeRooms.push({
        roomId,
        userCount: users.size,
        users: Array.from(users)
      });
    });
    return activeRooms;
  }
}

export default RoomController;
