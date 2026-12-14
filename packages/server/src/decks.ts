import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { CardDef } from "@mtg/rules";
import { config } from "./config.js";

export interface Deck {
  id: string;
  name: string;
  cards: CardDef[];
}

let cache: Deck[] | null = null;

function deckFile(): string {
  const candidates = [
    config.presetsFile,
    config.clientDir ? path.join(config.clientDir, "presets.json") : "",
    "packages/client/public/presets.json",
    path.resolve(process.cwd(), "../../packages/client/public/presets.json"),
  ].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) return file;
  }
  return "";
}

/** The ready-made decks, built by `npm run presets` in the client package. */
export function decks(): Deck[] {
  if (cache) return cache;
  const file = deckFile();
  if (!file) {
    throw new Error(
      "No deck list found. Run `npm run presets` first, or set PRESETS_FILE.",
    );
  }
  const json = JSON.parse(readFileSync(file, "utf8")) as { decks: Deck[] };
  cache = json.decks.filter((deck) => Array.isArray(deck.cards) && deck.cards.length > 0);
  return cache;
}

export function deckById(id: string): Deck {
  const list = decks();
  return list.find((deck) => deck.id === id) ?? list[0];
}

export function deckChoices(): Array<{ id: string; name: string }> {
  return decks().map((deck) => ({ id: deck.id, name: deck.name }));
}

let poolCache: CardDef[] | null = null;

/** The starter card pool, used by the dev "place a card" test button. */
export function poolCards(): CardDef[] {
  if (poolCache) return poolCache;
  const base = deckFile();
  const candidates = base
    ? [path.join(path.dirname(base), "pool.json")]
    : ["packages/client/public/pool.json"];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const json = JSON.parse(readFileSync(file, "utf8")) as
      | CardDef[]
      | { cards?: CardDef[]; pool?: CardDef[] };
    poolCache = Array.isArray(json) ? json : (json.cards ?? json.pool ?? []);
    return poolCache;
  }
  poolCache = [];
  return poolCache;
}

/** Finds a pool card by full name, then by the start of the name. */
export function poolCardByName(name: string): CardDef | undefined {
  const want = name.trim().toLowerCase();
  if (!want) return undefined;
  const cards = poolCards();
  return (
    cards.find((card) => card.name.toLowerCase() === want) ??
    cards.find((card) => card.name.toLowerCase().startsWith(want))
  );
}
