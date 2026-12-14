import { useEffect, useMemo, useRef, useState } from "react";
import type { CardDef, FormatId } from "@mtg/rules";
import { analysis, checkDeck, formatList } from "@mtg/rules";
import { isBasicLand, isLand, parseCost } from "@mtg/rules";
import {
  automationReason,
  deckCounts,
  deckErrors,
  findBasic,
  loadAllSets,
  loadSet,
  loadSetList,
  saveDeck as saveLegacyDeck,
  type PresetDeck,
  type SetInfo,
} from "../data/pool";
import {
  createDeck,
  deckShareCode,
  getDeck,
  saveDeckToLibrary,
  type SavedDeck,
} from "../data/decks";
import { getProfile, subscribeProfile } from "../meta/store";
import { CardView } from "./CardView";
import { useCardPeek } from "./CardPeek";
import "../decks.css";

interface Props {
  pool: CardDef[];
  presets: PresetDeck[];
  onBack: () => void;
  onPlay: (deck: CardDef[], deckName: string) => void;
  /** When set, the builder starts from this saved deck and keeps saving into it. */
  initialDeck?: SavedDeck;
}

const COLOR_FILTERS: Array<{ id: string; label: string; colors: string[] }> = [
  { id: "all", label: "All", colors: [] },
  { id: "W", label: "White", colors: ["W"] },
  { id: "U", label: "Blue", colors: ["U"] },
  { id: "B", label: "Black", colors: ["B"] },
  { id: "R", label: "Red", colors: ["R"] },
  { id: "G", label: "Green", colors: ["G"] },
  { id: "C", label: "Colorless", colors: [] },
];

/** How many cards the grid draws at one time. Keeps big pools smooth. */
const PAGE = 120;

const MANA_FILTERS = [
  { id: "all", label: "Any cost" },
  { id: "0-1", label: "0–1" },
  { id: "2", label: "2" },
  { id: "3", label: "3" },
  { id: "4", label: "4" },
  { id: "5", label: "5" },
  { id: "6+", label: "6+" },
];

const TYPE_FILTERS = [
  { id: "all", label: "Any type" },
  { id: "creature", label: "Creature" },
  { id: "instant", label: "Instant" },
  { id: "sorcery", label: "Sorcery" },
  { id: "artifact", label: "Artifact" },
  { id: "enchantment", label: "Enchantment" },
  { id: "planeswalker", label: "Planeswalker" },
  { id: "land", label: "Land" },
];

const RARITY_FILTERS = [
  { id: "all", label: "Any rarity" },
  { id: "common", label: "Common" },
  { id: "uncommon", label: "Uncommon" },
  { id: "rare", label: "Rare" },
  { id: "mythic", label: "Mythic" },
];

function typeHas(def: CardDef, word: string): boolean {
  return new RegExp(`\\b${word}\\b`, "i").test(def.type_line.split("—")[0]);
}

function costMatches(cmc: number, id: string): boolean {
  switch (id) {
    case "all":
      return true;
    case "0-1":
      return cmc <= 1;
    case "6+":
      return cmc >= 6;
    default:
      return Math.round(cmc) === Number(id);
  }
}

export function DeckBuilder({ pool, presets, onBack, onPlay, initialDeck }: Props) {
  const [deckId, setDeckId] = useState<string | null>(initialDeck?.id ?? null);
  const [deck, setDeck] = useState<CardDef[]>(initialDeck?.cards ?? []);
  const [name, setName] = useState(initialDeck?.name ?? "My Deck");
  const [format, setFormat] = useState<FormatId>(initialDeck?.format ?? "casual");
  const [query, setQuery] = useState("");
  const [color, setColor] = useState("all");
  const [manaValue, setManaValue] = useState("all");
  const [cardType, setCardType] = useState("all");
  const [rarity, setRarity] = useState("all");
  const [autoOnly, setAutoOnly] = useState(true);
  const [uniqueNames, setUniqueNames] = useState(true);
  const [myCardsOnly, setMyCardsOnly] = useState(false);
  /** Ids of the cards the player owns from opened packs. */
  const [ownedIds, setOwnedIds] = useState<Set<string>>(
    () => new Set(Object.keys(getProfile().owned)),
  );
  const [sets, setSets] = useState<SetInfo[]>([]);
  const [setChoice, setSetChoice] = useState("starter");
  const [loaded, setLoaded] = useState<CardDef[]>([]);
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [saved, setSaved] = useState("");
  const [shareCode, setShareCode] = useState("");
  const loadId = useRef(0);
  const { onPeek, onPeekEnd, element: peekElement } = useCardPeek();

  const formats = useMemo(() => formatList(), []);

  useEffect(() => {
    loadSetList()
      .then(setSets)
      .catch(() => setNote("Could not load the set list."));
  }, []);

  useEffect(() => {
    setShown(PAGE);
  }, [query, color, manaValue, cardType, rarity, autoOnly, setChoice, uniqueNames, myCardsOnly]);

  // The collection can change while the builder is open (a pack is opened).
  useEffect(
    () =>
      subscribeProfile((profile) => {
        setOwnedIds(new Set(Object.keys(profile.owned)));
      }),
    [],
  );

  async function chooseSet(choice: string) {
    loadId.current += 1;
    const id = loadId.current;
    setSetChoice(choice);
    setLoaded([]);
    setNote("");
    if (choice === "starter") return;
    try {
      if (choice === "all") {
        setNote("Loading all sets… 0 of " + (sets.length || "?"));
        const cards = await loadAllSets((done, total) => {
          if (loadId.current === id) setNote(`Loading all sets… ${done} of ${total}`);
        });
        if (loadId.current !== id) return;
        setLoaded(cards);
        setNote(`${cards.length.toLocaleString()} cards from ${sets.length} sets`);
      } else {
        setNote("Loading set…");
        const cards = await loadSet(choice);
        if (loadId.current !== id) return;
        setLoaded(cards);
        setNote(`${cards.length} cards`);
      }
    } catch (err) {
      if (loadId.current === id) setNote(err instanceof Error ? err.message : "Could not load cards.");
    }
  }

  /** The cards the picks, the search and the grid use. */
  const visible = setChoice === "starter" ? pool : loaded;

  /** Helpers add lands and fill spells from every set that is loaded. */
  const helpPool = useMemo(
    () => (setChoice === "starter" ? pool : [...pool, ...loaded]),
    [pool, loaded, setChoice],
  );

  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = visible.filter((def) => {
      if (q && !def.name.toLowerCase().includes(q) && !def.oracle_text.toLowerCase().includes(q)) {
        return false;
      }
      if (color !== "all") {
        if (color === "C") {
          if (def.color_identity.length !== 0) return false;
        } else if (!def.color_identity.includes(color)) {
          return false;
        }
      }
      if (!costMatches(def.cmc, manaValue)) return false;
      if (cardType !== "all" && !typeHas(def, cardType)) return false;
      if (rarity !== "all" && def.rarity !== rarity) return false;
      if (autoOnly && !analysis(def).automated) return false;
      if (myCardsOnly && !isBasicLand(def) && !ownedIds.has(def.id)) return false;
      return true;
    });
    if (!uniqueNames) {
      list.sort((a, b) => a.name.localeCompare(b.name));
      return list;
    }
    // One card per name: keep the newest printing of that card.
    const best = new Map<string, CardDef>();
    for (const def of list) {
      const old = best.get(def.name);
      if (!old || (def.released ?? "") > (old.released ?? "")) best.set(def.name, def);
    }
    return [...best.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [visible, query, color, manaValue, cardType, rarity, autoOnly, uniqueNames, myCardsOnly, ownedIds]);

  const counts = deckCounts(deck);
  const rules = formats.find((f) => f.id === format) ?? formats[0];
  const legality = checkDeck(deck, format);
  const casualErrors = deckErrors(deck);
  const playable = legalEnoughToPlay(casualErrors);
  const maxCards = rules.maxCards ?? 250;
  const filtersOn =
    query.trim() !== "" ||
    color !== "all" ||
    manaValue !== "all" ||
    cardType !== "all" ||
    rarity !== "all";

  function clearFilters() {
    setQuery("");
    setColor("all");
    setManaValue("all");
    setCardType("all");
    setRarity("all");
  }

  function addCard(def: CardDef) {
    const count = counts.get(def.name)?.count ?? 0;
    const copyLimit = isLand(def) && !isBasicLand(def) ? 4 : rules.copyLimit;
    if (!isBasicLand(def) && count >= copyLimit) return;
    if (deck.length >= maxCards) return;
    setDeck([...deck, def]);
  }

  function removeCard(def: CardDef) {
    const idx = deck.findIndex((c) => c.id === def.id);
    if (idx < 0) return;
    const next = [...deck];
    next.splice(idx, 1);
    setDeck(next);
  }

  function loadPreset(preset: PresetDeck) {
    setDeck(preset.cards);
    setName(preset.name);
    setDeckId(null);
  }

  function addLands() {
    const landCount = deck.filter((c) => isLand(c)).length;
    const nonLand = deck.filter((c) => !isLand(c));
    const landTarget = Math.max(17, 60 - nonLand.length);
    const needed = Math.min(60 - deck.length, Math.max(0, landTarget - landCount));
    if (needed <= 0) return;
    const colors = new Set<string>();
    for (const def of nonLand) for (const c of def.color_identity) colors.add(c);
    const colorList = [...colors].filter((c) => "WUBRG".includes(c));
    const next = [...deck];
    for (let i = 0; i < needed; i++) {
      const pick = colorList.length ? colorList[i % colorList.length] : "W";
      const basic = findBasic(helpPool, pick as "W");
      if (basic) next.push(basic);
    }
    setDeck(next);
  }

  function autofillSpells() {
    const colors = new Set<string>();
    for (const def of deck) for (const c of def.color_identity) colors.add(c);
    const colorList = [...colors].filter((c) => "WUBRG".includes(c));
    if (!colorList.length) return;
    const playableCards = helpPool
      .filter(
        (def) =>
          !isLand(def) &&
          analysis(def).automated &&
          def.color_identity.every((c) => colorList.includes(c)) &&
          def.cmc <= 6,
      )
      .sort((a, b) => a.cmc - b.cmc);
    const next = [...deck];
    for (const def of playableCards) {
      if (next.filter((c) => !isLand(c)).length >= 36) break;
      if (next.filter((c) => c.name === def.name).length >= 4) continue;
      next.push(def);
    }
    setDeck(next);
  }

  /** Saves the current cards into the deck library and returns the stored deck. */
  function persist(): SavedDeck {
    const existing = deckId ? getDeck(deckId) : null;
    if (existing) {
      const updated = saveDeckToLibrary({ ...existing, name, format, cards: deck });
      setSaved(`Saved “${updated.name}”.`);
      return updated;
    }
    const created = createDeck({ name, format, cards: deck });
    setDeckId(created.id);
    setSaved(`Saved “${created.name}” to My decks.`);
    return created;
  }

  function copyShareCode() {
    try {
      const code = deckShareCode({ id: deckId ?? "draft", name, format, cards: deck, createdAt: 0, updatedAt: 0 });
      setShareCode(code);
      void navigator.clipboard?.writeText(code).catch(() => undefined);
      setSaved("Share code ready below.");
    } catch (err) {
      setSaved(err instanceof Error ? err.message : "Could not make a share code.");
    }
  }

  const setLabel = useMemo(() => {
    const chosen = sets.find((s) => s.code === setChoice);
    return chosen ? chosen.name : "";
  }, [sets, setChoice]);

  return (
    <div className="builder">
      <header className="top-bar">
        <button className="ghost" onClick={onBack}>
          ← Menu
        </button>
        <h1>Deck builder</h1>
        <span className="hint">Every card from Scryfall, all {sets.length || "—"} sets</span>
      </header>

      <div className="builder-body">
        <section className="pool-panel">
          <div className="filters">
            <label className="set-picker">
              <span>Card pool</span>
              <select
                className="text-input"
                value={setChoice}
                onChange={(e) => void chooseSet(e.target.value)}
                aria-label="Card pool"
              >
                <option value="starter">Core sets (fast start)</option>
                <option value="all">All sets (80,019 cards, slow to load)</option>
                {sets.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code.toUpperCase()}) · {s.count}
                  </option>
                ))}
              </select>
            </label>
            <input
              className="text-input"
              placeholder="Search name or rules text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="chips">
              {COLOR_FILTERS.map((f) => (
                <button
                  key={f.id}
                  className={`chip ${color === f.id ? "active" : ""}`}
                  onClick={() => setColor(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="deck-filter-row">
              <span className="deck-filter-label">Mana value</span>
              {MANA_FILTERS.map((f) => (
                <button
                  key={f.id}
                  className={`chip ${manaValue === f.id ? "active" : ""}`}
                  onClick={() => setManaValue(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="deck-filter-row">
              <span className="deck-filter-label">Type</span>
              {TYPE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  className={`chip ${cardType === f.id ? "active" : ""}`}
                  onClick={() => setCardType(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="deck-filter-row">
              <span className="deck-filter-label">Rarity</span>
              {RARITY_FILTERS.map((f) => (
                <button
                  key={f.id}
                  className={`chip ${rarity === f.id ? "active" : ""}`}
                  onClick={() => setRarity(f.id)}
                >
                  {f.label}
                </button>
              ))}
              {filtersOn && (
                <button className="ghost small" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={autoOnly}
                onChange={(e) => setAutoOnly(e.target.checked)}
              />
              Only cards the rules engine can play
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={uniqueNames}
                onChange={(e) => setUniqueNames(e.target.checked)}
              />
              Show each card name once
            </label>
            <label className="toggle" title={ownedIds.size ? undefined : "Open a pack to start a collection"}>
              <input
                type="checkbox"
                checked={myCardsOnly}
                disabled={ownedIds.size === 0}
                onChange={(e) => setMyCardsOnly(e.target.checked)}
              />
              Only my cards
              <span className="hint">
                {ownedIds.size === 0 ? " (no cards yet)" : ` (${ownedIds.size})`}
              </span>
            </label>
            {(note || setLabel) && (
              <div className="pool-note">{note || `${setLabel} · ${cards.length} cards`}</div>
            )}
          </div>

          <div className="pool-grid">
            {cards.slice(0, shown).map((def) => {
              const auto = analysis(def).automated;
              return (
                <div className="pool-card" key={def.id}>
                  <CardView
                    def={def}
                    size="small"
                    onPeek={onPeek}
                    onPeekEnd={onPeekEnd}
                    onClick={() => addCard(def)}
                    dim={!auto}
                    badge={auto ? undefined : "manual"}
                  />
                  <div className="pool-card-info">
                    <span className="pool-name">{def.name}</span>
                    <span className="pool-set">{def.set_name}</span>
                    {!auto && <span className="warn">{automationReason(def)}</span>}
                  </div>
                </div>
              );
            })}
            {cards.length === 0 && <div className="hint">No cards match this filter.</div>}
          </div>

          {cards.length > shown && (
            <div className="load-more">
              <button className="ghost" onClick={() => setShown(shown + PAGE)}>
                Show more cards ({cards.length - shown} left)
              </button>
            </div>
          )}
        </section>

        <aside className="deck-panel">
          <div className="deck-head">
            <input
              className="text-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Deck name"
            />
            <span className="count">
              {deck.length}/{rules.maxCards ?? rules.minCards}
            </span>
          </div>

          <div className="deck-format-row">
            <span className="deck-filter-label">Format</span>
            <select
              className="text-input"
              value={format}
              onChange={(e) => setFormat(e.target.value as FormatId)}
              aria-label="Deck format"
            >
              {formats.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className={`deck-legality ${legality.ok ? "is-ok" : "is-bad"}`}>
            {legality.ok ? `Legal in ${legality.formatName}.` : `Not legal in ${legality.formatName}.`}
            {legality.errors.slice(0, 4).map((e) => (
              <div key={e}>· {e}</div>
            ))}
            {legality.warnings.slice(0, 2).map((w) => (
              <div key={w} className="deck-legality-note">· {w}</div>
            ))}
            <div className="deck-legality-note">{rules.note}</div>
          </div>

          <div className="preset-list">
            {presets.map((preset) => (
              <button key={preset.id} className="chip" onClick={() => loadPreset(preset)}>
                {preset.name}
              </button>
            ))}
          </div>

          <div className="deck-list">
            {[...counts.values()]
              .sort((a, b) => {
                if (isLand(a.def) !== isLand(b.def)) return isLand(a.def) ? 1 : -1;
                return (
                  parseCost(a.def.mana_cost).total - parseCost(b.def.mana_cost).total ||
                  a.def.name.localeCompare(b.def.name)
                );
              })
              .map(({ def, count }) => (
                <div className="deck-row" key={def.name}>
                  <span className="copies">{count}×</span>
                  <span className="deck-card-name" onClick={() => removeCard(def)}>
                    {def.name}
                  </span>
                  <span className="deck-card-type">{def.mana_cost}</span>
                </div>
              ))}
            {deck.length === 0 && <div className="hint">Add cards from the left, or load a preset.</div>}
          </div>

          {casualErrors.length > 0 && (
            <div className="errors">
              {casualErrors.slice(0, 3).map((e) => (
                <div key={e}>· {e}</div>
              ))}
            </div>
          )}

          <div className="deck-actions">
            <button className="ghost small" onClick={addLands}>
              Add lands
            </button>
            <button className="ghost small" onClick={autofillSpells}>
              Add spells
            </button>
            <button className="ghost small" onClick={() => setDeck([])}>
              Clear
            </button>
            <button className="ghost small" onClick={() => persist()}>
              Save deck
            </button>
            <button className="ghost small" onClick={copyShareCode} disabled={deck.length === 0}>
              Share code
            </button>
          </div>

          {saved && <div className="deck-library-message">{saved}</div>}

          {shareCode && (
            <textarea className="deck-code-out" rows={4} readOnly value={shareCode} />
          )}

          <div className="deck-actions">
            <button
              className="primary"
              disabled={!playable}
              onClick={() => {
                persist();
                saveLegacyDeck({ name, cards: deck });
                onPlay(deck, name);
              }}
            >
              Save and play
            </button>
          </div>
          {!playable && (
            <div className="deck-legality-note">
              The table plays 60-card decks with four copies at most.
            </div>
          )}
        </aside>
      </div>
      {peekElement}
    </div>
  );
}

/** The engine needs exactly 60 cards, whatever format the deck is checked against. */
function legalEnoughToPlay(errors: string[]): boolean {
  return errors.length === 0;
}
