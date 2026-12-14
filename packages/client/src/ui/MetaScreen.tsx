import { useEffect, useMemo, useState } from "react";
import type { CardDef } from "@mtg/rules";
import {
  buyStarterDeck,
  collectionNames,
  collectionSize,
  getProfile,
  levelProgress,
  ownStarterDeck,
  registerPackOpen,
  resetProfile,
  spendPoints,
  subscribeProfile,
} from "../meta/store";
import { makeStarterDecks } from "../meta/starters";
import { openPack, packContents, PACKS, type PackDef } from "../meta/packs";
import { PackOpening } from "./PackOpening";
import "../meta.css";

interface Props {
  pool: CardDef[];
  onBack: () => void;
  onPlayDeck: (cards: CardDef[], name: string) => void;
}

const COLOUR_LABEL: Record<string, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

/** Level, points, starter decks and booster packs. */
export function MetaScreen({ pool, onBack, onPlayDeck }: Props) {
  const [profile, setProfile] = useState(() => getProfile());
  const [opening, setOpening] = useState<{ pack: PackDef; cards: CardDef[] } | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => subscribeProfile(setProfile), []);

  const starters = useMemo(
    () => makeStarterDecks(pool, profile.seed),
    [pool, profile.seed],
  );

  // The first starter deck costs nothing and comes with the profile.
  useEffect(() => {
    const free = starters[0];
    if (free && free.price === 0 && !getProfile().ownedStarterDecks.includes(free.id)) {
      ownStarterDeck(free.id);
    }
  }, [starters]);

  const level = levelProgress(profile.xp);
  const owned = new Set(profile.ownedStarterDecks);
  const ownedCards = collectionSize(profile);
  const differentCards = collectionNames(profile);

  function buyPack(pack: PackDef) {
    setNote("");
    if (!spendPoints(pack.price)) {
      setNote(`You need ${pack.price - profile.points} more points for the ${pack.name}.`);
      return;
    }
    const cards = openPack(pack, pool, Date.now() & 0xffffffff);
    registerPackOpen(cards);
    setOpening({ pack, cards });
  }

  function buyDeck(id: string, price: number) {
    setNote("");
    if (!buyStarterDeck(id, price)) {
      setNote(`You need ${price - profile.points} more points for that deck.`);
      return;
    }
    setNote("Deck unlocked. You can play it now.");
  }

  const previewCards = useMemo(
    () =>
      Object.keys(profile.owned)
        .map((id) => pool.find((card) => card.id === id))
        .filter((card): card is CardDef => Boolean(card))
        .slice(-6)
        .reverse(),
    [profile.owned, pool],
  );

  const xpPercent = Math.round((level.intoLevel / level.needed) * 100);

  return (
    <div className="meta-screen">
      <header className="meta-bar">
        <button className="ghost" onClick={onBack}>
          ← Menu
        </button>
        <h1>Packs &amp; level</h1>
        <span className="meta-points-pill">{profile.points.toLocaleString()} points</span>
      </header>

      <div className="meta-body">
        <section className="meta-profile">
          <div className="meta-level-ring">
            <span className="meta-level-word">LVL</span>
            <strong>{level.level}</strong>
          </div>
          <div className="meta-profile-main">
            <div className="meta-profile-line">
              <strong>{profile.points.toLocaleString()} points</strong>
              <span className="meta-muted">
                {profile.wins} wins · {profile.losses} losses · {profile.packsOpened} packs opened
              </span>
            </div>
            <div className="meta-xp">
              <div className="meta-xp-fill" style={{ width: `${xpPercent}%` }} />
              <span className="meta-xp-label">
                {level.intoLevel} / {level.needed} XP to level {level.level + 1}
              </span>
            </div>
            <p className="meta-muted meta-small">
              A win pays 120 points and 40 XP. A loss still pays 30 points and 10 XP.
            </p>
          </div>
          <div className="meta-collection">
            <span className="meta-kicker">Collection</span>
            <strong>{ownedCards.toLocaleString()}</strong>
            <span className="meta-muted meta-small">{differentCards} different cards</span>
            {previewCards.length > 0 && (
              <div className="meta-collection-strip">
                {previewCards.map((card) => (
                  <span className="meta-collection-chip" key={card.id} title={card.name}>
                    <img src={card.image ?? ""} alt={card.name} loading="lazy" />
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        {note && <p className="meta-note">{note}</p>}

        <section>
          <div className="meta-section-head">
            <h2>Starter decks</h2>
            <span className="meta-muted">Made at random for this profile. Wins unlock new ones.</span>
          </div>
          <div className="meta-grid">
            {starters.map((deck) => {
              const isOwned = owned.has(deck.id);
              return (
                <article className={`meta-deck ${isOwned ? "is-owned" : ""}`} key={deck.id}>
                  <header>
                    <h3>{deck.name}</h3>
                    <span className="meta-price">
                      {isOwned ? "Owned" : deck.price === 0 ? "Free" : `${deck.price} pts`}
                    </span>
                  </header>
                  <p className="meta-colours">
                    {deck.colors.map((colour) => (
                      <span className={`meta-pip meta-pip-${colour}`} key={colour}>
                        {colour}
                      </span>
                    ))}
                    <span className="meta-muted meta-small">
                      {deck.colors.map((c) => COLOUR_LABEL[c] ?? c).join(" / ")}
                    </span>
                  </p>
                  <p className="meta-muted meta-small">{deck.blurb}</p>
                  <div className="meta-card-actions">
                    {isOwned ? (
                      <button
                        className="primary small"
                        onClick={() => onPlayDeck(deck.cards, deck.name)}
                      >
                        Play this deck
                      </button>
                    ) : (
                      <button
                        className="ghost small"
                        onClick={() => buyDeck(deck.id, deck.price)}
                        disabled={profile.points < deck.price}
                      >
                        Unlock for {deck.price} points
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section>
          <div className="meta-section-head">
            <h2>Booster packs</h2>
            <span className="meta-muted">Rip one open. The rarest card is foil.</span>
          </div>
          <div className="meta-grid meta-grid-packs">
            {PACKS.map((pack) => (
              <article className="meta-pack-card" key={pack.id}>
                <div className={`meta-pack-art-small meta-pack-${pack.id}`}>
                  <span className="meta-pack-rune">✦</span>
                </div>
                <h3>{pack.name}</h3>
                <p className="meta-muted meta-small">{pack.blurb}</p>
                <p className="meta-pack-contents">{packContents(pack)}</p>
                <div className="meta-card-actions">
                  <button
                    className="primary small"
                    onClick={() => buyPack(pack)}
                    disabled={profile.points < pack.price}
                  >
                    Buy for {pack.price} points
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <footer className="meta-foot">
          <span className="meta-muted meta-small">
            The collection feeds the deck builder: turn on “Only my cards” there.
          </span>
          <button
            className="ghost small"
            onClick={() => {
              resetProfile();
              setNote("Profile reset. Four new starter decks are ready.");
            }}
          >
            Reset profile
          </button>
        </footer>
      </div>

      {opening && (
        <PackOpening
          pack={opening.pack}
          cards={opening.cards}
          onClose={() => setOpening(null)}
        />
      )}
    </div>
  );
}
