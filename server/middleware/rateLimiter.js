/**
 * Lightweight in-memory sliding/fixed-window rate limiter middleware.
 * Protects serverless endpoints against burst floods and brute-force attempts
 * without external Redis dependencies.
 */
export function createRateLimiter({
  windowMs = 60 * 1000,
  max = 120,
  message = 'Too many requests. Please try again shortly.',
  keyPrefix = 'rl'
} = {}) {
  const hits = new Map();
  let lastCleanup = Date.now();

  const getClientIp = (req) => {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  };

  return (req, res, next) => {
    const now = Date.now();

    // Periodically prune expired entries to prevent unbounded memory growth
    if (hits.size > 1000 || now - lastCleanup > windowMs * 2) {
      for (const [k, entry] of hits.entries()) {
        if (now >= entry.resetAt) hits.delete(k);
      }
      lastCleanup = now;
    }

    const key = `${keyPrefix}:${getClientIp(req)}`;
    let record = hits.get(key);

    if (!record || now >= record.resetAt) {
      record = { count: 1, resetAt: now + windowMs };
      hits.set(key, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, max - record.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (record.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message
      });
    }

    return next();
  };
}
