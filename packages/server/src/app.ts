import express, { type Express, type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { config } from "./config.js";

/** Express side of the server: health, voice tokens and the built client. */
export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    const origin = _req.headers.origin;
    if (origin && (config.clientOrigins.includes(origin) || config.clientOrigins.length === 0)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    if (_req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, game: config.gameId, uptime: Math.round(process.uptime()) });
  });

  // LiveKit is optional. Without it the client shows Mic and Camera as off.
  app.post("/api/voice-token", (_req: Request, res: Response) => {
    const hasVoice = Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY);
    if (!hasVoice) {
      res.status(501).json({ error: "Voice is not configured on this server" });
      return;
    }
    res.status(501).json({ error: "Voice tokens are not implemented yet" });
  });

  if (config.clientDir) {
    const dir = path.resolve(config.clientDir);
    const noCache = (req: Request, res: Response, next: NextFunction) => {
      if (/\.(html|webmanifest)$|\/sw\.js$|\/$/.test(req.path)) res.setHeader("Cache-Control", "no-cache");
      next();
    };
    app.use(noCache);
    app.use(express.static(dir, { index: false }));
    app.get("*", (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith("/api") || req.path === "/health") return next();
      res.sendFile(path.join(dir, "index.html"), (err) => {
        if (err) next();
      });
    });
  }

  return app;
}
