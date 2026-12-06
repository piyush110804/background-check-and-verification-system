const Event = require("../models/Event");

/**
 * Persists an immutable audit event to MongoDB.
 * Idempotent: if an event with the same idempotencyKey already exists
 * (MongoDB duplicate key error 11000), it skips without throwing so worker retries are safe.
 *
 * @param {object} eventData
 * @returns {Promise<{ event: object | null, skipped: boolean }>}
 */
async function recordAuditEvent(eventData) {
  try {
    const event = await Event.create({
      candidateId: eventData.candidateId,
      fromState: eventData.fromState,
      toState: eventData.toState,
      triggeredBy: eventData.triggeredBy,
      remarks: eventData.remarks || "",
      payload: eventData.payload || {},
      timestamp: eventData.timestamp ? new Date(eventData.timestamp) : new Date(),
      idempotencyKey: eventData.idempotencyKey,
    });

    return { event, skipped: false };
  } catch (err) {
    if (err && err.code === 11000) {
      return { event: null, skipped: true };
    }
    throw err;
  }
}

module.exports = { recordAuditEvent };
