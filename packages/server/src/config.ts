// Every setting comes from env, so the launcher's compose file controls the server.
const env = process.env;

const GAME_ID = env.GAME_ID ?? "spellwake";

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  gameId: GAME_ID,
  port: num(env.PORT, 2567),
  dataDir: env.DATA_DIR ?? ".data",
  /** The built client, served at / when present. */
  clientDir: env.CLIENT_DIR ?? "",
  clientOrigins: (env.CLIENT_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  launcherApiUrl: (env.LAUNCHER_API_URL ?? "http://localhost:4000/api").replace(/\/$/, ""),
  jwksUrl: env.LAUNCHER_JWKS_URL ?? "http://localhost:4000/api/v1/jwks.json",
  issuer: env.LAUNCHER_ISSUER ?? "family-game-launcher",
  audience: env.LAUNCHER_AUDIENCE ?? GAME_ID,
  resultSecret: env.LAUNCHER_RESULT_SECRET ?? "",
  /** Set instead of the JWKS url when the launcher uses a shared HMAC secret. */
  jwtSecret: env.LAUNCHER_JWT_SECRET ?? "",
  /** DEV_AUTH=1 accepts `dev:<name>` tokens. Never set this in production. */
  devAuth: env.DEV_AUTH === "1",
  /** Time between computer moves, in milliseconds. */
  botDelayMs: num(env.BOT_DELAY_MS, 600),
  /** Deck list file. Defaults to the client's built presets.json. */
  presetsFile: env.PRESETS_FILE ?? "",
  maxTables: num(env.MAX_TABLES, 200),
  /** LiveKit for voice and cameras. Without it the game runs and shows Mic and Camera as off. */
  livekit: {
    url: env.LIVEKIT_URL ?? "",
    apiKey: env.LIVEKIT_API_KEY ?? "",
    apiSecret: env.LIVEKIT_API_SECRET ?? "",
  },
};

export type Config = typeof config;
