const mongoose = require('mongoose');

const ListingSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Please provide a title'],
    trim: true,
    maxlength: [100, 'Title cannot be more than 100 characters']
  },
  description: {
    type: String,
    required: [true, 'Please provide a description'],
    maxlength: [2000, 'Description cannot be more than 2000 characters']
  },
  spaceType: {
    type: String,
    required: [true, 'Please specify the space type'],
    enum: [
      'gaming-room',
      'podcast-studio',
      'recording-booth',
      'art-studio',
      'meeting-room',
      'event-space',
      'photography-studio',
      'dance-studio',
      'music-studio',
      'workshop-space',
      'other'
    ]
  },
  location: {
    address: {
      type: String,
      required: [true, 'Please provide an address']
    },
    city: {
      type: String,
      required: [true, 'Please provide a city']
    },
    state: {
      type: String,
      required: [true, 'Please provide a state']
    },
    zipCode: {
      type: String,
      required: [true, 'Please provide a zip code']
    },
    country: {
      type: String,
      required: [true, 'Please provide a country']
    },
    coordinates: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
        index: '2dsphere'
      }
    }
  },
  photos: [
    {
      url: {
        type: String,
        required: true
      },
      caption: String,
      isMain: {
        type: Boolean,
        default: false
      }
    }
  ],
  pricing: {
    basePrice: {
      type: Number,
      required: [true, 'Please provide a base price']
    },
    currency: {
      type: String,
      default: 'USD'
    },
    pricingType: {
      type: String,
      enum: ['hourly', 'daily'],
      required: [true, 'Please specify pricing type (hourly or daily)']
    },
    minimumHours: {
      type: Number,
      default: 1
    },
    cleaningFee: {
      type: Number,
      default: 0
    },
    securityDeposit: {
      type: Number,
      default: 0
    },
    discounts: {
      weekly: {
        type: Number,
        default: 0
      },
      monthly: {
        type: Number,
        default: 0
      }
    }
  },
  capacity: {
    type: Number,
    required: [true, 'Please specify the maximum capacity']
  },
  size: {
    value: {
      type: Number
    },
    unit: {
      type: String,
      enum: ['sqft', 'sqm'],
      default: 'sqft'
    }
  },
  amenities: [
    {
      type: String,
      enum: [
        'wifi',
        'air-conditioning',
        'heating',
        'parking',
        'kitchen',
        'bathroom',
        'sound-proofing',
        'lighting-equipment',
        'audio-equipment',
        'video-equipment',
        'gaming-consoles',
        'streaming-setup',
        'green-screen',
        'props',
        'furniture',
        'art-supplies',
        'musical-instruments',
        'projector',
        'whiteboard',
        'refreshments',
        'wheelchair-accessible',
        'other'
      ]
    }
  ],
  customAmenities: [
    {
      name: String,
      description: String
    }
  ],
  rules: {
    noSmoking: {
      type: Boolean,
      default: true
    },
    noPets: {
      type: Boolean,
      default: true
    },
    noParties: {
      type: Boolean,
      default: true
    },
    quietHours: {
      start: String,
      end: String
    },
    additionalRules: [String]
  },
  availability: {
    availableDays: {
      monday: { type: Boolean, default: true },
      tuesday: { type: Boolean, default: true },
      wednesday: { type: Boolean, default: true },
      thursday: { type: Boolean, default: true },
      friday: { type: Boolean, default: true },
      saturday: { type: Boolean, default: true },
      sunday: { type: Boolean, default: true }
    },
    availableHours: {
      start: { type: String, default: '09:00' },
      end: { type: String, default: '17:00' }
    },
    customAvailability: [
      {
        date: Date,
        available: Boolean,
        hours: {
          start: String,
          end: String
        }
      }
    ],
    advanceBookingPeriod: {
      type: Number,
      default: 90,
      description: 'Number of days in advance a booking can be made'
    },
    minNotice: {
      type: Number,
      default: 24,
      description: 'Minimum hours of notice required for booking'
    }
  },
  cancellationPolicy: {
    type: String,
    enum: ['flexible', 'moderate', 'strict'],
    default: 'moderate'
  },
  host: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['draft', 'published', 'archived', 'suspended'],
    default: 'draft'
  },
  averageRating: {
    type: Number,
    min: [1, 'Rating must be at least 1'],
    max: [5, 'Rating cannot be more than 5']
  },
  totalReviews: {
    type: Number,
    default: 0
  },
  totalBookings: {
    type: Number,
    default: 0
  },
  instantBooking: {
    type: Boolean,
    default: false
  },
  featured: {
    type: Boolean,
    default: false
  },
  views: {
    type: Number,
    default: 0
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
ListingSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Create index for location-based searches
ListingSchema.index({ 'location.coordinates': '2dsphere' });

// Create index for text search
ListingSchema.index(
  { 
    title: 'text', 
    description: 'text', 
    'location.city': 'text', 
    'location.state': 'text', 
    spaceType: 'text' 
  },
  {
    weights: {
      title: 10,
      spaceType: 5,
      'location.city': 3,
      description: 1
    }
  }
);

module.exports = mongoose.model('Listing', ListingSchema);