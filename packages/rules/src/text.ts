import type { CardDef, Color, PlayerId } from "./types";

export const WUBRG: Color[] = ["W", "U", "B", "R", "G"];

export function other(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

export function typePart(def: CardDef): string {
  return (def.type_line || "").split("—")[0].trim();
}

export const isLand = (def: CardDef) => /\bland\b/i.test(typePart(def));
export const isCreature = (def: CardDef) => /\bcreature\b/i.test(typePart(def));
export const isInstant = (def: CardDef) => /\binstant\b/i.test(typePart(def));
export const isSorcery = (def: CardDef) => /\bsorcery\b/i.test(typePart(def));
export const isArtifact = (def: CardDef) => /\bartifact\b/i.test(typePart(def));
export const isEnchantment = (def: CardDef) => /\benchantment\b/i.test(typePart(def));
export const isPlaneswalker = (def: CardDef) => /\bplaneswalker\b/i.test(typePart(def));
export const isBasicLand = (def: CardDef) => /\bbasic\b/i.test(def.type_line);

export function isPermanentCard(def: CardDef): boolean {
  return isLand(def) || isCreature(def) || isArtifact(def) || isEnchantment(def) || isPlaneswalker(def);
}

export function manaValue(def: CardDef): number {
  return Number.isFinite(def.cmc) ? def.cmc : 0;
}

export function numericStat(v: string | null): number | null {
  if (v === null || v === undefined) return null;
  if (!/^-?\d+$/.test(v.trim())) return null;
  return Number(v);
}

export interface CostInfo {
  generic: number;
  pips: Record<Color, number>;
  hasX: boolean;
  total: number;
}

export function parseCost(cost: string): CostInfo {
  const pips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  let generic = 0;
  let hasX = false;
  for (const m of (cost || "").matchAll(/\{([^}]+)\}/g)) {
    const symbol = m[1].toUpperCase();
    if (/^\d+$/.test(symbol)) {
      generic += Number(symbol);
    } else if (symbol === "X" || symbol === "Y" || symbol === "Z") {
      hasX = true;
    } else if (symbol.includes("/")) {
      const color = symbol.split("/").find((p) => "WUBRG".includes(p)) as Color | undefined;
      if (color) pips[color] += 1;
      else generic += 1;
    } else if (/^[WUBRG]$/.test(symbol)) {
      pips[symbol as Color] += 1;
    } else if (symbol === "C") {
      pips.C += 1;
    } else {
      generic += 1;
    }
  }
  const total = generic + Object.values(pips).reduce((a, b) => a + b, 0);
  return { generic, pips, hasX, total };
}

const BASIC_LAND_COLORS: [string, Color][] = [
  ["Plains", "W"],
  ["Island", "U"],
  ["Swamp", "B"],
  ["Mountain", "R"],
  ["Forest", "G"],
];

/** Which colors of mana a card can produce with its mana abilities. */
export function producesMana(def: CardDef): Color[] {
  const out = new Set<Color>();
  for (const [name, color] of BASIC_LAND_COLORS) {
    if (new RegExp(`\\b${name}\\b`, "i").test(def.type_line)) out.add(color);
  }
  for (const line of (def.oracle_text || "").split("\n")) {
    if (!/\badd\b/i.test(line)) continue;
    if (/any color/i.test(line)) {
      WUBRG.forEach((c) => out.add(c));
      continue;
    }
    for (const m of line.matchAll(/\{([^}]+)\}/g)) {
      const symbol = m[1].toUpperCase();
      if (/^[WUBRG]$/.test(symbol)) out.add(symbol as Color);
      else if (symbol === "C") out.add("C");
    }
  }
  return [...out];
}

export function hasKeyword(def: CardDef, keyword: string): boolean {
  const k = keyword.toLowerCase();
  return (def.keywords || []).some((x) => x.toLowerCase() === k);
}

export const SOURCE_LABEL: Record<string, string> = {};

export function colorLabel(colors: string[]): string {
  if (!colors.length) return "Colorless";
  return colors
    .map((c) => ({ W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" })[c] ?? c)
    .join("/");
}

export function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
