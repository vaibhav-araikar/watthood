import {
  useEffect,
  useId,
  useRef,
} from "react";

import {
  TriangleAlert,
  ArrowLeft,
  LogOut,
} from "lucide-react";

import "./UnsavedChangesDialog.css";

// Confirm navigation when unsaved account changes exist
export default function UnsavedChangesDialog({
  open = false,
  isLogout = false,
  onStay,
  onDiscard,
}) {
  const dialogRef = useRef(null);

  const stayButtonRef = useRef(null);

  const titleId = useId();

  const descriptionId = useId();

  // Synchronize the native modal with application state
  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog || !open) {
      return;
    }

    const previouslyFocusedElement =
      document.activeElement;

    if (!dialog.open) {
      dialog.showModal();
    }

    // Focus the safer action by default
    stayButtonRef.current?.focus();

    return () => {
      if (dialog.open) {
        dialog.close();
      }

      // Restore focus when the previous element still exists
      if (
        previouslyFocusedElement instanceof HTMLElement &&
        previouslyFocusedElement.isConnected
      ) {
        previouslyFocusedElement.focus({
          preventScroll: true,
        });
      }
    };
  }, [open]);

  // Treat Escape as cancellation rather than discarding changes
  const handleCancel = (event) => {
    event.preventDefault();

    onStay?.();
  };

  return (
    <dialog
      ref={dialogRef}
      className="wh-unsaved-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleCancel}
    >
      <div className="wh-unsaved-dialog-content">
        <div
          className="wh-unsaved-dialog-icon"
          aria-hidden="true"
        >
          <TriangleAlert size={27} />
        </div>

        <div className="wh-unsaved-dialog-heading">
          <h2 id={titleId}>
            {isLogout
              ? "Sign out without saving?"
              : "You have unsaved changes"}
          </h2>

          <p id={descriptionId}>
            {isLogout
              ? "Your changes haven't been saved yet. Signing out will discard your unsaved changes."
              : "Your changes haven't been saved yet. If you leave this page, your unsaved changes will be lost."}
          </p>
        </div>

        <div className="wh-unsaved-dialog-actions">
          <button
            ref={stayButtonRef}
            type="button"
            className="wh-unsaved-dialog-button wh-unsaved-dialog-secondary"
            onClick={onStay}
          >
            <ArrowLeft
              size={17}
              aria-hidden="true"
            />

            Stay on page
          </button>

          <button
            type="button"
            className="wh-unsaved-dialog-button wh-unsaved-dialog-danger"
            onClick={onDiscard}
          >
            {isLogout && (
              <LogOut
                size={17}
                aria-hidden="true"
              />
            )}

            {isLogout
              ? "Discard and sign out"
              : "Discard changes"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
