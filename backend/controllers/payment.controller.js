const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const User = require('../models/User');
const Listing = require('../models/Listing');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// @desc    Process payment with Stripe
// @route   POST /api/payments/stripe
// @access  Private
exports.processStripePayment = async (req, res) => {
  try {
    const { bookingId, paymentMethodId } = req.body;

    // Find booking
    const booking = await Booking.findById(bookingId)
      .populate('listing')
      .populate('renter')
      .populate('host');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is the renter
    if (booking.renter._id.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to process payment for this booking'
      });
    }

    // Check if booking is pending payment
    if (booking.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: 'Booking is not pending payment'
      });
    }

    // Calculate application fee (platform commission)
    const applicationFeePercentage = 0.10; // 10% platform fee
    const applicationFeeAmount = Math.round(booking.totalPrice * applicationFeePercentage * 100);

    // Create or get Stripe customer
    let customer;
    const user = await User.findById(req.user.id);

    if (user.stripeCustomerId) {
      customer = await stripe.customers.retrieve(user.stripeCustomerId);
    } else {
      customer = await stripe.customers.create({
        email: user.email,
        name: user.name
      });

      // Save Stripe customer ID to user
      user.stripeCustomerId = customer.id;
      await user.save();
    }

    // Create or get Stripe account for host
    let hostStripeAccountId = booking.host.stripeAccountId;

    if (!hostStripeAccountId) {
      return res.status(400).json({
        success: false,
        message: 'Host has not set up payment account'
      });
    }

    // Create payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(booking.totalPrice * 100), // Convert to cents
      currency: 'usd',
      customer: customer.id,
      payment_method: paymentMethodId,
      confirm: true,
      application_fee_amount: applicationFeeAmount,
      transfer_data: {
        destination: hostStripeAccountId
      },
      metadata: {
        bookingId: booking._id.toString(),
        listingId: booking.listing._id.toString(),
        renterId: booking.renter._id.toString(),
        hostId: booking.host._id.toString()
      }
    });

    // Create payment record
    const payment = await Payment.create({
      booking: booking._id,
      payer: booking.renter._id,
      recipient: booking.host._id,
      amount: booking.totalPrice,
      currency: 'usd',
      paymentMethod: 'stripe',
      paymentType: 'booking',
      status: paymentIntent.status === 'succeeded' ? 'completed' : 'processing',
      stripePaymentIntentId: paymentIntent.id,
      stripeCustomerId: customer.id,
      stripeAccountId: hostStripeAccountId,
      applicationFee: applicationFeeAmount / 100, // Convert back to dollars
      tax: booking.taxAmount
    });

    // Update booking status
    if (paymentIntent.status === 'succeeded') {
      booking.status = 'confirmed';
      booking.paymentStatus = 'paid';
      booking.paymentDate = Date.now();
      await booking.save();

      // Add notification for host
      const host = await User.findById(booking.host._id);
      host.notifications.push({
        title: 'New Booking',
        message: `${booking.renter.name} has booked your listing ${booking.listing.title}`,
        type: 'booking',
        referenceId: booking._id
      });
      await host.save();
    }

    res.status(200).json({
      success: true,
      data: {
        payment,
        paymentIntent
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Payment processing failed',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Create Stripe Connect account link
// @route   POST /api/payments/stripe/account-link
// @access  Private
exports.createStripeAccountLink = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    // Create or retrieve Stripe account
    let account;

    if (user.stripeAccountId) {
      account = await stripe.accounts.retrieve(user.stripeAccountId);
    } else {
      account = await stripe.accounts.create({
        type: 'express',
        country: 'US',
        email: user.email,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true }
        },
        business_type: 'individual',
        business_profile: {
          url: process.env.CLIENT_URL || 'http://localhost:3000'
        }
      });

      // Save Stripe account ID to user
      user.stripeAccountId = account.id;
      await user.save();
    }

    // Create account link for onboarding
    const accountLink = await stripe.accountLinks.create({
      account: account.id,
      refresh_url: `${process.env.CLIENT_URL}/settings/payments?refresh=true`,
      return_url: `${process.env.CLIENT_URL}/settings/payments?success=true`,
      type: 'account_onboarding'
    });

    res.status(200).json({
      success: true,
      data: {
        url: accountLink.url
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to create Stripe account link',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get Stripe account status
// @route   GET /api/payments/stripe/account-status
// @access  Private
exports.getStripeAccountStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user.stripeAccountId) {
      return res.status(200).json({
        success: true,
        data: {
          status: 'not_created',
          details: null
        }
      });
    }

    const account = await stripe.accounts.retrieve(user.stripeAccountId);

    res.status(200).json({
      success: true,
      data: {
        status: account.charges_enabled ? 'complete' : 'incomplete',
        details: {
          chargesEnabled: account.charges_enabled,
          payoutsEnabled: account.payouts_enabled,
          requirementsDisabled: account.requirements.disabled,
          requirementsPastDue: account.requirements.past_due,
          requirementsCurrentlyDue: account.requirements.currently_due
        }
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to get Stripe account status',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Process refund
// @route   POST /api/payments/refund
// @access  Private
exports.processRefund = async (req, res) => {
  try {
    const { bookingId, amount, reason } = req.body;

    // Find booking
    const booking = await Booking.findById(bookingId)
      .populate('listing')
      .populate('renter')
      .populate('host');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is the host or admin
    if (booking.host._id.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to process refund for this booking'
      });
    }

    // Find payment
    const payment = await Payment.findOne({
      booking: bookingId,
      status: 'completed'
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'Payment not found or not completed'
      });
    }

    // Check if refund amount is valid
    const refundAmount = amount || payment.amount;
    if (refundAmount <= 0 || refundAmount > payment.amount) {
      return res.status(400).json({
        success: false,
        message: 'Invalid refund amount'
      });
    }

    // Process refund with Stripe
    const refund = await stripe.refunds.create({
      payment_intent: payment.stripePaymentIntentId,
      amount: Math.round(refundAmount * 100), // Convert to cents
      reason: 'requested_by_customer',
      metadata: {
        bookingId: booking._id.toString(),
        reason: reason || 'Host initiated refund'
      }
    });

    // Update payment record
    payment.refundAmount = refundAmount;
    payment.refundReason = reason || 'Host initiated refund';
    payment.refundDate = Date.now();
    payment.refundStatus = 'completed';
    payment.stripeRefundId = refund.id;
    await payment.save();

    // Update booking status
    booking.status = 'cancelled';
    booking.cancellationReason = reason || 'Host initiated cancellation with refund';
    booking.cancellationDate = Date.now();
    await booking.save();

    // Add notification for renter
    const renter = await User.findById(booking.renter._id);
    renter.notifications.push({
      title: 'Booking Refunded',
      message: `Your booking for ${booking.listing.title} has been refunded`,
      type: 'booking',
      referenceId: booking._id
    });
    await renter.save();

    res.status(200).json({
      success: true,
      data: {
        refund,
        payment
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Refund processing failed',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get payment by booking ID
// @route   GET /api/payments/booking/:bookingId
// @access  Private
exports.getPaymentByBooking = async (req, res) => {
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

    // Check if user is the renter, host, or admin
    if (
      booking.renter.toString() !== req.user.id &&
      booking.host.toString() !== req.user.id &&
      req.user.role !== 'admin'
    ) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to view payment for this booking'
      });
    }

    // Find payment
    const payment = await Payment.findOne({ booking: bookingId });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'Payment not found'
      });
    }

    res.status(200).json({
      success: true,
      data: payment
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get user payments
// @route   GET /api/payments/user
// @access  Private
exports.getUserPayments = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {};

    // Filter by user role (payer or recipient)
    if (req.query.role === 'payer') {
      queryObj.payer = req.user.id;
    } else if (req.query.role === 'recipient') {
      queryObj.recipient = req.user.id;
    } else {
      // Default: show both payments made and received
      queryObj.$or = [{ payer: req.user.id }, { recipient: req.user.id }];
    }

    // Filter by status
    if (req.query.status) {
      queryObj.status = req.query.status;
    }

    // Filter by date range
    if (req.query.startDate && req.query.endDate) {
      queryObj.createdAt = {
        $gte: new Date(req.query.startDate),
        $lte: new Date(req.query.endDate)
      };
    }

    // Count total results
    const total = await Payment.countDocuments(queryObj);

    // Execute query
    const payments = await Payment.find(queryObj)
      .populate({
        path: 'booking',
        select: 'startDate endDate status',
        populate: {
          path: 'listing',
          select: 'title photos'
        }
      })
      .populate({
        path: 'payer',
        select: 'name avatar'
      })
      .populate({
        path: 'recipient',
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

    res.status(200).json({
      success: true,
      count: payments.length,
      pagination,
      total,
      data: payments
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get payment statistics
// @route   GET /api/payments/stats
// @access  Private
exports.getPaymentStats = async (req, res) => {
  try {
    // Check if user is host
    const listings = await Listing.find({ host: req.user.id });
    
    if (listings.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Only hosts can view payment statistics'
      });
    }

    // Get date range
    const { startDate, endDate } = req.query;
    const dateFilter = {};
    
    if (startDate && endDate) {
      dateFilter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    // Get total earnings
    const totalEarnings = await Payment.aggregate([
      {
        $match: {
          recipient: mongoose.Types.ObjectId(req.user.id),
          status: 'completed',
          ...dateFilter
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          fees: { $sum: '$applicationFee' }
        }
      }
    ]);

    // Get earnings by month
    const earningsByMonth = await Payment.aggregate([
      {
        $match: {
          recipient: mongoose.Types.ObjectId(req.user.id),
          status: 'completed',
          ...dateFilter
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { '_id.year': 1, '_id.month': 1 }
      }
    ]);

    // Get earnings by listing
    const earningsByListing = await Payment.aggregate([
      {
        $match: {
          recipient: mongoose.Types.ObjectId(req.user.id),
          status: 'completed',
          ...dateFilter
        }
      },
      {
        $lookup: {
          from: 'bookings',
          localField: 'booking',
          foreignField: '_id',
          as: 'bookingData'
        }
      },
      {
        $unwind: '$bookingData'
      },
      {
        $lookup: {
          from: 'listings',
          localField: 'bookingData.listing',
          foreignField: '_id',
          as: 'listingData'
        }
      },
      {
        $unwind: '$listingData'
      },
      {
        $group: {
          _id: '$bookingData.listing',
          listingTitle: { $first: '$listingData.title' },
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { total: -1 }
      }
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalEarnings: totalEarnings.length > 0 ? {
          amount: totalEarnings[0].total,
          fees: totalEarnings[0].fees,
          net: totalEarnings[0].total - totalEarnings[0].fees
        } : {
          amount: 0,
          fees: 0,
          net: 0
        },
        earningsByMonth,
        earningsByListing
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