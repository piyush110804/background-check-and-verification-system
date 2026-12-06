const express = require("express");
const {
  createCandidate,
  getCandidates,
  getCandidateById,
  transitionCandidate,
  getStats,
} = require("../controllers/candidateController");
const { authenticate, authorize } = require("../middlewares/auth");

const router = express.Router();

router.use(authenticate);

router.get("/stats", authorize("admin"), getStats);
router.post("/", authorize("admin", "verifier"), createCandidate);
router.get("/", authorize("admin", "verifier"), getCandidates);
router.get("/:id", authorize("admin", "verifier"), getCandidateById);
router.patch("/:id/transition", authorize("admin", "verifier"), transitionCandidate);

module.exports = router;
