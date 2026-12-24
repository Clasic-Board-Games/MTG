import { useEffect, useState, type CSSProperties } from "react";
import {
  STEP_LABEL,
  analysis,
  canActivateAbility,
  canActivateLoyalty,
  canAttack,
  canCast,
  isCreature,
  isLand,
  isPlaneswalker,
  legalBlockers,
  legalTargets,
  permanentStats,
  type GameState,
  type Permanent,
  type TargetRef,
} from "@mtg/rules";
import type { ActionMessage, ChatLine, SeatView, SeatsPayload } from "../net/client";
import type { Player } from "../auth";
import { CardView } from "../ui/CardView";
import { gameLook, onLooksChange, wantLooks } from "../cosmetics";

/** A Spellwake sleeve from the launcher Locker (Dragonfire, Grove Ward, Foil Stars): the backs of that player's hand. */
function sleeveStyle(playerId: string | null | undefined): CSSProperties | undefined {
  const g = gameLook(playerId);
  if (!g || g.a.length < 2) return undefined;
  const [bg, fg] = g.a.map(String);
  return { background: `radial-gradient(circle at 50% 45%, ${fg} 0 18%, transparent 20%), repeating-linear-gradient(45deg, ${bg} 0 4px, color-mix(in srgb, ${bg} 80%, ${fg}) 4px 6px)`, borderColor: fg };
}
function Sleeves({ playerId, count }: { playerId: string | null | undefined; count: number }) {
  const st = sleeveStyle(playerId);
  if (!st || count <= 0) return null;
  return (
    <span className="online-sleeves" title={`${gameLook(playerId)?.name ?? "Sleeves"}`} aria-hidden="true">
      {Array.from({ length: Math.min(count, 5) }, (_, k) => <i key={k} style={st} />)}
    </span>
  );
}
import { ChatBox } from "./ChatBox";
import { Rank } from "./Rank";
import { turnAlerts } from "../launcher-turn";

interface Props {
  me: Player;
  view: SeatView;
  seats: SeatsPayload;
  chat: ChatLine[];
  onAction: (action: ActionMessage) => void;
  onChat: (text: string) => void;
  onLeave: () => void;
}

function targetLabel(s: GameState, ref: TargetRef): string {
  if (ref.kind === "player") return s.players[ref.player]?.name ?? "Player";
  if (ref.kind === "spell") {
    const item = s.stack.find((entry) => entry.id === ref.stackId);
    return item ? item.card.name : "Spell on the stack";
  }
  const perm = s.players.flatMap((player) => player.battlefield).find((p) => p.uid === ref.uid);
  return perm ? `${perm.def.name} (${s.players[perm.controller]?.name ?? "?"})` : "Permanent";
}

function permBadges(perm: Permanent): string[] {
  const badges: string[] = [];
  if (perm.tapped) badges.push("tapped");
  if (perm.attacking) badges.push("attacking");
  if (perm.blocking) badges.push("blocking");
  if (perm.plus) badges.push(`+${perm.plus}/+${perm.plus}`);
  if (perm.minus) badges.push(`-${perm.minus}/-${perm.minus}`);
  if (!isCreature(perm.def)) badges.push("noncreature");
  return badges;
}

/** One seat's view of the live table, with the actions the server accepts. */
export function TableScreen({ me, view, seats, chat, onAction, onChat, onLeave }: Props) {
  // Locker looks: redraw when the launcher answers.
  const [, bumpLooks] = useState(0);
  useEffect(() => { const off = onLooksChange(() => bumpLooks((n) => n + 1)); return () => { off(); }; }, []);
  const seatIds = seats.seats.map((seat) => (seat.bot ? null : seat.playerId));
  useEffect(() => { wantLooks(seatIds); }, [seatIds.join(",")]);
  const s = view.game;
  const you = view.you;
  const current = s.players[you];
  const myTurn = s.active === you;
  const myPriority = s.priority === you;
  const mulligan = s.mulliganOpen.includes(you);
  const discard = s.discard?.player === you ? s.discard : null;
  const pending = s.pending && s.pending.controller === you ? s.pending : null;
  const targets =
    pending && pending.spec.target
      ? legalTargets(s, pending.spec.target, you, pending.spec.restrict)
      : [];

  const [attackers, setAttackers] = useState<string[]>([]);
  const [defender, setDefender] = useState<number | null>(null);
  const [walkerUid, setWalkerUid] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<Record<string, string>>({});
  const [discardIds, setDiscardIds] = useState<string[]>([]);
  const [showChat, setShowChat] = useState(false);
  const [menu, setMenu] = useState<
    { kind: "perm"; uid: string } | { kind: "seat"; index: number } | null
  >(null);
  const [devName, setDevName] = useState("");

  useEffect(() => {
    setAttackers([]);
    setBlocks({});
    setDiscardIds([]);
    setMenu(null);
  }, [s.turn, s.step, s.active, s.defender]);

  // Turn alerts: the launcher plays the your-turn chime when a new turn starts.
  const activeName = s.players[s.active]?.name ?? "";
  useEffect(() => {
    turnAlerts.report(s.winner === null && activeName ? { key: `${s.turn}:${s.active}`, isMe: s.active === you, name: activeName } : null);
  }, [s.turn, s.active, s.winner, you, activeName]);
  useEffect(() => () => turnAlerts.report(null), []);

  const attackerStep = s.step === "attackers" && myTurn;
  const blockerStep = s.step === "blockers" && s.defender === you;
  const attackable = current.battlefield.filter((perm) => canAttack(perm, you, s));
  const incoming = s.defender === you && s.active !== null
    ? s.players[s.active].battlefield.filter((perm) => perm.attacking)
    : [];

  function toggleAttacker(uid: string) {
    setAttackers((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  }

  function sendAttack() {
    const target = defender ?? s.players.findIndex((p, i) => i !== you && !p.eliminated);
    if (target < 0) return;
    onAction({ t: "attack", uids: attackers, defender: target, walker: walkerUid ?? undefined });
    setAttackers([]);
    setWalkerUid(null);
  }

  function sendBlocks() {
    const pairs = Object.entries(blocks)
      .filter(([, blocker]) => Boolean(blocker))
      .map(([attacker, blocker]) => ({ attacker, blocker }));
    onAction({ t: "blocks", pairs });
    setBlocks({});
  }

  function playHandCard(cardId: string, isLandCard: boolean) {
    onAction(isLandCard ? { t: "land", id: cardId } : { t: "cast", id: cardId });
  }

  const hand = current.hand;
  const lastLog = s.log.slice(-5);

  // Any permanent, from any seat, for the counter and ability menu.
  const everyPerm = s.players.flatMap((player, seat) =>
    player.battlefield.map((perm) => ({ perm, seat })),
  );
  const menuEntry = menu?.kind === "perm" ? everyPerm.find((e) => e.perm.uid === menu.uid) : null;
  const menuAbility = menuEntry ? analysis(menuEntry.perm.def).activated : undefined;
  const menuLoyalty = menuEntry ? analysis(menuEntry.perm.def).loyaltyAbilities ?? [] : [];
  const abilityCheck =
    menuEntry && menuAbility && menuEntry.perm.controller === you
      ? canActivateAbility(s, you, menuEntry.perm.uid)
      : null;
  const enemyWalkers = s.players.flatMap((player, seat) =>
    seat === you
      ? []
      : player.battlefield
          .filter((perm) => isPlaneswalker(perm.def))
          .map((perm) => ({ perm, seat })),
  );

  return (
    <div className="online-table">
      <div className="online-table-top">
        <div className="online-table-status">
          <strong>{myTurn ? "Your turn" : `${s.players[s.active]?.name ?? "?"} is playing`}</strong>
          <span>
            Turn {s.turn} · {STEP_LABEL[s.step as keyof typeof STEP_LABEL] ?? s.step}
            {s.winner !== null ? " · game over" : ""}
          </span>
        </div>
        <div className="online-actions">
          {/* A mulligan prompt does not wait for priority: every seat keeps its own hand. */}
          {mulligan && (
            <>
              <button className="online-btn gold small" onClick={() => onAction({ t: "keep" })}>
                Keep hand
              </button>
              <button className="online-btn small" onClick={() => onAction({ t: "mulligan" })}>
                Mulligan ({current.mulligans})
              </button>
            </>
          )}
          {myPriority && s.stack.length > 0 && !pending && (
            <button className="online-btn small" onClick={() => onAction({ t: "pass" })}>
              Pass priority
            </button>
          )}
          {myTurn && myPriority && s.stack.length === 0 && !pending && !mulligan && (
            <button className="online-btn small" onClick={() => onAction({ t: "advance" })}>
              Next step
            </button>
          )}
          {myTurn && myPriority && s.stack.length === 0 && !pending && !mulligan && (
            <button className="online-btn small" onClick={() => onAction({ t: "end" })}>
              End turn
            </button>
          )}
          <button className="online-btn small" onClick={() => onAction({ t: "dice", sides: 20 })}>
            Roll d20
          </button>
          <button className="online-btn small" onClick={() => onAction({ t: "coin" })}>
            Flip coin
          </button>
          <button className="online-btn small" onClick={() => setShowChat((v) => !v)}>
            Chat
          </button>
          <button className="online-btn small" onClick={onLeave}>
            Leave
          </button>
        </div>
      </div>

      {/* Dev builds only: drop any card on your battlefield to test a rule. */}
      {import.meta.env.DEV && (
        <div className="online-target-bar online-dev-bar">
          <span className="online-menu-label">Dev</span>
          <input
            className="online-input small"
            placeholder="Card name, e.g. Ajani, Caller of the Pride"
            value={devName}
            onChange={(e) => setDevName(e.target.value)}
            aria-label="Card to place"
          />
          <button
            className="online-btn small"
            disabled={!devName.trim()}
            onClick={() => onAction({ t: "devplace", name: devName.trim() })}
          >
            Put on my battlefield
          </button>
        </div>
      )}

      {pending && (
        <div className="online-target-bar">
          <span>{pending.prompt || "Choose a target"}</span>
          {targets.map((ref) => (
            <button
              key={JSON.stringify(ref)}
              className="online-btn gold small"
              onClick={() => onAction({ t: "target", target: ref })}
            >
              {targetLabel(s, ref)}
            </button>
          ))}
          {targets.length === 0 && <span className="online-hint">No legal target.</span>}
        </div>
      )}

      {discard && (
        <div className="online-target-bar">
          <span>
            Discard down to seven: pick {discard.count}{" "}
            {discard.count === 1 ? "card" : "cards"}
          </span>
          <button
            className="online-btn gold small"
            disabled={discardIds.length !== discard.count}
            onClick={() => {
              onAction({ t: "discard", ids: discardIds });
              setDiscardIds([]);
            }}
          >
            Discard
          </button>
        </div>
      )}

      {attackerStep && (
        <div className="online-target-bar">
          <span>Attackers: pick creatures, then a defender</span>
          {attackable.map((perm) => (
            <label className="online-check" key={perm.uid}>
              <input
                type="checkbox"
                checked={attackers.includes(perm.uid)}
                onChange={() => toggleAttacker(perm.uid)}
              />
              {perm.def.name}
            </label>
          ))}
          <select
            className="online-input small"
            value={defender ?? ""}
            onChange={(e) => setDefender(e.target.value ? Number(e.target.value) : null)}
            aria-label="Defender"
          >
            <option value="">Defender…</option>
            {s.players.map((player, i) =>
              i !== you && !player.eliminated ? (
                <option key={i} value={i}>
                  {player.name}
                </option>
              ) : null,
            )}
          </select>
          {enemyWalkers.length > 0 && (
            <select
              className="online-input small"
              value={walkerUid ?? ""}
              onChange={(e) => {
                const uid = e.target.value || null;
                setWalkerUid(uid);
                const walker = enemyWalkers.find((entry) => entry.perm.uid === uid);
                if (walker) setDefender(walker.seat);
              }}
              aria-label="Attack a planeswalker"
            >
              <option value="">Hit the player</option>
              {enemyWalkers.map(({ perm, seat }) => (
                <option key={perm.uid} value={perm.uid}>
                  {perm.def.name} · {s.players[seat].name} (loyalty {perm.loyalty ?? 0})
                </option>
              ))}
            </select>
          )}
          <button className="online-btn gold small" onClick={sendAttack} disabled={attackers.length === 0}>
            Attack
          </button>
        </div>
      )}

      {blockerStep && (
        <div className="online-target-bar">
          <span>Blocks: choose blockers for each attacker</span>
          {incoming.map((attacker) => (
            <label className="online-block-row" key={attacker.uid}>
              <span>{attacker.def.name}</span>
              <select
                className="online-input small"
                value={blocks[attacker.uid] ?? ""}
                onChange={(e) =>
                  setBlocks((prev) => ({ ...prev, [attacker.uid]: e.target.value }))
                }
                aria-label={`Blocker for ${attacker.def.name}`}
              >
                <option value="">No block</option>
                {legalBlockers(s, attacker.uid).map((perm) => (
                  <option key={perm.uid} value={perm.uid}>
                    {perm.def.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {incoming.length === 0 && <span className="online-hint">No attackers.</span>}
          <button className="online-btn gold small" onClick={sendBlocks}>
            Confirm blocks
          </button>
        </div>
      )}

      {menu && (
        <div className="online-perm-menu">
          {menu.kind === "perm" && menuEntry && (
            <>
              <strong>{menuEntry.perm.def.name}</strong>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "counter", uid: menuEntry.perm.uid, kind: "plus", n: 1 })}
              >
                +1/+1 counter
              </button>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "counter", uid: menuEntry.perm.uid, kind: "minus", n: 1 })}
              >
                −1/−1 counter
              </button>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "counter", uid: menuEntry.perm.uid, kind: "plus", n: -1 })}
              >
                Remove +1/+1
              </button>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "counter", uid: menuEntry.perm.uid, kind: "minus", n: -1 })}
              >
                Remove −1/−1
              </button>
              {menuAbility && (
                <>
                  <span className="online-menu-label">Activated ability</span>
                  <button
                    className="online-btn gold small"
                    disabled={!abilityCheck?.ok}
                    title={abilityCheck?.error ?? menuAbility.text}
                    onClick={() => {
                      const uid = menuEntry.perm.uid;
                      setMenu(null);
                      onAction({ t: "ability", uid });
                    }}
                  >
                    {menuAbility.text}
                  </button>
                  {abilityCheck && !abilityCheck.ok && (
                    <span className="online-hint">{abilityCheck.error}</span>
                  )}
                </>
              )}
              {menuLoyalty.length > 0 && (
                <>
                  <span className="online-menu-label">
                    Loyalty {menuEntry.perm.loyalty ?? 0} · one ability each turn
                  </span>
                  {menuLoyalty.map((entry, index) => {
                    const check = canActivateLoyalty(s, you, menuEntry.perm.uid, index);
                    return (
                      <button
                        key={index}
                        className="online-btn gold small"
                        disabled={!check.ok}
                        title={check.error ?? entry.text}
                        onClick={() => {
                          const uid = menuEntry.perm.uid;
                          setMenu(null);
                          onAction({ t: "loyalty", uid, index });
                        }}
                      >
                        {entry.text}
                      </button>
                    );
                  })}
                </>
              )}
              <button className="online-btn small" onClick={() => setMenu(null)}>
                Close
              </button>
            </>
          )}
          {menu.kind === "seat" && (
            <>
              <strong>{s.players[menu.index].name}</strong>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "poison", player: menu.index, n: 1 })}
              >
                Add poison
              </button>
              <button
                className="online-btn small"
                onClick={() => onAction({ t: "poison", player: menu.index, n: -1 })}
              >
                Remove poison
              </button>
              <button className="online-btn small" onClick={() => setMenu(null)}>
                Close
              </button>
            </>
          )}
        </div>
      )}

      <div className="online-board">
        {s.players.map((player, index) => {
          if (index === you) return null;
          return (
            <section className={index === s.active ? "online-opponent active" : "online-opponent"} key={index}>
              <header>
                <Rank id={seatIds[index]} />
                <strong>{player.name}</strong>
                {player.kind === "ai" && <span className="online-badge">computer</span>}
                <span className="online-life">{player.life} life</span>
                <span className="online-handcount">{view.handSizes[index] ?? 0} in hand</span>
                <Sleeves playerId={seatIds[index]} count={view.handSizes[index] ?? 0} />
                {player.poison > 0 && <span className="online-badge">poison {player.poison}</span>}
                {player.eliminated && <span className="online-badge out">out</span>}
                <button
                  className="online-btn small"
                  aria-label={`Menu for ${player.name}`}
                  onClick={() => setMenu({ kind: "seat", index })}
                >
                  ⋯
                </button>
              </header>
              <div className="online-row">
                {player.battlefield.map((perm) => {
                  const stats = permanentStats(perm);
                  return (
                    <div className="online-perm" key={perm.uid}>
                      <CardView
                        def={perm.def}
                        size="mini"
                        tapped={perm.tapped}
                        attacking={perm.attacking}
                        power={isCreature(perm.def) ? stats.power : undefined}
                        toughness={isCreature(perm.def) ? stats.toughness : undefined}
                        damage={perm.damage}
                        badges={permBadges(perm)}
                      />
                      <button
                        className="online-btn small"
                        aria-label={`Menu for ${perm.def.name}`}
                        onClick={() => setMenu({ kind: "perm", uid: perm.uid })}
                      >
                        ⋯
                      </button>
                    </div>
                  );
                })}
                {player.battlefield.length === 0 && <span className="online-hint">no permanents</span>}
              </div>
            </section>
          );
        })}
      </div>

      <section className="online-centre">
        <div className="online-stack">
          <h3>Stack</h3>
          {s.stack.length === 0 && <span className="online-hint">Empty</span>}
          {s.stack.map((item) => (
            <div className="online-stack-item" key={item.id}>
              {item.card.name} · {s.players[item.controller]?.name}
            </div>
          ))}
        </div>
        <div className="online-log">
          <h3>Recent</h3>
          {lastLog.map((line) => (
            <div key={line.id}>{line.text}</div>
          ))}
        </div>
      </section>

      <section className="online-me">
        <header>
          <Rank id={seatIds[you]} />
          <strong>{current.name} (you)</strong>
          <span className="online-life">{current.life} life</span>
          {current.poison > 0 && <span className="online-badge">poison {current.poison}</span>}
          <span className="online-handcount">{current.library.length} in library</span>
          <button
            className="online-btn small"
            aria-label="Menu for your seat"
            onClick={() => setMenu({ kind: "seat", index: you })}
          >
            ⋯
          </button>
        </header>
        <div className="online-row">
          {current.battlefield.map((perm) => {
            const stats = permanentStats(perm);
            return (
              <div className="online-perm" key={perm.uid}>
                <CardView
                  def={perm.def}
                  size="small"
                  tapped={perm.tapped}
                  power={isCreature(perm.def) ? stats.power : undefined}
                  toughness={isCreature(perm.def) ? stats.toughness : undefined}
                  damage={perm.damage}
                  badges={permBadges(perm)}
                />
                <button
                  className="online-btn small"
                  aria-label={`Menu for ${perm.def.name}`}
                  onClick={() => setMenu({ kind: "perm", uid: perm.uid })}
                >
                  ⋯
                </button>
              </div>
            );
          })}
          {current.battlefield.length === 0 && <span className="online-hint">no permanents</span>}
        </div>
        <div className="online-hand">
          {hand.map((card) => {
            const landCard = isLand(card);
            const playable = landCard || canCast(s, you, card).ok;
            // The rules engine knows each hand card by its uid, not its printing id.
            const key = card.uid ?? card.id;
            const selected = discardIds.includes(key);
            return (
              <CardView
                key={card.id}
                def={card}
                size="small"
                dim={!playable}
                selected={selected}
                badge={landCard ? "land" : undefined}
                title={`${card.name} — ${card.mana_cost || "no cost"} · click to ${landCard ? "play" : "cast"}`}
                onClick={() => {
                  if (discard) {
                    setDiscardIds((prev) => {
                      if (prev.includes(key)) return prev.filter((id) => id !== key);
                      if (prev.length >= discard.count) return prev;
                      return [...prev, key];
                    });
                    return;
                  }
                  if (playable) playHandCard(card.id, landCard);
                }}
              />
            );
          })}
          {hand.length === 0 && <span className="online-hint">Your hand is empty.</span>}
        </div>
        <p className="online-hint">
          Signed in as {me.name}. Other players' hands stay on the server.
        </p>
      </section>

      {showChat && <ChatBox chat={chat} onChat={onChat} />}
    </div>
  );
}
