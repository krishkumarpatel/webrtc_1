import { createClerkClient } from '@clerk/clerk-sdk-node';

// Initialize Clerk client
export const clerkClient = createClerkClient({
  secretKey: process.env.CLERK_SECRET_KEY,
});

// Verify Clerk configuration on startup
export function verifyClerkConfig() {
  if (!process.env.CLERK_SECRET_KEY) {
    throw new Error('CLERK_SECRET_KEY is required in .env file');
  }
  
  if (!process.env.CLERK_WEBHOOK_SECRET) {
    console.warn('⚠️  CLERK_WEBHOOK_SECRET not set. Webhooks will not be verified.');
  }
  
  console.log('✅ Clerk SDK initialized');
}
