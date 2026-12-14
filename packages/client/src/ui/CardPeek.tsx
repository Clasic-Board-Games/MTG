import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { CardDef } from "@mtg/rules";

interface Peek {
  def: CardDef;
  x: number;
  y: number;
  pinned: boolean;
}

/**
 * Shows a card large when the pointer hovers it. On touch screens the card
 * stays up until the next tap, so it can be read.
 */
export function useCardPeek() {
  const [peek, setPeek] = useState<Peek | null>(null);

  function onPeek(def: CardDef, ev: ReactPointerEvent) {
    if (ev.pointerType === "mouse") {
      setPeek({ def, x: ev.clientX, y: ev.clientY, pinned: false });
    } else {
      setPeek({ def, x: 0, y: 0, pinned: true });
    }
  }

  function onPeekEnd() {
    setPeek((current) => (current && current.pinned ? current : null));
  }

  function clear() {
    setPeek(null);
  }

  const style: CSSProperties | undefined = (() => {
    if (!peek) return undefined;
    if (peek.pinned) return { left: "50%", top: 10, transform: "translateX(-50%)" };
    const width = 360;
    const left = peek.x + 28 + width > window.innerWidth ? peek.x - width - 28 : peek.x + 28;
    const top = Math.max(10, Math.min(peek.y - 200, window.innerHeight - 560));
    return { left, top };
  })();

  const element = peek ? (
    <div className={`card-peek ${peek.pinned ? "pinned" : ""}`} style={style}>
      {peek.def.image ? (
        <img src={peek.def.image} alt={peek.def.name} />
      ) : (
        <div className="peek-fallback">
          <strong>{peek.def.name}</strong>
          <div>{peek.def.type_line}</div>
        </div>
      )}
      <div className="peek-info">
        <div className="peek-line">
          <strong>{peek.def.name}</strong>
          <span className="cost">{peek.def.mana_cost}</span>
        </div>
        <div className="peek-type">{peek.def.type_line}</div>
        {peek.def.oracle_text && <div className="peek-text">{peek.def.oracle_text}</div>}
        {peek.def.power && (
          <div className="peek-pt">
            {peek.def.power}/{peek.def.toughness}
          </div>
        )}
        <div className="peek-type">
          {peek.def.set_name}
          {peek.def.artist ? ` · art by ${peek.def.artist}` : ""}
        </div>
      </div>
    </div>
  ) : null;

  return { peek, onPeek, onPeekEnd, clear, element };
}
