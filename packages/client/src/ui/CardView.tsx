import type { PointerEvent as ReactPointerEvent } from "react";
import type { CardDef } from "@mtg/rules";

export interface CardViewProps {
  def: CardDef;
  size?: "hcard" | "field" | "small" | "mini";
  tapped?: boolean;
  selected?: boolean;
  targetable?: boolean;
  dim?: boolean;
  attacking?: boolean;
  power?: number;
  toughness?: number;
  damage?: number;
  badges?: string[];
  badge?: string;
  onClick?: () => void;
  onHover?: (def: CardDef | null) => void;
  onPeek?: (def: CardDef, ev: ReactPointerEvent) => void;
  onPeekEnd?: () => void;
  title?: string;
}

export function CardView({
  def,
  size = "field",
  tapped = false,
  selected = false,
  targetable = false,
  dim = false,
  attacking = false,
  power,
  toughness,
  damage,
  badges,
  badge,
  onClick,
  onHover,
  onPeek,
  onPeekEnd,
  title,
}: CardViewProps) {
  const classes = [
    "card",
    size,
    tapped ? "tapped" : "",
    selected ? "selected" : "",
    targetable ? "targetable" : "",
    dim ? "dim" : "",
    attacking ? "attacking" : "",
    onClick ? "clickable" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      onClick={onClick}
      onPointerEnter={(e) => {
        onHover?.(def);
        onPeek?.(def, e);
      }}
      onPointerLeave={() => {
        onHover?.(null);
        onPeekEnd?.();
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse") onPeek?.(def, e);
      }}
      title={title ?? `${def.name} — ${def.type_line}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {def.image ? (
        <img
          src={def.image}
          alt={def.name}
          draggable={false}
          loading={size === "small" ? "lazy" : "eager"}
        />
      ) : (
        <div className="card-fallback">
          <div className="cf-name">{def.name}</div>
          <div className="cf-type">{def.type_line}</div>
          <div className="cf-text">{def.oracle_text}</div>
          <div className="cf-pt">
            {def.power}/{def.toughness}
          </div>
        </div>
      )}

      {power !== undefined && (
        <div className={`pt ${damage && damage > 0 ? "hurt" : ""}`}>
          {power}/{toughness}
        </div>
      )}
      {badges && badges.length > 0 && (
        <div className="kw-row">
          {badges.slice(0, 3).map((k) => (
            <span className="kw" key={k}>
              {k.replace(/-/g, " ")}
            </span>
          ))}
        </div>
      )}
      {badge && <div className="badge">{badge}</div>}
    </div>
  );
}

export function CardBack({ count }: { count: number }) {
  return (
    <div className="card-back-wrap" title={`${count} cards in library`}>
      <div className="card-back" />
      <span className="pill">{count}</span>
    </div>
  );
}
