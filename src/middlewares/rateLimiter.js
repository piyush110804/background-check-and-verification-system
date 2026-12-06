/**
 * Lightweight in-memory fixed-window rate limiter middleware.
 * Protects sensitive endpoints (like /api/auth) from brute-force or burst traffic.
 *
 * @param {object} [options]
 * @param {number} [options.windowMs=60000] Time window in milliseconds
 * @param {number} [options.max=60] Max requests allowed per IP in the window
 * @param {string} [options.message="Too many requests, please try again later"]
 */
function createRateLimiter({
  windowMs = 60 * 1000,
  max = 60,
  message = "Too many requests, please try again later",
} = {}) {
  const hits = new Map();

  // Periodically prune expired entries to prevent unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, windowMs);

  // Allow Node.js process to exit cleanly without waiting on this interval
  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (entry.count > max) {
      return res.status(429).json({ error: message });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
