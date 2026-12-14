import type { CardDef, Color } from "@mtg/rules";
import { analysis } from "@mtg/rules";
import { WUBRG, isBasicLand, isLand, parseCost } from "@mtg/rules";

const BASE = import.meta.env.BASE_URL;

/** The starter pool: a few core sets, loaded on the first screen. */
export async function loadPool(): Promise<CardDef[]> {
  const res = await fetch(`${BASE}pool.json`);
  if (!res.ok) throw new Error(`Could not load the card pool (${res.status})`);
  return (await res.json()) as CardDef[];
}

export interface SetInfo {
  code: string;
  name: string;
  released_at: string;
  set_type: string;
  count: number;
}

let setListCache: SetInfo[] | null = null;

/** Every Magic set that has cards in the pool (305 sets). */
export async function loadSetList(): Promise<SetInfo[]> {
  if (setListCache) return setListCache;
  const res = await fetch(`${BASE}sets.json`);
  if (!res.ok) throw new Error(`Could not load the set list (${res.status})`);
  setListCache = (await res.json()) as SetInfo[];
  return setListCache;
}

const setCache = new Map<string, CardDef[]>();

/** Loads one set by its Scryfall set code, such as "m21" or "zen". */
export async function loadSet(code: string): Promise<CardDef[]> {
  const cached = setCache.get(code);
  if (cached) return cached;
  const res = await fetch(`${BASE}cards/${code}.json`);
  if (!res.ok) throw new Error(`Could not load set ${code.toUpperCase()} (${res.status})`);
  const cards = (await res.json()) as CardDef[];
  setCache.set(code, cards);
  return cards;
}

/** Loads every set. This is about 19 MB, so show a progress note while it runs. */
export async function loadAllSets(
  onProgress?: (done: number, total: number) => void,
): Promise<CardDef[]> {
  const list = await loadSetList();
  const queue = [...list];
  const out: CardDef[] = [];
  let done = 0;
  const worker = async () => {
    for (;;) {
      const item = queue.shift();
      if (!item) return;
      out.push(...(await loadSet(item.code)));
      done += 1;
      onProgress?.(done, list.length);
    }
  };
  await Promise.all(Array.from({ length: 8 }, () => worker()));
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export function isAutomated(def: CardDef): boolean {
  return analysis(def).automated;
}

export function automationReason(def: CardDef): string | undefined {
  const a = analysis(def);
  return a.automated ? undefined : a.reason;
}

const BASIC_NAMES: Record<Color, string> = {
  W: "Plains",
  U: "Island",
  B: "Swamp",
  R: "Mountain",
  G: "Forest",
  C: "Wastes",
};

export function findBasic(pool: CardDef[], color: Color): CardDef | undefined {
  const name = BASIC_NAMES[color];
  return (
    pool.find((c) => c.name === name && isBasicLand(c)) ??
    pool.find((c) => c.name === name)
  );
}

export interface Archetype {
  id: string;
  name: string;
  colors: Color[];
  blurb: string;
  /** Keywords this deck wants, so its cards look and play like its theme. */
  prefers?: string[];
}

export const ARCHETYPES: Archetype[] = [
  { id: "mono-white", name: "White Weenie", colors: ["W"], blurb: "Cheap creatures, lifelink and flying.", prefers: ["flying", "lifelink", "vigilance"] },
  { id: "mono-blue", name: "Blue Skies", colors: ["U"], blurb: "Flying creatures and counterspells.", prefers: ["flying"] },
  { id: "mono-black", name: "Black Midrange", colors: ["B"], blurb: "Removal and deathtouch.", prefers: ["deathtouch", "lifelink"] },
  { id: "mono-red", name: "Red Aggro", colors: ["R"], blurb: "Fast damage and burn.", prefers: ["haste", "first strike"] },
  { id: "mono-green", name: "Green Stompy", colors: ["G"], blurb: "Big creatures and growth.", prefers: ["trample", "reach"] },
  { id: "boros", name: "Boros Beatdown", colors: ["R", "W"], blurb: "Red and white attackers.", prefers: ["first strike", "haste", "flying"] },
  { id: "dimir", name: "Dimir Control", colors: ["U", "B"], blurb: "Black removal with blue tricks.", prefers: ["flying", "deathtouch"] },
  { id: "selesnya", name: "Selesnya Tokens", colors: ["G", "W"], blurb: "Green and white creatures.", prefers: ["trample", "vigilance"] },
];

function inIdentity(def: CardDef, colors: Color[]): boolean {
  return (def.color_identity ?? []).every((c) => colors.includes(c as Color));
}

function cardScore(def: CardDef, prefers: string[] = []): number {
  const a = analysis(def);
  if (!a.automated) return -100;
  const keywords = (def.keywords ?? []).map((k) => k.toLowerCase());
  let score = 8 - def.cmc * 1.6;
  if (keywords.includes("defender")) score -= 7;
  if (a.spell?.target === "spell") score -= 1;
  if (a.spell?.effects[0]?.kind === "token") score += 2;
  if (a.spell?.effects.some((e) => e.kind === "damage" || e.kind === "destroy")) score += 3;

  for (const keyword of keywords) {
    if (keyword === "flying") score += 1.8;
    else if (keyword === "haste") score += 1.4;
    else if (keyword === "double strike") score += 1.6;
    else if (keyword === "trample" || keyword === "deathtouch" || keyword === "lifelink") score += 1;
    else if (keyword !== "defender") score += 0.5;
    if (prefers.includes(keyword)) score += 1.8;
  }

  const power = Number(def.power);
  const toughness = Number(def.toughness);
  if (Number.isFinite(power) && Number.isFinite(toughness)) {
    score += power * 0.7 + toughness * 0.3;
  }
  return score;
}

export function buildPresetDeck(pool: CardDef[], archetype: Archetype): CardDef[] {
  const playable = pool
    .filter(
      (def) =>
        !isLand(def) &&
        isAutomated(def) &&
        inIdentity(def, archetype.colors) &&
        def.cmc <= 6 &&
        !def.type_line.toLowerCase().includes("artifact") &&
        !def.type_line.toLowerCase().includes("enchantment"),
    )
    .sort(
      (a, b) =>
        cardScore(b, archetype.prefers ?? []) - cardScore(a, archetype.prefers ?? []),
    );

  const deck: CardDef[] = [];
  const target = 36;
  for (const def of playable) {
    if (deck.length >= target) break;
    const copies = Math.min(4, target - deck.length);
    const already = deck.filter((c) => c.name === def.name).length;
    if (already >= 4) continue;
    for (let i = 0; i < copies; i++) deck.push(def);
  }

  const lands = 60 - deck.length;
  const pipCount: Record<string, number> = {};
  for (const def of deck) {
    const cost = parseCost(def.mana_cost);
    for (const color of WUBRG) pipCount[color] = (pipCount[color] ?? 0) + cost.pips[color];
  }
  const colors = archetype.colors;
  const totalPips = colors.reduce((sum, c) => sum + (pipCount[c] ?? 0), 0) || colors.length;
  let remaining = lands;
  colors.forEach((color, i) => {
    const share =
      i === colors.length - 1
        ? remaining
        : Math.round((lands * ((pipCount[color] ?? 0) || 1)) / totalPips);
    const count = Math.min(remaining, Math.max(1, share));
    const basic = findBasic(pool, color);
    if (basic) for (let n = 0; n < count; n++) deck.push(basic);
    remaining -= count;
  });
  return deck;
}

export interface PoolStats {
  /** Cards in the whole pool, one per printing. */
  total: number;
  /** Cards the rules engine can play, counted per printing. */
  playable: number;
  /** Different card names in the pool. */
  names: number;
  /** Different card names the rules engine can play. */
  playableNames: number;
  sets: number;
}

/** Counts written by scripts/build-presets.mjs, so the menu needs no full pool load. */
export async function loadPoolStats(): Promise<PoolStats> {
  const res = await fetch(`${BASE}pool-stats.json`);
  if (!res.ok) throw new Error(`Could not load the pool counts (${res.status})`);
  return (await res.json()) as PoolStats;
}

export interface PresetDeck {
  id: string;
  name: string;
  cards: CardDef[];
}

/** Ready-made decks, built from the whole pool by scripts/build-presets.mjs. */
export async function loadPresets(): Promise<PresetDeck[]> {
  const res = await fetch(`${BASE}presets.json`);
  if (!res.ok) throw new Error(`Could not load the preset decks (${res.status})`);
  const json = (await res.json()) as { decks: PresetDeck[] };
  return json.decks ?? [];
}

export interface SavedDeck {
  name: string;
  archetypeId?: string;
  cards: CardDef[];
}

const STORAGE_KEY = "mtg-mockup-decks-v1";

export function loadSavedDeck(): SavedDeck | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedDeck;
    if (!parsed.cards?.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDeck(deck: SavedDeck): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(deck));
}

export function deckCounts(cards: CardDef[]): Map<string, { def: CardDef; count: number }> {
  const map = new Map<string, { def: CardDef; count: number }>();
  for (const card of cards) {
    const entry = map.get(card.name);
    if (entry) entry.count += 1;
    else map.set(card.name, { def: card, count: 1 });
  }
  return map;
}

export function deckErrors(cards: CardDef[]): string[] {
  const errors: string[] = [];
  if (cards.length < 60) errors.push(`Deck has ${cards.length} cards. Constructed decks need at least 60.`);
  if (cards.length > 60) errors.push(`Deck has ${cards.length} cards. This mockup plays exactly 60.`);
  for (const [, entry] of deckCounts(cards)) {
    if (entry.count > 4 && !isBasicLand(entry.def)) {
      errors.push(`${entry.def.name}: ${entry.count} copies (maximum is 4).`);
    }
  }
  return errors;
}
