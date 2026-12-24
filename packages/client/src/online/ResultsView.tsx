import { useEffect, useRef } from "react";
import type { GameResult, SeatInfo } from "../net/client";
import { awardOnlineResult } from "../meta/store";
import { Rank } from "./Rank";

interface Props {
  result: GameResult;
  meName: string;
  seats: SeatInfo[];
  onBack: () => void;
}

/** The end screen: places, life and the result note. */
export function ResultsView({ result, meName, seats: table, onBack }: Props) {
  const seats = [...result.seats].sort((a, b) => a.place - b.place || b.life - a.life);
  const awarded = useRef(false);

  // Points and XP go in once, when the result appears.
  useEffect(() => {
    if (awarded.current) return;
    awarded.current = true;
    const mine = result.seats.find((seat) => !seat.bot && seat.name === meName);
    awardOnlineResult(Boolean(mine && mine.place === 1));
  }, [result, meName]);
  return (
    <div className="online-results">
      <section className="online-card">
        <h2>{result.winner === null ? "Draw" : "Game over"}</h2>
        <p className="online-hint">{result.reason}</p>
        <ol className="online-places">
          {seats.map((seat) => (
            <li key={`${seat.name}-${seat.place}`}>
              <span className="online-place">{seat.place}</span>
              <span className="online-place-name">
                {!seat.bot && <Rank id={table.find((s) => !s.bot && s.name === seat.name)?.playerId} />}
                {seat.name}
                {seat.bot ? " · computer" : ""}
              </span>
              <span className="online-life">{seat.life} life</span>
            </li>
          ))}
        </ol>
        <p className="online-hint">
          {result.recorded
            ? "The result went to your launcher. Your rank and stats update on your profile."
            : "This game was not sent to the launcher (casual table without a result secret)."}
        </p>
        <div className="online-actions">
          <button className="online-btn gold" onClick={onBack}>
            Back to lobby
          </button>
        </div>
      </section>
    </div>
  );
}
