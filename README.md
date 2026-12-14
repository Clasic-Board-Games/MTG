# Magic: The Gathering mockup

A playable Magic: The Gathering mockup. Real card data and art come from
[Scryfall](https://scryfall.com). Two to eight people sit at one table, and empty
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
| `npm run dev` | client only, port 3000 |
| `npm run dev:all` | mock launcher, game server and client together |
| `npm run build` | builds server, mock launcher and client |
| `npm test` | rules tests, then server tests |
| `npm run typecheck` | type-checks every package |
| `npm run pool` | rebuilds the card pool from Scryfall |
| `npm run presets` | rebuilds preset decks and pool counts |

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
| `LAUNCHER_AUDIENCE` | the game id |
| `LAUNCHER_RESULT_SECRET` | `GAME_RESULT_SECRET_MTG_MOCKUP` |
| `GAME_ID` | `mtg-mockup` |
| `DEV_AUTH` | `1` accepts `dev:<name>` tokens. Local only. |
| `BOT_DELAY_MS` | pause between computer moves, default 600 |
| `PRESETS_FILE` | where to read preset decks, defaults to the client's file |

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
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/mtg-mockup/ -t mtg-mockup .
docker run -p 2567:2567 -v mtg-data:/data mtg-mockup
curl localhost:2567/health
```

The launcher's updater checks out `main` of this repo and builds this Dockerfile.
Merging to `main` is the release.

## Adding it to the launcher

1. Merge the game PR to `main` of this repo first.
2. In a `game-launcher` checkout run:

   ```bash
   npm run new-game -- mtg-mockup --name "Magic: The Gathering mockup" --port 2567 \
     --repo https://github.com/Clasic-Board-Games/MTG.git --ref main \
     --dockerfile deploy/Dockerfile --plays-like "Magic: The Gathering"
   ```

3. Fill in `games/mtg-mockup/manifest.json` from `docs/manifest.example.json`.
4. Add cover, banner and icon art to `games/mtg-mockup/assets/`, add the result
   secret to `.env.example`, and add the id to the library test.
5. Run `npm test` in the launcher repo and open the PR.

## Before it can go on the public launcher

The launcher's rules say everything players see must be original: names, art,
card text and branding. This mockup uses real Scryfall cards, which cannot ship
on the launcher as it stands. The fix is a card pool of original cards with the
same engine, or a private, non-public deployment.

## Credits

Card data and images come from [Scryfall](https://scryfall.com). Magic: The
Gathering is a trademark of Wizards of the Coast. This is unofficial fan content,
not approved or endorsed by Wizards.
