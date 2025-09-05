const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  getUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  getUserProfile,
  uploadAvatar,
  addToWishlist,
  removeFromWishlist,
  getWishlist,
  getNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification
} = require('../controllers/user.controller');

// Upload middleware
const multer = require('multer');
const path = require('path');

// Configure storage
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    cb(null, 'uploads/avatars');
  },
  filename: function(req, file, cb) {
    cb(
      null,
      `user-${req.user.id}-${Date.now()}${path.extname(file.originalname)}`
    );
  }
});

// Check file type
const fileFilter = (req, file, cb) => {
  const filetypes = /jpeg|jpg|png|webp/;
  const mimetype = filetypes.test(file.mimetype);
  const extname = filetypes.test(path.extname(file.originalname).toLowerCase());

  if (mimetype && extname) {
    return cb(null, true);
  } else {
    cb(new Error('Only image files are allowed!'), false);
  }
};

// Initialize upload
const upload = multer({
  storage,
  limits: { fileSize: 1000000 }, // 1MB
  fileFilter
});

// Admin routes
router
  .route('/')
  .get(protect, authorize('admin'), getUsers)
  .post(protect, authorize('admin'), createUser);

router
  .route('/:id')
  .get(protect, authorize('admin'), getUser)
  .put(protect, authorize('admin'), updateUser)
  .delete(protect, authorize('admin'), deleteUser);

// Public routes
router.get('/profile/:id', getUserProfile);

// Private routes
router.put(
  '/avatar',
  protect,
  upload.single('avatar'),
  uploadAvatar
);

// Wishlist routes
router
  .route('/wishlist')
  .get(protect, getWishlist);

router
  .route('/wishlist/:listingId')
  .put(protect, addToWishlist)
  .delete(protect, removeFromWishlist);

// Notification routes
router
  .route('/notifications')
  .get(protect, getNotifications)
  .put(protect, markAllNotificationsAsRead);

router
  .route('/notifications/:notificationId')
  .put(protect, markNotificationAsRead)
  .delete(protect, deleteNotification);

module.exports = router;