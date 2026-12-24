import { useEffect, useState } from "react";
import { BOT_LEVELS, MAX_PLAYERS, MIN_PLAYERS } from "@mtg/rules";
import type { ChatLine, SeatsPayload } from "../net/client";
import type { Player } from "../auth";
import { bridge } from "../launcher-bridge";
import { ChatBox } from "./ChatBox";
import { Rank } from "./Rank";

interface Props {
  me: Player;
  seats: SeatsPayload;
  chat: ChatLine[];
  busy: string;
  onAddBot: () => void;
  onBotLevel: (level: string) => void;
  onRemoveBot: (index: number) => void;
  onStart: () => void;
  onSetDeck: (deckId: string) => void;
  onChat: (text: string) => void;
  onLeave: () => void;
}

/** The waiting room: seats, computers, invites and Start. */
export function WaitingRoom({
  me,
  seats,
  chat,
  busy,
  onAddBot,
  onBotLevel,
  onRemoveBot,
  onStart,
  onSetDeck,
  onChat,
  onLeave,
}: Props) {
  const [invited, setInvited] = useState("");
  const [, setAvatarTick] = useState(0);
  const mySeat = seats.seats.find((seat) => seat.playerId === me.id);
  const isHost = Boolean(mySeat?.host);
  const seatedIds = seats.seats.map((seat) => seat.playerId ?? "").filter(Boolean);

  useEffect(() => {
    const update = () => {
      setInvited(bridge.invitedHtml(seats.roomId, seatedIds));
      setAvatarTick((n) => n + 1); // the launcher sent new avatars
    };
    update();
    const off = bridge.onChange(update);
    return () => {
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seats.roomId, seats.seats.length]);

  const inviteButton = bridge.inviteButtonHtml("Invite friends");

  return (
    <div className="online-waiting">
      <section className="online-card">
        <div className="online-card-head">
          <h2>{seats.name}</h2>
          <span className="online-badge">{seats.ranked ? "Ranked" : "Casual"}</span>
          <button className="online-btn small" onClick={onLeave}>
            Leave
          </button>
        </div>
        <p className="online-hint">
          Waiting for the host to start. {seats.seats.length} of {MAX_PLAYERS} seats taken
          {seats.ranked ? " · this game counts for the ladder" : ""}.
        </p>

        <ul className="online-seats">
          {seats.seats.map((seat) => (
            <li className={seat.playerId === me.id ? "online-seat mine" : "online-seat"} key={seat.index}>
              <span className="online-seat-name">
                <span
                  className="online-seat-avatar"
                  dangerouslySetInnerHTML={{
                    __html: bridge.avatarImg(seat.playerId ?? `bot-${seat.index}`, seat.name, 28),
                  }}
                />
                {!seat.bot && <Rank id={seat.playerId} />}
                {seat.name}
                {seat.host ? " · host" : ""}
                {seat.bot ? " · computer" : ""}
              </span>
              <span className="online-seat-deck">
                {seat.playerId === me.id ? (
                  <select
                    className="online-input small"
                    value={seat.deckId}
                    onChange={(e) => onSetDeck(e.target.value)}
                    aria-label="Your deck"
                  >
                    {seats.decks.map((deck) => (
                      <option key={deck.id} value={deck.id}>
                        {deck.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  seat.deckId.replace("preset:", "")
                )}
              </span>
              {isHost && seat.bot && (
                <button className="online-btn small" onClick={() => onRemoveBot(seat.index)}>
                  Remove
                </button>
              )}
            </li>
          ))}
          {Array.from({ length: Math.max(0, MIN_PLAYERS - seats.seats.length) }).map((_, i) => (
            <li className="online-seat empty" key={`open-${i}`}>
              <span className="online-seat-name">Open seat</span>
            </li>
          ))}
        </ul>

        {invited && <div className="online-invited" dangerouslySetInnerHTML={{ __html: invited }} />}
        {inviteButton && (
          <div className="online-invite" dangerouslySetInnerHTML={{ __html: inviteButton }} />
        )}

        <div className="online-actions">
          {isHost && (
            <>
              <label className="online-hint sw-level">
                Computers play as{" "}
                <select
                  className="online-input small"
                  value={seats.botLevel ?? "adept"}
                  onChange={(e) => onBotLevel(e.target.value)}
                  aria-label="How well the computers play"
                >
                  {BOT_LEVELS.map((level) => (
                    <option key={level.key} value={level.key} title={level.blurb}>
                      {level.label}
                    </option>
                  ))}
                </select>
                <small>{BOT_LEVELS.find((level) => level.key === (seats.botLevel ?? "adept"))?.blurb}</small>
              </label>
              <button
                className="online-btn"
                onClick={onAddBot}
                disabled={seats.seats.length >= MAX_PLAYERS}
              >
                + Add computer
              </button>
              <button
                className="online-btn gold"
                onClick={onStart}
                disabled={seats.seats.length < MIN_PLAYERS}
              >
                Start the game
              </button>
            </>
          )}
          {!isHost && <span className="online-hint">Only the host can start.</span>}
          {busy && <span className="online-busy">{busy}</span>}
        </div>
      </section>

      <ChatBox chat={chat} onChat={onChat} />
    </div>
  );
}
