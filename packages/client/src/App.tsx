import { useEffect, useMemo, useState } from "react";
import type { CardDef, GameState, PlayerKind } from "@mtg/rules";
import { createGame, MAX_PLAYERS, MIN_PLAYERS } from "@mtg/rules";
import {
  deckErrors,
  loadPool,
  loadPoolStats,
  loadPresets,
  type PoolStats,
  type PresetDeck,
} from "./data/pool";
import { listDecks, type SavedDeck } from "./data/decks";
import { clearSave, loadGame, savedGameInfo, type SaveInfo } from "./storage/save";
import { GameView } from "./ui/GameView";
import { DeckBuilder } from "./ui/DeckBuilder";
import { DeckLibrary } from "./ui/DeckLibrary";
import { CardSearch } from "./ui/CardSearch";
import { MetaScreen } from "./ui/MetaScreen";
import { OnlineScreen } from "./online/OnlineScreen";
import { inLauncherFrame } from "./config";
import { setInGame } from "./device";
import { getProfile, levelProgress, subscribeProfile } from "./meta/store";

type Screen = "menu" | "game" | "builder" | "search" | "library" | "online" | "meta";

interface SeatConfig {
  id: number;
  name: string;
  kind: PlayerKind;
  deckId: string;
}

let seatId = 3;

function timeAgo(ts: number): string {
  const minutes = Math.round((Date.now() - ts) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export default function App() {
  const [pool, setPool] = useState<CardDef[] | null>(null);
  const [presets, setPresets] = useState<PresetDeck[] | null>(null);
  const [stats, setStats] = useState<PoolStats | null>(null);
  const [loadError, setLoadError] = useState("");
  // Inside the launcher, open straight onto the online lobby; the menu is one tap away.
  const [screen, setScreen] = useState<Screen>(() => (inLauncherFrame() ? "online" : "menu"));
  const [game, setGame] = useState<{ id: number; state: GameState } | null>(null);
  const [libraryDecks, setLibraryDecks] = useState<SavedDeck[]>(() => listDecks());
  const [editDeck, setEditDeck] = useState<SavedDeck | null>(null);
  const [saveInfo, setSaveInfo] = useState<SaveInfo | null>(() => savedGameInfo());
  const [profile, setProfile] = useState(() => getProfile());
  const [seats, setSeats] = useState<SeatConfig[]>([
    { id: 1, name: "You", kind: "human", deckId: "preset:mono-white" },
    { id: 2, name: "Opponent", kind: "ai", deckId: "preset:mono-red" },
  ]);

  useEffect(() => {
    setInGame(screen === "game");
  }, [screen]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadPool(), loadPresets()])
      .then(([cards, decks]) => {
        if (cancelled) return;
        setPool(cards);
        setPresets(decks);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not load cards.");
      });
    loadPoolStats()
      .then((counts) => {
        if (!cancelled) setStats(counts);
      })
      .catch(() => undefined);
    const stop = subscribeProfile(setProfile);
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const deckOptions = useMemo(() => {
    const list = (presets ?? []).map((preset) => ({
      id: `preset:${preset.id}`,
      label: preset.name,
      cards: preset.cards,
      name: preset.name,
      problems: deckErrors(preset.cards).length,
    }));
    for (const deck of libraryDecks) {
      if (!deck.cards.length) continue;
      list.unshift({
        id: `library:${deck.id}`,
        label: `${deck.name} (mine)`,
        cards: deck.cards,
        name: deck.name,
        problems: deckErrors(deck.cards).length,
      });
    }
    return list;
  }, [presets, libraryDecks]);

  function resolveDeck(deckId: string) {
    return deckOptions.find((d) => d.id === deckId) ?? deckOptions[0];
  }

  function toMenu() {
    setLibraryDecks(listDecks());
    setSaveInfo(savedGameInfo());
    setScreen("menu");
  }

  function resumeGame() {
    const state = loadGame();
    if (!state) {
      setSaveInfo(null);
      return;
    }
    setGame({ id: Date.now(), state });
    setScreen("game");
  }

  if (loadError) {
    return (
      <div className="splash">
        <h1>Cards did not load</h1>
        <p className="error-text">{loadError}</p>
        <button className="primary" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }

  if (!pool || !presets) {
    return (
      <div className="splash">
        <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo.svg`} alt="Spellwake" width={420} />
        <p className="hint">Loading the card pool…</p>
      </div>
    );
  }

  if (screen === "game" && game) {
    return (
      <GameView
        key={game.id}
        initial={game.state}
        onExit={() => {
          setGame(null);
          toMenu();
        }}
      />
    );
  }

  if (screen === "online") {
    return <OnlineScreen onBack={toMenu} />;
  }

  if (screen === "meta") {
    return (
      <MetaScreen
        pool={pool}
        onBack={toMenu}
        onPlayDeck={(cards, deckName) => {
          const rivalDeck = presets.find((p) => p.id === "mono-red") ?? presets[0];
          setGame({
            id: Date.now(),
            state: createGame([
              { name: "You", deckName, cards, kind: "human" },
              { name: "Opponent", deckName: rivalDeck.name, cards: rivalDeck.cards, kind: "ai" },
            ]),
          });
          setScreen("game");
        }}
      />
    );
  }

  if (screen === "library") {
    return (
      <DeckLibrary
        onBack={toMenu}
        onEditDeck={(deck) => {
          setEditDeck(deck);
          setScreen("builder");
        }}
      />
    );
  }

  if (screen === "builder") {
    return (
      <DeckBuilder
        pool={pool}
        presets={presets}
        initialDeck={editDeck ?? undefined}
        onBack={() => {
          setEditDeck(null);
          toMenu();
        }}
        onPlay={(cards, name) => {
          const rivalDeck = presets.find((p) => p.id === "mono-red") ?? presets[0];
          setGame({
            id: Date.now(),
            state: createGame([
              { name: "You", deckName: name, cards, kind: "human" },
              { name: "Opponent", deckName: rivalDeck.name, cards: rivalDeck.cards, kind: "ai" },
            ]),
          });
          setEditDeck(null);
          setScreen("game");
        }}
      />
    );
  }

  if (screen === "search") {
    return <CardSearch onBack={toMenu} />;
  }

  function addSeat(kind: PlayerKind) {
    if (seats.length >= MAX_PLAYERS) return;
    const number = seats.length + 1;
    const pick = deckOptions[(number - 1) % deckOptions.length];
    setSeats([
      ...seats,
      {
        id: seatId++,
        name: kind === "ai" ? `Computer ${number}` : `Player ${number}`,
        kind,
        deckId: pick?.id ?? "preset:mono-red",
      },
    ]);
  }

  function updateSeat(id: number, patch: Partial<SeatConfig>) {
    setSeats(seats.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function removeSeat(id: number) {
    if (seats.length <= MIN_PLAYERS) return;
    setSeats(seats.filter((s) => s.id !== id));
  }

  function startGame() {
    const inputs = seats.map((seat) => {
      const deck = resolveDeck(seat.deckId);
      return {
        name: seat.name.trim() || `Player ${seat.id}`,
        deckName: deck.name,
        cards: deck.cards,
        kind: seat.kind,
      };
    });
    if (inputs.length < MIN_PLAYERS) return;
    setGame({ id: Date.now(), state: createGame(inputs) });
    setScreen("game");
  }

  const humans = seats.filter((s) => s.kind === "human").length;
  const badDecks = seats.some((seat) => {
    const deck = resolveDeck(seat.deckId);
    return !deck.cards.length || deck.problems > 0;
  });

  return (
    <div className="menu">
      <header className="hero">
        <div>
          <p className="kicker">Family table · plays like Magic: The Gathering</p>
          <h1 className="brand-h1">
            <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo.svg`} alt="Spellwake" width={460} />
          </h1>
          <p className="subtitle">
            Two to eight players, real cards from the Scryfall database. Share this screen, or
            press Play online to sit at a table with the family. Play against people, computers,
            or both.
          </p>
          <p className="hint">Every Magic set is in the game. Pick any set in the deck builder.</p>
          {stats && (
            <p className="pool-counts">
              <strong>{stats.playableNames.toLocaleString()}</strong> of{" "}
              {stats.names.toLocaleString()} different cards are playable by the rules engine (
              {Math.round((stats.playableNames / stats.names) * 100)}%). The whole pool holds{" "}
              {stats.sets} sets and {stats.total.toLocaleString()} cards.
            </p>
          )}
        </div>
        <div className="hero-actions">
          <button className="primary big" onClick={startGame} disabled={badDecks}>
            Start a game
          </button>
          {saveInfo && (
            <button className="ghost" onClick={resumeGame}>
              Resume game · turn {saveInfo.turn}
            </button>
          )}
          <button className="ghost" onClick={() => setScreen("builder")}>
            Deck builder
          </button>
          <button className="ghost" onClick={() => setScreen("library")}>
            My decks ({libraryDecks.length})
          </button>
          <button className="ghost" onClick={() => setScreen("meta")}>
            Packs &amp; level · LVL {levelProgress(profile.xp).level} ·{" "}
            {profile.points.toLocaleString()} pts
          </button>
          <button className="ghost" onClick={() => setScreen("online")}>
            Play online
          </button>
          <button className="ghost" onClick={() => setScreen("search")}>
            Card database
          </button>
          {saveInfo && (
            <button
              className="ghost small"
              onClick={() => {
                clearSave();
                setSaveInfo(null);
              }}
            >
              Delete saved game
            </button>
          )}
        </div>
      </header>

      <div className="deck-label">
        Players · {seats.length} of {MAX_PLAYERS} seats · {humans} {humans === 1 ? "person" : "people"}
        {saveInfo && ` · saved game from ${timeAgo(saveInfo.savedAt)} (${saveInfo.players.join(" vs ")})`}
      </div>

      <div className="seats">
        {seats.map((seat, index) => (
          <div className="seat-row" key={seat.id}>
            <span className="seat-index">{index + 1}</span>
            <input
              className="text-input"
              value={seat.name}
              aria-label={`Name of player ${index + 1}`}
              onChange={(e) => updateSeat(seat.id, { name: e.target.value })}
            />
            <select
              className="text-input"
              value={seat.kind}
              aria-label={`Type of player ${index + 1}`}
              onChange={(e) => updateSeat(seat.id, { kind: e.target.value as PlayerKind })}
            >
              <option value="human">Person</option>
              <option value="ai">Computer</option>
            </select>
            <select
              className="text-input"
              value={seat.deckId}
              aria-label={`Deck of player ${index + 1}`}
              onChange={(e) => updateSeat(seat.id, { deckId: e.target.value })}
            >
              {deckOptions.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.label}
                </option>
              ))}
            </select>
            <button
              className="ghost small"
              onClick={() => removeSeat(seat.id)}
              disabled={seats.length <= MIN_PLAYERS}
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      <div className="seat-actions">
        <button className="ghost" onClick={() => addSeat("human")} disabled={seats.length >= MAX_PLAYERS}>
          + Add person
        </button>
        <button className="ghost" onClick={() => addSeat("ai")} disabled={seats.length >= MAX_PLAYERS}>
          + Add computer
        </button>
        <span className="hint">
          Free-for-all: last player with life left wins. Each turn the game asks the next person to
          take the device.
        </span>
      </div>

      <details className="rules-note">
        <summary>What this mockup does and does not automate</summary>
        <div>
          <p>
            <strong>Automated:</strong> 20 life, turn order, London mulligans, one land per turn,
            mana from lands and mana creatures, the stack with priority for every player, instants,
            creatures with keywords, artifacts and enchantments with simple text, activated
            abilities, planeswalkers, full combat (the defender chooses blocks and the attacker
            orders the damage), first strike, trample, deathtouch, lifelink, +1/+1 and −1/−1
            counters, poison counters, the discard down to seven in the cleanup step, dice rolls
            and coin flips, and players leaving the game at zero life or ten poison counters.
          </p>
          <p>
            <strong>Not automated:</strong> the most complex rules text. Cards the engine cannot
            play are marked “manual”: you can still put them on the table by hand and move them to
            the graveyard, exile or hand, and the game will not apply their text.
          </p>
          <p>
            <strong>Table tools:</strong> roll a die or flip a coin from the dice button. Use the
            ••• button on a card for counters, activated abilities and loyalty abilities, or on a
            player for poison counters. Identical lands stack in one pile with a ×N badge. Undo
            takes back your last action, and the game saves itself so you can resume it later.
          </p>
          <p>
            <strong>Online play:</strong> the “Play online” screen joins the game server (run{" "}
            <code>npm run dev:all</code> to start it). Inside the family launcher it signs in with
            the launcher token; outside it, use a name.
          </p>
          <p>
            Card data and images come from{" "}
            <a href="https://scryfall.com" target="_blank" rel="noreferrer">
              Scryfall
            </a>
            . Magic: The Gathering is a trademark of Wizards of the Coast. This is unofficial fan
            content.
          </p>
        </div>
      </details>
    </div>
  );
}
