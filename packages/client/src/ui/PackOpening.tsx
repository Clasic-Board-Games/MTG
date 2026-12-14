import { useEffect, useMemo, useRef, useState } from "react";
import type { CardDef } from "@mtg/rules";
import { isFoil, packRarity, type PackDef } from "../meta/packs";
import "../meta.css";

interface Props {
  pack: PackDef;
  cards: CardDef[];
  onClose: () => void;
}

type Stage = "held" | "tear" | "open" | "cards";

/** When the pack lifts, when the seal opens and when the cards come out. */
const LIFT_MS = 140;
const OPEN_MS = 640;
const CARDS_MS = 1560;
const STEP_MS = 520;

/**
 * The 3D pack opening.
 *
 * The pack first lifts and tilts in 3D, then its front face swings away from
 * the top edge with a rip strip, and the cards slide out face down and flip
 * over one at a time. Skip shows every card at once.
 */
export function PackOpening({ pack, cards, onClose }: Props) {
  const [stage, setStage] = useState<Stage>("held");
  const [revealed, setRevealed] = useState(0);
  const timers = useRef<number[]>([]);

  const foil = useMemo(() => {
    for (const card of cards) if (isFoil(cards, card)) return card.id;
    return null;
  }, [cards]);

  function clearTimers() {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }

  function runSequence() {
    clearTimers();
    setStage("held");
    setRevealed(0);
    timers.current.push(window.setTimeout(() => setStage("tear"), LIFT_MS));
    timers.current.push(window.setTimeout(() => setStage("open"), OPEN_MS));
    timers.current.push(window.setTimeout(() => setStage("cards"), CARDS_MS));
    cards.forEach((_, index) => {
      timers.current.push(
        window.setTimeout(
          () => setRevealed((current) => Math.max(current, index + 1)),
          CARDS_MS + 260 + index * STEP_MS,
        ),
      );
    });
  }

  useEffect(() => {
    runSequence();
    return clearTimers;
    // The pack is opened once, when the overlay mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allRevealed = revealed >= cards.length;

  return (
    <div className="meta-overlay" role="dialog" aria-label={`Opening ${pack.name}`}>
      <div className="meta-open">
        <header className="meta-open-head">
          <div>
            <p className="meta-kicker">Opening</p>
            <h2>{pack.name}</h2>
          </div>
          <div className="meta-open-head-actions">
            {!allRevealed && (
              <button
                className="ghost small"
                onClick={() => {
                  clearTimers();
                  setStage("cards");
                  setRevealed(cards.length);
                }}
              >
                Skip
              </button>
            )}
            {allRevealed && (
              <button className="primary" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </header>

        <div className={`meta-open-stage is-${stage}`}>
          <div className="meta-open-burst" aria-hidden="true">
            <span className="meta-burst-flash" />
            <span className="meta-burst-ring one" />
            <span className="meta-burst-ring two" />
            <span className="meta-burst-ring three" />
            {Array.from({ length: 16 }, (_, i) => (
              <span
                className="meta-burst-ray"
                key={`ray-${i}`}
                style={{ ["--a" as string]: `${i * 22.5}deg`, ["--i" as string]: String(i) }}
              />
            ))}
            {Array.from({ length: 24 }, (_, i) => (
              <span
                className="meta-burst-spark"
                key={`spark-${i}`}
                style={{
                  ["--a" as string]: `${(i * 360) / 24 + 6}deg`,
                  ["--d" as string]: `${(i % 6) * 55}ms`,
                }}
              />
            ))}
          </div>

          <div className="meta-pack" aria-hidden="true">
            <div className="meta-pack-glow" />
            <div className="meta-pack-back" />
            <div className="meta-pack-face">
              <div className="meta-pack-brand">Booster</div>
              <div className="meta-pack-name">{pack.name}</div>
              <div className="meta-pack-art">
                <span className="meta-pack-rune">✦</span>
              </div>
              <div className="meta-pack-foot">6 cards · 1 foil</div>
            </div>
            <div className="meta-pack-rip" />
          </div>

          <div className="meta-open-cards">
            {cards.map((card, index) => {
              const open = revealed > index;
              const rarity = packRarity(card);
              return (
                <button
                  key={`${card.id}-${index}`}
                  type="button"
                  className={`meta-open-card meta-rarity-${rarity} ${open ? "is-revealed" : ""} ${
                    foil === card.id ? "is-foil" : ""
                  }`}
                  style={{ ["--i" as string]: String(index) }}
                  onClick={() => setRevealed((current) => Math.max(current, index + 1))}
                  aria-label={open ? card.name : "Face down card"}
                >
                  <span className={`meta-open-pop ${open ? "is-on" : ""}`} aria-hidden="true" />
                  <span className="meta-open-inner">
                    <span className="meta-open-face meta-open-back" />
                    <span className="meta-open-face meta-open-front">
                      {card.image ? (
                        <img src={card.image} alt={card.name} loading="lazy" />
                      ) : (
                        <span className="meta-open-text">
                          <strong>{card.name}</strong>
                          <span>{card.type_line}</span>
                        </span>
                      )}
                      <span className="meta-open-rarity">{rarity}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <p className="meta-open-note">
          {allRevealed
            ? `${cards.length} cards added to your collection.`
            : "Tap a card to turn it over."}
        </p>
      </div>
    </div>
  );
}
