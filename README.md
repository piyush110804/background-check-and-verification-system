# Event-Driven Background Verification & Audit Platform

An event-driven backend platform for managing candidate background verification workflows with a custom **Finite State Machine**, **optimistic concurrency control**, **asynchronous audit logging (BullMQ + Redis)**, **idempotent event persistence**, **JWT + RBAC**, and **real-time WebSocket updates (Socket.io)**.

---

## Architecture

```
REST (JWT + RBAC) & WebSockets (Socket.io)
                 │
                 ▼
      Express.js API Server
  [Rate Limiter] -> [Auth / RBAC] -> [Controllers] -> [State Machine]
                                                             │
                    ┌────────────────────────────────────────┴─────────────────────┐
                    │ (Atomic Update)                                              │ (Emit Event)
                    ▼                                                              ▼
                MongoDB                                                    Async Event Bus
        - users / candidates                                      (BullMQ/Redis + EventEmitter fallback)
        - events (append-only)                                        ┌────────────┼────────────┐
                    ▲                                                 ▼            ▼            ▼
                    └─────────────── [Audit Worker / Service] ────────┘   [Socket.io]   [AI Hook]
```

### Verification State Machine
```
SUBMITTED ──► ID_VERIFICATION ──► BACKGROUND_CHECK ──► REVIEW ──► APPROVED
                    │                    │                │
                    ▼                    ▼                ├──► ON_HOLD ──► REVIEW / REJECTED
                 REJECTED             REJECTED            └──► REJECTED
```

---

## Key Engineering Highlights

- **Custom Finite State Machine (`src/services/stateMachine.js`):** Strictly enforces valid stage transitions and blocks illegal skips (e.g., `SUBMITTED -> APPROVED`).
- **Optimistic Concurrency Guard:** Uses atomic `Candidate.findOneAndUpdate({ _id, currentState })` to prevent concurrent double-transitions (`409 Conflict`).
- **Append-Only Audit Trail (`src/models/Event.js` & `src/services/auditService.js`):** Every state transition records `fromState`, `toState`, `triggeredBy`, `remarks`, immutable `timestamp`, and a unique `idempotencyKey` (handling MongoDB duplicate-key `11000` safely on worker retries).
- **Decoupled Async Processing (`src/services/eventEmitter.js` & `src/workers/auditWorker.js`):** Pushes audit jobs to **BullMQ (Redis)** with exponential retry backoff, and automatically falls back to Node's `EventEmitter` if Redis is unavailable locally.
- **Authenticated Real-Time Updates (`src/services/socketService.js`):** Broadcasts `candidate:transition` events over **Socket.io** only to JWT-authenticated clients.
- **Extensible AI Hook (`src/workers/aiHook.js`):** Plug-in listener for future OCR / risk scoring checks when candidates enter `ID_VERIFICATION` or `BACKGROUND_CHECK`.
- **Security & Validation:** `bcryptjs` password hashing, JWT RBAC (`admin` / `verifier`), fixed-window IP rate limiting (`src/middlewares/rateLimiter.js`), and centralized error handling.

---

## API Endpoints

### Auth
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register `admin` or `verifier` |
| `POST` | `/api/auth/login` | Public | Login and receive JWT |
| `GET` | `/api/auth/me` | Authenticated | Get current user profile |

### Candidates
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/candidates` | `admin`, `verifier` | Create candidate (starts at `SUBMITTED`) |
| `GET` | `/api/candidates` | `admin`, `verifier` | List candidates (`?state=`, `?page=`, `?limit=`) |
| `GET` | `/api/candidates/:id` | `admin`, `verifier` | Get candidate + `allowedNextStates` |
| `PATCH` | `/api/candidates/:id/transition` | `admin`, `verifier` | Validate & execute state transition |
| `GET` | `/api/candidates/stats` | `admin` | Stage counts & audit summary via MongoDB aggregation |

### Audit Events
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/events/:candidateId` | `admin`, `verifier` | Full chronological audit trail for a candidate |
| `GET` | `/api/events` | `admin` | Paginated global audit log |

---

## Running Locally

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure `.env`**
   ```env
   PORT=5000
   MONGO_URI=mongodb://localhost:27017/verification-platform
   REDIS_HOST=127.0.0.1
   REDIS_PORT=6379
   JWT_SECRET=your_secret_here
   ```

3. **Start the API server**
   ```bash
   npm run dev
   ```

4. *(Optional, when Redis is running)* **Start the BullMQ audit worker** in a second terminal:
   ```bash
   npm run worker
   ```

5. **Run all tests** (uses Node's built-in test runner against local MongoDB):
   ```bash
   npm test
   ```
