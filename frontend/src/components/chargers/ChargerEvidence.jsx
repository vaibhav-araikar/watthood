import { useEffect, useState } from "react";

import { Camera, CheckCircle2, Upload, Eye, Trash2, X } from "lucide-react";

import { EVIDENCE_LABELS } from "../../utils/charger.js";

const ChargerEvidence = ({
  evidence,
  editable,
  busy,
  preview,
  onPreview,
  onClosePreview,
  onUpload,
  onRemove,
}) => {
  const [previewUrl, setPreviewUrl] = useState("");

  // Release private image URLs after use
  useEffect(() => {
    if (!preview?.blob) {
      setPreviewUrl("");
      return;
    }

    const url = URL.createObjectURL(preview.blob);

    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [preview]);

  const uploaded = evidence.filter((item) => item.uploaded).length;

  return (
    <section className="wh-ch-panel">
      <div className="wh-ch-section-heading">
        <Camera size={21} />

        <h3>Verification evidence</h3>

        <span className="wh-ch-count">{uploaded}/5</span>
      </div>

      <div className="wh-ch-progress">
        <div
          style={{
            width: `${(uploaded / 5) * 100}%`,
          }}
        />
      </div>

      <p className="wh-ch-hint">
        Upload clear JPEG, PNG or WebP photographs. Maximum 5 MB per image.
        Evidence is private and will be reviewed separately.
      </p>

      {Object.entries(EVIDENCE_LABELS).map(([type, label]) => {
        const item = evidence.find((entry) => entry.type === type);

        return (
          <div key={type} className="wh-ch-evidence-row">
            <div className="wh-ch-evidence-icon">
              {item?.uploaded ? (
                <CheckCircle2 size={22} />
              ) : (
                <Camera size={22} />
              )}
            </div>

            <div className="wh-ch-evidence-info">
              <strong>{label}</strong>

              <span>{item?.uploaded ? "Uploaded" : "Not uploaded"}</span>
            </div>

            <div className="wh-ch-actions">
              {item?.uploaded && (
                <button
                  type="button"
                  className="wh-ch-button"
                  disabled={busy}
                  onClick={() => onPreview(type)}
                  aria-label={`View ${label}`}
                >
                  <Eye size={17} />
                  View
                </button>
              )}

              {editable && (
                <>
                  <label
                    className={`wh-ch-button wh-ch-upload ${
                      busy ? "is-disabled" : ""
                    }`}
                  >
                    <Upload size={17} />

                    {item?.uploaded ? "Replace" : "Upload"}

                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      aria-label={`Upload ${label}`}
                      onChange={(event) => {
                        const file = event.target.files?.[0];

                        event.target.value = "";

                        if (file) {
                          onUpload(type, file);
                        }
                      }}
                    />
                  </label>

                  {item?.uploaded && (
                    <button
                      type="button"
                      className="wh-ch-button wh-ch-danger"
                      disabled={busy}
                      aria-label={`Remove ${label}`}
                      onClick={() => onRemove(type)}
                    >
                      <Trash2 size={17} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}

      {preview && previewUrl && (
        <div className="wh-ch-preview">
          <div className="wh-ch-section-heading">
            <h3>{EVIDENCE_LABELS[preview.type]}</h3>

            <button
              type="button"
              className="wh-ch-button"
              aria-label="Close image preview"
              onClick={onClosePreview}
            >
              <X size={18} />
            </button>
          </div>

          <img src={previewUrl} alt={EVIDENCE_LABELS[preview.type]} />
        </div>
      )}
    </section>
  );
};

export default ChargerEvidence;
