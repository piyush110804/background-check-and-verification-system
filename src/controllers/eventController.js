const Candidate = require("../models/Candidate");
const Event = require("../models/Event");

/**
 * GET /api/events/:candidateId
 * Returns the full chronological, append-only audit trail for a candidate.
 */
async function getCandidateEvents(req, res, next) {
  try {
    const { candidateId } = req.params;

    const candidate = await Candidate.findById(candidateId).select("_id name currentState");
    if (!candidate) {
      return res.status(404).json({ error: "Candidate not found" });
    }

    const events = await Event.find({ candidateId })
      .populate("triggeredBy", "email role")
      .sort({ timestamp: 1 });

    return res.status(200).json({
      candidate,
      count: events.length,
      events,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/events
 * Admin-only paginated view of recent audit events across all candidates.
 */
async function getAllEvents(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [events, total] = await Promise.all([
      Event.find()
        .populate("candidateId", "name email currentState")
        .populate("triggeredBy", "email role")
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit),
      Event.countDocuments(),
    ]);

    return res.status(200).json({
      events,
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

module.exports = { getCandidateEvents, getAllEvents };
