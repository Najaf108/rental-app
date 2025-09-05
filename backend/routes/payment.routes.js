const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
  processStripePayment,
  createStripeAccountLink,
  getStripeAccountStatus,
  processRefund,
  getPaymentByBooking,
  getUserPayments,
  getPaymentStats
} = require('../controllers/payment.controller');

// All routes are protected
router.use(protect);

// Payment routes
router.post('/stripe', processStripePayment);
router.post('/stripe/account-link', createStripeAccountLink);
router.get('/stripe/account-status', getStripeAccountStatus);
router.post('/refund', processRefund);
router.get('/booking/:bookingId', getPaymentByBooking);
router.get('/user', getUserPayments);
router.get('/stats', getPaymentStats);

module.exports = router;