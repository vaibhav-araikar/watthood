import express from "express";
import multer from "multer";
import { z } from "zod";

import {
  authenticate,
  requireVerifiedAccount,
  requireRoles,
} from "../middleware/auth.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  chargerReadLimiter,
  chargerWriteLimiter,
} from "../middleware/chargerRateLimit.middleware.js";

import { chargerIdSchema } from "../validators/charger.validator.js";

import { EVIDENCE_TYPES } from "../models/chargerEvidence.schema.js";

import {
  MAX_UPLOAD_BYTES,
  processChargerEvidence,
} from "../utils/chargerEvidenceImage.js";

import {
  listChargerEvidence,
  getChargerEvidence,
  requireEditableEvidence,
  saveChargerEvidence,
  removeChargerEvidence,
} from "../services/chargerEvidence.service.js";

const router = express.Router({
  mergeParams: true,
});

const evidenceTypeSchema = z.enum(EVIDENCE_TYPES);
const revisionSchema = z.string().datetime();

// Limit simultaneous image uploads within this process
const MAX_CONCURRENT_UPLOADS = 3;

let activeUploads = 0;

// Accept one bounded multipart image
const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 0,
    parts: 2,
    headerPairs: 50,
  },
}).single("image");

// Parse multipart upload
const parseUpload = (req, res) =>
  new Promise((resolve, reject) => {
    const handleAbort = () => {
      reject(new Error("Upload aborted"));
    };

    req.once("aborted", handleAbort);

    upload(req, res, (error) => {
      req.removeListener("aborted", handleAbort);

      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });

// Return safe evidence operation errors
const handleError = (error, res, next) => {
  if (error instanceof multer.MulterError) {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;

    return res.status(status).json({
      success: false,
      message: "Invalid evidence upload or file size.",
    });
  }

  const statuses = {
    HOST_NOT_APPROVED: 403,
    CHARGER_NOT_FOUND: 404,
    EVIDENCE_NOT_FOUND: 404,
    CHARGER_NOT_EDITABLE: 409,
    EVIDENCE_CONFLICT: 409,
    INVALID_EVIDENCE_TYPE: 400,
    INVALID_EVIDENCE_IMAGE: 400,
  };

  const status = statuses[error.code];

  if (!status) {
    return next(error);
  }

  return res.status(status).json({
    success: false,
    code: error.code,
    message: error.message,
  });
};

// Restrict evidence endpoints to verified host accounts
router.use(authenticate, requireVerifiedAccount, requireRoles("verified_host"));

// Validate inherited charger identifier
router.use((req, res, next) => {
  const result = chargerIdSchema.safeParse(req.params.id);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid charger ID.",
    });
  }

  next();
});

// Validate individual evidence category
const validateEvidenceType = (req, res, next) => {
  const result = evidenceTypeSchema.safeParse(req.params.type);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid charger evidence category.",
    });
  }

  next();
};

// Require current revision for evidence mutations
const validateRevision = (req, res, next) => {
  const result = revisionSchema.safeParse(req.get("X-Charger-Updated-At"));

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "A valid charger update timestamp is required.",
    });
  }

  req.chargerRevision = result.data;

  next();
};

// Retrieve uploaded evidence categories
router.get(
  "/",
  chargerReadLimiter,

  async (req, res, next) => {
    try {
      const data = await listChargerEvidence(req.auth.userId, req.params.id);

      return res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  },
);

// Retrieve an authenticated private evidence photograph
router.get(
  "/:type",
  chargerReadLimiter,
  validateEvidenceType,

  async (req, res, next) => {
    try {
      const photo = await getChargerEvidence(
        req.auth.userId,
        req.params.id,
        req.params.type,
      );

      res.set("Cache-Control", "no-store");
      res.set("X-Content-Type-Options", "nosniff");

      return res.type(photo.contentType).send(photo.image);
    } catch (error) {
      return handleError(error, res, next);
    }
  },
);

// Upload or replace an evidence photograph
router.put(
  "/:type",
  requireTrustedOrigin,
  chargerWriteLimiter,
  validateEvidenceType,
  validateRevision,

  async (req, res, next) => {
    if (!req.is("multipart/form-data")) {
      return res.status(415).json({
        success: false,
        message: "Multipart image upload is required.",
      });
    }

    if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
      return res.status(429).json({
        success: false,
        message: "Too many image uploads. Try again shortly.",
      });
    }

    activeUploads++;

    try {
      // Check ownership before accepting image data
      await requireEditableEvidence(
        req.auth.userId,
        req.params.id,
        req.chargerRevision,
      );

      await parseUpload(req, res);

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "An evidence image is required.",
        });
      }

      const photo = await processChargerEvidence(
        req.file.buffer,
        req.file.mimetype,
      );

      // Check draft revision again before persistence
      const data = await saveChargerEvidence(
        req.auth.userId,
        req.params.id,
        req.params.type,
        req.chargerRevision,
        photo,
      );

      return res.status(200).json({
        success: true,
        message: "Evidence photograph saved.",
        data,
      });
    } catch (error) {
      if (!req.aborted) {
        return handleError(error, res, next);
      }
    } finally {
      activeUploads--;
    }
  },
);

// Remove an evidence photograph from a charger draft
router.delete(
  "/:type",
  requireTrustedOrigin,
  chargerWriteLimiter,
  validateEvidenceType,
  validateRevision,

  async (req, res, next) => {
    try {
      const data = await removeChargerEvidence(
        req.auth.userId,
        req.params.id,
        req.params.type,
        req.chargerRevision,
      );

      return res.status(200).json({
        success: true,
        message: "Evidence photograph removed.",
        data,
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  },
);

export default router;
