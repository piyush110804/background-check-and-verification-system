require("dotenv").config();
const { Worker } = require("bullmq");
const connectDB = require("../config/db");
const redis = require("../config/redis");
const { AUDIT_QUEUE_NAME } = require("../services/eventEmitter");
const { recordAuditEvent } = require("../services/auditService");

async function startWorker() {
  await connectDB();

  const worker = new Worker(
    AUDIT_QUEUE_NAME,
    async (job) => {
      const result = await recordAuditEvent(job.data);
      if (result.skipped) {
        console.log(`[AuditWorker] Skipped duplicate event: ${job.data.idempotencyKey}`);
      } else {
        console.log(
          `[AuditWorker] Logged transition ${job.data.fromState} -> ${job.data.toState} for candidate ${job.data.candidateId}`
        );
      }
      return result;
    },
    {
      connection: redis,
      concurrency: 5,
    }
  );

  worker.on("failed", (job, err) => {
    console.error(`[AuditWorker] Job ${job?.id} failed:`, err.message);
  });

  console.log(`[AuditWorker] Listening on queue "${AUDIT_QUEUE_NAME}"...`);

  const shutdown = async () => {
    console.log("[AuditWorker] Shutting down...");
    await worker.close();
    await redis.quit();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorker().catch((err) => {
  console.error("[AuditWorker] Startup failed:", err);
  process.exit(1);
});
