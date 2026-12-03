# Event-Driven Verification & Audit Platform

## Overview
A platform to manage candidates through verification stages. Every state transition emits events, processed asynchronously via queues, and logged to an immutable audit trail.

## Tech Stack
- **Backend:** Node.js, Express, MongoDB, Redis, BullMQ
- **Frontend:** React (later)
- **Auth:** JWT + bcrypt

---

## State Machine

```
SUBMITTED → ID_VERIFICATION → BACKGROUND_CHECK → REVIEW → APPROVED
                                                       ↘ REJECTED
                                                       ↘ ON_HOLD
```

### Valid Transitions
```
SUBMITTED         → ID_VERIFICATION
ID_VERIFICATION   → BACKGROUND_CHECK, REJECTED
BACKGROUND_CHECK  → REVIEW, REJECTED
REVIEW            → APPROVED, REJECTED, ON_HOLD
ON_HOLD           → REVIEW, REJECTED
```

---

## Project Structure (already scaffolded)

```
verification-platform/
├── .env
├── .gitignore
├── package.json
├── client/                        ← React (build later)
└── src/
    ├── server.js                  ← Express entry point (DONE)
    ├── config/
    │   ├── db.js                  ← MongoDB connection (DONE)
    │   └── redis.js               ← Redis connection (DONE)
    ├── models/
    │   ├── User.js                ← email, password, role (admin/verifier)
    │   ├── Candidate.js           ← name, email, currentState, metadata, timestamps
    │   └── Event.js               ← candidateId, fromState, toState, triggeredBy, payload, timestamp (APPEND-ONLY)
    ├── services/
    │   ├── stateMachine.js        ← define valid transitions, validate & execute transition
    │   └── eventEmitter.js        ← on transition → push job to BullMQ queue
    ├── controllers/
    │   ├── authController.js      ← register, login
    │   ├── candidateController.js ← create candidate, get candidates, trigger transition
    │   └── eventController.js     ← get audit log for a candidate
    ├── routes/
    │   ├── auth.js
    │   ├── candidates.js
    │   └── events.js
    ├── workers/
    │   └── auditWorker.js         ← BullMQ worker: consumes queue, writes Event to DB
    ├── middlewares/
    │   └── auth.js                ← JWT verification middleware
    └── utils/
```

---

## API Endpoints

### Auth
- `POST /api/auth/register` — register user (admin/verifier)
- `POST /api/auth/login` — returns JWT

### Candidates
- `POST /api/candidates` — create new candidate (state = SUBMITTED)
- `GET /api/candidates` — list all candidates (with filters by state)
- `GET /api/candidates/:id` — get single candidate
- `PATCH /api/candidates/:id/transition` — trigger state transition
  - Body: `{ "toState": "ID_VERIFICATION", "remarks": "..." }`
  - Validates transition using state machine
  - Pushes audit event to BullMQ queue

### Audit Events
- `GET /api/events/:candidateId` — get full audit trail for a candidate

---

## Key Architecture Decisions

1. **State Machine** — build from scratch, NOT using XState. A simple object mapping `currentState → [allowedNextStates]`. Validate before transitioning.

2. **Event Sourcing (lite)** — the `events` collection is append-only. Never update or delete. Each entry records who changed what, from which state to which state, and when.

3. **Async Processing** — state transitions don't write to the events collection directly. They push a job to a BullMQ queue. A separate worker process consumes the queue and writes the event. This decouples the API from logging.

4. **Idempotency** — if the worker fails and retries, it should not create duplicate events. Use a unique key (candidateId + timestamp + toState) to prevent duplicates.

---

## Build Order
1. ~~Project setup & config~~ ✅
2. Models (Candidate, Event, User)
3. State machine service
4. Candidate routes & controller (create + transition)
5. BullMQ queue integration (push job on transition)
6. Audit worker (consume queue, write events)
7. Event routes (fetch audit log)
8. Auth (User model, register/login, JWT middleware)
9. Frontend (React dashboard)
