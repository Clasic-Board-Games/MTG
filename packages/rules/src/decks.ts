import type { CardDef } from "./types";
import { isBasicLand, isLand } from "./text";

/* ------------------------------------------------------------------ */
/* Formats and legality                                                */
/* ------------------------------------------------------------------ */

export type FormatId = "casual" | "standard" | "modern" | "pioneer" | "pauper" | "commander";

export interface DeckFormat {
  id: FormatId;
  name: string;
  /** A deck must have at least this many cards. */
  minCards: number;
  /** A deck must have at most this many cards, or null for no upper bound. */
  maxCards: number | null;
  /** Copies of one card name, not counting basic lands. Commander is 1. */
  copyLimit: number;
  /** Earliest set release date a card may come from, as YYYY-MM-DD. */
  minReleased: string | null;
  /** Pauper allows common cards only. */
  commonsOnly: boolean;
  /** Every card must fit the commander's colour identity. */
  colourIdentity: boolean;
  /** One line for the deck builder. */
  note: string;
}

/** Standard keeps about three years of sets; the floor moves as time passes. */
export function standardFloor(now = new Date()): string {
  const d = new Date(now.getTime());
  d.setUTCFullYear(d.getUTCFullYear() - 3);
  return d.toISOString().slice(0, 10);
}

export function formatList(now = new Date()): DeckFormat[] {
  return [
    {
      id: "casual",
      name: "Casual",
      minCards: 60,
      maxCards: 60,
      copyLimit: 4,
      minReleased: null,
      commonsOnly: false,
      colourIdentity: false,
      note: "This mockup's table rules: exactly 60 cards, four copies at most.",
    },
    {
      id: "standard",
      name: "Standard",
      minCards: 60,
      maxCards: null,
      copyLimit: 4,
      minReleased: standardFloor(now),
      commonsOnly: false,
      colourIdentity: false,
      note: "60 cards or more, four copies at most, from sets of the last three years.",
    },
    {
      id: "modern",
      name: "Modern",
      minCards: 60,
      maxCards: null,
      copyLimit: 4,
      minReleased: "2003-07-28",
      commonsOnly: false,
      colourIdentity: false,
      note: "60 cards or more, four copies at most, from Eighth Edition onward.",
    },
    {
      id: "pioneer",
      name: "Pioneer",
      minCards: 60,
      maxCards: null,
      copyLimit: 4,
      minReleased: "2012-10-05",
      commonsOnly: false,
      colourIdentity: false,
      note: "60 cards or more, four copies at most, from Return to Ravnica onward.",
    },
    {
      id: "pauper",
      name: "Pauper",
      minCards: 60,
      maxCards: null,
      copyLimit: 4,
      minReleased: null,
      commonsOnly: true,
      colourIdentity: false,
      note: "60 cards or more, four copies at most, common cards only.",
    },
    {
      id: "commander",
      name: "Commander",
      minCards: 100,
      maxCards: 100,
      copyLimit: 1,
      minReleased: null,
      commonsOnly: false,
      colourIdentity: true,
      note: "Exactly 100 cards, one copy each, all inside the commander's colours.",
    },
  ];
}

export function formatById(id: string, now = new Date()): DeckFormat {
  return formatList(now).find((f) => f.id === id) ?? formatList(now)[0];
}

/** A card with no release date cannot be checked against a format's set floor. */
function releaseOf(def: CardDef): string {
  return def.released ?? "";
}

export interface LegalityResult {
  format: FormatId;
  formatName: string;
  ok: boolean;
  errors: string[];
  /** Counts that are fine but worth a look, such as an unknown set date. */
  warnings: string[];
}

/** The commander is the first legendary creature in the deck. */
export function findCommander(cards: CardDef[]): CardDef | null {
  return (
    cards.find(
      (c) => /\blegendary\b/i.test(c.type_line) && /\bcreature\b/i.test(c.type_line),
    ) ?? null
  );
}

/** Every colour in the deck's cards, commander included. */
export function deckColourIdentity(cards: CardDef[]): string[] {
  const out = new Set<string>();
  for (const card of cards) for (const c of card.color_identity ?? []) out.add(c);
  return [...out].sort();
}

function countsByName(cards: CardDef[]): Map<string, { def: CardDef; count: number }> {
  const map = new Map<string, { def: CardDef; count: number }>();
  for (const card of cards) {
    const entry = map.get(card.name);
    if (entry) entry.count += 1;
    else map.set(card.name, { def: card, count: 1 });
  }
  return map;
}

/** Checks one deck against a format, following the official deck rules. */
export function checkDeck(cards: CardDef[], format: FormatId | DeckFormat, now = new Date()): LegalityResult {
  const rules = typeof format === "string" ? formatById(format, now) : format;
  const errors: string[] = [];
  const warnings: string[] = [];
  const total = cards.length;

  if (total < rules.minCards) {
    errors.push(`Deck has ${total} cards. ${rules.name} needs at least ${rules.minCards}.`);
  }
  if (rules.maxCards !== null && total > rules.maxCards) {
    errors.push(`Deck has ${total} cards. ${rules.name} allows ${rules.maxCards}.`);
  }

  let commander: CardDef | null = null;
  if (rules.colourIdentity) {
    commander = findCommander(cards);
    if (!commander) {
      errors.push("Commander needs one legendary creature as its commander.");
    }
  }

  const identity = new Set((commander?.color_identity ?? []) as string[]);

  for (const { def, count } of countsByName(cards).values()) {
    const basic = isBasicLand(def);
    if (!basic && count > rules.copyLimit) {
      errors.push(
        rules.copyLimit === 1
          ? `${def.name}: ${count} copies. ${rules.name} allows one of each card.`
          : `${def.name}: ${count} copies (maximum is ${rules.copyLimit}).`,
      );
    }
    if (rules.commonsOnly && def.rarity !== "common") {
      errors.push(`${def.name} is ${def.rarity || "unknown rarity"}. Pauper allows commons only.`);
    }
    if (rules.minReleased) {
      const released = releaseOf(def);
      if (!released) {
        warnings.push(`${def.name} has no release date in the card data.`);
      } else if (released < rules.minReleased) {
        errors.push(`${def.name} is from ${def.set_name} (${released}), before ${rules.name} starts.`);
      }
    }
    if (rules.colourIdentity && commander && !basic) {
      const outside = (def.color_identity ?? []).filter((c) => !identity.has(c));
      if (outside.length) {
        errors.push(
          `${def.name} uses ${outside.join("")}, outside the commander's colours (${commander.name}).`,
        );
      }
    }
    if (rules.colourIdentity && basic) {
      const outside = (def.color_identity ?? []).filter((c) => !identity.has(c));
      if (outside.length) {
        errors.push(`${def.name} is outside the commander's colours (${commander?.name ?? "none"}).`);
      }
    }
  }

  if (rules.id === "commander" && !cards.some((c) => isLand(c))) {
    warnings.push("No lands in the deck.");
  }

  return {
    format: rules.id,
    formatName: rules.name,
    ok: errors.length === 0,
    errors: [...new Set(errors)].slice(0, 12),
    warnings: [...new Set(warnings)].slice(0, 4),
  };
}

/* ------------------------------------------------------------------ */
/* Share codes                                                         */
/* ------------------------------------------------------------------ */

/**
 * A deck code packs the card ids and their counts into one small text string.
 * Layout: "MTG1-" + base64url(version byte, unique count, then for each card
 * 16 bytes of id and a count byte).
 */
export const DECK_CODE_PREFIX = "MTG1-";
export const DECK_CODE_VERSION = 1;

export class DeckCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeckCodeError";
  }
}

export interface DeckCodeEntry {
  id: string;
  count: number;
}

export interface DeckCode {
  version: number;
  entries: DeckCodeEntry[];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function bytesToText(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += ALPHABET[(triple >> 18) & 63];
    out += ALPHABET[(triple >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(triple >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[triple & 63];
  }
  return out;
}

function textToBytes(text: string): Uint8Array {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of text) {
    const value = ALPHABET.indexOf(ch);
    if (value < 0) throw new DeckCodeError("The deck code has characters it cannot use.");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 255);
    }
  }
  return Uint8Array.from(out);
}

function writeVarint(out: number[], value: number): void {
  let v = value;
  while (v >= 128) {
    out.push((v & 127) | 128);
    v = Math.floor(v / 128);
  }
  out.push(v);
}

function idToBytes(id: string): number[] {
  const hex = id.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new DeckCodeError(`Card id is not a Scryfall id: ${id}`);
  const out: number[] = [];
  for (let i = 0; i < 32; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

function bytesToId(bytes: Uint8Array, at: number): string {
  let hex = "";
  for (let i = 0; i < 16; i++) hex += bytes[at + i].toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Makes the share code for a deck. Copies of the same card become one entry. */
export function encodeDeckCode(cards: Array<{ id: string }>): string {
  if (!cards.length) throw new DeckCodeError("A deck with no cards cannot be shared.");
  if (cards.length > 250) throw new DeckCodeError("The deck is too big to share as one code.");

  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const card of cards) {
    const seen = counts.get(card.id);
    if (seen === undefined) order.push(card.id);
    counts.set(card.id, (seen ?? 0) + 1);
  }
  if (order.length > 255) throw new DeckCodeError("The deck has too many different cards.");

  const bytes: number[] = [DECK_CODE_VERSION];
  writeVarint(bytes, order.length);
  for (const id of order) {
    const count = counts.get(id) ?? 1;
    bytes.push(...idToBytes(id));
    writeVarint(bytes, count);
  }
  return DECK_CODE_PREFIX + bytesToText(Uint8Array.from(bytes));
}

/** Reads a share code back. Throws a DeckCodeError with a reason the player can read. */
export function decodeDeckCode(code: string): DeckCode {
  const text = (code ?? "").trim();
  if (!text) throw new DeckCodeError("The deck code is empty.");
  if (!text.startsWith(DECK_CODE_PREFIX)) {
    throw new DeckCodeError(`A deck code starts with ${DECK_CODE_PREFIX}.`);
  }
  const body = text.slice(DECK_CODE_PREFIX.length);
  if (!body) throw new DeckCodeError("The deck code has no cards.");

  const bytes = textToBytes(body);
  if (bytes.length < 2) throw new DeckCodeError("The deck code is too short.");
  const version = bytes[0];
  if (version !== DECK_CODE_VERSION) {
    throw new DeckCodeError(`This deck code is version ${version}. This game reads version ${DECK_CODE_VERSION}.`);
  }

  let at = 1;
  const readVarint = (): number => {
    let result = 0;
    let shift = 1;
    for (let i = 0; i < 3; i++) {
      if (at >= bytes.length) throw new DeckCodeError("The deck code ends too early.");
      const byte = bytes[at++];
      result += (byte & 127) * shift;
      if ((byte & 128) === 0) return result;
      shift *= 128;
    }
    throw new DeckCodeError("The deck code has a broken count.");
  };

  const unique = readVarint();
  if (unique < 1 || unique > 250) throw new DeckCodeError("The deck code has a broken card count.");

  const entries: DeckCodeEntry[] = [];
  for (let i = 0; i < unique; i++) {
    if (at + 16 > bytes.length) throw new DeckCodeError("The deck code ends before its cards do.");
    const id = bytesToId(bytes, at);
    at += 16;
    const count = readVarint();
    if (count < 1 || count > 250) throw new DeckCodeError("The deck code has a broken copy count.");
    entries.push({ id, count });
  }
  if (at !== bytes.length) throw new DeckCodeError("The deck code has extra data at the end.");
  return { version, entries };
}

/** Turns decoded entries into a flat card list, using a lookup for the card data. */
export function expandDeckCode(
  code: string,
  lookup: (id: string) => CardDef | undefined,
): { cards: CardDef[]; missing: string[] } {
  const { entries } = decodeDeckCode(code);
  const cards: CardDef[] = [];
  const missing: string[] = [];
  for (const entry of entries) {
    const def = lookup(entry.id);
    if (!def) {
      missing.push(entry.id);
      continue;
    }
    for (let i = 0; i < entry.count; i++) cards.push(def);
  }
  return { cards, missing };
}

export { countsByName as deckCopyCounts };
