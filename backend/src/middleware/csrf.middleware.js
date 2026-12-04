// Allow cookie authentication requests only from trusted origins
export const requireTrustedOrigin = (req, res, next) => {
  const allowedOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const origin = req.get("Origin");

  if (!origin || !allowedOrigins.includes(origin)) {
    return res.status(403).json({
      success: false,
      message: "Untrusted request origin",
    });
  }

  next();
};
