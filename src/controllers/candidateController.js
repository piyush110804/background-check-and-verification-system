const Candidate = require("../models/Candidate");
const Event = require("../models/Event");
const {
  TRANSITIONS,
  getAllowedTransitions,
  executeTransition,
} = require("../services/stateMachine");
const { emitTransitionEvent } = require("../services/eventEmitter");
const { isValidEmail, isNonEmptyString } = require("../utils/validators");

/**
 * POST /api/candidates
 * Creates a new candidate (always initialized at SUBMITTED) and emits the initial audit event.
 */
async function createCandidate(req, res, next) {
  try {
    const { name, email, metadata } = req.body;

    if (!isNonEmptyString(name) || !isValidEmail(email)) {
      return res
        .status(400)
        .json({ error: "Valid name and email are required" });
    }

    const candidate = await Candidate.create({
      name,
      email,
      currentState: "SUBMITTED",
      metadata: metadata && typeof metadata === "object" ? metadata : {},
    });

    const timestamp = new Date();
    await emitTransitionEvent({
      candidateId: candidate._id.toString(),
      fromState: "NONE",
      toState: "SUBMITTED",
      triggeredBy: req.user.id,
      remarks: "Candidate created",
      payload: { metadata: candidate.metadata },
      timestamp: timestamp.toISOString(),
      idempotencyKey: `${candidate._id}:NONE:SUBMITTED:${timestamp.getTime()}`,
    });

    return res.status(201).json({
      candidate,
      allowedNextStates: getAllowedTransitions(candidate.currentState),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/candidates
 * Lists candidates with optional state filter and pagination.
 */
async function getCandidates(req, res, next) {
  try {
    const { state } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const filter = {};
    if (state) {
      if (!Object.hasOwn(TRANSITIONS, state)) {
        return res.status(400).json({ error: `Invalid state filter: "${state}"` });
      }
      filter.currentState = state;
    }

    const [candidates, total] = await Promise.all([
      Candidate.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Candidate.countDocuments(filter),
    ]);

    return res.status(200).json({
      candidates,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/candidates/:id
 * Fetches a single candidate along with valid next transitions from the FSM.
 */
async function getCandidateById(req, res, next) {
  try {
    const candidate = await Candidate.findById(req.params.id);
    if (!candidate) {
      return res.status(404).json({ error: "Candidate not found" });
    }

    return res.status(200).json({
      candidate,
      allowedNextStates: getAllowedTransitions(candidate.currentState),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/candidates/:id/transition
 * Validates and applies a state transition via the FSM, then emits an async audit event.
 */
async function transitionCandidate(req, res, next) {
  try {
    const { toState, remarks, payload } = req.body;

    if (!toState) {
      return res.status(400).json({ error: "toState is required" });
    }

    const { candidate, eventData } = await executeTransition({
      candidateId: req.params.id,
      toState,
      triggeredBy: req.user.id,
      remarks: typeof remarks === "string" ? remarks : "",
      payload: payload && typeof payload === "object" ? payload : {},
    });

    const dispatch = await emitTransitionEvent(eventData);

    return res.status(200).json({
      candidate,
      transition: {
        fromState: eventData.fromState,
        toState: eventData.toState,
        idempotencyKey: eventData.idempotencyKey,
        transport: dispatch.transport,
      },
      allowedNextStates: getAllowedTransitions(candidate.currentState),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/candidates/stats
 * Admin-only analytics endpoint summarizing candidate counts per verification stage.
 */
async function getStats(req, res, next) {
  try {
    const [stageAggregation, totalCandidates, totalEvents] = await Promise.all([
      Candidate.aggregate([
        { $group: { _id: "$currentState", count: { $sum: 1 } } },
      ]),
      Candidate.countDocuments(),
      Event.countDocuments(),
    ]);

    const byState = {};
    for (const state of Object.keys(TRANSITIONS)) {
      byState[state] = 0;
    }
    for (const row of stageAggregation) {
      byState[row._id] = row.count;
    }

    return res.status(200).json({
      totalCandidates,
      totalEvents,
      byState,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createCandidate,
  getCandidates,
  getCandidateById,
  transitionCandidate,
  getStats,
};
