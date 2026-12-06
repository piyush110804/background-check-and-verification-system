const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

let io = null;

/**
 * Attaches Socket.io to the HTTP server and enforces JWT authentication
 * on the WebSocket handshake before allowing clients into live rooms.
 *
 * @param {import("http").Server} httpServer
 * @returns {import("socket.io").Server}
 */
function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });

  io.use((socket, next) => {
    const authToken = socket.handshake.auth?.token;
    const header = socket.handshake.headers?.authorization;
    const rawToken =
      authToken ||
      (typeof header === "string" && header.startsWith("Bearer ")
        ? header.slice(7).trim()
        : null);

    if (!rawToken) {
      return next(new Error("Authentication token required"));
    }

    try {
      const decoded = jwt.verify(rawToken, process.env.JWT_SECRET);
      socket.user = {
        id: decoded.id,
        email: decoded.email,
        role: decoded.role,
      };
      return next();
    } catch {
      return next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    socket.join("verifiers");
    socket.join(`role:${socket.user.role}`);
  });

  return io;
}

/**
 * Broadcasts a live state transition update to all authenticated WebSocket clients.
 * @param {object} eventData
 */
function broadcastTransition(eventData) {
  if (!io) return;

  io.to("verifiers").emit("candidate:transition", {
    candidateId: eventData.candidateId,
    fromState: eventData.fromState,
    toState: eventData.toState,
    triggeredBy: eventData.triggeredBy,
    remarks: eventData.remarks || "",
    timestamp: eventData.timestamp,
  });
}

async function closeSocket() {
  if (io) {
    await io.close();
    io = null;
  }
}

module.exports = {
  initSocket,
  broadcastTransition,
  closeSocket,
};
