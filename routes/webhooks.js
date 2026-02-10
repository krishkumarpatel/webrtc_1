import express from 'express';
import { handleClerkWebhook } from '../controllers/webhookController.js';

const router = express.Router();

/**
 * Clerk Webhook Endpoint
 * POST /api/webhooks/clerk
 * 
 * Receives events from Clerk:
 * - user.created: When a user signs up
 * - user.updated: When user profile is updated
 * - user.deleted: When a user is deleted
 */
router.post('/clerk', express.raw({ type: 'application/json' }), handleClerkWebhook);

export default router;
