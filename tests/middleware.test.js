const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { createRateLimiter } = require("../src/middlewares/rateLimiter");
const { isValidEmail, isNonEmptyString } = require("../src/utils/validators");

function mockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(name, value) {
      headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe("Rate Limiter & Validators", () => {
  it("allows requests within the limit and blocks excess requests with 429", () => {
    const limiter = createRateLimiter({ windowMs: 10000, max: 2 });
    const req = { ip: "127.0.0.1" };

    let nextCalls = 0;
    limiter(req, mockRes(), () => {
      nextCalls += 1;
    });
    limiter(req, mockRes(), () => {
      nextCalls += 1;
    });
    assert.equal(nextCalls, 2);

    const blockedRes = mockRes();
    limiter(req, blockedRes, () => {
      nextCalls += 1;
    });
    assert.equal(nextCalls, 2);
    assert.equal(blockedRes.statusCode, 429);
    assert.equal(blockedRes.headers["X-RateLimit-Remaining"], "0");
  });

  it("validates emails and non-empty strings", () => {
    assert.equal(isValidEmail("user@example.com"), true);
    assert.equal(isValidEmail("bad-email"), false);
    assert.equal(isValidEmail(""), false);
    assert.equal(isNonEmptyString("Rahul"), true);
    assert.equal(isNonEmptyString("   "), false);
  });
});
