const mongoose = require("mongoose");

const eventSchema = new mongoose.Schema({
  candidateId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Candidate",
    required: true,
    index: true,
  },
  fromState: {
    type: String,
    required: true,
  },
  toState: {
    type: String,
    required: true,
  },
  triggeredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  remarks: {
    type: String,
    default: "",
  },
  payload: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  timestamp: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
  // Unique key to prevent duplicate events on worker retry
  idempotencyKey: {
    type: String,
    unique: true,
    required: true,
  },
});

module.exports = mongoose.model("Event", eventSchema);
