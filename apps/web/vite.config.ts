import { stylexOptions } from "./stylex.config";
import { defineConfig } from "vite-plus";
import react from "@vitejs/plugin-react";
import stylex from "@stylexjs/unplugin";
import { resolve } from "node:path";
export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [stylex.vite(stylexOptions), react()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.STREAM3_WEB_PORT || 43132),
    strictPort: true,
    // Overlay documents use Vite too, including OBS browser sources redirected
    // from Live. Keep their authenticated transport and assets on the same origin.
    proxy: {
      "/studio/": {
        target: `http://127.0.0.1:${process.env.STREAM3_PORT || 43130}`,
        changeOrigin: true,
        ws: true,
        rewriteWsOrigin: true,
        rewrite: (path) => path.replace(/^\/studio/, ""),
      },
      ...Object.fromEntries(
        [
          "/api/",
          "/design-assets/",
          "/plugin-frame/",
          "/plugin-assets/",
          "/plugin-media/",
          "/chat-assets/",
        ].map((path) => [
          path,
          {
            target: `http://127.0.0.1:${process.env.STREAM3_LIVE_PORT || 43131}`,
            changeOrigin: true,
            ws: true,
            rewriteWsOrigin: true,
          },
        ]),
      ),
    },
    headers: {
      "Content-Security-Policy":
        process.env.STREAM3_DEV_MOCK === "1"
          ? "frame-src 'self'; img-src 'self' blob: data: http://127.0.0.1:*; media-src 'self' blob: data: http://127.0.0.1:*; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*"
          : "frame-src 'self'",
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, "../../dist/web"),
    emptyOutDir: true,
  },
});
