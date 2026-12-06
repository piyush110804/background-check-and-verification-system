const { Redis } = require("ioredis");

const redis = new Redis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: null,
  retryStrategy(times) {
    return Math.min(times * 1000, 15000);
  },
});

let loggedRedisOffline = false;
redis.on("ready", () => {
  loggedRedisOffline = false;
  console.log("Redis connected");
});

redis.on("error", (err) => {
  if (!loggedRedisOffline) {
    loggedRedisOffline = true;
    console.warn(`Redis unavailable (${err.message}). Using in-process fallback until Redis is running.`);
  }
});

module.exports = redis;
