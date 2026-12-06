/**
 * Future Plug-in Hook for automated AI/ML checks (OCR, fraud/risk scoring, etc.).
 * Triggered asynchronously from the event bus without blocking the API or audit worker.
 */

const AI_STAGE_TRIGGERS = Object.freeze({
  ID_VERIFICATION: "document_ocr_check",
  BACKGROUND_CHECK: "risk_scoring_check",
});

const customHandlers = [];

/**
 * Registers an optional AI plug-in callback for verification stage events.
 * @param {(context: object) => Promise<void> | void} handler
 */
function registerAiHandler(handler) {
  if (typeof handler === "function") {
    customHandlers.push(handler);
  }
}

/**
 * Evaluates whether a state transition should trigger an AI plug-in hook.
 * Runs non-blockingly and swallows plug-in failures so core verification never breaks.
 *
 * @param {object} eventData
 * @returns {Promise<{ triggered: boolean, checkType?: string }>}
 */
async function runAiVerificationHook(eventData) {
  const checkType = AI_STAGE_TRIGGERS[eventData.toState];
  if (!checkType) {
    return { triggered: false };
  }

  const context = {
    candidateId: eventData.candidateId,
    fromState: eventData.fromState,
    toState: eventData.toState,
    checkType,
    timestamp: eventData.timestamp,
  };

  for (const handler of customHandlers) {
    try {
      await handler(context);
    } catch (err) {
      console.error(`[AIHook] Plug-in error for ${checkType}:`, err.message);
    }
  }

  return { triggered: true, checkType };
}

module.exports = {
  AI_STAGE_TRIGGERS,
  registerAiHandler,
  runAiVerificationHook,
};
