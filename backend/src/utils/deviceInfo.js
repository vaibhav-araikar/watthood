// Identify operating system from User-Agent
const getOperatingSystem = (userAgent) => {
  if (/iPad/i.test(userAgent)) {
    return "iPadOS";
  }

  if (/iPhone|iPod/i.test(userAgent)) {
    return "iOS";
  }

  if (/Android/i.test(userAgent)) {
    return "Android";
  }

  if (/Windows/i.test(userAgent)) {
    return "Windows";
  }

  if (/Macintosh|Mac OS X/i.test(userAgent)) {
    return "macOS";
  }

  if (/CrOS/i.test(userAgent)) {
    return "ChromeOS";
  }

  if (/Linux/i.test(userAgent)) {
    return "Linux";
  }

  return "Unknown";
};

// Identify browser from User-Agent
const getBrowser = (userAgent) => {
  if (/Edg(?:A|iOS)?\/|Edge\//i.test(userAgent)) {
    return "Edge";
  }

  if (/OPR\/|OPiOS\/|Opera/i.test(userAgent)) {
    return "Opera";
  }

  if (/SamsungBrowser\//i.test(userAgent)) {
    return "Samsung Internet";
  }

  if (/Firefox\/|FxiOS\//i.test(userAgent)) {
    return "Firefox";
  }

  if (/Chromium\//i.test(userAgent)) {
    return "Chromium";
  }

  if (/Chrome\/|CriOS\//i.test(userAgent)) {
    return "Chrome";
  }

  if (/Safari\//i.test(userAgent)) {
    return "Safari";
  }

  return "Unknown";
};

// Identify desktop, mobile or tablet
const getDeviceType = (userAgent, os) => {
  if (os === "iPadOS" || /Tablet/i.test(userAgent)) {
    return "tablet";
  }

  if (os === "Android") {
    return /Mobile/i.test(userAgent)
      ? "mobile"
      : "tablet";
  }

  if (os === "iOS" || /Mobile/i.test(userAgent)) {
    return "mobile";
  }

  if (
    ["Windows", "macOS", "Linux", "ChromeOS"].includes(os)
  ) {
    return "desktop";
  }

  return "unknown";
};

// Return safe device information for authentication sessions
export const getDeviceInfo = (userAgent) => {
  if (
    typeof userAgent !== "string" ||
    !userAgent.trim()
  ) {
    return {
      browser: "Unknown",
      os: "Unknown",
      deviceType: "unknown",
    };
  }

  // Limit the amount of User-Agent data being processed
  const normalizedUserAgent = userAgent.slice(0, 512);

  const os = getOperatingSystem(normalizedUserAgent);

  const browser = getBrowser(normalizedUserAgent);

  const deviceType = getDeviceType(
    normalizedUserAgent,
    os,
  );

  return {
    browser,
    os,
    deviceType,
  };
};
