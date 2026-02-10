import Meeting from '../models/Meeting.js';
import User from '../models/User.js';
import { getRedisClient } from '../config/redis.js';

class MeetingService {
  /**
   * Create a new meeting (only for authenticated users)
   */
  async createMeeting(roomId, clerkId, hostName, hostAvatar) {
    try {
      // Find user by clerkId
      const user = await User.findOne({ clerkId });
      
      if (!user) {
        throw new Error('User not found');
      }

      // Create meeting document
      const meeting = new Meeting({
        roomId,
        hostId: user._id,
        hostName: hostName || user.fullName || user.userName,
        hostAvatar: hostAvatar || user.avatar,
        status: 'active',
        startedAt: new Date(),
        participants: [{
          userId: user._id,
          username: user.userName,
          avatar: user.avatar,
          isGuest: false,
          isHost: true,
          joinedAt: new Date(),
        }],
        stats: {
          totalParticipants: 1,
          totalMessages: 0,
        },
      });

      await meeting.save();
      console.log(`✅ Meeting created: ${roomId} by ${hostName}`);
      
      return meeting;
    } catch (error) {
      console.error('❌ Error creating meeting:', error);
      throw error;
    }
  }

  /**
   * Add participant to meeting
   */
  async addParticipant(roomId, userId, username, avatar, isGuest) {
    try {
      const meeting = await Meeting.findOne({ roomId, status: 'active' });
      
      if (!meeting) {
        console.log(`⚠️ Meeting not found: ${roomId}`);
        return null;
      }

      // Check if participant already exists
      const existingParticipant = meeting.participants.find(
        p => (userId && p.userId?.toString() === userId.toString()) || p.username === username
      );

      if (existingParticipant) {
        console.log(`⚠️ Participant already in meeting: ${username}`);
        return meeting;
      }

      // Add new participant
      meeting.participants.push({
        userId: userId || null,
        username,
        avatar: avatar || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(username)}`,
        isGuest,
        isHost: false,
        joinedAt: new Date(),
      });

      meeting.stats.totalParticipants = meeting.participants.length;
      await meeting.save();

      console.log(`✅ Participant added to ${roomId}: ${username} (guest: ${isGuest})`);
      return meeting;
    } catch (error) {
      console.error('❌ Error adding participant:', error);
      throw error;
    }
  }

  /**
   * End meeting and save final stats
   */
  async endMeeting(roomId) {
    try {
      const meeting = await Meeting.findOne({ roomId, status: 'active' });
      
      if (!meeting) {
        console.log(`⚠️ Meeting not found or already ended: ${roomId}`);
        return null;
      }

      // Calculate duration
      meeting.endedAt = new Date();
      meeting.duration = Math.floor((meeting.endedAt - meeting.startedAt) / 1000); // seconds
      meeting.status = 'ended';

      // Get message count from Redis (if available)
      const redis = getRedisClient();
      if (redis) {
        try {
          const messageCount = await redis.llen(`chat:${roomId}`);
          meeting.stats.totalMessages = messageCount || 0;
          
          // Delete chat messages from Redis (session-only)
          await redis.del(`chat:${roomId}`);
          console.log(`🗑️ Deleted chat messages for room: ${roomId}`);
        } catch (redisError) {
          console.error('⚠️ Redis error:', redisError.message);
          // Continue without Redis data
        }
      }

      await meeting.save();
      console.log(`✅ Meeting ended: ${roomId} (duration: ${meeting.duration}s, messages: ${meeting.stats.totalMessages})`);
      
      return meeting;
    } catch (error) {
      console.error('❌ Error ending meeting:', error);
      throw error;
    }
  }

  /**
   * Get user's meeting history
   */
  async getUserMeetingHistory(clerkId, limit = 20, skip = 0) {
    try {
      const user = await User.findOne({ clerkId });
      
      if (!user) {
        // User not found - likely race condition with webhook
        console.log(`⚠️ User not found for clerkId: ${clerkId} - returning empty history`);
        return {
          meetings: [],
          total: 0,
          page: Math.floor(skip / limit) + 1,
          totalPages: 0,
        };
      }

      const meetings = await Meeting.find({
        hostId: user._id,
        status: 'ended',
      })
        .sort({ startedAt: -1 })
        .limit(limit)
        .skip(skip)
        .select('-__v')
        .lean();

      const total = await Meeting.countDocuments({
        hostId: user._id,
        status: 'ended',
      });

      return {
        meetings,
        total,
        page: Math.floor(skip / limit) + 1,
        totalPages: Math.ceil(total / limit),
      };
    } catch (error) {
      console.error('❌ Error fetching meeting history:', error);
      throw error;
    }
  }

  /**
   * Get meeting by roomId
   */
  async getMeetingByRoomId(roomId) {
    try {
      const meeting = await Meeting.findOne({ roomId })
        .populate('hostId', 'userName fullName avatar email')
        .lean();
      
      return meeting;
    } catch (error) {
      console.error('❌ Error fetching meeting:', error);
      throw error;
    }
  }

  /**
   * Check if meeting exists and is active
   */
  async isMeetingActive(roomId) {
    try {
      const meeting = await Meeting.findOne({ roomId, status: 'active' });
      return !!meeting;
    } catch (error) {
      console.error('❌ Error checking meeting status:', error);
      return false;
    }
  }
}

export default new MeetingService();
