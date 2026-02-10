import express from 'express';
import { requireAuth } from '../middleware/clerkAuth.js';
import {
  createMeeting,
  getMeetingHistory,
  getMeetingById,
  validateRoom,
} from '../controllers/meetingController.js';

const router = express.Router();

// Protected routes (require authentication)
router.post('/create', requireAuth, createMeeting);
router.get('/history', requireAuth, getMeetingHistory);
router.get('/:roomId', requireAuth, getMeetingById);

// Public routes (no auth required - for guests)
router.get('/validate/:roomId', validateRoom);

export default router;
