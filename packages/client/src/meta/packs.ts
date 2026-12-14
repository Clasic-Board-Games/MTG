import type { CardDef } from "@mtg/rules";
import { isAutomated } from "../data/pool";

/**
 * Booster packs for the packs and level mockup.
 *
 * A pack is a fixed rarity mix, drawn from the loaded pool. Cards the rules
 * engine can play come first, so most of what a player opens is usable in a
 * game. The rarest card in a pack is marked as the foil.
 */
export type PackRarity = "common" | "uncommon" | "rare" | "mythic";

export interface PackDef {
  id: string;
  name: string;
  price: number;
  blurb: string;
  mix: Array<[PackRarity, number]>;
}

export const PACKS: PackDef[] = [
  {
    id: "starter",
    name: "Starter Pack",
    price: 200,
    blurb: "4 commons and 2 uncommons. The cheapest way to grow a collection.",
    mix: [["common", 4], ["uncommon", 2]],
  },
  {
    id: "rare",
    name: "Rare Pack",
    price: 600,
    blurb: "2 commons, 2 uncommons and 2 rares. Two shots at a strong card.",
    mix: [["common", 2], ["uncommon", 2], ["rare", 2]],
  },
  {
    id: "mythic",
    name: "Mythic Pack",
    price: 1400,
    blurb: "1 uncommon pair plus 2 rares and a mythic. The best cards in the pool.",
    mix: [["common", 1], ["uncommon", 2], ["rare", 2], ["mythic", 1]],
  },
];

const RANK: Record<string, number> = { common: 0, uncommon: 1, rare: 2, mythic: 3 };

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(next: () => number, list: T[]): T | undefined {
  if (!list.length) return undefined;
  return list[Math.floor(next() * list.length) % list.length];
}

/** The rarity of a card, or "common" for anything unusual. */
export function packRarity(card: CardDef): PackRarity {
  const rarity = (card.rarity ?? "").toLowerCase();
  if (rarity === "mythic") return "mythic";
  if (rarity === "rare" || rarity === "special" || rarity === "bonus") return "rare";
  if (rarity === "uncommon") return "uncommon";
  return "common";
}

/** True when this card is the rarest one in the pack (shown as foil). */
export function isFoil(cards: CardDef[], card: CardDef): boolean {
  const top = cards.reduce((best, c) => Math.max(best, RANK[packRarity(c)] ?? 0), 0);
  return RANK[packRarity(card)] === top && top >= 2;
}

interface Buckets {
  playable: Record<PackRarity, CardDef[]>;
  anything: Record<PackRarity, CardDef[]>;
}

function buckets(pool: CardDef[]): Buckets {
  const empty = (): Record<PackRarity, CardDef[]> => ({
    common: [], uncommon: [], rare: [], mythic: [],
  });
  const out: Buckets = { playable: empty(), anything: empty() };
  for (const card of pool) {
    const rarity = packRarity(card);
    out.anything[rarity].push(card);
    if (isAutomated(card)) out.playable[rarity].push(card);
  }
  return out;
}

/**
 * Draws the cards for one pack. The seed makes the same opening repeatable,
 * which keeps tests simple.
 */
export function openPack(pack: PackDef, pool: CardDef[], seed: number): CardDef[] {
  if (!pool.length) return [];
  const split = buckets(pool);
  const next = rng(seed ^ pack.id.length * 2654435761);
  const cards: CardDef[] = [];
  const seen = new Set<string>();

  for (const [rarity, count] of pack.mix) {
    for (let i = 0; i < count; i++) {
      const fromPlayable = split.playable[rarity].filter((c) => !seen.has(c.id));
      const fromAnything = split.anything[rarity].filter((c) => !seen.has(c.id));
      const card =
        pick(next, fromPlayable) ??
        pick(next, fromAnything) ??
        pick(next, split.playable.common.filter((c) => !seen.has(c.id))) ??
        pick(next, split.anything.common);
      if (!card) continue;
      seen.add(card.id);
      cards.push(card);
    }
  }
  return cards;
}

/** One short line for the shop about what a pack holds. */
export function packContents(pack: PackDef): string {
  return pack.mix
    .map(([rarity, count]) => `${count} ${rarity}${count === 1 ? "" : "s"}`)
    .join(", ");
}
