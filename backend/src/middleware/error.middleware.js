// Handle routes that do not exist
export const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
};

// Accept only HTTP error numbers. Never coerce or print values supplied by an error.
const isErrorStatus = (value) => Number.isInteger(value) && value >= 400 && value <= 599;

function responseStatus(err) {
  try {
    const code = err?.statusCode;
    if (isErrorStatus(code)) return code;
    const status = err?.status;
    if (isErrorStatus(status)) return status;
  } catch {
    // A failing property accessor must not trigger a second error response.
  }
  return 500;
}

// Handle application errors
export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    // Delegate cleanup without forwarding the original stack, headers or request data.
    const failure = new Error("Response already started");
    failure.stack = "Error: Response already started";
    return next(failure);
  }

  const statusCode = responseStatus(err);

  console.error(`Request failed with status ${statusCode}`);

  res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? "Internal server error" : "Invalid request",
  });
};
