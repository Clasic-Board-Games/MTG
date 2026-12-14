import type { CardDef, FormatId } from "@mtg/rules";
import { checkDeck, decodeDeckCode, encodeDeckCode, expandDeckCode } from "@mtg/rules";

/** A deck the player keeps in this browser. */
export interface SavedDeck {
  id: string;
  name: string;
  format: FormatId;
  cards: CardDef[];
  createdAt: number;
  updatedAt: number;
  archetypeId?: string;
}

const LIBRARY_KEY = "mtg-decks-v2";
/** The old single-slot save from before the library. Read once, then migrated. */
const LEGACY_KEY = "mtg-mockup-decks-v1";

function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `deck-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function readLibrary(): SavedDeck[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    if (!raw) return migrateLegacy();
    const parsed = JSON.parse(raw) as { decks?: SavedDeck[] };
    const decks = Array.isArray(parsed?.decks) ? parsed.decks : [];
    return decks.filter((d) => d && typeof d.id === "string" && Array.isArray(d.cards));
  } catch {
    return [];
  }
}

function writeLibrary(decks: SavedDeck[]): void {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify({ version: 2, decks }));
  } catch {
    // A full or blocked storage keeps the deck in memory only.
  }
}

/** Reads the old single saved deck and turns it into a library entry. */
function migrateLegacy(): SavedDeck[] {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return [];
    const old = JSON.parse(raw) as { name?: string; cards?: CardDef[]; archetypeId?: string };
    if (!old?.cards?.length) return [];
    const now = Date.now();
    const deck: SavedDeck = {
      id: newId(),
      name: old.name?.trim() || "Saved deck",
      format: "casual",
      cards: old.cards,
      createdAt: now,
      updatedAt: now,
      archetypeId: old.archetypeId,
    };
    writeLibrary([deck]);
    return [deck];
  } catch {
    return [];
  }
}

export function listDecks(): SavedDeck[] {
  return readLibrary().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getDeck(id: string): SavedDeck | null {
  return readLibrary().find((d) => d.id === id) ?? null;
}

export function createDeck(input: {
  name?: string;
  format?: FormatId;
  cards?: CardDef[];
} = {}): SavedDeck {
  const now = Date.now();
  const deck: SavedDeck = {
    id: newId(),
    name: input.name?.trim() || "New deck",
    format: input.format ?? "casual",
    cards: input.cards ?? [],
    createdAt: now,
    updatedAt: now,
  };
  writeLibrary([deck, ...readLibrary()]);
  return deck;
}

/** Adds a deck or replaces the one with the same id. */
export function saveDeckToLibrary(deck: SavedDeck): SavedDeck {
  const next: SavedDeck = { ...deck, updatedAt: Date.now() };
  const decks = readLibrary();
  const at = decks.findIndex((d) => d.id === next.id);
  if (at >= 0) decks[at] = next;
  else decks.unshift(next);
  writeLibrary(decks);
  return next;
}

export function renameDeck(id: string, name: string): SavedDeck | null {
  const decks = readLibrary();
  const deck = decks.find((d) => d.id === id);
  if (!deck) return null;
  deck.name = name.trim() || deck.name;
  deck.updatedAt = Date.now();
  writeLibrary(decks);
  return deck;
}

export function duplicateDeck(id: string): SavedDeck | null {
  const deck = getDeck(id);
  if (!deck) return null;
  const now = Date.now();
  const copy: SavedDeck = {
    ...deck,
    id: newId(),
    name: `${deck.name} copy`,
    cards: [...deck.cards],
    createdAt: now,
    updatedAt: now,
  };
  writeLibrary([copy, ...readLibrary()]);
  return copy;
}

export function deleteDeck(id: string): void {
  writeLibrary(readLibrary().filter((d) => d.id !== id));
}

/** The share code for a deck; throws a DeckCodeError when the deck is empty. */
export function deckShareCode(deck: SavedDeck): string {
  return encodeDeckCode(deck.cards);
}

export interface ImportResult {
  deck?: SavedDeck;
  error?: string;
  missing?: number;
}

/** Reads a share code and finds its cards. Cards of sets that are not loaded are reported. */
export function importDeckCode(
  code: string,
  lookup: (id: string) => CardDef | undefined,
  format: FormatId = "casual",
): ImportResult {
  let entries;
  try {
    entries = decodeDeckCode(code);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "The deck code is not valid." };
  }
  // Expand against the lookup, so the caller can retry with more cards loaded.
  const { cards, missing } = expandDeckCode(code, lookup);
  if (missing.length) return { missing: missing.length };
  if (!cards.length) return { error: "The deck code holds no cards." };

  const now = Date.now();
  const deck: SavedDeck = {
    id: newId(),
    name: `Imported deck (${entries.entries.length} cards)`,
    format,
    cards,
    createdAt: now,
    updatedAt: now,
  };
  writeLibrary([deck, ...readLibrary()]);
  return { deck };
}

/** Deck checks use the shared rules so the builder and the library agree. */
export function deckLegality(deck: SavedDeck) {
  return checkDeck(deck.cards, deck.format);
}
