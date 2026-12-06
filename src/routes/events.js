const express = require("express");
const { getCandidateEvents, getAllEvents } = require("../controllers/eventController");
const { authenticate, authorize } = require("../middlewares/auth");

const router = express.Router();

router.use(authenticate);

router.get("/", authorize("admin"), getAllEvents);
router.get("/:candidateId", authorize("admin", "verifier"), getCandidateEvents);

module.exports = router;
