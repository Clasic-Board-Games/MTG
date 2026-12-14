import { useCallback, useEffect, useMemo, useState } from "react";
import type { CardDef } from "@mtg/rules";
import { checkDeck, deckColourIdentity, formatById } from "@mtg/rules";
import { loadAllSets, loadPool } from "../data/pool";
import {
  createDeck,
  deckShareCode,
  deleteDeck,
  duplicateDeck,
  importDeckCode,
  listDecks,
  renameDeck,
  type SavedDeck,
} from "../data/decks";
import "../decks.css";

interface Props {
  onBack: () => void;
  onEditDeck: (deck: SavedDeck) => void;
}

const COLOUR_NAMES: Record<string, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

function when(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

export function DeckLibrary({ onBack, onEditDeck }: Props) {
  const [decks, setDecks] = useState<SavedDeck[]>([]);
  const [pool, setPool] = useState<CardDef[]>([]);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const refresh = useCallback(() => setDecks(listDecks()), []);

  useEffect(() => {
    refresh();
    loadPool()
      .then(setPool)
      .catch(() => undefined);
  }, [refresh]);

  const lookup = useMemo(() => {
    const map = new Map<string, CardDef>();
    for (const card of pool) map.set(card.id, card);
    return (id: string) => map.get(id);
  }, [pool]);

  function addDeck() {
    const deck = createDeck({ name: "New deck" });
    onEditDeck(deck);
  }

  function rename(deck: SavedDeck) {
    const name = window.prompt("New deck name", deck.name);
    if (name === null) return;
    renameDeck(deck.id, name);
    refresh();
  }

  function duplicate(deck: SavedDeck) {
    const copy = duplicateDeck(deck.id);
    if (copy) {
      setMessage(`Duplicated “${deck.name}”.`);
      setError("");
    }
    refresh();
  }

  function remove(deck: SavedDeck) {
    if (!window.confirm(`Delete “${deck.name}”? This cannot be undone.`)) return;
    deleteDeck(deck.id);
    setMessage(`Deleted “${deck.name}”.`);
    setError("");
    refresh();
  }

  async function copyCode(deck: SavedDeck) {
    try {
      const text = deckShareCode(deck);
      await navigator.clipboard.writeText(text);
      setCopied(deck.id);
      setMessage(`Share code for “${deck.name}” copied (${text.length} characters).`);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not copy the share code.");
    }
  }

  async function doImport() {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      let result = importDeckCode(code, lookup);
      if (result.missing) {
        setMessage(`Loading the sets for ${result.missing} cards…`);
        const all = await loadAllSets();
        setPool(all);
        const map = new Map(all.map((c) => [c.id, c]));
        result = importDeckCode(code, (id) => map.get(id));
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.missing) {
        setError(`${result.missing} cards of this code are not in the card pool.`);
        return;
      }
      if (result.deck) {
        setMessage(`Imported “${result.deck.name}” with ${result.deck.cards.length} cards.`);
        setCode("");
        refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="builder deck-library">
      <header className="top-bar">
        <button className="ghost" onClick={onBack}>
          ← Menu
        </button>
        <h1>My decks</h1>
        <span className="hint">{decks.length} saved in this browser</span>
      </header>

      <div className="library-body">
        <section className="library-panel">
          <div className="library-head">
            <button className="primary" onClick={addDeck}>
              New deck
            </button>
            <span className="hint">
              A deck stays here until you delete it. Share one with a code.
            </span>
          </div>

          {decks.length === 0 && <div className="hint">No decks yet. Press “New deck”.</div>}

          <ul className="deck-library-list">
            {decks.map((deck) => {
              const legality = checkDeck(deck.cards, deck.format);
              const colours = deckColourIdentity(deck.cards);
              return (
                <li key={deck.id} className="deck-library-row">
                  <div className="deck-library-main">
                    <div className="deck-library-title">
                      <strong>{deck.name}</strong>
                      <span className="deck-library-format">{formatById(deck.format).name}</span>
                      <span className={`deck-library-pill ${legality.ok ? "is-ok" : "is-bad"}`}>
                        {legality.ok ? "legal" : `${legality.errors.length} problems`}
                      </span>
                    </div>
                    <div className="deck-library-meta">
                      {deck.cards.length} cards · {when(deck.updatedAt)}
                      {colours.length > 0 && (
                        <>
                          {" · "}
                          {colours.map((c) => (
                            <span key={c} className={`deck-colour deck-colour-${c}`}>
                              {COLOUR_NAMES[c] ?? c}
                            </span>
                          ))}
                        </>
                      )}
                    </div>
                    {!legality.ok && (
                      <div className="deck-library-reasons">{legality.errors.slice(0, 2).join(" ")}</div>
                    )}
                  </div>
                  <div className="deck-library-actions">
                    <button className="ghost small" onClick={() => onEditDeck(deck)}>
                      Open
                    </button>
                    <button className="ghost small" onClick={() => rename(deck)}>
                      Rename
                    </button>
                    <button className="ghost small" onClick={() => duplicate(deck)}>
                      Duplicate
                    </button>
                    <button className="ghost small" onClick={() => void copyCode(deck)}>
                      {copied === deck.id ? "Copied" : "Copy code"}
                    </button>
                    <button className="ghost small danger" onClick={() => remove(deck)}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="library-import">
          <h2>Import a deck</h2>
          <p className="hint">Paste a share code that another player sent you.</p>
          <textarea
            className="deck-code-input"
            rows={5}
            placeholder="MTG1-…"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button className="primary" onClick={() => void doImport()} disabled={busy || !code.trim()}>
            {busy ? "Importing…" : "Import code"}
          </button>
          {message && <div className="deck-library-message">{message}</div>}
          {error && <div className="error-text">{error}</div>}
        </aside>
      </div>
    </div>
  );
}
