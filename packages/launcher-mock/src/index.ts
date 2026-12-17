// A small stand-in for the family launcher, for local play and server tests.
// It signs player tokens, shows the game, and records match results, the same way
// the real launcher does.
import express, { type Request, type Response } from "express";
import { createHmac, createSign, generateKeyPairSync, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { mockLook } from "./looks.js";

const PORT = Number(process.env.PORT ?? 4000);
const GAME_ID = process.env.GAME_ID ?? "spellwake";
const ISSUER = "family-game-launcher";
const RESULT_SECRET = process.env.LAUNCHER_RESULT_SECRET ?? "";
const DATA_DIR = process.env.DATA_DIR ?? ".data-launcher";
const JWT_LIFETIME = 3600;

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" }) as { kty: string; crv: string; x: string; y: string };
const KID = "mock-key-1";
const JWKS = { keys: [{ ...jwk, kid: KID, use: "sig", alg: "ES256" }] };

interface Player {
  id: string;
  name: string;
}

const players = new Map<string, Player>();
const settings = new Map<string, Record<string, unknown>>();
const matches: Array<Record<string, unknown>> = [];

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function signPlayerToken(player: Player, game = GAME_ID, lifetime = JWT_LIFETIME): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: KID }));
  const payload = b64url(
    JSON.stringify({
      sub: player.id,
      name: player.name,
      aud: game,
      iss: ISSUER,
      iat: now,
      exp: now + lifetime,
      fam: "mock-family",
    }),
  );
  const signer = createSign("SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  const sig = signer.sign({ key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${header}.${payload}.${b64url(sig)}`;
}

function verifyResultSignature(raw: string, header: string | undefined): boolean {
  if (!RESULT_SECRET) return true;
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = createHmac("sha256", RESULT_SECRET).update(`${t}.${raw}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

function playerFromRequest(req: Request): Player | null {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as {
      sub?: string;
      name?: string;
      exp?: number;
    };
    if (!payload.sub || (payload.exp && payload.exp * 1000 < Date.now())) return null;
    return { id: payload.sub, name: payload.name ?? "Player" };
  } catch {
    return null;
  }
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((_req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
  next();
});

app.get("/api/v1/jwks.json", (_req, res) => res.json(JWKS));

app.post("/api/v1/login", (req: Request, res: Response) => {
  const name = String((req.body as { name?: string })?.name ?? "").trim().slice(0, 30) || "Player";
  const id = `p-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const player = { id, name };
  players.set(id, player);
  res.json({ token: signPlayerToken(player), player });
});

app.post("/api/v1/games/:id/token", (req: Request, res: Response) => {
  const player = playerFromRequest(req);
  if (!player) {
    res.status(401).json({ error: "Sign-in expired" });
    return;
  }
  res.json({ token: signPlayerToken(player, String(req.params.id)) });
});

app.get("/api/v1/me", (req: Request, res: Response) => {
  const player = playerFromRequest(req);
  if (!player) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }
  res.json({ id: player.id, displayName: player.name, color: "#8ecae6", role: "player", avatar: null });
});

// Dev stand-in for the launcher's looks: every dev player gets sample Locker looks (MOCK_LOOKS=off to stop).
app.get("/api/v1/looks", (req: Request, res: Response) => {
  if (!playerFromRequest(req)) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }
  const ids = String(req.query.ids ?? "").split(",").filter(Boolean).slice(0, 20);
  res.json({ looks: Object.fromEntries(ids.map((id) => [id, mockLook(id, id)])) });
});

app.get("/api/v1/me/settings", (req: Request, res: Response) => {
  const player = playerFromRequest(req);
  if (!player) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }
  res.json(settings.get(player.id) ?? { shared: {}, game: {} });
});

app.put("/api/v1/me/settings", (req: Request, res: Response) => {
  const player = playerFromRequest(req);
  if (!player) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }
  const body = (req.body ?? {}) as { shared?: object; game?: object };
  const current = settings.get(player.id) ?? { shared: {}, game: {} };
  settings.set(player.id, {
    shared: { ...(current.shared as object), ...(body.shared ?? {}) },
    game: { ...(current.game as object), ...(body.game ?? {}) },
  });
  res.json(settings.get(player.id));
});

app.post("/api/v1/matches", (req: Request, res: Response) => {
  const raw = JSON.stringify(req.body);
  const signature = req.header("x-game-signature");
  if (!verifyResultSignature(raw, signature)) {
    res.status(401).json({ error: "Bad signature" });
    return;
  }
  const body = req.body as {
    matchId?: string;
    ranked?: boolean;
    ladder?: string | null;
    seats?: Array<{ playerId: string | null; place: number; bot: boolean }>;
  };
  if (!body.matchId) {
    res.status(400).json({ error: "matchId is required" });
    return;
  }
  if (matches.some((m) => m.matchId === body.matchId)) {
    res.status(409).json({ matchId: body.matchId, ratings: [] });
    return;
  }
  matches.push(body as unknown as Record<string, unknown>);
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  appendFileSync(path.join(DATA_DIR, "matches.jsonl"), `${raw}\n`);

  const ratings = (body.seats ?? [])
    .filter((seat) => !seat.bot && seat.playerId)
    .map((seat) => {
      const before = 1200;
      const after = before + (body.ranked && body.seats && body.seats.length > 1 ? (seat.place === 1 ? 25 : -15) : 0);
      return {
        playerId: seat.playerId,
        ladder: body.ladder ?? null,
        before,
        after,
        overallBefore: 1200,
        overallAfter: 1200 + (after - before),
      };
    });
  res.status(201).json({ matchId: body.matchId, ratings });
});

app.get("/api/v1/matches", (_req, res) => res.json({ matches }));

// A one-page launcher stand-in.
app.get("/", (req: Request, res: Response) => {
  const name = String(req.query.name ?? "Cade");
  const player = { id: `p-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name };
  const token = signPlayerToken(player);
  const gameUrl = `/play/${GAME_ID}/#lt=${token}`;
  res.type("html").send(`<!doctype html><meta charset="utf-8">
<title>Mock launcher</title>
<style>body{font:16px system-ui;background:#11151b;color:#e8eef6;display:grid;place-items:center;height:100vh;margin:0}
main{max-width:640px;padding:32px;background:#1b222b;border-radius:14px}code{background:#0c1016;padding:2px 6px;border-radius:6px}
a{color:#8ecae6}iframe{width:100%;height:520px;border:1px solid #2b3542;border-radius:10px;margin-top:16px}</style>
<main><h1>Mock launcher</h1>
<p>Signed in as <strong>${name}</strong>.</p>
<p>Play link: <a href="${gameUrl}" target="_blank">open the game</a></p>
<iframe src="${gameUrl}" allow="fullscreen; microphone; camera"></iframe>
<p style="opacity:.7">Results: <code>GET /api/v1/matches</code></p></main>`);
});

app.get("/health", (_req, res) => res.json({ ok: true, launcher: "mock", game: GAME_ID }));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[launcher-mock] listening on :${PORT} (game ${GAME_ID})`);
  console.log(`[launcher-mock] open http://localhost:${PORT}/ and sign in`);
});

export { app, JWKS, randomUUID };
