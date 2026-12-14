export type PlayerId = number;
export type PlayerKind = "human" | "ai";
export type Color = "W" | "U" | "B" | "R" | "G" | "C";

/** A card definition exactly as it comes from the Scryfall card database. */
export interface CardDef {
  id: string;
  name: string;
  mana_cost: string;
  cmc: number;
  type_line: string;
  oracle_text: string;
  colors: string[];
  color_identity: string[];
  power: string | null;
  toughness: string | null;
  loyalty: string | null;
  keywords: string[];
  layout: string;
  set: string;
  set_name: string;
  /** Release date of the set, such as "2021-07-23". */
  released?: string;
  rarity: string;
  image: string | null;
  art: string | null;
  artist: string | null;
  scryfall_uri?: string;
  /** Unique id of this copy in a game (two Mountains differ). */
  uid?: string;
}

export type TargetKind =
  | "creature"
  | "any"
  | "player"
  | "opponent"
  | "permanent"
  | "spell";

export type EffectKind =
  | "damage"
  | "draw"
  | "gainLife"
  | "loseLife"
  | "destroy"
  | "exile"
  | "pump"
  | "counters"
  | "grant"
  | "counter"
  | "tap"
  | "untap"
  | "token"
  | "bounce";

export interface Effect {
  kind: EffectKind;
  amount?: number;
  p?: number;
  t?: number;
  target?: TargetKind;
  keyword?: string;
  token?: { power: number; toughness: number; colors: Color[]; types: string; keywords?: string[] };
  who?: "self" | "opponent" | "target" | "targetController" | "source";
}

/** The automated version of a card's rules text. */
export interface SpellSpec {
  effects: Effect[];
  /** Kind of target the player must pick, if any. */
  target?: TargetKind;
  /** Extra target restriction, such as nonblack. */
  restrict?: "nonblack" | "nonland" | "tapped" | "creatureSpell";
  automated: boolean;
  reason?: string;
}

export type TargetRef =
  | { kind: "player"; player: PlayerId }
  | { kind: "permanent"; uid: string }
  | { kind: "spell"; stackId: string };

export interface Permanent {
  uid: string;
  def: CardDef;
  controller: PlayerId;
  tapped: boolean;
  damage: number;
  /** +1/+1 counters (rule 122). */
  plus: number;
  /** -1/-1 counters (rule 122). */
  minus: number;
  boostP: number;
  boostT: number;
  summoningSick: boolean;
  attacking: boolean;
  blockedBy: string[];
  blocking: string | null;
  isToken: boolean;
  granted: string[];
  /** Loyalty counters on a planeswalker. Zero or less kills it (rule 704.5i). */
  loyalty: number;
  /** Bonus from static abilities such as an anthem. Recomputed from the board. */
  staticP: number;
  staticT: number;
  /** Rule 606.3: one loyalty ability of a permanent per turn. */
  loyaltyUsed: boolean;
}

export interface PlayerState {
  name: string;
  deckName: string;
  kind: PlayerKind;
  life: number;
  /** Poison counters. Ten or more loses the game (rule 704.5c). */
  poison: number;
  library: CardDef[];
  hand: CardDef[];
  graveyard: CardDef[];
  exile: CardDef[];
  battlefield: Permanent[];
  landPlayed: boolean;
  eliminated: boolean;
  /** How many times this player has taken a mulligan (rule 103.5). */
  mulligans: number;
}

export interface StackItem {
  id: string;
  controller: PlayerId;
  card: CardDef;
  spec: SpellSpec;
  targets: TargetRef[];
}

export type Step =
  | "untap"
  | "upkeep"
  | "draw"
  | "main1"
  | "beginCombat"
  | "attackers"
  | "blockers"
  | "endCombat"
  | "main2"
  | "endStep"
  | "cleanup";

export interface PendingTarget {
  kind: "cast" | "etb" | "activate";
  controller: PlayerId;
  cardId?: string;
  permanentUid?: string;
  def: CardDef;
  spec: SpellSpec;
  prompt: string;
  /** Set when the pending choice belongs to a planeswalker loyalty ability. */
  loyaltyIndex?: number;
}


export interface LogEntry {
  id: number;
  text: string;
  kind: "action" | "phase" | "combat" | "system";
}

export interface GameState {
  players: PlayerState[];
  active: PlayerId;
  priority: PlayerId;
  step: Step;
  turn: number;
  stack: StackItem[];
  passes: number;
  log: LogEntry[];
  logId: number;
  winner: PlayerId | "draw" | null;
  pending: PendingTarget | null;
  uidSeed: number;
  /** The player attacked in the current combat. */
  defender: PlayerId | null;
  /** Players who have not kept their opening hand yet (rule 103.5). */
  mulliganOpen: PlayerId[];
  /** A player who must discard down to seven cards (rule 514.1). */
  discard: { player: PlayerId; count: number } | null;
  /** What the current attackers are hitting: a player, or a planeswalker they control. */
  attackTarget?: { seat: PlayerId; planeswalkerUid?: string } | null;
  /** Damage order chosen by the attacking player, creature uid to ordered blocker uids. */
  damageOrder?: Record<string, string[]>;
}

export interface CardAnalysis {
  automated: boolean;
  reason?: string;
  spell?: SpellSpec;
  etb?: SpellSpec;
  produces: Color[];
  entersTapped: boolean;
  entersWithPlus: number;
  /** The first activated ability the engine can use (rule 602). */
  activated?: ActivatedAbility;
  /** Planeswalker loyalty abilities (rule 606). */
  loyaltyAbilities?: LoyaltyAbility[];
  /** Static bonus this permanent gives to its controller's creatures. */
  anthem?: { p: number; t: number };
  /** Starting loyalty for a planeswalker. */
  loyalty?: number;
}

/** An activated ability the engine can use, such as "{2}: This creature gets +1/+1". */
export interface ActivatedAbility {
  /** Mana part of the cost, for example "{2}" or "{R}". Empty when free. */
  mana: string;
  /** The cost taps the source, written {T}. */
  tap: boolean;
  /** True for "{T}: Add {G}" style mana abilities, which the game pays with. */
  manaAbility?: boolean;
  effects: Effect[];
  target?: TargetKind;
  restrict?: SpellSpec["restrict"];
  /** The printed line, used in prompts and logs. */
  text: string;
}

/** A loyalty ability such as "+1: Draw a card" (rule 606.2). */
export interface LoyaltyAbility {
  cost: number;
  effects: Effect[];
  target?: TargetKind;
  restrict?: SpellSpec["restrict"];
  text: string;
}
