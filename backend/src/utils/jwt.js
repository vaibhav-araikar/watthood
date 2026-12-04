import jwt from "jsonwebtoken";

const TOKEN_ISSUER = "watthood-backend";
const TOKEN_AUDIENCE = "watthood-users";

export const ACCESS_TOKEN_EXPIRY = 15 * 60;

// Get and validate JWT secret
export const getAccessTokenSecret = () => {
  const secret = process.env.JWT_ACCESS_SECRET;

  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("Invalid JWT_ACCESS_SECRET");
  }

  return Buffer.from(secret, "hex");
};

// Generate access token
export const generateAccessToken = (userId, isVerified, sessionId) => {
  const sid = sessionId?.toString();

  if (!sid || !/^[a-f0-9]{24}$/.test(sid)) {
    throw new Error("Invalid session ID");
  }

  return jwt.sign(
    {
      purpose: "access",
      scope: isVerified ? "account" : "verification",
      sid,
    },
    getAccessTokenSecret(),
    {
      algorithm: "HS256",
      subject: userId.toString(),
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      expiresIn: ACCESS_TOKEN_EXPIRY,
    },
  );
};

// Verify access token
export const verifyAccessToken = (token) => {
  const payload = jwt.verify(token, getAccessTokenSecret(), {
    algorithms: ["HS256"],
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE,
  });

  if (
    typeof payload !== "object" ||
    payload.purpose !== "access" ||
    typeof payload.sub !== "string" ||
    !/^[a-f0-9]{24}$/.test(payload.sub) ||
    typeof payload.sid !== "string" ||
    !/^[a-f0-9]{24}$/.test(payload.sid) ||
    typeof payload.exp !== "number" ||
    !["account", "verification"].includes(payload.scope)
  ) {
    throw new Error("Invalid access token");
  }

  return payload;
};
