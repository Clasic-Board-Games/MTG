# Spellwake

A family card table that plays like Magic: The Gathering. Real card data and art
come from [Scryfall](https://scryfall.com). Two to eight people sit at one table, and empty
seats can be filled with computers. The rules engine plays 1,885 of the 34,222
different cards in the pool (6,833 of 80,019 printings); the rest are marked
"manual" and can still be put on the table by hand.

This repo follows the family launcher's game layout: a rules package, a Colyseus
game server, a web client and a small stand-in launcher.

## Layout

```
packages/rules/          pure TypeScript rules engine, no I/O (engine, parser, bots)
packages/server/         Colyseus 0.16 + Express: lobby, tables, results, /health
packages/client/         Vite + React web client (public/ holds card data and sets)
packages/launcher-mock/  a small stand-in launcher on :4000 for local play
deploy/                  Dockerfile and a local compose file
docs/                    launcher-sync.md and manifest.example.json
scripts/                 pool and preset builders
```

## Run it locally

```bash
npm install
npm run pool       # once: downloads every set from Scryfall into packages/client/public
npm run presets    # once: builds the preset decks and the pool counts
npm run dev        # launcher mock (:4000), game server (:2567) and client (:3000)
```

Open <http://localhost:4000>, type a name, and press Play. The mock launcher signs
a player token and frames the game, the same way the real launcher does.

To work on the client only, run `npm run dev:client` (client on :3000, no server).

### Try online play in the preview

`npm run dev` starts the client, the game server and the stand-in launcher. The
dev server forwards `/game-server` to the game server (:2567) and `/launcher-api`
to the stand-in launcher (:4000), so a browser on another machine, such as a
preview link, can play too.

1. Open the app and press **Play online**.
2. Type a name and press **Sign in and play**.
3. Give the table a name and press **Create table**.
4. Open the same page in a second tab, sign in with another name and press
   **Join** on that table.
5. The host presses **Start the game**. Both seats keep their hand, and the
   player whose turn it is can play a land and end the turn.

## Packs and levels (mockup)

The **Packs & level** screen holds a small fake economy, saved in this browser
only (`localStorage`, key `mtg-mockup-profile-v1`).

- A new profile starts with 350 points and four **starter decks made at random**
  from the pool. The first is free; the others cost 400, 650 and 900 points.
- A win pays 120 points and 40 XP; a loss still pays 30 points and 10 XP. Each
  level needs 100 XP up to level 5, then 250 XP. Local and online games both pay.
- Three **booster packs** (200, 600 and 1400 points) hold 6 cards each. Buying one
  plays a 3D opening: the pack lifts, the seal tears open and the cards flip out
  one by one, with a glow for the rarity and a foil shimmer on the best card.
- Cards go to the collection, and the deck builder has an **Only my cards**
  toggle so a custom deck can be built from what was opened.

To start again, press **Reset profile** on that screen. Draws count as a loss.

## Dev tools for online test games

A dev build (`npm run dev`) shows a **Dev** bar above the online board. Type a
card name and press **Put on my battlefield** to drop that card on your side,
ready to act. This needs the game server started with `DEV_AUTH=1`.

Good cards for a test game:

- Activated ability: **Axgard Cavalry** (`{T}: target creature gains haste`),
  **Hellkite Punisher** (`{R}: +1/+0`).
- Planeswalker with working loyalty buttons: **Teferi, Timeless Voyager**
  (`+1: draw a card`), **Liliana, Death Mage**, **Chandra, Acolyte of Flame**.
  The engine reads the loyalty lines it knows and leaves the rest for you to act
  out by hand.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | mock launcher, game server and client together |
| `npm run dev:all` | mock launcher, game server and client together |
| `npm run build` | builds server, mock launcher and client |
| `npm test` | rules tests, then server tests |
| `npm run typecheck` | type-checks every package |
| `npm run pool` | rebuilds the card pool from Scryfall |
| `npm run presets` | rebuilds preset decks and pool counts |
| `python3 tools/art/scene.py` | redraws the logo, icons and launcher art (see `tools/art/README.md`) |

## Server settings

| Variable | Value |
| --- | --- |
| `PORT` | 2567 |
| `DATA_DIR` | `/data` (results outbox) |
| `CLIENT_DIR` | `/app/client` |
| `CLIENT_ORIGINS` | `https://games.hardynetworks.net` |
| `LAUNCHER_API_URL` | `http://launcher:3000/api` |
| `LAUNCHER_JWKS_URL` | `http://launcher:3000/api/v1/jwks.json` |
| `LAUNCHER_ISSUER` | `family-game-launcher` |
| `LAUNCHER_AUDIENCE` | the game id, `spellwake` |
| `LAUNCHER_RESULT_SECRET` | `GAME_RESULT_SECRET_SPELLWAKE` |
| `GAME_ID` | `spellwake` |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | the shared LiveKit server for voice and cameras. Without them the game runs and shows MIC and CAM as not connected |
| `DEV_AUTH` | `1` accepts `dev:<name>` tokens. Local only. |
| `BOT_DELAY_MS` | pause between computer moves, default 600 |
| `PRESETS_FILE` | where to read preset decks, defaults to the client's file |

## Voice and cameras

The launcher owns every audio and video setting. `launcher-av.ts`, `voice.ts`,
`launcher-bridge.ts` and `av-dock.ts` in `packages/client/src` are the shared files
from the other family games: copy fixes between repos, don't edit them here.

- Lobby: **Lobby voice** joins the lobby room with the mic off; hold **Hold to talk**.
- Table: everyone seated joins the table's room. The floating MIC and CAM dock shows
  each player's camera and can be dragged anywhere. The gear opens the launcher's
  Audio & video settings.
- `POST /api/voice-token` signs a LiveKit token for `spellwake-lobby` or
  `spellwake-table-<room id>`; only seated players get a table token.

## Computers

The host picks how well the computers play in the waiting room:

| Level | Plays |
| --- | --- |
| Apprentice | Skips some plays and attacks, never counters |
| Adept | Plays every turn it can, counters most threats |
| Archmage | Counters every threat it can |

## How a table runs

1. Players join the lobby room. It lists live tables, who is online and lobby chat.
2. The host makes a table, picks decks, adds computers if wanted, and starts.
3. The server holds the game state. Each player receives a per-seat view: other
   players' hands are never sent, only their sizes.
4. A player who drops keeps their seat for 60 seconds. After that a computer plays
   the seat. Any player can hand their seat to a computer with the autopilot button.
5. When the game ends the server posts a signed result to the launcher and shows
   the places to everyone.

## Bots

Computers use the same view a seated player gets and the same legal-action checks
as a person. They block, attack the weakest opponent and hold instants.

## Deploy

```bash
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/spellwake/ -t spellwake .
docker run -p 2567:2567 -v spellwake-data:/data spellwake
curl localhost:2567/health
```

The launcher's updater checks out `main` of this repo and builds this Dockerfile.
Merging to `main` is the release.

## On the launcher

Game id `spellwake`, served at `/play/spellwake/`. The launcher side lives in
`games/spellwake/` of game-launcher (manifest, compose file, route and art).

### Family only

This game shows real Magic cards, so it is not like the other launcher games, which
must be original. It is listed only for signed-in family members: the launcher
manifest sets `"showcase": false`, which keeps it off the public sign-in page.
The Spellwake name, logo and launcher art are original (see `tools/art`).

## Credits

Card data and images come from [Scryfall](https://scryfall.com). Magic: The
Gathering is a trademark of Wizards of the Coast. Spellwake is unofficial fan content
for one family, not approved or endorsed by Wizards.
