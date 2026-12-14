import { describe, expect, it } from "vitest";
import {
  advanceStep,
  aiDeclareBlocks,
  activateAbility,
  activateLoyalty,
  canActivateAbility,
  canActivateLoyalty,
  castCard,
  createGame,
  declareAttackers,
  declareBlockers,
  findPermanent,
  passPriority,
  permanentStats,
  placeForTest,
  recomputeAnthems,
  stateBasedActions,
} from "../src/engine";
import { aiBlockingSeat, aiNextAction, aiToAct } from "../src/ai";
import { analyzeCard } from "../src/parse";
import type { CardDef, GameState, Permanent } from "../src/types";

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

let counter = 1;

function card(partial: Partial<CardDef> & { name: string; type_line: string }): CardDef {
  return {
    id: `${partial.name}-${counter++}`,
    name: partial.name,
    mana_cost: partial.mana_cost ?? "",
    cmc: partial.cmc ?? 0,
    type_line: partial.type_line,
    oracle_text: partial.oracle_text ?? "",
    colors: partial.colors ?? [],
    color_identity: partial.color_identity ?? [],
    power: partial.power ?? null,
    toughness: partial.toughness ?? null,
    loyalty: partial.loyalty ?? null,
    keywords: partial.keywords ?? [],
    layout: "normal",
    set: "tst",
    set_name: "Test Set",
    rarity: "common",
    image: null,
    art: null,
    artist: null,
  };
}

const FOREST = card({
  name: "Forest",
  type_line: "Basic Land — Forest",
  oracle_text: "{T}: Add {G}.",
});
const MOUNTAIN = card({
  name: "Mountain",
  type_line: "Basic Land — Mountain",
  oracle_text: "{T}: Add {R}.",
});
const PLAINS = card({
  name: "Plains",
  type_line: "Basic Land — Plains",
  oracle_text: "{T}: Add {W}.",
});

function deckOf(cards: CardDef[], size = 40): CardDef[] {
  const out = [...cards];
  while (out.length < size) out.push(PLAINS);
  return out.slice(0, size);
}

/** Starts a two-player game and puts player 0 in their first main phase. */
function newGame(hand: CardDef[] = []): GameState {
  const s = createGame([
    { name: "You", deckName: "Test", cards: deckOf(hand), kind: "human" },
    { name: "Rival", deckName: "Test", cards: deckOf([]), kind: "ai" },
  ]);
  s.mulliganOpen = [];
  s.active = 0;
  s.priority = 0;
  s.step = "main1";
  s.turn = 2;
  s.players[0].hand = [...hand];
  s.players[0].landPlayed = false;
  return s;
}

function giveLands(s: GameState, n: number, def = FOREST): Permanent[] {
  const out: Permanent[] = [];
  for (let i = 0; i < n; i++) out.push(placeForTest(s, 0, def));
  return out;
}

/* ------------------------------------------------------------------ */
/* Artifacts and enchantments                                          */
/* ------------------------------------------------------------------ */

describe("artifacts and enchantments", () => {
  const idol = card({
    name: "Test Idol",
    type_line: "Artifact",
    mana_cost: "{2}",
    cmc: 2,
    oracle_text: "When this artifact enters the battlefield, you draw a card.",
  });

  it("is automated and enters the battlefield when cast", () => {
    expect(analyzeCard(idol).automated).toBe(true);
    const s = newGame([idol]);
    giveLands(s, 2);
    const handBefore = s.players[0].hand.length;
    expect(castCard(s, 0, idol.id).ok).toBe(true);
    passPriority(s);
    passPriority(s);
    const perm = s.players[0].battlefield.find((p) => p.def.name === "Test Idol");
    expect(perm).toBeTruthy();
    // One card left the hand, the trigger drew one back.
    expect(s.players[0].hand.length).toBe(handBefore);
  });

  it("can be destroyed like any other permanent", () => {
    const hit = card({
      name: "Shatter Test",
      type_line: "Instant",
      mana_cost: "{R}",
      cmc: 1,
      oracle_text: "Destroy target permanent.",
    });
    const s = newGame([hit]);
    placeForTest(s, 1, idol);
    const target = s.players[1].battlefield[0];
    placeForTest(s, 0, card({ name: "Mountain", type_line: "Basic Land — Mountain", oracle_text: "{T}: Add {R}." }));
    expect(castCard(s, 0, hit.id, { kind: "permanent", uid: target.uid }).ok).toBe(true);
    passPriority(s);
    passPriority(s);
    expect(findPermanent(s, target.uid)).toBeUndefined();
  });

  it("an anthem gives the controller's creatures +1/+1", () => {
    const banner = card({
      name: "Test Banner",
      type_line: "Artifact",
      mana_cost: "{1}",
      cmc: 1,
      oracle_text: "Creatures you control get +1/+1.",
    });
    const bear = card({
      name: "Test Bear",
      type_line: "Creature — Bear",
      power: "2",
      toughness: "2",
      mana_cost: "{1}{G}",
      cmc: 2,
    });
    expect(analyzeCard(banner).automated).toBe(true);
    const s = newGame();
    const creature = placeForTest(s, 0, bear);
    expect(permanentStats(creature)).toEqual({ power: 2, toughness: 2 });
    placeForTest(s, 0, banner);
    recomputeAnthems(s);
    expect(permanentStats(creature)).toEqual({ power: 3, toughness: 3 });
  });

  it("an enchantment with rules text the engine cannot read stays manual", () => {
    const weird = card({
      name: "Strange Aura",
      type_line: "Enchantment — Aura",
      mana_cost: "{U}",
      cmc: 1,
      oracle_text: "Enchant creature. Enchanted creature has base power 0.",
    });
    expect(analyzeCard(weird).automated).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Activated abilities                                                 */
/* ------------------------------------------------------------------ */

describe("activated abilities", () => {
  const pumper = card({
    name: "Test Pumper",
    type_line: "Creature — Golem",
    mana_cost: "{2}",
    cmc: 2,
    power: "1",
    toughness: "1",
    oracle_text: "{2}: This creature gets +1/+1 until end of turn.",
  });

  it("is automated and costs mana", () => {
    expect(analyzeCard(pumper).automated).toBe(true);
    const s = newGame();
    const perm = placeForTest(s, 0, pumper);
    const lands = giveLands(s, 2);
    expect(canActivateAbility(s, 0, perm.uid).ok).toBe(true);
    expect(activateAbility(s, 0, perm.uid).ok).toBe(true);
    expect(permanentStats(perm)).toEqual({ power: 2, toughness: 2 });
    expect(lands.every((l) => l.tapped)).toBe(true);
  });

  it("cannot be used without enough mana", () => {
    const s = newGame();
    const perm = placeForTest(s, 0, pumper);
    expect(canActivateAbility(s, 0, perm.uid).ok).toBe(false);
    expect(activateAbility(s, 0, perm.uid).ok).toBe(false);
  });

  it("a tap ability cannot be used twice and can target", () => {
    const sniper = card({
      name: "Test Sniper",
      type_line: "Creature — Archer",
      mana_cost: "{1}{R}",
      cmc: 2,
      power: "1",
      toughness: "1",
      oracle_text: "{T}: This creature deals 1 damage to any target.",
    });
    expect(analyzeCard(sniper).automated).toBe(true);
    const s = newGame();
    giveLands(s, 2, MOUNTAIN);
    const marksman = placeForTest(s, 0, sniper);
    expect(activateAbility(s, 0, marksman.uid, { kind: "player", player: 1 }).ok).toBe(true);
    expect(s.players[1].life).toBe(19);
    expect(marksman.tapped).toBe(true);
    expect(canActivateAbility(s, 0, marksman.uid).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Planeswalkers                                                       */
/* ------------------------------------------------------------------ */

describe("planeswalkers", () => {
  const walker = card({
    name: "Test Walker",
    type_line: "Legendary Planeswalker — Test",
    mana_cost: "{2}{W}",
    cmc: 3,
    loyalty: "4",
    oracle_text: "+1: You gain 2 life.\n−2: Destroy target creature.",
  });

  it("enters with its starting loyalty and uses abilities", () => {
    expect(analyzeCard(walker).automated).toBe(true);
    const s = newGame();
    const perm = placeForTest(s, 0, walker);
    expect(perm.loyalty).toBe(4);
    expect(activateLoyalty(s, 0, perm.uid, 0).ok).toBe(true);
    expect(perm.loyalty).toBe(5);
    expect(s.players[0].life).toBe(22);
    // Rule 606.3: only one loyalty ability per turn.
    expect(canActivateLoyalty(s, 0, perm.uid, 1).ok).toBe(false);
  });

  it("a minus ability kills a creature", () => {
    const s = newGame();
    const perm = placeForTest(s, 0, walker);
    const victim = placeForTest(s, 1, card({
      name: "Test Victim",
      type_line: "Creature — Goat",
      power: "0",
      toughness: "1",
    }));
    expect(activateLoyalty(s, 0, perm.uid, 1, { kind: "permanent", uid: victim.uid }).ok).toBe(true);
    expect(perm.loyalty).toBe(2);
    expect(findPermanent(s, victim.uid)).toBeUndefined();
  });

  it("dies at zero loyalty (rule 704.5i)", () => {
    const s = newGame();
    const perm = placeForTest(s, 0, walker);
    perm.loyalty = 0;
    stateBasedActions(s);
    expect(findPermanent(s, perm.uid)).toBeUndefined();
  });

  /* A card whose last line the engine cannot run must still show the loyalty
     abilities it does understand, so the buttons appear on the online table. */
  const partlyRead = card({
    name: "Partly Read Walker",
    type_line: "Legendary Planeswalker — Test",
    loyalty: "3",
    oracle_text:
      '+1: Draw a card.\n−7: You get an emblem with "This emblem does nothing in this test."',
  });

  it("keeps the loyalty abilities it can read when another line is not supported", () => {
    const a = analyzeCard(partlyRead);
    expect(a.automated).toBe(true);
    expect(a.loyalty).toBe(3);
    expect(a.loyaltyAbilities?.map((entry) => entry.text)).toEqual(["+1: Draw a card"]);

    // The one ability it read still works when the card is on the table.
    const s = newGame();
    const perm = placeForTest(s, 0, partlyRead);
    const before = s.players[0].hand.length;
    expect(activateLoyalty(s, 0, perm.uid, 0).ok).toBe(true);
    expect(perm.loyalty).toBe(4);
    expect(s.players[0].hand.length).toBe(before + 1);
  });

  it("takes damage as lost loyalty when attacked", () => {
    const s = newGame();
    const perm = placeForTest(s, 1, walker);
    const beater = placeForTest(s, 0, card({
      name: "Test Beater",
      type_line: "Creature — Giant",
      power: "3",
      toughness: "3",
    }));
    s.step = "attackers";
    declareAttackers(s, [beater.uid], 1, perm.uid);
    // The defender has no creatures, so the game moves straight to damage.
    expect(perm.loyalty).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Combat                                                              */
/* ------------------------------------------------------------------ */

describe("combat", () => {
  it("lets the defender block one attacker with several creatures", () => {
    const s = newGame();
    const attacker = placeForTest(s, 0, card({
      name: "Test Attacker",
      type_line: "Creature — Beast",
      power: "3",
      toughness: "3",
    }));
    const b1 = placeForTest(s, 1, card({
      name: "Blocker One",
      type_line: "Creature — Soldier",
      power: "1",
      toughness: "1",
    }));
    const b2 = placeForTest(s, 1, card({
      name: "Blocker Two",
      type_line: "Creature — Soldier",
      power: "1",
      toughness: "1",
    }));
    s.step = "attackers";
    declareAttackers(s, [attacker.uid], 1);
    declareBlockers(s, [
      { blocker: b1.uid, attacker: attacker.uid },
      { blocker: b2.uid, attacker: attacker.uid },
    ]);
    // Both blockers die and the attacker takes 2 damage but survives with 1 toughness left.
    expect(findPermanent(s, b1.uid)).toBeUndefined();
    expect(findPermanent(s, b2.uid)).toBeUndefined();
    expect(s.players[1].life).toBe(20);
  });

  it("uses the attacker's damage order", () => {
    const s = newGame();
    const attacker = placeForTest(s, 0, card({
      name: "Test Attacker",
      type_line: "Creature — Beast",
      power: "3",
      toughness: "5",
    }));
    const first = placeForTest(s, 1, card({
      name: "First In Line",
      type_line: "Creature — Soldier",
      power: "0",
      toughness: "2",
    }));
    const second = placeForTest(s, 1, card({
      name: "Second In Line",
      type_line: "Creature — Soldier",
      power: "0",
      toughness: "2",
    }));
    s.step = "attackers";
    declareAttackers(s, [attacker.uid], 1);
    declareBlockers(
      s,
      [
        { blocker: first.uid, attacker: attacker.uid },
        { blocker: second.uid, attacker: attacker.uid },
      ],
      { [attacker.uid]: [second.uid, first.uid] },
    );
    // Three damage in the chosen order: the second blocker takes 2 and dies,
    // the first blocker takes the last point and lives.
    expect(findPermanent(s, second.uid)).toBeUndefined();
    expect(findPermanent(s, first.uid)).toBeTruthy();
  });

  it("a menace attacker needs two blockers", () => {
    const s = newGame();
    const attacker = placeForTest(s, 0, card({
      name: "Test Menace",
      type_line: "Creature — Horror",
      power: "5",
      toughness: "5",
      keywords: ["menace"],
    }));
    const lone = placeForTest(s, 1, card({
      name: "Lone Blocker",
      type_line: "Creature — Soldier",
      power: "1",
      toughness: "1",
    }));
    s.step = "attackers";
    declareAttackers(s, [attacker.uid], 1);
    declareBlockers(s, [{ blocker: lone.uid, attacker: attacker.uid }]);
    expect(s.players[1].life).toBe(15);
    expect(findPermanent(s, lone.uid)).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* Bot games                                                           */
/* ------------------------------------------------------------------ */

describe("bot games", () => {
  function botDeck(): CardDef[] {
    const bear = card({
      name: "Bear",
      type_line: "Creature — Bear",
      mana_cost: "{1}{G}",
      cmc: 2,
      power: "2",
      toughness: "2",
    });
    const giant = card({
      name: "Giant",
      type_line: "Creature — Giant",
      mana_cost: "{4}{G}",
      cmc: 5,
      power: "4",
      toughness: "4",
    });
    const walker = card({
      name: "Walker",
      type_line: "Planeswalker — Test",
      mana_cost: "{2}{W}",
      cmc: 3,
      loyalty: "4",
      oracle_text: "+1: You gain 2 life.",
    });
    const bolt = card({
      name: "Bolt",
      type_line: "Instant",
      mana_cost: "{R}",
      cmc: 1,
      oracle_text: "Bolt deals 3 damage to any target.",
    });
    const deck: CardDef[] = [...Array(8)].map(() => bear)
      .concat([...Array(4)].map(() => giant))
      .concat([...Array(2)].map(() => walker))
      .concat([...Array(6)].map(() => bolt));
    const lands = [0, 1, 2].map(() => FOREST).concat([0, 1].map(() => PLAINSCARD));
    for (let i = 0; i < 20; i++) deck.push(lands[i % lands.length]);
    return deck.slice(0, 40);
  }
  const PLAINSCARD = card({ name: "Plains", type_line: "Basic Land — Plains", oracle_text: "{T}: Add {W}." });

  it("20 bot-only games finish", () => {
    let finished = 0;
    const errors: string[] = [];
    for (let g = 0; g < 20; g++) {
      const s = createGame([
        { name: "A", deckName: "Bots", cards: botDeck(), kind: "ai" },
        { name: "B", deckName: "Bots", cards: botDeck(), kind: "ai" },
      ]);
      let steps = 0;
      try {
        while (s.winner === null && steps < 3000) {
          steps += 1;
          if (aiBlockingSeat(s) !== null) {
            aiDeclareBlocks(s);
            continue;
          }
          const seat = aiToAct(s);
          if (seat === null) {
            advanceStep(s);
            continue;
          }
          if (!aiNextAction(s, seat)) advanceStep(s);
          s.players.forEach((p) => {
            if (!Number.isFinite(p.life)) throw new Error("bad life");
            if (p.eliminated && p.battlefield.length) throw new Error("eliminated player still has permanents");
          });
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
      if (s.winner !== null) finished += 1;
    }
    expect(errors).toEqual([]);
    expect(finished).toBeGreaterThanOrEqual(18);
  });

  it("games finish at every bot level, and an apprentice skips some plays", () => {
    for (const level of ["apprentice", "adept", "archmage"] as const) {
      let finished = 0;
      for (let g = 0; g < 4; g++) {
        const s = createGame([
          { name: "A", deckName: "Bots", cards: botDeck(), kind: "ai" },
          { name: "B", deckName: "Bots", cards: botDeck(), kind: "ai" },
        ]);
        let steps = 0;
        while (s.winner === null && steps < 4000) {
          steps += 1;
          if (aiBlockingSeat(s) !== null) {
            aiDeclareBlocks(s);
            continue;
          }
          const seat = aiToAct(s);
          if (seat === null) {
            advanceStep(s);
            continue;
          }
          if (!aiNextAction(s, seat, level)) advanceStep(s);
        }
        if (s.winner !== null) finished += 1;
      }
      expect(finished, level).toBe(4);
    }

    // With the dice always low, an apprentice in its main phase moves on instead of playing.
    const s = createGame([
      { name: "A", deckName: "Bots", cards: botDeck(), kind: "ai" },
      { name: "B", deckName: "Bots", cards: botDeck(), kind: "ai" },
    ]);
    for (let i = 0; i < 50 && !(s.step === "main1" && s.priority === s.active && s.stack.length === 0 && !s.pending); i++) {
      if (s.mulliganOpen.length) {
        const seat = aiToAct(s) ?? s.active;
        aiNextAction(s, seat);
        continue;
      }
      advanceStep(s);
    }
    if (s.step === "main1" && s.priority === s.active) {
      const handBefore = s.players[s.active].hand.length;
      const landPlayed = s.players[s.active].landPlayed;
      aiNextAction(s, s.active, "apprentice", () => 0);
      // It may still play its land, but never casts on the skip.
      if (landPlayed) expect(s.players[s.active].hand.length).toBe(handBefore);
    }
  });

  it("6 bot-only games with four seats finish", () => {
    let finished = 0;
    for (let g = 0; g < 6; g++) {
      const s = createGame(
        [0, 1, 2, 3].map((i) => ({
          name: `P${i}`,
          deckName: "Bots",
          cards: botDeck(),
          kind: "ai" as const,
        })),
      );
      let steps = 0;
      while (s.winner === null && steps < 5000) {
        steps += 1;
        if (aiBlockingSeat(s) !== null) {
          aiDeclareBlocks(s);
          continue;
        }
        const seat = aiToAct(s);
        if (seat === null) {
          advanceStep(s);
          continue;
        }
        if (!aiNextAction(s, seat)) advanceStep(s);
      }
      if (s.winner !== null) finished += 1;
    }
    expect(finished).toBeGreaterThanOrEqual(5);
  });
});

