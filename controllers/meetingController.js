import meetingService from '../services/meetingService.js';

/**
 * Create a new meeting (authenticated users only)
 */
export async function createMeeting(req, res) {
  try {
    const { roomId, hostName, hostAvatar } = req.body;
    const { userId: clerkId } = req.auth; // From Clerk middleware

    if (!roomId) {
      return res.status(400).json({
        success: false,
        error: 'Room ID is required',
      });
    }

    const meeting = await meetingService.createMeeting(
      roomId,
      clerkId,
      hostName,
      hostAvatar
    );

    return res.status(201).json({
      success: true,
      data: meeting,
    });
  } catch (error) {
    console.error('❌ Create meeting error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to create meeting',
    });
  }
}

/**
 * Get user's meeting history (authenticated users only)
 */
export async function getMeetingHistory(req, res) {
  try {
    const { userId: clerkId } = req.auth; // From Clerk middleware
    const limit = parseInt(req.query.limit) || 20;
    const page = parseInt(req.query.page) || 1;
    const skip = (page - 1) * limit;

    const result = await meetingService.getUserMeetingHistory(clerkId, limit, skip);

    return res.status(200).json({
      success: true,
      data: result.meetings,
      pagination: {
        total: result.total,
        page: result.page,
        totalPages: result.totalPages,
        limit,
      },
    });
  } catch (error) {
    console.error('❌ Get meeting history error:', error);
    
    // Return empty result instead of error for better UX
    return res.status(200).json({
      success: true,
      data: [],
      pagination: {
        total: 0,
        page: page || 1,
        totalPages: 0,
        limit: limit || 20,
      },
      message: 'No meetings found or user profile being created',
    });
  }
}

/**
 * Get specific meeting details (authenticated users only)
 */
export async function getMeetingById(req, res) {
  try {
    const { roomId } = req.params;
    const { userId: clerkId } = req.auth; // From Clerk middleware

    const meeting = await meetingService.getMeetingByRoomId(roomId);

    if (!meeting) {
      return res.status(404).json({
        success: false,
        error: 'Meeting not found',
      });
    }

    // Verify user is the host
    if (meeting.hostId.clerkId !== clerkId) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized to view this meeting',
      });
    }

    return res.status(200).json({
      success: true,
      data: meeting,
    });
  } catch (error) {
    console.error('❌ Get meeting error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch meeting',
    });
  }
}

/**
 * Validate if room exists (no auth required - for guests joining)
 */
export async function validateRoom(req, res) {
  try {
    const { roomId } = req.params;

    const isActive = await meetingService.isMeetingActive(roomId);

    return res.status(200).json({
      success: true,
      data: {
        roomId,
        isActive,
        canJoin: true, // Guests can always join if room exists
      },
    });
  } catch (error) {
    console.error('❌ Validate room error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to validate room',
    });
  }
}
