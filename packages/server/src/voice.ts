import { AccessToken } from "livekit-server-sdk";
import { config } from "./config.js";
import type { Player } from "./auth.js";
import { isSeated } from "./registry.js";

export const voiceEnabled = (): boolean =>
  Boolean(config.livekit.url && config.livekit.apiKey && config.livekit.apiSecret);

type HttpError = Error & { status: number };
const fail = (message: string, status: number): HttpError => Object.assign(new Error(message), { status });

/**
 * A LiveKit token for the lobby voice room or a table's voice and camera room.
 * Only players seated at a table get that table's token.
 */
export async function voiceToken(player: Player, room: string): Promise<{ url: string; token: string; room: string }> {
  if (!voiceEnabled()) throw fail("Voice is not configured on this server", 503);
  let lkRoom: string;
  if (room === "lobby") lkRoom = `${config.gameId}-lobby`;
  else if (room.startsWith("table:")) {
    const id = room.slice(6);
    if (!isSeated(id, player.id)) throw fail("Only seated players can join table voice", 403);
    lkRoom = `${config.gameId}-table-${id}`;
  } else throw fail("Unknown voice room", 400);

  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, { identity: player.id, name: player.name, ttl: "4h" });
  at.addGrant({ room: lkRoom, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
  return { url: config.livekit.url, token: await at.toJwt(), room: lkRoom };
}
