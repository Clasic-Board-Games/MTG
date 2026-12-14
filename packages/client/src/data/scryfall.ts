import type { CardDef } from "@mtg/rules";

/** Shape of the fields this app uses from a Scryfall card object. */
interface ScryfallCard {
  id: string;
  name: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  colors?: string[];
  color_identity?: string[];
  power?: string;
  toughness?: string;
  loyalty?: string;
  keywords?: string[];
  layout?: string;
  set?: string;
  set_name?: string;
  rarity?: string;
  scryfall_uri?: string;
  image_uris?: Record<string, string>;
  card_faces?: Array<{
    mana_cost?: string;
    type_line?: string;
    oracle_text?: string;
    image_uris?: Record<string, string>;
    power?: string;
    toughness?: string;
    artist?: string;
  }>;
  artist?: string;
}

export function normalizeCard(c: ScryfallCard): CardDef {
  const face = c.card_faces && c.card_faces.length ? c.card_faces[0] : c;
  const images = c.image_uris ?? face.image_uris ?? {};
  return {
    id: c.id,
    name: c.name,
    mana_cost: c.mana_cost ?? face.mana_cost ?? "",
    cmc: c.cmc ?? 0,
    type_line: c.type_line ?? face.type_line ?? "",
    oracle_text: (c.oracle_text ?? face.oracle_text ?? "")
      .replace(/\([^)]*\)/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .trim(),
    colors: c.colors ?? [],
    color_identity: c.color_identity ?? [],
    power: c.power ?? face.power ?? null,
    toughness: c.toughness ?? face.toughness ?? null,
    loyalty: c.loyalty ?? null,
    keywords: c.keywords ?? [],
    layout: c.layout ?? "normal",
    set: c.set ?? "",
    set_name: c.set_name ?? "",
    rarity: c.rarity ?? "",
    image: images.normal ?? null,
    art: images.art_crop ?? null,
    artist: face.artist ?? null,
    scryfall_uri: c.scryfall_uri,
  };
}

export interface SearchResult {
  cards: CardDef[];
  total: number;
  next: string | null;
}

export async function searchScryfall(q: string, page = 1): Promise<SearchResult> {
  const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&order=name&unique=cards&page=${page}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 404) return { cards: [], total: 0, next: null };
  if (!res.ok) throw new Error(`Scryfall returned ${res.status}`);
  const json = (await res.json()) as {
    data: ScryfallCard[];
    total_cards: number;
    has_more: boolean;
    next_page?: string;
  };
  return {
    cards: json.data.map(normalizeCard),
    total: json.total_cards,
    next: json.has_more && json.next_page ? json.next_page : null,
  };
}

export async function fetchNextPage(nextUrl: string): Promise<SearchResult> {
  const res = await fetch(nextUrl, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Scryfall returned ${res.status}`);
  const json = (await res.json()) as {
    data: ScryfallCard[];
    total_cards: number;
    has_more: boolean;
    next_page?: string;
  };
  return {
    cards: json.data.map(normalizeCard),
    total: json.total_cards,
    next: json.has_more && json.next_page ? json.next_page : null,
  };
}
