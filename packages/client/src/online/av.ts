// Voice and cameras for online tables. The launcher owns every audio and video setting
// (launcher-av.ts); voice.ts runs the LiveKit room; av-dock.ts draws the MIC and CAM buttons
// and the camera strip. All three are the shared files from the other family games.
import { AvDock } from "../av-dock";
import { voice } from "../voice";

let tableKey: string | null = null;
let tried = "";
let dock: AvDock | null = null;
let toastFn: (message: string) => void = () => undefined;

/** The table's voice key while this player sits at a table, otherwise null. */
const seat = (): string | null => tableKey;

function getDock(): AvDock {
  if (!dock) {
    dock = new AvDock({
      game: "spellwake",
      strip: true,
      seat,
      join: async () => {
        const key = seat();
        if (key) await voice.join(key, { mic: true, cam: true });
      },
      ptt: () => voice.launcherPushToTalk,
      toast: (message) => toastFn(message),
      corner: "br",
      phoneCorner: "br",
      landCorner: "br",
      offset: { x: 0, y: 0 },
    });
  }
  return dock;
}

export const tableAv = {
  setToast(fn: (message: string) => void): void {
    toastFn = fn;
  },

  /** Call whenever the table changes: the room id while seated there, or null after leaving. */
  async sync(roomId: string | null): Promise<void> {
    const d = getDock();
    tableKey = roomId ? `table:${roomId}` : null;
    if (!tableKey) {
      if (voice.key.startsWith("table:")) await voice.leave();
      d.render();
      return;
    }
    if (voice.key !== tableKey && tried !== tableKey) {
      tried = tableKey; // one automatic try per table; MIC and CAM try again when tapped
      await d.connect(false);
    }
    d.render();
  },
};
