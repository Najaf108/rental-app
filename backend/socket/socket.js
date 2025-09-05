const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');

/**
 * Socket.io implementation for real-time messaging
 * @param {Object} io - Socket.io instance
 */
module.exports = (io) => {
  // Middleware for authentication
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;

      if (!token) {
        return next(new Error('Authentication error: Token not provided'));
      }

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Get user
      const user = await User.findById(decoded.id);

      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }

      // Attach user to socket
      socket.user = {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar
      };

      next();
    } catch (err) {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.user.id}`);

    // Join user's personal room for direct messages
    socket.join(socket.user.id.toString());

    // Join all conversations the user is part of
    socket.on('join-conversations', async () => {
      try {
        const conversations = await Conversation.find({
          participants: socket.user.id
        });

        conversations.forEach((conversation) => {
          socket.join(conversation._id.toString());
        });

        socket.emit('conversations-joined', {
          count: conversations.length
        });
      } catch (err) {
        console.error('Error joining conversations:', err);
      }
    });

    // Send a message
    socket.on('send-message', async (data) => {
      try {
        const { conversationId, content, attachments } = data;

        // Validate input
        if (!conversationId || !content) {
          return socket.emit('error', {
            message: 'Conversation ID and content are required'
          });
        }

        // Check if conversation exists and user is a participant
        const conversation = await Conversation.findById(conversationId);

        if (!conversation) {
          return socket.emit('error', {
            message: 'Conversation not found'
          });
        }

        if (!conversation.participants.includes(socket.user.id)) {
          return socket.emit('error', {
            message: 'You are not a participant in this conversation'
          });
        }

        // Create message
        const message = await Message.create({
          conversation: conversationId,
          sender: socket.user.id,
          content,
          attachments: attachments || [],
          readBy: [{ user: socket.user.id }]
        });

        // Update conversation with last message
        conversation.lastMessage = message._id;
        
        // Reset unread count for sender
        const unreadCount = { ...conversation.unreadCount.toObject() };
        unreadCount[socket.user.id] = 0;
        
        // Increment unread count for other participants
        conversation.participants.forEach((participantId) => {
          if (participantId.toString() !== socket.user.id.toString()) {
            unreadCount[participantId] = (unreadCount[participantId] || 0) + 1;
          }
        });
        
        conversation.unreadCount = unreadCount;
        conversation.updatedAt = Date.now();
        await conversation.save();

        // Populate message with sender details
        const populatedMessage = await Message.findById(message._id)
          .populate('sender', 'name avatar');

        // Emit message to all participants in the conversation
        io.to(conversationId).emit('new-message', populatedMessage);

        // Emit conversation update to all participants
        const updatedConversation = await Conversation.findById(conversationId)
          .populate('participants', 'name avatar')
          .populate('lastMessage');

        conversation.participants.forEach((participantId) => {
          io.to(participantId.toString()).emit('conversation-updated', updatedConversation);
        });
      } catch (err) {
        console.error('Error sending message:', err);
        socket.emit('error', {
          message: 'Failed to send message'
        });
      }
    });

    // Mark messages as read
    socket.on('mark-messages-read', async (data) => {
      try {
        const { conversationId } = data;

        if (!conversationId) {
          return socket.emit('error', {
            message: 'Conversation ID is required'
          });
        }

        // Check if conversation exists and user is a participant
        const conversation = await Conversation.findById(conversationId);

        if (!conversation) {
          return socket.emit('error', {
            message: 'Conversation not found'
          });
        }

        if (!conversation.participants.includes(socket.user.id)) {
          return socket.emit('error', {
            message: 'You are not a participant in this conversation'
          });
        }

        // Mark all messages as read by this user
        await Message.updateMany(
          {
            conversation: conversationId,
            'readBy.user': { $ne: socket.user.id }
          },
          {
            $push: {
              readBy: {
                user: socket.user.id,
                readAt: Date.now()
              }
            }
          }
        );

        // Reset unread count for this user
        const unreadCount = { ...conversation.unreadCount.toObject() };
        unreadCount[socket.user.id] = 0;
        conversation.unreadCount = unreadCount;
        await conversation.save();

        // Emit to the user that messages are read
        socket.emit('messages-marked-read', {
          conversationId,
          userId: socket.user.id
        });

        // Emit conversation update to the user
        const updatedConversation = await Conversation.findById(conversationId)
          .populate('participants', 'name avatar')
          .populate('lastMessage');

        socket.emit('conversation-updated', updatedConversation);
      } catch (err) {
        console.error('Error marking messages as read:', err);
        socket.emit('error', {
          message: 'Failed to mark messages as read'
        });
      }
    });

    // Typing indicator
    socket.on('typing', (data) => {
      const { conversationId } = data;

      if (!conversationId) {
        return;
      }

      // Emit to all users in the conversation except the sender
      socket.to(conversationId).emit('user-typing', {
        conversationId,
        user: {
          id: socket.user.id,
          name: socket.user.name
        }
      });
    });

    // Stop typing indicator
    socket.on('stop-typing', (data) => {
      const { conversationId } = data;

      if (!conversationId) {
        return;
      }

      // Emit to all users in the conversation except the sender
      socket.to(conversationId).emit('user-stop-typing', {
        conversationId,
        userId: socket.user.id
      });
    });

    // Disconnect
    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.user.id}`);
    });
  });
};