require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const connectDB = require("./config/db");
const errorHandler = require("./middlewares/errorHandler");
const { createRateLimiter } = require("./middlewares/rateLimiter");
const { initSocket } = require("./services/socketService");

const app = express();
const httpServer = http.createServer(app);
initSocket(httpServer);

// Middleware
app.use(cors());
app.use(express.json());
app.use(
  "/api",
  createRateLimiter({ windowMs: 60 * 1000, max: 120 })
);

// Routes
app.use(
  "/api/auth",
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: "Too many authentication requests, please try again later",
  }),
  require("./routes/auth")
);
app.use("/api/candidates", require("./routes/candidates"));
app.use("/api/events", require("./routes/events"));

app.get("/health", (req, res) => res.json({ status: "ok" }));

// Centralized error handler (must be registered after routes)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB().then(() => {
    httpServer.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  });
}

module.exports = { app, httpServer };
