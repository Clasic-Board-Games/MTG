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
  if (tables.delete(id)) tableEvents.emit("change");
}

export function listTables(): TableInfo[] {
  return [...tables.values()].sort((a, b) => a.name.localeCompare(b.name));
}
