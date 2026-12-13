import { defineConfig } from "vite";

// relative paths so the built game works from any folder or host;
// two pages: the game screen and the phone controller
export default defineConfig({
	base: "./",
	build: {
		target: "es2022",
		chunkSizeWarningLimit: 900,
		rollupOptions: { input: { main: "index.html", pad: "pad.html" } },
	},
});
