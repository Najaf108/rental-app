const Review = require('../models/Review');
const Booking = require('../models/Booking');
const Listing = require('../models/Listing');
const User = require('../models/User');

// @desc    Get all reviews
// @route   GET /api/reviews
// @access  Private/Admin
exports.getReviews = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {};

    // Filter by listing
    if (req.query.listing) {
      queryObj.listing = req.query.listing;
    }

    // Filter by reviewer
    if (req.query.reviewer) {
      queryObj.reviewer = req.query.reviewer;
    }

    // Filter by review type
    if (req.query.reviewType) {
      queryObj.reviewType = req.query.reviewType;
    }

    // Filter by rating
    if (req.query.minRating) {
      queryObj.rating = { $gte: Number(req.query.minRating) };
    }

    // Filter by public status
    if (req.query.isPublic === 'true') {
      queryObj.isPublic = true;
    } else if (req.query.isPublic === 'false') {
      queryObj.isPublic = false;
    }

    // Count total results
    const total = await Review.countDocuments(queryObj);

    // Execute query
    const reviews = await Review.find(queryObj)
      .populate({
        path: 'reviewer',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate'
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
      count: reviews.length,
      pagination,
      total,
      data: reviews
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get single review
// @route   GET /api/reviews/:id
// @access  Public
exports.getReview = async (req, res) => {
  try {
    const review = await Review.findById(req.params.id)
      .populate({
        path: 'reviewer',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos host'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate'
      });

    if (!review) {
      return res.status(404).json({
        success: false,
        message: 'Review not found'
      });
    }

    // If review is not public, only allow admin, reviewer, or listing host to view
    if (!review.isPublic) {
      // Check if user is logged in
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to view this review'
        });
      }

      // Check if user is admin, reviewer, or listing host
      const isAdmin = req.user.role === 'admin';
      const isReviewer = review.reviewer._id.toString() === req.user.id;
      const isHost = review.listing.host.toString() === req.user.id;

      if (!isAdmin && !isReviewer && !isHost) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to view this review'
        });
      }
    }

    res.status(200).json({
      success: true,
      data: review
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Create new review
// @route   POST /api/reviews
// @access  Private
exports.createReview = async (req, res) => {
  try {
    const { booking: bookingId, rating, comment, categoryRatings, reviewType } = req.body;

    // Check if booking exists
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

    // Check if user is authorized to create review
    if (reviewType === 'renter-to-listing') {
      // Only renter can review listing
      if (booking.renter._id.toString() !== req.user.id) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to review this listing'
        });
      }
    } else if (reviewType === 'host-to-renter') {
      // Only host can review renter
      if (booking.host._id.toString() !== req.user.id) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to review this renter'
        });
      }
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid review type'
      });
    }

    // Check if booking is completed
    if (booking.status !== 'completed') {
      return res.status(400).json({
        success: false,
        message: 'Cannot review a booking that is not completed'
      });
    }

    // Check if user has already reviewed this booking
    const existingReview = await Review.findOne({
      booking: bookingId,
      reviewType
    });

    if (existingReview) {
      return res.status(400).json({
        success: false,
        message: 'You have already reviewed this booking'
      });
    }

    // Create review
    const reviewData = {
      booking: bookingId,
      listing: booking.listing._id,
      reviewer: req.user.id,
      reviewType,
      rating,
      comment,
      categoryRatings,
      isPublic: true
    };

    const review = await Review.create(reviewData);

    // Update booking review status
    if (reviewType === 'renter-to-listing') {
      booking.isReviewed.byRenter = true;
    } else if (reviewType === 'host-to-renter') {
      booking.isReviewed.byHost = true;
    }
    await booking.save();

    // Add notification for host or renter
    let notificationRecipient;
    let notificationTitle;
    let notificationMessage;

    if (reviewType === 'renter-to-listing') {
      notificationRecipient = await User.findById(booking.host._id);
      notificationTitle = 'New Review';
      notificationMessage = `${booking.renter.name} has left a review for your listing ${booking.listing.title}`;
    } else if (reviewType === 'host-to-renter') {
      notificationRecipient = await User.findById(booking.renter._id);
      notificationTitle = 'New Review';
      notificationMessage = `${booking.host.name} has left a review for you`;
    }

    if (notificationRecipient) {
      notificationRecipient.notifications.push({
        title: notificationTitle,
        message: notificationMessage,
        type: 'review',
        referenceId: review._id
      });
      await notificationRecipient.save();
    }

    res.status(201).json({
      success: true,
      data: review
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Update review
// @route   PUT /api/reviews/:id
// @access  Private
exports.updateReview = async (req, res) => {
  try {
    let review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({
        success: false,
        message: 'Review not found'
      });
    }

    // Check if user is the reviewer
    if (review.reviewer.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to update this review'
      });
    }

    // Update review
    review = await Review.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });

    res.status(200).json({
      success: true,
      data: review
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Delete review
// @route   DELETE /api/reviews/:id
// @access  Private
exports.deleteReview = async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({
        success: false,
        message: 'Review not found'
      });
    }

    // Check if user is the reviewer or admin
    if (review.reviewer.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to delete this review'
      });
    }

    await review.remove();

    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Add response to review
// @route   PUT /api/reviews/:id/response
// @access  Private
exports.addResponse = async (req, res) => {
  try {
    const { response } = req.body;

    if (!response) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a response'
      });
    }

    const review = await Review.findById(req.params.id).populate({
      path: 'listing',
      select: 'host'
    });

    if (!review) {
      return res.status(404).json({
        success: false,
        message: 'Review not found'
      });
    }

    // Check if user is the listing host
    if (review.listing.host.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to respond to this review'
      });
    }

    // Add response
    review.response = {
      content: response,
      createdAt: Date.now()
    };

    await review.save();

    // Add notification for reviewer
    const reviewer = await User.findById(review.reviewer);
    reviewer.notifications.push({
      title: 'Response to Your Review',
      message: 'The host has responded to your review',
      type: 'review',
      referenceId: review._id
    });
    await reviewer.save();

    res.status(200).json({
      success: true,
      data: review
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Report review
// @route   PUT /api/reviews/:id/report
// @access  Private
exports.reportReview = async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a reason for reporting'
      });
    }

    const review = await Review.findById(req.params.id).populate({
      path: 'listing',
      select: 'host'
    });

    if (!review) {
      return res.status(404).json({
        success: false,
        message: 'Review not found'
      });
    }

    // Check if user is the listing host
    if (review.listing.host.toString() !== req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to report this review'
      });
    }

    // Mark review as reported
    review.isReported = true;
    review.reportReason = reason;
    await review.save();

    res.status(200).json({
      success: true,
      data: review
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get listing reviews
// @route   GET /api/reviews/listing/:id
// @access  Public
exports.getListingReviews = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {
      listing: req.params.id,
      reviewType: 'renter-to-listing',
      isPublic: true
    };

    // Count total results
    const total = await Review.countDocuments(queryObj);

    // Execute query
    const reviews = await Review.find(queryObj)
      .populate({
        path: 'reviewer',
        select: 'name avatar'
      })
      .sort('-createdAt')
      .skip(startIndex)
      .limit(limit);

    // Get listing details
    const listing = await Listing.findById(req.params.id).select(
      'title averageRating totalReviews'
    );

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: 'Listing not found'
      });
    }

    // Calculate category ratings averages
    const categoryAverages = {};
    const categories = [
      'cleanliness',
      'accuracy',
      'communication',
      'location',
      'checkIn',
      'value'
    ];

    // Initialize category averages
    categories.forEach(category => {
      categoryAverages[category] = 0;
    });

    // Calculate sum of each category
    reviews.forEach(review => {
      categories.forEach(category => {
        if (review.categoryRatings && review.categoryRatings[category]) {
          categoryAverages[category] += review.categoryRatings[category];
        }
      });
    });

    // Calculate average of each category
    if (reviews.length > 0) {
      categories.forEach(category => {
        categoryAverages[category] = parseFloat(
          (categoryAverages[category] / reviews.length).toFixed(1)
        );
      });
    }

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
      count: reviews.length,
      pagination,
      total,
      data: {
        reviews,
        listing: {
          _id: listing._id,
          title: listing.title,
          averageRating: listing.averageRating,
          totalReviews: listing.totalReviews,
          categoryAverages
        }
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

// @desc    Get user reviews (as reviewer)
// @route   GET /api/reviews/user
// @access  Private
exports.getUserReviews = async (req, res) => {
  try {
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {
      reviewer: req.user.id
    };

    // Count total results
    const total = await Review.countDocuments(queryObj);

    // Execute query
    const reviews = await Review.find(queryObj)
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate'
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
      count: reviews.length,
      pagination,
      total,
      data: reviews
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

// @desc    Get user reviews (as host)
// @route   GET /api/reviews/host
// @access  Private
exports.getHostReviews = async (req, res) => {
  try {
    // Get user's listings
    const listings = await Listing.find({ host: req.user.id }).select('_id');
    const listingIds = listings.map(listing => listing._id);

    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;

    // Build query
    const queryObj = {
      listing: { $in: listingIds },
      reviewType: 'renter-to-listing'
    };

    // Count total results
    const total = await Review.countDocuments(queryObj);

    // Execute query
    const reviews = await Review.find(queryObj)
      .populate({
        path: 'reviewer',
        select: 'name avatar'
      })
      .populate({
        path: 'listing',
        select: 'title photos'
      })
      .populate({
        path: 'booking',
        select: 'startDate endDate'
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
      count: reviews.length,
      pagination,
      total,
      data: reviews
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};