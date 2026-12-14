import type { GameState, PlayerState } from "@mtg/rules";

/**
 * What one seat may see. Another player's hand never leaves the server:
 * the cards are dropped and only the size is sent.
 */
export interface SeatView {
  you: number;
  game: GameState;
  handSizes: number[];
}

export function viewFor(state: GameState, seat: number): SeatView {
  const players: PlayerState[] = state.players.map((player, i) =>
    i === seat ? player : { ...player, hand: [] },
  );
  return {
    you: seat,
    game: { ...state, players },
    handSizes: state.players.map((player) => player.hand.length),
  };
}
