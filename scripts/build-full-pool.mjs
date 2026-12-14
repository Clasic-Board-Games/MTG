// Builds the card pool for every Magic set from the Scryfall "default_cards" bulk file.
// The bulk file is one gzip of one JSON card per line, so this needs no per-card requests.
import {
  createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";

const UA = "MTGMockup/0.1";
const CACHE = "/tmp/scryfall-default.jsonl.gz";

// Layouts that are not normal playable cards.
const SKIP_LAYOUTS = new Set([
  "token", "double_faced_token", "emblem", "art_series", "augment",
  "host", "planar", "scheme", "vanguard", "reversible_card",
]);

// Sets that hold no playable cards.
const SKIP_SET_TYPES = new Set(["token", "minigame"]);

async function getBulk() {
  const res = await fetch("https://api.scryfall.com/bulk-data", {
    headers: { "User-Agent": UA, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`bulk-data list failed: ${res.status}`);
  const json = await res.json();
  const entry = json.data.find((d) => d.type === "default_cards");
  if (!entry) throw new Error("no default_cards bulk entry");
  return entry.jsonl_download_uri;
}

async function download(url) {
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const out = createWriteStream(CACHE);
  await new Promise((resolve, reject) => {
    Readable.fromWeb(res.body).pipe(out).on("finish", resolve).on("error", reject);
  });
  console.log(`Saved ${(statSync(CACHE).size / 1e6).toFixed(1)} MB`);
}

function normalize(c) {
  const face = c.card_faces && c.card_faces.length ? c.card_faces[0] : c;
  const imgs = c.image_uris || face.image_uris || {};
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
    loyalty: c.loyalty ?? face.loyalty ?? null,
    keywords: c.keywords ?? [],
    layout: c.layout ?? "normal",
    set: c.set,
    set_name: c.set_name,
    released: c.released_at ?? "",
    rarity: c.rarity,
    image: imgs.normal ?? null,
  };
}

function keep(c) {
  if (c.lang !== "en") return false;
  if (c.digital) return false;
  if (!(c.games || []).includes("paper")) return false;
  if (SKIP_LAYOUTS.has(c.layout)) return false;
  if (SKIP_SET_TYPES.has(c.set_type)) return false;
  const type = (c.type_line || c.card_faces?.[0]?.type_line || "").toLowerCase();
  if (!type || /^(token|emblem|card)\b/.test(type)) return false;
  const imgs = c.image_uris || c.card_faces?.[0]?.image_uris;
  return Boolean(imgs?.normal);
}

if (!existsSync(CACHE) || statSync(CACHE).size < 1e6) await download(await getBulk());

const seen = new Set();
const setMeta = new Map();
const lines = createInterface({
  input: createReadStream(CACHE).pipe(createGunzip()),
  crlfDelay: Infinity,
});
let read = 0;
for await (const line of lines) {
  if (!line.trim()) continue;
  read += 1;
  const c = JSON.parse(line);
  if (!c.set) continue;

  // One entry per set: first English paper printing wins, so alternate art collapses.
  const key = `${c.set}|${c.name}`;
  if (seen.has(key) || !keep(c)) continue;
  const type = (c.type_line || c.card_faces?.[0]?.type_line || "").toLowerCase();
  if (!type) continue;
  seen.add(key);

  const list = setMeta.get(c.set);
  if (!list) {
    setMeta.set(c.set, {
      info: {
        code: c.set,
        name: c.set_name,
        released_at: c.released_at ?? "",
        set_type: c.set_type ?? "",
      },
      cards: [normalize(c)],
    });
  } else {
    list.cards.push(normalize(c));
  }
}
console.log(`Read ${read} printings, kept ${seen.size} cards in ${setMeta.size} sets`);

mkdirSync("packages/client/public/cards", { recursive: true });
const manifest = [];
let totalBytes = 0;
for (const [code, { info, cards }] of setMeta) {
  cards.sort((a, b) => a.name.localeCompare(b.name));
  const body = JSON.stringify(cards);
  totalBytes += body.length;
  writeFileSync("packages/client/public/cards/" + code + ".json", body);
  manifest.push({ ...info, count: cards.length });
}

manifest.sort((a, b) => a.released_at.localeCompare(b.released_at) || a.name.localeCompare(b.name));
writeFileSync("packages/client/public/sets.json", JSON.stringify(manifest));

// Remove set files from an older run that are no longer in the pool.
for (const file of readdirSync("packages/client/public/cards")) {
  if (!manifest.some((m) => `${m.code}.json` === file)) rmSync("packages/client/public/cards/" + file);
}

// The starter pool: core sets plus every basic land, so the first screen and
// the preset decks work without loading the whole catalog.
const STARTER_SETS = new Set(["m19", "m20", "m21", "sta", "fdn"]);
const starter = [];
const basics = new Map();
for (const [code, { cards }] of setMeta) {
  for (const card of cards) {
    if (STARTER_SETS.has(code)) starter.push(card);
    else if (/\bbasic\b.*\bland\b/i.test(card.type_line) && !basics.has(card.name)) {
      basics.set(card.name, card);
    }
  }
}
starter.push(...basics.values());
starter.sort((a, b) => a.name.localeCompare(b.name));
const poolFromSet = new Set(starter.map((c) => c.id));
writeFileSync("packages/client/public/pool.json", JSON.stringify(starter));

console.log(
  `Wrote ${manifest.length} set files (${(totalBytes / 1e6).toFixed(1)} MB), sets.json, ` +
    `pool.json with ${starter.length} starter cards (${poolFromSet.size} unique)`,
);
for (const code of STARTER_SETS) {
  const entry = manifest.find((m) => m.code === code);
  console.log(`  ${code}: ${entry ? entry.count : "missing"} cards`);
}
console.log(`  basics: ${[...basics.keys()].join(", ") || "none"}`);
