import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { config } from "./config.js";

export interface Player {
  id: string;
  name: string;
}

interface Jwk {
  kid?: string;
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

let keyCache: { keys: Jwk[]; at: number } = { keys: [], at: 0 };

async function fetchKeys(): Promise<Jwk[]> {
  if (keyCache.keys.length && Date.now() - keyCache.at < 10 * 60 * 1000) return keyCache.keys;
  const res = await fetch(config.jwksUrl);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const json = (await res.json()) as { keys?: Jwk[] };
  keyCache = { keys: json.keys ?? [], at: Date.now() };
  return keyCache.keys;
}

function decode(part: string): Buffer {
  return Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/**
 * Checks a launcher player token (ES256 JWT) and returns the player.
 * With DEV_AUTH=1 a token of the form `dev:<name>` is accepted for local play.
 */
export async function verifyPlayerToken(token: string | undefined | null): Promise<Player> {
  if (!token) throw new Error("No player token");

  if (config.devAuth && token.startsWith("dev:")) {
    const name = token.slice(4).trim() || "Player";
    return { id: `dev-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name };
  }

  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Bad player token");
  const [head, body, sig] = parts;
  const header = JSON.parse(decode(head).toString("utf8")) as { alg?: string; kid?: string };
  const payload = JSON.parse(decode(body).toString("utf8")) as {
    sub?: string;
    name?: string;
    aud?: string | string[];
    iss?: string;
    exp?: number;
  };

  if (header.alg !== "ES256" && !config.jwtSecret) throw new Error("Unsupported token algorithm");
  if (payload.iss !== config.issuer) throw new Error("Wrong token issuer");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(config.audience)) throw new Error("Wrong token audience");
  if (payload.exp && payload.exp * 1000 < Date.now()) throw new Error("Token expired");
  if (!payload.sub) throw new Error("Token has no player id");

  if (config.jwtSecret) {
    // Shared-secret mode, for a launcher that does not publish keys.
    const expected = createHmac("sha256", config.jwtSecret).update(`${head}.${body}`).digest();
    const given = decode(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      throw new Error("Bad token signature");
    }
    if (header.alg !== "HS256") throw new Error("Unsupported token algorithm");
    return { id: String(payload.sub), name: String(payload.name ?? "Player") };
  }

  const keys = await fetchKeys();
  const jwk = keys.find((k) => k.kid === header.kid) ?? keys[0];
  if (!jwk) throw new Error("No signing key");

  const key = createPublicKey({ key: jwk as unknown as import("node:crypto").JsonWebKey, format: "jwk" });
  const ok = verify("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }, decode(sig));
  if (!ok) throw new Error("Bad token signature");

  return { id: String(payload.sub), name: String(payload.name ?? "Player") };
}
