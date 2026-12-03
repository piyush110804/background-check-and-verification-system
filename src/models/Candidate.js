const mongoose = require("mongoose");

const STATES = [
  "SUBMITTED",
  "ID_VERIFICATION",
  "BACKGROUND_CHECK",
  "REVIEW",
  "APPROVED",
  "REJECTED",
  "ON_HOLD",
];

const candidateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    currentState: {
      type: String,
      enum: STATES,
      default: "SUBMITTED",
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Candidate", candidateSchema);
