export const colors: Readonly<Record<"primary" | "primary-hover" | "primary-light" | "background" | "brand-background" | "card" | "elevated" | "input" | "border" | "text-primary" | "text-secondary" | "text-on-primary", string>>;
export const fontFamily: string;
export const radii: Readonly<{ card: number; control: number }>;
export const API_BASE_PATH: "/api/v1";
export const HEALTH_PATH: "/health";
export const HEALTH_ROUTE: "/api/v1/health";
export const BOOKING_STATUS: Readonly<{
    REQUESTED: "requested"; CONFIRMED: "confirmed"; REJECTED: "rejected";
    EXPIRED: "expired"; CANCELLED: "cancelled"; IN_PROGRESS: "in_progress";
    COMPLETED: "completed"; NO_SHOW: "no_show";
}>;
export interface HealthResponse {
    success: boolean;
    message: string;
    database: "connected" | "disconnected";
    timestamp: string;
}
export function isHealthResponse(data: unknown): data is HealthResponse;
export function formatMoney(paise: number): string;
