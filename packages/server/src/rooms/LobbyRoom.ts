import { Room, type Client } from "colyseus";
import { listTables, tableEvents } from "../registry.js";
import { deckChoices } from "../decks.js";

interface ChatLine {
  name: string;
  text: string;
  at: number;
}

/** Who is online, the live table list and lobby chat. */
export class LobbyRoom extends Room {
  people = new Map<string, string>();
  chat: ChatLine[] = [];

  onCreate() {
    this.onMessage("chat", (client, message: { text?: string }) => {
      const name = this.people.get(client.sessionId) ?? "Player";
      const text = (message?.text ?? "").trim().slice(0, 400);
      if (!text) return;
      const line = { name, text, at: Date.now() };
      this.chat.push(line);
      if (this.chat.length > 200) this.chat.shift();
      this.broadcast("chat", line);
    });

    this.onChange = () => this.broadcast("tables", listTables());
    tableEvents.on("change", this.onChange);
  }

  onChange: () => void = () => undefined;

  onDispose() {
    tableEvents.off("change", this.onChange);
  }

  async onAuth(_client: Client, options: { token?: string }) {
    const { verifyPlayerToken } = await import("../auth.js");
    return await verifyPlayerToken(options?.token);
  }

  onJoin(client: Client, _options: unknown, auth?: { id: string; name: string }) {
    this.people.set(client.sessionId, auth?.name ?? "Player");
    client.send("lobby", this.snapshot());
    this.broadcast("online", [...this.people.values()], { except: client });
  }

  onLeave(client: Client) {
    const name = this.people.get(client.sessionId);
    this.people.delete(client.sessionId);
    this.broadcast("online", [...this.people.values()]);
    if (name) this.broadcast("system", { text: `${name} left the lobby.` });
  }

  private snapshot() {
    let decks: Array<{ id: string; name: string }> = [];
    try {
      decks = deckChoices();
    } catch {
      decks = [];
    }
    return {
      tables: listTables(),
      online: [...this.people.values()],
      chat: this.chat.slice(-50),
      decks,
    };
  }
}
