import type {
  ActivatedAbility,
  CardAnalysis,
  CardDef,
  Effect,
  LoyaltyAbility,
  SpellSpec,
  TargetKind,
} from "./types";
import {
  isArtifact,
  isCreature,
  isEnchantment,
  isInstant,
  isLand,
  isPlaneswalker,
  isSorcery,
  numericStat,
  parseCost,
  producesMana,
} from "./text";

const NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

const KEYWORDS = new Set([
  "flying", "vigilance", "haste", "trample", "reach", "first strike",
  "double strike", "deathtouch", "lifelink", "menace", "defender",
  "indestructible", "flash", "hexproof", "prowess", "devoid",
]);

export const GRANTABLE = [
  "flying", "reach", "trample", "deathtouch", "lifelink", "first strike",
  "double strike", "vigilance", "haste", "menace", "indestructible", "hexproof",
];

function numWord(word: string): number | null {
  const w = word.trim().toLowerCase();
  if (NUM[w] !== undefined) return NUM[w];
  if (/^\d+$/.test(w)) return Number(w);
  return null;
}

function stripParens(text: string): string {
  return text.replace(/\([^)]*\)/g, " ");
}

export function splitSentences(text: string, cardName: string): string[] {
  let t = stripParens(text || "");
  const escaped = cardName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  t = t.replace(new RegExp(`\\b${escaped}\\b`, "gi"), "~");
  return t
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=\.)\s+(?=[A-Z~])/))
    .map((s) => s.trim().replace(/\.$/, "").trim())
    .filter((s) => s.length > 0);
}

function isKeywordLine(line: string): boolean {
  const parts = line
    .split(/,| and /i)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (!parts.length) return false;
  return parts.every(
    (p) => KEYWORDS.has(p) || /^protection from \w+$/.test(p) || /^ward\b/.test(p),
  );
}

function damageTarget(rest: string): TargetKind | null {
  const r = rest.trim().toLowerCase();
  if (r === "any target" || r === "target creature or player") return "any";
  if (r === "target creature") return "creature";
  if (r === "target player" || r === "target opponent") return "player";
  if (r === "target permanent") return "permanent";
  return null;
}

function spec(
  effects: Effect[],
  target?: TargetKind,
  restrict?: SpellSpec["restrict"],
): SpellSpec {
  return { effects, target, restrict, automated: true };
}

/** Parses one sentence of rules text into an automated effect. */
export function parseClause(sentence: string): SpellSpec | null {
  const s = sentence.trim().replace(/\.$/, "").trim();
  if (!s) return null;

  let m: RegExpExecArray | null;

  // "~ deals 3 damage to any target."
  m = /^(?:~|it|this creature) deals? (\d+) damage to (.+)$/i.exec(s);
  if (m) {
    const target = damageTarget(m[2]);
    if (!target) return null;
    return spec([{ kind: "damage", amount: Number(m[1]), target }], target);
  }

  // "~ deals 4 damage to target creature and 2 damage to that creature's controller."
  m = /^(?:~|it) deals? (\d+) damage to target creature and (\d+) damage to that creature'?s controller$/i.exec(s);
  if (m) {
    return spec(
      [
        { kind: "damage", amount: Number(m[1]), target: "creature" },
        { kind: "damage", amount: Number(m[2]), who: "targetController" },
      ],
      "creature",
    );
  }

  // "Draw two cards." / "You draw a card."
  m = /^(?:you )?draw(s)? (a|an|one|two|three|four|five|six|seven|eight|\d+) cards?$/i.exec(s);
  if (m) {
    const n = numWord(m[2]);
    if (n === null) return null;
    return spec([{ kind: "draw", amount: n, who: "self" }]);
  }

  // "You gain 5 life."
  m = /^you gain (\d+) life$/i.exec(s);
  if (m) return spec([{ kind: "gainLife", amount: Number(m[1]), who: "self" }]);

  // "Target player gains 4 life."
  m = /^target player gains (\d+) life$/i.exec(s);
  if (m) return spec([{ kind: "gainLife", amount: Number(m[1]), who: "target" }], "player");

  // "You lose 2 life."
  m = /^you lose (\d+) life$/i.exec(s);
  if (m) return spec([{ kind: "loseLife", amount: Number(m[1]), who: "self" }]);

  // "Target opponent loses 2 life."
  m = /^target opponent loses (\d+) life$/i.exec(s);
  if (m) return spec([{ kind: "loseLife", amount: Number(m[1]), who: "target" }], "player");

  // "Destroy target creature." with optional restrictions.
  m = /^destroy target (nonblack |tapped )?creature$/i.exec(s);
  if (m) {
    const restrict = m[1]
      ? m[1].trim().toLowerCase() === "nonblack"
        ? "nonblack"
        : "tapped"
      : undefined;
    return spec([{ kind: "destroy", target: "creature" }], "creature", restrict);
  }
  if (/^destroy target permanent$/i.test(s)) {
    return spec([{ kind: "destroy", target: "permanent" }], "permanent");
  }

  // "Exile target creature."
  m = /^exile target (creature|permanent)$/i.exec(s);
  if (m) {
    const target: TargetKind = m[1].toLowerCase() === "creature" ? "creature" : "permanent";
    return spec([{ kind: "exile", target }], target);
  }

  // "Target creature gets +3/+3 until end of turn."
  m = /^target creature gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s);
  if (m) {
    return spec(
      [{ kind: "pump", p: Number(m[1]), t: Number(m[2]), who: "target" }],
      "creature",
    );
  }

  // "~ gets +1/+0 until end of turn." on the source of an activated ability.
  m = /^(?:~|it|this creature|this permanent) gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s);
  if (m) {
    return spec([{ kind: "pump", p: Number(m[1]), t: Number(m[2]), who: "source" }]);
  }

  // "Creatures you control get +2/+0 until end of turn."
  m = /^creatures you control get ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s);
  if (m) {
    return spec([{ kind: "pump", p: Number(m[1]), t: Number(m[2]), who: "self" }]);
  }

  // "Target creature gains flying until end of turn."
  m = new RegExp(
    `^target creature gains (${GRANTABLE.join("|")}) until end of turn$`,
    "i",
  ).exec(s);
  if (m) {
    return spec(
      [{ kind: "grant", keyword: m[1].toLowerCase(), who: "target" }],
      "creature",
    );
  }

  // "Creatures you control gain trample until end of turn."
  m = new RegExp(
    `^creatures you control gain (${GRANTABLE.join("|")}) until end of turn$`,
    "i",
  ).exec(s);
  if (m) {
    return spec([{ kind: "grant", keyword: m[1].toLowerCase(), who: "self" }]);
  }

  // "Put a +1/+1 counter on target creature" / "... on each creature you control".
  m = /^put (a|an|one|two|three|four|five|\d+) \+1\/\+1 counters? on (target creature(?: you control)?|each creature you control|~|this creature)$/i.exec(
    s,
  );
  if (m) {
    const n = numWord(m[1]);
    if (n === null) return null;
    if (/^(~|this creature)$/i.test(m[2])) {
      return spec([{ kind: "counters", p: n, t: n, who: "source" }]);
    }
    if (/^each/i.test(m[2])) {
      return spec([{ kind: "counters", p: n, t: n, who: "self" }]);
    }
    return spec([{ kind: "counters", p: n, t: n, who: "target" }], "creature");
  }

  // "Counter target spell." / "Counter target creature spell."
  m = /^counter target (creature )?spell$/i.exec(s);
  if (m) {
    return spec(
      [{ kind: "counter", target: "spell" }],
      "spell",
      m[1] ? "creatureSpell" : undefined,
    );
  }

  // "Tap target creature."
  if (/^tap target creature$/i.test(s) || /^tap target creature an opponent controls$/i.test(s)) {
    return spec([{ kind: "tap", target: "creature" }], "creature");
  }

  // "Return target creature to its owner's hand."
  m = /^return target (nonland )?(creature|permanent) to its owner'?s hand$/i.exec(s);
  if (m) {
    const isCreatureWord = m[2].toLowerCase() === "creature";
    return spec(
      [{ kind: "bounce", target: isCreatureWord ? "creature" : "permanent" }],
      isCreatureWord ? "creature" : "permanent",
      isCreatureWord ? undefined : "nonland",
    );
  }

  // "Create a 1/1 white Soldier creature token."
  m = /^create (a|an|one|two|three|four|five|\d+) (\d+)\/(\d+) (white|blue|black|red|green|colorless)? ?([a-z' -]+?) creature tokens?(?: with ([a-z ,-]+))?$/i.exec(
    s,
  );
  if (m) {
    const n = numWord(m[1]);
    if (n === null) return null;
    const colorWord = (m[4] || "").toLowerCase();
    const colorMap: Record<string, "W" | "U" | "B" | "R" | "G"> = {
      white: "W", blue: "U", black: "B", red: "R", green: "G",
    };
    const colors = colorMap[colorWord] ? [colorMap[colorWord]] : [];
    const types = m[5].trim();
    const keywords = (m[6] ?? "")
      .split(/,| and /i)
      .map((k) => k.trim().toLowerCase())
      .filter((k) => GRANTABLE.includes(k));
    const effects: Effect[] = [];
    for (let i = 0; i < n; i++) {
      effects.push({
        kind: "token",
        token: { power: Number(m[2]), toughness: Number(m[3]), colors, types, keywords },
        who: "self",
      });
    }
    return spec(effects);
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Activated and loyalty abilities                                      */
/* ------------------------------------------------------------------ */

const MANA_PART = /^(?:\{\d+\}|\{[WUBRGC]\})+$/;

/** Reads an ability cost such as "{T}", "{2}" or "{T}, {1}". */
export function parseAbilityCost(cost: string): { mana: string; tap: boolean } | null {
  const parts = cost
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  let mana = "";
  let tap = false;
  for (const part of parts) {
    if (/^\{T\}$/i.test(part)) {
      tap = true;
      continue;
    }
    if (MANA_PART.test(part)) {
      mana += part;
      continue;
    }
    // Any other symbol (X, {Q}, {2/W}, sacrifice costs) is not automated.
    return null;
  }
  if (!tap && !mana) return null;
  return { mana, tap };
}

/**
 * Reads one activated ability line such as "{2}: This creature gets +1/+1
 * until end of turn." Returns null when the cost or the effect is not supported.
 */
/** Parses a whole ability body, including follow-up sentences. */
function parseClauseSequence(text: string): SpellSpec | null {
  const parts = text
    .split(/(?<=\.)\s+/)
    .map((part) => part.trim().replace(/\.$/, ""))
    .filter(Boolean);
  const effects: Effect[] = [];
  let target: TargetKind | undefined;
  let restrict: SpellSpec["restrict"];
  let lastSelf = false;
  for (const part of parts) {
    const grant = /^(?:those creatures|they|each of those creatures) gains? ([a-z ]+) until end of turn$/i.exec(part);
    if (grant && lastSelf) {
      const keyword = grant[1].trim().toLowerCase();
      if (!GRANTABLE.includes(keyword)) return null;
      effects.push({ kind: "grant", keyword, who: "self" });
      continue;
    }
    const parsed = parseClause(part);
    if (!parsed) return null;
    if (parsed.target) {
      if (target && target !== parsed.target) return null;
      target = parsed.target;
    }
    restrict = restrict ?? parsed.restrict;
    effects.push(...parsed.effects);
    lastSelf = parsed.effects.every((e) => e.who === "self");
  }
  if (!effects.length) return null;
  return { effects, target, restrict, automated: true };
}

export function parseActivatedLine(line: string): ActivatedAbility | null {
  const colon = line.indexOf(":");
  if (colon <= 0) return null;
  const cost = parseAbilityCost(line.slice(0, colon).trim());
  if (!cost) return null;
  const rest = line.slice(colon + 1).trim();
  if (!rest) return null;
  const text = line.trim();

  // "{T}: Add {G}." Mana abilities are paid automatically (rule 605).
  if (/^add\b/i.test(rest)) {
    return { ...cost, manaAbility: true, effects: [], text };
  }

  const parsed = parseClauseSequence(rest);
  if (!parsed) return null;
  return {
    ...cost,
    effects: parsed.effects,
    target: parsed.target,
    restrict: parsed.restrict,
    text,
  };
}

/** Reads one loyalty ability line such as "+1: Draw a card." */
export function parseLoyaltyLine(line: string): LoyaltyAbility | null {
  const m = /^([+\u2212\u2013-]?\d+)\s*:\s*(.+)$/.exec(line.trim());
  if (!m) return null;
  const cost = Number(m[1].replace("+", "").replace("\u2212", "-").replace("\u2013", "-"));
  if (!Number.isFinite(cost)) return null;
  const body = m[2].trim();
  const text = line.trim();

  const pumpAll = /^creatures you control get ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(body);
  if (pumpAll) {
    return {
      cost,
      effects: [{ kind: "pump", p: Number(pumpAll[1]), t: Number(pumpAll[2]), who: "self" }],
      text,
    };
  }

  const parsed = parseClauseSequence(body);
  if (!parsed) return null;
  return {
    cost,
    effects: parsed.effects,
    target: parsed.target,
    restrict: parsed.restrict,
    text,
  };
}

/** Reads a static bonus such as "Creatures you control get +1/+1." */
export function parseAnthemLine(line: string): { p: number; t: number } | null {
  const m = /^creatures you control get ([+-]\d+)\/([+-]\d+)$/i.exec(line.trim());
  if (!m) return null;
  return { p: Number(m[1]), t: Number(m[2]) };
}

function notAutomated(
  reason: string,
  produces: CardAnalysis["produces"],
  entersTapped: boolean,
): CardAnalysis {
  return { automated: false, reason, produces, entersTapped, entersWithPlus: 0 };
}

/**
 * Decides whether the rules engine can play a card correctly on its own.
 * Only cards whose whole rules text is understood are marked automated.
 */
export function analyzeCard(def: CardDef): CardAnalysis {
  const produces = producesMana(def);
  const text = def.oracle_text || "";
  const entersTapped = /enters the battlefield tapped/i.test(text) && !/unless/i.test(text);
  const lines = splitSentences(text, def.name);
  let entersWithPlus = 0;

  if (parseCost(def.mana_cost).hasX) {
    return notAutomated("Variable (X) costs are not automated", produces, entersTapped);
  }

  if (isLand(def)) {
    if (!produces.length) return notAutomated("Land with no mana ability", produces, entersTapped);
    for (const line of lines) {
      if (/enters the battlefield tapped$/i.test(line)) continue;
      if (isKeywordLine(line)) continue;
      if (/^(?:\{t\}: )?add /i.test(line)) continue;
      return notAutomated("Land has extra rules text", produces, entersTapped);
    }
    return { automated: true, produces, entersTapped, entersWithPlus: 0 };
  }

  // Planeswalkers: every loyalty ability must be understood (rule 606).
  if (isPlaneswalker(def)) {
    const loyalty = numericStat(def.loyalty);
    if (loyalty === null) {
      return notAutomated("Loyalty is not a fixed number", produces, entersTapped);
    }
    const loyaltyAbilities: LoyaltyAbility[] = [];
    for (const line of lines) {
      // "~ can be your commander" is a note, not a loyalty ability.
      if (/^~ can be your commander$/i.test(line)) continue;
      const ability = parseLoyaltyLine(line);
      // An ability the engine cannot resolve stays off the menu; the player can
      // still play that part by hand. The abilities it does read stay usable.
      if (!ability) continue;
      loyaltyAbilities.push(ability);
    }
    if (!loyaltyAbilities.length) {
      return notAutomated("No loyalty abilities", produces, entersTapped);
    }
    return {
      automated: true,
      produces,
      entersTapped,
      entersWithPlus: 0,
      loyaltyAbilities,
      loyalty,
    };
  }

  if (isCreature(def) && !isArtifact(def) && !isEnchantment(def)) {
    const power = numericStat(def.power);
    const toughness = numericStat(def.toughness);
    if (power === null || toughness === null) {
      return notAutomated("Power or toughness is not a fixed number", produces, entersTapped);
    }
    let etb: SpellSpec | undefined;
    let activated: ActivatedAbility | undefined;
    let anthem: { p: number; t: number } | undefined;
    for (const line of lines) {
      const withCounters =
        /^(?:~|this creature) enters (?:the battlefield )?with (a|an|one|two|three|four|five|\d+) \+1\/\+1 counters? on it$/i.exec(
          line,
        );
      if (withCounters) {
        const n = numWord(withCounters[1]);
        if (n === null) return notAutomated("Counter amount not supported", produces, entersTapped);
        entersWithPlus += n;
        continue;
      }
      const trigger = /^when(?:ever)? (?:~|this creature) enters(?: the battlefield)?,? (.+)$/i.exec(line);
      if (trigger) {
        if (etb) {
          return notAutomated("More than one enters-the-battlefield ability", produces, entersTapped);
        }
        const parsed = parseClause(trigger[1]);
        if (!parsed) {
          return notAutomated("Enters-the-battlefield ability not supported", produces, entersTapped);
        }
        etb = parsed;
        continue;
      }
      const staticBonus = parseAnthemLine(line);
      if (staticBonus) {
        if (anthem) return notAutomated("More than one static ability", produces, entersTapped);
        anthem = staticBonus;
        continue;
      }
      if (line.includes(":")) {
        const ability = parseActivatedLine(line);
        if (!ability) {
          return notAutomated("Activated ability not supported", produces, entersTapped);
        }
        if (ability.manaAbility) continue;
        if (activated) {
          return notAutomated("More than one activated ability", produces, entersTapped);
        }
        activated = ability;
        continue;
      }
      if (isKeywordLine(line)) continue;
      return notAutomated("Creature ability not supported", produces, entersTapped);
    }
    return { automated: true, produces, entersTapped, entersWithPlus, etb, activated, anthem };
  }

  // Artifacts and enchantments: simple permanents the engine can track (rule 301, 303).
  if ((isArtifact(def) || isEnchantment(def)) && !isCreature(def)) {
    let etb: SpellSpec | undefined;
    let activated: ActivatedAbility | undefined;
    let anthem: { p: number; t: number } | undefined;
    for (const line of lines) {
      if (/^enters the battlefield tapped$/i.test(line)) continue;
      if (isKeywordLine(line)) continue;
      const trigger = /^when(?:ever)? (?:~|this (?:artifact|enchantment)) enters(?: the battlefield)?,? (.+)$/i.exec(
        line,
      );
      if (trigger) {
        if (etb) {
          return notAutomated("More than one enters-the-battlefield ability", produces, entersTapped);
        }
        const parsed = parseClause(trigger[1]);
        if (!parsed) {
          return notAutomated("Enters-the-battlefield ability not supported", produces, entersTapped);
        }
        etb = parsed;
        continue;
      }
      const staticBonus = parseAnthemLine(line);
      if (staticBonus) {
        if (anthem) return notAutomated("More than one static ability", produces, entersTapped);
        anthem = staticBonus;
        continue;
      }
      if (line.includes(":")) {
        const ability = parseActivatedLine(line);
        if (!ability) {
          return notAutomated("Activated ability not supported", produces, entersTapped);
        }
        if (ability.manaAbility) continue;
        if (activated) {
          return notAutomated("More than one activated ability", produces, entersTapped);
        }
        activated = ability;
        continue;
      }
      return notAutomated("Artifact or enchantment ability not supported", produces, entersTapped);
    }
    if (!produces.length && !etb && !activated && !anthem) {
      return notAutomated("Artifact or enchantment with no supported text", produces, entersTapped);
    }
    return { automated: true, produces, entersTapped, entersWithPlus: 0, etb, activated, anthem };
  }

  if (isInstant(def) || isSorcery(def)) {
    const effects: Effect[] = [];
    let target: TargetKind | undefined;
    let restrict: SpellSpec["restrict"];
    for (const line of lines) {
      const parsed = parseClause(line);
      if (!parsed) return notAutomated("Spell text not supported", produces, entersTapped);
      if (parsed.target) {
        if (target && target !== parsed.target) {
          return notAutomated("Needs more than one kind of target", produces, entersTapped);
        }
        target = parsed.target;
        restrict = restrict ?? parsed.restrict;
      }
      effects.push(...parsed.effects);
    }
    if (!effects.length) return notAutomated("No supported effect", produces, entersTapped);
    return {
      automated: true,
      produces,
      entersTapped,
      entersWithPlus: 0,
      spell: { effects, target, restrict, automated: true },
    };
  }

  return notAutomated("Card type not automated", produces, entersTapped);
}
