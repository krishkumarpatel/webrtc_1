import { z } from 'zod';

// Room ID validation schema (format: xxx-xxxx-xxx)
export const roomIdSchema = z.string()
  .regex(/^[a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3}$/, 'Invalid room ID format. Expected: xxx-xxxx-xxx')
  .length(12); // 3 + 1 (dash) + 4 + 1 (dash) + 3 = 12 characters

// Username validation schema (max 50 chars)
export const usernameSchema = z.string()
  .min(1, 'Username cannot be empty')
  .max(50, 'Username must be 50 characters or less')
  .trim();

// Chat message validation schema (max 500 chars)
export const chatMessageSchema = z.string()
  .min(1, 'Message cannot be empty')
  .max(500, 'Message must be 500 characters or less')
  .trim();

// Join room validation
export const joinRoomSchema = z.object({
  roomId: roomIdSchema
});

// Chat message validation
export const chatSchema = z.object({
  roomId: roomIdSchema,
  message: chatMessageSchema,
  sender: usernameSchema
});

// Media toggle validation
export const mediaToggleSchema = z.object({
  roomId: roomIdSchema,
  type: z.enum(['audio', 'video']),
  enabled: z.boolean()
});

// Initial media state validation
export const initialMediaStateSchema = z.object({
  roomId: roomIdSchema,
  isMicOn: z.boolean(),
  isCameraOn: z.boolean()
});

// Screen share validation
export const screenShareSchema = z.object({
  roomId: roomIdSchema
});

// WebRTC signaling validation
export const webrtcSignalSchema = z.object({
  to: z.string().min(1),
  roomId: roomIdSchema.optional()
});

// Validation helper
export const validate = (schema) => (data) => {
  try {
    return {
      success: true,
      data: schema.parse(data)
    };
  } catch (error) {
    return {
      success: false,
      errors: error.errors
    };
  }
};
