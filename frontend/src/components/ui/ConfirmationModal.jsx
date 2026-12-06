import { useEffect, useRef } from "react";

import { Trash2, X } from "lucide-react";

import "./ConfirmationModal.css";

// Reusable confirmation modal for destructive actions
const ConfirmationModal = ({
  title,
  description,
  confirmText = "Confirm",
  cancelText = "Cancel",
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useRef(null);

  // Open accessible native dialog
  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog.open) {
      dialog.showModal();
    }

    // Close dialog when component unmounts
    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  // Handle Escape key
  const handleCancel = (event) => {
    event.preventDefault();

    onCancel();
  };

  return (
    <dialog
      ref={dialogRef}
      className="wh-confirm-modal"
      aria-labelledby="wh-confirm-title"
      aria-describedby="wh-confirm-description"
      onCancel={handleCancel}
    >
      <div className="wh-confirm-header">
        <div className="wh-confirm-icon">
          <Trash2 size={26} />
        </div>

        <button
          type="button"
          className="wh-confirm-close"
          onClick={onCancel}
          aria-label="Close confirmation"
        >
          <X size={20} />
        </button>
      </div>

      <h2 id="wh-confirm-title">{title}</h2>

      <p id="wh-confirm-description">
        {description}
      </p>

      <div className="wh-confirm-actions">
        <button
          type="button"
          className="wh-confirm-cancel"
          onClick={onCancel}
          autoFocus
        >
          {cancelText}
        </button>

        <button
          type="button"
          className="wh-confirm-danger"
          onClick={onConfirm}
        >
          {confirmText}
        </button>
      </div>
    </dialog>
  );
};

export default ConfirmationModal;
