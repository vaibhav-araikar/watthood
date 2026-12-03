// Proposed API identifiers; transitions will be enforced by the backend in Stage 09.
export const BOOKING_STATUS = Object.freeze({
    REQUESTED: "requested",
    CONFIRMED: "confirmed",
    REJECTED: "rejected",
    EXPIRED: "expired",
    CANCELLED: "cancelled",
    IN_PROGRESS: "in_progress",
    COMPLETED: "completed",
    NO_SHOW: "no_show"
});
