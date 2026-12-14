import type { CardDef } from "@mtg/rules";

/**
 * The player's profile for the packs and level mockup.
 *
 * One record in localStorage holds everything: the level and experience, the
 * points wallet, the win and loss count, the card collection and the starter
 * decks the player owns. Every write goes through `writeProfile`, which also
 * tells the screens that listen, so two views never show different numbers.
 */
export const PROFILE_KEY = "mtg-mockup-profile-v1";
export const PROFILE_VERSION = 1;

/** Points and experience for one finished match. */
export const WIN_POINTS = 120;
export const WIN_XP = 40;
export const LOSS_POINTS = 30;
export const LOSS_XP = 10;
/** A new player can buy one cheap pack before the first win. */
export const START_POINTS = 350;

export interface Profile {
  version: number;
  /** Seed for the random starter decks. A new seed makes four new decks. */
  seed: number;
  xp: number;
  points: number;
  wins: number;
  losses: number;
  matchesPlayed: number;
  packsOpened: number;
  /** Card id to number of copies owned. */
  owned: Record<string, number>;
  /** Ids of the starter decks the player owns. */
  ownedStarterDecks: string[];
}

/** Experience needed to go from `level` to the next one. */
export function xpForNextLevel(level: number): number {
  return level < 5 ? 100 : 250;
}

/** Splits total experience into a level plus progress inside that level. */
export function levelProgress(xp: number): { level: number; intoLevel: number; needed: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpForNextLevel(level)) {
    left -= xpForNextLevel(level);
    level += 1;
  }
  return { level, intoLevel: left, needed: xpForNextLevel(level) };
}

function randomSeed(): number {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === "function") {
    const buffer = new Uint32Array(1);
    c.getRandomValues(buffer);
    return buffer[0] >>> 0;
  }
  return Math.floor(Math.random() * 0xffffffff);
}

function defaults(): Profile {
  return {
    version: PROFILE_VERSION,
    seed: randomSeed(),
    xp: 0,
    points: START_POINTS,
    wins: 0,
    losses: 0,
    matchesPlayed: 0,
    packsOpened: 0,
    owned: {},
    ownedStarterDecks: [],
  };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readProfile(): Profile {
  const store = storage();
  if (!store) return defaults();
  try {
    const raw = store.getItem(PROFILE_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<Profile>;
    if (parsed?.version !== PROFILE_VERSION) return defaults();
    const base = defaults();
    return {
      ...base,
      ...parsed,
      owned: { ...(parsed.owned ?? {}) },
      ownedStarterDecks: Array.isArray(parsed.ownedStarterDecks) ? parsed.ownedStarterDecks : [],
      seed: typeof parsed.seed === "number" ? parsed.seed : base.seed,
    };
  } catch {
    return defaults();
  }
}

let cache: Profile | null = null;
const listeners = new Set<(profile: Profile) => void>();
let firstWrite = false;

function writeProfile(next: Profile): Profile {
  cache = next;
  const store = storage();
  if (store) {
    try {
      store.setItem(PROFILE_KEY, JSON.stringify(next));
    } catch {
      // A full or blocked storage must never stop the game.
    }
  }
  if (!firstWrite) {
    firstWrite = true;
    // A fresh profile is saved on the first read so the seed stays stable.
    if (!store?.getItem(PROFILE_KEY)) {
      try {
        store?.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch {
        // Ignore.
      }
    }
  }
  for (const listener of listeners) listener(next);
  return next;
}

export function getProfile(): Profile {
  if (!cache) cache = writeProfile(readProfile());
  return cache;
}

/** Calls `listener` now and after every change. Returns the unsubscribe. */
export function subscribeProfile(listener: (profile: Profile) => void): () => void {
  listeners.add(listener);
  listener(getProfile());
  return () => listeners.delete(listener);
}

export interface AwardResult {
  points: number;
  xp: number;
  level: number;
  leveledUp: boolean;
}

/** Adds points and experience for one finished match. */
export function awardMatch(input: { won: boolean; mode?: "local" | "online" }): AwardResult {
  const before = getProfile();
  const beforeLevel = levelProgress(before.xp).level;
  const points = input.won ? WIN_POINTS : LOSS_POINTS;
  const xp = input.won ? WIN_XP : LOSS_XP;
  const next: Profile = {
    ...before,
    points: before.points + points,
    xp: before.xp + xp,
    wins: before.wins + (input.won ? 1 : 0),
    losses: before.losses + (input.won ? 0 : 1),
    matchesPlayed: before.matchesPlayed + 1,
  };
  writeProfile(next);
  const afterLevel = levelProgress(next.xp).level;
  return { points, xp, level: afterLevel, leveledUp: afterLevel > beforeLevel };
}

/** Same award for a finished online table. Kept for the online results screen. */
export function awardOnlineResult(won: boolean): AwardResult {
  return awardMatch({ won, mode: "online" });
}

/** Takes points for a shop purchase. Returns false when there are not enough. */
export function spendPoints(amount: number): boolean {
  const profile = getProfile();
  if (amount > profile.points) return false;
  writeProfile({ ...profile, points: profile.points - amount });
  return true;
}

/** Adds cards from an opened pack to the collection. */
export function addCardsToCollection(cards: CardDef[]): void {
  const profile = getProfile();
  const owned = { ...profile.owned };
  for (const card of cards) owned[card.id] = (owned[card.id] ?? 0) + 1;
  writeProfile({ ...profile, owned });
}

/** Records one opened pack and adds its cards in a single write. */
export function registerPackOpen(cards: CardDef[]): void {
  const profile = getProfile();
  const owned = { ...profile.owned };
  for (const card of cards) owned[card.id] = (owned[card.id] ?? 0) + 1;
  writeProfile({ ...profile, owned, packsOpened: profile.packsOpened + 1 });
}

/** Buys a starter deck: takes the points and marks the deck as owned. */
export function buyStarterDeck(id: string, price: number): boolean {
  const profile = getProfile();
  if (profile.ownedStarterDecks.includes(id)) return true;
  if (price > profile.points) return false;
  writeProfile({
    ...profile,
    points: profile.points - price,
    ownedStarterDecks: [...profile.ownedStarterDecks, id],
  });
  return true;
}

/** Marks a free deck as owned without charging. */
export function ownStarterDeck(id: string): void {
  const profile = getProfile();
  if (profile.ownedStarterDecks.includes(id)) return;
  writeProfile({ ...profile, ownedStarterDecks: [...profile.ownedStarterDecks, id] });
}

export function ownsCard(id: string): boolean {
  return (getProfile().owned[id] ?? 0) > 0;
}

export function collectionSize(profile = getProfile()): number {
  return Object.values(profile.owned).reduce((sum, n) => sum + n, 0);
}

export function collectionNames(profile = getProfile()): number {
  return Object.keys(profile.owned).length;
}

/** Starts again: new seed, no cards, no points spent beyond the starting wallet. */
export function resetProfile(): Profile {
  return writeProfile({ ...defaults(), seed: randomSeed() });
}
