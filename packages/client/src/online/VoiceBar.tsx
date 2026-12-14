import { useEffect, useState } from "react";
import { av } from "../launcher-av";
import { voice } from "../voice";

/**
 * Top-bar voice controls. In the lobby: join lobby voice and hold to talk.
 * At a table the floating MIC and CAM dock takes over (online/av.ts).
 * The gear always opens the launcher's Audio & video settings.
 */
export function VoiceBar({ inLobby, onError }: { inLobby: boolean; onError: (message: string) => void }) {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const off = voice.onChange(() => setTick((n) => n + 1));
    return () => {
      off();
    };
  }, []);
  useEffect(() => {
    if (!inLobby && voice.key === "lobby") void voice.leave();
  }, [inLobby]);

  const inLobbyVoice = voice.key === "lobby" && Boolean(voice.room);

  async function toggleLobby() {
    if (busy) return;
    setBusy(true);
    try {
      if (inLobbyVoice) await voice.leave();
      else await voice.join("lobby", { mic: false });
    } catch (err) {
      onError(`Lobby voice couldn't connect: ${(err as Error).message}.`);
    }
    setBusy(false);
  }

  const talk = (on: boolean) => {
    if (inLobbyVoice) void voice.setMic(on);
  };

  return (
    <span className="sw-voice">
      {inLobby && (
        <button
          type="button"
          className={`online-btn sw-mic${inLobbyVoice ? " on" : ""}`}
          aria-pressed={inLobbyVoice}
          onClick={() => void toggleLobby()}
          title={inLobbyVoice ? "Leave lobby voice" : "Join lobby voice (push-to-talk)"}
        >
          {busy ? "Voice …" : inLobbyVoice ? "Lobby voice on" : "Lobby voice"}
        </button>
      )}
      {inLobby && inLobbyVoice && (
        <button
          type="button"
          className={`online-btn sw-talk${voice.micOn ? " on" : ""}`}
          onPointerDown={() => talk(true)}
          onPointerUp={() => talk(false)}
          onPointerLeave={() => talk(false)}
          onPointerCancel={() => talk(false)}
          title="Hold to talk to everyone in the lobby"
        >
          {voice.micOn ? "Talking" : "Hold to talk"}
        </button>
      )}
      <button type="button" className="online-btn sw-gear" onClick={() => av.open()} title="Audio & video settings" aria-label="Audio and video settings">
        ⚙ Audio &amp; video
      </button>
    </span>
  );
}
