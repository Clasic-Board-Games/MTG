import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { signBody, type MatchResult } from "./results.js";

const deliveredDir = () => path.join(config.dataDir, "delivered");
const failedDir = () => path.join(config.dataDir, "failed");

function ensureDirs(): void {
  for (const dir of [config.dataDir, deliveredDir(), failedDir()]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
}

/** Writes the result to disk first, then posts it. Disk first means a restart loses nothing. */
export function queueResult(result: MatchResult): string {
  ensureDirs();
  const file = path.join(config.dataDir, `${result.matchId}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2));
  void deliver(file, 0);
  return file;
}

async function deliver(file: string, attempt: number): Promise<void> {
  const result = JSON.parse(readFileSync(file, "utf8")) as MatchResult;
  const body = JSON.stringify(result);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Idempotency-Key": result.matchId,
    "X-Game-Id": config.gameId,
  };
  if (config.resultSecret) headers["X-Game-Signature"] = signBody(body, config.resultSecret);

  try {
    const res = await fetch(`${config.launcherApiUrl}/v1/matches`, { method: "POST", headers, body });
    if (res.ok || res.status === 409) {
      ensureDirs();
      renameSync(file, path.join(deliveredDir(), path.basename(file)));
      return;
    }
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 425 && res.status !== 429) {
      ensureDirs();
      renameSync(file, path.join(failedDir(), path.basename(file)));
      return;
    }
  } catch {
    // Network error: retry below.
  }

  const wait = Math.min(5_000 * 2 ** attempt, 3_600_000);
  if (attempt >= 16) return; // About 7 days of doubling; leave the file on disk.
  setTimeout(() => void deliver(file, attempt + 1), wait);
}

/** Sends anything left on disk from an earlier run. Called once at boot. */
export function flushOutbox(): void {
  ensureDirs();
  for (const name of readdirSync(config.dataDir)) {
    if (!name.endsWith(".json")) continue;
    void deliver(path.join(config.dataDir, name), 0);
  }
}
