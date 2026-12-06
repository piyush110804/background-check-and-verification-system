const Candidate = require("../models/Candidate");

/**
 * Allowed verification workflow transitions.
 * Terminal states (APPROVED, REJECTED) map to an empty list.
 */
const TRANSITIONS = Object.freeze({
  SUBMITTED: Object.freeze(["ID_VERIFICATION"]),
  ID_VERIFICATION: Object.freeze(["BACKGROUND_CHECK", "REJECTED"]),
  BACKGROUND_CHECK: Object.freeze(["REVIEW", "REJECTED"]),
  REVIEW: Object.freeze(["APPROVED", "REJECTED", "ON_HOLD"]),
  ON_HOLD: Object.freeze(["REVIEW", "REJECTED"]),
  APPROVED: Object.freeze([]),
  REJECTED: Object.freeze([]),
});

class StateTransitionError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {object} details
   */
  constructor(message, statusCode = 400, details = {}) {
    super(message);
    this.name = "StateTransitionError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Returns a copy of valid next states for a given state.
 * @param {string} state
 * @returns {string[]}
 */
function getAllowedTransitions(state) {
  return Object.hasOwn(TRANSITIONS, state) ? [...TRANSITIONS[state]] : [];
}

/**
 * Checks whether moving from fromState to toState is permitted.
 * @param {string} fromState
 * @param {string} toState
 * @returns {boolean}
 */
function canTransition(fromState, toState) {
  if (!Object.hasOwn(TRANSITIONS, fromState)) {
    return false;
  }
  return TRANSITIONS[fromState].includes(toState);
}

/**
 * Returns true if the state has no outgoing transitions.
 * @param {string} state
 * @returns {boolean}
 */
function isTerminalState(state) {
  return Object.hasOwn(TRANSITIONS, state) && TRANSITIONS[state].length === 0;
}

/**
 * Validates a state transition and throws StateTransitionError if illegal.
 * @param {string} fromState
 * @param {string} toState
 */
function validateTransition(fromState, toState) {
  if (!Object.hasOwn(TRANSITIONS, fromState)) {
    throw new StateTransitionError(`Unknown current state: "${fromState}"`, 400, {
      fromState,
      toState,
    });
  }

  if (!toState || !Object.hasOwn(TRANSITIONS, toState)) {
    throw new StateTransitionError(`Unknown target state: "${toState}"`, 400, {
      fromState,
      toState,
    });
  }

  if (!canTransition(fromState, toState)) {
    const allowed = getAllowedTransitions(fromState);
    const allowedMsg =
      allowed.length > 0 ? allowed.join(", ") : "none (terminal state)";
    throw new StateTransitionError(
      `Invalid transition from "${fromState}" to "${toState}". Allowed: ${allowedMsg}`,
      400,
      { fromState, toState, allowedNextStates: allowed }
    );
  }
}

/**
 * Executes an atomic state transition on a candidate using optimistic locking
 * (matching both _id and currentState so concurrent transitions cannot collide).
 *
 * @param {object} params
 * @param {string} params.candidateId
 * @param {string} params.toState
 * @param {string} params.triggeredBy
 * @param {string} [params.remarks]
 * @param {object} [params.payload]
 * @returns {Promise<{ candidate: object, eventData: object }>}
 */
async function executeTransition({
  candidateId,
  toState,
  triggeredBy,
  remarks = "",
  payload = {},
}) {
  const candidate = await Candidate.findById(candidateId);
  if (!candidate) {
    throw new StateTransitionError("Candidate not found", 404, { candidateId });
  }

  const fromState = candidate.currentState;
  validateTransition(fromState, toState);

  // Optimistic concurrency guard: only update if currentState hasn't changed since read.
  const updatedCandidate = await Candidate.findOneAndUpdate(
    { _id: candidateId, currentState: fromState },
    { $set: { currentState: toState } },
    { new: true }
  );

  if (!updatedCandidate) {
    throw new StateTransitionError(
      "Candidate state was modified concurrently. Please retry.",
      409,
      { candidateId, fromState, toState }
    );
  }

  const timestamp = new Date();
  const idempotencyKey = `${candidateId}:${fromState}:${toState}:${timestamp.getTime()}`;

  const eventData = {
    candidateId: updatedCandidate._id.toString(),
    fromState,
    toState,
    triggeredBy: triggeredBy.toString(),
    remarks,
    payload,
    timestamp: timestamp.toISOString(),
    idempotencyKey,
  };

  return { candidate: updatedCandidate, eventData };
}

module.exports = {
  TRANSITIONS,
  StateTransitionError,
  getAllowedTransitions,
  canTransition,
  isTerminalState,
  validateTransition,
  executeTransition,
};
