const mongoose = require('mongoose');

const BookingSchema = new mongoose.Schema({
  listing: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Listing',
    required: true
  },
  renter: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  host: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  startDate: {
    type: Date,
    required: [true, 'Please provide a start date']
  },
  endDate: {
    type: Date,
    required: [true, 'Please provide an end date']
  },
  duration: {
    type: Number,  // Duration in hours or days depending on pricing type
    required: true
  },
  totalPrice: {
    type: Number,
    required: true
  },
  priceBreakdown: {
    basePrice: {
      type: Number,
      required: true
    },
    cleaningFee: {
      type: Number,
      default: 0
    },
    securityDeposit: {
      type: Number,
      default: 0
    },
    serviceFee: {
      type: Number,
      default: 0
    },
    discount: {
      type: Number,
      default: 0
    },
    taxes: {
      type: Number,
      default: 0
    }
  },
  status: {
    type: String,
    enum: [
      'pending',     // Waiting for host approval
      'approved',    // Approved by host but not paid
      'confirmed',   // Paid and confirmed
      'completed',   // Booking period has ended
      'cancelled',   // Cancelled by either party
      'declined',    // Declined by host
      'refunded'     // Refunded to renter
    ],
    default: 'pending'
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'partially_refunded', 'fully_refunded', 'failed'],
    default: 'pending'
  },
  paymentDetails: {
    paymentMethod: String,
    paymentId: String,
    chargeId: String,
    refundId: String,
    paymentDate: Date
  },
  cancellation: {
    cancelledBy: {
      type: String,
      enum: ['host', 'renter', 'admin', null],
      default: null
    },
    cancelledAt: Date,
    reason: String,
    refundAmount: Number
  },
  specialRequests: String,
  guestCount: {
    type: Number,
    default: 1
  },
  hostMessage: String,
  checkInInstructions: String,
  isReviewed: {
    byRenter: {
      type: Boolean,
      default: false
    },
    byHost: {
      type: Boolean,
      default: false
    }
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Update the updatedAt field on save
BookingSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Create indexes for common queries
BookingSchema.index({ listing: 1, startDate: 1, endDate: 1 });
BookingSchema.index({ renter: 1, status: 1 });
BookingSchema.index({ host: 1, status: 1 });

module.exports = mongoose.model('Booking', BookingSchema);