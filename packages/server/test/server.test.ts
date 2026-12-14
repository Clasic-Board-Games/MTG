import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server as HttpServer } from "node:http";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "colyseus.js";

const SECRET = "test-secret";

/** A path inside the repo, found from this test file, not from the working folder. */
function repoFile(...parts: string[]): string {
  return fileURLToPath(new URL("../../../" + parts.join("/"), import.meta.url));
}
const received: Array<{ body: Record<string, unknown>; signature: string }> = [];

let fakeLauncher: HttpServer;
let launcherUrl = "";
let gameServer: { port: number } | null = null;
let child: ChildProcess | null = null;

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function startFakeLauncher(): Promise<void> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.method === "POST" && req.url === "/api/v1/matches") {
        let raw = "";
        req.on("data", (chunk) => (raw += chunk));
        req.on("end", () => {
          const signature = String(req.headers["x-game-signature"] ?? "");
          received.push({ body: JSON.parse(raw) as Record<string, unknown>, signature });
          res.writeHead(201, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ matchId: (JSON.parse(raw) as { matchId: string }).matchId, ratings: [] }));
        });
        return;
      }
      res.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      launcherUrl = `http://127.0.0.1:${port}/api`;
      fakeLauncher = server;
      resolve();
    });
  });
}

function signatureIsValid(body: Record<string, unknown>, header: string): boolean {
  const parts = Object.fromEntries(header.split(",").map((part) => part.split("=")));
  if (!parts.t || !parts.v1) return false;
  const expected = createHmac("sha256", SECRET).update(`${parts.t}.${JSON.stringify(body)}`).digest("hex");
  return expected === parts.v1;
}

beforeAll(async () => {
  await startFakeLauncher();
  const port = await freePort();
  const dataDir = mkdtempSync(path.join(tmpdir(), "mtg-server-"));
  Object.assign(process.env, {
    DEV_AUTH: "1",
    BOT_DELAY_MS: "0",
    PORT: String(port),
    DATA_DIR: dataDir,
    LAUNCHER_API_URL: launcherUrl,
    LAUNCHER_RESULT_SECRET: SECRET,
    GAME_ID: "mtg-mockup",
    PRESETS_FILE: repoFile("packages/client/public/presets.json"),
  });
  // Run the server as its own process, the same way the Docker image does.
  // Every path comes from this file, so the test works from any folder.
  const tsxCli = repoFile("node_modules/tsx/dist/cli.mjs");
  child = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: repoFile("packages/server"),
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", () => undefined);
  child.stderr?.on("data", (chunk) => process.stderr.write(chunk));

  gameServer = { port };
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("The game server did not start");
}, 90_000);

afterAll(async () => {
  child?.kill();
  fakeLauncher?.close();
});

/** Starts a table, starts the game, then hands every seat to a computer. */
async function botOnlyGame(options: { ranked: boolean; seats: number; name: string }) {
  const client = new Client(`ws://127.0.0.1:${gameServer!.port}`);
  const room = await client.create("table", {
    token: `dev:${options.name.toLowerCase().replace(/\s+/g, "-")}`,
    name: options.name,
    ranked: options.ranked,
    deckId: "mono-white",
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The table never started")), 20_000);
    room.onMessage("seats", (payload: { started: boolean; seats: unknown[] }) => {
      if (payload.started) {
        clearTimeout(timer);
        resolve();
        return;
      }
      if (payload.seats.length < options.seats) room.send("addBot");
      else room.send("start");
    });
  });

  // Hand every seat to a computer, so the game plays itself out while we watch.
  room.send("autopilot");
  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The game did not finish in time")), 60_000);
    room.onMessage("result", (payload: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
  await room.leave();
  return result;
}

describe("game server", () => {
  it("answers /health", async () => {
    const res = await fetch(`http://127.0.0.1:${gameServer!.port}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; game: string };
    expect(body.ok).toBe(true);
    expect(body.game).toBe("mtg-mockup");
  });

  it("rejects a seat without a player token", async () => {
    const client = new Client(`ws://127.0.0.1:${gameServer!.port}`);
    await expect(client.joinOrCreate("lobby", {})).rejects.toBeTruthy();
  });

  it("plays out a casual game when a person hands over their seat, and sends a signed result", async () => {
    const result = await botOnlyGame({ ranked: false, seats: 4, name: "Casual table" });
    expect(Array.isArray(result.seats)).toBe(true);

    for (let i = 0; i < 600 && received.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(received.length).toBeGreaterThan(0);
    const last = received[received.length - 1];
    expect(signatureIsValid(last.body, last.signature)).toBe(true);
    expect(last.body.game).toBe("mtg-mockup");
    expect(last.body.ranked).toBe(false);
    expect(Array.isArray(last.body.seats)).toBe(true);
    expect((last.body.seats as unknown[]).length).toBe(4);
  }, 90_000);

  it("keeps other players' hands on the server", async () => {
    const client = new Client(`ws://127.0.0.1:${gameServer!.port}`);
    const room = await client.create("table", { token: "dev:hidden", name: "Secret table", deckId: "mono-red" });
    room.send("addBot");
    const view = await new Promise<{ game: { players: Array<{ hand: unknown[] }> }; handSizes: number[] }>((resolve) => {
      let started = false;
      room.onMessage("seats", (payload: { started: boolean }) => {
        if (!payload.started) {
          room.send("start");
        } else if (!started) {
          started = true;
        }
      });
      room.onMessage("state", (payload: { game: { winner: number | null; players: Array<{ hand: unknown[] }> }; handSizes: number[] }) => {
        if (payload.handSizes.some((size) => size > 0)) resolve(payload);
        else room.send("action", { t: "keep" });
      });
    });
    expect(view.game.players[0].hand.length).toBeGreaterThan(0);
    expect(view.game.players[1].hand.length).toBe(0);
    expect(view.handSizes[1]).toBeGreaterThan(0);
    await room.leave();
  }, 60_000);

  /* Counters, poison, activated abilities, loyalty abilities and a planeswalker
     attack all travel over the socket and land in the rules engine. */
  it("applies counters, poison and ability actions, and takes a planeswalker attack", async () => {
    interface TestView {
      you: number;
      game: {
        active: number;
        step: string;
        turn: number;
        defender: number | null;
        priority: number;
        stack: unknown[];
        mulliganOpen: number[];
        discard: { player: number; count: number } | null;
        players: Array<{
          poison: number;
          hand: Array<{ id: string; name: string; type_line: string }>;
          battlefield: Array<{ uid: string; name?: string; def: { name: string }; plus: number; minus: number }>;
        }>;
      };
    }
    const waitFor = async (pred: () => boolean, ms = 20_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (pred()) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("timed out waiting for the game");
    };

    const client = new Client(`ws://127.0.0.1:${gameServer!.port}`);
    const room = await client.create("table", {
      token: "dev:ability-tester",
      name: "Ability table",
      deckId: "mono-white",
    });
    const errors: string[] = [];
    room.onMessage("errorText", (payload: { message: string }) => errors.push(payload.message));
    const box: { view: TestView | null } = { view: null };
    room.onMessage("state", (payload: TestView) => {
      box.view = payload;
    });
    const now = () => box.view as TestView;

    room.send("addBot");
    await new Promise((r) => setTimeout(r, 600));
    room.send("start");
    await waitFor(() => box.view !== null);
    // Keep the hand, then keep again if the server still waits for it.
    for (let i = 0; i < 10; i++) {
      if (now().game.mulliganOpen.includes(now().you)) room.send("action", { t: "keep" });
      await new Promise((r) => setTimeout(r, 300));
      if (now().game.mulliganOpen.length === 0) break;
    }
    expect(now().game.mulliganOpen.length).toBe(0);

    // The computer may take the first turn, so answer its blocks and discards
    // while we wait for our own main phase.
    let lastSig = "";
    const nudge = () => {
      const v = now();
      const sig = `${v.game.turn}:${v.game.step}:${v.game.active}:${v.game.stack.length}`;
      if (sig === lastSig) return;
      lastSig = sig;
      // Answer the computer's spells, or its turn never ends.
      if (v.game.stack.length > 0 && v.game.priority === v.you) {
        room.send("action", { t: "pass" });
        return;
      }
      if (v.game.step === "blockers" && v.game.defender === v.you) {
        room.send("action", { t: "blocks", pairs: [] });
      }
      if (v.game.discard?.player === v.you) {
        const ids = v.game.players[v.you].hand.slice(0, v.game.discard.count).map((c) => c.id);
        room.send("action", { t: "discard", ids });
      }
    };

    // Wait for this seat's own main phase, then put a land on the table.
    await waitFor(() => {
      nudge();
      const v = now();
      return v.game.active === v.you && /^main/.test(v.game.step);
    }, 60_000);
    const land = now().game.players[now().you].hand.find((c) => /land/i.test(c.type_line));
    expect(land).toBeTruthy();
    room.send("action", { t: "land", id: land!.id });
    await waitFor(() => now().game.players[now().you].battlefield.length > 0);
    const me = () => now().game.players[now().you];
    const permUid = me().battlefield[0].uid;

    // Counters in both directions. Rule 122.3: a +1/+1 and a −1/−1 counter
    // on the same permanent cancel each other out.
    room.send("action", { t: "counter", uid: permUid, kind: "plus", n: 2 });
    await waitFor(() => me().battlefield[0].plus === 2);
    room.send("action", { t: "counter", uid: permUid, kind: "minus", n: 1 });
    await waitFor(() => me().battlefield[0].plus === 1 && me().battlefield[0].minus === 0);
    room.send("action", { t: "counter", uid: permUid, kind: "plus", n: 1 });
    await waitFor(() => me().battlefield[0].plus === 2);
    room.send("action", { t: "counter", uid: permUid, kind: "minus", n: 3 });
    await waitFor(() => me().battlefield[0].plus === 0 && me().battlefield[0].minus === 1);

    // Poison counters on a seat.
    room.send("action", { t: "poison", player: now().you, n: 3 });
    await waitFor(() => me().poison === 3);

    // A land has no activated or loyalty ability, so the engine must say why.
    room.send("action", { t: "ability", uid: permUid });
    room.send("action", { t: "loyalty", uid: permUid, index: 0 });
    await waitFor(() => errors.length >= 2, 5_000);
    const joined = errors.join(" | ");
    expect(joined).toMatch(/no usable ability/i);
    expect(joined).toMatch(/not a planeswalker/i);

    // Reach the attackers step and declare an attack with a planeswalker field set.
    for (let i = 0; i < 8 && now().game.step !== "attackers"; i++) {
      room.send("action", { t: "advance" });
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(now().game.step).toBe("attackers");
    room.send("action", {
      t: "attack",
      uids: [],
      defender: now().you === 0 ? 1 : 0,
      walker: permUid,
    });
    await new Promise((r) => setTimeout(r, 500));
    expect(errors.some((message) => /unknown action/i.test(message))).toBe(false);
    await room.leave();
  }, 90_000);
});
