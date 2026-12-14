import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The rules package is plain TypeScript source, so the client reads it directly.
const rulesEntry = fileURLToPath(new URL("../rules/src/index.ts", import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE ?? "/",
  resolve: {
    alias: { "@mtg/rules": rulesEntry },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    allowedHosts: [
      "localhost",
      "127.0.0.1",
      "khs5fhz4uf-3000.agent37.app",
      "pv-a23c11f78b7e-agent37-7fc20c15-6941-4c1d-bcb8-26d0f07471e9.freebuff.site",
    ],
    // The game server and the stand-in launcher sit behind the dev server, so a
    // browser on another machine (a preview link) can reach both of them.
    proxy: {
      "/api": "http://127.0.0.1:2567",
      "/game-server": {
        target: "ws://127.0.0.1:2567",
        ws: true,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/game-server/, ""),
      },
      "/launcher-api": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/launcher-api/, "/api"),
      },
    },
  },
  preview: { host: "0.0.0.0", port: 3000, strictPort: true },
});
