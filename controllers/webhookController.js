import { Webhook } from 'svix';
import User from '../models/User.js';

/**
 * Clerk Webhook Handler
 * Syncs Clerk users to MongoDB
 * Events: user.created, user.updated, user.deleted
 */
export async function handleClerkWebhook(req, res) {
  try {
    // Get webhook secret
    const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
    
    if (!webhookSecret) {
      console.error('❌ CLERK_WEBHOOK_SECRET not configured');
      return res.status(500).json({ 
        success: false, 
        error: 'Webhook secret not configured' 
      });
    }

    // Get Svix headers
    const svix_id = req.headers['svix-id'];
    const svix_timestamp = req.headers['svix-timestamp'];
    const svix_signature = req.headers['svix-signature'];

    if (!svix_id || !svix_timestamp || !svix_signature) {
      return res.status(400).json({ 
        success: false, 
        error: 'Missing Svix headers' 
      });
    }

    // Verify webhook signature
    const wh = new Webhook(webhookSecret);
    let evt;

    try {
      // req.body is already a Buffer from express.raw(), pass it directly
      evt = wh.verify(req.body, {
        'svix-id': svix_id,
        'svix-timestamp': svix_timestamp,
        'svix-signature': svix_signature,
      });
    } catch (err) {
      console.error('❌ Webhook verification failed:', err.message);
      return res.status(400).json({ 
        success: false, 
        error: 'Webhook verification failed' 
      });
    }

    // Handle event
    const { type, data } = evt;
    console.log(`📥 Webhook received: ${type}`);

    switch (type) {
      case 'user.created':
        await handleUserCreated(data);
        break;
      
      case 'user.updated':
        await handleUserUpdated(data);
        break;
      
      case 'user.deleted':
        await handleUserDeleted(data);
        break;
      
      default:
        console.log(`⚠️  Unhandled webhook type: ${type}`);
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('❌ Webhook error:', error);
    return res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
}

/**
 * Handle user.created event
 */
async function handleUserCreated(data) {
  try {
    console.log('📦 Raw webhook data:', JSON.stringify(data, null, 2));
    
    const { id, email_addresses, first_name, last_name, image_url, username } = data;
    
    // Validate required data
    if (!id) {
      console.error('❌ Missing Clerk user ID');
      return;
    }

    const email = email_addresses?.[0]?.email_address;
    const fullName = `${first_name || ''} ${last_name || ''}`.trim() || username || 'User';
    const userName = username || first_name || email?.split('@')[0] || 'User';

    // Check if user already exists
    const existingUser = await User.findOne({ clerkId: id });
    if (existingUser) {
      console.log(`⚠️  User already exists: ${userName} (${id})`);
      return;
    }

    // Ensure avatar is always set (Clerk should provide, but safety fallback)
    const avatar = image_url || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(fullName)}`;

    // Create new user
    const userData = {
      clerkId: id,
      email: email || undefined,
      fullName,
      userName,
      avatar,
    };

    console.log('📝 Creating user with data:', JSON.stringify(userData, null, 2));
    const user = await User.create(userData);

    console.log(`✅ User created: ${userName} ${email ? `(${email})` : ''} [${user._id}]`);
  } catch (error) {
    console.error('❌ Error creating user:', error);
    console.error('Error stack:', error.stack);
    throw error;
  }
}

/**
 * Handle user.updated event
 */
async function handleUserUpdated(data) {
  try {
    const { id, email_addresses, first_name, last_name, image_url, username } = data;
    
    const email = email_addresses?.[0]?.email_address;
    const fullName = `${first_name || ''} ${last_name || ''}`.trim() || username || 'User';
    const userName = username || first_name || email?.split('@')[0] || 'User';

    // Ensure avatar is always set (safety fallback)
    const avatar = image_url || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(fullName)}`;

    const updateData = {
      fullName,
      userName,
      avatar,
      lastLogin: new Date(),
    };

    // Only add email if it exists
    if (email) {
      updateData.email = email;
    }

    const user = await User.findOneAndUpdate(
      { clerkId: id },
      updateData,
      { new: true, upsert: true }
    );

    console.log(`✅ User updated: ${userName} ${email ? `(${email})` : ''}`);
  } catch (error) {
    console.error('❌ Error updating user:', error);
    throw error;
  }
}

/**
 * Handle user.deleted event
 */
async function handleUserDeleted(data) {
  try {
    const { id } = data;
    
    const result = await User.deleteOne({ clerkId: id });
    
    if (result.deletedCount > 0) {
      console.log(`✅ User deleted: ${id}`);
    } else {
      console.log(`⚠️  User not found for deletion: ${id}`);
    }
  } catch (error) {
    console.error('❌ Error deleting user:', error);
    throw error;
  }
}
