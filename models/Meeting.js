import mongoose from 'mongoose';

const meetingSchema = new mongoose.Schema({
  roomId: {
    type: String,
    required: true,
    unique: true,
  },
  hostId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  hostName: {
    type: String,
    required: true,
  },
  hostAvatar: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['active', 'ended'],
    default: 'active',
  },
  startedAt: {
    type: Date,
    default: Date.now,
  },
  endedAt: {
    type: Date,
  },
  duration: {
    type: Number, // Duration in seconds
    default: 0,
    min: 0,
  },
  participants: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null, // null for guests
    },
    username: {
      type: String,
      required: true,
    },
    avatar: {
      type: String,
      required: true,
    },
    isGuest: {
      type: Boolean,
      default: false,
    },
    isHost: {
      type: Boolean,
      default: false,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  }],
  stats: {
    totalParticipants: {
      type: Number,
      default: 0,
    },
    totalMessages: {
      type: Number,
      default: 0,
    },
  },
}, {
  timestamps: true,
});

// Indexes for efficient queries (roomId unique index is auto-created)
meetingSchema.index({ hostId: 1, createdAt: -1 });
meetingSchema.index({ status: 1, startedAt: -1 }); // For querying ended meetings

// Virtual for duration calculation
meetingSchema.virtual('durationMinutes').get(function() {
  return Math.floor(this.duration / 60);
});

const Meeting = mongoose.model('Meeting', meetingSchema);

export default Meeting;
