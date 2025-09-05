const Booking = require('../models/Booking');
const Listing = require('../models/Listing');
const User = require('../models/User');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// @desc    Get all bookings
// @route   GET /api/bookings
// @access  Private/Admin
exports.getBookings = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {};

    // Filter by status
    if (req.query.status) {
      queryObj.status = req.query.status;
    }

    // Filter by date range
    if (req.query.startDate && req.query.endDate) {
      queryObj.startDate = { $gte: new Date(req.query.startDate) };
      queryObj.endDate = { $lte: new Date(req.query.endDate) };
    }

    // Count total results
    const total = await Booking.countDocuments(queryObj);

    // Execute query
    const bookings = await Booking.find(queryObj)
      .populate({
        path: 'listing',
        select: 'title photos location'
      })
      .populate({
        path: 'renter',
        select: 'name avatar email'
      })
      .populate({
        path: 'host',
        select: 'name avatar email'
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
      count: bookings.length,
      pagination,
      total,
      data: bookings
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get single booking
// @route   GET /api/bookings/:id
// @access  Private
exports.getBooking = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id)
      .populate({
        path: 'listing',
        select: 'title description photos location host spaceType amenities rules'
      })
      .populate({
        path: 'renter',
        select: 'name avatar email phone'
      })
      .populate({
        path: 'host',
        select: 'name avatar email phone'
      });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Make sure user is booking owner, host, or admin
    if (
      booking.renter._id.toString() !== req.user.id &&
      booking.host._id.toString() !== req.user.id &&
      req.user.role !== 'admin'
    ) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to view this booking'
      });
    }

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Create new booking
// @route   POST /api/bookings
// @access  Private
exports.createBooking = async (req, res) => {
  try {
    // Get listing
    const listing = await Listing.findById(req.body.listing).populate('host');

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: 'Listing not found'
      });
    }

    // Check if listing is published
    if (listing.status !== 'published') {
      return res.status(400).json({
        success: false,
        message: 'Listing is not available for booking'
      });
    }

    // Check if user is trying to book their own listing
    if (listing.host._id.toString() === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'You cannot book your own listing'
      });
    }

    // Convert dates to Date objects
    const startDate = new Date(req.body.startDate);
    const endDate = new Date(req.body.endDate);

    // Check if dates are valid
    if (startDate >= endDate) {
      return res.status(400).json({
        success: false,
        message: 'Start date must be before end date'
      });
    }

    // Check if dates are in the past
    if (startDate < new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Start date cannot be in the past'
      });
    }

    // Check if listing is available for the requested dates
    const existingBookings = await Booking.find({
      listing: listing._id,
      $or: [
        {
          startDate: { $lte: endDate },
          endDate: { $gte: startDate }
        }
      ],
      status: { $in: ['confirmed', 'pending'] }
    });

    if (existingBookings.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Listing is not available for the requested dates'
      });
    }

    // Calculate total price
    const days = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
    const basePrice = listing.pricing.basePrice * days;
    const cleaningFee = listing.pricing.cleaningFee || 0;
    const serviceFee = Math.round(basePrice * 0.1); // 10% service fee
    const totalPrice = basePrice + cleaningFee + serviceFee;

    // Create booking
    const bookingData = {
      listing: listing._id,
      renter: req.user.id,
      host: listing.host._id,
      startDate,
      endDate,
      totalPrice,
      priceBreakdown: {
        basePrice,
        cleaningFee,
        serviceFee,
        total: totalPrice
      },
      status: listing.instantBooking ? 'confirmed' : 'pending',
      paymentStatus: 'pending',
      guestCount: req.body.guestCount || 1,
      specialRequests: req.body.specialRequests
    };

    const booking = await Booking.create(bookingData);

    // Add notification for host
    const host = await User.findById(listing.host._id);
    host.notifications.push({
      title: 'New Booking Request',
      message: `${req.user.name} has requested to book ${listing.title}`,
      type: 'booking',
      referenceId: booking._id
    });
    await host.save();

    res.status(201).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Update booking status
// @route   PUT /api/bookings/:id/status
// @access  Private
exports.updateBookingStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a status'
      });
    }

    const booking = await Booking.findById(req.params.id)
      .populate('listing')
      .populate('renter', 'name email')
      .populate('host', 'name email');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is authorized to update booking status
    if (status === 'cancelled') {
      // Renter can cancel their own booking
      if (booking.renter._id.toString() !== req.user.id) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to cancel this booking'
        });
      }
    } else {
      // Only host or admin can update other statuses
      if (
        booking.host._id.toString() !== req.user.id &&
        req.user.role !== 'admin'
      ) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to update this booking'
        });
      }
    }

    // Update booking status
    booking.status = status;
    await booking.save();

    // Add notification for renter or host
    let notificationRecipient;
    let notificationTitle;
    let notificationMessage;

    if (status === 'confirmed') {
      notificationRecipient = await User.findById(booking.renter._id);
      notificationTitle = 'Booking Confirmed';
      notificationMessage = `Your booking for ${booking.listing.title} has been confirmed`;
    } else if (status === 'declined') {
      notificationRecipient = await User.findById(booking.renter._id);
      notificationTitle = 'Booking Declined';
      notificationMessage = `Your booking for ${booking.listing.title} has been declined`;
    } else if (status === 'cancelled') {
      notificationRecipient = await User.findById(booking.host._id);
      notificationTitle = 'Booking Cancelled';
      notificationMessage = `The booking for ${booking.listing.title} has been cancelled by the renter`;
    }

    if (notificationRecipient) {
      notificationRecipient.notifications.push({
        title: notificationTitle,
        message: notificationMessage,
        type: 'booking',
        referenceId: booking._id
      });
      await notificationRecipient.save();
    }

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get user's bookings (as renter)
// @route   GET /api/bookings/renter
// @access  Private
exports.getRenterBookings = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = { renter: req.user.id };

    // Filter by status
    if (req.query.status) {
      queryObj.status = req.query.status;
    }

    // Count total results
    const total = await Booking.countDocuments(queryObj);

    // Execute query
    const bookings = await Booking.find(queryObj)
      .populate({
        path: 'listing',
        select: 'title photos location spaceType'
      })
      .populate({
        path: 'host',
        select: 'name avatar'
      })
      .sort('-startDate')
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
      count: bookings.length,
      pagination,
      total,
      data: bookings
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get user's bookings (as host)
// @route   GET /api/bookings/host
// @access  Private
exports.getHostBookings = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = { host: req.user.id };

    // Filter by status
    if (req.query.status) {
      queryObj.status = req.query.status;
    }

    // Count total results
    const total = await Booking.countDocuments(queryObj);

    // Execute query
    const bookings = await Booking.find(queryObj)
      .populate({
        path: 'listing',
        select: 'title photos location spaceType'
      })
      .populate({
        path: 'renter',
        select: 'name avatar'
      })
      .sort('-startDate')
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
      count: bookings.length,
      pagination,
      total,
      data: bookings
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Process payment for booking
// @route   POST /api/bookings/:id/payment
// @access  Private
exports.processPayment = async (req, res) => {
  try {
    const { paymentMethodId } = req.body;

    if (!paymentMethodId) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a payment method ID'
      });
    }

    const booking = await Booking.findById(req.params.id)
      .populate('listing')
      .populate('renter', 'name email stripeCustomerId')
      .populate('host', 'name email stripeAccountId');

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
        message: 'Not authorized to make payment for this booking'
      });
    }

    // Check if booking is already paid
    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({
        success: false,
        message: 'Booking is already paid'
      });
    }

    // Create or get Stripe customer
    let customerId = booking.renter.stripeCustomerId;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: booking.renter.email,
        name: booking.renter.name,
        payment_method: paymentMethodId,
        invoice_settings: {
          default_payment_method: paymentMethodId
        }
      });

      customerId = customer.id;

      // Update user with Stripe customer ID
      await User.findByIdAndUpdate(booking.renter._id, {
        stripeCustomerId: customerId
      });
    }

    // Calculate application fee (platform fee)
    const applicationFee = Math.round(booking.totalPrice * 0.1); // 10% platform fee

    // Create payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: booking.totalPrice * 100, // Convert to cents
      currency: 'usd',
      customer: customerId,
      payment_method: paymentMethodId,
      confirm: true,
      description: `Booking for ${booking.listing.title}`,
      metadata: {
        bookingId: booking._id.toString(),
        listingId: booking.listing._id.toString()
      },
      application_fee_amount: applicationFee * 100, // Convert to cents
      transfer_data: {
        destination: booking.host.stripeAccountId
      }
    });

    // Update booking payment status
    booking.paymentStatus = 'paid';
    booking.paymentDetails = {
      paymentIntentId: paymentIntent.id,
      paymentMethodId,
      amount: booking.totalPrice,
      currency: 'usd',
      fee: applicationFee,
      paidAt: Date.now()
    };

    // If booking was pending, confirm it
    if (booking.status === 'pending') {
      booking.status = 'confirmed';
    }

    await booking.save();

    // Add notification for host
    const host = await User.findById(booking.host._id);
    host.notifications.push({
      title: 'Payment Received',
      message: `Payment received for booking of ${booking.listing.title}`,
      type: 'payment',
      referenceId: booking._id
    });
    await host.save();

    res.status(200).json({
      success: true,
      data: {
        booking,
        paymentIntent: {
          id: paymentIntent.id,
          status: paymentIntent.status
        }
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

// @desc    Add check-in instructions
// @route   PUT /api/bookings/:id/check-in
// @access  Private
exports.addCheckInInstructions = async (req, res) => {
  try {
    const { instructions } = req.body;

    if (!instructions) {
      return res.status(400).json({
        success: false,
        message: 'Please provide check-in instructions'
      });
    }

    const booking = await Booking.findById(req.params.id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is the host
    if (booking.host.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to add check-in instructions for this booking'
      });
    }

    // Add check-in instructions
    booking.checkInInstructions = instructions;
    await booking.save();

    // Add notification for renter
    const renter = await User.findById(booking.renter);
    renter.notifications.push({
      title: 'Check-in Instructions Added',
      message: 'The host has added check-in instructions for your booking',
      type: 'booking',
      referenceId: booking._id
    });
    await renter.save();

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Add host message
// @route   PUT /api/bookings/:id/message
// @access  Private
exports.addHostMessage = async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a message'
      });
    }

    const booking = await Booking.findById(req.params.id);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    // Check if user is the host
    if (booking.host.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to add a message for this booking'
      });
    }

    // Add host message
    booking.hostMessage = message;
    await booking.save();

    // Add notification for renter
    const renter = await User.findById(booking.renter);
    renter.notifications.push({
      title: 'Message from Host',
      message: 'You have received a message from the host regarding your booking',
      type: 'booking',
      referenceId: booking._id
    });
    await renter.save();

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};