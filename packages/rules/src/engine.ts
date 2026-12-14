import type {
  CardAnalysis,
  CardDef,
  Effect,
  GameState,
  LogEntry,
  PendingTarget,
  Permanent,
  PlayerId,
  PlayerKind,
  PlayerState,
  SpellSpec,
  StackItem,
  Step,
  TargetKind,
  TargetRef,
} from "./types";
import { analyzeCard } from "./parse";
import {
  isCreature,
  isInstant,
  isLand,
  isPermanentCard,
  isPlaneswalker,
  numericStat,
  parseCost,
  producesMana,
  shuffle,
} from "./text";

/* ------------------------------------------------------------------ */
/* Card analysis cache                                                 */
/* ------------------------------------------------------------------ */

const analysisCache = new Map<string, CardAnalysis>();

export function analysis(def: CardDef): CardAnalysis {
  let a = analysisCache.get(def.id);
  if (!a) {
    a = analyzeCard(def);
    analysisCache.set(def.id, a);
  }
  return a;
}

/* ------------------------------------------------------------------ */
/* Basic helpers                                                       */
/* ------------------------------------------------------------------ */

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export function cloneGame(s: GameState): GameState {
  return structuredClone(s);
}

/** "You" is second person, every other player name is third person. */
function v(name: string, base: string): string {
  if (/^you$/i.test(name)) return base;
  if (base === "go") return "goes";
  return `${base}s`;
}

export function log(s: GameState, text: string, kind: LogEntry["kind"] = "action"): void {
  s.log.push({ id: s.logId++, text, kind });
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

export function findPermanent(s: GameState, uid: string): Permanent | undefined {
  for (const p of s.players) {
    const found = p.battlefield.find((x) => x.uid === uid);
    if (found) return found;
  }
  return undefined;
}

export function findPermanentOwner(s: GameState, uid: string): PlayerId | null {
  for (let i = 0; i < s.players.length; i++) {
    if (s.players[i].battlefield.some((x) => x.uid === uid)) return i;
  }
  return null;
}

export function permanentStats(perm: Permanent): { power: number; toughness: number } {
  const baseP = numericStat(perm.def.power) ?? 0;
  const baseT = numericStat(perm.def.toughness) ?? 0;
  const counters = perm.plus - (perm.minus ?? 0);
  return {
    power: Math.max(0, baseP + counters + perm.boostP + (perm.staticP ?? 0)),
    toughness: Math.max(0, baseT + counters + perm.boostT + (perm.staticT ?? 0)),
  };
}

export function permKeywords(perm: Permanent): string[] {
  const base = (perm.def.keywords || []).map((k) => k.toLowerCase());
  return [...new Set([...base, ...perm.granted])];
}

export function permHasKeyword(perm: Permanent, keyword: string): boolean {
  return permKeywords(perm).includes(keyword.toLowerCase());
}

/**
 * Rebuilds the static bonuses from "creatures you control get +X/+Y" cards.
 * Call it after anything enters or leaves the battlefield.
 */
export function recomputeAnthems(s: GameState): void {
  for (const p of s.players) {
    for (const perm of p.battlefield) {
      perm.staticP = 0;
      perm.staticT = 0;
    }
  }
  for (const p of s.players) {
    for (const source of p.battlefield) {
      const bonus = analysis(source.def).anthem;
      if (!bonus) continue;
      for (const target of p.battlefield) {
        if (!isCreature(target.def)) continue;
        target.staticP += bonus.p;
        target.staticT += bonus.t;
      }
    }
  }
}

export function livePlayers(s: GameState): PlayerId[] {
  return s.players.map((_, i) => i).filter((i) => !s.players[i].eliminated);
}

export function nextLive(s: GameState, from: PlayerId): PlayerId {
  const n = s.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    if (!s.players[idx].eliminated) return idx;
  }
  return from;
}

export function opponentsOf(s: GameState, pid: PlayerId): PlayerId[] {
  return livePlayers(s).filter((p) => p !== pid);
}

export function boardPower(s: GameState, pid: PlayerId): number {
  return s.players[pid].battlefield
    .filter((p) => isCreature(p.def))
    .reduce((sum, p) => sum + permanentStats(p).power, 0);
}

const ORDER: Step[] = [
  "untap",
  "upkeep",
  "draw",
  "main1",
  "beginCombat",
  "attackers",
  "blockers",
  "endCombat",
  "main2",
  "endStep",
  "cleanup",
];

const INTERACTIVE: Step[] = ["main1", "attackers", "blockers", "main2"];

export function isInteractiveStep(step: Step): boolean {
  return INTERACTIVE.includes(step);
}

export function isMainPhase(step: Step): boolean {
  return step === "main1" || step === "main2";
}

export const STEP_LABEL: Record<Step, string> = {
  untap: "Untap step",
  upkeep: "Upkeep step",
  draw: "Draw step",
  main1: "First main phase",
  beginCombat: "Beginning of combat",
  attackers: "Declare attackers",
  blockers: "Declare blockers",
  endCombat: "End of combat",
  main2: "Second main phase",
  endStep: "End step",
  cleanup: "Cleanup step",
};

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

let cardSerial = 1;

function withUids(cards: CardDef[]): CardDef[] {
  return cards.map((card) => ({ ...card, uid: `c${cardSerial++}` }));
}

function makePlayer(input: DeckInput): PlayerState {
  return {
    name: input.name,
    deckName: input.deckName,
    kind: input.kind,
    life: 20,
    poison: 0,
    library: shuffle(withUids(input.cards)),
    hand: [],
    graveyard: [],
    exile: [],
    battlefield: [],
    landPlayed: false,
    eliminated: false,
    mulligans: 0,
  };
}

export interface DeckInput {
  name: string;
  deckName: string;
  cards: CardDef[];
  kind: PlayerKind;
}

export function createGame(inputs: DeckInput[]): GameState {
  const players = inputs.slice(0, MAX_PLAYERS).map(makePlayer);
  const first = Math.floor(Math.random() * players.length);
  const s: GameState = {
    players,
    active: first,
    priority: first,
    step: "untap",
    turn: 1,
    stack: [],
    passes: 0,
    log: [],
    logId: 1,
    winner: null,
    pending: null,
    uidSeed: 1,
    defender: null,
    mulliganOpen: players.map((p, i) => (p.kind === "human" ? i : -1)).filter((i) => i >= 0),
    discard: null,
  };
  log(
    s,
    `${players.length} players: ${players.map((p) => `${p.name} (${p.deckName})`).join(", ")}.`,
    "system",
  );
  log(s, `${s.players[first].name} ${v(s.players[first].name, "win")} the roll and ${v(s.players[first].name, "go")} first.`, "system");
  for (let i = 0; i < players.length; i++) drawCards(s, i, 7, true);
  // People choose to keep or mulligan before the first turn starts.
  if (s.mulliganOpen.length === 0) advanceStep(s);
  return s;
}

/* ------------------------------------------------------------------ */
/* Drawing, losing and winning                                         */
/* ------------------------------------------------------------------ */

export function drawCards(s: GameState, pid: PlayerId, n: number, silent = false): void {
  const p = s.players[pid];
  if (!p || p.eliminated) return;
  for (let i = 0; i < n; i++) {
    if (p.library.length === 0) {
      log(s, `${p.name} cannot draw and is out of the game.`, "system");
      eliminate(s, pid);
      return;
    }
    p.hand.push(p.library.pop()!);
    if (!silent) log(s, `${p.name} ${v(p.name, "draw")} a card.`);
  }
}

function eliminate(s: GameState, pid: PlayerId): void {
  const p = s.players[pid];
  if (p.eliminated) return;
  p.eliminated = true;
  p.battlefield = [];
  p.hand = [];
  p.library = [];
  s.stack = s.stack.filter((item) => item.controller !== pid);
  s.players.forEach((other) => {
    for (const perm of other.battlefield) {
      perm.blockedBy = perm.blockedBy.filter((uid) => !p.battlefield.some((x) => x.uid === uid));
    }
  });
  if (s.priority === pid) s.priority = nextLive(s, pid);
  if (s.defender === pid) s.defender = null;
  if (s.pending && s.pending.controller === pid) s.pending = null;
  log(s, `${p.name} is out of the game.`, "system");
  checkWinner(s);
}

function checkWinner(s: GameState): void {
  if (s.winner !== null) return;
  const live = livePlayers(s);
  if (live.length === 1) {
    s.winner = live[0];
    log(s, `${s.players[live[0]].name} ${v(s.players[live[0]].name, "win")} the game!`, "system");
  } else if (live.length === 0) {
    s.winner = "draw";
    log(s, "The game is a draw.", "system");
  }
}

function checkLife(s: GameState): void {
  if (s.winner !== null) return;
  s.players.forEach((p, i) => {
    if (!p.eliminated && p.life <= 0) {
      log(s, `${p.name} has 0 or less life.`, "system");
      eliminate(s, i);
    }
  });
  checkWinner(s);
}

/* ------------------------------------------------------------------ */
/* Turn structure                                                      */
/* ------------------------------------------------------------------ */

export function advanceStep(s: GameState): void {
  if (s.winner !== null || s.pending || s.stack.length > 0) return;
  if (s.mulliganOpen.length > 0 || s.discard) return;
  for (let guard = 0; guard < 80; guard++) {
    if (s.winner !== null) return;

    if (s.players[s.active].eliminated) {
      s.active = nextLive(s, s.active);
      s.priority = s.active;
      s.turn += 1;
      s.step = "untap";
      s.defender = null;
      runStep(s);
      if (isInteractiveStep(s.step)) return;
      continue;
    }

    const idx = ORDER.indexOf(s.step);
    if (idx === ORDER.length - 1) {
      endTurnCleanup(s);
      if (s.discard) return;
      s.active = nextLive(s, s.active);
      s.turn += 1;
      s.step = "untap";
      s.priority = s.active;
      runStep(s);
      if (isInteractiveStep(s.step)) return;
      continue;
    }
    s.step = ORDER[idx + 1];
    s.priority = s.active;
    s.defender = null;
    runStep(s);
    if (isInteractiveStep(s.step)) return;
  }
}

function endTurnCleanup(s: GameState): void {
  for (const p of s.players) {
    p.landPlayed = false;
    for (const perm of p.battlefield) {
      perm.damage = 0;
      perm.boostP = 0;
      perm.boostT = 0;
      perm.attacking = false;
      perm.blockedBy = [];
      perm.blocking = null;
      perm.granted = [];
      perm.loyaltyUsed = false;
    }
  }
  s.damageOrder = undefined;
  s.attackTarget = null;
  recomputeAnthems(s);
  log(s, "Cleanup step. End of turn effects end.", "phase");

  // Rule 514.1: every player discards down to seven cards.
  s.discard = null;
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    if (p.eliminated) continue;
    const extra = p.hand.length - 7;
    if (extra <= 0) continue;
    if (p.kind === "human") {
      s.discard = { player: i, count: extra };
      return;
    }
    autoDiscard(s, i, extra);
  }
}

/** The computer discards its least useful cards first. */
function autoDiscard(s: GameState, pid: PlayerId, count: number): void {
  const p = s.players[pid];
  const ranked = [...p.hand].sort((a, b) => {
    const score = (c: CardDef) => (isLand(c) ? -1 : c.cmc);
    return score(b) - score(a);
  });
  const ids = new Set(ranked.slice(0, count).map((c) => c.id));
  const kept = p.hand.filter((c) => !ids.has(c.id));
  const thrown = p.hand.filter((c) => ids.has(c.id));
  p.hand = kept;
  p.graveyard.push(...thrown);
  if (thrown.length) {
    log(s, `${p.name} ${v(p.name, "discard")} ${thrown.map((c) => c.name).join(", ")}.`, "action");
  }
}

/** A player throws away cards to get back to seven (rule 514.1). */
export function discardDown(s: GameState, pid: PlayerId, cardIds: string[]): ActionResult {
  const p = s.players[pid];
  if (!p) return { ok: false, error: "No such player" };
  const ids = new Set(cardIds);
  const thrown = p.hand.filter((c) => c.uid && ids.has(c.uid));
  if (!thrown.length) return { ok: false, error: "Pick a card to discard" };
  p.hand = p.hand.filter((c) => !(c.uid && ids.has(c.uid)));
  p.graveyard.push(...thrown);
  log(s, `${p.name} ${v(p.name, "discard")} ${thrown.map((c) => c.name).join(", ")}.`, "action");
  if (s.discard && s.discard.player === pid) {
    const left = p.hand.length - 7;
    if (left <= 0) {
      s.discard = null;
      advanceStep(s);
    } else {
      s.discard = { player: pid, count: left };
    }
  }
  return { ok: true };
}

/** Rule 103.5 (London mulligan): shuffle back, draw seven, then bottom N cards. */
export function takeMulligan(s: GameState, pid: PlayerId): ActionResult {
  const p = s.players[pid];
  if (!p) return { ok: false, error: "No such player" };
  if (!s.mulliganOpen.includes(pid)) return { ok: false, error: "You already kept your hand" };
  p.mulligans += 1;
  p.library.push(...p.hand);
  p.hand = [];
  p.library = shuffle(p.library);
  drawCards(s, pid, 7, true);
  // Rule 103.5c: in a game with more than two players the first mulligan is free.
  const free = s.players.length > 2 ? 1 : 0;
  const putBack = Math.max(0, p.mulligans - free);
  if (putBack > 0) {
    const ranked = [...p.hand].sort((a, b) => {
      const score = (c: CardDef) => (isLand(c) ? -1 : c.cmc);
      return score(b) - score(a);
    });
    const ids = new Set(ranked.slice(0, putBack).map((c) => c.id));
    const bottom = p.hand.filter((c) => ids.has(c.id));
    p.hand = p.hand.filter((c) => !ids.has(c.id));
    p.library.unshift(...bottom);
    log(
      s,
      `${p.name} ${v(p.name, "mulligan")} to ${p.hand.length} cards and puts ${bottom
        .map((c) => c.name)
        .join(", ")} on the bottom.`,
      "system",
    );
  } else {
    log(s, `${p.name} ${v(p.name, "take")} a mulligan.`, "system");
  }
  return { ok: true };
}

/** A player keeps the hand they have and the game can start. */
export function keepHand(s: GameState, pid: PlayerId): ActionResult {
  if (!s.mulliganOpen.includes(pid)) return { ok: false, error: "Nothing to keep" };
  s.mulliganOpen = s.mulliganOpen.filter((x) => x !== pid);
  log(s, `${s.players[pid].name} ${v(s.players[pid].name, "keep")} the hand.`, "system");
  if (s.mulliganOpen.length === 0) advanceStep(s);
  return { ok: true };
}

/** Rule 706.1: rolling one die gives a number from 1 to its size. */
export function rollDie(s: GameState, pid: PlayerId, sides: number): number {
  const result = Math.floor(Math.random() * sides) + 1;
  log(s, `${s.players[pid].name} ${v(s.players[pid].name, "roll")} a d${sides} and ${v(s.players[pid].name, "get")} ${result}.`, "system");
  return result;
}

/** Rule 705.1: a coin flip is equally likely to be heads or tails. */
export function flipCoin(s: GameState, pid: PlayerId): "heads" | "tails" {
  const result = Math.random() < 0.5 ? "heads" : "tails";
  log(s, `${s.players[pid].name} ${v(s.players[pid].name, "flip")} a coin: ${result}.`, "system");
  return result;
}

function runStep(s: GameState): void {
  switch (s.step) {
    case "untap": {
      const p = s.players[s.active];
      for (const perm of p.battlefield) {
        perm.tapped = false;
        perm.summoningSick = false;
        perm.attacking = false;
        perm.blockedBy = [];
        perm.blocking = null;
      }
      log(s, `Turn ${s.turn}: ${p.name} ${v(p.name, "untap")}.`, "phase");
      break;
    }
    case "draw":
      // Rule 103.8c: only in a two-player game does the first player skip the first draw.
      if (s.turn === 1 && s.players.length === 2) {
        log(s, `${s.players[s.active].name} ${v(s.players[s.active].name, "skip")} the first draw step.`, "phase");
      } else {
        log(s, `${s.players[s.active].name} ${v(s.players[s.active].name, "draw")} for the turn.`, "phase");
        drawCards(s, s.active, 1);
      }
      break;
    default:
      break;
  }
}

/** Jump from the first main phase straight to the second main phase. */
export function skipCombat(s: GameState): void {
  if (s.winner !== null || s.pending || s.stack.length > 0) return;
  if (s.step !== "main1") return;
  s.step = "endCombat";
  advanceStep(s);
}

export function endTurn(s: GameState): void {
  if (s.winner !== null || s.pending || s.stack.length > 0) return;
  s.step = "endStep";
  advanceStep(s);
}

/** True when the active player is out and the game must move to the next seat. */
export function needsTurnSkip(s: GameState): boolean {
  return s.winner === null && !!s.players[s.active]?.eliminated;
}

/* ------------------------------------------------------------------ */
/* Mana                                                                */
/* ------------------------------------------------------------------ */

function manaSources(s: GameState, pid: PlayerId): Permanent[] {
  return s.players[pid].battlefield.filter((perm) => {
    if (perm.tapped) return false;
    if (producesMana(perm.def).length === 0) return false;
    if (isCreature(perm.def) && perm.summoningSick) return false;
    return true;
  });
}

export function paymentPlan(s: GameState, pid: PlayerId, def: CardDef): string[] | null {
  return paymentPlanForMana(s, pid, def.mana_cost);
}

/** Same as paymentPlan, for an ability cost such as "{2}{R}". */
export function paymentPlanForMana(
  s: GameState,
  pid: PlayerId,
  manaCost: string,
  excludeUid?: string,
): string[] | null {
  const cost = parseCost(manaCost);
  if (cost.hasX) return null;
  const sources = manaSources(s, pid)
    .filter((perm) => perm.uid !== excludeUid)
    .map((perm) => ({
      uid: perm.uid,
      colors: producesMana(perm.def),
    }));
  const used = new Set<string>();
  const chosen: string[] = [];
  const need = { ...cost.pips };

  const colorOrder: Array<keyof typeof need> = ["C", "W", "U", "B", "R", "G"];
  colorOrder.sort((a, b) => {
    const countA = sources.filter((x) => x.colors.includes(a as never)).length;
    const countB = sources.filter((x) => x.colors.includes(b as never)).length;
    return countA - countB;
  });

  for (const color of colorOrder) {
    while (need[color] > 0) {
      const candidates = sources
        .filter((x) => !used.has(x.uid) && x.colors.includes(color as never))
        .sort((x, y) => x.colors.length - y.colors.length);
      if (!candidates.length) return null;
      used.add(candidates[0].uid);
      chosen.push(candidates[0].uid);
      need[color] -= 1;
    }
  }

  const rest = sources.filter((x) => !used.has(x.uid));
  if (rest.length < cost.generic) return null;
  for (let i = 0; i < cost.generic; i++) chosen.push(rest[i].uid);
  return chosen;
}

/* ------------------------------------------------------------------ */
/* Playing lands and casting spells                                    */
/* ------------------------------------------------------------------ */

export interface ActionResult {
  ok: boolean;
  error?: string;
  needsTarget?: boolean;
}

export function canPlayLand(s: GameState, pid: PlayerId, def: CardDef): ActionResult {
  if (s.winner !== null) return { ok: false, error: "The game is over" };
  if (s.players[pid].eliminated) return { ok: false, error: "You are out of the game" };
  if (!isLand(def)) return { ok: false, error: "That is not a land" };
  if (s.active !== pid || !isMainPhase(s.step)) {
    return { ok: false, error: "You can only play a land in your main phase" };
  }
  if (s.stack.length > 0) return { ok: false, error: "Wait for the stack to empty" };
  if (s.players[pid].landPlayed) return { ok: false, error: "You already played a land this turn" };
  if (!analysis(def).automated) {
    return { ok: false, error: `Not automated: ${analysis(def).reason}` };
  }
  return { ok: true };
}

export function playLand(s: GameState, pid: PlayerId, cardId: string): ActionResult {
  const p = s.players[pid];
  const idx = p.hand.findIndex((c) => c.id === cardId);
  if (idx < 0) return { ok: false, error: "Card is not in hand" };
  const def = p.hand[idx];
  const check = canPlayLand(s, pid, def);
  if (!check.ok) return check;
  p.hand.splice(idx, 1);
  p.landPlayed = true;
  enterBattlefield(s, pid, def);
  return { ok: true };
}

export function canCast(s: GameState, pid: PlayerId, def: CardDef, ignoreMana = false): ActionResult {
  if (s.winner !== null) return { ok: false, error: "The game is over" };
  if (s.players[pid].eliminated) return { ok: false, error: "You are out of the game" };
  const a = analysis(def);
  if (!a.automated) return { ok: false, error: `Not automated: ${a.reason ?? "unsupported"}` };
  if (!a.spell && !isPermanentCard(def)) {
    return { ok: false, error: "That card type is not supported" };
  }
  const instant = isInstant(def);
  if (instant) {
    if (s.priority !== pid) return { ok: false, error: "You do not have priority" };
    if (!isInteractiveStep(s.step) && !isMainPhase(s.step)) {
      return { ok: false, error: "You cannot cast a spell in this step" };
    }
  } else {
    if (s.active !== pid) return { ok: false, error: "It is not your turn" };
    if (!isMainPhase(s.step)) return { ok: false, error: "You can only cast this in your main phase" };
    if (s.priority !== pid) return { ok: false, error: "You do not have priority" };
    if (s.stack.length > 0) return { ok: false, error: "Wait for the stack to empty" };
  }
  if (!ignoreMana && !paymentPlan(s, pid, def)) {
    return { ok: false, error: "Not enough mana" };
  }
  return { ok: true };
}

export function castCard(
  s: GameState,
  pid: PlayerId,
  cardId: string,
  target?: TargetRef,
): ActionResult {
  const p = s.players[pid];
  const idx = p.hand.findIndex((c) => c.id === cardId);
  if (idx < 0) return { ok: false, error: "Card is not in hand" };
  const def = p.hand[idx];
  const check = canCast(s, pid, def);
  if (!check.ok) return check;
  const spec: SpellSpec = analysis(def).spell ?? { effects: [], automated: true };

  if (spec.target && !target) {
    s.pending = {
      kind: "cast",
      controller: pid,
      cardId,
      def,
      spec,
      prompt: `Choose a target for ${def.name}`,
    };
    return { ok: true, needsTarget: true };
  }

  const plan = paymentPlan(s, pid, def);
  if (!plan) return { ok: false, error: "Not enough mana" };
  for (const uid of plan) {
    const perm = findPermanent(s, uid);
    if (perm) perm.tapped = true;
  }
  p.hand.splice(idx, 1);
  const item: StackItem = {
    id: `st${s.uidSeed++}`,
    controller: pid,
    card: def,
    spec,
    targets: target ? [target] : [],
  };
  s.stack.push(item);
  s.priority = nextLive(s, pid);
  s.passes = 0;
  log(s, `${p.name} ${v(p.name, "cast")} ${def.name}.`, "action");
  return { ok: true };
}

export function confirmTarget(s: GameState, ref: TargetRef): ActionResult {
  const pending = s.pending;
  if (!pending) return { ok: false, error: "Nothing to target" };
  s.pending = null;
  if (pending.kind === "cast" && pending.cardId) {
    return castCard(s, pending.controller, pending.cardId, ref);
  }
  if (pending.kind === "etb") {
    log(s, `${pending.def.name} triggers.`, "action");
    applyEffects(s, pending.controller, pending.spec, [ref], pending.permanentUid);
    stateBasedActions(s);
    return { ok: true };
  }
  if (pending.kind === "activate" && pending.permanentUid) {
    if (pending.loyaltyIndex !== undefined) {
      return activateLoyalty(s, pending.controller, pending.permanentUid, pending.loyaltyIndex, ref);
    }
    return activateAbility(s, pending.controller, pending.permanentUid, ref);
  }
  return { ok: false, error: "Unknown pending action" };
}

export function cancelPending(s: GameState): void {
  s.pending = null;
}

/* ------------------------------------------------------------------ */
/* Activated abilities (rule 602)                                      */
/* ------------------------------------------------------------------ */

export function canActivateAbility(s: GameState, pid: PlayerId, uid: string): ActionResult {
  if (s.winner !== null) return { ok: false, error: "The game is over" };
  if (s.players[pid].eliminated) return { ok: false, error: "You are out of the game" };
  const perm = findPermanent(s, uid);
  if (!perm) return { ok: false, error: "No such permanent" };
  if (perm.controller !== pid) return { ok: false, error: "You do not control that permanent" };
  const ability = analysis(perm.def).activated;
  if (!ability) return { ok: false, error: "That card has no usable ability" };
  if (perm.tapped && ability.tap) return { ok: false, error: "That permanent is tapped" };
  if (s.pending) return { ok: false, error: "Choose a target first" };
  if (s.priority !== pid) return { ok: false, error: "You do not have priority" };
  if (s.stack.length > 0) return { ok: false, error: "Wait for the stack to empty" };
  if (ability.mana && !paymentPlanForMana(s, pid, ability.mana, ability.tap ? uid : undefined)) {
    return { ok: false, error: "Not enough mana" };
  }
  return { ok: true };
}

/** Uses an activated ability such as "{2}: This creature gets +1/+1". */
export function activateAbility(
  s: GameState,
  pid: PlayerId,
  uid: string,
  target?: TargetRef,
): ActionResult {
  const check = canActivateAbility(s, pid, uid);
  if (!check.ok) return check;
  const perm = findPermanent(s, uid);
  if (!perm) return { ok: false, error: "No such permanent" };
  const ability = analysis(perm.def).activated!;
  const spec: SpellSpec = {
    effects: ability.effects,
    target: ability.target,
    restrict: ability.restrict,
    automated: true,
  };

  if (ability.target && !target) {
    s.pending = {
      kind: "activate",
      controller: pid,
      permanentUid: uid,
      def: perm.def,
      spec,
      prompt: `${perm.def.name}: choose a target`,
    };
    return { ok: true, needsTarget: true };
  }

  if (ability.mana) {
    const plan = paymentPlanForMana(s, pid, ability.mana, ability.tap ? uid : undefined);
    if (!plan) return { ok: false, error: "Not enough mana" };
    for (const sourceUid of plan) {
      const source = findPermanent(s, sourceUid);
      if (source) source.tapped = true;
    }
  }
  if (ability.tap) perm.tapped = true;

  log(s, `${s.players[pid].name} uses ${perm.def.name}: ${ability.text}`, "action");
  applyEffects(s, pid, spec, target ? [target] : [], uid);
  stateBasedActions(s);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Loyalty abilities (rule 606)                                        */
/* ------------------------------------------------------------------ */

export function canActivateLoyalty(
  s: GameState,
  pid: PlayerId,
  uid: string,
  index: number,
): ActionResult {
  if (s.winner !== null) return { ok: false, error: "The game is over" };
  if (s.players[pid].eliminated) return { ok: false, error: "You are out of the game" };
  const perm = findPermanent(s, uid);
  if (!perm) return { ok: false, error: "No such permanent" };
  if (perm.controller !== pid) return { ok: false, error: "You do not control that permanent" };
  if (!isPlaneswalker(perm.def)) return { ok: false, error: "That is not a planeswalker" };
  const ability = analysis(perm.def).loyaltyAbilities?.[index];
  if (!ability) return { ok: false, error: "No such loyalty ability" };
  if (s.active !== pid) return { ok: false, error: "It is not your turn" };
  if (!isMainPhase(s.step)) return { ok: false, error: "Loyalty abilities need your main phase" };
  if (s.stack.length > 0) return { ok: false, error: "Wait for the stack to empty" };
  if (s.priority !== pid) return { ok: false, error: "You do not have priority" };
  if (s.pending) return { ok: false, error: "Choose a target first" };
  if (perm.loyaltyUsed) return { ok: false, error: "You already used this planeswalker this turn" };
  if (ability.cost < 0 && (perm.loyalty ?? 0) + ability.cost < 0) {
    return { ok: false, error: "Not enough loyalty" };
  }
  return { ok: true };
}

/** Uses one loyalty ability, for example "+1: Draw a card". */
export function activateLoyalty(
  s: GameState,
  pid: PlayerId,
  uid: string,
  index: number,
  target?: TargetRef,
): ActionResult {
  const check = canActivateLoyalty(s, pid, uid, index);
  if (!check.ok) return check;
  const perm = findPermanent(s, uid);
  if (!perm) return { ok: false, error: "No such permanent" };
  const ability = analysis(perm.def).loyaltyAbilities![index];
  const spec: SpellSpec = {
    effects: ability.effects,
    target: ability.target,
    restrict: ability.restrict,
    automated: true,
  };

  if (ability.target && !target) {
    s.pending = {
      kind: "activate",
      controller: pid,
      permanentUid: uid,
      def: perm.def,
      spec,
      prompt: `${perm.def.name}: choose a target`,
      loyaltyIndex: index,
    };
    return { ok: true, needsTarget: true };
  }

  perm.loyalty = (perm.loyalty ?? 0) + ability.cost;
  perm.loyaltyUsed = true;
  const sign = ability.cost >= 0 ? `+${ability.cost}` : `${ability.cost}`;
  log(
    s,
    `${s.players[pid].name} uses ${perm.def.name} ${sign} (${perm.loyalty} loyalty): ${ability.text}`,
    "action",
  );
  applyEffects(s, pid, spec, target ? [target] : [], uid);
  stateBasedActions(s);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Priority and the stack                                              */
/* ------------------------------------------------------------------ */

export function passPriority(s: GameState): void {
  if (s.winner !== null || s.pending || s.stack.length === 0) return;
  const top = s.stack[s.stack.length - 1];
  const live = livePlayers(s).length;
  s.passes += 1;
  if (s.passes >= live) {
    resolveTop(s);
    s.passes = 0;
    s.priority = s.active;
    stateBasedActions(s);
    return;
  }
  s.priority = nextLive(s, s.priority);
  if (s.stack.length > 0 && s.priority === top.controller) {
    resolveTop(s);
    s.passes = 0;
    s.priority = s.active;
    stateBasedActions(s);
  }
}

function removeStackItem(s: GameState, stackId: string): StackItem | undefined {
  const idx = s.stack.findIndex((i) => i.id === stackId);
  if (idx < 0) return undefined;
  return s.stack.splice(idx, 1)[0];
}

function resolveTop(s: GameState): void {
  const item = s.stack.pop();
  if (!item) return;
  const def = item.card;

  const countered = item.spec.effects.some((e) => e.kind === "counter");
  if (countered) {
    const target = item.targets[0];
    if (target && target.kind === "spell") {
      const removed = removeStackItem(s, target.stackId);
      if (removed) {
        s.players[removed.controller].graveyard.push(removed.card);
        log(s, `${def.name} counters ${removed.card.name}.`, "action");
      }
    }
    s.players[item.controller].graveyard.push(def);
    return;
  }

  log(s, `${s.players[item.controller].name} ${v(s.players[item.controller].name, "resolve")} ${def.name}.`, "action");
  applyEffects(s, item.controller, item.spec, item.targets);

  if (isPermanentCard(def) && !isInstant(def)) {
    enterBattlefield(s, item.controller, def);
  } else {
    s.players[item.controller].graveyard.push(def);
  }
}

/* ------------------------------------------------------------------ */
/* Entering the battlefield and tokens                                 */
/* ------------------------------------------------------------------ */

function enterBattlefield(s: GameState, pid: PlayerId, def: CardDef): void {
  const a = analysis(def);
  const perm: Permanent = {
    uid: `p${s.uidSeed++}`,
    def,
    controller: pid,
    tapped: a.entersTapped,
    damage: 0,
    plus: a.entersWithPlus,
    minus: 0,
    boostP: 0,
    boostT: 0,
    summoningSick: isCreature(def),
    attacking: false,
    blockedBy: [],
    blocking: null,
    isToken: false,
    granted: [],
    loyalty: a.loyalty ?? 0,
    staticP: 0,
    staticT: 0,
    loyaltyUsed: false,
  };
  s.players[pid].battlefield.push(perm);
  recomputeAnthems(s);
  const loyaltyNote = a.loyalty !== undefined ? ` with ${a.loyalty} loyalty` : "";
  log(
    s,
    `${def.name} enters the battlefield${a.entersTapped ? " tapped" : ""}${loyaltyNote}.`,
    "action",
  );
  if (a.etb) {
    if (a.etb.target) {
      const pending: PendingTarget = {
        kind: "etb",
        controller: pid,
        permanentUid: perm.uid,
        def,
        spec: a.etb,
        prompt: `${def.name}: ${a.etb.target === "creature" ? "choose a creature" : "choose a target"}`,
      };
      s.pending = pending;
    } else {
      applyEffects(s, pid, a.etb, [], perm.uid);
      stateBasedActions(s);
    }
  }
}

function createToken(
  s: GameState,
  pid: PlayerId,
  token: {
    power: number;
    toughness: number;
    colors: import("./types").Color[];
    types: string;
    keywords?: string[];
  },
): void {
  const def: CardDef = {
    id: `token-${s.uidSeed}`,
    name: `${token.types} token`,
    mana_cost: "",
    cmc: 0,
    type_line: `Creature — ${token.types}`,
    oracle_text: "",
    colors: token.colors,
    color_identity: token.colors,
    power: String(token.power),
    toughness: String(token.toughness),
    loyalty: null,
    keywords: [],
    layout: "token",
    set: "token",
    set_name: "Token",
    rarity: "common",
    image: null,
    art: null,
    artist: null,
  };
  const perm: Permanent = {
    uid: `p${s.uidSeed++}`,
    def,
    controller: pid,
    tapped: false,
    damage: 0,
    plus: 0,
    minus: 0,
    boostP: 0,
    boostT: 0,
    summoningSick: true,
    attacking: false,
    blockedBy: [],
    blocking: null,
    isToken: true,
    granted: [...(token.keywords ?? [])],
    loyalty: 0,
    staticP: 0,
    staticT: 0,
    loyaltyUsed: false,
  };
  s.players[pid].battlefield.push(perm);
  recomputeAnthems(s);
  log(s, `${s.players[pid].name} ${v(s.players[pid].name, "create")} a ${token.power}/${token.toughness} ${token.types} token.`, "action");
}

/** Puts a permanent on the battlefield without paying its cost. Used by tests. */
export function placeForTest(s: GameState, pid: PlayerId, def: CardDef): Permanent {
  const a = analysis(def);
  const perm: Permanent = {
    uid: `p${s.uidSeed++}`,
    def,
    controller: pid,
    tapped: false,
    damage: 0,
    plus: 0,
    minus: 0,
    boostP: 0,
    boostT: 0,
    summoningSick: isCreature(def),
    attacking: false,
    blockedBy: [],
    blocking: null,
    isToken: false,
    granted: [],
    loyalty: a.loyalty ?? 0,
    staticP: 0,
    staticT: 0,
    loyaltyUsed: false,
  };
  perm.summoningSick = false;
  s.players[pid].battlefield.push(perm);
  recomputeAnthems(s);
  return perm;
}

/* ------------------------------------------------------------------ */
/* Effects                                                             */
/* ------------------------------------------------------------------ */

function applyEffects(
  s: GameState,
  controller: PlayerId,
  spec: SpellSpec,
  targets: TargetRef[],
  sourceUid?: string,
): void {
  const target = targets[0];
  for (const eff of spec.effects) {
    applyEffect(s, controller, eff, target, sourceUid);
  }
}

function applyEffect(
  s: GameState,
  controller: PlayerId,
  eff: Effect,
  target?: TargetRef,
  sourceUid?: string,
): void {
  switch (eff.kind) {
    case "damage": {
      const amount = eff.amount ?? 0;
      if (eff.who === "targetController" && target?.kind === "permanent") {
        const perm = findPermanent(s, target.uid);
        if (perm) damagePlayer(s, perm.controller, amount);
      } else if (target?.kind === "player") {
        damagePlayer(s, target.player, amount);
      } else if (target?.kind === "permanent") {
        const perm = findPermanent(s, target.uid);
        if (perm) damagePermanent(s, perm, amount);
      }
      break;
    }
    case "draw": {
      const who = eff.who === "target" && target?.kind === "player" ? target.player : controller;
      drawCards(s, who, eff.amount ?? 1);
      break;
    }
    case "gainLife": {
      const who = eff.who === "target" && target?.kind === "player" ? target.player : controller;
      s.players[who].life += eff.amount ?? 0;
      log(s, `${s.players[who].name} ${v(s.players[who].name, "gain")} ${eff.amount} life.`, "action");
      break;
    }
    case "loseLife": {
      const who =
        eff.who === "target" && target?.kind === "player" ? target.player : opponentsOf(s, controller)[0] ?? controller;
      s.players[who].life -= eff.amount ?? 0;
      log(s, `${s.players[who].name} ${v(s.players[who].name, "lose")} ${eff.amount} life.`, "action");
      break;
    }
    case "destroy":
    case "exile": {
      if (target?.kind !== "permanent") break;
      const perm = findPermanent(s, target.uid);
      if (!perm) break;
      if (permHasKeyword(perm, "indestructible") && eff.kind === "destroy") {
        log(s, `${perm.def.name} is indestructible and survives.`, "action");
        break;
      }
      movePermanentToGraveyard(s, perm, eff.kind === "exile" ? "exile" : "graveyard");
      break;
    }
    case "pump":
    case "counters":
    case "grant": {
      const source = eff.who === "source" && sourceUid ? findPermanent(s, sourceUid) : undefined;
      const affected: Permanent[] =
        eff.who === "self"
          ? s.players[controller].battlefield.filter((perm) => isCreature(perm.def))
          : source
            ? [source]
            : target?.kind === "permanent"
              ? [findPermanent(s, target.uid)].filter((x): x is Permanent => !!x)
              : [];
      for (const perm of affected) {
        if (eff.kind === "pump") {
          perm.boostP += eff.p ?? 0;
          perm.boostT += eff.t ?? 0;
        } else if (eff.kind === "counters") {
          perm.plus += eff.p ?? 0;
        } else if (eff.keyword && !perm.granted.includes(eff.keyword)) {
          perm.granted.push(eff.keyword);
        }
      }
      const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
      if (eff.kind === "pump") {
        log(
          s,
          eff.who === "self"
            ? `${s.players[controller].name}'s creatures get ${signed(eff.p ?? 0)}/${signed(eff.t ?? 0)} until end of turn.`
            : `${affected[0]?.def.name ?? "Target"} gets ${signed(eff.p ?? 0)}/${signed(eff.t ?? 0)} until end of turn.`,
          "action",
        );
        break;
      } else if (eff.kind === "counters") {
        log(s, `${affected.length} creature(s) get ${eff.p} +1/+1 counter(s).`, "action");
      } else {
        log(s, `Granted ${eff.keyword} until end of turn.`, "action");
      }
      break;
    }
    case "tap":
    case "untap": {
      if (target?.kind !== "permanent") break;
      const perm = findPermanent(s, target.uid);
      if (!perm) break;
      perm.tapped = eff.kind === "tap";
      break;
    }
    case "bounce": {
      if (target?.kind !== "permanent") break;
      const perm = findPermanent(s, target.uid);
      if (!perm) break;
      removePermanent(s, perm);
      if (!perm.isToken) s.players[perm.controller].hand.push(perm.def);
      log(s, `${perm.def.name} returns to its owner's hand.`, "action");
      break;
    }
    case "token":
      if (eff.token) createToken(s, controller, eff.token);
      break;
    case "counter":
      break;
    default:
      break;
  }
}

export function damagePlayer(s: GameState, pid: PlayerId, amount: number): void {
  if (amount <= 0) return;
  if (s.players[pid].eliminated) return;
  s.players[pid].life -= amount;
  log(s, `${s.players[pid].name} ${v(s.players[pid].name, "lose")} ${amount} life.`, "combat");
}

export function damagePermanent(
  _s: GameState,
  perm: Permanent,
  amount: number,
  deathtouch = false,
): void {
  if (amount <= 0 && !deathtouch) return;
  perm.damage += amount;
  if (deathtouch) {
    const t = permanentStats(perm).toughness;
    perm.damage = Math.max(perm.damage, t);
  }
}

function removePermanent(s: GameState, perm: Permanent): void {
  const p = s.players[perm.controller];
  p.battlefield = p.battlefield.filter((x) => x.uid !== perm.uid);
  recomputeAnthems(s);
}

function movePermanentToGraveyard(s: GameState, perm: Permanent, zone: "graveyard" | "exile"): void {
  removePermanent(s, perm);
  if (perm.isToken) {
    log(s, `${perm.def.name} is removed from the game.`, "action");
    return;
  }
  s.players[perm.controller][zone].push(perm.def);
  log(s, `${perm.def.name} is put into the ${zone}.`, "action");
}

/* ------------------------------------------------------------------ */
/* State based actions                                                 */
/* ------------------------------------------------------------------ */

export function stateBasedActions(s: GameState): void {
  if (s.winner !== null) return;
  for (let guard = 0; guard < 10; guard++) {
    let changed = false;
    for (const p of s.players) {
      for (const perm of [...p.battlefield]) {
        // Rule 122.3: +1/+1 and -1/-1 counters cancel each other in pairs.
        const cancel = Math.min(perm.plus, perm.minus ?? 0);
        if (cancel > 0) {
          perm.plus -= cancel;
          perm.minus -= cancel;
          changed = true;
        }
        // Rule 704.5i: a planeswalker with no loyalty counters is put into the graveyard.
        if (isPlaneswalker(perm.def) && (perm.loyalty ?? 0) <= 0) {
          movePermanentToGraveyard(s, perm, "graveyard");
          changed = true;
          continue;
        }
        if (!isCreature(perm.def)) continue;
        const { toughness } = permanentStats(perm);
        // Rule 704.5f: toughness 0 or less. Indestructible does not save it.
        if (toughness <= 0) {
          movePermanentToGraveyard(s, perm, "graveyard");
          changed = true;
          continue;
        }
        if (permHasKeyword(perm, "indestructible")) continue;
        if (perm.damage >= toughness) {
          movePermanentToGraveyard(s, perm, "graveyard");
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  checkPoison(s);
  checkLife(s);
}

/** Rule 704.5c: a player with ten or more poison counters loses the game. */
function checkPoison(s: GameState): void {
  if (s.winner !== null) return;
  s.players.forEach((p, i) => {
    if (!p.eliminated && (p.poison ?? 0) >= 10) {
      log(s, `${p.name} has ten or more poison counters.`, "system");
      eliminate(s, i);
    }
  });
  checkWinner(s);
}

/** Add or remove +1/+1 or -1/-1 counters on a permanent (rule 122). */
export function addCounter(
  s: GameState,
  uid: string,
  kind: "plus" | "minus",
  n = 1,
): void {
  if (s.winner !== null) return;
  const perm = findPermanent(s, uid);
  if (!perm) return;
  const before = kind === "plus" ? perm.plus : perm.minus ?? 0;
  const after = Math.max(0, before + n);
  if (after === before) return;
  if (kind === "plus") perm.plus = after;
  else perm.minus = after;
  const delta = after - before;
  const label = kind === "plus" ? "+1/+1" : "-1/-1";
  const count = Math.abs(delta);
  const what = count === 1 ? `a ${label} counter` : `${count} ${label} counters`;
  log(s, `${perm.def.name} ${delta > 0 ? "gets" : "loses"} ${what}.`, "action");
  stateBasedActions(s);
}

/** Add or remove poison counters on a player (rule 122.1c). */
export function addPlayerCounter(
  s: GameState,
  pid: PlayerId,
  kind: "poison",
  n = 1,
): void {
  if (s.winner !== null) return;
  const p = s.players[pid];
  if (!p || p.eliminated) return;
  if (kind !== "poison") return;
  const before = p.poison ?? 0;
  const after = Math.max(0, before + n);
  if (after === before) return;
  p.poison = after;
  const count = Math.abs(after - before);
  log(
    s,
    `${p.name} ${after > before ? v(p.name, "get") : v(p.name, "lose")} ${count} poison counter${count === 1 ? "" : "s"}.`,
    "action",
  );
  stateBasedActions(s);
}

/* ------------------------------------------------------------------ */
/* Legal targets                                                       */
/* ------------------------------------------------------------------ */

export function legalTargets(
  s: GameState,
  kind: TargetKind,
  controller: PlayerId,
  restrict?: SpellSpec["restrict"],
): TargetRef[] {
  const out: TargetRef[] = [];
  if (kind === "spell") {
    return s.stack
      .filter((item) => restrict !== "creatureSpell" || isCreature(item.card))
      .map((item) => ({ kind: "spell" as const, stackId: item.id }));
  }
  if (kind === "player") {
    for (const pid of livePlayers(s)) out.push({ kind: "player", player: pid });
  }
  if (kind === "opponent" || kind === "any") {
    for (const pid of opponentsOf(s, controller)) out.push({ kind: "player", player: pid });
  }
  for (const pid of livePlayers(s)) {
    for (const perm of s.players[pid].battlefield) {
      if ((kind === "creature" || kind === "any") && !isCreature(perm.def)) continue;
      if (pid !== controller && permHasKeyword(perm, "hexproof")) continue;
      if (restrict === "nonblack" && perm.def.colors.includes("B")) continue;
      if (restrict === "nonland" && isLand(perm.def)) continue;
      if (restrict === "tapped" && !perm.tapped) continue;
      out.push({ kind: "permanent", uid: perm.uid });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Combat                                                              */
/* ------------------------------------------------------------------ */

export function canAttack(perm: Permanent, playerId: PlayerId, s: GameState): boolean {
  if (perm.controller !== playerId) return false;
  if (!isCreature(perm.def)) return false;
  if (perm.tapped) return false;
  if (permHasKeyword(perm, "defender")) return false;
  if (perm.summoningSick && !permHasKeyword(perm, "haste")) return false;
  if (isMainPhase(s.step)) return false;
  return true;
}

export function declareAttackers(
  s: GameState,
  uids: string[],
  defender: PlayerId,
  planeswalkerUid?: string,
): void {
  if (s.winner !== null || s.pending || s.stack.length > 0) return;
  const attacker = s.players[s.active];
  if (!opponentsOf(s, s.active).includes(defender)) return;

  // Rule 508.1b: attackers can hit the defending player or one of their planeswalkers.
  let planeswalker: Permanent | undefined;
  if (planeswalkerUid) {
    planeswalker = findPermanent(s, planeswalkerUid);
    if (!planeswalker || planeswalker.controller !== defender || !isPlaneswalker(planeswalker.def)) {
      return;
    }
  }

  const legal = uids.filter((uid) => {
    const perm = attacker.battlefield.find((x) => x.uid === uid);
    return !!perm && canAttack(perm, s.active, s);
  });
  for (const perm of attacker.battlefield) {
    perm.attacking = legal.includes(perm.uid);
    perm.blockedBy = [];
    perm.blocking = null;
  }
  const names = legal
    .map((uid) => attacker.battlefield.find((x) => x.uid === uid)?.def.name)
    .filter(Boolean);
  if (names.length) {
    const what = planeswalker ? planeswalker.def.name : s.players[defender].name;
    log(
      s,
      `${attacker.name} ${v(attacker.name, "attack")} ${what} with ${names.join(", ")}.`,
      "combat",
    );
    s.defender = defender;
    s.attackTarget = { seat: defender, planeswalkerUid: planeswalker?.uid };
    s.damageOrder = undefined;
    s.step = "blockers";
  } else {
    log(s, `${attacker.name} ${v(attacker.name, "attack")} with no creatures.`, "combat");
    s.defender = null;
    s.step = "main2";
  }
  s.priority = s.active;

  // A defender with no untapped creature has no choice to make.
  if (s.step === "blockers" && s.defender !== null) {
    const canBlock = s.players[s.defender].battlefield.some(
      (p) => isCreature(p.def) && !p.tapped,
    );
    if (!canBlock) declareBlockers(s, []);
  }
}

/** The computer defends itself. */
export function aiDeclareBlocks(s: GameState): void {
  const defending = s.defender;
  if (defending === null) {
    s.step = "main2";
    s.priority = s.active;
    return;
  }
  const attackers = s.players[s.active].battlefield.filter((x) => x.attacking);
  if (!attackers.length) {
    s.step = "main2";
    s.priority = s.active;
    return;
  }
  const available = s.players[defending].battlefield.filter(
    (perm) => isCreature(perm.def) && !perm.tapped,
  );
  const pairs: Array<{ blocker: string; attacker: string }> = [];
  const used = new Set<string>();

  // Block the biggest attacker first, and gang up when one blocker is not enough.
  const ordered = [...attackers].sort(
    (a, b) => permanentStats(b).power - permanentStats(a).power,
  );
  for (const atk of ordered) {
    const atkStats = permanentStats(atk);
    const menace = permHasKeyword(atk, "menace");
    const candidates = available
      .filter((b) => {
        if (used.has(b.uid)) return false;
        if (permHasKeyword(atk, "flying") && !permHasKeyword(b, "flying") && !permHasKeyword(b, "reach")) {
          return false;
        }
        return true;
      })
      .sort((x, y) => permanentStats(x).toughness - permanentStats(y).toughness);

    const chosen: Permanent[] = [];
    for (const blocker of candidates) {
      const bStats = permanentStats(blocker);
      const kills = permHasKeyword(blocker, "deathtouch") || bStats.power >= atkStats.toughness;
      const survives = permHasKeyword(blocker, "deathtouch") || bStats.toughness > atkStats.power;
      if (chosen.length === 0) {
        if (kills || !survives || atkStats.power >= 3 || menace) chosen.push(blocker);
      } else {
        if (permHasKeyword(atk, "deathtouch")) break;
        if (atkStats.toughness > permanentStats(chosen[0]).power) chosen.push(blocker);
      }
      if (chosen.length >= 2) break;
    }

    // Rule 702.111: one blocker does not stop a menace attacker.
    if (menace && chosen.length < 2) continue;
    for (const blocker of chosen) {
      pairs.push({ blocker: blocker.uid, attacker: atk.uid });
      used.add(blocker.uid);
    }
  }
  declareBlockers(s, pairs);
}

export function legalBlockers(s: GameState, attackerUid: string): Permanent[] {
  const atk = findPermanent(s, attackerUid);
  if (!atk) return [];
  const defending = s.defender;
  if (defending === null) return [];
  return s.players[defending].battlefield.filter((b) => {
    if (!isCreature(b.def) || b.tapped) return false;
    if (permHasKeyword(atk, "flying") && !permHasKeyword(b, "flying") && !permHasKeyword(b, "reach")) {
      return false;
    }
    return true;
  });
}

/**
 * The defending player declares blocks. Several creatures can block one attacker.
 * `order` holds the attacking player's chosen damage order per attacker; without it
 * the order the blocks were declared in is used.
 */
export function declareBlockers(
  s: GameState,
  pairs: Array<{ blocker: string; attacker: string }>,
  order?: Record<string, string[]>,
): void {
  if (s.winner !== null || s.pending) return;
  const defending = s.defender;
  if (defending === null) return;
  const def = s.players[defending];
  for (const perm of def.battlefield) perm.blocking = null;
  for (const perm of s.players[s.active].battlefield) perm.blockedBy = [];

  for (const pair of pairs) {
    const blocker = findPermanent(s, pair.blocker);
    const attacker = findPermanent(s, pair.attacker);
    if (!blocker || !attacker || !attacker.attacking) continue;
    // Rule 509.1a: only an untapped, legal creature of the defending player can block,
    // and one creature can block only one attacker.
    if (blocker.controller !== defending) continue;
    if (!isCreature(blocker.def) || blocker.tapped) continue;
    if (blocker.blocking) continue;
    if (attacker.blockedBy.includes(blocker.uid)) continue;
    if (
      permHasKeyword(attacker, "flying") &&
      !permHasKeyword(blocker, "flying") &&
      !permHasKeyword(blocker, "reach")
    ) {
      continue;
    }
    blocker.blocking = attacker.uid;
    attacker.blockedBy.push(blocker.uid);
  }

  // Rule 702.111: a creature with menace needs two or more blockers.
  for (const atk of s.players[s.active].battlefield) {
    if (!atk.attacking) continue;
    if (permHasKeyword(atk, "menace") && atk.blockedBy.length === 1) {
      const only = findPermanent(s, atk.blockedBy[0]);
      if (only) only.blocking = null;
      atk.blockedBy = [];
      log(s, `${atk.def.name} needs two blockers, so the block does not count.`, "combat");
    }
  }

  // The attacking player orders the blockers of each attacker (rule 509.2).
  s.damageOrder = {};
  for (const atk of s.players[s.active].battlefield) {
    if (!atk.attacking || atk.blockedBy.length === 0) continue;
    const chosen = order?.[atk.uid];
    if (chosen) {
      const legal = atk.blockedBy.filter((uid) => chosen.includes(uid));
      const rest = atk.blockedBy.filter((uid) => !chosen.includes(uid));
      atk.blockedBy = [...legal.sort((a, b) => chosen.indexOf(a) - chosen.indexOf(b)), ...rest];
    }
    s.damageOrder[atk.uid] = [...atk.blockedBy];
  }

  const blockedNames = pairs
    .map((pair) => {
      const blocker = findPermanent(s, pair.blocker);
      const attacker = findPermanent(s, pair.attacker);
      return blocker && attacker ? `${blocker.def.name} blocks ${attacker.def.name}` : "";
    })
    .filter(Boolean);
  if (blockedNames.length) log(s, blockedNames.join("; ") + ".", "combat");
  else log(s, `${def.name} ${v(def.name, "declare")} no blockers.`, "combat");

  resolveCombat(s);
  for (const p of s.players) {
    for (const perm of p.battlefield) {
      perm.attacking = false;
      perm.blockedBy = [];
      perm.blocking = null;
    }
  }
  s.defender = null;
  s.step = "main2";
  s.priority = s.active;
  stateBasedActions(s);
}

function resolveCombat(s: GameState): void {
  const attackers = s.players[s.active].battlefield.filter((x) => x.attacking);
  if (!attackers.length || s.defender === null) return;

  const involved: Permanent[] = [...attackers];
  for (const atk of attackers) {
    for (const uid of atk.blockedBy) {
      const b = findPermanent(s, uid);
      if (b) involved.push(b);
    }
  }
  const firstStrike = involved.some(
    (perm) => permHasKeyword(perm, "first strike") || permHasKeyword(perm, "double strike"),
  );
  if (firstStrike) {
    log(s, "First strike damage.", "combat");
    combatDamagePass(s, true);
    stateBasedActions(s);
    if (s.winner !== null) return;
  }
  combatDamagePass(s, false);
  stateBasedActions(s);
}

function combatDamagePass(s: GameState, firstPass: boolean): void {
  const attackingPlayer = s.active;
  const defendingPlayer = s.defender;
  if (defendingPlayer === null) return;
  const attackers = s.players[attackingPlayer].battlefield.filter((x) => x.attacking);

  for (const atk of attackers) {
    const atkStats = permanentStats(atk);
    const hasFirst = permHasKeyword(atk, "first strike") || permHasKeyword(atk, "double strike");
    const atkDeals = firstPass ? hasFirst : permHasKeyword(atk, "double strike") || !hasFirst;
    const blockers = atk.blockedBy
      .map((uid) => findPermanent(s, uid))
      .filter((x): x is Permanent => !!x);

    if (atkDeals) {
      let remaining = atkStats.power;
      const trample = permHasKeyword(atk, "trample");
      const deathtouch = permHasKeyword(atk, "deathtouch");

      if (blockers.length === 0) {
        if (remaining > 0) {
          // Rule 120.3d: damage to a planeswalker removes that much loyalty.
          const walkerUid = s.attackTarget?.planeswalkerUid;
          const walker = walkerUid ? findPermanent(s, walkerUid) : undefined;
          if (walker && isPlaneswalker(walker.def)) {
            walker.loyalty = (walker.loyalty ?? 0) - remaining;
            log(
              s,
              `${walker.def.name} loses ${remaining} loyalty (${Math.max(0, walker.loyalty)} left).`,
              "combat",
            );
          } else {
            damagePlayer(s, defendingPlayer, remaining);
          }
          if (permHasKeyword(atk, "lifelink")) s.players[attackingPlayer].life += remaining;
        }
      } else {
        for (const blocker of blockers) {
          if (remaining <= 0) break;
          const bStats = permanentStats(blocker);
          const lethal = deathtouch ? 1 : Math.max(0, bStats.toughness - blocker.damage);
          // Rule 510.1c: each blocker in the chosen order gets at least lethal
          // damage before the next one, and trample sends the rest onward.
          const assign =
            blockers.length > 1 || trample
              ? Math.min(remaining, Math.max(lethal, 1))
              : remaining;
          damagePermanent(s, blocker, assign, deathtouch);
          if (permHasKeyword(atk, "lifelink")) s.players[attackingPlayer].life += assign;
          remaining -= assign;
        }
        if (remaining > 0 && trample) {
          damagePlayer(s, defendingPlayer, remaining);
          if (permHasKeyword(atk, "lifelink")) s.players[attackingPlayer].life += remaining;
        }
      }
    }

    for (const blocker of blockers) {
      const bHasFirst = permHasKeyword(blocker, "first strike") || permHasKeyword(blocker, "double strike");
      const bDeals = firstPass ? bHasFirst : permHasKeyword(blocker, "double strike") || !bHasFirst;
      if (!bDeals) continue;
      const bStats = permanentStats(blocker);
      damagePermanent(s, atk, bStats.power, permHasKeyword(blocker, "deathtouch"));
      if (permHasKeyword(blocker, "lifelink")) s.players[defendingPlayer].life += bStats.power;
    }
  }
}
