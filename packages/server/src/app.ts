import express, { type Express, type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { config } from "./config.js";
import { verifyPlayerToken } from "./auth.js";
import { voiceToken } from "./voice.js";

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

  // LiveKit is optional. Without it this answers 503 and the client shows Mic and Camera as off.
  app.post("/api/voice-token", async (req: Request, res: Response) => {
    try {
      const header = req.header("authorization") ?? "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      const player = await verifyPlayerToken(token);
      res.json(await voiceToken(player, String(req.body?.room ?? "")));
    } catch (err) {
      const status = (err as { status?: number }).status ?? 401;
      res.status(status).json({ error: (err as Error).message });
    }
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
