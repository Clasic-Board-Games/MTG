// Phone, tablet or computer, touch or mouse. Sets body classes lay-phone / lay-tablet / lay-desktop
// and touch, which the CSS uses. The player can override it with the `layout` game setting.
export type Layout = "phone" | "tablet" | "desktop";

function detect(): { layout: Layout; touch: boolean } {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const touch = coarse || (navigator.maxTouchPoints > 0 && !matchMedia("(pointer: fine)").matches);
  const short = Math.min(screen.width, screen.height);
  return { layout: touch ? (short < 600 ? "phone" : "tablet") : "desktop", touch };
}

export const device = detect();

/** Apply a layout: "auto" (or anything unknown) uses the detected one. */
export function applyLayout(choice: unknown): Layout {
  const layout: Layout = choice === "phone" || choice === "tablet" || choice === "desktop" ? choice : device.layout;
  const body = document.body.classList;
  body.remove("lay-phone", "lay-tablet", "lay-desktop");
  body.add(`lay-${layout}`);
  body.toggle("touch", device.touch);
  return layout;
}

/** Marks that a game is on screen, so an upright phone is asked to turn sideways. */
export function setInGame(on: boolean): void {
  document.body.classList.toggle("in-game", on);
}
