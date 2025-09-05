const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const User = require('../models/User');

// @desc    Get all messages for a conversation
// @route   GET /api/messages/:conversationId
// @access  Private
exports.getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;
    
    // Find conversation
    const conversation = await Conversation.findById(conversationId);
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found'
      });
    }
    
    // Check if user is a participant in the conversation
    if (!conversation.participants.includes(req.user.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to access this conversation'
      });
    }
    
    // Count total messages
    const total = await Message.countDocuments({ conversation: conversationId });
    
    // Get messages
    const messages = await Message.find({ conversation: conversationId })
      .populate({
        path: 'sender',
        select: 'name avatar'
      })
      .sort('-createdAt')
      .skip(startIndex)
      .limit(limit);
    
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
    
    // Mark messages as read
    await Message.updateMany(
      {
        conversation: conversationId,
        sender: { $ne: req.user.id },
        isRead: false
      },
      { isRead: true }
    );
    
    // Update unread count in conversation
    await Conversation.findByIdAndUpdate(conversationId, {
      $set: { [`unreadCount.${req.user.id}`]: 0 }
    });
    
    res.status(200).json({
      success: true,
      count: messages.length,
      pagination,
      total,
      data: messages
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Send a message
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const { conversationId, content, messageType } = req.body;
    
    if (!content) {
      return res.status(400).json({
        success: false,
        message: 'Please provide message content'
      });
    }
    
    // Find conversation
    const conversation = await Conversation.findById(conversationId);
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found'
      });
    }
    
    // Check if user is a participant in the conversation
    if (!conversation.participants.includes(req.user.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to send messages in this conversation'
      });
    }
    
    // Create message
    const message = await Message.create({
      conversation: conversationId,
      sender: req.user.id,
      content,
      messageType: messageType || 'text'
    });
    
    // Populate sender info
    await message.populate({
      path: 'sender',
      select: 'name avatar'
    });
    
    // Update conversation with last message
    const otherParticipants = conversation.participants.filter(
      participant => participant.toString() !== req.user.id
    );
    
    // Create an update object for unread counts
    const unreadCountUpdate = {};
    otherParticipants.forEach(participant => {
      unreadCountUpdate[`unreadCount.${participant}`] = conversation.unreadCount[participant] + 1 || 1;
    });
    
    await Conversation.findByIdAndUpdate(conversationId, {
      lastMessage: message._id,
      updatedAt: Date.now(),
      $set: unreadCountUpdate
    });
    
    // Add notification for other participants
    for (const participantId of otherParticipants) {
      const participant = await User.findById(participantId);
      participant.notifications.push({
        title: 'New Message',
        message: `${req.user.name} sent you a message`,
        type: 'message',
        referenceId: conversation._id
      });
      await participant.save();
    }
    
    res.status(201).json({
      success: true,
      data: message
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Delete a message
// @route   DELETE /api/messages/:id
// @access  Private
exports.deleteMessage = async (req, res) => {
  try {
    const message = await Message.findById(req.params.id);
    
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Message not found'
      });
    }
    
    // Check if user is the sender
    if (message.sender.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to delete this message'
      });
    }
    
    // Check if message was sent within the last 5 minutes
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    if (message.createdAt < fiveMinutesAgo) {
      return res.status(400).json({
        success: false,
        message: 'Messages can only be deleted within 5 minutes of sending'
      });
    }
    
    await message.remove();
    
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

// @desc    Mark messages as read
// @route   PUT /api/messages/read/:conversationId
// @access  Private
exports.markAsRead = async (req, res) => {
  try {
    const { conversationId } = req.params;
    
    // Find conversation
    const conversation = await Conversation.findById(conversationId);
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found'
      });
    }
    
    // Check if user is a participant in the conversation
    if (!conversation.participants.includes(req.user.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to access this conversation'
      });
    }
    
    // Mark messages as read
    await Message.updateMany(
      {
        conversation: conversationId,
        sender: { $ne: req.user.id },
        isRead: false
      },
      { isRead: true }
    );
    
    // Update unread count in conversation
    await Conversation.findByIdAndUpdate(conversationId, {
      $set: { [`unreadCount.${req.user.id}`]: 0 }
    });
    
    res.status(200).json({
      success: true,
      message: 'Messages marked as read'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get unread message count
// @route   GET /api/messages/unread
// @access  Private
exports.getUnreadCount = async (req, res) => {
  try {
    // Find all conversations where user is a participant
    const conversations = await Conversation.find({
      participants: req.user.id,
      isActive: true
    });
    
    // Calculate total unread messages
    let totalUnread = 0;
    const conversationUnread = {};
    
    conversations.forEach(conversation => {
      const unreadForUser = conversation.unreadCount[req.user.id] || 0;
      totalUnread += unreadForUser;
      conversationUnread[conversation._id] = unreadForUser;
    });
    
    res.status(200).json({
      success: true,
      data: {
        totalUnread,
        conversationUnread
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};