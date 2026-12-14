import { EventEmitter } from "node:events";

export interface TableInfo {
  id: string;
  name: string;
  seats: number;
  openSeats: number;
  started: boolean;
  ranked: boolean;
  hostName: string;
  players: Array<{ name: string; bot: boolean; connected: boolean }>;
}

/** One process keeps one list of live tables; the lobby room shows it. */
export const tableEvents = new EventEmitter();

const tables = new Map<string, TableInfo>();

export function setTable(info: TableInfo): void {
  tables.set(info.id, info);
  tableEvents.emit("change");
}

export function removeTable(id: string): void {
  seated.delete(id);
  if (tables.delete(id)) tableEvents.emit("change");
}

/** Launcher player ids sitting at each table, kept out of the lobby list. Voice tokens check it. */
const seated = new Map<string, Set<string>>();

export function setSeated(id: string, playerIds: Array<string | null>): void {
  seated.set(id, new Set(playerIds.filter((p): p is string => Boolean(p))));
}

export function isSeated(id: string, playerId: string): boolean {
  return seated.get(id)?.has(playerId) ?? false;
}

export function listTables(): TableInfo[] {
  return [...tables.values()].sort((a, b) => a.name.localeCompare(b.name));
}
