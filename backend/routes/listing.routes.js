const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  getListings,
  getListing,
  createListing,
  updateListing,
  deleteListing,
  uploadListingPhotos,
  getHostListings,
  checkAvailability,
  getFeaturedListings
} = require('../controllers/listing.controller');

// Upload middleware
const multer = require('multer');
const path = require('path');

// Configure storage
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    cb(null, 'uploads/listings');
  },
  filename: function(req, file, cb) {
    cb(
      null,
      `listing-${req.params.id}-${Date.now()}${path.extname(file.originalname)}`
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
  limits: { fileSize: 5000000 }, // 5MB
  fileFilter
});

// Public routes
router.route('/').get(getListings);
router.route('/featured').get(getFeaturedListings);
router.route('/:id').get(getListing);
router.route('/:id/availability').get(checkAvailability);

// Protected routes
router.route('/').post(protect, authorize('host', 'admin'), createListing);
router.route('/host').get(protect, authorize('host', 'admin'), getHostListings);

router
  .route('/:id')
  .put(protect, authorize('host', 'admin'), updateListing)
  .delete(protect, authorize('host', 'admin'), deleteListing);

router.route('/:id/photos').put(
  protect,
  authorize('host', 'admin'),
  upload.array('photos', 10),
  uploadListingPhotos
);

module.exports = router;