import { GAME_ID, launcherApiUrl } from "./config.js";

const KEY = "fgl-player-token";

export interface Player {
  id: string;
  name: string;
}

let token: string | null = null;
let player: Player | null = null;
const listeners = new Set<(player: Player | null) => void>();

function decodePayload(value: string): { sub?: string; name?: string; exp?: number } {
  try {
    const part = value.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json) as { sub?: string; name?: string; exp?: number };
  } catch {
    return {};
  }
}

function adopt(value: string): Player | null {
  const payload = decodePayload(value);
  if (!payload.sub) return null;
  return { id: payload.sub, name: payload.name ?? "Player" };
}

/** Reads the launcher token from #lt=, then from sessionStorage. */
export function readToken(): string | null {
  if (token) return token;
  const hash = window.location.hash;
  const match = /(?:^#|&)lt=([^&]+)/.exec(hash);
  if (match) {
    token = decodeURIComponent(match[1]);
    sessionStorage.setItem(KEY, token);
    history.replaceState(null, "", window.location.pathname + window.location.search);
  } else {
    token = sessionStorage.getItem(KEY);
  }
  player = token ? adopt(token) : null;
  return token;
}

export function currentPlayer(): Player | null {
  if (!player) readToken();
  return player;
}

export function currentToken(): string | null {
  if (!token) readToken();
  return token;
}

/** Same as currentToken(); the shared voice.ts imports it under this name. */
export const getToken = (): string | null => currentToken();

export function onChange(listener: (player: Player | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setToken(value: string | null): void {
  token = value;
  player = value ? adopt(value) : null;
  if (value) sessionStorage.setItem(KEY, value);
  else sessionStorage.removeItem(KEY);
  for (const listener of listeners) listener(player);
}

/** Asks the launcher for a new token before the old one runs out. */
export async function refreshToken(): Promise<boolean> {
  const current = currentToken();
  if (!current) return false;
  const payload = decodePayload(current);
  const msLeft = (payload.exp ?? 0) * 1000 - Date.now();
  if (msLeft > 5 * 60 * 1000) return true;
  try {
    const res = await fetch(`${launcherApiUrl()}/v1/games/${GAME_ID}/token`, {
      method: "POST",
      headers: { Authorization: `Bearer ${current}` },
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { token?: string };
    if (!json.token) return false;
    setToken(json.token);
    return true;
  } catch {
    return false;
  }
}

/** Local play only: a name-only sign-in when the page is opened outside the launcher. */
export function devSignIn(name: string): void {
  const clean = name.trim() || "Player";
  const dev = `dev:${clean}`;
  setToken(dev);
}

/** Signs in with the mock launcher (run `npm run dev`), for a real signed token. */
export async function mockLauncherSignIn(name: string): Promise<boolean> {
  try {
    const res = await fetch(`${launcherApiUrl()}/v1/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { token?: string };
    if (!json.token) return false;
    setToken(json.token);
    return true;
  } catch {
    return false;
  }
}

export function signOut(): void {
  setToken(null);
}

export function signInExpiredMessage(): string {
  return "Your sign-in expired. Open the game from your launcher again.";
}

export function scheduleRefresh(): () => void {
  const timer = window.setInterval(() => void refreshToken(), 60 * 1000);
  return () => window.clearInterval(timer);
}
