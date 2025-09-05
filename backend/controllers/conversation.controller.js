const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const Booking = require('../models/Booking');
const Listing = require('../models/Listing');

// @desc    Get all conversations for a user
// @route   GET /api/conversations
// @access  Private
exports.getConversations = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {
      participants: req.user.id,
      isActive: true
    };

    // Count total results
    const total = await Conversation.countDocuments(queryObj);

    // Execute query
    const conversations = await Conversation.find(queryObj)
      .populate({
        path: 'participants',
        select: 'name avatar'
      })
      .populate({
        path: 'lastMessage',
        select: 'content messageType createdAt sender isRead',
        populate: {
          path: 'sender',
          select: 'name'
        }
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate status'
      })
      .sort('-updatedAt')
      .skip(startIndex)
      .limit(limit);

    // Format conversations for the current user
    const formattedConversations = conversations.map(conversation => {
      // Get the other participant
      const otherParticipants = conversation.participants.filter(
        participant => participant._id.toString() !== req.user.id
      );

      return {
        _id: conversation._id,
        participants: conversation.participants,
        otherParticipants,
        lastMessage: conversation.lastMessage,
        listing: conversation.listing,
        booking: conversation.booking,
        unreadCount: conversation.unreadCount[req.user.id] || 0,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt
      };
    });

    // Pagination result
    const pagination = {};

    if (endIndex < total) {
      pagination.next = {
        page: page + 1,
        limit
      };
    }

    if (startIndex > 0) {
      pagination.prev = {
        page: page - 1,
        limit
      };
    }

    res.status(200).json({
      success: true,
      count: formattedConversations.length,
      pagination,
      total,
      data: formattedConversations
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get single conversation
// @route   GET /api/conversations/:id
// @access  Private
exports.getConversation = async (req, res) => {
  try {
    const conversation = await Conversation.findById(req.params.id)
      .populate({
        path: 'participants',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate status'
      });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found'
      });
    }

    // Check if user is a participant
    if (!conversation.participants.some(p => p._id.toString() === req.user.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to access this conversation'
      });
    }

    // Get the other participant
    const otherParticipants = conversation.participants.filter(
      participant => participant._id.toString() !== req.user.id
    );

    // Format conversation for the current user
    const formattedConversation = {
      _id: conversation._id,
      participants: conversation.participants,
      otherParticipants,
      listing: conversation.listing,
      booking: conversation.booking,
      unreadCount: conversation.unreadCount[req.user.id] || 0,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt
    };

    res.status(200).json({
      success: true,
      data: formattedConversation
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Create new conversation
// @route   POST /api/conversations
// @access  Private
exports.createConversation = async (req, res) => {
  try {
    const { recipient, listing, booking, initialMessage } = req.body;

    if (!recipient) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a recipient'
      });
    }

    // Check if recipient exists
    const recipientUser = await User.findById(recipient);
    if (!recipientUser) {
      return res.status(404).json({
        success: false,
        message: 'Recipient not found'
      });
    }

    // Check if conversation already exists
    const existingConversation = await Conversation.findOne({
      participants: { $all: [req.user.id, recipient] },
      ...(listing ? { listing } : {}),
      ...(booking ? { booking } : {})
    });

    if (existingConversation) {
      return res.status(400).json({
        success: false,
        message: 'Conversation already exists',
        data: { conversationId: existingConversation._id }
      });
    }

    // If listing is provided, check if it exists
    if (listing) {
      const listingDoc = await Listing.findById(listing);
      if (!listingDoc) {
        return res.status(404).json({
          success: false,
          message: 'Listing not found'
        });
      }
    }

    // If booking is provided, check if it exists
    if (booking) {
      const bookingDoc = await Booking.findById(booking);
      if (!bookingDoc) {
        return res.status(404).json({
          success: false,
          message: 'Booking not found'
        });
      }
    }

    // Create conversation
    const conversation = await Conversation.create({
      participants: [req.user.id, recipient],
      listing,
      booking,
      unreadCount: { [recipient]: initialMessage ? 1 : 0 }
    });

    // If initial message is provided, create message
    let message;
    if (initialMessage) {
      message = await Message.create({
        conversation: conversation._id,
        sender: req.user.id,
        content: initialMessage,
        messageType: 'text'
      });

      // Update conversation with last message
      conversation.lastMessage = message._id;
      await conversation.save();

      // Add notification for recipient
      recipientUser.notifications.push({
        title: 'New Message',
        message: `${req.user.name} sent you a message`,
        type: 'message',
        referenceId: conversation._id
      });
      await recipientUser.save();
    }

    // Populate conversation
    await conversation.populate([
      {
        path: 'participants',
        select: 'name avatar'
      },
      {
        path: 'listing',
        select: 'title photos'
      },
      {
        path: 'booking',
        select: 'startDate endDate status'
      }
    ]);

    // Get the other participant
    const otherParticipants = conversation.participants.filter(
      participant => participant._id.toString() !== req.user.id
    );

    // Format conversation for the current user
    const formattedConversation = {
      _id: conversation._id,
      participants: conversation.participants,
      otherParticipants,
      listing: conversation.listing,
      booking: conversation.booking,
      lastMessage: message,
      unreadCount: 0,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt
    };

    res.status(201).json({
      success: true,
      data: formattedConversation
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Archive conversation
// @route   PUT /api/conversations/:id/archive
// @access  Private
exports.archiveConversation = async (req, res) => {
  try {
    const conversation = await Conversation.findById(req.params.id);

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found'
      });
    }

    // Check if user is a participant
    if (!conversation.participants.includes(req.user.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to archive this conversation'
      });
    }

    // Archive conversation
    conversation.isActive = false;
    await conversation.save();

    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get conversation by booking
// @route   GET /api/conversations/booking/:bookingId
// @access  Private
exports.getConversationByBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;

    // Find booking
    const booking = await Booking.findById(bookingId);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is the renter or host
    if (
      booking.renter.toString() !== req.user.id &&
      booking.host.toString() !== req.user.id
    ) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to access this booking conversation'
      });
    }

    // Find conversation
    const conversation = await Conversation.findOne({
      booking: bookingId,
      participants: { $all: [booking.renter, booking.host] }
    })
      .populate({
        path: 'participants',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate status'
      });

    if (!conversation) {
      // Create new conversation if it doesn't exist
      const newConversation = await Conversation.create({
        participants: [booking.renter, booking.host],
        listing: booking.listing,
        booking: bookingId
      });

      // Populate conversation
      await newConversation.populate([
        {
          path: 'participants',
          select: 'name avatar'
        },
        {
          path: 'listing',
          select: 'title photos'
        },
        {
          path: 'booking',
          select: 'startDate endDate status'
        }
      ]);

      // Get the other participant
      const otherParticipants = newConversation.participants.filter(
        participant => participant._id.toString() !== req.user.id
      );

      // Format conversation for the current user
      const formattedConversation = {
        _id: newConversation._id,
        participants: newConversation.participants,
        otherParticipants,
        listing: newConversation.listing,
        booking: newConversation.booking,
        unreadCount: 0,
        createdAt: newConversation.createdAt,
        updatedAt: newConversation.updatedAt
      };

      return res.status(201).json({
        success: true,
        data: formattedConversation
      });
    }

    // Get the other participant
    const otherParticipants = conversation.participants.filter(
      participant => participant._id.toString() !== req.user.id
    );

    // Format conversation for the current user
    const formattedConversation = {
      _id: conversation._id,
      participants: conversation.participants,
      otherParticipants,
      listing: conversation.listing,
      booking: conversation.booking,
      unreadCount: conversation.unreadCount[req.user.id] || 0,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt
    };

    res.status(200).json({
      success: true,
      data: formattedConversation
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get conversation by listing and user
// @route   GET /api/conversations/listing/:listingId/user/:userId
// @access  Private
exports.getConversationByListingAndUser = async (req, res) => {
  try {
    const { listingId, userId } = req.params;

    // Find listing
    const listing = await Listing.findById(listingId);

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: 'Listing not found'
      });
    }

    // Check if user is the host or the specified user
    if (listing.host.toString() !== req.user.id && userId !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to access this conversation'
      });
    }

    // Find conversation
    const conversation = await Conversation.findOne({
      listing: listingId,
      participants: { $all: [userId, listing.host] },
      booking: { $exists: false }
    })
      .populate({
        path: 'participants',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      });

    if (!conversation) {
      // If no conversation exists and the user is trying to find a conversation with themselves, return error
      if (userId === listing.host.toString()) {
        return res.status(400).json({
          success: false,
          message: 'Cannot create a conversation with yourself'
        });
      }

      // Create new conversation if it doesn't exist
      const newConversation = await Conversation.create({
        participants: [userId, listing.host],
        listing: listingId
      });

      // Populate conversation
      await newConversation.populate([
        {
          path: 'participants',
          select: 'name avatar'
        },
        {
          path: 'listing',
          select: 'title photos'
        }
      ]);

      // Get the other participant
      const otherParticipants = newConversation.participants.filter(
        participant => participant._id.toString() !== req.user.id
      );

      // Format conversation for the current user
      const formattedConversation = {
        _id: newConversation._id,
        participants: newConversation.participants,
        otherParticipants,
        listing: newConversation.listing,
        unreadCount: 0,
        createdAt: newConversation.createdAt,
        updatedAt: newConversation.updatedAt
      };

      return res.status(201).json({
        success: true,
        data: formattedConversation
      });
    }

    // Get the other participant
    const otherParticipants = conversation.participants.filter(
      participant => participant._id.toString() !== req.user.id
    );

    // Format conversation for the current user
    const formattedConversation = {
      _id: conversation._id,
      participants: conversation.participants,
      otherParticipants,
      listing: conversation.listing,
      unreadCount: conversation.unreadCount[req.user.id] || 0,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt
    };

    res.status(200).json({
      success: true,
      data: formattedConversation
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};