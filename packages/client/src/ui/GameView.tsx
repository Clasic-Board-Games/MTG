import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { CardDef, GameState, Permanent, PlayerId, TargetRef } from "@mtg/rules";
import {
  STEP_LABEL,
  activateAbility,
  activateLoyalty,
  addCounter,
  addPlayerCounter,
  advanceStep,
  aiDeclareBlocks,
  canActivateAbility,
  canActivateLoyalty,
  canAttack,
  canCast,
  canPlayLand,
  castCard,
  cloneGame,
  confirmTarget,
  cancelPending,
  declareAttackers,
  declareBlockers,
  discardDown,
  endTurn,
  flipCoin,
  isPlaneswalker,
  keepHand,
  legalBlockers,
  legalTargets,
  livePlayers,
  needsTurnSkip,
  opponentsOf,
  passPriority,
  permKeywords,
  permanentStats,
  analysis,
  isPermanentCard,
  log,
  playLand,
  rollDie,
  stateBasedActions,
  takeMulligan,
} from "@mtg/rules";
import { aiBlockingSeat, aiNextAction, aiToAct } from "@mtg/rules";
import { isCreature, isInstant, isLand } from "@mtg/rules";
import { CardBack, CardView } from "./CardView";
import { useCardPeek } from "./CardPeek";
import { saveGame } from "../storage/save";
import { awardMatch } from "../meta/store";

interface Props {
  initial: GameState;
  onExit: () => void;
}

interface PermGroup {
  def: CardDef;
  perms: Permanent[];
}

interface MenuState {
  kind: "perm" | "seat";
  x: number;
  y: number;
  perm?: Permanent;
  seat?: PlayerId;
}

const DICE = [4, 6, 8, 10, 12, 20];

/** How many states Undo can walk back. */
const HISTORY_LIMIT = 12;

/** Identical lands sit in one pile so the table stays tidy. */
function groupPermanents(list: Permanent[]): PermGroup[] {
  const out: PermGroup[] = [];
  const piles = new Map<string, PermGroup>();
  for (const perm of list) {
    if (isLand(perm.def)) {
      const found = piles.get(perm.def.id);
      if (found) {
        found.perms.push(perm);
        continue;
      }
      const group = { def: perm.def, perms: [perm] };
      piles.set(perm.def.id, group);
      out.push(group);
      continue;
    }
    out.push({ def: perm.def, perms: [perm] });
  }
  return out;
}

function cardSize(count: number, active: boolean): "mini" | "field" {
  if (active) return "field";
  return count > 4 ? "mini" : "field";
}

export function GameView({ initial, onExit }: Props) {
  const { onPeek, onPeekEnd, clear: clearPeek, element: peekElement } = useCardPeek();
  const [state, setState] = useState<GameState>(initial);
  const [history, setHistory] = useState<GameState[]>([]);
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [atkSel, setAtkSel] = useState<string[]>([]);
  const [defenderPick, setDefenderPick] = useState<PlayerId | null>(null);
  /** Attacker uid to the ordered blockers the defender assigned to it. */
  const [blockAssign, setBlockAssign] = useState<Record<string, string[]>>({});
  /** True once the defending player has picked and the attacker orders damage. */
  const [blockOrdering, setBlockOrdering] = useState(false);
  /** Enemy planeswalker the attackers are hitting, instead of the player. */
  const [walkerPick, setWalkerPick] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [readyTurn, setReadyTurn] = useState(-1);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [diceOpen, setDiceOpen] = useState(false);
  const [diceFace, setDiceFace] = useState(20);
  const [diceRolled, setDiceRolled] = useState<number | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  /** Points and XP are given once for the finished game, never again. */
  const awardedRef = useRef(false);

  const activePlayer = state.players[state.active];
  const activeIsHuman = activePlayer.kind === "human";
  const humanSeats = state.players
    .map((p, i) => (p.kind === "human" ? i : -1))
    .filter((i) => i >= 0);
  const needReady =
    state.winner === null && activeIsHuman && humanSeats.length > 1 && readyTurn !== state.turn;

  const mulliganSeat = state.mulliganOpen.length ? state.mulliganOpen[0] : null;

  const pending =
    state.pending && state.players[state.pending.controller]?.kind === "human"
      ? state.pending
      : null;
  const targets = useMemo(() => {
    if (!pending || !pending.spec.target) return [] as TargetRef[];
    return legalTargets(state, pending.spec.target, pending.controller, pending.spec.restrict);
  }, [pending, state]);

  const isTargetable = (uid: string) =>
    targets.some((t) => t.kind === "permanent" && t.uid === uid);
  const isPlayerTargetable = (pid: PlayerId) =>
    targets.some((t) => t.kind === "player" && t.player === pid);

  const responderSeat =
    state.stack.length > 0 &&
    !state.pending &&
    state.priority !== state.active &&
    state.players[state.priority]?.kind === "human" &&
    state.players[state.priority].hand.some(
      (card) => isInstant(card) && canCast(state, state.priority, card).ok,
    )
      ? state.priority
      : null;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [state.log.length]);

  // Autosave after things settle, so the menu can offer to resume this game.
  useEffect(() => {
    if (state.players.length < 2) return;
    const timer = setTimeout(() => saveGame(state), 400);
    return () => clearTimeout(timer);
  }, [state]);

  // One award of points and XP for each finished game.
  useEffect(() => {
    if (state.winner === null || awardedRef.current) return;
    awardedRef.current = true;
    const seat = typeof state.winner === "number" ? state.winner : -1;
    awardMatch({ won: seat >= 0 && state.players[seat]?.kind === "human", mode: "local" });
  }, [state.winner, state.players]);

  useEffect(() => {
    setAtkSel([]);
    setBlockAssign({});
    setBlockOrdering(false);
    setWalkerPick(null);
    setSelectedCard(null);
    setDefenderPick(null);
    setMenu(null);
  }, [state.turn, state.step]);

  // Computer players act on a timer so people can follow the game.
  useEffect(() => {
    if (state.winner !== null || state.mulliganOpen.length > 0) return;
    if (needsTurnSkip(state)) {
      const timer = setTimeout(() => {
        const next = cloneGame(state);
        if (needsTurnSkip(next)) advanceStep(next);
        commit(next);
      }, 400);
      return () => clearTimeout(timer);
    }
    const blocker = aiBlockingSeat(state);
    const seat = aiToAct(state);
    if (blocker === null && seat === null) return;
    const timer = setTimeout(() => {
      if (state.winner !== null) return;
      const next = cloneGame(state);
      if (aiBlockingSeat(next) !== null) aiDeclareBlocks(next);
      else {
        const who = aiToAct(next);
        if (who !== null) aiNextAction(next, who);
      }
      commit(next);
    }, 550);
    return () => clearTimeout(timer);
  }, [state]);

  // People who cannot respond pass automatically.
  useEffect(() => {
    if (state.winner !== null || state.pending) return;
    if (state.stack.length === 0) return;
    const seat = state.priority;
    const p = state.players[seat];
    if (!p || p.kind !== "human") return;
    const canRespond = p.hand.some((card) => isInstant(card) && canCast(state, seat, card).ok);
    if (canRespond) return;
    const timer = setTimeout(() => {
      if (state.winner !== null || state.pending || state.stack.length === 0) return;
      if (state.players[state.priority].kind !== "human") return;
      const next = cloneGame(state);
      passPriority(next);
      commit(next);
    }, 600);
    return () => clearTimeout(timer);
  }, [state]);

  /** Keeps the old state for Undo, then shows the new one. */
  function commit(next: GameState) {
    setHistory((old) => [...old, state].slice(-HISTORY_LIMIT));
    setState(next);
  }

  function act(fn: (s: GameState) => { ok: boolean; error?: string } | void) {
    const next = cloneGame(state);
    const result = fn(next);
    if (result && !result.ok) {
      setMessage(result.error ?? "That action is not legal.");
      return;
    }
    setMessage("");
    commit(next);
  }

  /** True when a person is the one who must decide in this state. */
  function isHumanMoment(s: GameState): boolean {
    if (s.winner !== null) return true;
    if (s.mulliganOpen.length) return s.players[s.mulliganOpen[0]]?.kind === "human";
    if (s.pending) return s.players[s.pending.controller]?.kind === "human";
    return s.players[s.priority]?.kind === "human";
  }

  /**
   * Undo walks back past every computer move, then stops on the state just
   * before the last thing a person did.
   */
  function undo() {
    if (!history.length) return;
    const rest = [...history];
    let target: GameState | null = null;
    while (rest.length) {
      const candidate = rest.pop()!;
      target = candidate;
      if (isHumanMoment(candidate)) break;
    }
    if (!target) return;
    setMessage("");
    setMenu(null);
    setHistory(rest);
    setState(target);
  }

  /* ---------------- manual play (cards the engine cannot run) --------------- */

  /** Puts a card from the active player's hand onto the battlefield by hand. */
  function manualToBattlefield(cardId: string) {
    act((s) => {
      const p = s.players[s.active];
      const idx = p.hand.findIndex((c) => c.id === cardId);
      if (idx < 0) return { ok: false, error: "That card is not in your hand." };
      const [def] = p.hand.splice(idx, 1);
      const perm = {
        uid: `man${s.uidSeed++}`,
        def,
        controller: s.active,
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
        isToken: false,
        granted: [],
        loyalty: Number(def.loyalty ?? 0) || 0,
        staticP: 0,
        staticT: 0,
        loyaltyUsed: false,
      } as unknown as Permanent;
      p.battlefield.push(perm);
      if (isLand(def)) p.landPlayed = true;
      const you = /^you$/i.test(p.name);
      log(
        s,
        `${p.name} ${you ? "put" : "puts"} ${def.name} onto the battlefield by hand (manual).`,
        "action",
      );
      stateBasedActions(s);
      return { ok: true };
    });
  }

  /** Moves a permanent off the battlefield by hand. */
  function moveByHand(uid: string, to: "graveyard" | "exile" | "hand") {
    act((s) => {
      const owner = s.players.findIndex((p) => p.battlefield.some((x) => x.uid === uid));
      if (owner < 0) return { ok: false, error: "That permanent is not on the table." };
      const p = s.players[owner];
      const idx = p.battlefield.findIndex((x) => x.uid === uid);
      const [perm] = p.battlefield.splice(idx, 1);
      // Take it out of combat so no blocker points at a card that has left.
      for (const seat of s.players) {
        for (const other of seat.battlefield) {
          other.blockedBy = other.blockedBy.filter((b) => b !== uid);
          if (other.blocking === uid) other.blocking = null;
        }
      }
      if (to === "hand") p.hand.push(perm.def);
      else if (to === "exile") p.exile.push(perm.def);
      else p.graveyard.push(perm.def);
      const place = to === "hand" ? "hand" : to === "exile" ? "exile" : "graveyard";
      const you = /^you$/i.test(p.name);
      log(
        s,
        `${p.name} ${you ? "move" : "moves"} ${perm.def.name} to the ${place} by hand (manual).`,
        "action",
      );
      stateBasedActions(s);
      return { ok: true };
    });
    setMenu(null);
  }

  const opponentSeats = opponentsOf(state, state.active);
  const chosenDefender = defenderPick ?? opponentSeats[0] ?? null;

  function handlePermanentClick(perm: Permanent) {
    if (state.winner !== null) return;
    if (pending && isTargetable(perm.uid)) {
      act((s) => confirmTarget(s, { kind: "permanent", uid: perm.uid }));
      return;
    }
    if (state.step === "attackers" && perm.controller === state.active && canAttack(perm, state.active, state)) {
      setAtkSel((sel) =>
        sel.includes(perm.uid) ? sel.filter((u) => u !== perm.uid) : [...sel, perm.uid],
      );
      return;
    }
  }

  /* ---------------- blockers: the defender picks, the attacker orders --------- */

  /** Adds or removes one blocker for one attacker. A blocker serves one attacker. */
  function toggleBlock(attackerUid: string, blockerUid: string) {
    if (!legalBlockers(state, attackerUid).some((b) => b.uid === blockerUid)) return;
    setBlockAssign((old) => {
      const next: Record<string, string[]> = {};
      for (const [uid, list] of Object.entries(old)) {
        next[uid] = list.filter((b) => b !== blockerUid);
      }
      const current = old[attackerUid] ?? [];
      next[attackerUid] = current.includes(blockerUid)
        ? current.filter((b) => b !== blockerUid)
        : [...current, blockerUid];
      return next;
    });
  }

  /** Moves a blocker up or down in the damage order of one attacker. */
  function moveBlock(attackerUid: string, index: number, delta: number) {
    setBlockAssign((old) => {
      const list = [...(old[attackerUid] ?? [])];
      const to = index + delta;
      if (to < 0 || to >= list.length) return old;
      [list[index], list[to]] = [list[to], list[index]];
      return { ...old, [attackerUid]: list };
    });
  }

  function pairsOf(map: Record<string, string[]>) {
    const pairs: Array<{ blocker: string; attacker: string }> = [];
    for (const [attacker, list] of Object.entries(map)) {
      for (const blocker of list) pairs.push({ blocker, attacker });
    }
    return pairs;
  }

  /** Rule 509.2: an attacker facing two or more blockers gets an order first. */
  function confirmBlocks() {
    if (Object.values(blockAssign).some((list) => list.length > 1)) {
      setBlockOrdering(true);
      return;
    }
    sendBlocks(blockAssign);
  }

  function sendBlocks(map: Record<string, string[]>) {
    const pairs = pairsOf(map);
    const order: Record<string, string[]> = {};
    for (const [uid, list] of Object.entries(map)) if (list.length > 1) order[uid] = list;
    setBlockAssign({});
    setBlockOrdering(false);
    act((s) => declareBlockers(s, pairs, order));
  }

  function handlePlayerClick(pid: PlayerId) {
    if (pending && isPlayerTargetable(pid)) {
      act((s) => confirmTarget(s, { kind: "player", player: pid }));
    }
  }

  const selected =
    activeIsHuman && selectedCard
      ? activePlayer.hand.find((c) => (c.uid ?? c.id) === selectedCard)
      : undefined;
  const myPriority = state.priority === state.active && activeIsHuman;
  const stackTop = state.stack[state.stack.length - 1];
  const canPlaySelected = selected ? canPlayLand(state, state.active, selected) : null;
  const canCastSelected =
    selected && !isLand(selected) ? canCast(state, state.active, selected) : null;
  const attackers = state.players[state.active].battlefield.filter((p) => p.attacking);
  const defenderIsActiveHuman =
    state.defender !== null && state.players[state.defender].kind === "human";
  /** The defending person who must choose blocks, if there is one. */
  const blockingSeat =
    state.step === "blockers" &&
    state.defender !== null &&
    state.players[state.defender].kind === "human"
      ? state.defender
      : null;
  const walkersOf = (pid: PlayerId) =>
    state.players[pid].battlefield.filter((p) => isPlaneswalker(p.def));

  const opponentOrder = useMemo(() => {
    const n = state.players.length;
    return state.players
      .map((_, i) => i)
      .filter((i) => i !== state.active)
      .sort((a, b) => ((a - state.active + n) % n) - ((b - state.active + n) % n));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.players.length, state.active]);

  const discardNow = state.discard;

  const menuPerm = menu?.kind === "perm" ? menu.perm ?? null : null;
  const menuAbility = menuPerm ? analysis(menuPerm.def).activated : undefined;
  const menuLoyalty = menuPerm ? analysis(menuPerm.def).loyaltyAbilities ?? [] : [];
  const abilityCheck = menuPerm && menuAbility
    ? canActivateAbility(state, menuPerm.controller, menuPerm.uid)
    : null;
  const loyaltyCheck =
    menuPerm && menuLoyalty.length
      ? canActivateLoyalty(state, menuPerm.controller, menuPerm.uid, 0)
      : null;

  return (
    <div
      className="tabletop"
      onPointerDown={(e) => {
        const el = e.target as HTMLElement;
        if (!el.closest(".card") && !el.closest(".popover")) {
          clearPeek();
          setMenu(null);
        }
      }}
    >
      <div className="top-bar game-bar">
        <button className="ghost" onClick={onExit}>
          ← Menu
        </button>
        <button
          className="ghost small"
          onClick={undo}
          disabled={history.length === 0}
          title="Go back to your last action"
        >
          ↶ Undo
        </button>
        <div className="turn-info">
          <strong>Turn {state.turn}</strong>
          <span>{STEP_LABEL[state.step]}</span>
          <span>
            {activeIsHuman
              ? /^you$/i.test(activePlayer.name)
                ? "Your turn"
                : `${activePlayer.name}'s turn`
              : `${activePlayer.name} (computer)`}
          </span>
          <span>{livePlayers(state).length} players left</span>
        </div>
        <button
          className={`ghost small ${diceOpen ? "active" : ""}`}
          onClick={() => setDiceOpen((v) => !v)}
        >
          🎲 Dice
        </button>
      </div>

      {diceOpen && (
        <div className="dice-panel" onPointerDown={(e) => e.stopPropagation()}>
          <div className="dice-head">
            <strong>Roll a die</strong>
            <button className="ghost small" onClick={() => setDiceOpen(false)}>
              Close
            </button>
          </div>
          <div className="chips">
            {DICE.map((n) => (
              <button
                key={n}
                className={`chip ${diceFace === n ? "active" : ""}`}
                onClick={() => {
                  setDiceFace(n);
                  setDiceRolled(null);
                }}
              >
                d{n}
              </button>
            ))}
          </div>
          <div className="dice-body">
            <div className="dice-result">{diceRolled ?? "—"}</div>
            <div className="dice-actions">
              <button
                className="primary"
                onClick={() => {
                  const next = cloneGame(state);
                  const who = activeIsHuman ? state.active : humanSeats[0] ?? state.active;
                  const result = rollDie(next, who, diceFace);
                  next.logId = next.logId;
                  setDiceRolled(result);
                  setState(next);
                }}
              >
                Roll d{diceFace}
              </button>
              <button
                className="ghost small"
                onClick={() => {
                  const next = cloneGame(state);
                  const who = activeIsHuman ? state.active : humanSeats[0] ?? state.active;
                  const side = flipCoin(next, who);
                  setDiceRolled(null);
                  setMessage(side === "heads" ? "The coin shows heads." : "The coin shows tails.");
                  setState(next);
                }}
              >
                Flip a coin
              </button>
            </div>
          </div>
          <p className="hint">
            A d{diceFace} gives a number from 1 to {diceFace}. Every result is equally likely
            (rule 706.1).
          </p>
        </div>
      )}

      <div className={`felt ${state.players.length >= 6 ? "crowded" : ""}`}>
        <div className="opponents">
          {opponentOrder.map((seat) => (
            <SeatPanel
              key={seat}
              state={state}
              seat={seat}
              isActive={false}
              onCard={handlePermanentClick}
              onPlayer={handlePlayerClick}
              onMenu={(next) => setMenu(next)}
              targetPlayer={isPlayerTargetable(seat)}
              isTarget={isTargetable}
              selected={atkSel}
              onPeek={onPeek}
              onPeekEnd={onPeekEnd}
            />
          ))}
        </div>

        <div className="felt-center">
          <div className="stack-area">
            {state.stack.length === 0 ? (
              <span className="stack-empty">
                {state.winner !== null ? "Game over" : "The stack is empty"}
              </span>
            ) : (
              state.stack.map((item) => (
                <div className="stack-item" key={item.id}>
                  <span className="stack-owner">{state.players[item.controller].name}</span>
                  <span className="stack-name">{item.card.name}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <SeatPanel
          state={state}
          seat={state.active}
          isActive
          onCard={handlePermanentClick}
          onPlayer={handlePlayerClick}
          onMenu={(next) => setMenu(next)}
          targetPlayer={isPlayerTargetable(state.active)}
          isTarget={isTargetable}
          selected={atkSel}
          onPeek={onPeek}
          onPeekEnd={onPeekEnd}
        />
      </div>

      <div className="play-bar">
        {(pending ||
          discardNow ||
          (state.step === "blockers" && defenderIsActiveHuman) ||
          message ||
          state.winner !== null) && (
          <div className={`status-strip ${state.winner !== null ? "winner" : ""}`}>
            {discardNow && (
              <span className="status-text">
                <strong>Discard {discardNow.count} card(s):</strong> tap them in your hand.
              </span>
            )}
            {pending && (
              <span className="status-text">
                <strong>{state.players[pending.controller].name}:</strong> {pending.prompt}
              </span>
            )}
            {pending && (
              <button className="ghost small" onClick={() => act((s) => cancelPending(s))}>
                Cancel
              </button>
            )}

            {blockingSeat !== null && (
              <span className="status-text">
                <strong>{state.players[blockingSeat].name}:</strong> declare blockers in the panel
                below.
              </span>
            )}

            {message && <span className="status-text error">{message}</span>}

            {state.winner !== null && (
              <>
                <strong className="status-text">
                  {state.winner === "draw"
                    ? "The game is a draw."
                    : `${state.players[state.winner].name} wins!`}
                </strong>
                <button className="primary" onClick={onExit}>
                  Back to menu
                </button>
              </>
            )}
          </div>
        )}

        {blockingSeat !== null && !needReady && (
          <div className="block-panel" onPointerDown={(e) => e.stopPropagation()}>
            <div className="block-head">
              <strong>
                {blockOrdering
                  ? `${state.players[state.active].name}: order the blockers`
                  : `${state.players[blockingSeat].name}: choose blockers`}
              </strong>
              <span className="hint">
                {blockOrdering
                  ? "Damage goes to the first blocker, then the next. Move them with the arrows."
                  : "Tap a creature to block an attacker. One creature blocks one attacker; two can block the same one."}
              </span>
            </div>

            {attackers.map((atk) => {
              const assigned = blockAssign[atk.uid] ?? [];
              if (blockOrdering && assigned.length < 2) return null;
              const legal = blockOrdering ? [] : legalBlockers(state, atk.uid);
              const stats = permanentStats(atk);
              const words = permKeywords(atk);
              return (
                <div className="block-row" key={atk.uid}>
                  <div className="block-attacker">
                    <span className="block-name">{atk.def.name}</span>
                    <span className="hint">
                      {stats.power}/{stats.toughness}
                      {words.includes("menace") ? " · menace" : ""}
                      {words.includes("flying") ? " · flying" : ""}
                      {words.includes("trample") ? " · trample" : ""}
                    </span>
                  </div>
                  {blockOrdering ? (
                    <div className="block-order">
                      {assigned.map((uid, index) => {
                        const blocker = state.players[blockingSeat].battlefield.find(
                          (x) => x.uid === uid,
                        );
                        return (
                          <span className="order-item" key={uid}>
                            <span className="order-index">{index + 1}</span>
                            <span>{blocker?.def.name ?? "blocker"}</span>
                            <button
                              className="ghost small"
                              title="Damage this one earlier"
                              disabled={index === 0}
                              onClick={() => moveBlock(atk.uid, index, -1)}
                            >
                              ↑
                            </button>
                            <button
                              className="ghost small"
                              title="Damage this one later"
                              disabled={index === assigned.length - 1}
                              onClick={() => moveBlock(atk.uid, index, 1)}
                            >
                              ↓
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="chips">
                      {legal.length === 0 && <span className="hint">no legal blocker</span>}
                      {legal.map((blocker) => {
                        const on = assigned.includes(blocker.uid);
                        const bs = permanentStats(blocker);
                        return (
                          <button
                            key={blocker.uid}
                            className={`chip ${on ? "active" : ""}`}
                            onClick={() => toggleBlock(atk.uid, blocker.uid)}
                          >
                            {blocker.def.name} {bs.power}/{bs.toughness}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="buttons">
              {blockOrdering ? (
                <>
                  <button className="primary" onClick={() => sendBlocks(blockAssign)}>
                    Apply blocks and damage
                  </button>
                  <button className="ghost" onClick={() => setBlockOrdering(false)}>
                    Back to blocks
                  </button>
                </>
              ) : (
                <>
                  <button className="primary" onClick={confirmBlocks}>
                    Confirm blocks (
                    {Object.values(blockAssign).reduce((n, list) => n + list.length, 0)})
                  </button>
                  <button className="ghost" onClick={() => sendBlocks({})}>
                    No blocks
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="hand">
          {activeIsHuman &&
            activePlayer.hand.map((card) => {
              const uid = card.uid ?? card.id;
              return (
                <CardView
                  key={uid}
                  def={card}
                  size="hcard"
                  selected={selectedCard === uid}
                  onClick={() => {
                    clearPeek();
                    if (discardNow) {
                      act((s) => discardDown(s, discardNow.player, [uid]));
                      return;
                    }
                    setSelectedCard(selectedCard === uid ? null : uid);
                  }}
                  onPeek={onPeek}
                  onPeekEnd={onPeekEnd}
                />
              );
            })}
          {!activeIsHuman && (
            <div className="hint waiting">
              {activePlayer.name} is playing… {activePlayer.hand.length} cards in hand.
            </div>
          )}
        </div>

        <div className="controls">
          {responderSeat !== null && (
            <div className="response-bar">
              <div className="action-title">
                {state.players[responderSeat].name}: you may respond
              </div>
              <div className="chips">
                {state.players[responderSeat].hand
                  .filter((card) => isInstant(card) && canCast(state, responderSeat, card).ok)
                  .map((card) => (
                    <button
                      key={card.uid ?? card.id}
                      className="chip"
                      onClick={() => act((s) => castCard(s, responderSeat, card.id))}
                    >
                      {card.name} {card.mana_cost}
                    </button>
                  ))}
                <button className="chip" onClick={() => act((s) => passPriority(s))}>
                  Pass
                </button>
              </div>
            </div>
          )}

          {selected && (
            <div className="action-box">
              <div className="action-title">
                {selected.name} <span className="cost">{selected.mana_cost}</span>
              </div>
              <div className="action-text">{selected.oracle_text || "No rules text."}</div>
              {isLand(selected) ? (
                <button
                  className="primary"
                  disabled={!canPlaySelected?.ok}
                  onClick={() => act((s) => playLand(s, state.active, selected.id))}
                >
                  Play land
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={!canCastSelected?.ok}
                  onClick={() => act((s) => castCard(s, state.active, selected.id))}
                >
                  Cast {selected.mana_cost}
                </button>
              )}
              {isLand(selected) && !canPlaySelected?.ok && (
                <span className="hint">{canPlaySelected?.error}</span>
              )}
              {!isLand(selected) && !canCastSelected?.ok && (
                <span className="hint">{canCastSelected?.error}</span>
              )}
              <div className="mtg-manual-row">
                {isPermanentCard(selected) && (
                  <button
                    className="ghost small"
                    onClick={() => manualToBattlefield(selected.id)}
                  >
                    {isLand(selected) ? "Play land by hand" : "Put on the table by hand"}
                  </button>
                )}
                {!analysis(selected).automated && (
                  <span className="hint manual-hint">
                    Manual card: the engine will not apply its rules text.
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="buttons">
            {myPriority && !needReady && state.stack.length > 0 && !pending && (
              <button className="primary" onClick={() => act((s) => passPriority(s))}>
                Pass priority {stackTop ? `(${stackTop.card.name})` : ""}
              </button>
            )}

            {myPriority && !needReady && state.stack.length === 0 && (
              <>
                {state.step === "main1" && (
                  <button className="ghost" onClick={() => act((s) => advanceStep(s))}>
                    To combat
                  </button>
                )}
                {state.step === "attackers" && (
                  <>
                    {opponentSeats.map((pid) => (
                      <button
                        key={pid}
                        className={`chip ${chosenDefender === pid && !walkerPick ? "active" : ""}`}
                        onClick={() => {
                          setDefenderPick(pid);
                          setWalkerPick(null);
                        }}
                      >
                        Attack {state.players[pid].name}
                      </button>
                    ))}
                    {chosenDefender !== null &&
                      walkersOf(chosenDefender).map((walker) => (
                        <button
                          key={walker.uid}
                          className={`chip ${walkerPick === walker.uid ? "active" : ""}`}
                          onClick={() =>
                            setWalkerPick(walkerPick === walker.uid ? null : walker.uid)
                          }
                        >
                          Attack {walker.def.name} (◈ {walker.loyalty ?? 0})
                        </button>
                      ))}
                    <button
                      className="primary"
                      disabled={chosenDefender === null}
                      onClick={() => {
                        const picks = atkSel;
                        const target = chosenDefender;
                        const walker = walkerPick;
                        setAtkSel([]);
                        setWalkerPick(null);
                        if (target !== null)
                          act((s) => declareAttackers(s, picks, target, walker ?? undefined));
                      }}
                    >
                      Declare attackers ({atkSel.length})
                    </button>
                    <button
                      className="ghost"
                      onClick={() =>
                        act((s) => {
                          const target = chosenDefender ?? state.active;
                          declareAttackers(s, [], target);
                        })
                      }
                    >
                      No attacks
                    </button>
                  </>
                )}
                {(state.step === "main2" || state.step === "main1") && (
                  <button className="ghost" onClick={() => act((s) => endTurn(s))}>
                    End turn
                  </button>
                )}
              </>
            )}

            {!myPriority && state.stack.length === 0 && !defenderIsActiveHuman && (
              <span className="hint">
                {state.winner !== null
                  ? "The game is over."
                  : activeIsHuman
                    ? "Waiting…"
                    : "Computer is thinking…"}
              </span>
            )}
          </div>
        </div>
      </div>

      <aside className="side-panel">
        <div className="log" ref={logRef}>
          {state.log.map((entry) => (
            <div key={entry.id} className={`log-line ${entry.kind}`}>
              {entry.text}
            </div>
          ))}
        </div>

        <div className="combat-summary">
          <div>
            <strong>Attackers:</strong>{" "}
            {attackers.length ? attackers.map((p) => p.def.name).join(", ") : "none"}
          </div>
          <div>
            <strong>Defender:</strong>{" "}
            {state.defender !== null ? state.players[state.defender].name : "none"}
          </div>
        </div>
      </aside>

      {menu && (
        <div
          className="popover"
          style={{
            left: Math.min(menu.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 220),
            top: Math.min(menu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 220),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {menu.kind === "perm" && menu.perm && (
            <>
              <div className="popover-title">{menu.perm.def.name}</div>
              <button
                className="ghost small"
                onClick={() =>
                  act((s) => {
                    addCounter(s, menu.perm!.uid, "plus", 1);
                  })
                }
              >
                +1/+1 counter
              </button>
              <button
                className="ghost small"
                onClick={() =>
                  act((s) => {
                    addCounter(s, menu.perm!.uid, "minus", 1);
                  })
                }
              >
                −1/−1 counter
              </button>
              <button
                className="ghost small"
                onClick={() =>
                  act((s) => {
                    addCounter(s, menu.perm!.uid, "plus", -1);
                  })
                }
              >
                Remove +1/+1
              </button>
              <button
                className="ghost small"
                onClick={() =>
                  act((s) => {
                    addCounter(s, menu.perm!.uid, "minus", -1);
                  })
                }
              >
                Remove −1/−1
              </button>
              {menuPerm && menuAbility && (
                <>
                  <div className="popover-label">Activated ability</div>
                  <button
                    className="ghost small"
                    disabled={!abilityCheck?.ok}
                    onClick={() => {
                      const perm = menuPerm;
                      setMenu(null);
                      act((s) => activateAbility(s, perm.controller, perm.uid));
                    }}
                  >
                    {menuAbility.text}
                  </button>
                  {abilityCheck && !abilityCheck.ok && (
                    <span className="hint">{abilityCheck.error}</span>
                  )}
                </>
              )}
              {menuPerm && menuLoyalty.length > 0 && (
                <>
                  <div className="popover-label">
                    Loyalty {menuPerm.loyalty ?? 0} · one ability each turn
                  </div>
                  {menuLoyalty.map((entry, index) => {
                    const check = canActivateLoyalty(
                      state,
                      menuPerm.controller,
                      menuPerm.uid,
                      index,
                    );
                    return (
                      <button
                        key={index}
                        className="ghost small"
                        disabled={!check.ok}
                        onClick={() => {
                          const perm = menuPerm;
                          setMenu(null);
                          act((s) => activateLoyalty(s, perm.controller, perm.uid, index));
                        }}
                      >
                        {entry.text}
                      </button>
                    );
                  })}
                  {loyaltyCheck && !loyaltyCheck.ok && (
                    <span className="hint">{loyaltyCheck.error}</span>
                  )}
                </>
              )}
              <div className="popover-label">By hand</div>
              <button
                className="ghost small"
                onClick={() => moveByHand(menu.perm!.uid, "graveyard")}
              >
                To graveyard
              </button>
              <button className="ghost small" onClick={() => moveByHand(menu.perm!.uid, "exile")}>
                To exile
              </button>
              <button className="ghost small" onClick={() => moveByHand(menu.perm!.uid, "hand")}>
                To owner's hand
              </button>
            </>
          )}
          {menu.kind === "seat" && menu.seat !== undefined && (
            <>
              <div className="popover-title">{state.players[menu.seat].name}</div>
              <button
                className="ghost small"
                onClick={() => act((s) => addPlayerCounter(s, menu.seat!, "poison", 1))}
              >
                Add a poison counter
              </button>
              <button
                className="ghost small"
                onClick={() => act((s) => addPlayerCounter(s, menu.seat!, "poison", -1))}
              >
                Remove a poison counter
              </button>
            </>
          )}
        </div>
      )}

      {needReady && state.mulliganOpen.length === 0 && (
        <div className="overlay">
          <div className="overlay-card">
            <p className="kicker">Pass the device</p>
            <h2>{activePlayer.name}</h2>
            <p className="hint">
              Turn {state.turn} · {STEP_LABEL[state.step]}
              {activePlayer.hand.length ? ` · ${activePlayer.hand.length} cards in hand` : ""}
            </p>
            <button className="primary big" onClick={() => setReadyTurn(state.turn)}>
              I am {activePlayer.name} — ready
            </button>
          </div>
        </div>
      )}

      {mulliganSeat !== null && (
        <div className="overlay">
          <div className="overlay-card mulligan">
            <p className="kicker">Opening hand</p>
            <h2>{state.players[mulliganSeat].name}</h2>
            <p className="hint">
              Rule 103.5: you may keep this hand or take a mulligan. A mulligan draws seven new
              cards and puts{" "}
              {state.players.length > 2 ? "the first one back for free" : "one on the bottom"}.
            </p>
            <div className="mulligan-hand">
              {state.players[mulliganSeat].hand.map((card) => (
                <CardView
                  key={card.uid ?? card.id}
                  def={card}
                  size="small"
                  onPeek={onPeek}
                  onPeekEnd={onPeekEnd}
                />
              ))}
            </div>
            <div className="buttons">
              <button className="primary big" onClick={() => act((s) => keepHand(s, mulliganSeat))}>
                Keep this hand
              </button>
              <button className="ghost" onClick={() => act((s) => takeMulligan(s, mulliganSeat))}>
                Mulligan ({state.players[mulliganSeat].mulligans + 1})
              </button>
            </div>
          </div>
        </div>
      )}

      {peekElement}
    </div>
  );
}

function SeatPanel({
  state,
  seat,
  isActive,
  onCard,
  onPlayer,
  onMenu,
  targetPlayer,
  isTarget,
  selected,
  onPeek,
  onPeekEnd,
}: {
  state: GameState;
  seat: PlayerId;
  isActive: boolean;
  onCard: (perm: Permanent) => void;
  onPlayer: (pid: PlayerId) => void;
  onMenu: (next: MenuState) => void;
  targetPlayer: boolean;
  isTarget: (uid: string) => boolean;
  selected: string[];
  onPeek: (def: CardDef, ev: ReactPointerEvent) => void;
  onPeekEnd: () => void;
}) {
  const p = state.players[seat];
  const groups = groupPermanents(p.battlefield);
  const size = cardSize(p.battlefield.length, isActive);

  return (
    <div
      className={`seat ${isActive ? "is-active" : ""} ${p.eliminated ? "out" : ""} ${
        state.priority === seat ? "has-priority" : ""
      }`}
    >
      <div className="seat-head">
        <span className={`seat-name ${targetPlayer ? "targetable" : ""}`} onClick={() => onPlayer(seat)}>
          {p.name}
        </span>
        <span className="seat-kind">{p.kind === "ai" ? "Computer" : "Player"}</span>
        <span className="seat-life">{p.life}</span>
        {p.poison > 0 && <span className="seat-poison" title="poison counters">☠ {p.poison}</span>}
        <button
          className="seat-menu"
          title="Counters and marks"
          onClick={(e) => {
            e.stopPropagation();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            onMenu({ kind: "seat", seat, x: r.left, y: r.bottom + 6 });
          }}
        >
          •••
        </button>
        <span className="seat-counts">
          hand {p.hand.length} · lib {p.library.length} · gy {p.graveyard.length}
        </span>
        {p.eliminated && <span className="seat-out">out</span>}
      </div>

      <div className={`seat-field ${size}`}>
        {groups.map((group) => {
          const lead = group.perms.find((x) => !x.tapped) ?? group.perms[0];
          const allTapped = group.perms.every((x) => x.tapped);
          const blockedBy = group.perms.reduce((n, x) => n + x.blockedBy.length, 0);
          return (
            <div className="perm" key={lead.uid}>
              <CardView
                def={group.def}
                size={size}
                tapped={allTapped}
                selected={group.perms.some((x) => selected.includes(x.uid))}
                targetable={group.perms.some((x) => isTarget(x.uid))}
                attacking={group.perms.some((x) => x.attacking)}
                power={isCreature(group.def) ? permanentStats(lead).power : undefined}
                toughness={isCreature(group.def) ? permanentStats(lead).toughness : undefined}
                damage={lead.damage}
                badges={permKeywords(lead).filter((k) =>
                  [
                    "flying",
                    "reach",
                    "trample",
                    "deathtouch",
                    "lifelink",
                    "first strike",
                    "double strike",
                    "vigilance",
                    "haste",
                    "menace",
                    "defender",
                    "indestructible",
                    "hexproof",
                  ].includes(k),
                )}
                badge={
                  group.perms.length > 1
                    ? `×${group.perms.length}`
                    : !analysis(group.def).automated
                      ? "manual"
                      : blockedBy > 0
                        ? "blocking"
                        : lead.attacking
                          ? "attacking"
                          : lead.summoningSick && isCreature(lead.def)
                            ? "summoning"
                            : undefined
                }
                onClick={() => onCard(lead)}
                onPeek={onPeek}
                onPeekEnd={onPeekEnd}
              />
              {isPlaneswalker(group.def) && (
                <div className="loyalty-badge" title="loyalty counters">
                  ◈ {lead.loyalty ?? 0}
                </div>
              )}
              {(lead.plus > 0 || lead.minus > 0) && (
                <div className="counter-badges">
                  {lead.plus > 0 && <span className="counter plus">+{lead.plus}/+{lead.plus}</span>}
                  {lead.minus > 0 && <span className="counter minus">−{lead.minus}/−{lead.minus}</span>}
                </div>
              )}
              <button
                className="perm-menu"
                title="Counters"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  onMenu({ kind: "perm", perm: lead, x: r.left, y: r.bottom + 6 });
                }}
              >
                ••
              </button>
            </div>
          );
        })}
        {!p.battlefield.length && <span className="hint">no permanents</span>}
        {p.hand.length > 0 && <CardBack count={p.hand.length} />}
      </div>
    </div>
  );
}
