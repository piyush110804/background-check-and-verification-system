const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  TRANSITIONS,
  StateTransitionError,
  getAllowedTransitions,
  canTransition,
  isTerminalState,
  validateTransition,
} = require("../src/services/stateMachine");

describe("Finite State Machine", () => {
  it("allows every valid forward and hold transition", () => {
    const validPairs = [
      ["SUBMITTED", "ID_VERIFICATION"],
      ["ID_VERIFICATION", "BACKGROUND_CHECK"],
      ["ID_VERIFICATION", "REJECTED"],
      ["BACKGROUND_CHECK", "REVIEW"],
      ["BACKGROUND_CHECK", "REJECTED"],
      ["REVIEW", "APPROVED"],
      ["REVIEW", "REJECTED"],
      ["REVIEW", "ON_HOLD"],
      ["ON_HOLD", "REVIEW"],
      ["ON_HOLD", "REJECTED"],
    ];

    for (const [fromState, toState] of validPairs) {
      assert.equal(canTransition(fromState, toState), true, `${fromState} -> ${toState} should be valid`);
      assert.doesNotThrow(() => validateTransition(fromState, toState));
    }
  });

  it("blocks illegal stage skips and backward transitions", () => {
    const invalidPairs = [
      ["SUBMITTED", "APPROVED"],
      ["SUBMITTED", "BACKGROUND_CHECK"],
      ["ID_VERIFICATION", "SUBMITTED"],
      ["BACKGROUND_CHECK", "APPROVED"],
      ["ON_HOLD", "APPROVED"],
      ["APPROVED", "REJECTED"],
      ["REJECTED", "REVIEW"],
    ];

    for (const [fromState, toState] of invalidPairs) {
      assert.equal(canTransition(fromState, toState), false, `${fromState} -> ${toState} should be blocked`);
      assert.throws(
        () => validateTransition(fromState, toState),
        (err) => err instanceof StateTransitionError && err.statusCode === 400
      );
    }
  });

  it("identifies terminal states accurately", () => {
    assert.equal(isTerminalState("APPROVED"), true);
    assert.equal(isTerminalState("REJECTED"), true);
    assert.equal(isTerminalState("REVIEW"), false);
    assert.equal(isTerminalState("ON_HOLD"), false);
  });

  it("returns defensive copies of allowed next states", () => {
    const next = getAllowedTransitions("REVIEW");
    assert.deepEqual(next, ["APPROVED", "REJECTED", "ON_HOLD"]);
    next.push("MUTATED");
    assert.deepEqual(TRANSITIONS.REVIEW, ["APPROVED", "REJECTED", "ON_HOLD"]);
  });

  it("rejects unknown current or target states", () => {
    assert.throws(() => validateTransition("NON_EXISTENT", "ID_VERIFICATION"), StateTransitionError);
    assert.throws(() => validateTransition("SUBMITTED", "NON_EXISTENT"), StateTransitionError);
  });
});
