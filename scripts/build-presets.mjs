// Builds public/presets.json: one ready-made 60-card deck per archetype, taken
// from the whole card pool (not just the starter sets).
// The deck logic lives in src/game/pool.ts, so this bundles it with esbuild first.
import { build } from "esbuild";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ENTRY = `
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ARCHETYPES, buildPresetDeck, deckErrors, isAutomated } from "./packages/client/src/data/pool";
import { isLand } from "./packages/rules/src/index";

const dir = "packages/client/public/cards";
const newest = new Map<string, any>();
for (const file of readdirSync(dir)) {
  const cards = JSON.parse(readFileSync(dir + "/" + file, "utf8"));
  for (const card of cards) {
    const old = newest.get(card.name);
    if (!old || (card.released ?? "") > (old.released ?? "")) newest.set(card.name, card);
  }
}
const pool = [...newest.values()];
console.log("Pool for presets: " + pool.length + " different card names");

// How much of the whole pool the rules engine can actually play.
let total = 0;
let playable = 0;
for (const file of readdirSync(dir)) {
  for (const card of JSON.parse(readFileSync(dir + "/" + file, "utf8"))) {
    total++;
    if (isAutomated(card)) playable++;
  }
}
const playableNames = pool.filter((c) => isAutomated(c)).length;
const stats = {
  total,
  playable,
  names: pool.length,
  playableNames,
  sets: readdirSync(dir).length,
};
writeFileSync("packages/client/public/pool-stats.json", JSON.stringify(stats));
console.log("Playable: " + playable + " of " + total + " cards, " + playableNames + " of " + pool.length + " names");

const decks = ARCHETYPES.map((arch) => {
  const cards = buildPresetDeck(pool, arch);
  const lands = cards.filter((c) => isLand(c)).length;
  const errors = deckErrors(cards);
  const names = [...new Set(cards.map((c) => c.name))];
  console.log(
    "  " + arch.name.padEnd(18) + " cards=" + cards.length +
    " lands=" + lands + " names=" + names.length +
    (errors.length ? " ERRORS " + errors.join("; ") : ""),
  );
  console.log("     " + names.slice(0, 9).join(", "));
  return { id: arch.id, name: arch.name, cards };
});

const bad = decks.filter((d) => deckErrors(d.cards).length > 0);
if (bad.length) throw new Error("Illegal preset deck: " + bad.map((d) => d.name).join(", "));
writeFileSync("packages/client/public/presets.json", JSON.stringify({ generated: new Date().toISOString(), decks }));
console.log("Wrote public/presets.json with " + decks.length + " decks");
`;

await build({
  stdin: {
    contents: ENTRY,
    resolveDir: process.cwd(),
    sourcefile: "presets-entry.ts",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: "/tmp/presets-build.mjs",
  alias: { "@mtg/rules": resolve("packages/rules/src/index.ts") },
  define: { "import.meta.env": JSON.stringify({ BASE_URL: "/" }) },
  logLevel: "warning",
});

await import("/tmp/presets-build.mjs");
