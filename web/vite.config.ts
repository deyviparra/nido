import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const EVE_TARGET = process.env.EVE_URL ?? "http://localhost:2000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/eve": {
        target: EVE_TARGET,
        changeOrigin: true,
      },
      "/mock-belo": {
        target: process.env.MOCK_BELO_URL ?? "http://localhost:3101",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/mock-belo/, ""),
      },
    },
  },
});
