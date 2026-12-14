import { useState } from "react";
import { MAX_PLAYERS, MIN_PLAYERS } from "@mtg/rules";
import type { ChatLine, LobbySnapshot } from "../net/client";
import type { Player } from "../auth";
import { ChatBox } from "./ChatBox";

interface Props {
  me: Player;
  snapshot: LobbySnapshot;
  chat: ChatLine[];
  busy: string;
  onRefresh: () => void;
  onCreate: (options: { name: string; ranked: boolean; deckId: string }) => void;
  onJoin: (roomId: string) => void;
  onChat: (text: string) => void;
}

/** The lobby: live tables, a create form and chat. */
export function LobbyView({ me, snapshot, chat, busy, onRefresh, onCreate, onJoin, onChat }: Props) {
  const [tableName, setTableName] = useState("");
  const [ranked, setRanked] = useState(false);
  const [deckId, setDeckId] = useState(snapshot.decks[0]?.id ?? "");

  const decks = snapshot.decks.length
    ? snapshot.decks
    : [
        { id: "preset:mono-white", name: "White Weenie" },
        { id: "preset:mono-red", name: "Red Aggro" },
      ];
  const chosenDeck = deckId || decks[0]?.id || "";

  return (
    <div className="online-lobby">
      <section className="online-card">
        <h2>Live tables</h2>
        <p className="online-hint">
          {snapshot.online.length} {snapshot.online.length === 1 ? "player" : "players"} in the
          lobby{me ? ` · you are ${me.name}` : ""}
        </p>
        <div className="online-actions">
          <button className="online-btn" onClick={onRefresh} disabled={Boolean(busy)}>
            Refresh
          </button>
          {busy && <span className="online-busy">{busy}</span>}
        </div>
        <ul className="online-tables">
          {snapshot.tables.map((table) => (
            <li className="online-table-row" key={table.id}>
              <span className="online-table-name">{table.name}</span>
              <span className="online-table-meta">
                {table.seats} of {MAX_PLAYERS} seats
                {table.ranked ? " · ranked" : ""}
                {table.started ? " · playing" : " · waiting"}
              </span>
              <button
                className="online-btn gold small"
                disabled={table.started || table.seats >= MAX_PLAYERS}
                onClick={() => onJoin(table.id)}
              >
                {table.seats >= MAX_PLAYERS ? "Full" : table.started ? "Playing" : "Join"}
              </button>
            </li>
          ))}
          {snapshot.tables.length === 0 && (
            <li className="online-hint">No tables yet. Make one below.</li>
          )}
        </ul>
      </section>

      <section className="online-card">
        <h2>Make a table</h2>
        <form
          className="online-form"
          onSubmit={(e) => {
            e.preventDefault();
            onCreate({ name: tableName.trim(), ranked, deckId: chosenDeck });
          }}
        >
          <label className="online-field">
            <span>Table name</span>
            <input
              className="online-input"
              placeholder={`${me.name}'s table`}
              value={tableName}
              onChange={(e) => setTableName(e.target.value)}
            />
          </label>
          <label className="online-field">
            <span>Your deck</span>
            <select className="online-input" value={chosenDeck} onChange={(e) => setDeckId(e.target.value)}>
              {decks.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </label>
          <label className="online-check">
            <input type="checkbox" checked={ranked} onChange={(e) => setRanked(e.target.checked)} />
            Ranked game
          </label>
          <button className="online-btn gold" type="submit" disabled={Boolean(busy)}>
            Create table
          </button>
          <p className="online-hint">
            {MIN_PLAYERS} to {MAX_PLAYERS} seats. Fill empty seats with computers in the waiting
            room.
          </p>
        </form>
      </section>

      <ChatBox chat={chat} onChat={onChat} title="Lobby chat" />
    </div>
  );
}
