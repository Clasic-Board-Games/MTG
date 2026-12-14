# Launcher sync for this game

This file records what this game promises the family launcher. It copies the
contract in the launcher repo (`LAUNCHER_SYNC.md`), filled in for this game.

Game id: `spellwake` (never change it; results belong to the id).

## What the game owns and what the launcher owns

- Launcher: accounts, friends, invites, audio and video settings, ratings, stats,
  leaderboards, deploys.
- This game: rules (`packages/rules`), tables and seats, lobby, computers,
  results.

## Player token

- Read from `#lt=<token>`, kept in `sessionStorage`, stripped from the address.
- ES256 JWT. `sub` is the player id, `name` the display name, `aud` is
  `spellwake`, `iss` is `family-game-launcher`.
- Checked on the server against `LAUNCHER_JWKS_URL` (or `LAUNCHER_JWT_SECRET`).
- Refreshed through `POST /api/v1/games/spellwake/token`.
- `DEV_AUTH=1` accepts `dev:<name>` tokens. Never set it in production.

## Tables

| Message | Direction | Meaning |
| --- | --- | --- |
| `hello` | game → launcher | Sent once at start |
| `table` | game → launcher | `{ id, name, status: "waiting" \| "playing", openSeats }`, or null |
| `invite` | game → launcher | Opens the Friends drawer |
| `lobby` | launcher → game | `tableId`, `members`, `invites` |

The table id is the Colyseus room id. `bridge.setTable(...)` runs on every
table render; `bridge.setTable(null)` runs on leaving.

## Ladders

One ranked ladder today:

| Key | Label | Ranked? |
| --- | --- | --- |
| `duel` | Duel ladder | yes, 2 to 8 human seats, official free-for-all rules |

Casual tables (house rules, computers only) never move a rating.

## Stats sent with every result

Every key is a number. The launcher stores any key it receives.

| Key | Meaning | Aggregate |
| --- | --- | --- |
| `won` | 1 for the winner, else 0 | sum |
| `place` | 1 for the winner | avg |
| `life` | Life at the end | max |
| `turns` | Turns played | avg |
| `poison` | Poison counters at the end | max |

## Settings keys (game section)

| Key | Meaning |
| --- | --- |
| `layout` | `auto`, `phone`, `tablet`, `desktop` |
| `deck` | Last deck preset id |
| `tableName` | Last table name |
| `colorHelp` | Show colour plus shape on markers |

## Family only

The launcher manifest sets `"showcase": false`, so the public sign-in page never lists
this game (it shows real Magic cards).

## Match results

- The server, never the browser, posts results.
- Signed with `X-Game-Signature` (HMAC-SHA256 over `<t>.<body>`) using
  `LAUNCHER_RESULT_SECRET` (`GAME_RESULT_SECRET_SPELLWAKE`).
- Written to `DATA_DIR` before the request. Retried with doubling back-off.
  200, 201 and 409 count as delivered; other 4xx move to `data/failed/`.
- A table with no human seat is not recorded.

## Voice and cameras

- `POST /api/voice-token` with `{ room: "lobby" }` or `{ room: "table:<room id>" }`
  signs a LiveKit token for `spellwake-lobby` or `spellwake-table-<room id>`.
  Only seated players get a table token. Without `LIVEKIT_*` it answers 503 and the
  game shows MIC and CAM as not connected.
- Settings come from the launcher (`launcher-av.ts`); `adaptiveStream` stays off.

## Computer levels

`apprentice`, `adept` (default) and `archmage`, picked by the host for the whole
table. The level is sent as `botLevel` on each result seat.
