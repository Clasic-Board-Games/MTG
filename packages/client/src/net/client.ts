import { Client, type Room } from "colyseus.js";
import type { GameState } from "@mtg/rules";
import { serverUrl } from "../config.js";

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

export interface ChatLine {
  name: string;
  text: string;
  at: number;
  system?: boolean;
}

export interface LobbySnapshot {
  tables: TableInfo[];
  online: string[];
  chat: ChatLine[];
  decks: Array<{ id: string; name: string }>;
}

export interface SeatInfo {
  index: number;
  name: string;
  bot: boolean;
  connected: boolean;
  playerId: string | null;
  deckId: string;
  host: boolean;
}

export interface SeatsPayload {
  roomId: string;
  name: string;
  hostId: string;
  started: boolean;
  ranked: boolean;
  ladder: string | null;
  botLevel?: string;
  decks: Array<{ id: string; name: string }>;
  seats: SeatInfo[];
  chat: ChatLine[];
}

/** What the server sends one seat. Other players' hands are empty. */
export interface SeatView {
  you: number;
  game: GameState;
  handSizes: number[];
}

export interface GameResult {
  winner: number | null;
  reason: string;
  seats: Array<{ name: string; place: number; life: number; bot: boolean }>;
  recorded: boolean;
}

export interface ActionMessage {
  t:
    | "keep"
    | "mulligan"
    | "discard"
    | "land"
    | "cast"
    | "target"
    | "pass"
    | "advance"
    | "end"
    | "attack"
    | "blocks"
    | "counter"
    | "poison"
    | "ability"
    | "loyalty"
    | "devplace"
    | "dice"
    | "coin";
  id?: string;
  ids?: string[];
  uid?: string;
  kind?: "plus" | "minus" | "poison";
  n?: number;
  player?: number;
  sides?: number;
  target?: unknown;
  uids?: string[];
  defender?: number;
  /** A planeswalker the attackers hit instead of the player. */
  walker?: string;
  /** Which loyalty ability to use. */
  index?: number;
  /** Card name for the dev "place a card" button. */
  name?: string;
  pairs?: Array<{ blocker: string; attacker: string }>;
}

export interface TableCallbacks {
  onSeats?: (seats: SeatsPayload) => void;
  onState?: (view: SeatView) => void;
  onChat?: (line: ChatLine) => void;
  onResult?: (result: GameResult) => void;
  onError?: (message: string) => void;
  onLeave?: (code: number) => void;
}

/** One connection to one table. */
export class TableConnection {
  readonly room: Room;
  /** Set when the server asks for a fresh token or the sign-in fails. */
  error = "";

  constructor(room: Room, callbacks: TableCallbacks = {}) {
    this.room = room;
    room.onMessage("seats", (payload: SeatsPayload) => callbacks.onSeats?.(payload));
    room.onMessage("state", (payload: SeatView) => callbacks.onState?.(payload));
    room.onMessage("chat", (line: ChatLine) => callbacks.onChat?.(line));
    room.onMessage("result", (result: GameResult) => callbacks.onResult?.(result));
    room.onMessage("errorText", (payload: { message?: string }) => callbacks.onError?.(payload.message ?? "That move is not allowed"));
    room.onLeave((code) => callbacks.onLeave?.(code));
  }

  get id(): string {
    return this.room.roomId;
  }

  action(message: ActionMessage): void {
    this.room.send("action", message);
  }

  chat(text: string): void {
    this.room.send("chat", { text });
  }

  start(): void {
    this.room.send("start");
  }

  addBot(): void {
    this.room.send("addBot");
  }

  setBotLevel(level: string): void {
    this.room.send("botLevel", { level });
  }

  removeBot(index: number): void {
    this.room.send("removeBot", { index });
  }

  setDeck(deckId: string): void {
    this.room.send("setDeck", { deckId });
  }

  async leave(): Promise<void> {
    await this.room.leave();
  }
}

/** The lobby: live tables, who is online, lobby chat. */
export class LobbyConnection {
  readonly room: Room;
  snapshot: LobbySnapshot = { tables: [], online: [], chat: [], decks: [] };
  private listeners = new Set<(snapshot: LobbySnapshot) => void>();
  private chatListeners = new Set<(line: ChatLine) => void>();

  private constructor(room: Room) {
    this.room = room;
    room.onMessage("lobby", (payload: LobbySnapshot) => {
      this.snapshot = payload;
      this.emit();
    });
    room.onMessage("tables", (tables: TableInfo[]) => {
      this.snapshot = { ...this.snapshot, tables };
      this.emit();
    });
    room.onMessage("online", (online: string[]) => {
      this.snapshot = { ...this.snapshot, online };
      this.emit();
    });
    room.onMessage("chat", (line: ChatLine) => {
      for (const listener of this.chatListeners) listener(line);
    });
    room.onMessage("system", (line: { text?: string }) => {
      const chatLine = { name: "Lobby", text: line.text ?? "", at: Date.now(), system: true };
      for (const listener of this.chatListeners) listener(chatLine);
    });
  }

  static async connect(token: string): Promise<LobbyConnection> {
    const client = new Client(serverUrl());
    const room = await client.joinOrCreate("lobby", { token });
    return new LobbyConnection(room);
  }

  onChange(listener: (snapshot: LobbySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  onChat(listener: (line: ChatLine) => void): () => void {
    this.chatListeners.add(listener);
    return () => this.chatListeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }

  chat(text: string): void {
    this.room.send("chat", { text });
  }

  /** Makes a new table and joins it as the host. */
  async createTable(
    token: string,
    options: { name?: string; ranked?: boolean; deckId?: string },
    callbacks: TableCallbacks = {},
  ): Promise<TableConnection> {
    const client = new Client(serverUrl());
    const room = await client.create("table", {
      token,
      name: options.name,
      ranked: options.ranked,
      deckId: options.deckId,
    });
    return new TableConnection(room, callbacks);
  }

  /** Joins a live table by id, or re-takes your old seat. */
  async joinTable(token: string, roomId: string, deckId: string, callbacks: TableCallbacks = {}): Promise<TableConnection> {
    const client = new Client(serverUrl());
    const room = await client.joinById(roomId, { token, deckId });
    return new TableConnection(room, callbacks);
  }

  async leave(): Promise<void> {
    await this.room.leave();
  }
}
