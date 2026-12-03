// Handle routes that do not exist
export const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
};

// Handle application errors
export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = err.statusCode || err.status || 500;

  console.error(`Request failed with status ${statusCode}`);

  res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? "Internal server error" : "Invalid request",
  });
};
