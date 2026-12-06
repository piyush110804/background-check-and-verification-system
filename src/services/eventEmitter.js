const { EventEmitter } = require("events");
const { Queue } = require("bullmq");
const redis = require("../config/redis");
const { recordAuditEvent } = require("./auditService");
const { broadcastTransition } = require("./socketService");
const { runAiVerificationHook } = require("../workers/aiHook");

const AUDIT_QUEUE_NAME = "audit-events";

const auditQueue = new Queue(AUDIT_QUEUE_NAME, {
  connection: redis,
});

// Prevent unhandled queue error crashes if Redis is offline
auditQueue.on("error", () => {});

// In-process async fallback bus when Redis is not running locally
const localBus = new EventEmitter();
localBus.on("state-transition", (eventData) => {
  setImmediate(async () => {
    try {
      await recordAuditEvent(eventData);
    } catch (err) {
      console.error("[EventBus] Failed to persist fallback audit event:", err.message);
    }
  });
});

/**
 * Publishes a state-transition event asynchronously.
 * Uses BullMQ (Redis) when connected, and falls back to Node EventEmitter if Redis is offline.
 *
 * @param {object} eventData
 * @returns {Promise<{ transport: "bullmq" | "local", jobId?: string }>}
 */
async function emitTransitionEvent(eventData) {
  let result;

  if (redis.status === "ready") {
    // BullMQ custom jobIds cannot contain ":"
    const safeJobId = String(eventData.idempotencyKey).replace(/:/g, "_");
    const job = await auditQueue.add("state-transition", eventData, {
      jobId: safeJobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
      removeOnComplete: 100,
      removeOnFail: 500,
    });
    result = { transport: "bullmq", jobId: job.id };
  } else {
    localBus.emit("state-transition", eventData);
    result = { transport: "local" };
  }

  // Fan out to live WebSocket clients and future AI plug-in hook without blocking the response
  broadcastTransition(eventData);
  runAiVerificationHook(eventData).catch((err) => {
    console.error("[EventBus] AI hook error:", err.message);
  });

  return result;
}

async function closeEventBus() {
  await auditQueue.close();
}

module.exports = {
  AUDIT_QUEUE_NAME,
  auditQueue,
  localBus,
  emitTransitionEvent,
  closeEventBus,
};
