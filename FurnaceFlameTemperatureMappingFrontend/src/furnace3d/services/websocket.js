// src/furnace3d/services/websocket.js
let socket = null;

export function connectWebSocket(runId, onMessage) {
  const wsUrlTemplate = import.meta.env.VITE_WS_URL;
  if (!wsUrlTemplate) return null;

  const wsUrl = wsUrlTemplate.replaceAll("{runId}", encodeURIComponent(runId));
  disconnectWebSocket();
  socket = new WebSocket(wsUrl);
  socket.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === "update" && data.payload) onMessage(data.payload);
    } catch (error) {
      console.warn("Ignoring invalid live-update message:", error);
    }
  };
  socket.onerror = () => {};
  return socket;
}

export function disconnectWebSocket() {
  if (socket) {
    socket.close();
    socket = null;
  }
}
