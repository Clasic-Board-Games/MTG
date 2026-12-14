import { describe, expect, it } from "vitest";
import {
  DeckCodeError,
  checkDeck,
  decodeDeckCode,
  encodeDeckCode,
  standardFloor,
} from "../src/decks";
import type { CardDef } from "../src/types";

let seed = 0;

function card(over: Partial<CardDef> = {}): CardDef {
  seed += 1;
  const hex = seed.toString(16).padStart(32, "0");
  return {
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    name: `Card ${seed}`,
    mana_cost: "{1}{R}",
    cmc: 2,
    type_line: "Creature — Test",
    oracle_text: "",
    colors: ["R"],
    color_identity: ["R"],
    power: "2",
    toughness: "2",
    loyalty: null,
    keywords: [],
    layout: "normal",
    set: "tst",
    set_name: "Test Set",
    released: "2025-01-01",
    rarity: "common",
    image: null,
    art: null,
    artist: null,
    ...over,
  };
}

function basic(name = "Mountain"): CardDef {
  return card({
    name,
    type_line: "Basic Land — Mountain",
    colors: [],
    color_identity: ["R"],
    rarity: "common",
  });
}

describe("deck share codes", () => {
  it("round trips a 60-card deck", () => {
    const cards: CardDef[] = [];
    for (let i = 0; i < 20; i++) {
      const def = card({ name: `Spell ${i}` });
      cards.push(def, def, def);
    }
    expect(cards).toHaveLength(60);

    const code = encodeDeckCode(cards);
    expect(code.startsWith("MTG1-")).toBe(true);
    expect(code.length).toBeLessThan(600);

    const back = decodeDeckCode(code);
    expect(back.version).toBe(1);
    expect(back.entries).toHaveLength(20);
    expect(back.entries.reduce((sum, e) => sum + e.count, 0)).toBe(60);
    expect(back.entries[0].id).toBe(cards[0].id);
    expect(back.entries[0].count).toBe(3);
  });

  it("refuses a broken code with a clear reason", () => {
    expect(() => decodeDeckCode("")).toThrow(DeckCodeError);
    expect(() => decodeDeckCode("hello")).toThrow(/starts with MTG1-/);
    expect(() => decodeDeckCode("MTG1-$$$$")).toThrow(DeckCodeError);

    const good = encodeDeckCode([card(), card()]);
    expect(() => decodeDeckCode(good.slice(0, good.length - 4))).toThrow(DeckCodeError);

    const wrongVersion = "MTG1-" + good.slice("MTG1-".length + 1);
    expect(() => decodeDeckCode(wrongVersion)).toThrow(DeckCodeError);
  });
});

describe("format legality", () => {
  it("rejects five copies of one card in casual", () => {
    const def = card({ name: "Lightning Test" });
    const cards = [def, def, def, def, def, ...Array.from({ length: 55 }, () => card())];
    const result = checkDeck(cards, "casual");
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/5 copies/);
  });

  it("passes a plain 60-card casual deck", () => {
    const cards = Array.from({ length: 60 }, () => card());
    const result = checkDeck(cards, "casual");
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("needs commons only in pauper", () => {
    const rares = Array.from({ length: 60 }, () => card({ rarity: "rare" }));
    const result = checkDeck(rares, "pauper");
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/Pauper allows commons only/);
  });

  it("keeps commander at 100 singleton cards inside the colours", () => {
    const commander = card({
      name: "Test Commander",
      type_line: "Legendary Creature — Wizard",
      color_identity: ["R"],
      rarity: "rare",
    });
    const spells = Array.from({ length: 59 }, () => card({ color_identity: ["R"] }));
    const lands = Array.from({ length: 40 }, () => basic());
    const legal = checkDeck([commander, ...spells, ...lands], "commander");
    expect(legal.ok).toBe(true);

    const double = checkDeck([commander, ...spells, spells[0], ...lands], "commander");
    expect(double.ok).toBe(false);
    expect(double.errors.join(" ")).toMatch(/allows one of each card/);

    const offColour = card({ name: "Blue Card", color_identity: ["U"] });
    const wrong = checkDeck([commander, offColour, ...spells.slice(1), ...lands], "commander");
    expect(wrong.ok).toBe(false);
    expect(wrong.errors.join(" ")).toMatch(/outside the commander's colours/);
  });

  it("checks set dates for standard", () => {
    const old = Array.from({ length: 60 }, () => card({ released: "2015-01-01" }));
    const result = checkDeck(old, "standard", new Date("2026-12-14T00:00:00Z"));
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/before Standard starts/);
    expect(standardFloor(new Date("2026-12-14T00:00:00Z"))).toBe("2023-12-14");
  });
});
