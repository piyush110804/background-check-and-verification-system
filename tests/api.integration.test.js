require("dotenv").config();
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { io: ioClient } = require("socket.io-client");

const { httpServer } = require("../src/server");
const User = require("../src/models/User");
const Candidate = require("../src/models/Candidate");
const Event = require("../src/models/Event");
const redis = require("../src/config/redis");
const { closeEventBus } = require("../src/services/eventEmitter");
const { recordAuditEvent } = require("../src/services/auditService");
const { closeSocket } = require("../src/services/socketService");
const { registerAiHandler } = require("../src/workers/aiHook");

let baseUrl;
const testDbUri = "mongodb://127.0.0.1:27017/verification-platform-test";

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function waitForEventCount(candidateId, expectedCount, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await Event.countDocuments({ candidateId });
    if (count >= expectedCount) return count;
    await new Promise((r) => setTimeout(r, 50));
  }
  return Event.countDocuments({ candidateId });
}

describe("Verification Platform API & WebSocket Integration", () => {
  before(async () => {
    await mongoose.connect(testDbUri);
    await Promise.all([
      User.deleteMany({}),
      Candidate.deleteMany({}),
      Event.deleteMany({}),
    ]);

    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const { port } = httpServer.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await closeSocket();
    await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await closeEventBus();
    redis.disconnect();
  });

  it("runs auth, RBAC, FSM transitions, WebSocket broadcasts, AI hook, and idempotent audit logs end-to-end", async () => {
    // Track AI hook invocations during workflow transitions
    const aiChecksTriggered = [];
    registerAiHandler((ctx) => {
      aiChecksTriggered.push(ctx);
    });

    // 1. Register verifier & admin, reject bad email and duplicate email
    const badEmailReg = await api("/api/auth/register", {
      method: "POST",
      body: { email: "not-an-email", password: "password123" },
    });
    assert.equal(badEmailReg.status, 400);

    const verifierReg = await api("/api/auth/register", {
      method: "POST",
      body: { email: "verifier@fadv.test", password: "password123", role: "verifier" },
    });
    assert.equal(verifierReg.status, 201);
    const verifierToken = verifierReg.data.token;

    const dupReg = await api("/api/auth/register", {
      method: "POST",
      body: { email: "verifier@fadv.test", password: "password123" },
    });
    assert.equal(dupReg.status, 409);

    const verifierLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: "verifier@fadv.test", password: "password123" },
    });
    assert.equal(verifierLogin.status, 200);
    assert.ok(verifierLogin.data.token);

    const adminReg = await api("/api/auth/register", {
      method: "POST",
      body: { email: "admin@fadv.test", password: "password123", role: "admin" },
    });
    assert.equal(adminReg.status, 201);
    const adminToken = adminReg.data.token;

    // 2. Unauthenticated request & RBAC checks
    const noAuth = await api("/api/candidates");
    assert.equal(noAuth.status, 401);

    const forbiddenStats = await api("/api/candidates/stats", { token: verifierToken });
    assert.equal(forbiddenStats.status, 403);

    // 3. Connect authenticated Socket.io client (and verify unauthenticated client fails)
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const badSocket = ioClient(baseUrl, { transports: ["websocket"] });
          badSocket.on("connect", () => {
            badSocket.disconnect();
            resolve();
          });
          badSocket.on("connect_error", (err) => {
            badSocket.disconnect();
            reject(err);
          });
        }),
      /Authentication token required/
    );

    const socket = ioClient(baseUrl, {
      auth: { token: verifierToken },
      transports: ["websocket"],
    });
    await new Promise((resolve, reject) => {
      socket.on("connect", resolve);
      socket.on("connect_error", reject);
    });

    const receivedSocketEvents = [];
    socket.on("candidate:transition", (payload) => {
      receivedSocketEvents.push(payload);
    });

    // 4. Create candidate (starts at SUBMITTED)
    const created = await api("/api/candidates", {
      method: "POST",
      token: verifierToken,
      body: { name: "Rahul Sharma", email: "rahul@example.com", metadata: { docType: "Passport" } },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.candidate.currentState, "SUBMITTED");
    assert.deepEqual(created.data.allowedNextStates, ["ID_VERIFICATION"]);
    const candidateId = created.data.candidate._id;

    // 5. Reject illegal state skip (SUBMITTED -> APPROVED)
    const illegal = await api(`/api/candidates/${candidateId}/transition`, {
      method: "PATCH",
      token: verifierToken,
      body: { toState: "APPROVED", remarks: "Trying to skip" },
    });
    assert.equal(illegal.status, 400);
    assert.match(illegal.data.error, /Invalid transition/);

    // 6. Walk valid workflow: SUBMITTED -> ID_VERIFICATION -> BACKGROUND_CHECK -> REVIEW -> ON_HOLD -> REVIEW -> APPROVED
    const steps = [
      ["ID_VERIFICATION", "Passport verified"],
      ["BACKGROUND_CHECK", "Degree and criminal check initiated"],
      ["REVIEW", "Checks cleared, ready for final review"],
      ["ON_HOLD", "Need signed consent form"],
      ["REVIEW", "Consent form received"],
      ["APPROVED", "All verification stages passed"],
    ];

    for (const [toState, remarks] of steps) {
      const res = await api(`/api/candidates/${candidateId}/transition`, {
        method: "PATCH",
        token: verifierToken,
        body: { toState, remarks },
      });
      assert.equal(res.status, 200, `Failed moving to ${toState}: ${JSON.stringify(res.data)}`);
      assert.equal(res.data.candidate.currentState, toState);
    }

    // Wait briefly for socket and async audit events
    await waitForEventCount(candidateId, 7);
    await new Promise((r) => setTimeout(r, 100));
    socket.disconnect();

    // Verify WebSocket client received real-time events (1 creation + 6 transitions)
    assert.equal(receivedSocketEvents.length, 7);
    assert.equal(receivedSocketEvents[0].toState, "SUBMITTED");
    assert.equal(receivedSocketEvents[6].toState, "APPROVED");

    // Verify AI Worker Hook fired for ID_VERIFICATION and BACKGROUND_CHECK
    assert.deepEqual(
      aiChecksTriggered.map((c) => c.checkType),
      ["document_ocr_check", "risk_scoring_check"]
    );

    // 7. Verify async audit trail & pagination/filtering
    const auditRes = await api(`/api/events/${candidateId}`, { token: verifierToken });
    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.data.count, 7);
    assert.equal(auditRes.data.events[0].fromState, "NONE");
    assert.equal(auditRes.data.events[6].toState, "APPROVED");

    const filteredCandidates = await api("/api/candidates?state=APPROVED&page=1&limit=10", {
      token: verifierToken,
    });
    assert.equal(filteredCandidates.status, 200);
    assert.equal(filteredCandidates.data.candidates.length, 1);
    assert.equal(filteredCandidates.data.pagination.total, 1);

    // 8. Verify idempotency guard prevents duplicate event creation
    const sampleEvent = auditRes.data.events[1];
    const dupResult = await recordAuditEvent({
      candidateId: sampleEvent.candidateId,
      fromState: sampleEvent.fromState,
      toState: sampleEvent.toState,
      triggeredBy: sampleEvent.triggeredBy._id,
      remarks: sampleEvent.remarks,
      idempotencyKey: sampleEvent.idempotencyKey,
    });
    assert.equal(dupResult.skipped, true);

    // 9. Admin stats endpoint
    const adminStats = await api("/api/candidates/stats", { token: adminToken });
    assert.equal(adminStats.status, 200);
    assert.equal(adminStats.data.totalCandidates, 1);
    assert.equal(adminStats.data.byState.APPROVED, 1);
    assert.equal(adminStats.data.totalEvents, 7);
  });
});
