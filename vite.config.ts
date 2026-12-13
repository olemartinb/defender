import { defineConfig } from "vite";

// relative paths so the built game works from any folder or host
export default defineConfig({ base: "./", build: { target: "es2022", chunkSizeWarningLimit: 900 } });
