import type { CardDef, GameState, Permanent, PlayerId, SpellSpec, TargetRef } from "./types";
import {
  activateAbility,
  activateLoyalty,
  advanceStep,
  analysis,
  boardPower,
  canActivateAbility,
  canActivateLoyalty,
  canAttack,
  canCast,
  castCard,
  confirmTarget,
  declareAttackers,
  legalTargets,
  opponentsOf,
  passPriority,
  permHasKeyword,
  permanentStats,
  playLand,
} from "./engine";
import { isCreature, isInstant, parseCost } from "./text";

function byPower(list: Permanent[], descending = true): Permanent[] {
  return [...list].sort((a, b) =>
    descending
      ? permanentStats(b).power - permanentStats(a).power
      : permanentStats(a).power - permanentStats(b).power,
  );
}

function enemyCreatures(s: GameState, seat: PlayerId): Permanent[] {
  return opponentsOf(s, seat).flatMap((pid) =>
    s.players[pid].battlefield.filter((p) => isCreature(p.def)),
  );
}

/** The opponent the computer thinks is easiest to attack. */
function weakestOpponent(s: GameState, seat: PlayerId): PlayerId | null {
  const enemies = opponentsOf(s, seat);
  if (!enemies.length) return null;
  return [...enemies].sort(
    (a, b) =>
      s.players[a].life - boardPower(s, a) * 2 - (s.players[b].life - boardPower(s, b) * 2),
  )[0];
}

function strongestOpponent(s: GameState, seat: PlayerId): PlayerId | null {
  const enemies = opponentsOf(s, seat);
  if (!enemies.length) return null;
  return [...enemies].sort(
    (a, b) => s.players[b].life + boardPower(s, b) - (s.players[a].life + boardPower(s, a)),
  )[0];
}

/** Picks a target for an AI spell or triggered ability. */
export function aiChooseTarget(
  s: GameState,
  controller: PlayerId,
  spec: SpellSpec,
): TargetRef | undefined {
  const kind = spec.target;
  if (!kind) return undefined;
  if (kind === "spell") return legalTargets(s, "spell", controller, spec.restrict)[0];
  if (kind === "player" || kind === "opponent") {
    const who = kind === "opponent" ? strongestOpponent(s, controller) : controller;
    return who === null ? undefined : { kind: "player", player: who };
  }

  const own = s.players[controller].battlefield.filter((p) => isCreature(p.def));
  const first = spec.effects[0];

  if (first && first.kind === "pump") {
    const target = own.find((p) => p.attacking) ?? byPower(own)[0];
    if (target) return { kind: "permanent", uid: target.uid };
  }

  const best = byPower(enemyCreatures(s, controller))[0];
  if (best) return { kind: "permanent", uid: best.uid };
  const victim = weakestOpponent(s, controller);
  if (victim !== null && (spec.target === "any" || spec.target === "player")) {
    return { kind: "player", player: victim };
  }
  return legalTargets(s, kind, controller, spec.restrict)[0];
}

function spellScore(s: GameState, def: CardDef, seat: PlayerId): number {
  const a = analysis(def);
  const first = a.spell?.effects[0];
  let score = 6 - def.cmc;
  if (isCreature(def)) {
    const power = Number(def.power ?? 0);
    const toughness = Number(def.toughness ?? 0);
    return score + 2 + (power + toughness) * 0.35;
  }
  if (!a.spell || !first) return -100;

  switch (first.kind) {
    case "damage":
    case "destroy":
    case "exile":
      score += enemyCreatures(s, seat).length > 0 ? 4 : -8;
      break;
    case "pump":
      score -= 6;
      break;
    case "counter":
      score -= 8;
      break;
    case "draw":
      score += 0.5;
      break;
    case "token":
      score += 1.5;
      break;
    default:
      break;
  }
  return score;
}

function pickLand(s: GameState, seat: PlayerId): CardDef | undefined {
  const hand = s.players[seat].hand;
  const lands = hand.filter((c) => {
    const a = analysis(c);
    return a.automated && a.produces.length > 0 && c.type_line.toLowerCase().includes("land");
  });
  if (!lands.length) return undefined;
  const wanted = s.players[seat].battlefield
    .flatMap((p) => analysis(p.def).produces)
    .reduce<Record<string, number>>((acc, c) => {
      acc[c] = (acc[c] ?? 0) + 1;
      return acc;
    }, {});
  return lands.sort((a, b) => {
    const score = (c: CardDef) =>
      analysis(c).produces.reduce((sum, color) => sum + (wanted[color] ?? 0), 0);
    return score(b) - score(a);
  })[0];
}

function bestSpell(s: GameState, seat: PlayerId): { def: CardDef; target?: TargetRef } | null {
  const hand = s.players[seat].hand;
  const options: Array<{ def: CardDef; score: number; target?: TargetRef }> = [];
  for (const def of hand) {
    if (!canCast(s, seat, def).ok) continue;
    const a = analysis(def);
    if (!a.spell && !isCreature(def)) continue;
    const score = spellScore(s, def, seat);
    if (score < 0) continue;
    if (a.spell?.target) {
      const target = aiChooseTarget(s, seat, a.spell);
      if (!target) continue;
      options.push({ def, score, target });
    } else {
      options.push({ def, score });
    }
  }
  if (!options.length) return null;
  options.sort((a, b) => b.score - a.score);
  return { def: options[0].def, target: options[0].target };
}

/** Uses one loyalty ability when it helps (rule 606). */
function tryLoyaltyAbility(s: GameState, seat: PlayerId): boolean {
  for (const perm of s.players[seat].battlefield) {
    const abilities = analysis(perm.def).loyaltyAbilities ?? [];
    for (let i = 0; i < abilities.length; i++) {
      const ability = abilities[i];
      if (!canActivateLoyalty(s, seat, perm.uid, i).ok) continue;
      const spec: SpellSpec = {
        effects: ability.effects,
        target: ability.target,
        restrict: ability.restrict,
        automated: true,
      };
      if (ability.target) {
        const target = aiChooseTarget(s, seat, spec);
        if (!target) continue;
        activateLoyalty(s, seat, perm.uid, i, target);
        return true;
      }
      activateLoyalty(s, seat, perm.uid, i);
      return true;
    }
  }
  return false;
}

/** Uses one activated ability when it helps (rule 602). */
function tryActivatedAbility(s: GameState, seat: PlayerId): boolean {
  for (const perm of s.players[seat].battlefield) {
    const ability = analysis(perm.def).activated;
    if (!ability) continue;
    // Only bounded abilities: a free untapped repeat would loop forever.
    if (!ability.tap && parseCost(ability.mana).total === 0) continue;
    if (!canActivateAbility(s, seat, perm.uid).ok) continue;
    const first = ability.effects[0];
    if (!first) continue;
    if (first.kind === "pump" && first.who === "source") {
      if (s.step === "main1" && !perm.summoningSick) {
        activateAbility(s, seat, perm.uid);
        return true;
      }
      continue;
    }
    if (ability.target) {
      const spec: SpellSpec = {
        effects: ability.effects,
        target: ability.target,
        restrict: ability.restrict,
        automated: true,
      };
      const target = aiChooseTarget(s, seat, spec);
      if (!target) continue;
      activateAbility(s, seat, perm.uid, target);
      return true;
    }
    activateAbility(s, seat, perm.uid);
    return true;
  }
  return false;
}

/** The best thing to attack: a planeswalker when one is in reach, else a player. */
function attackTargetFor(
  s: GameState,
  seat: PlayerId,
): { player: PlayerId; walker?: string } | null {
  const enemies = opponentsOf(s, seat);
  if (!enemies.length) return null;
  let best: { player: PlayerId; walker: string; loyalty: number } | null = null;
  for (const pid of enemies) {
    for (const perm of s.players[pid].battlefield) {
      if (!analysis(perm.def).loyaltyAbilities?.length) continue;
      const loyalty = perm.loyalty ?? 0;
      if (!best || loyalty < best.loyalty) best = { player: pid, walker: perm.uid, loyalty };
    }
  }
  const weak = weakestOpponent(s, seat);
  if (weak === null) return null;
  if (best && boardPower(s, seat) >= best.loyalty) {
    return { player: best.player, walker: best.walker };
  }
  return { player: weak };
}

function worthAttacking(s: GameState, perm: Permanent, defender: PlayerId): boolean {
  const blockers = s.players[defender].battlefield.filter(
    (p) => isCreature(p.def) && !p.tapped,
  );
  if (!blockers.length) return true;
  const stats = permanentStats(perm);
  if (permHasKeyword(perm, "deathtouch")) return true;
  if (
    permHasKeyword(perm, "flying") &&
    !blockers.some((b) => permHasKeyword(b, "flying") || permHasKeyword(b, "reach"))
  ) {
    return true;
  }
  const bestToughness = Math.max(...blockers.map((b) => permanentStats(b).toughness));
  const bestPower = Math.max(...blockers.map((b) => permanentStats(b).power));
  return stats.power >= bestToughness || stats.toughness > bestPower;
}

/** How well a computer plays. Apprentice misses chances, Adept is the standard bot, Archmage never wastes a counter. */
export type BotLevel = "apprentice" | "adept" | "archmage";
export const BOT_LEVELS: Array<{ key: BotLevel; label: string; blurb: string }> = [
  { key: "apprentice", label: "Apprentice", blurb: "Learning: skips some plays and attacks" },
  { key: "adept", label: "Adept", blurb: "Plays every turn it can" },
  { key: "archmage", label: "Archmage", blurb: "Counters every threat it can" },
];
export function isBotLevel(value: unknown): value is BotLevel {
  return value === "apprentice" || value === "adept" || value === "archmage";
}

/**
 * Runs one AI action for one seat. Returns true when the game state changed.
 * `rand` is only for tests; the game uses Math.random.
 */
export function aiNextAction(s: GameState, seat: PlayerId, level: BotLevel = "adept", rand: () => number = Math.random): boolean {
  if (s.winner !== null) return false;
  const me = s.players[seat];
  if (!me || me.eliminated) return false;

  if (s.pending) {
    if (s.pending.controller !== seat) return false;
    const target = aiChooseTarget(s, seat, s.pending.spec);
    if (!target) {
      s.pending = null;
      return true;
    }
    confirmTarget(s, target);
    return true;
  }

  if (s.priority !== seat) return false;

  // Respond to another player's spell.
  if (s.stack.length > 0) {
    const top = s.stack[s.stack.length - 1];
    if (top.controller !== seat) {
      const counter = s.players[seat].hand.find((def) => {
        const a = analysis(def);
        return (
          a.automated &&
          a.spell?.effects.some((e) => e.kind === "counter") &&
          canCast(s, seat, def).ok
        );
      });
      const threatening =
        top.controller !== seat &&
        (isCreature(top.card) || top.controller === strongestOpponent(s, seat));
      const counterChance = level === "archmage" ? 1 : level === "adept" ? 0.75 : 0;
      if (counter && threatening && rand() < counterChance) {
        castCard(s, seat, counter.id, { kind: "spell", stackId: top.id });
        return true;
      }
    }
    passPriority(s);
    return true;
  }

  if (s.active !== seat) return false;

  if (s.step === "attackers") {
    const target = attackTargetFor(s, seat);
    // An apprentice sometimes holds back a turn it could have attacked.
    if (target && !(level === "apprentice" && rand() < 0.35)) {
      const attackers = s.players[seat].battlefield
        .filter((perm) => canAttack(perm, seat, s) && worthAttacking(s, perm, target.player))
        .map((perm) => perm.uid);
      declareAttackers(s, attackers, target.player, target.walker);
      return true;
    }
  }

  if (s.step === "blockers") return false;

  if (s.step === "main1" || s.step === "main2") {
    if (!s.players[seat].landPlayed) {
      const land = pickLand(s, seat);
      if (land && playLand(s, seat, land.id).ok) return true;
    }
    // An apprentice sometimes ends its main phase with plays left in hand.
    if (level === "apprentice" && rand() < 0.3) {
      advanceStep(s);
      return true;
    }
    if (tryLoyaltyAbility(s, seat)) return true;
    if (tryActivatedAbility(s, seat)) return true;

    const choice = bestSpell(s, seat);
    if (choice) {
      const result = castCard(s, seat, choice.def.id, choice.target);
      if (result.ok) return true;
    }
  }

  advanceStep(s);
  return true;
}

/** The seat that must act now, if it is controlled by the computer. */
export function aiToAct(s: GameState): PlayerId | null {
  if (s.winner !== null) return null;
  if (s.pending) {
    const c = s.pending.controller;
    return s.players[c]?.kind === "ai" ? c : null;
  }
  const p = s.priority;
  if (p === undefined) return null;
  return s.players[p]?.kind === "ai" ? p : null;
}

/** The seat that must declare blockers, if it is controlled by the computer. */
export function aiBlockingSeat(s: GameState): PlayerId | null {
  if (s.winner !== null || s.pending || s.step !== "blockers") return null;
  if (s.defender === null) return null;
  return s.players[s.defender]?.kind === "ai" ? s.defender : null;
}

/** True when the computer has an instant it could cast right now. */
export function aiHasInstant(s: GameState, seat: PlayerId): boolean {
  return s.players[seat].hand.some((def) => isInstant(def) && canCast(s, seat, def).ok);
}

export { isCreature as aiIsCreature };
