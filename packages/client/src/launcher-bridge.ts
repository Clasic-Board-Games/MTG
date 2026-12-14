// Talks to the launcher page that frames the game, over postMessage.
// Outside the launcher every call does nothing.
interface LobbyMember {
  id: string;
  name: string;
  avatar?: string | null;
  color?: string;
}

interface LobbyMessage {
  fgl: 1;
  type: string;
  tableId?: string | null;
  members?: LobbyMember[];
  invites?: Array<{ id: string; name: string; status: string }>;
}

const members = new Map<string, LobbyMember>();
const invites: Array<{ id: string; name: string; status: string }> = [];
let joinTableId: string | null = null;
let currentTable: { id: string; name: string; status: "waiting" | "playing"; openSeats: number } | null = null;
const listeners = new Set<() => void>();

function post(message: Record<string, unknown>): void {
  if (window.parent === window) return;
  window.parent.postMessage({ fgl: 1, ...message }, "*");
}

function announce(): void {
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as LobbyMessage | undefined;
    if (!data || data.fgl !== 1) return;
    if (data.type === "lobby") {
      members.clear();
      for (const member of data.members ?? []) members.set(member.id, member);
      invites.length = 0;
      invites.push(...(data.invites ?? []));
      announce();
    }
    if (data.type === "invite") {
      post({ type: "invite", table: currentTable });
    }
  });
}

export const bridge = {
  /** Call once when the game starts. */
  hello(): void {
    post({ type: "hello", game: "mtg-mockup" });
  },

  /** Call on every table render, and with null when leaving. */
  setTable(table: { id: string; name: string; status: "waiting" | "playing"; openSeats: number } | null): void {
    const changed =
      !currentTable ||
      !table ||
      currentTable.id !== table.id ||
      currentTable.status !== table.status ||
      currentTable.openSeats !== table.openSeats;
    currentTable = table;
    if (changed) post({ type: "table", table });
  },

  /** A table id from an invite, or null. Use it right after the lobby connects. */
  takeJoin(): string | null {
    const id = joinTableId;
    joinTableId = null;
    return id;
  },

  /** Shows the launcher avatar, with initials until the image loads. */
  avatarImg(id: string, fallbackName: string): string {
    const member = members.get(id);
    if (!member) {
      const initials = fallbackName
        .split(/\s+/)
        .map((part) => part[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase();
      return `<span class="fgl-avatar-initials">${initials}</span>`;
    }
    const src = member.avatar ?? "";
    return src
      ? `<img class="fgl-avatar" src="${src}" alt="">`
      : `<span class="fgl-avatar-initials">${fallbackName.slice(0, 2).toUpperCase()}</span>`;
  },

  /** Invited friends and their status, for the waiting room. */
  invitedHtml(tableId: string, seatedIds: string[]): string {
    const seated = new Set(seatedIds);
    return invites
      .filter((invite) => invite.status !== "declined" && !seated.has(invite.id))
      .map((invite) => {
        const label =
          invite.status === "joined"
            ? "Here"
            : invite.status === "sent"
              ? "Invited"
              : invite.status === "later"
                ? "On the way"
                : "Can't make it";
        return `<span class="fgl-invite" data-table="${tableId}">${invite.name} · ${label}</span>`;
      })
      .join("");
  },

  /** The Invite friends button. It only shows inside the launcher. */
  inviteButtonHtml(label = "Invite friends"): string {
    if (window.parent === window) return "";
    return `<button class="fgl-invite-button" type="button">${label}</button>`;
  },

  /** Runs on every lobby or invite change. */
  onChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  members(): LobbyMember[] {
    return [...members.values()];
  },
};
