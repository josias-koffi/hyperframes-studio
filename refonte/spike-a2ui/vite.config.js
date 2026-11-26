import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { createDirector } from "./server/director.js";

// L'« API » du spike, servie par Vite : un flux SSE (agent → interface) et deux POST (interface → agent).
// Dans le Studio, ce rôle revient à l'API NestJS et au SSE des jobs, qui existent déjà.
function agentBridge() {
  return {
    name: "agent-bridge",
    configureServer(server) {
      const clients = new Set();
      const log = [];
      const send = (messages) => {
        for (const m of messages) {
          log.push(m);
          const line = `data: ${JSON.stringify(m)}\n\n`;
          for (const res of clients) res.write(line);
        }
      };
      const director = createDirector(send);

      const readJson = (req) =>
        new Promise((resolve) => {
          let body = "";
          req.on("data", (c) => (body += c));
          req.on("end", () => resolve(body ? JSON.parse(body) : {}));
        });

      server.middlewares.use(async (req, res, next) => {
        if (req.url === "/agent/stream") {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
          for (const m of log) res.write(`data: ${JSON.stringify(m)}\n\n`);
          clients.add(res);
          req.on("close", () => clients.delete(res));
          return;
        }
        if (req.url === "/agent/message" && req.method === "POST") {
          const { text } = await readJson(req);
          res.end("ok");
          director.onUserText(text);
          return;
        }
        if (req.url === "/agent/outbound" && req.method === "POST") {
          const msg = await readJson(req);
          res.end("ok");
          console.log("[renderer → agent]", JSON.stringify(msg));
          if (msg.action) director.onAction(msg.action);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({ plugins: [react(), agentBridge()] });
