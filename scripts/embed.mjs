// Packs the built game (dist/) into one module the Worker serves from memory,
// so deploying is a single upload with no separate asset step.
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, extname } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const files = {};
const walk = (dir) => {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) walk(p);
		else files["/" + relative("dist", p).split("\\").join("/")] = { type: TYPES[extname(p)] ?? "application/octet-stream", body: readFileSync(p).toString("base64") };
	}
};
walk("dist");
mkdirSync("worker/generated", { recursive: true });
writeFileSync("worker/generated/files.js", `export default ${JSON.stringify(files)};\n`);
console.log(`embedded ${Object.keys(files).length} files`);
