import { createHmac, randomUUID } from "node:crypto";

export interface ResultSeat {
  seat: number;
  playerId: string | null;
  displayName: string;
  bot: boolean;
  botLevel: string;
  place: number;
  finalLife: number;
  timedOutTurns: number;
  leftEarly: boolean;
  stats: Record<string, number>;
}

export interface MatchResult {
  schema: 1;
  matchId: string;
  game: string;
  ranked: boolean;
  ladder: string | null;
  tableName: string;
  rules: string;
  seed: string;
  rounds: number;
  startedAt: string;
  endedAt: string;
  endReason: string;
  seats: ResultSeat[];
}

export function signBody(body: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

export function newMatchId(): string {
  return randomUUID();
}
