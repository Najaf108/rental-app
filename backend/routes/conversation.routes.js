const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
  getConversations,
  getConversation,
  createConversation,
  archiveConversation,
  getConversationByBooking,
  getConversationByListingAndUser
} = require('../controllers/conversation.controller');

// All routes are protected
router.use(protect);

// Conversation routes
router.get('/', getConversations);
router.get('/:id', getConversation);
router.post('/', createConversation);
router.put('/:id/archive', archiveConversation);
router.get('/booking/:bookingId', getConversationByBooking);
router.get('/listing/:listingId/user/:userId', getConversationByListingAndUser);

module.exports = router;