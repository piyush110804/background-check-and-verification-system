const { StateTransitionError } = require("../services/stateMachine");

/**
 * Centralized Express error handler.
 * Normalizes domain errors, Mongoose validation/cast errors, and unexpected failures.
 */
function errorHandler(err, req, res, next) {
  if (err instanceof StateTransitionError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ...(Object.keys(err.details).length > 0 ? { details: err.details } : {}),
    });
  }

  if (err.name === "CastError") {
    return res.status(400).json({ error: `Invalid ${err.path}: "${err.value}"` });
  }

  if (err.name === "ValidationError") {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ error: messages.join(", ") });
  }

  if (err.code === 11000) {
    return res.status(409).json({ error: "Duplicate resource conflict" });
  }

  console.error("[UnhandledError]", err);
  return res.status(err.statusCode || 500).json({
    error: err.message || "Internal server error",
  });
}

module.exports = errorHandler;
