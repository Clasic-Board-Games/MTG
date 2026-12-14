import type { GameState } from "@mtg/rules";

/**
 * One autosaved game slot in localStorage.
 *
 * A save is a full `GameState` plus a small header, so the menu can show what
 * the save holds without starting a game. The version is checked on load: a
 * save written by an older or newer build is ignored, never half-loaded.
 */
export const SAVE_KEY = "mtg-mockup-game";
export const SAVE_VERSION = 1;

export interface SaveInfo {
  version: number;
  savedAt: number;
  turn: number;
  step: string;
  /** Seat names, in seat order. */
  players: string[];
  winner: GameState["winner"];
}

interface SaveFile extends SaveInfo {
  state: GameState;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function looksLikeState(value: unknown): value is GameState {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<GameState>;
  return (
    Array.isArray(s.players) &&
    s.players.length >= 2 &&
    typeof s.turn === "number" &&
    typeof s.step === "string" &&
    Array.isArray(s.stack) &&
    Array.isArray(s.log) &&
    typeof s.uidSeed === "number"
  );
}

function infoOf(file: SaveFile): SaveInfo {
  return {
    version: file.version,
    savedAt: file.savedAt,
    turn: file.turn,
    step: file.step,
    players: file.players,
    winner: file.winner,
  };
}

/** Writes the current game over the old save. Failures (quota, private mode) are ignored. */
export function saveGame(state: GameState): void {
  const store = storage();
  if (!store) return;
  const file: SaveFile = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    turn: state.turn,
    step: state.step,
    players: state.players.map((p) => p.name),
    winner: state.winner,
    state,
  };
  try {
    store.setItem(SAVE_KEY, JSON.stringify(file));
  } catch {
    // A full or blocked storage must never stop the game.
  }
}

/** The saved game, or null when there is none, it is old, or it is damaged. */
export function readSave(): { state: GameState; info: SaveInfo } | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(SAVE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const file = JSON.parse(raw) as SaveFile;
    if (file?.version !== SAVE_VERSION) return null;
    if (!looksLikeState(file.state)) return null;
    return { state: file.state, info: infoOf(file) };
  } catch {
    return null;
  }
}

/** The saved game state, ready to start a game with. */
export function loadGame(): GameState | null {
  return readSave()?.state ?? null;
}

/** The save header for the menu, without the full game. */
export function savedGameInfo(): SaveInfo | null {
  return readSave()?.info ?? null;
}

export function hasSave(): boolean {
  return readSave() !== null;
}

export function clearSave(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(SAVE_KEY);
  } catch {
    // Nothing to do.
  }
}
