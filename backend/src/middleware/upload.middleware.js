import multer from "multer";

export const MAX_PROFILE_IMAGE_SIZE = 5 * 1024 * 1024;

// Allowed profile image MIME types
const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];

// Store incoming image temporarily in memory
const storage = multer.memoryStorage();

// Configure profile image upload
const upload = multer({
  storage,

  limits: {
    fileSize: MAX_PROFILE_IMAGE_SIZE + 1,

    files: 1,

    fields: 0,

    parts: 2,

    fieldNameSize: 50,
  },

  // Perform preliminary image format validation
  fileFilter: (req, file, callback) => {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      const error = new Error("Unsupported image format");

      error.code = "INVALID_IMAGE_FORMAT";

      return callback(error);
    }

    callback(null, true);
  },
}).single("profileImage");

// Handle profile image upload
export const uploadProfileImage = (req, res, next) => {
  res.set("Cache-Control", "no-store");

  if (!req.is("multipart/form-data")) {
    return res.status(415).json({
      success: false,
      message: "Multipart image upload is required",
    });
  }

  upload(req, res, (error) => {
    // Reject oversized images
    if (
      error?.code === "LIMIT_FILE_SIZE" ||
      req.file?.size > MAX_PROFILE_IMAGE_SIZE
    ) {
      return res.status(413).json({
        success: false,
        message: "Profile image must not exceed 5 MB",
      });
    }

    // Reject unsupported image formats
    if (error?.code === "INVALID_IMAGE_FORMAT") {
      return res.status(415).json({
        success: false,
        message: "Only JPG, PNG and WebP images are allowed",
      });
    }

    // Handle invalid multipart requests
    if (error) {
      return res.status(400).json({
        success: false,
        message: "Invalid image upload request",
      });
    }

    // Ensure an image was uploaded
    if (!req.file?.buffer?.length) {
      return res.status(400).json({
        success: false,
        message: "Please select a profile image",
      });
    }

    next();
  });
};
