import { useEffect, useRef, useState } from "react";
import ConfirmationModal from "../ui/ConfirmationModal.jsx";
import Cropper from "react-easy-crop";

import "react-easy-crop/react-easy-crop.css";

import {
  Upload,
  Trash2,
  X,
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Crop,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import { getProfileError } from "../../services/profile.service.js";

import {
  validateProfileImage,
  createCroppedImage,
} from "../../utils/cropImage.js";

import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

import "./ProfilePhotoEditor.css";

// Manage profile picture selection and upload
const ProfilePhotoEditor = ({ photo }) => {
  const { user, uploadProfilePhoto, removeProfilePhoto } = useAuth();

  const fileInput = useRef(null);

  // Control profile picture removal confirmation
  const [showRemoveModal, setShowRemoveModal] = useState(false);

  const [selectedFile, setSelectedFile] = useState(null);

  const [preview, setPreview] = useState(null);

  const [operation, setOperation] = useState("");

  const [error, setError] = useState("");

  const [success, setSuccess] = useState("");

  // Maintain image crop position
  const [crop, setCrop] = useState({
    x: 0,
    y: 0,
  });

  // Maintain image zoom and rotation
  const [zoom, setZoom] = useState(1);

  const [rotation, setRotation] = useState(0);

  // Store final cropped image coordinates
  const [croppedArea, setCroppedArea] = useState(null);

  const [mediaReady, setMediaReady] = useState(false);

  const [interacting, setInteracting] = useState(false);

  const busy = Boolean(operation);

  // Protect unsaved profile photo adjustments
  useUnsavedChanges(Boolean(selectedFile));

  const previewUrl =
    selectedFile && preview?.file === selectedFile ? preview.url : null;

  // Generate instant local image preview
  useEffect(() => {
    if (!selectedFile) {
      return;
    }

    const url = URL.createObjectURL(selectedFile);

    setPreview({
      file: selectedFile,
      url,
    });

    // Release preview when image changes or component unmounts
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  // Reset image crop adjustments
  const resetAdjustments = () => {
    setCrop({
      x: 0,
      y: 0,
    });

    setZoom(1);

    setRotation(0);
  };

  // Validate selected image
  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file || busy) {
      return;
    }

    setError("");
    setSuccess("");
    setSelectedFile(null);
    setPreview(null);
    setCroppedArea(null);
    setMediaReady(false);
    setInteracting(false);

    resetAdjustments();

    setOperation("checking");

    try {
      await validateProfileImage(file);

      setSelectedFile(file);
    } catch (error) {
      setError(error.message);
    } finally {
      setOperation("");
    }
  };

  // Validate decoded image dimensions
  const handleMediaLoaded = (media) => {
    if (media.naturalWidth * media.naturalHeight > 25000000) {
      setMediaReady(false);

      setError("Image resolution must not exceed 25 megapixels.");

      return;
    }

    setMediaReady(true);
  };

  // Update crop area coordinates
  const handleCropComplete = (croppedAreaPercentage, croppedAreaPixels) => {
    setCroppedArea(croppedAreaPixels);
  };

  // Rotate image by 90 degrees
  const handleRotate = (direction) => {
    setRotation((previous) => (previous + direction + 360) % 360);

    setCrop({
      x: 0,
      y: 0,
    });
  };

  // Cancel selected image without changing saved profile
  const handleCancel = () => {
    setSelectedFile(null);
    setPreview(null);
    setCroppedArea(null);
    setMediaReady(false);
    setInteracting(false);

    resetAdjustments();

    setError("");
    setSuccess("");
  };

  // Upload or replace profile picture
  const handleUpload = async () => {
    if (
      !selectedFile ||
      !previewUrl ||
      !croppedArea ||
      !mediaReady ||
      interacting ||
      busy
    ) {
      return;
    }

    setOperation("upload");

    setError("");
    setSuccess("");

    try {
      // Generate cropped profile picture
      const croppedFile = await createCroppedImage(
        previewUrl,
        croppedArea,
        rotation,
      );

      // Upload cropped image instead of original image
      await uploadProfilePhoto(croppedFile);

      setSelectedFile(null);
      setPreview(null);
      setCroppedArea(null);
      setMediaReady(false);

      resetAdjustments();

      setSuccess("Profile picture updated successfully.");
    } catch (error) {
      setError(await getProfileError(error));
    } finally {
      setOperation("");
    }
  };

  // Remove existing profile picture
  const handleRemove = async () => {
    if (!user.profileImage || busy) {
      return;
    }

    setShowRemoveModal(false);

    setOperation("remove");

    setError("");
    setSuccess("");

    try {
      await removeProfilePhoto();

      setSelectedFile(null);
      setPreview(null);
      setCroppedArea(null);
      setMediaReady(false);
      setInteracting(false);

      resetAdjustments();

      setSuccess("Profile picture removed successfully.");
    } catch (error) {
      setError(await getProfileError(error));
    } finally {
      setOperation("");
    }
  };

  return (
    <div className="wh-photo-editor" aria-busy={busy}>
      {/* Confirm profile picture removal */}
      {showRemoveModal && (
        <ConfirmationModal
          title="Remove profile picture?"
          description="Your current profile picture will be removed and replaced with your name initials. You can upload a new photo anytime."
          confirmText="Remove photo"
          cancelText="Cancel"
          onConfirm={handleRemove}
          onCancel={() => setShowRemoveModal(false)}
        />
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        disabled={busy}
        hidden
      />

      <div className="wh-photo-actions">
        <button
          type="button"
          className="wh-photo-select"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          {operation === "checking" ? (
            <LoaderCircle size={17} className="wh-route-spinner" />
          ) : (
            <Upload size={17} />
          )}

          {operation === "checking"
            ? "Checking image..."
            : user.profileImage
              ? "Change photo"
              : "Upload photo"}
        </button>

        {user.profileImage && (
          <button
            type="button"
            className="wh-photo-remove"
            onClick={() => setShowRemoveModal(true)}
            disabled={busy}
          >
            {operation === "remove" ? (
              <LoaderCircle size={17} className="wh-route-spinner" />
            ) : (
              <Trash2 size={17} />
            )}

            {operation === "remove" ? "Removing..." : "Remove"}
          </button>
        )}
      </div>

      <p className="wh-photo-help">
        JPG, PNG or WebP. Maximum file size: 5 MB.
      </p>

      {photo.loading && (
        <p className="wh-photo-help" role="status">
          Loading saved profile picture...
        </p>
      )}

      {photo.error && (
        <div className="wh-photo-load-error">
          <span role="alert">{photo.error}</span>

          <button type="button" onClick={photo.retry} disabled={busy}>
            <RefreshCw size={15} />
            Retry image
          </button>
        </div>
      )}

      {selectedFile && previewUrl && (
        <div className="wh-photo-preview">
          <div className="wh-photo-preview-heading">
            <h4>Adjust profile photo</h4>

            <button
              type="button"
              className="wh-photo-close"
              onClick={handleCancel}
              disabled={busy}
              aria-label="Cancel photo selection"
            >
              <X size={19} />
            </button>
          </div>

          <p className="wh-crop-description">
            Drag and zoom your image to adjust the area inside the circle.
          </p>

          {/* Interactive image cropping area */}
          <div
            className={`wh-crop-container ${busy ? "is-busy" : ""}`}
            inert={busy}
          >
            <Cropper
              image={previewUrl}
              crop={crop}
              zoom={zoom}
              rotation={rotation}
              aspect={1}
              minZoom={1}
              maxZoom={3}
              cropShape="round"
              showGrid={true}
              restrictPosition={true}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={handleCropComplete}
              onCropAreaChange={handleCropComplete}
              onMediaLoaded={handleMediaLoaded}
              onInteractionStart={() => setInteracting(true)}
              onInteractionEnd={() => setInteracting(false)}
              disableAutomaticStylesInjection={true}
              mediaProps={{
                onError: () => {
                  setMediaReady(false);

                  setError("Unable to load selected image.");
                },
              }}
            />
          </div>

          {/* Image zoom controls */}
          <div className="wh-crop-zoom">
            <ZoomOut size={20} />

            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              disabled={busy || !mediaReady}
              aria-label="Image zoom"
            />

            <ZoomIn size={20} />

            <span>{zoom.toFixed(1)}x</span>
          </div>

          {/* Image rotation controls */}
          <div className="wh-crop-tools">
            <button
              type="button"
              onClick={() => handleRotate(-90)}
              disabled={busy || !mediaReady}
              aria-label="Rotate image left"
              title="Rotate left"
            >
              <RotateCcw size={18} />

              <span>Rotate left</span>
            </button>

            <button
              type="button"
              onClick={() => handleRotate(90)}
              disabled={busy || !mediaReady}
              aria-label="Rotate image right"
              title="Rotate right"
            >
              <RotateCw size={18} />

              <span>Rotate right</span>
            </button>

            <button
              type="button"
              onClick={resetAdjustments}
              disabled={busy || !mediaReady}
            >
              <RefreshCw size={17} />

              <span>Reset</span>
            </button>
          </div>

          <div className="wh-crop-file-info">
            <strong>{selectedFile.name}</strong>

            <span>
              {(selectedFile.size / 1024).toFixed(1)} KB
              {" | "}
              Output: 512 x 512
            </span>
          </div>

          <div className="wh-photo-preview-actions">
            <button
              type="button"
              className="wh-photo-cancel"
              onClick={handleCancel}
              disabled={busy}
            >
              Cancel
            </button>

            <button
              type="button"
              className="wh-photo-save"
              onClick={handleUpload}
              disabled={busy || !croppedArea || !mediaReady || interacting}
            >
              {operation === "upload" ? (
                <LoaderCircle size={17} className="wh-route-spinner" />
              ) : (
                <Crop size={17} />
              )}

              {operation === "upload" ? "Saving photo..." : "Crop & save photo"}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="wh-photo-message wh-photo-message--error" role="alert">
          <AlertCircle size={18} />

          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          className="wh-photo-message wh-photo-message--success"
          role="status"
        >
          <CheckCircle2 size={18} />

          <span>{success}</span>
        </div>
      )}
    </div>
  );
};

export default ProfilePhotoEditor;
