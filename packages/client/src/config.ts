// Where the game talks to its server and the launcher.
export const GAME_ID: string = (import.meta.env.VITE_GAME_ID as string | undefined) ?? "spellwake";

/** "/play/<id>/" in a launcher build, "/" under `npm run dev`. */
export const BASE_PATH: string = import.meta.env.BASE_URL;

/**
 * The WebSocket address of this game's server.
 * In dev the dev server forwards /game-server to the game server, so the page
 * works from any host, including a preview on another machine.
 */
export function serverUrl(): string {
  const override = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (override) return override.replace(/\/$/, "");
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const base = BASE_PATH.replace(/\/$/, "");
  if (import.meta.env.DEV) return `${protocol}//${window.location.host}/game-server`;
  return `${protocol}//${window.location.host}${base}`;
}

/** The launcher API. Same origin in a build, forwarded to the mock launcher in dev. */
export function launcherApiUrl(): string {
  if (import.meta.env.DEV) {
    const override = import.meta.env.VITE_LAUNCHER_URL as string | undefined;
    if (override) return override.replace(/\/$/, "");
    return `${window.location.origin}/launcher-api`;
  }
  // The launcher's API sits at /api on the same site, not under this game's /play/<id>/ path.
  return `${window.location.origin}/api`;
}

/** This game's own server over HTTP (voice tokens). The dev server forwards /api to it. */
export const SERVER_HTTP: string = import.meta.env.DEV
  ? window.location.origin
  : `${window.location.origin}${BASE_PATH.replace(/\/$/, "")}`;

/** True when the page runs inside the launcher's frame. */
export function inLauncherFrame(): boolean {
  try {
    return window.parent !== window;
  } catch {
    return false;
  }
}
