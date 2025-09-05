const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
  getMessages,
  sendMessage,
  deleteMessage,
  markAsRead,
  getUnreadCount
} = require('../controllers/message.controller');

// All routes are protected
router.use(protect);

// Message routes
router.get('/:conversationId', getMessages);
router.post('/', sendMessage);
router.delete('/:id', deleteMessage);
router.put('/read/:conversationId', markAsRead);
router.get('/unread/count', getUnreadCount);

module.exports = router;