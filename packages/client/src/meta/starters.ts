import type { CardDef, Color } from "@mtg/rules";
import { buildPresetDeck, type Archetype } from "../data/pool";

/**
 * Four random starter decks for the level and packs mockup.
 *
 * A seed makes the same four decks every time, so the shop is stable between
 * visits and a reset gives the player a fresh set. Each deck is a legal 60-card
 * deck built only from cards the rules engine can play, with 24 basic lands.
 */
export interface StarterDeck {
  id: string;
  name: string;
  colors: Color[];
  price: number;
  cards: CardDef[];
  blurb: string;
}

/** Price in points. The first deck is free. */
export const STARTER_PRICES = [0, 400, 650, 900];

const ADJECTIVES = [
  "Ashen", "Storm", "Verdant", "Ember", "Frost", "Gilded", "Hollow", "Sunlit",
  "Dusk", "Iron", "Tidal", "Crimson", "Pale", "Wild", "Radiant", "Silent",
];

const NOUNS = [
  "Vanguard", "Company", "Host", "Warband", "Patrol", "Covenant", "Legion",
  "Swarm", "March", "Bastion", "Cohort", "Rangers", "Conclave", "Pack",
];

const PAIRS: Color[][] = [
  ["W", "U"], ["U", "B"], ["B", "R"], ["R", "G"], ["G", "W"],
  ["W", "B"], ["U", "R"], ["B", "G"], ["R", "W"], ["G", "U"],
];

/** Small deterministic random number generator (mulberry32). */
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

function pick<T>(next: () => number, list: T[]): T {
  return list[Math.floor(next() * list.length) % list.length];
}

function colourName(colors: Color[]): string {
  const map: Record<string, string> = {
    W: "White", U: "Blue", B: "Black", R: "Red", G: "Green",
  };
  return colors.map((c) => map[c] ?? c).join(" and ");
}

function buildOne(
  pool: CardDef[],
  colors: Color[],
  seed: number,
  index: number,
  name: string,
): StarterDeck {
  const arch: Archetype = {
    id: `starter-${seed}-${index}`,
    name,
    colors,
    blurb: `${colourName(colors)} starter deck.`,
  };
  let cards = buildPresetDeck(pool, arch);
  if (cards.length !== 60) {
    // A pool without basics for these colours falls back to a mono-white deck.
    cards = buildPresetDeck(pool, {
      ...arch,
      id: `${arch.id}-fallback`,
      colors: ["W"],
      name,
    });
  }
  return {
    id: `starter-${seed}-${index}`,
    name,
    colors,
    price: STARTER_PRICES[index] ?? 900,
    cards,
    blurb: `${colourName(colors)} · 60 cards · 24 lands`,
  };
}

/** Builds the four starter decks for one seed. */
export function makeStarterDecks(pool: CardDef[], seed: number): StarterDeck[] {
  if (!pool.length) return [];
  const next = rng(seed ^ 0x9e3779b9);
  const colours: Color[] = ["W", "U", "B", "R", "G"];
  const used = new Set<string>();
  const chosen: Color[][] = [];

  const mono: Color = pick(next, colours);
  chosen.push([mono]);
  used.add(mono);

  while (chosen.length < 4) {
    const pair = pick(next, PAIRS);
    const key = pair.join("");
    if (used.has(key)) continue;
    used.add(key);
    chosen.push(pair);
  }

  // Distinct names: one adjective and one noun per deck, never repeated.
  const usedAdjectives = new Set<string>();
  const usedNouns = new Set<string>();
  const names = chosen.map(() => {
    let adjective = pick(next, ADJECTIVES);
    for (let i = 0; usedAdjectives.has(adjective) && i < ADJECTIVES.length; i++) {
      adjective = pick(next, ADJECTIVES);
    }
    usedAdjectives.add(adjective);
    let noun = pick(next, NOUNS);
    for (let i = 0; usedNouns.has(noun) && i < NOUNS.length; i++) {
      noun = pick(next, NOUNS);
    }
    usedNouns.add(noun);
    return `${adjective} ${noun}`;
  });

  return chosen.map((colors, index) => buildOne(pool, colors, seed, index, names[index]));
}
