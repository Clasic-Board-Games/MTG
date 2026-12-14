import { Room, ServerError, type Client } from "colyseus";
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  activateAbility,
  activateLoyalty,
  addCounter,
  log,
  addPlayerCounter,
  advanceStep,
  aiBlockingSeat,
  aiDeclareBlocks,
  aiNextAction,
  BOT_LEVELS,
  isBotLevel,
  type BotLevel,
  aiToAct,
  castCard,
  confirmTarget,
  createGame,
  declareAttackers,
  declareBlockers,
  discardDown,
  endTurn,
  flipCoin,
  keepHand,
  needsTurnSkip,
  passPriority,
  placeForTest,
  playLand,
  rollDie,
  takeMulligan,
  type GameState,
  type TargetRef,
} from "@mtg/rules";
import { config } from "../config.js";
import { deckById, deckChoices, decks, poolCardByName } from "../decks.js";
import { queueResult } from "../outbox.js";
import { newMatchId, type MatchResult, type ResultSeat } from "../results.js";
import { removeTable, setSeated, setTable } from "../registry.js";
import { viewFor } from "../view.js";

interface Seat {
  index: number;
  playerId: string | null;
  name: string;
  bot: boolean;
  connected: boolean;
  deckId: string;
  sessionId: string | null;
  leftEarly: boolean;
}

interface ChatLine {
  name: string;
  text: string;
  at: number;
}

interface CreateOptions {
  name?: string;
  ranked?: boolean;
  ladder?: string;
  deckId?: string;
}

/** Every message the client may send during a game. */
interface ActionMessage {
  t: string;
  id?: string;
  ids?: string[];
  uid?: string;
  kind?: "plus" | "minus" | "poison";
  n?: number;
  player?: number;
  sides?: number;
  target?: TargetRef;
  uids?: string[];
  defender?: number;
  /** A planeswalker the attackers hit instead of the player. */
  walker?: string;
  /** Which loyalty ability to use. */
  index?: number;
  pairs?: Array<{ blocker: string; attacker: string }>;
  /** Card name for the dev "place a card" button. */
  name?: string;
}

export class TableRoom extends Room {
  seats: Seat[] = [];
  hostId = "";
  tableName = "Table";
  ranked = false;
  ladder: string | null = null;
  botLevel: BotLevel = "adept";
  started = false;
  game: GameState | null = null;
  matchId = "";
  startedAt = "";
  chat: ChatLine[] = [];
  private timer: NodeJS.Timeout | null = null;
  private finished = false;

  onCreate(options: CreateOptions = {}) {
    this.maxClients = MAX_PLAYERS;
    this.tableName = (options.name ?? "").trim() || `Table ${this.roomId.slice(0, 4)}`;
    this.ranked = Boolean(options.ranked);
    this.ladder = options.ladder ?? (this.ranked ? "duel" : null);
    this.onMessage("action", (client, message: ActionMessage) => this.handleAction(client, message));
    this.onMessage("chat", (client, message: { text?: string }) => this.handleChat(client, message));
    this.onMessage("start", (client) => this.handleStart(client));
    this.onMessage("addBot", (client) => this.addBot(client));
    this.onMessage("removeBot", (client, message: { index?: number }) => this.removeBot(client, message));
    this.onMessage("botLevel", (client, message: { level?: string }) => this.setBotLevel(client, message));
    this.onMessage("setDeck", (client, message: { deckId?: string }) => this.setDeck(client, message));
    this.onMessage("welcome", (client) => this.sendSeats(client));
    this.onMessage("autopilot", (client, message: { index?: number }) => this.setAutopilot(client, message));
  }

  async onAuth(_client: Client, options: { token?: string }) {
    const { verifyPlayerToken } = await import("../auth.js");
    try {
      return await verifyPlayerToken(options?.token);
    } catch (err) {
      throw new ServerError(4001, err instanceof Error ? err.message : "Sign-in failed");
    }
  }

  onJoin(client: Client, options: { deckId?: string } = {}, auth?: { id: string; name: string }) {
    const player = auth ?? { id: `anon-${client.sessionId}`, name: "Player" };

    // A player who comes back takes their old seat.
    const existing = this.seats.find((seat) => seat.playerId === player.id);
    if (existing) {
      existing.sessionId = client.sessionId;
      existing.connected = true;
      existing.bot = false;
      if (this.game && !this.game.players[existing.index].eliminated) {
        this.game.players[existing.index].kind = "human";
      }
      this.sendSeats();
      this.sendState(client);
      this.pump();
      return;
    }

    if (this.started) throw new ServerError(4002, "This table has already started");
    if (this.seats.length >= MAX_PLAYERS) throw new ServerError(4003, "This table is full");

    const seat: Seat = {
      index: this.seats.length,
      playerId: player.id,
      name: player.name,
      bot: false,
      connected: true,
      deckId: options?.deckId && deckChoices().some((d) => d.id === options.deckId)
        ? options.deckId
        : deckChoices()[0]?.id ?? "",
      sessionId: client.sessionId,
      leftEarly: false,
    };
    this.seats.push(seat);
    if (!this.hostId) this.hostId = player.id;

    this.sendSeats();
    this.sendState(client);
    this.logChat({ name: "Table", text: `${player.name} sat down.`, at: Date.now() }, true);
  }

  async onLeave(client: Client, consented: boolean) {
    const seat = this.seats.find((s) => s.sessionId === client.sessionId);
    if (!seat) return;

    if (!this.started) {
      this.seats = this.seats.filter((s) => s !== seat);
      this.seats.forEach((s, i) => (s.index = i));
      if (this.hostId === seat.playerId) this.hostId = this.seats.find((s) => !s.bot)?.playerId ?? "";
      this.sendSeats();
      return;
    }

    if (!consented) {
      try {
        const next = await this.allowReconnection(client, 60);
        seat.sessionId = next.sessionId;
        seat.connected = true;
        this.sendSeats();
        this.sendState(next);
        return;
      } catch {
        // Falls through to autopilot below.
      }
    }

    seat.connected = false;
    seat.leftEarly = true;
    seat.bot = true;
    if (this.game) this.game.players[seat.index].kind = "ai";
    this.sendSeats();
    this.logChat({ name: "Table", text: `${seat.name} left. A computer plays their seat.`, at: Date.now() }, true);
    this.pump();
  }

  onDispose() {
    if (this.timer) clearTimeout(this.timer);
    removeTable(this.roomId);
  }

  /* ---------------------------------------------------------------- */
  /* Seats                                                             */
  /* ---------------------------------------------------------------- */

  private sendSeats(client?: Client) {
    const info = {
      roomId: this.roomId,
      name: this.tableName,
      hostId: this.hostId,
      started: this.started,
      ranked: this.ranked,
      ladder: this.ladder,
      botLevel: this.botLevel,
      decks: deckChoices(),
      seats: this.seats.map((s) => ({
        index: s.index,
        name: s.name,
        bot: s.bot,
        connected: s.connected,
        playerId: s.playerId,
        deckId: s.deckId,
        host: s.playerId === this.hostId,
      })),
      chat: this.chat.slice(-50),
    };
    if (client) client.send("seats", info);
    else this.broadcast("seats", info);
    this.syncRegistry();
  }

  private syncRegistry() {
    setSeated(this.roomId, this.seats.filter((s) => !s.bot && !s.leftEarly).map((s) => s.playerId));
    setTable({
      id: this.roomId,
      name: this.tableName,
      seats: this.seats.length,
      openSeats: Math.max(0, MAX_PLAYERS - this.seats.length),
      started: this.started,
      ranked: this.ranked,
      hostName: this.seats.find((s) => s.playerId === this.hostId)?.name ?? "Host",
      players: this.seats.map((s) => ({ name: s.name, bot: s.bot, connected: s.connected })),
    });
  }

  private seatOf(client: Client): Seat | undefined {
    return this.seats.find((seat) => seat.sessionId === client.sessionId);
  }

  private addBot(client: Client) {
    const seat = this.seatOf(client);
    if (seat?.playerId !== this.hostId || this.started || this.seats.length >= MAX_PLAYERS) return;
    const list = decks();
    const pick = list[this.seats.length % list.length];
    this.seats.push({
      index: this.seats.length,
      playerId: null,
      name: this.botName(this.seats.filter((s) => s.bot).length + 1),
      bot: true,
      connected: true,
      deckId: pick.id,
      sessionId: null,
      leftEarly: false,
    });
    this.sendSeats();
  }

  /** The host picks how well the computers play, for every computer at the table. */
  private setBotLevel(client: Client, message: { level?: string }) {
    const seat = this.seatOf(client);
    if (seat?.playerId !== this.hostId || this.started || !isBotLevel(message?.level)) return;
    this.botLevel = message.level;
    let n = 0;
    for (const s of this.seats) if (s.bot && !s.playerId) s.name = this.botName(++n);
    this.sendSeats();
  }

  private botName(n: number): string {
    const label = BOT_LEVELS.find((l) => l.key === this.botLevel)?.label ?? "Computer";
    return `${label} ${n}`;
  }

  private removeBot(client: Client, message: { index?: number }) {
    const seat = this.seatOf(client);
    if (seat?.playerId !== this.hostId || this.started) return;
    const target = this.seats.find((s) => s.index === message.index && s.bot);
    if (!target) return;
    this.seats = this.seats.filter((s) => s !== target);
    this.seats.forEach((s, i) => (s.index = i));
    this.sendSeats();
  }

  private setDeck(client: Client, message: { deckId?: string }) {
    const seat = this.seatOf(client);
    if (!seat || this.started || !message.deckId) return;
    if (!deckChoices().some((deck) => deck.id === message.deckId)) return;
    seat.deckId = message.deckId;
    this.sendSeats();
  }

  /** Hands a seat to the computer: useful for a dropped player, or to watch bots play. */
  private setAutopilot(client: Client, message: { index?: number }) {
    const seat = this.seatOf(client);
    if (!seat) return;
    const index = message?.index ?? seat.index;
    const target = this.seats[index];
    if (!target) return;
    if (target !== seat && seat.playerId !== this.hostId) return;
    target.bot = true;
    if (this.game) this.game.players[target.index].kind = "ai";
    this.sendSeats();
    this.logChat({ name: "Table", text: `${target.name} handed their seat to a computer.`, at: Date.now() }, true);
    this.pump();
  }

  private handleStart(client: Client) {
    const seat = this.seatOf(client);
    if (!seat || seat.playerId !== this.hostId || this.started) return;
    if (this.seats.length < MIN_PLAYERS) return;
    this.startGame();
  }

  startGame() {
    if (this.started) return;
    this.started = true;
    this.finished = false;
    this.matchId = newMatchId();
    this.startedAt = new Date().toISOString();
    const inputs = this.seats.map((seat) => {
      const deck = deckById(seat.deckId);
      return {
        name: seat.name,
        deckName: deck.name,
        cards: deck.cards.map((card) => ({ ...card })),
        kind: seat.bot ? ("ai" as const) : ("human" as const),
      };
    });
    this.game = createGame(inputs);
    this.sendSeats();
    this.broadcastState();
    this.pump();
  }

  /* ---------------------------------------------------------------- */
  /* Play                                                              */
  /* ---------------------------------------------------------------- */

  private handleAction(client: Client, message: ActionMessage) {
    const seat = this.seatOf(client);
    if (!seat || !this.game || this.game.winner !== null || message?.t === undefined) return;
    const s = this.game;
    const pid = seat.index;
    let error = "";

    switch (message.t) {
      case "keep":
        if (!s.mulliganOpen.includes(pid)) error = "No hand to keep";
        else keepHand(s, pid);
        break;
      case "mulligan":
        if (!s.mulliganOpen.includes(pid)) error = "No hand to mulligan";
        else takeMulligan(s, pid);
        break;
      case "discard": {
        if (s.discard?.player !== pid) error = "Nothing to discard";
        else {
          const ids = (message.ids ?? []).slice(0, s.discard.count);
          const result = discardDown(s, pid, ids);
          if (!result.ok) error = "Pick the right number of cards";
        }
        break;
      }
      case "land": {
        if (!message.id) error = "No card";
        else {
          const result = playLand(s, pid, message.id);
          if (!result.ok) error = result.error ?? "Cannot play that land";
        }
        break;
      }
      case "cast": {
        if (!message.id) error = "No card";
        else {
          const result = castCard(s, pid, message.id, message.target);
          if (!result.ok) error = result.error ?? "Cannot cast that card";
        }
        break;
      }
      case "target": {
        if (!message.target) error = "No target";
        else {
          const result = confirmTarget(s, message.target);
          if (!result.ok) error = result.error ?? "Bad target";
        }
        break;
      }
      case "pass":
        passPriority(s);
        break;
      case "advance":
        advanceStep(s);
        break;
      case "end":
        endTurn(s);
        break;
      case "attack": {
        if (message.defender === undefined) error = "No defender";
        else declareAttackers(s, message.uids ?? [], message.defender, message.walker);
        break;
      }
      case "ability": {
        if (!message.uid) error = "No permanent";
        else {
          const result = activateAbility(s, pid, message.uid, message.target);
          if (!result.ok) error = result.error ?? "Cannot use that ability";
        }
        break;
      }
      case "loyalty": {
        if (!message.uid) error = "No planeswalker";
        else {
          const result = activateLoyalty(s, pid, message.uid, message.index ?? 0, message.target);
          if (!result.ok) error = result.error ?? "Cannot use that loyalty ability";
        }
        break;
      }
      case "poison": {
        if (!message.n) error = "Bad counter";
        else addPlayerCounter(s, message.player ?? pid, "poison", message.n);
        break;
      }
      case "blocks":
        declareBlockers(s, message.pairs ?? []);
        break;
      case "counter": {
        if (!message.uid || !message.kind || !message.n) error = "Bad counter";
        else if (message.kind === "poison") addPlayerCounter(s, message.player ?? pid, "poison", message.n);
        else addCounter(s, message.uid, message.kind, message.n);
        break;
      }
      case "devplace": {
        // Dev tests only: put any pool card on a battlefield, ready to act.
        if (!config.devAuth) error = "Not available";
        else if (!message.name) error = "No card name";
        else {
          const def = poolCardByName(message.name);
          const seat = message.player ?? pid;
          if (!def) error = `No card named ${message.name}`;
          else if (!s.players[seat]) error = "No such seat";
          else {
            placeForTest(s, seat, def);
            log(s, `${s.players[seat].name} gets ${def.name} on the battlefield (dev)`);
          }
        }
        break;
      }
      case "dice":
        rollDie(s, pid, message.sides && message.sides >= 2 ? message.sides : 20);
        break;
      case "coin":
        flipCoin(s, pid);
        break;
      default:
        error = `Unknown action ${String(message.t)}`;
    }

    if (error) {
      client.send("errorText", { message: error });
      return;
    }
    this.broadcastState();
    this.pump();
  }

  private handleChat(client: Client, message: { text?: string }) {
    const seat = this.seatOf(client);
    const text = (message?.text ?? "").trim().slice(0, 400);
    if (!seat || !text) return;
    this.logChat({ name: seat.name, text, at: Date.now() });
  }

  private logChat(line: ChatLine, system = false) {
    this.chat.push(line);
    if (this.chat.length > 200) this.chat.shift();
    this.broadcast("chat", { ...line, system });
  }

  /** Runs computers and skipped turns, one step at a time, then sends a view to each seat. */
  private pump() {
    if (!this.game || this.finished) return;
    const s = this.game;

    if (s.winner !== null) {
      this.finish();
      return;
    }

    let acted = false;
    if (needsTurnSkip(s)) {
      advanceStep(s);
      acted = true;
    } else if (aiBlockingSeat(s) !== null) {
      aiDeclareBlocks(s);
      acted = true;
    } else {
      const botMulligan = s.mulliganOpen.find((pid) => this.seats[pid]?.bot);
      if (botMulligan !== undefined) {
        keepHand(s, botMulligan);
        acted = true;
      } else if (s.discard && this.seats[s.discard.player]?.bot) {
        const hand = s.players[s.discard.player].hand;
        const ids = hand.slice(0, s.discard.count).map((card) => card.id);
        discardDown(s, s.discard.player, ids);
        acted = true;
      } else {
        const aiSeat = aiToAct(s);
        if (aiSeat !== null) {
          if (!aiNextAction(s, aiSeat, this.botLevel)) advanceStep(s);
          acted = true;
        }
      }
    }

    this.broadcastState();

    if (acted) {
      if (s.winner !== null) {
        this.finish();
        return;
      }
      this.schedule();
    }
  }

  private schedule() {
    if (this.timer || this.finished) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, Math.max(0, config.botDelayMs));
  }

  private broadcastState() {
    if (!this.game) return;
    for (const client of this.clients) {
      const seat = this.seatOf(client);
      if (!seat) continue;
      client.send("state", viewFor(this.game, seat.index));
    }
  }

  private sendState(client: Client) {
    const seat = this.seatOf(client);
    if (!this.game || !seat) return;
    client.send("state", viewFor(this.game, seat.index));
  }

  private finish() {
    const s = this.game;
    if (!s || this.finished) return;
    this.finished = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    const winner = s.winner === "draw" ? null : s.winner;
    const seats: ResultSeat[] = this.seats.map((seat) => {
      const player = s.players[seat.index];
      const place = winner === null ? 1 : seat.index === winner ? 1 : 2;
      return {
        seat: seat.index,
        playerId: seat.playerId,
        displayName: seat.name,
        bot: seat.bot,
        botLevel: this.botLevel,
        place,
        finalLife: player?.life ?? 0,
        timedOutTurns: 0,
        leftEarly: seat.leftEarly,
        stats: {
          won: place === 1 ? 1 : 0,
          place,
          life: player?.life ?? 0,
          turns: s.turn,
          poison: player?.poison ?? 0,
        },
      };
    });

    const result: MatchResult = {
      schema: 1,
      matchId: this.matchId,
      game: config.gameId,
      ranked: this.ranked,
      ladder: this.ranked ? this.ladder : null,
      tableName: this.tableName,
      rules: "free-for-all, 20 life, 60-card preset decks",
      seed: String(this.matchId),
      rounds: s.turn,
      startedAt: this.startedAt,
      endedAt: new Date().toISOString(),
      endReason:
        winner === null
          ? "The game ended in a draw."
          : `${this.seats[winner]?.name ?? "A player"} won the table.`,
      seats,
    };

    // A seat that a person once held still counts, even if a computer took it over.
    const humans = seats.filter((seat) => seat.playerId);
    const recorded = humans.length > 0 && Boolean(config.resultSecret);
    if (recorded) queueResult(result);
    if (process.env.SERVER_LOG_RESULTS === "1") {
      console.log(`[table ${this.roomId}] ${result.endReason} recorded=${recorded}`);
    }

    this.broadcast("result", {
      winner,
      reason: result.endReason,
      seats: seats.map((seat) => ({
        name: seat.displayName,
        place: seat.place,
        life: seat.finalLife,
        bot: seat.bot,
      })),
      recorded,
    });
    this.sendSeats();
  }
}
