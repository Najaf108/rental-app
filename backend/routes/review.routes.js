const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  getReviews,
  getReview,
  createReview,
  updateReview,
  deleteReview,
  addResponse,
  reportReview,
  getListingReviews,
  getUserReviews,
  getHostReviews
} = require('../controllers/review.controller');

// Public routes
router.get('/listing/:id', getListingReviews);
router.get('/:id', getReview);

// Protected routes
router.use(protect);
router.get('/', authorize('admin'), getReviews);
router.post('/', createReview);
router.put('/:id', updateReview);
router.delete('/:id', deleteReview);
router.put('/:id/response', addResponse);
router.put('/:id/report', reportReview);
router.get('/user/me', getUserReviews);
router.get('/host/me', getHostReviews);

module.exports = router;