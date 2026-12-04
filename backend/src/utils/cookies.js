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
