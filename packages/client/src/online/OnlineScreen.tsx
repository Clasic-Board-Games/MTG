import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_PLAYERS } from "@mtg/rules";
import {
  LobbyConnection,
  TableConnection,
  type ActionMessage,
  type ChatLine,
  type GameResult,
  type LobbySnapshot,
  type SeatView,
  type SeatsPayload,
} from "../net/client";
import {
  currentPlayer,
  currentToken,
  devSignIn,
  mockLauncherSignIn,
  signInExpiredMessage,
  type Player,
} from "../auth";
import { bridge } from "../launcher-bridge";
import { av } from "../launcher-av";
import { launcher } from "../launcher";
import { tableAv } from "./av";
import { VoiceBar } from "./VoiceBar";
import { setInGame } from "../device";
import { LobbyView } from "./LobbyView";
import { WaitingRoom } from "./WaitingRoom";
import { TableScreen } from "./TableScreen";
import { ResultsView } from "./ResultsView";
import "../online.css";

type Step = "signin" | "lobby" | "table" | "results";

const EMPTY_LOBBY: LobbySnapshot = { tables: [], online: [], chat: [], decks: [] };

/** A dev token has no payload, so build the player from its name. */
function playerFromToken(token: string | null): Player | null {
  if (!token) return null;
  if (token.startsWith("dev:")) return { id: token, name: token.slice(4) };
  return currentPlayer();
}

export function OnlineScreen({ onBack }: { onBack: () => void }) {
  const devLogin = import.meta.env.DEV && (import.meta.env.VITE_DEV_LOGIN ?? "1") !== "0";
  const [token, setToken] = useState<string | null>(() => currentToken());
  const [me, setMe] = useState<Player | null>(() => playerFromToken(currentToken()));
  const [step, setStep] = useState<Step>(() => (currentToken() ? "lobby" : "signin"));
  const [snapshot, setSnapshot] = useState<LobbySnapshot>(EMPTY_LOBBY);
  const [seats, setSeats] = useState<SeatsPayload | null>(null);
  const [view, setView] = useState<SeatView | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [nameInput, setNameInput] = useState("");
  const lobbyRef = useRef<LobbyConnection | null>(null);
  const tableRef = useRef<TableConnection | null>(null);

  const pushChat = useCallback((line: ChatLine) => {
    setChat((prev) => [...prev.slice(-99), line]);
  }, []);

  const tableCallbacks = useCallback(
    () => ({
      onSeats: (payload: SeatsPayload) => {
        setSeats(payload);
        setStep((current) => (current === "results" ? current : "table"));
      },
      onState: (next: SeatView) => setView(next),
      onChat: pushChat,
      onResult: (payload: GameResult) => {
        setResult(payload);
        setStep("results");
      },
      onError: (message: string) => setError(message),
      onLeave: () => {
        tableRef.current = null;
        setSeats(null);
        setView(null);
        setStep("lobby");
      },
    }),
    [pushChat],
  );

  const joinTable = useCallback(
    async (roomId: string) => {
      if (!token || !lobbyRef.current) return;
      setBusy("Joining the table…");
      setError("");
      try {
        const deckId = lobbyRef.current.snapshot.decks[0]?.id ?? "";
        const table = await lobbyRef.current.joinTable(token, roomId, deckId, tableCallbacks());
        tableRef.current = table;
      } catch {
        setError("Could not join that table. It may have started or be full.");
      } finally {
        setBusy("");
      }
    },
    [token, tableCallbacks],
  );

  const connectLobby = useCallback(
    async (fresh: string) => {
      setBusy("Connecting to the game server…");
      setError("");
      try {
        const old = lobbyRef.current;
        lobbyRef.current = null;
        if (old) await old.leave().catch(() => undefined);
        const lobby = await LobbyConnection.connect(fresh);
        lobbyRef.current = lobby;
        lobby.onChange((next) => setSnapshot(next));
        lobby.onChat(pushChat);
        setBusy("");
        const invited = bridge.takeJoin();
        if (invited) await joinTable(invited);
      } catch {
        lobbyRef.current = null;
        setBusy("");
        setError("Cannot reach the game server. Start it (npm run dev:all) and press Retry.");
      }
    },
    [joinTable, pushChat],
  );

  useEffect(() => {
    if (token) void connectLobby(token);
    tableAv.setToast((message) => setError(message));
    // Account A/V settings are only a fallback: the launcher's live copy in this browser wins.
    if (token) void launcher.settings().then((settings) => av.useAccount(settings.shared));
    return () => {
      void tableAv.sync(null);
      void tableRef.current?.leave();
      void lobbyRef.current?.leave();
      bridge.setTable(null);
    };
    // Only once: the token does not change during a session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setInGame(step === "table" && Boolean(seats?.started));
    return () => setInGame(false);
  }, [step, seats?.started]);

  useEffect(() => {
    void tableAv.sync(seats && step === "table" ? seats.roomId : null);
  }, [seats, step]);

  useEffect(() => {
    if (!seats) {
      bridge.setTable(null);
      return;
    }
    bridge.setTable({
      id: seats.roomId,
      name: seats.name,
      status: seats.started ? "playing" : "waiting",
      openSeats: Math.max(0, MAX_PLAYERS - seats.seats.length),
    });
  }, [seats]);

  async function signIn(name: string) {
    setBusy("Signing in…");
    setError("");
    const clean = name.trim() || "Player";
    const signed = await mockLauncherSignIn(clean);
    if (!signed) devSignIn(clean);
    const fresh = currentToken();
    setToken(fresh);
    setMe(playerFromToken(fresh));
    setBusy("");
    if (fresh) {
      setStep("lobby");
      await connectLobby(fresh);
    } else {
      setError(signInExpiredMessage());
    }
  }

  async function createTable(options: { name: string; ranked: boolean; deckId: string }) {
    if (!token || !lobbyRef.current) return;
    setBusy("Making the table…");
    setError("");
    try {
      const table = await lobbyRef.current.createTable(
        token,
        { name: options.name, ranked: options.ranked, deckId: options.deckId },
        tableCallbacks(),
      );
      tableRef.current = table;
    } catch {
      setError("Could not make a table. Is the game server running?");
    } finally {
      setBusy("");
    }
  }

  async function leaveTable() {
    const table = tableRef.current;
    tableRef.current = null;
    setSeats(null);
    setView(null);
    setResult(null);
    setStep("lobby");
    bridge.setTable(null);
    if (table) await table.leave().catch(() => undefined);
  }

  const send = (action: ActionMessage) => tableRef.current?.action(action);
  const errorBanner = error ? (
    <div className="online-error" role="alert">
      <span>{error}</span>
      <span className="online-error-actions">
        <button className="online-btn small" onClick={() => setError("")}>
          Dismiss
        </button>
        <button className="online-btn small gold" onClick={() => token && void connectLobby(token)}>
          Retry
        </button>
      </span>
    </div>
  ) : null;

  return (
    <div className="online-screen">
      <header className="online-bar">
        <button className="online-btn" onClick={onBack}>
          ← Menu
        </button>
        <h1 className="sw-title">
          <img src={`${import.meta.env.BASE_URL}logo-mark.svg`} alt="" width={28} height={28} />
          Spellwake
        </h1>
        {me && <span className="online-who">{me.name}</span>}
        {me && step !== "signin" && <VoiceBar inLobby={step === "lobby"} onError={setError} />}
        {me && (
          <button
            className="online-btn"
            onClick={() => {
              void leaveTable();
              void lobbyRef.current?.leave();
              lobbyRef.current = null;
              setStep("signin");
              setNameInput("");
              setChat([]);
            }}
          >
            Sign out
          </button>
        )}
      </header>

      {errorBanner}

      {step === "signin" && (
        <section className="online-card online-signin">
          <h2>Sign in</h2>
          {devLogin ? (
            <>
              <p className="online-hint">
                Opened outside the launcher, so local play signs in with a name only.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void signIn(nameInput);
                }}
              >
                <input
                  className="online-input"
                  placeholder="Your name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  aria-label="Your name"
                />
                <button className="online-btn gold" type="submit" disabled={Boolean(busy)}>
                  Sign in and play
                </button>
              </form>
            </>
          ) : (
            <p className="online-hint">{signInExpiredMessage()}</p>
          )}
          {busy && <p className="online-busy">{busy}</p>}
        </section>
      )}

      {step === "lobby" && me && (
        <LobbyView
          me={me}
          snapshot={snapshot}
          chat={chat}
          busy={busy}
          onRefresh={() => void connectLobby(token ?? "")}
          onCreate={(options) => void createTable(options)}
          onJoin={(roomId) => void joinTable(roomId)}
          onChat={(text) => lobbyRef.current?.chat(text)}
        />
      )}

      {step === "table" && me && seats && !seats.started && (
        <WaitingRoom
          me={me}
          seats={seats}
          chat={chat}
          busy={busy}
          onAddBot={() => tableRef.current?.addBot()}
          onBotLevel={(level) => tableRef.current?.setBotLevel(level)}
          onRemoveBot={(index) => tableRef.current?.removeBot(index)}
          onStart={() => tableRef.current?.start()}
          onSetDeck={(deckId) => tableRef.current?.setDeck(deckId)}
          onChat={(text) => tableRef.current?.chat(text)}
          onLeave={() => void leaveTable()}
        />
      )}

      {step === "table" && me && seats && seats.started && view && (
        <TableScreen
          me={me}
          view={view}
          seats={seats}
          chat={chat}
          onAction={send}
          onChat={(text) => tableRef.current?.chat(text)}
          onLeave={() => void leaveTable()}
        />
      )}

      {step === "table" && seats && seats.started && !view && (
        <div className="online-card">
          <h2>{seats.name}</h2>
          <p className="online-hint">Waiting for the first table state from the server…</p>
          {busy && <p className="online-busy">{busy}</p>}
        </div>
      )}

      {step === "results" && result && me && (
        <ResultsView result={result} meName={me.name} seats={seats?.seats ?? []} onBack={() => void leaveTable()} />
      )}
    </div>
  );
}
