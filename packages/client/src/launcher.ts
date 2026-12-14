import { GAME_ID, launcherApiUrl } from "./config.js";
import { currentToken } from "./auth.js";

export interface Me {
  id: string;
  displayName: string;
  color?: string;
  role?: string;
  avatar?: string | null;
}

export interface GameSettings {
  shared: Record<string, unknown>;
  game: Record<string, unknown>;
}

export interface LadderEntry {
  playerId: string;
  displayName: string;
  rating: number;
  played: number;
  wins: number;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  const token = currentToken();
  if (!token) return null;
  try {
    const res = await fetch(`${launcherApiUrl()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const launcher = {
  async me(): Promise<Me | null> {
    return call<Me>("/v1/me");
  },

  async settings(): Promise<GameSettings> {
    const loaded = await call<GameSettings>(`/v1/me/settings?game=${GAME_ID}`);
    return loaded ?? { shared: {}, game: {} };
  },

  async saveSettings(game: Record<string, unknown>): Promise<void> {
    await call(`/v1/me/settings?game=${GAME_ID}`, {
      method: "PUT",
      body: JSON.stringify({ game }),
    });
  },

  async stats(): Promise<Record<string, unknown> | null> {
    return call(`/v1/me/stats?game=${GAME_ID}`);
  },

  async ladder(key = "duel"): Promise<LadderEntry[]> {
    const rows = await call<{ entries?: LadderEntry[] }>(`/v1/leaderboards/${GAME_ID}/${key}`);
    return rows?.entries ?? [];
  },

  async overall(): Promise<LadderEntry[]> {
    const rows = await call<{ entries?: LadderEntry[] }>("/v1/leaderboards/all/overall");
    return rows?.entries ?? [];
  },
};
