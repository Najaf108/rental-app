const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  getBookings,
  getBooking,
  createBooking,
  updateBookingStatus,
  getRenterBookings,
  getHostBookings,
  processPayment,
  addCheckInInstructions,
  addHostMessage
} = require('../controllers/booking.controller');

// Admin routes
router.route('/').get(protect, authorize('admin'), getBookings);

// Public routes - none

// Private routes
router.route('/').post(protect, createBooking);

router.route('/renter').get(protect, getRenterBookings);

router.route('/host').get(protect, authorize('host', 'admin'), getHostBookings);

router.route('/:id').get(protect, getBooking);

router.route('/:id/status').put(protect, updateBookingStatus);

router.route('/:id/payment').post(protect, processPayment);

router
  .route('/:id/check-in')
  .put(protect, authorize('host', 'admin'), addCheckInInstructions);

router
  .route('/:id/message')
  .put(protect, authorize('host', 'admin'), addHostMessage);

module.exports = router;