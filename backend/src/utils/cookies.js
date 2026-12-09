import { getSessionId } from "./refreshToken.js";

export const REFRESH_COOKIE_NAME = "watthood_refresh";

// Configure refresh token cookie
const getCookieOptions = () => {
  return {
    httpOnly: true,

    secure: process.env.NODE_ENV === "production",

    sameSite: "strict",

    path: "/api/v1/auth",
  };
};

// Store refresh token inside browser cookie
export const setRefreshCookie = (res, refreshToken, expiresAt) => {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...getCookieOptions(),
    expires: expiresAt,
  });
};

// Remove refresh token cookie
export const clearRefreshCookie = (res) => {
  res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions());
};

// Clear only the cookie belonging to the expected session
export const clearRefreshCookieForSession = (req, res, expectedSessionId) => {
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

  const cookieSessionId = getSessionId(refreshToken);

  if (!cookieSessionId || cookieSessionId !== expectedSessionId) {
    return false;
  }

  clearRefreshCookie(res);

  return true;
};
