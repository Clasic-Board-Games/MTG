import { createServer } from "node:http";
import { Server } from "colyseus";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { flushOutbox } from "./outbox.js";
import { LobbyRoom } from "./rooms/LobbyRoom.js";
import { TableRoom } from "./rooms/TableRoom.js";

export async function startServer(port = config.port) {
  const app = createApp();
  const http = createServer(app);
  const gameServer = new Server({ server: http });

  gameServer.define("lobby", LobbyRoom);
  gameServer.define("table", TableRoom);

  await gameServer.listen(port);
  flushOutbox();
  console.log(`[${config.gameId}] listening on :${port} (devAuth=${config.devAuth})`);
  return { gameServer, http, port };
}

const isMain = process.argv[1] && /src\/index\.ts$|dist\/index\.js$/.test(process.argv[1]);
if (isMain) {
  startServer().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
