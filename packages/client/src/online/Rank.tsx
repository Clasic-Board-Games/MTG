import { createElement } from "react";
import "../rank-badge";

/** The player's rank badge from the launcher. Nothing for bots and empty seats. */
export function Rank({ id }: { id: string | null | undefined }) {
  return id ? createElement("fgl-rank", { pid: id }) : null;
}
