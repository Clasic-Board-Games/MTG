import { useState } from "react";
import type { CardDef } from "@mtg/rules";
import { fetchNextPage, searchScryfall } from "../data/scryfall";
import { analysis } from "@mtg/rules";
import { CardView } from "./CardView";
import { useCardPeek } from "./CardPeek";

interface Props {
  onBack: () => void;
}

const EXAMPLES = ["c:rg t:dragon", "set:m21", "Lightning Bolt", "o:\"draw a card\" t:instant"];

export function CardSearch({ onBack }: Props) {
  const [query, setQuery] = useState("");
  const [cards, setCards] = useState<CardDef[]>([]);
  const [total, setTotal] = useState(0);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<CardDef | null>(null);
  const [searched, setSearched] = useState(false);
  const { onPeek, onPeekEnd, element: peekElement } = useCardPeek();

  async function run(q: string, page = 1) {
    if (!q.trim()) return;
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      const result = page === 1 ? await searchScryfall(q, 1) : await fetchNextPage(next!);
      setCards((prev) => (page === 1 ? result.cards : [...prev, ...result.cards]));
      setTotal(result.total);
      setNext(result.next);
      if (!result.cards.length) setError("Scryfall found no cards for that search.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The search failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="builder">
      <header className="top-bar">
        <button className="ghost" onClick={onBack}>
          ← Menu
        </button>
        <h1>Card database</h1>
        <span className="hint">Live search of every card on Scryfall</span>
      </header>

      <div className="search-bar">
        <input
          className="text-input"
          placeholder="Search all Magic cards, e.g. t:goblin c:r"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") run(query, 1);
          }}
        />
        <button className="primary" onClick={() => run(query, 1)} disabled={loading}>
          {loading ? "Searching…" : "Search"}
        </button>
      </div>

      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            className="chip"
            onClick={() => {
              setQuery(ex);
              run(ex, 1);
            }}
          >
            {ex}
          </button>
        ))}
      </div>

      <div className="search-meta">
        {searched && !error && (
          <span>
            {cards.length} of {total.toLocaleString()} cards
          </span>
        )}
        {error && <span className="error-text">{error}</span>}
      </div>

      <div className="pool-grid">
        {cards.map((card) => (
          <div className="pool-card" key={card.id}>
            <CardView
              def={card}
              size="small"
              onClick={() => setDetail(card)}
              onPeek={onPeek}
              onPeekEnd={onPeekEnd}
            />
            <div className="pool-card-info">
              <span className="pool-name">{card.name}</span>
              <span className="pool-set">
                {card.set_name} · {card.artist}
              </span>
              <span className={analysis(card).automated ? "ok" : "warn"}>
                {analysis(card).automated ? "playable in the mockup" : "not automated"}
              </span>
            </div>
          </div>
        ))}
      </div>

      {next && (
        <div className="load-more">
          <button className="ghost" onClick={() => run(query, 2)} disabled={loading}>
            Load more
          </button>
        </div>
      )}

      {peekElement}

      {detail && (
        <div className="modal" onClick={() => setDetail(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card">
              {detail.image ? (
                <img src={detail.image} alt={detail.name} />
              ) : (
                <div className="preview-fallback">
                  <strong>{detail.name}</strong>
                  <div>{detail.type_line}</div>
                </div>
              )}
            </div>
            <div className="modal-info">
              <h2>{detail.name}</h2>
              <p className="cost">{detail.mana_cost}</p>
              <p>{detail.type_line}</p>
              <p className="rules">{detail.oracle_text}</p>
              {detail.power && (
                <p>
                  {detail.power}/{detail.toughness}
                </p>
              )}
              <p className="hint">
                {detail.set_name} · {detail.rarity} · art by {detail.artist ?? "unknown"}
              </p>
              <p className={analysis(detail).automated ? "ok" : "warn"}>
                {analysis(detail).automated
                  ? "The rules engine can play this card."
                  : `Not automated: ${analysis(detail).reason}`}
              </p>
              {detail.scryfall_uri && (
                <a className="link" href={detail.scryfall_uri} target="_blank" rel="noreferrer">
                  Open on Scryfall
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
